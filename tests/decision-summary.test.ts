import assert from 'node:assert/strict';
import {holdingDecisionSummary as summary,companyDecisionSummary,purchaseSummary} from '../lib/decision-summary';
import {withHoldingSteps,decisionResearchPolicy} from '../lib/holding-steps';
import {storedFundamental} from './fundamental-fixture.mjs';
const h:any={ticker:'TEST.NS',portfolio:'Test',action:'Add candidate',price:100,currency:'INR',quote:{stale:false},reasons:[],buyGate:{allowed:true},fundamentals:{date:'2026-03-31'}};
const r:any=storedFundamental(h.ticker,'INR',150);r.policyVersion='materiality-v3';r.blockingReasons=[];r.warnings=[];
const context={fundamentalReviews:{[h.ticker]:r},events:{[h.ticker]:{ok:true,checkedAt:new Date().toISOString(),issues:[]}},annualDocumentsAvailable:true};
const snapshot={holdings:[h],portfolios:[{name:'Test',complete:true}]};
const before=JSON.stringify(snapshot);
assert.equal(withHoldingSteps(snapshot,context).holdings[0].decision.label,'Consider buying');
assert.equal(withHoldingSteps(snapshot,{unavailable:true}).holdings[0].decision.label,'Updating decision');
assert.equal(withHoldingSteps(snapshot,{...context,annualDocumentsAvailable:false}).holdings[0].decision.label,'Research delayed');
assert.equal(JSON.stringify(snapshot),before,'Presentation must not change the portfolio or trade gates');
assert.equal(summary({...h,action:'Hold'},{state:'return'}).label,'Hold');
assert.match(summary({...h,action:'Hold'},{state:'return'}).next,/Before adding/);
assert.equal(summary({...h,action:'Hold'},{state:'reject'}).group,'attention');
assert.equal(companyDecisionSummary({status:'supported',clear:false}).group,'wait');
assert.equal(purchaseSummary('retry').label,'Research delayed');
for(const state of ['missing','running','queued','incomplete','valuation','return','return-pending','return-reconciliation','financial-reconciliation','unavailable','documents','cooldown','events','trade','reject']){
 for(const action of ['Hold','Add candidate','Trim','Exit review','Thesis review','Watch']){
  for(const profit of [false,true])for(const locked of [false,true]){
   const row={...h,action,nonDiscretionary:locked,profitReview:{triggered:profit,gainPct:26,threshold:25,cooldownUntil:'2026-11-17T18:29:59Z'}};
   const d=summary(row,{state});
   assert.equal(d.purchaseReady,false,'Display never authorises an order');
   if(locked)assert.equal(d.label,'Locked');
   else if(action==='Trim')assert.equal(d.label,'Reduce concentration');
   else if(['Exit review','Thesis review'].includes(action))assert.equal(d.label,'Review this holding');
   else if(profit){assert.equal(d.label,'Review profit-taking');assert.match(d.next,/17 Nov 2026/);}
   assert(d.label&&d.reason&&d.next);
  }
 }
}
for(const price of [NaN,Infinity,0,-1])assert.equal(summary({...h,price},{state:'trade'}).key,'data');
assert.equal(summary({...h,quote:{stale:true}},{state:'trade'}).key,'data');
console.log('PASS: shared decisions preserve actions, quantities, lock exclusions, sale priority, service failure distinctions, dated cooldowns and fail-closed purchase labels across 384 combinations.');

const oldScreen={asOf:'2020-01-01T00:00:00Z',fx:85,householdComplete:false,buyGates:{locked:{allowed:false}},candidates:[]};
const merged=decisionResearchPolicy(oldScreen,{...context,asOf:new Date().toISOString(),householdComplete:true,fx:99});
assert.equal(merged.asOf,oldScreen.asOf,'Loading review evidence must never make an expired screen fresh');
assert.equal(merged.fx,85);assert.equal(merged.householdComplete,false);assert.equal(merged.buyGates,oldScreen.buyGates);
assert.equal(decisionResearchPolicy(oldScreen,null).fundamentalPolicy,'unavailable');
assert.equal(decisionResearchPolicy(oldScreen,context,[],true).fundamentalPolicy,'unavailable');
