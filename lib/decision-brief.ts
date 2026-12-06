/**
 * Decision brief: one answer to the investor's three questions.
 *
 *  1. Should I buy anything with my cash? At what maximum price and amount?
 *  2. Should I keep, trim or sell anything I own? What changed?
 *  3. If I should wait, what exactly am I waiting for, and what would change it?
 *
 * Presentation only. Every purchase, price limit and amount comes from the same functions
 * the cash plan and order check use (ruleIdeas → planDiscovery → purchaseLimit); this
 * file adds root causes, concrete triggers and sources. It never authorises a trade.
 */
import {planDiscovery} from './discovery';
import {ruleIdeas} from './event-policy';
import {candidateDecision} from './holding-steps';
import {decisionAction} from './trade-policy';
import {formulaBound,researchCanChangeOutcome,type FormulaBound} from './formula-bound';
import {companyGateIndex} from './jarvis-gates';
import {RESEARCH_SCHEDULE} from './research-schedule';
import {marketClock,exchangeSession} from './exchange-calendar';
import {campaignQueue,campaignWork,GLOBAL_QUEUE_ID} from './research-campaigns';
import {issuer} from './screen-comparison';
import {RULES} from './engine';
import {fundamentalCheck} from './fundamental-policy';
import {buyCeiling} from './buy-ceiling';

export type Cause='buy'|'price'|'formula'|'reject'|'risk'|'room'|'research'|'refresh'|'numbers'|'data'|'events'|'cooldown'|'service';
/** Causes where the investor knows what to do today (buy, or a firm "not at this price / not this company"). */
export const DECIDED:Cause[]=['buy','price','formula','reject','risk','room'];
export const CAUSE_LABEL:Record<Cause,string>={
 buy:'Buy',price:'Too expensive today',formula:'Too expensive — research cannot change this',reject:'Company not supported',risk:'Too many warnings',room:'No cash or position room',
 research:'Waiting for first company review',refresh:'Waiting for review update',numbers:'Numbers need re-checking',data:'Waiting for fresh prices or screen',events:'Waiting for news check',cooldown:'Waiting period after a sale',service:'Service unavailable',
};
export type Source={label:string;value:string;from:string};
export type Trigger={text:string;when:string|null;price:number|null;gapPct:number|null};
export type Opportunity={ticker:string;name?:string;portfolio:string|null;currency:string;price:number|null;held:boolean;
 cause:Cause;decided:boolean;label:string;reason:string;trigger:Trigger;maxPrice:number|null;maxPriceFrom:string|null;
 amountINR:number;quantity:number;bound:FormulaBound;
 /** The cause the current workflow shows (no formula triage); kept for comparison. */
 currentCause:Cause;sources:Source[];queuePosition:number|null};
export type HoldingCall={ticker:string;portfolio:string;currency:string;price:number;call:'keep'|'trim'|'take-profit'|'review';label:string;changed:string;next:string;quantity:number|null;blockers:string[]};
export type ResearchState={enabled:boolean;perDay?:number;queue?:string[]};

const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const inr=(v:number)=>'₹'+v.toLocaleString('en-IN',{maximumFractionDigits:0});
const money=(v:number|null|undefined,c:string)=>positive(v)?(c==='INR'?'₹':c==='USD'?'$':'')+v.toLocaleString(c==='INR'?'en-IN':'en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
const day=(t:number)=>new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(t)+' IST';
const sym=(t:string)=>String(t).replace(/\.(NS|BO)$/,'');
const shares=(n:unknown)=>`${n} share${n===1?'':'s'}`;
const gap=(price:unknown,limit:unknown)=>positive(price)&&positive(limit)?(limit/price-1)*100:null;

/** Next exchange open (15-minute resolution; holidays from the reviewed calendar). */
export function nextSessionOpen(now:number,currency:string){
 const start=Math.ceil(now/900000)*900000;
 for(let t=start;t<now+15*86400000;t+=900000){const c=marketClock(t,currency),s=exchangeSession(c.date,currency);if(s&&c.minute>=s.open&&c.minute<s.close)return t;}
 return null;
}
/** When the research schedule would reach queue position `index` (0-based); null when paused. */
export function researchEta(index:number,research:ResearchState,now:number){
 if(!research.enabled||index<0)return null;
 const perSlot=Math.max(1,Math.round((research.perDay||RESEARCH_SCHEDULE.times.length*2)/RESEARCH_SCHEDULE.times.length));
 let slot=Math.floor(index/perSlot);
 const offset=330*60000,midnight=Math.floor((now+offset)/86400000)*86400000-offset;
 for(let d=0;d<400;d++){const date=midnight+d*86400000,weekday=new Date(date+offset).getUTCDay();if(weekday===0||weekday===6)continue;
  for(const m of RESEARCH_SCHEDULE.times){const t=date+m*60000;if(t<=now)continue;if(slot--===0)return t;}}
 return null;
}

function causeFor(key:string,allocated:boolean):Cause{
 if(allocated)return 'buy';
 if(['trade','sizing'].includes(key))return 'room';
 if(['valuation','return'].includes(key))return 'price';
 if(['reject','financial'].includes(key))return 'reject';
 if(key==='watch')return 'risk';
 if(['missing','queued','running','retry'].includes(key))return 'research';
 if(key==='financial-reconciliation')return 'numbers';
 if(['stale','return-pending','return-reconciliation','incomplete','valuation-missing'].includes(key))return 'refresh';
 if(['data','screen'].includes(key))return 'data';
 if(key==='events')return 'events';
 if(key==='cooldown')return 'cooldown';
 return 'service';
}

export function decisionBrief({snapshot,policy,research,portfolio='All portfolios',now=Date.now()}:{snapshot:any;policy:any;research:ResearchState;portfolio?:string;now?:number}){
 if(!snapshot?.portfolios||!policy?.candidates)throw Error('A portfolio snapshot and screen are required.');
 // Locked/hidden portfolios are excluded from every action, but their holdings still count as owned.
 const locked=new Set<string>((snapshot.hiddenPortfolios||[]).map((p:any)=>p.name));
 for(const p of snapshot.portfolios){const own=snapshot.holdings.filter((h:any)=>h.portfolio===p.name);if(p.locked||p.nonDiscretionary||own.length&&own.every((h:any)=>h.nonDiscretionary||h.locked))locked.add(p.name);}
 const portfolios=snapshot.portfolios.filter((p:any)=>!locked.has(p.name)&&(portfolio==='All portfolios'||p.name===portfolio));
 const owned=new Set<string>([...snapshot.holdings.map((h:any)=>issuer(h.ticker)),...(snapshot.hiddenPortfolios||[]).flatMap((p:any)=>(p.holdings||[]).map((h:any)=>issuer(typeof h==='string'?h:h.ticker)))]);
 const gates={...companyGateIndex(policy.candidates,snapshot.holdings),...(policy.companyGates||{})};
 // Stricter than the raw planner: a company already held anywhere, including a locked portfolio, is never a new idea.
 const planPolicy={...policy,candidates:policy.candidates.filter((c:any)=>!owned.has(issuer(c.ticker))||snapshot.holdings.some((h:any)=>h.ticker===c.ticker)),rulesBased:true,combinedTotal:snapshot.totals?.value??policy.combinedTotal,buyGates:{...(snapshot.buyGates||{}),...(policy.buyGates||{})}};

 // 1. Cash plan: the same planner and inputs as Deploy cash; India then US from one cash balance.
 const book=[...snapshot.holdings];
 type Plan={portfolio:string;cash:number;complete:boolean;allocations:any[];skipped:any[];left:number};
 const plans:Plan[]=portfolios.map((p:any):Plan=>{
  let cash=p.complete?Math.max(0,p.cash):0;const allocations:any[]=[],skipped:any[]=[];
  if(cash>0)for(const market of ['India','US']){
   const plan=planDiscovery({...p,cash},book,cash,market,planPolicy,ruleIdeas([p],planPolicy,now),{now});
   for(const a of plan.allocations){cash-=a.amount;allocations.push({...a,portfolio:p.name});book.push({ticker:a.ticker,portfolio:p.name,value:a.amount,action:'Hold',currency:a.currency});}
   skipped.push(...plan.skipped.map((s:any)=>({...s,portfolio:p.name})));
  }
  return {portfolio:p.name,cash:Math.max(0,p.cash),complete:!!p.complete,allocations,skipped,left:cash};
 });
 const allocations:any[]=plans.flatMap(p=>p.allocations);

 // Research queue order (estimated from the live ranking when the full queue is not supplied).
 const queue=research.queue||campaignQueue(campaignWork([],{...snapshot,events:policy.events},policy,policy.fundamentalReviews||{},policy.annualDocuments||[],{intent:'research-queue',campaignId:GLOBAL_QUEUE_ID},now).work,now).map((w:any)=>w.ticker);
 const perDay=research.perDay||RESEARCH_SCHEDULE.times.length*2;

 const opportunity=(row:any,decision:any,p:any,held:boolean):Opportunity=>{
  const mine=allocations.filter(a=>a.ticker===row.ticker&&(!held||a.portfolio===row.portfolio));
  const bound=formulaBound(row.price,row.currency,gates[row.ticker]?.intrinsic);
  let cause=causeFor(decision.key,mine.length>0);const currentCause=cause;
  // The binding formula value is always part of the buy limit: above it, waiting for research changes nothing today.
  if(!DECIDED.includes(cause)&&cause!=='cooldown'&&!researchCanChangeOutcome(bound))cause='formula';
  const limit=mine[0]?.buyLimit||decision.buyLimit||null,ccy=row.currency;
  const pos=queue.indexOf(row.ticker),eta=pos>=0?researchEta(pos,{...research,perDay},now):null;
  const queueText=pos<0?'It is not in the research queue.':research.enabled?`Research queue position ${pos+1}; expected ${day(eta!)}.`:`Research queue position ${pos+1}, but automatic research is paused, so this will not happen until it is resumed.`;
  const sessionAt=nextSessionOpen(now,ccy);
  let trigger:Trigger;
  switch(cause){
   case 'buy':trigger={text:`Buy at or below ${money(limit?.price,ccy)} (${limit?.binding||'buy limit'}).`,when:null,price:limit?.price??null,gapPct:gap(row.price,limit?.price)};break;
   case 'price':{
    if(limit){trigger={text:`Becomes a purchase candidate at or below ${money(limit.price,ccy)} — ${Math.abs(gap(row.price,limit.price)??0).toFixed(1)}% below today's ${money(row.price,ccy)}. Limit set by: ${limit.binding.toLowerCase()}.`,when:null,price:limit.price,gapPct:gap(row.price,limit.price)};break;}
    // No forecast yet: the lower of the researched entry and the binding formula value is necessary, not sufficient.
    const check=fundamentalCheck(planPolicy,row.ticker,row.price,row.metrics?.statementDate||row.fundamentals?.date,now);
    const base=buyCeiling(check.valuation?.maxEntry,gates[row.ticker]?.intrinsic).ceiling;
    trigger={text:`Too expensive even before a return forecast: the price must fall to ${money(base,ccy)} (${Math.abs(gap(row.price,base)??0).toFixed(1)}% lower; the lower of the researched entry and the formula valuation). A five-year forecast is then also needed before buying.`,when:null,price:base,gapPct:gap(row.price,base)};break;}
   case 'formula':trigger=bound.kind==='no-forecast'?{text:'Revisit when new annual statements arrive.',when:null,price:null,gapPct:null}:{text:`Not worth researching until the price is at or below ${money(bound.reachPrice,ccy)} (${Math.abs(gap(row.price,bound.reachPrice)??0).toFixed(1)}% lower) or new annual statements raise the formula valuation.`,when:null,price:bound.reachPrice,gapPct:gap(row.price,bound.reachPrice)};break;
   case 'reject':trigger={text:'Changes only if a later review, after material new evidence, supports the business.',when:null,price:null,gapPct:null};break;
   case 'risk':trigger={text:'Changes when the next review or event check clears enough warnings.',when:null,price:null,gapPct:null};break;
   case 'room':{const s=plans.flatMap(p=>p.skipped).find(s=>s.ticker===row.ticker);trigger={text:s?.reason||decision.detail||'Add cash or wait for position room.',when:null,price:null,gapPct:null};break;}
   case 'research':case 'refresh':case 'numbers':trigger={text:(cause==='research'?'Needs its first company review. ':cause==='numbers'?`The review's numbers do not reconcile (${decision.detail||decision.reason}). It needs a new review. `:`The saved review cannot be used under the current rules (${decision.detail||decision.reason}). `)+queueText+(bound.kind==='plausible'?` The formula allows today's price (indicative limit ${money(bound.reachPrice,ccy)}).`:''),when:eta?new Date(eta).toISOString():null,price:null,gapPct:null};break;
   case 'data':trigger={text:`${decision.detail||decision.reason} The next ${ccy==='INR'?'NSE':'US'} session opens ${sessionAt?day(sessionAt):'on the next trading day'}; the monitor refreshes prices and the screen during market hours.`,when:sessionAt?new Date(sessionAt).toISOString():null,price:null,gapPct:null};break;
   case 'events':trigger={text:`${decision.detail||decision.reason} The monitor rechecks news during market hours (next ${sessionAt?day(sessionAt):'trading day'}).`,when:sessionAt?new Date(sessionAt).toISOString():null,price:null,gapPct:null};break;
   case 'cooldown':{const until=row.buyGate?.cooldownUntil;trigger={text:(row.buyGate?.reasons||[decision.detail||decision.reason]).join(' '),when:until||null,price:row.buyGate?.target??null,gapPct:gap(row.price,row.buyGate?.target)};break;}
   default:trigger={text:decision.next||'Wait for the service to reconnect.',when:null,price:null,gapPct:null};
  }
  const sources:Source[]=[
   {label:'Price',value:money(row.price,ccy),from:row.quoteTime||row.quote?.time?`Exchange quote, ${day((row.quoteTime||row.quote.time)*1000)}`:'Exchange quote'},
   ...(limit?.limits||[]).map((l:any)=>({label:l.source,value:money(l.price,ccy),from:l.source==='Company valuation'?'Company review (AI-cited sources, checked in code)':l.source==='Formula valuation'?'Code: annual statements':l.source==='Five-year return and bear-case limits'?'Code: review forecast vs hurdle':l.source==='Re-entry price after the recorded sale'?'Your sale record and re-entry rule':'Code: screen price'})),
   ...(positive(bound.formulaValue)&&!limit?[{label:'Formula valuation',value:money(bound.formulaValue,ccy),from:`Code: annual statements to ${row.metrics?.statementDate||row.fundamentals?.date||'latest'}`}]:[]),
   ...mine.map(a=>({label:`Amount (${a.portfolio})`,value:`${inr(a.amount)} · ${shares(a.quantity)}`,from:'Cash plan: cash, position, household and sector caps'})),
  ];
  return {ticker:row.ticker,name:row.name,portfolio:held?row.portfolio:mine[0]?.portfolio??null,currency:ccy,price:positive(row.price)?row.price:null,held,cause,currentCause,decided:DECIDED.includes(cause),
   label:cause==='buy'?'Buy':CAUSE_LABEL[cause],reason:cause==='formula'?bound.reason:decision.reason,trigger,maxPrice:limit?.price??null,maxPriceFrom:limit?.binding??null,
   amountINR:mine.reduce((n,a)=>n+a.amount,0),quantity:mine.reduce((n,a)=>n+a.quantity,0),bound,sources,queuePosition:pos>=0?pos+1:null};
 };

 // Unowned stocks that passed the screen: one row per company (the first portfolio with an allocation, else the first in scope).
 const scope=new Set(portfolios.map((p:any)=>p.name));
 const fresh=policy.candidates.filter((c:any)=>c.status==='eligible'&&!owned.has(issuer(c.ticker)));
 const candidates=fresh.map((c:any)=>{
  const alloc=allocations.find(a=>a.ticker===c.ticker),p=portfolios.find((p:any)=>p.name===alloc?.portfolio)||portfolios.find((p:any)=>p.complete&&p.cash>0)||portfolios[0];
  const plan=p?{allocations:allocations.filter(a=>a.portfolio===p.name),skipped:plans.find(x=>x.portfolio===p.name)?.skipped||[],budget:p.cash}:undefined;
  return opportunity({...c,buyGate:p?planPolicy.buyGates[JSON.stringify([p.name,c.ticker])]:null},candidateDecision(c,planPolicy,snapshot,p,plan,now),p,false);
 });
 // Additions to holdings that pass the financial screen.
 const additions=snapshot.holdings.filter((h:any)=>scope.has(h.portfolio)&&!h.nonDiscretionary&&(h.baseAction||h.action)==='Add candidate').map((h:any)=>{
  const key=h.purchaseStep?.label==='Valuation incomplete'?'valuation-missing':h.purchaseStep?.state||'unavailable';
  return opportunity(h,{key,reason:h.purchaseStep?.reason||'',detail:h.purchaseStep?.reason||'',buyLimit:h.decision?.buyLimit,next:h.decision?.next},null,true);
 });
 const opportunities=[...candidates,...additions];

 // 2. Holdings: keep, trim, take profit or review. Locked holdings are listed separately.
 const calls:HoldingCall[]=snapshot.holdings.filter((h:any)=>scope.has(h.portfolio)&&!h.nonDiscretionary).map((h:any)=>{
  const action=decisionAction(h),pr=h.profitReview,blockers=(pr?.blockers||[]) as string[];
  const base={ticker:h.ticker,portfolio:h.portfolio,currency:h.currency,price:h.price,blockers};
  if(action==='Trim')return {...base,call:'trim',label:'Trim',quantity:h.quantity??null,changed:`Position is ${Number(h.weight).toFixed(1)}% of the portfolio, above the ${RULES.trimTrigger}% trim trigger.`,next:`Sell down toward ${RULES.single}%. The order check confirms the quantity.`};
  if(action==='Profit review')return {...base,call:'take-profit',label:'Consider taking some profit',quantity:pr?.quantity??null,changed:`Gain is ${Number(pr?.gainPct).toFixed(1)}%, at or above your ${pr?.threshold}% profit-review threshold.`,next:blockers.length?blockers.join(' '):`Review a partial sale of ${shares(pr?.quantity)} (${h.tradePolicy?.trimPct??20}%). A gain alone does not justify selling; the sale check, waiting periods and approval still apply.`};
  if(['Exit review','Thesis review'].includes(action)||h.purchaseStep?.state==='reject')return {...base,call:'review',label:'Review whether to keep',quantity:null,changed:h.purchaseStep?.state==='reject'?h.purchaseStep.reason:h.reasons?.[0]||'The latest checks flagged a concern.',next:'Read the concerns, then decide in Decisions. Nothing is sold automatically.'};
  return {...base,call:'keep',label:'Keep',quantity:null,changed:'',next:''};
 });

 // 3. Waiting: grouped by root cause, closest to changing first.
 const groups=(Object.keys(CAUSE_LABEL) as Cause[]).filter(c=>c!=='buy').map(cause=>{
  const items=opportunities.filter(o=>o.cause===cause).sort((a,b)=>(b.trigger.gapPct??-1e9)-(a.trigger.gapPct??-1e9)||(a.queuePosition??1e9)-(b.queuePosition??1e9)||a.ticker.localeCompare(b.ticker));
  return {cause,label:CAUSE_LABEL[cause],decided:DECIDED.includes(cause),count:items.length,items};
 }).filter(g=>g.count);

 const cash=plans.reduce((n,p)=>n+p.cash,0),proposed=allocations.reduce((n,a)=>n+a.amount,0);
 const researchable=opportunities.filter(o=>['research','refresh','numbers'].includes(o.cause));
 const promising=researchable.filter(o=>o.bound.kind==='plausible'||o.bound.kind==='needs-research');
 const lastEta=promising.map(o=>o.trigger.when).filter(Boolean).sort().at(-1)||null;
 const lastPos=Math.max(0,...promising.map(o=>o.queuePosition||0));
 const closest=opportunities.filter(o=>o.cause==='price'&&o.trigger.gapPct!==null).sort((a,b)=>b.trigger.gapPct!-a.trigger.gapPct!)[0];
 const reviews=calls.filter(c=>c.call!=='keep');

 const buyAnswer=allocations.length
  ?`Yes. ${allocations.length} purchase${allocations.length>1?'s':''} for ${inr(proposed)} of ${inr(cash)} available cash, each at or below its maximum price.`
  :`No. Keep ${inr(cash)} in cash today. ${opportunities.filter(o=>o.decided).length} of ${opportunities.length} stocks have a firm answer (too expensive, not supported, or no room); ${researchable.length} are waiting for company research${research.enabled?'':', and automatic research is paused'}.`;
 const ownAnswer=reviews.length?`Keep ${calls.length-reviews.length} holding${calls.length-reviews.length===1?'':'s'}. Look at ${reviews.length}: ${reviews.map(r=>`${sym(r.ticker)} (${r.label.toLowerCase()})`).join(', ')}.`:`Keep all ${calls.length} holdings. Nothing crossed a sale, trim or profit threshold.`;
 const steps:string[]=[];
 if(allocations.length)steps.push(`Check the ${allocations.length} proposed order${allocations.length>1?'s':''} in Deploy cash. The order check confirms the live price and quantity.`);
 if(reviews.length)steps.push(`Review ${reviews.map(r=>sym(r.ticker)).join(', ')} in Decisions.`);
 if(promising.length)steps.push(research.enabled
  ?`Research will reach the ${promising.length} stocks it can still help with by ${lastEta?day(Date.parse(lastEta)):'a later date'}.`
  :`Resume automatic research in Settings. ${promising.length} stocks could still reach a buy decision; at ${perDay} reviews a day, the last of them is ${lastPos?`number ${lastPos} in the queue, about ${Math.ceil(lastPos/perDay)} research day${lastPos>perDay?'s':''}`:'not yet queued'} after resuming.`);
 if(closest)steps.push(`Closest to its limit: ${sym(closest.ticker)} needs a ${Math.abs(closest.trigger.gapPct!).toFixed(1)}% lower price (${money(closest.trigger.price,closest.currency)}).`);
 if(!steps.length)steps.push('Nothing to do today.');

 return {asOf:new Date(now).toISOString(),portfolios:portfolios.map((p:any)=>p.name),excluded:[...locked],
  buy:{answer:buyAnswer,cash,proposed,allocations,plans},
  own:{answer:ownAnswer,calls,reviews,locked:snapshot.holdings.filter((h:any)=>scope.has(h.portfolio)&&h.nonDiscretionary).length},
  wait:{answer:groups.filter(g=>!g.decided).map(g=>`${g.count} ${g.label.toLowerCase()}`).join('; ')||'Nothing is waiting.',groups},
  next:steps,opportunities,
  metrics:{opportunities:opportunities.length,decided:opportunities.filter(o=>o.decided).length,waiting:opportunities.filter(o=>!o.decided).length,
   datedTrigger:opportunities.filter(o=>!o.decided&&o.trigger.when).length,researchable:researchable.length,promising:promising.length,
   byCause:Object.fromEntries(groups.map(g=>[g.cause,g.count])),proposed,cash,queue:queue.length}};
}
