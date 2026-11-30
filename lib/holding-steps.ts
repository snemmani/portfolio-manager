import {holdingDecisionSummary,purchaseSummary} from './decision-summary';
import {fundamentalCheck,FUNDAMENTAL_POLICY} from './fundamental-policy';
import {companyGateIndex} from './jarvis-gates';
import {eventSafetyFor} from './event-policy';
import {purchaseLimit} from './buy-ceiling';
import {screenEvidence} from './screen-evidence';
import {isStale} from './engine';

export function holdingStep(h:any,policy:any,snapshot:any={},now=Date.now()){
 const step=(state:string,label:string,reason:string)=>({state,label,reason});
 if(h.nonDiscretionary)return step('locked','Locked', 'This holding is excluded from trading and research requests.');
 if(!policy)return step('unavailable','Checking next step…','Waiting for the current company-review status.');
 if(policy.unavailable)return step('unavailable','Review status unavailable','The review status could not be loaded. No purchase is approved; retry the status connection.');
 if(policy.annualDocumentsAvailable===false)return step('documents','Report library unavailable','The annual-report library must return before the current investment evidence can be checked.');
 const check=fundamentalCheck(policy,h.ticker,h.price,h.fundamentals?.date,now);
 const run=policy.current;
 if(['queued','running'].includes(run?.status)&&(run.scope||[]).includes(h.ticker))return step(run.status,run.status==='queued'?'Company review queued':'Company review running',run.status==='queued'?'The company is queued for research.':'The company review is running.');
 const saved=policy.fundamentalReviews?.[h.ticker];
 if(saved?.decision==='incomplete'&&!saved.sources?.length&&saved.gaps?.some((gap:string)=>/research attempt failed|research did not finish/i.test(gap)))return step('retry','Company review needs retry','The previous review stopped before establishing an investment case. Run company research again; no purchase is approved.');
 if(check.status==='missing')return step('missing','Company research pending',check.reason);
 if(check.status==='stale')return step('stale','Research update needed',check.reason);
 if(check.status==='reject')return step('reject','Case not supported',check.reason);
 if(check.status==='financial-reconciliation')return step('financial-reconciliation','Financial assumptions need reconciliation',check.reason);
 if(check.status==='return-reconciliation')return step('return-reconciliation','Return assumptions need reconciliation',check.reason);
 if(check.status==='return-pending')return step('return-pending','Return estimate pending',check.reason);
 if(check.status==='return')return step('return','Below the return hurdle',check.reason);
 if(check.status==='incomplete'||check.status==='watch'&&!check.review?.valuation?.maxEntry){
  const reasons=[check.reason,...(check.blockers||[]),...(check.review?.blockingReasons||[])].filter(Boolean),valuation=reasons.length>0&&reasons.every((s:string)=>/valuation|maximum entry|buy ceiling/i.test(s));
  return step('incomplete',valuation?'Valuation incomplete':'Evidence incomplete',check.reason);
 }
 if(check.status==='valuation')return step('valuation','Waiting for entry price',check.reason);
 if(check.status==='watch')return step('watch','Risk review needed',check.reason);
 if(!check.clear)return step('incomplete','Evidence incomplete',check.reason);
 if(h.invalid||h.quote?.stale||!Number.isFinite(h.price)||snapshot.portfolios?.some((p:any)=>!p.complete))return step('data','Price / records need refresh','Fresh prices and complete portfolio records are required before sizing a purchase.');
 if(h.buyGate&&!h.buyGate.allowed)return step('cooldown','Re-entry conditions pending',h.buyGate.reasons.join(' '));
 const limit=purchaseLimit(check,null,h.buyGate);
 if(!limit)return step('incomplete','Valuation incomplete','A usable maximum buy price is unavailable.');
 if(h.price>limit.price)return step('valuation','Waiting for entry price',`Wait for a price at or below ${limit.price.toFixed(2)} ${h.currency}.`);
 const event=eventSafetyFor(policy,h.ticker,now);
 if(!event.clear)return step('events','Company event check pending',event.reason);
 if(h.action!=='Add candidate')return step('financial','Financial / position checks pending',h.reasons?.join(' ')||'The current holding or position rules do not support additions.');
 return step('trade','Trade checks pending','Company research and valuation pass. Cash, exposure, current quotes and a valid technical setup must still pass before a purchase can be proposed.');
}
/** Display metadata only: preserve the executable action, trade gates and amounts. */
export function withHoldingSteps(snapshot:any,context:any){
 if(!snapshot)return snapshot;
 const policy=context?{...context,fundamentalPolicy:FUNDAMENTAL_POLICY,companyGates:companyGateIndex([],snapshot.holdings)}:null;
 const now=Date.now();
 return {...snapshot,decisionPolicy:policy,holdings:snapshot.holdings.map((h:any)=>{
  const purchaseStep=holdingStep(h,policy,snapshot,now);
  const buyLimit=h.nonDiscretionary||policy?.unavailable?null:purchaseLimit(fundamentalCheck(policy,h.ticker,h.price,h.fundamentals?.date,now),null,h.buyGate);
  return {...h,purchaseStep,decision:{...holdingDecisionSummary(h,purchaseStep),buyLimit}};
 })};
}

/** Turn the same purchase checks and allocation used by the cash plan into a next step. */
export function candidateDecision(candidate:any,policy:any,snapshot:any,portfolio?:any,plan?:any,now=Date.now()){
 const gate=portfolio&&policy?.buyGates?.[JSON.stringify([portfolio.name,candidate.ticker])];
 const check=fundamentalCheck(policy,candidate.ticker,candidate.price,candidate.metrics?.statementDate,now);
 const buyLimit=purchaseLimit(check,candidate,gate);
 const fresh=screenEvidence(candidate,policy,now).fresh;
 const row={...candidate,action:candidate.status==='eligible'?'Add candidate':'Watch',buyGate:gate,
  quote:{stale:candidate.stale||isStale(candidate.quoteTime,now,candidate.currency)},fundamentals:{date:candidate.metrics?.statementDate}};
 const step=holdingStep(row,policy?.fundamentalPolicy==='unavailable'?{unavailable:true}:policy,snapshot,now);
 let decision=holdingDecisionSummary(row,step);
 if(candidate.status==='rejected')decision=purchaseSummary('financial',candidate.gateReasons?.[0]);
 else if(row.quote.stale)decision=purchaseSummary('data','Wait for a fresh quote in the stock’s trading currency.');
 else if(step.state==='trade'){
  const sizing=plan?.skipped?.find((s:any)=>s.ticker===candidate.ticker);
  const allocation=plan?.allocations.find((a:any)=>a.ticker===candidate.ticker);
  if(!fresh)decision=purchaseSummary('screen','Refresh this stock’s screen and check the current financial figures.');
  else if(buyLimit&&candidate.price>buyLimit.price)decision=purchaseSummary('valuation',`The price is above the limit set by ${buyLimit.binding.toLowerCase()}.`);
  else if(plan&&!allocation)decision=purchaseSummary('sizing',plan.budget<=0?'Choose a positive budget from verified available cash.':sizing?.reason||plan.reason);
  else if(allocation)decision={...decision,detail:`${allocation.quantity.toLocaleString('en-IN',{maximumFractionDigits:4})} shares fit the budget and exposure limits at the current quote. Check the order price and quantity.`};
 }
 if(!fresh&&['valuation','return'].includes(decision.key))decision={...decision,detail:decision.detail+' The financial screen also needs refreshing.'};
 return {...decision,buyLimit};
}

/** Merge review evidence without refreshing screening timestamps, prices or portfolio limits. */
export function decisionResearchPolicy(discovery:any,policy:any,holdings:any[]=[],unavailable=false){
 if(!discovery)return undefined;
 const evidence:any={};
 for(const key of ['fundamentalReviews','events','eventAcks','documentPolicy','annualDocumentsAvailable','annualDocuments','current'])evidence[key]=policy?.[key];
 return {...discovery,...evidence,fundamentalPolicy:!policy||policy.unavailable||unavailable?'unavailable':FUNDAMENTAL_POLICY,companyGates:companyGateIndex(discovery.candidates||[],holdings)};
}
