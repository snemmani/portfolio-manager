import {planDiscovery} from './discovery';
import {isStale} from './engine';
import {eventSafetyFor, ruleIdeas} from './event-policy';
import {FUNDAMENTAL_POLICY} from './fundamental-policy';
import {checkReference, comparisonPortfolio, comparisonReference, shadowHolding, SHADOW_REFERENCE, type Reference} from './holding-comparison';
import {companyGateIndex} from './jarvis-gates';
import {screenEvidence} from './screen-evidence';

// US inputs are separate from the INR case. Both use the same modeled price-growth
// assumption and the same dividend/interest haircut for apples-to-apples scenarios.
export const US_SHADOW_REFERENCE={...SHADOW_REFERENCE,indexDividendYield:.0111,cashGrossYield:.046};
type MarketCurrency='INR'|'USD';
type References=Record<MarketCurrency,Reference>;
const MARKET={INR:'India',USD:'US'} as const;
const EXCHANGE={INR:'IN',USD:'US'} as const;
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const round=(n:number)=>Math.round(n*100)/100;

// Known US ADRs of NSE names. Unknown cross-listings are not guessed from names.
const AD_R:Record<string,string>={INFY:'INFY.NS',IBN:'ICICIBANK.NS',HDB:'HDFCBANK.NS',WIT:'WIPRO.NS',RDY:'DRREDDY.NS'};
const symbol=(v:unknown)=>String(v||'').toUpperCase().replace(/\.BO$/,'.NS');
export const issuer=(v:unknown)=>{const t=symbol(v);return Object.hasOwn(AD_R,t)?AD_R[t]:t;};

/** A read-only, holdings-aware comparison using the screen as actually served. */
export function compareScreen(snapshot:any,payload:any,reviews:any,references:References={INR:SHADOW_REFERENCE,USD:US_SHADOW_REFERENCE}){
 checkReference(references.INR);checkReference(references.USD);
 const {at,locked,portfolios,holdings,combinedTotal,householdComplete}=comparisonPortfolio(snapshot,reviews);
 const source=payload?.discovery;
 if(payload?.rulesBased!==true||!Array.isArray(source?.candidates)||source.fundamentalPolicy!==FUNDAMENTAL_POLICY)throw Error('A rules-based discovery payload is required');
 const owned=new Set<string>([...snapshot.holdings.map((h:any)=>issuer(h.ticker)),...(snapshot.hiddenPortfolios||[]).flatMap((p:any)=>(p.holdings||[]).map((h:any)=>issuer(typeof h==='string'?h:h.ticker)))]);
 const ownedExcluded:string[]=[], seen=new Set<string>();
 const candidates:any[]=source.candidates.filter((c:any)=>{
  const t=symbol(c.ticker);if(!t||seen.has(t))throw Error('Missing or duplicate screen symbol');seen.add(t);
  if(owned.has(issuer(t))){ownedExcluded.push(c.ticker);return false;}
  return true;
 });
 const freshFx=positive(source.fx)&&positive(snapshot.fxTime)&&!isStale(snapshot.fxTime,at,'FX');
 const policy={...source,...reviews,asOf:source.asOf,candidates,fx:freshFx?source.fx:null,combinedTotal,householdComplete:householdComplete&&source.householdComplete!==false,companyGates:companyGateIndex(candidates,holdings),buyGates:{...source.buyGates,...snapshot.buyGates},rulesBased:true,fundamentalPolicy:FUNDAMENTAL_POLICY};
 const rows=candidates.map(c=>{
  const currency:MarketCurrency=c.currency==='USD'?'USD':'INR',ref=references[currency];
  const study=shadowHolding(policy,{...c,fundamentals:{date:c.metrics?.statementDate}},at,ref,currency);
  const event=eventSafetyFor(policy,c.ticker,at);
  const screenFresh=screenEvidence(c,source,at).fresh;
  const quoteFresh=positive(c.price)&&!c.stale&&!isStale(c.quoteTime,at,c.currency);
  const drift=positive(c.researchPrice)&&positive(c.price)?c.price/c.researchPrice-1:null;
  const blockers:string[]=[];
  if(c.status!=='eligible')blockers.push(`${c.status==='rejected'?'Rejected by financial screen':'Screen watchlist'}. ${c.gateReasons?.[0]||''}`.trim());
  if(!screenFresh)blockers.push('Financial screen is older than six hours, future-dated or unavailable.');
  if(!quoteFresh)blockers.push('A fresh, verified quote is required.');
  if(c.currency!==currency||c.market!==EXCHANGE[currency])blockers.push('Exchange or trading currency mismatch.');
  if(currency==='USD'&&!freshFx)blockers.push('A fresh USD/INR conversion is required.');
  if(drift!==null&&c.price>c.researchPrice*1.05)blockers.push('Price rose by more than 5% from the screened price; refresh the entry check.');
  if(['queued','running'].includes(reviews.current?.status)&&(reviews.current.scope||[]).includes(c.ticker))blockers.push('Company research is in progress.');
  if(!event.clear)blockers.push(event.reason);
  return {candidate:c,currency,ref,screenFresh,quoteFresh,drift,blockers,eventStatus:event.status,...study};
 });
 const byTicker=new Map(rows.map(r=>[r.candidate.ticker,r]));
 const gateReason=(p:any,c:any)=>{
  if(!policy.householdComplete)return 'Household pricing or transaction records are incomplete.';
  if(!p.complete||!positive(p.cash))return 'The portfolio has no verified available cash.';
  const gate=policy.buyGates[JSON.stringify([p.name,c.ticker])];
  if(gate&&!gate.allowed)return gate.reasons?.join(' ')||'Re-entry blocked.';
  if(gate?.active&&positive(gate.target)&&c.price>gate.target)return 'Quote is above the approved re-entry price.';
  return null;
 };
 const companyPass=(r:typeof rows[number],mode:'current'|'shadow')=>r[mode].clear&&r.blockers.length===0;
 const run=(mode:'current'|'shadow')=>{
  // Keep all discretionary exposures while excluding additions to existing positions.
  const book=holdings.map(h=>({...h,action:'Hold'}));
  return portfolios.map(p=>{
   let cash=Math.max(0,p.cash),modeledLoss=0;
   const allocations:any[]=[],skips:any[]=[];
   const commit=(batch:ReturnType<typeof planDiscovery>)=>{
    skips.push(...batch.skipped);
    for(const a of batch.allocations){
     const r=byTicker.get(a.ticker)!;const c=r.candidate;
     cash-=a.amount;allocations.push(a);
     book.push({ticker:c.ticker,portfolio:p.name,sector:c.sector,category:c.category,value:a.amount,action:'Hold',currency:c.currency});
     if(mode==='shadow')modeledLoss+=a.amount*r.bearLoss!;
    }
   };
   if(mode==='current'){
    const ideas=ruleIdeas([p],policy,at).filter(i=>i.decision==='enter'&&companyPass(byTicker.get(i.ticker)!,'current')&&!gateReason(p,byTicker.get(i.ticker)!.candidate));
    for(const market of ['India','US'])commit(planDiscovery({...p,cash},book,cash,market,policy,ideas,{now:at}));
   }else{
    const ranked=rows.filter(r=>companyPass(r,'shadow')&&!gateReason(p,r.candidate)).sort((a,b)=>b.excess!-a.excess!||a.bearLoss!-b.bearLoss!||a.candidate.ticker.localeCompare(b.candidate.ticker));
    for(const r of ranked){
     const c=r.candidate,loss=r.bearLoss!;
     const nameRoom=loss>0?p.value*r.ref.positionBearBudget/loss:cash;
     const portfolioRoom=loss>0?(p.value*r.ref.addedBearBudget-modeledLoss)/loss:cash;
     const room=Math.max(0,Math.min(cash,nameRoom,portfolioRoom));
     const idea={portfolio:p.name,ticker:c.ticker,market:c.market,decision:'enter',targetWeightPct:Math.min(5,r.shadow.positionCapPct||5),conviction:'low',thesis:r.shadow.reason};
     commit(planDiscovery({...p,cash},book,cash,MARKET[r.currency],policy,[idea],{now:at,checkNew:()=>r.shadow,additionLimit:()=>({room,reason:'Modeled downside limit'})}));
    }
   }
   return {portfolio:p.name,starting:round(Math.max(0,p.cash)),spend:round(allocations.reduce((n,a)=>n+a.amount,0)),cashLeft:round(Math.max(0,cash)),allocations,skips,modeledLoss:round(modeledLoss)};
  });
 };
 const current=run('current'),shadow=run('shadow');
 const screened=rows.map(r=>{
  const c=r.candidate;
  const outcome=(mode:'current'|'shadow')=>({status:r[mode].status,reason:r[mode].reason,investmentPass:r[mode].clear,companyPass:companyPass(r,mode),eligiblePortfolios:portfolios.filter(p=>companyPass(r,mode)&&!gateReason(p,c)).map(p=>p.name),allocations:(mode==='current'?current:shadow).flatMap(p=>p.allocations.filter(a=>a.ticker===c.ticker).map(a=>({portfolio:p.portfolio,...a})))});
  return {ticker:c.ticker,name:c.name,market:c.market,currency:c.currency,screenStatus:c.status,price:c.price,quoteFresh:r.quoteFresh,screenFresh:r.screenFresh,entryLimit:r.shadow.valuation?.ceiling??null,appliedReturn:r.current.returnPotential?.scenarios[1]?.cagr??null,researchedReturn:r.estimated,modelGap:r.modelGap,bearLoss:r.bearLoss,savedReview:!!r.current.review,savedProjection:!!r.current.review?.valuation?.returnProjection,sharedBlockers:r.blockers,eventStatus:r.eventStatus,current:outcome('current'),shadow:outcome('shadow')};
 });
 return {asOf:new Date(at).toISOString(),screenAsOf:source.asOf,screenMonitor:payload.monitor||null,heldCount:owned.size,excludedOwned:ownedExcluded,excludedPortfolios:[...locked],householdComplete:policy.householdComplete,benchmarks:{INR:comparisonReference(5,references.INR),USD:comparisonReference(5,references.USD)},current,shadow,screened};
}
