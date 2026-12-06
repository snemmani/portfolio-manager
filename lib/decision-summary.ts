/** Investor-facing summaries only. These never authorise a trade or change quantities. */
import {decisionAction,profitSaleBlockers} from './trade-policy';
import type {purchaseLimit} from './buy-ceiling';
export type DecisionSummary={key:string;label:string;reason:string;next:string;group:'attention'|'buy'|'wait'|'quiet';priority:number;detail:string;purchaseReady:false;buyLimit?:ReturnType<typeof purchaseLimit>};
export function purchaseSummary(state:string,detail=''):DecisionSummary{
 const messages:Record<string,[string,string,string]>={
  locked:['Locked','This holding is excluded from trading.','No action needed.'],
  unavailable:['Updating decision','The latest checks are unavailable.','Wait for the connection to recover.'],
  documents:['Research delayed','The report library is temporarily unavailable.','The app needs to reconnect before checking purchases.'],
  queued:['Research in progress','This company is waiting for its scheduled review.','The result will appear here when the review finishes.'],
  running:['Research in progress','The company review is running.','The result will appear here when the review finishes.'],
  retry:['Research delayed','The last review did not finish. This is not a negative verdict on the company.','Retry the review when the research service is available.'],
  missing:['Research needed','There is not enough reviewed information to propose a purchase.','Complete the company review.'],
  stale:['Research needs updating','New information or an expired review needs checking.','Refresh the company review.'],
  reject:['Do not add','The company review does not support buying this stock.','Read the concerns before considering a change.'],
  'financial-reconciliation':['Numbers need checking','The financial figures or forecast assumptions do not agree.','Resolve the specific discrepancy shown in Details.'],
  'return-reconciliation':['Forecast needs updating','The return estimate no longer matches the information used to calculate it.','Update the forecast using the current information.'],
  'return-pending':['Return estimate needed','A reliable five-year return estimate is not available.','Complete the return estimate before buying.'],
  return:['Wait for a better return','The expected five-year return is below your target.','Wait for a lower price or stronger supported earnings.'],
  incomplete:['Research incomplete','Important evidence is still missing.','Resolve the missing evidence shown in Details.'],
  'valuation-missing':['Buy limit needed','A supported maximum buy price is missing.','Complete the valuation before considering a purchase.'],
  valuation:['Wait for a lower price','The current price is above the maximum supported buy price.','Wait until the price is within the buy limit.'],
  watch:['Wait — risks need review','The current risks do not support adding to this position.','Review the concerns before adding money.'],
  data:['Refresh prices or records','Prices or portfolio records are not reliable enough to size a trade.','Refresh the affected data before acting.'],
  screen:['Refresh the financial screen','The stock’s financial screen is missing, expired or failed.','Wait for a successful financial check for this stock.'],
  sizing:['Wait for cash or position room','No practical purchase fits this cash plan.','Check the cash or exposure limit below.'],
  cooldown:['Wait before buying again','The waiting period or conditions following a previous sale have not cleared.','Keep the existing waiting period and re-entry conditions.'],
  events:['News check needed','The company’s news or event check has not cleared.','Wait for fresh coverage or review the flagged event.'],
  financial:['Do not add now','Current financial or position limits do not support an addition.','Review the reason before changing the position.'],
  trade:['Consider buying','The company and price checks support a possible purchase.','Check available cash, position limits and the current order plan.'],
 };
 const [label,reason,next]=messages[state]||messages.incomplete;
 return {key:state,label,reason,next,detail,group:state==='trade'?'buy':state==='locked'?'quiet':'wait',priority:state==='trade'?2:4,purchaseReady:false};
}
export function holdingDecisionSummary(h:any,step:any):DecisionSummary{
 const action=decisionAction(h),base=purchaseSummary(step?.label==='Valuation incomplete'?'valuation-missing':step?.state||'unavailable',step?.reason||'');
 const make=(key:string,label:string,reason:string,next:string,priority:number):DecisionSummary=>({key,label,reason,next,group:'attention',priority,detail:(h.reasons||[]).join(' '),purchaseReady:false});
 if(h.nonDiscretionary||action==='Locked')return purchaseSummary('locked');
 if(h.invalid||h.quote?.stale||!Number.isFinite(h.price)||h.price<=0)return purchaseSummary('data',(h.reasons||[]).join(' '));
 // Sale review signals remain visible even when purchase research is missing or running.
 if(action==='Trim')return make('reduce','Reduce concentration',Number.isFinite(h.weight)?`This stock is ${h.weight.toFixed(1)}% of the portfolio. The trim target is 15%.`:'This stock is above your portfolio position limit.','Check how many shares to trim toward the target.',0);
 if(action==='Profit review'){
  const gain=h.profitReview?.gainPct,threshold=h.profitReview?.threshold;
  const blockers=profitSaleBlockers(h.profitReview,h.buyGate).map(s=>s.replace('re-entry watch from your last recorded sale','waiting period after your last sale').replace('trade cooldown','initial waiting period').replace('closes the watch','ends this restriction'));
  return make('profit','Review profit-taking',Number.isFinite(gain)&&Number.isFinite(threshold)?`Gain ${gain.toFixed(1)}%; your profit-review threshold is ${threshold}%.`:'This holding has crossed your profit-review threshold.',blockers.length?blockers.join(' '):'Check the proposed partial sale. Approval, waiting periods and all sale checks still apply.',1);
 }
 if(['Exit review','Thesis review'].includes(action)||step?.state==='reject')return make('review','Review this holding',step?.state==='reject'?step.reason||'The company review does not support owning this business.':h.reasons?.[0]||'The latest financial checks flagged a concern.','Review the business case before deciding whether to sell.',0);
 if(['unavailable','documents'].includes(step?.state)||!step)return base;
 if(action==='Hold')return {...base,key:'hold',label:'Hold',group:'quiet',priority:5,reason:'No change to this position is currently proposed.',next:step?.state==='trade'?'Keep monitoring the business and position size.':'Before adding: '+base.reason};
 return base;
}
/** A company's purchase status (for new-stock research and cash planning). */
export function companyDecisionSummary(check:any):DecisionSummary{
 const state=check?.clear?'trade':({'financial-reconciliation':'financial-reconciliation','return-reconciliation':'return-reconciliation','return-pending':'return-pending'} as Record<string,string>)[check?.status]||(check?.status==='supported'?'incomplete':check?.status)||'unavailable';
 return purchaseSummary(state,check?.reason||'');
}
