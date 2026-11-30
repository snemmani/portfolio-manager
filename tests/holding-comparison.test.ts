import assert from 'node:assert/strict';
import {compareHoldings, SHADOW_REFERENCE} from '../lib/holding-comparison';
import {storedFundamental, withFinancialAssumptions} from './fundamental-fixture.mjs';

// A fixed exchange session and matching evidence date keep this independent of the test clock.
const at=Date.parse('2026-11-30T09:45:00Z');
const date=new Date(at).toISOString(),period='2026-03-31';
function example(count=1,base=170,bear=95){
 const holdings:any[]=[],fundamentalReviews:Record<string,any>={},events:Record<string,any>={};
 for(let i=0;i<count;i++){
  const ticker=`TRIAL${i}.NS`,r:any=storedFundamental(ticker,'INR',130),p=r.valuation.returnProjection;
  r.researchedAt=date;r.expiresAt=new Date(at+86400000).toISOString();r.statementPeriod=period;
  Object.assign(p,{asOf:date,year3Value:145,year5Value:base,year5Eps:base/60,year5BearValue:bear});
  withFinancialAssumptions(r);r.financialAssumptions.evidence.period=period;
  r.financialAssumptions.multipleEvidence.period='2022-03-31 to 2026-03-31';
  fundamentalReviews[ticker]=r;
  holdings.push({ticker,portfolio:'Active',action:'Add candidate',currency:'INR',price:100,fx:1,value:100,quote:{time:at/1000-30,stale:false},fundamentals:{date:period},sector:'Technology',category:'B',reasons:[],scorecard:{status:'eligible',warningCount:0,intrinsic:null,severe:[]}});
  events[ticker]={ok:true,checkedAt:date,issues:[],fingerprint:'healthy'};
 }
 const snapshot:any={asOf:date,portfolios:[{name:'Active',cash:5000,value:10000,complete:true}],holdings,buyGates:{}};
 const evidence:any={asOf:date,annualDocuments:[],fundamentalReviews,events};
 return {snapshot,evidence};
}
const run=(s:ReturnType<typeof example>,ref?:Parameters<typeof compareHoldings>[2])=>compareHoldings(s.snapshot,s.evidence,ref);
const sample=example(),serialized=JSON.stringify(sample);
const base=run(sample);
assert.equal(base.current[0].spent,0,'Existing 15% policy remains in force for this scenario');
assert.equal(base.shadow[0].spent,900,'Sound business with enough benchmark edge and modest loss can qualify in the trial');
assert.equal(base.shadow[0].cashLeft,4100);
assert.equal(JSON.stringify(sample),serialized,'Neither policy mutates the captured account or evidence');
assert.equal(run(example(1,240,100)).current[0].spent,900,'Current policy still sizes a supported high-return addition');
assert.equal(run(example(1,240,95)).current[0].spent,0,'The live bear-case floor still blocks a high-return addition');
assert.equal(run(example(1,170,85)).shadow[0].spent,0,'The modeled loss limit can make a position too small to buy');
const across=run(example(4));
assert.equal(across.shadow[0].allocations.length,2,'Ranked additions share the portfolio downside limit');
assert(across.shadow[0].modeledAddedBearLoss<=100);

const h=(s:ReturnType<typeof example>)=>s.snapshot.holdings[0];
const review=(s:ReturnType<typeof example>)=>s.evidence.fundamentalReviews['TRIAL0.NS'];
const blocks:Array<(s:ReturnType<typeof example>)=>void>=[
 s=>{h(s).price=131;},
 s=>{h(s).quote.time=at/1000-4000;},
 s=>{h(s).quote.stale=true;},
 s=>{h(s).invalid=true;},
 s=>{h(s).nonDiscretionary=true;},
 s=>{h(s).action='Profit review';},
 s=>{s.snapshot.buyGates['["Active","TRIAL0.NS"]']={active:true,allowed:false,reasons:['Cooldown']};},
 s=>{s.snapshot.buyGates['["Active","TRIAL0.NS"]']={active:true,allowed:true,target:99};},
 s=>{s.snapshot.portfolios[0].complete=false;},
 s=>{s.snapshot.portfolios[0].cash=99;},
 s=>{s.evidence.events['TRIAL0.NS'].checkedAt='2026-11-25';},
 s=>{s.evidence.events['TRIAL0.NS'].issues=['Possible material news: auditor resignation and fraud investigation'];},
 s=>{s.evidence.current={status:'running',scope:['TRIAL0.NS']};},
 s=>{review(s).expiresAt='2026-11-29';},
 s=>{review(s).accountingQuality='serious_red_flag';},
 s=>{review(s).valuation.returnProjection=null;},
 s=>{review(s).valuation.returnProjection.valuationBasis.maxEntry=131;},
 s=>{review(s).financialAssumptions.payoutRatio=.5;},
 s=>{review(s).sources[0].reachable=false;},
 s=>{h(s).value=300;review(s).warnings=['Warning implies a 3% size limit'];},
];
for(const [i,block] of blocks.entries()){
 const s=example(1,240,100);block(s);const r=run(s);
 assert(!r.current.some(x=>x.spent>0)&&!r.shadow.some(x=>x.spent>0),`Shared safeguard ${i} failed`);
}
const locked=example();
locked.snapshot.portfolios.push({name:'Locked',cash:9e8,value:9e8,complete:false});
locked.snapshot.holdings.push({...h(locked),portfolio:'Locked',nonDiscretionary:true,value:9e8});
assert.equal(run(locked).combinedTotal,10000);assert.equal(run(locked).shadow[0].spent,900);
assert.deepEqual(run(locked).excluded,['Locked']);assert.equal(run(locked).positions.length,1);

const concentrated=example(1,240,100);
concentrated.snapshot.portfolios.push({name:'Other',cash:0,value:10000,complete:true});
concentrated.snapshot.holdings.push({...h(concentrated),portfolio:'Other',action:'Hold',value:2850});
const cap=run(concentrated);
assert(cap.positions[0].current.eligible&&cap.positions[0].shadow.eligible);
assert.equal(cap.current[0].spent,0);assert.equal(cap.shadow[0].spent,0);
assert.match(cap.positions[0].shadow.reason,/Household single-stock cap/);
const mismatchedCapture=example();mismatchedCapture.evidence.asOf='2026-11-30T09:49:00Z';
assert.throws(()=>run(mismatchedCapture),/within three minutes/);

const disagreement=example();
const d=review(disagreement),intrinsic={value:105,currency:'INR',inputs:{earningsPerShare:10,startGrowthPct:0,terminalGrowthPct:0,rocePct:20,discountPct:12}};
h(disagreement).scorecard.intrinsic=intrinsic;
// First confirm a mismatched code anchor fails. An anchored but materially different model goes to model review.
assert.equal(run(disagreement).shadow[0].spent,0);
const {codeModelKey}=await import('../lib/return-basis.mjs');
d.valuation.returnProjection.valuationBasis.codeModelKey=codeModelKey(intrinsic);
assert.equal(run(disagreement).positions[0].shadow.companyCheck,'model-review');
assert.equal(run(disagreement).shadow[0].spent,0);

let seed=42;
const next=()=>((seed=(1664525*seed+1013904223)>>>0)/2**32);
for(let i=0;i<1000;i++){
 const s=example(1+Math.floor(next()*4),145+next()*105,70+next()*45);
 const p=s.snapshot.portfolios[0];p.cash=next()*7000;
 for(const x of s.snapshot.holdings)x.value=Math.floor(next()*10)*100;
 const r=run(s),harder=run(s,{...SHADOW_REFERENCE,indexPriceGrowth:.15});
 for(const mode of [r.current,r.shadow])for(const v of mode){
  assert(v.spent<=p.cash+.005&&v.cashLeft>=0);
  assert(Math.abs(v.starting-v.spent-v.cashLeft)<=.011);
  for(const a of v.allocations){
   const stock=s.snapshot.holdings.find((x:any)=>x.ticker===a.ticker);
   assert(Number.isInteger(a.quantity)&&a.quantity>0);
   assert(stock.value+a.amount<=p.value*.10+1e-8);
  }
 }
 assert(r.shadow[0].modeledAddedBearLoss<=p.value*SHADOW_REFERENCE.addedBearBudget+.005);
 for(const a of r.shadow[0].allocations){
  const row=r.positions.find(x=>x.ticker===a.ticker)!;
  const stock=s.snapshot.holdings.find((x:any)=>x.ticker===a.ticker);
  assert((stock.value+a.amount)*row.bearLoss!<=p.value*SHADOW_REFERENCE.positionBearBudget+1e-8);
 }
 for(const x of harder.positions)if(x.shadow.eligible)assert(r.positions.find(y=>y.ticker===x.ticker)?.shadow.eligible);
}
console.log('PASS: holdings-only comparison, unchanged current rules, 20 safety failures, locked household exclusion, retained valuation mismatch, and 1,000 varied return/downside/cash cases.');
