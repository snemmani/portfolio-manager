import {existsSync,readFileSync} from 'node:fs';
import {decisionBrief,DECIDED} from '../lib/decision-brief';
import {withHoldingSteps,decisionResearchPolicy} from '../lib/holding-steps';
import {cashResearchCandidates} from '../lib/cash-research';
import {freshCashPortfolios,FRESH_CASH,campaignQueue,campaignWork,GLOBAL_QUEUE_ID} from '../lib/research-campaigns';
import {formulaBound} from '../lib/formula-bound';
import {companyGateIndex} from '../lib/jarvis-gates';
import {CURRENT_MATERIALITY} from '../lib/fundamental-policy';
import {comparisonReference,SHADOW_REFERENCE} from '../lib/holding-comparison';
import {US_SHADOW_REFERENCE} from '../lib/screen-comparison';
import {RETURN_POLICY} from '../lib/return-potential';
import {briefFixture,AT} from '../tests/brief-fixture';

// Replays local GET captures (snapshot.json = /api/portfolio, screen.json = /api/discovery,
// review.json = /api/analysis?holdings=1, optional status.json/campaigns.json) through the current
// and redesigned workflows. Offline: no network, AI, orders or writes. Prints aggregates only.
const folder=process.argv[2];
if(!folder)throw Error('Pass the capture folder.');
const read=(n:string)=>JSON.parse(readFileSync(`${folder}/${n}.json`,'utf8'));
const opt=(n:string)=>existsSync(`${folder}/${n}.json`)?read(n):null;

function withHurdle<T>(hurdles:{INR:number;USD:number}|null,fn:()=>T){
 if(!hurdles)return fn();const saved={...RETURN_POLICY.hurdles};
 try{Object.assign(RETURN_POLICY.hurdles,hurdles);return fn();}finally{Object.assign(RETURN_POLICY.hurdles,saved);}
}
const lowerHurdle={INR:comparisonReference(5,SHADOW_REFERENCE).returnToBeat,USD:comparisonReference(5,US_SHADOW_REFERENCE).returnToBeat};

function measure(b:ReturnType<typeof decisionBrief>){
 const o=b.opportunities,waits=o.filter(x=>!x.decided),curWaits=o.filter(x=>!DECIDED.includes(x.currentCause));
 const tally=(k:(x:any)=>string,xs:any[])=>xs.reduce((m:any,x)=>(m[k(x)]=(m[k(x)]||0)+1,m),{});
 return {
  opportunities:o.length,
  current:{decided:o.length-curWaits.length,waiting:curWaits.length,
   // The current screens give a price only for "too expensive"; waiting items get a generic next step.
   specificTrigger:o.filter(x=>x.currentCause==='price').length,byCause:tally(x=>x.currentCause,o)},
  redesigned:{decided:o.length-waits.length,waiting:waits.length,datedTrigger:waits.filter(x=>x.trigger.when).length,
   specificTrigger:o.filter(x=>x.trigger.price!==null||x.trigger.when||x.queuePosition!==null).length,byCause:tally(x=>x.cause,o)},
  cash:b.buy.cash,proposed:b.buy.proposed,allocations:b.buy.allocations.map((a:any)=>({ticker:a.ticker,portfolio:a.portfolio,amount:a.amount,max:a.buyLimit.price,binding:a.buyLimit.binding})),
  holdings:tally(c=>c.call,b.own.calls),holdingReviews:b.own.reviews.map(r=>({ticker:r.ticker,call:r.call,changed:r.changed})),
 };
}

function run(snapshot:any,policy:any,research:any,now:number){
 const clock=Date.now;Date.now=()=>now;
 try{
  const brief=()=>decisionBrief({snapshot,policy,research,now});
  const base=brief();
  const freshPolicy={...policy,candidates:policy.candidates.map((c:any)=>({...c,ruleAsOf:new Date(now-3600000).toISOString(),screenedAt:new Date(now-3600000).toISOString(),screenRefreshPending:false}))};
  const whatIf=(hurdles:any,pol:any)=>withHurdle(hurdles,()=>decisionBrief({snapshot,policy:pol,research,now}).buy.proposed);
  return {base,metrics:measure(base),researchRunning:measure(decisionBrief({snapshot,policy,research:{...research,enabled:true},now})).redesigned.datedTrigger,
   whatIf:{lowerHurdle:whatIf(lowerHurdle,policy),freshScreen:whatIf(null,freshPolicy),both:whatIf(lowerHurdle,freshPolicy),hurdles:lowerHurdle}};
 }finally{Date.now=clock;}
}

/** Research queue with and without formula triage (same ranking as campaignWork/campaignQueue, empty history). */
function queues(snapshot:any,policy:any,now:number){
 const clock=Date.now;Date.now=()=>now;
 try{
  const reviews=policy.fundamentalReviews||{},fresh=freshCashPortfolios(snapshot,now);
  const ranked=cashResearchCandidates(snapshot,{...policy,events:policy.events},reviews).map((c:any)=>({...c,
   priority:(c.researchScore||0)+((c.affordableFor||[]).some((n:string)=>fresh.has(n))?FRESH_CASH.bonus:0),
   tried:CURRENT_MATERIALITY.includes(reviews[c.ticker]?.policyVersion)?1:0,
   ready:CURRENT_MATERIALITY.includes(reviews[c.ticker]?.policyVersion)&&(c.reviewStatus==='reject'||c.returnPotential?.known&&['supported','valuation','return'].includes(c.reviewStatus))}));
  const order=(xs:any[])=>xs.filter(c=>!c.ready).sort((a,b)=>b.priority-a.priority).sort((a,b)=>a.tried-b.tried).map(c=>c.ticker);
  const before=order(ranked.filter((c:any)=>c.reviewStatus!=='reject'&&!c.returnPotential?.codeUnsupported&&(!c.returnPotential?.known||c.returnPotential?.passes)));
  const after=order(ranked.filter((c:any)=>c.researchEligible));
  const kind=Object.fromEntries(ranked.map((c:any)=>[c.ticker,c.formulaBound.kind]));
  const promising=after.filter(t=>['plausible','needs-research'].includes(kind[t]));
  const plausible=after.filter(t=>kind[t]==='plausible');
  const reach=(q:string[],set:string[])=>set.length?Math.ceil((Math.max(...set.map(t=>q.indexOf(t)))+1)/14):0;
  return {before:before.length,after:after.length,removed:before.length-after.length,top10Before:before.slice(0,10),
   plausible:plausible.length,promising:promising.length,
   daysToAllPlausible:{before:reach(before,plausible),after:reach(after,plausible)},
   plausibleInFirst28:{before:before.slice(0,28).filter(t=>kind[t]==='plausible').length,after:after.slice(0,28).filter(t=>kind[t]==='plausible').length},
   ruledOutInFirst28Before:before.slice(0,28).filter(t=>['above-formula','no-forecast'].includes(kind[t])).length};
 }finally{Date.now=clock;}
}

/** With the stored queue (work.json from research_campaigns.work_json, read-only copy): live order before, rebuilt order after triage. */
function liveQueues(work:any[],snapshot:any,policy:any,now:number){
 const clock=Date.now;Date.now=()=>now;
 try{
  const gates=companyGateIndex(policy.candidates,snapshot.holdings),price=Object.fromEntries(policy.candidates.map((c:any)=>[c.ticker,c]));
  const kind=(t:string)=>price[t]?formulaBound(price[t].price,price[t].currency,gates[t]?.intrinsic).kind:'unknown';
  const before=campaignQueue(work,now).map((w:any)=>w.ticker);
  const after=campaignQueue(campaignWork(work,{...snapshot,events:policy.events},policy,policy.fundamentalReviews||{},policy.annualDocuments||[],{intent:'research-queue',campaignId:GLOBAL_QUEUE_ID},now).work,now).map((w:any)=>w.ticker);
  const set=(q:string[],k:string[])=>q.filter(t=>k.includes(kind(t)));
  const reach=(q:string[],k:string[])=>{const xs=set(q,k);return xs.length?Math.ceil((q.indexOf(xs.at(-1)!)+1)/14):0;};
  const count=(q:string[])=>q.reduce((m:any,t)=>(m[kind(t)]=(m[kind(t)]||0)+1,m),{});
  return {before:before.length,after:after.length,composition:{before:count(before),after:count(after)},
   daysToAllPlausible:{before:reach(before,['plausible']),after:reach(after,['plausible'])},
   daysToAllThatCanChange:{before:reach(before,['plausible','needs-research','unlikely']),after:reach(after,['plausible','needs-research','unlikely'])},
   first28:{before:count(before.slice(0,28)),after:count(after.slice(0,28))},top10:{before:before.slice(0,10),after:after.slice(0,10)},order:after};
 }finally{Date.now=clock;}
}

const snapshot=read('snapshot'),screen=read('screen'),review=read('review'),status=opt('status'),campaigns=opt('campaigns');
const now=Math.max(Date.parse(snapshot.asOf),Date.parse(review.asOf));
const clock=Date.now;Date.now=()=>now;
const decorated=withHoldingSteps(snapshot,review);Date.now=clock;
const policy=decisionResearchPolicy(screen.discovery,decorated.decisionPolicy,decorated.holdings);
const work=opt('work');
const real=work?liveQueues(work,decorated,policy,now):null;
const live=run(decorated,policy,{enabled:status?status.enabled!==false:false,...(real?{queue:real.order}:{})},now);
const queue=real?Object.fromEntries(Object.entries(real).filter(([k])=>k!=='order')):queues(decorated,policy,now);
const liveTop=campaigns?.campaigns?.[0]?.queue?.map((q:any)=>q.ticker)||null;

const fx=briefFixture();
const fixture=run(fx.snapshot,fx.policy,{enabled:false},AT);

const b=live.base;
console.log(JSON.stringify({
 capturedAt:new Date(now).toISOString(),researchEnabled:status?.enabled??null,monitor:screen.monitor||null,
 live:{...live.metrics,whatIf:live.whatIf,datedTriggersIfResearchRuns:live.researchRunning,answers:{buy:b.buy.answer,own:b.own.answer,wait:b.wait.answer,next:b.next},
  waitGroups:b.wait.groups.map(g=>({cause:g.cause,count:g.count,examples:g.items.slice(0,3).map(o=>({ticker:o.ticker,trigger:o.trigger.text}))}))},
 queue:{source:real?'stored research_campaigns queue':'reconstructed (no history)',...queue,liveTop10:liveTop,storedMatchesLiveTop10:real&&liveTop?JSON.stringify(liveTop)===JSON.stringify((queue as any).top10.before):null},
 fixture:{...fixture.metrics,whatIf:fixture.whatIf,answers:{buy:fixture.base.buy.answer,own:fixture.base.own.answer,wait:fixture.base.wait.answer,next:fixture.base.next},
  cases:fixture.base.opportunities.map(o=>({ticker:o.ticker,current:o.currentCause,redesigned:o.cause,max:o.maxPrice,trigger:o.trigger.text}))},
},null,2));
