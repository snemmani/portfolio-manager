import {planDiscovery} from './discovery';
import {isStale} from './engine';
import {eventSafetyFor} from './event-policy';
import {fundamentalCheck, FUNDAMENTAL_POLICY} from './fundamental-policy';
import {companyGateIndex} from './jarvis-gates';
import {allowedExitPe, codeFutureValue, RETURN_POLICY} from './return-potential';

/** Trial assumptions only. The live purchase policy does not read this file. */
export const SHADOW_REFERENCE={
 indexPriceGrowth:.08, indexDividendYield:.0128, cashGrossYield:.066387,
 excessReturn:.01, modelGap:.20, positionBearBudget:.005, addedBearBudget:.01,
} as const;

export type Reference=Record<keyof typeof SHADOW_REFERENCE,number>;
type Check=ReturnType<typeof fundamentalCheck>;
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const pct=(n:number)=>(n*100).toFixed(2)+'%';
const annual=(ending:number,starting:number,years:number)=>Math.expm1(Math.log(ending/starting)/years);
const key=(h:any)=>JSON.stringify([h.portfolio,h.ticker]);
const rounded=(n:number)=>Math.round(n*100)/100;

export function checkReference(ref:Reference){
 if(!Object.values(ref).every(n=>Number.isFinite(n)&&n>=0&&n<=1)||ref.positionBearBudget>ref.addedBearBudget)throw Error('Invalid shadow comparison assumptions');
}

/** Like the existing stock estimate, index dividends use a flat net payment without reinvestment. */
export function comparisonReference(years:number,ref:Reference=SHADOW_REFERENCE){
 const tax=1-RETURN_POLICY.dividendTax;
 const index=annual((1+ref.indexPriceGrowth)**years+ref.indexDividendYield*tax*years,1,years);
 const cash=ref.cashGrossYield*tax;
 return {index,cash,returnToBeat:Math.max(index,cash)+ref.excessReturn};
}

/** Reuse existing business, valuation, evidence and anchor checks. Only the return
 *  selection and loss tolerance are replaced in the shadow comparison. */
export function shadowHolding(policy:any,h:any,at:number,ref:Reference=SHADOW_REFERENCE,currency:'INR'|'USD'='INR'){
 const current=fundamentalCheck(policy,h.ticker,h.price,h.fundamentals?.date,at);
 const business=fundamentalCheck(policy,h.ticker,undefined,h.fundamentals?.date,at,'business');
 const potential=current.returnPotential;
 const projection=current.review?.valuation?.returnProjection;
 const scenario=potential?.scenarios[1];
 const intrinsic=policy.companyGates?.[h.ticker]?.intrinsic;
 const baseTarget=potential?.known&&projection?Math.min(projection.year5Value,projection.year5Eps*allowedExitPe(projection)):null;
 const codeTarget=positive(baseTarget)?codeFutureValue(intrinsic,5):null;
 const years=scenario?.yearsRemaining;
 const dividend=scenario?.dividendIncome??0;
 const canCompare=positive(baseTarget)&&positive(years)&&positive(h.price)&&h.currency===currency;
 const estimated=canCompare?annual(baseTarget!+dividend,h.price,years!):null;
 const bearLoss=canCompare&&positive(projection?.year5BearValue)?Math.max(0,(h.price-Math.min(baseTarget!,projection.year5BearValue)-dividend)/h.price):null;
 const modelGap=positive(codeTarget)&&positive(baseTarget)?Math.abs(codeTarget/baseTarget-1):null;
 const benchmark=canCompare?comparisonReference(years!,ref):null;
 const excess=estimated!==null&&benchmark?estimated-Math.max(benchmark.index,benchmark.cash):null;
 const result=(check:Check)=>({current,shadow:check,estimated,baseTarget,codeTarget,modelGap,benchmark,excess,bearLoss});
 const verdict=(status:string,reason:string)=>result({...business,clear:false,status,reason});
 if(!business.clear)return result(business);
 if(current.status==='financial-reconciliation')return result(current);
 if(!potential?.known)return verdict('forecast',potential?.reason||'A current, source-backed five-year forecast and its downside are required.');
 if(!canCompare||bearLoss===null)return verdict('baseline',h.currency!==currency?`No comparison reference is configured for ${h.currency}.`:'A usable price, horizon and bear scenario are required.');
 const ceiling=business.valuation?.ceiling;
 if(!positive(ceiling)||h.price>ceiling)return verdict('valuation',positive(ceiling)?`Price ${h.price} exceeds the existing research/formula entry limit ${ceiling} ${currency}.`:'The existing research/formula entry limit could not be established.');
 if(modelGap!==null&&modelGap>ref.modelGap+1e-12)return verdict('model-review',`The year-five code and researched targets differ by ${pct(modelGap)}, beyond the shadow review limit of ${pct(ref.modelGap)}.`);
 if(excess===null||excess+1e-12<ref.excessReturn)return verdict('alternative',`Estimated ${pct(estimated!)} a year versus ${pct(benchmark!.index)} for the index scenario and ${pct(benchmark!.cash)} for cash. Requires ${pct(benchmark!.returnToBeat)}.`);
 return result({...business,clear:true,status:'supported',reason:`Estimated ${pct(estimated!)} a year clears the ${pct(benchmark!.returnToBeat)} comparison hurdle. Sizing still checks downside and portfolio limits.`});
}

export function comparisonPortfolio(snapshot:any,reviews:any){
 if(!Array.isArray(snapshot?.holdings)||!Array.isArray(snapshot?.portfolios)||!reviews?.fundamentalReviews||!Array.isArray(reviews?.annualDocuments))throw Error('Expected a portfolio and holding-review capture');
 const times=[Date.parse(snapshot.asOf),Date.parse(reviews.asOf)];
 if(!times.every(Number.isFinite)||Math.abs(times[0]-times[1])>180000)throw Error('Portfolio and company evidence must be captured within three minutes of one another');
 const at=Math.max(...times);
 const locked=new Set((snapshot.hiddenPortfolios||[]).map((p:any)=>p.name));
 for(const p of snapshot.portfolios){
  const positions=snapshot.holdings.filter((h:any)=>h.portfolio===p.name);
  if(p.locked||p.nonDiscretionary||positions.length&&positions.every((h:any)=>h.nonDiscretionary||h.locked))locked.add(p.name);
 }
 const portfolios:any[]=snapshot.portfolios.filter((p:any)=>!locked.has(p.name));
 if(new Set(portfolios.map((p:any)=>p.name)).size!==portfolios.length||portfolios.some((p:any)=>!Number.isFinite(p.cash)||!Number.isFinite(p.value)))throw Error('Unusable portfolio cash or household value');
 const included=new Set(portfolios.map((p:any)=>p.name));
 const holdings:any[]=snapshot.holdings.filter((h:any)=>included.has(h.portfolio));
 if(new Set(holdings.map(key)).size!==holdings.length)throw Error('Duplicate holding records in capture');
 const combinedTotal=portfolios.reduce((sum:number,p:any)=>sum+p.value,0);
 const householdComplete=portfolios.every((p:any)=>p.complete&&p.value>0)&&holdings.every((h:any)=>!h.invalid&&positive(h.price)&&Number.isFinite(h.value)&&h.value>=0&&!h.quote?.stale&&!isStale(h.quote?.time,at,h.currency));
 return {at,locked,portfolios,holdings,combinedTotal,householdComplete};
}

export function compareHoldings(snapshot:any,reviews:any,ref:Reference=SHADOW_REFERENCE){
 checkReference(ref);
 const {at,locked,portfolios,holdings,combinedTotal,householdComplete}=comparisonPortfolio(snapshot,reviews);
 const policy={...reviews,asOf:reviews.asOf,fx:snapshot.fx,fundamentalPolicy:FUNDAMENTAL_POLICY,companyGates:companyGateIndex([],holdings),combinedTotal,householdComplete,rulesBased:true,buyGates:{...(snapshot.buyGates||{})},candidates:[]};
 for(const h of holdings)if(h.buyGate&&!policy.buyGates[key(h)])policy.buyGates[key(h)]=h.buyGate;
 const shared=(h:any)=>{
  if(h.locked||h.nonDiscretionary)return 'Locked holding.';
  if(!householdComplete)return 'Household pricing or transaction records are incomplete.';
  if(h.invalid||h.quote?.stale||isStale(h.quote?.time,at,h.currency)||!positive(h.price))return 'Fresh prices and complete records are required.';
  const gate=policy.buyGates[key(h)];
  if(gate&&!gate.allowed)return gate.reasons?.join(' ')||'Re-entry blocked.';
  if(gate?.active&&positive(gate.target)&&h.price>gate.target)return 'The quote is above the approved re-entry price.';
  const active=reviews.current;
  if((active?.scope||[]).includes(h.ticker)&&['queued','running'].includes(active?.status))return 'A company review is currently in progress.';
  const event=eventSafetyFor(policy,h.ticker,at);
  if(!event.clear)return event.reason;
  if(h.action!=='Add candidate')return `Holding decision is ${h.action}. ${(h.reasons||[]).join(' ')}`.trim();
  return null;
 };
 const rows=holdings.map((h:any)=>({h,blocker:shared(h),...shadowHolding(policy,h,at,ref)}));
 const rowByKey=new Map(rows.map(r=>[key(r.h),r] as const));
 const plan=(shadow:boolean)=>{
  // Simulated additions increase existing and household exposure without changing net portfolio value.
  const simulated=holdings.map((h:any)=>({...h}));
  const aggregate=new Map<string,number>();
  for(const h of simulated)aggregate.set(h.ticker,(aggregate.get(h.ticker)||0)+(h.value||0));
  const outputs=[];
  for(const p of portfolios){
   let cash=Math.max(0,p.cash),addedBearLoss=0;
   const allocations:any[]=[],skips:any[]=[];
   const commit=(items:any[])=>{for(const a of items){
    cash-=a.amount;aggregate.set(a.ticker,(aggregate.get(a.ticker)||0)+a.amount);
    const h=simulated.find((h:any)=>h.portfolio===p.name&&h.ticker===a.ticker);
    if(h)h.value+=a.amount;
    allocations.push(a);
   }};
   const positions=()=>simulated.map((h:any)=>({...h,aggregateValue:aggregate.get(h.ticker),action:rowByKey.get(key(h))!.blocker?'Hold':h.action}));
   if(!shadow){
    for(const market of ['India','US']){
     const batch=planDiscovery({...p,cash},positions(),cash,market,policy,[],{now:at});
     skips.push(...batch.skipped);commit(batch.allocations);
    }
   }else{
    const ranked=rows.filter(r=>r.h.portfolio===p.name&&!r.blocker&&r.shadow.clear).sort((a,b)=>b.excess!-a.excess!||a.bearLoss!-b.bearLoss!||a.h.ticker.localeCompare(b.h.ticker));
    for(const r of ranked){
     const loss=r.bearLoss!;
     const positionRoom=loss>0?Math.max(0,p.value*ref.positionBearBudget/loss-r.h.value):Infinity;
     const portfolioRoom=loss>0?Math.max(0,p.value*ref.addedBearBudget-addedBearLoss)/loss:Infinity;
     const room=Math.min(cash,positionRoom,portfolioRoom);
     const batch=planDiscovery({...p,cash},positions().map((h:any)=>key(h)===key(r.h)?h:{...h,action:'Hold'}),cash,'India',policy,[],{now:at,checkHolding:()=>r.shadow,additionLimit:()=>({room,reason:'Modeled downside limit'})});
     skips.push(...batch.skipped);commit(batch.allocations);
     addedBearLoss+=batch.allocations.reduce((n:number,a:any)=>n+a.amount*loss,0);
    }
   }
   outputs.push({portfolio:p.name,starting:rounded(Math.max(0,p.cash)),cashLeft:rounded(cash),spent:rounded(allocations.reduce((n,a)=>n+a.amount,0)),allocations,skips,modeledAddedBearLoss:rounded(addedBearLoss)});
  }
  return outputs;
 };
 const current=plan(false),shadow=plan(true);
 const positionRows=rows.map(r=>{
  const outcome=(mode:'current'|'shadow')=>{
   const check=r[mode],plan=(mode==='shadow'?shadow:current).find(p=>p.portfolio===r.h.portfolio)!;
   const allocation=plan.allocations.find(a=>a.ticker===r.h.ticker);
   const skip=plan.skips.find(s=>s.ticker===r.h.ticker);
   return {companyCheck:check.status,eligible:!!check.clear&&!r.blocker,sized:!!allocation,quantity:allocation?.quantity??0,spend:allocation?.amount??0,reason:!check.clear?check.reason:r.blocker||skip?.reason||check.reason};
  };
  return {ticker:r.h.ticker,portfolio:r.h.portfolio,price:r.h.price,action:r.h.action,current:outcome('current'),shadow:outcome('shadow'),researchReturn:r.estimated,appliedReturn:r.current.returnPotential?.scenarios[1]?.cagr??null,year5ResearchTarget:r.baseTarget,year5CodeTarget:r.codeTarget,modelGap:r.modelGap,bearLoss:r.bearLoss,reference:r.benchmark,entryLimit:r.shadow.valuation?.ceiling??null,sharedBlocker:r.blocker};
 });
 return {asOf:new Date(at).toISOString(),quoteSnapshot:snapshot.asOf,reference:comparisonReference(5,ref),assumptions:ref,excluded:[...locked],householdComplete,combinedTotal,current,shadow,positions:positionRows};
}
