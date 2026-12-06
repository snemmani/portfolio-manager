import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {storedFundamental,withFinancialAssumptions} from './fundamental-fixture.mjs';
import {planDiscovery} from '../lib/discovery';
import {ruleIdeas} from '../lib/event-policy';
import {executionFromContext} from '../lib/execution-engine';
import {fundamentalCheck} from '../lib/fundamental-policy';
import * as steps from '../lib/holding-steps';
import {holdingDecisionSummary} from '../lib/decision-summary';
import {campaignWork} from '../lib/research-campaigns';
import {comparisonReference} from '../lib/holding-comparison';
import {RETURN_POLICY} from '../lib/return-potential';
import {decorateTrades,DEFAULT_TRADE_POLICY,tradeKey} from '../lib/trade-policy';
import {companyGateIndex,GATE_POLICY} from '../lib/jarvis-gates';
import * as ceiling from '../lib/buy-ceiling';
import * as values from '../lib/review-values';

// Run against the pre-change working tree with --baseline using a local copy of this file.
const baseline=process.argv.includes('--baseline');
const at=Date.parse('2026-11-30T09:30:00Z'),clock=Date.now;
Date.now=()=>at;
const iso=(hours=0)=>new Date(at+hours*3600000).toISOString();
const period='2026-03-31',quoteTime=at/1000-30;

function candidate(ticker:string,price=100,hours=-3){
 return {ticker,price,researchPrice:price===100?98.71:price,quoteTime,screenedAt:iso(hours),currency:'INR',market:'IN',
  status:'eligible',screenPolicy:GATE_POLICY,sector:'Technology',category:'B',stale:false,metrics:{statementDate:period,roce:22},
  gateReasons:[],evidenceGaps:[]};
}
function review(ticker:string,maxEntry=115,target=237.5,bear=122){
 const value:any=storedFundamental(ticker,'INR',maxEntry);
 value.statementPeriod=period;
 value.annuals.forEach((row:any,i:number)=>{row.period=`${2022+i}-03-31`;});
 Object.assign(value,{researchedAt:iso(),expiresAt:iso(30*24),policyVersion:'materiality-v3',blockingReasons:[],warnings:[],eventFingerprint:'clear'});
 value.sources.forEach((s:any)=>{s.publishedAt=s.kind==='annual_report'?'2026-06-25':iso();});
 Object.assign(value.valuation.returnProjection,{asOf:iso(),epsNow:7,year5Value:target,year3Value:172,
  year5Eps:target/19,exitPe:19,historicalMedianPe:19,peAtReview:14.3,priceAtReview:100,year5BearValue:bear,dividendPerShare:0});
 if(target<172)value.valuation.returnProjection.year3Value=148;
 withFinancialAssumptions(value);
 value.financialAssumptions.multipleEvidence.period='2022-03-31 to 2026-03-31';
 return value;
}
function holding(ticker:string,price:number,action='Hold'){
 return {ticker,price,avg:100,shares:20,lots:[{date:'2026-09-01',shares:20,cost:100}],portfolio:'Test',currency:'INR',fx:1,
  value:price*20,sector:'Technology',category:'B',historyKey:'synthetic lots',action,quote:{time:quoteTime,stale:false},
  lastBuy:'2026-09-01',fundamentals:{date:period},reasons:['Latest company figures and position size were checked.'],risks:[]};
}
const candidates=[
 candidate('BUY.NS'),candidate('EXPENSIVE.NS',120),candidate('MISSING.NS'),candidate('CONFLICT.NS'),
 candidate('STALESCREEN.NS',100,-7),{...candidate('FAILEDQUOTE.NS'),stale:true},candidate('HURDLE.NS'),
];
const holdings=[holding('KEEP.NS',108),holding('PROFIT.NS',226),{...holding('LOCKED.NS',100,'Locked'),nonDiscretionary:true}];
const seed={asOf:iso(),portfolios:[{name:'Test',cash:10000,value:100000,complete:true,holdings}],holdings,
 tradeHistory:[],totals:{value:100000},fx:90};
const snap=decorateTrades(seed,DEFAULT_TRADE_POLICY);
const fundamentalReviews=Object.fromEntries([...candidates,...holdings].filter(c=>c.ticker!=='MISSING.NS').map(c=>[c.ticker,review(c.ticker)]));
fundamentalReviews['EXPENSIVE.NS']=review('EXPENSIVE.NS',110,260,110);
fundamentalReviews['HURDLE.NS']=review('HURDLE.NS',115,170,108);
fundamentalReviews['CONFLICT.NS'].financialAssumptions.payoutRatio=.25;
const events=Object.fromEntries([...candidates,...holdings].map(c=>[c.ticker,{ok:true,checkedAt:iso(),issues:[],fingerprint:'clear'}]));
const policy={asOf:iso(-7),criteriaVersion:'jarvis-paginated-v2',rulesBased:true,fundamentalPolicy:'investor-v1',
  fundamentalReviews,events,eventAcks:{},candidates,companyGates:companyGateIndex(candidates,holdings),fx:90,
  annualDocuments:[],annualDocumentsAvailable:true,householdComplete:true,buyGates:snap.buyGates,combinedTotal:100000};
const p=snap.portfolios[0],ideas=ruleIdeas([p],policy,at),plan=planDiscovery(p,snap.holdings,p.cash,'India',policy,ideas,{now:at});
const frame={snap,report:null,rulesBased:true,live:{discovery:policy,ideas},targets:[{ticker:'BUY.NS',portfolio:p.name}]};
const tech=(price:number,fresh=true)=>({price,currency:'INR',quoteTime,sessionOpen:true,fresh,sufficient:true,reasons:[],
  atr14:4,levels:{low20:price-2},sma50:price-1,vwap:price-1,regime:'uptrend',recentCloses:[price,price,price],
  extension:{stage:0,signals:[],trimPct:0}});
const entry=(c:typeof candidates[number],ctx=frame)=>executionFromContext(ctx,tech(c.price,!c.stale),{ticker:c.ticker,portfolio:p.name});
const holdingRows=steps.withHoldingSteps(snap,policy).holdings;
const summarize=(c:typeof candidates[number])=>{
 if(!baseline)return steps.candidateDecision(c,policy,snap,p,plan,at);
 const row={...c,action:'Add candidate',fundamentals:{date:period},quote:{stale:c.stale}};
 return holdingDecisionSummary(row,steps.holdingStep(row,policy,snap));
};
const proposed=plan.allocations.reduce((sum,a)=>sum+a.amount,0);
const outcomes=candidates.map(c=>{
 const d=summarize(c),order=entry(c).plan,allocation=plan.allocations.find(a=>a.ticker===c.ticker);
 return {ticker:c.ticker,label:d.label,reason:d.detail,max:d.buyLimit?.price??null,amount:allocation?.amount??0,
  orderReady:order?.canDraft??false,orderPrice:order?.limit??null,orderShares:order?.quantity??null,
  agreesWithOrder:(d.group==='buy')===!!order?.canDraft};
});
const consistent=outcomes.filter(c=>c.agreesWithOrder).length+holdingRows.length;
console.log(JSON.stringify({
 version:baseline?'before':'prototype',proposed,available:p.cash,consistentDecisions:consistent,
 candidates:outcomes,
 holdings:holdingRows.map((h:any)=>({ticker:h.ticker,label:h.decision.label,reason:h.decision.reason})),
},null,2));

if(baseline)process.exit(0);

assert.equal(proposed,5000);
assert.equal(consistent,candidates.length+holdings.length);
const [buy,expensive,missing,conflict,stale,failed,hurdle]=candidates;
const purchase=entry(buy).plan;
assert.equal(purchase.canDraft,true);
assert.equal(purchase.limit,99);
assert.equal(purchase.quantity,50);
assert.equal(purchase.buyLimit.price,103.64);
const checkedBuy=fundamentalCheck(policy,buy.ticker,buy.price,period,at);
assert.equal(ceiling.purchaseLimit(checkedBuy,buy,{active:true,target:100.005})?.price,100);
assert.equal(ceiling.purchaseLimit(checkedBuy,buy,{active:true,target:100})?.price,100);
assert.deepEqual(purchase.buyLimit,plan.allocations[0].buyLimit);
assert.deepEqual(purchase.buyLimit,summarize(buy).buyLimit);
assert.equal(summarize(expensive).buyLimit?.price,110);
assert.equal(entry(expensive).plan.buyLimit.price,110);
for(const c of [expensive,missing,conflict,stale,failed,hurdle])assert.equal(entry(c).plan.canDraft,false,c.ticker);
assert.equal(summarize(missing).key,'missing');
assert.equal(summarize(conflict).key,'financial-reconciliation');
assert.equal(summarize(stale).key,'screen');
assert.equal(summarize(failed).key,'data');
assert.equal(summarize(hurdle).key,'return');
assert.equal(fundamentalCheck(policy,hurdle.ticker,hurdle.price,period,at).returnPotential?.passesHurdle,false);
const lower=comparisonReference(5).returnToBeat;
const sensitivity=fundamentalCheck(policy,hurdle.ticker,hurdle.price,period,at).returnPotential!;
assert(sensitivity.known&&sensitivity.assumptionsReconciled&&sensitivity.bearProtected);
assert(sensitivity.scenarios[1].cagr!>lower,'Only the hurdle prevents this otherwise valid fixture from reaching allocation.');
assert(sensitivity.scenarios[1].cagr!<.15);
assert.equal(sensitivity.scenarios[1].targetValue,170);
const liveHurdle=RETURN_POLICY.hurdles.INR;
try{
 RETURN_POLICY.hurdles.INR=lower;
 const lowerPlan=planDiscovery(p,snap.holdings,p.cash,'India',policy,ruleIdeas([p],policy,at),{now:at});
 assert.deepEqual(lowerPlan.allocations.map(a=>[a.ticker,a.amount]),[['BUY.NS',5000],['HURDLE.NS',5000]]);
 assert.equal(lowerPlan.reserve,0);
 console.log(`Hurdle sensitivity: ${(sensitivity.scenarios[1].cagr!*100).toFixed(2)}% vs 15.00% current and ${(lower*100).toFixed(2)}% comparison. Only the hurdle changed: ₹10,000 instead of ₹5,000.`);
}finally{RETURN_POLICY.hurdles.INR=liveHurdle;}

const h=holdingRows.find((h:any)=>h.ticker==='PROFIT.NS');
assert.equal(decorateTrades({...seed,holdings:[holding('PROFIT.NS',199)]},DEFAULT_TRADE_POLICY).holdings[0].profitReview.triggered,false);
assert.equal(h.decision.label,'Review profit-taking');
assert.match(h.decision.reason,/126\.0%/);
const sell=(technical:any,ctx=frame,ticker='PROFIT.NS',intent='profit')=>
 executionFromContext(ctx,technical,{ticker,portfolio:p.name,intent});
assert.equal(sell(tech(226)).plan.canDraft,false,'No profit-lock data: no sale.');
assert.equal(sell({...tech(226),profitLock:{status:'armed',armedOn:'2026-11-20',armedSignals:['Synthetic overheating'],breakOn:null}}).saleAssessment.reviewable,false,'Armed but the uptrend has not broken: keep holding.');
const extended={...tech(226),profitLock:{status:'trim',armedOn:'2026-11-20',breakOn:'2026-11-27',armedSignals:['Synthetic overheating']}};
assert.equal(sell(extended).plan.canDraft,false,'The trend-break trim still needs owner approval.');
assert.equal(sell(extended).saleAssessment.reviewable,true);
assert.equal(sell(extended).saleAssessment.impact.grossPnl,630,'Five shares (25%) at 226 against FIFO cost of 100.');
const approved={...frame,snap:{...snap,holdings:snap.holdings.map((s:any)=>s.ticker===h.ticker?{...s,profitReview:{...s.profitReview,approved:true}}:s)}};
assert.equal(sell(extended,approved).plan.canDraft,true);
assert.equal(sell(extended,approved).plan.quantity,5);
assert.equal(sell({...extended,fresh:false},approved).plan.canDraft,false);
assert.equal(sell(tech(100),frame,'LOCKED.NS','exit').plan.canDraft,false);

const queue=campaignWork([],snap,policy,fundamentalReviews,[],{},at);
assert.notEqual(queue.work.find((w:any)=>w.ticker===conflict.ticker)?.state,'completed');
const next=(ticker:string)=>structuredClone(candidates.find(c=>c.ticker===ticker)!);
const reentryKey=tradeKey(p.name,buy.ticker);
let random=1558;
const roll=()=>((random=(1664525*random+1013904223)>>>0)/2**32);
let ready=0;
for(let i=0;i<600;i++){
 const c=next(buy.ticker);
 c.price=93+13*roll();
 c.screenedAt=iso(-Math.floor(12*roll()));
 const gate={active:true,allowed:i%5!==0,target:96+9*roll(),reasons:['Wait after the last sale.']};
 const badNews=i%7===0,staleQuote=i%13===0;
 const current={...policy,candidates:[c],buyGates:{[reentryKey]:gate},
  events:{...events,[c.ticker]:badNews?{...events[c.ticker],ok:false}:events[c.ticker]}};
 const book={...p,cash:i%11===0?0:10000};
 const currentIdeas=ruleIdeas([book],current,at);
 const planned=planDiscovery(book,snap.holdings,book.cash,'India',current,currentIdeas,{now:at});
 const ctx={...frame,snap:{...snap,portfolios:[book],buyGates:current.buyGates},live:{discovery:current,ideas:currentIdeas}};
 const checked=executionFromContext(ctx,tech(c.price,!staleQuote),{ticker:c.ticker,portfolio:p.name}).plan;
 if(checked.canDraft){
  ready++;
  assert(checked.limit<=checked.buyLimit.price&&checked.limit<=gate.target);
  assert(checked.quantity*checked.limit<=Math.min(book.cash,book.value*.05)+1e-9);
  assert.equal(planned.allocations[0].buyLimit.price,checked.buyLimit.price);
  assert(gate.allowed&&!badNews&&!staleQuote);
 }
 if(!gate.allowed||badNews||staleQuote||book.cash===0||c.price>gate.target)assert.equal(checked.canDraft,false);
}
assert(ready>20);

const unrelated=Object.fromEntries(Array.from({length:330},(_,i)=>[`IRRELEVANT-${i}`,randomBytes(5200).toString('base64')]));
const oversized={...frame,live:{...frame.live,discovery:{...policy,events:{...events,...unrelated}}}};
await assert.rejects(values.pack(oversized),/safe storage limit/);
const saved=await values.unpack(await values.pack(values.compactReviewFrame(oversized)));
assert.equal(saved.snap,undefined);
assert.equal(Object.keys(saved.live.discovery.events).length,Object.keys(events).length);
assert.deepEqual(entry(buy,{...saved,snap}).plan,purchase,'The compact frame must preserve the order result.');
assert.deepEqual(sell(extended,{...saved,snap}).saleAssessment,sell(extended).saleAssessment);
console.log(`PASS: shared price cap and order limits, fresh and stale screen evidence, reconciliation, independent sales and locks, over-limit frame, and 600 varied cash/price/re-entry cases (${ready} draftable).`);
Date.now=clock;
