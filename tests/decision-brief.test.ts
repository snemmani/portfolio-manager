import assert from 'node:assert/strict';
import {briefFixture,EXPECTED,AT} from './brief-fixture';
import {decisionBrief,researchEta,DECIDED} from '../lib/decision-brief';
import {formulaBound} from '../lib/formula-bound';
import {planDiscovery} from '../lib/discovery';
import {ruleIdeas} from '../lib/event-policy';
import {executionFromContext} from '../lib/execution-engine';
import {candidateDecision} from '../lib/holding-steps';
import {comparisonReference} from '../lib/holding-comparison';
import {RETURN_POLICY} from '../lib/return-potential';
import {cashResearchCandidates} from '../lib/cash-research';

const clock=Date.now;Date.now=()=>AT;
const quoteTime=AT/1000-30;
const tech=(price:number,fresh=true)=>({price,currency:'INR',quoteTime,sessionOpen:true,fresh,sufficient:true,reasons:[],
 atr14:4,levels:{low20:price-2},sma50:price-1,vwap:price-1,regime:'uptrend',recentCloses:[price,price,price],extension:{stage:0,signals:[],trimPct:0}});
const independentPlan=(snapshot:any,policy:any,includeLocked=false)=>{
 const p=snapshot.portfolios[0],pol={...policy,candidates:policy.candidates.filter((c:any)=>includeLocked||c.ticker!=='HIDDEN.NS'),rulesBased:true,combinedTotal:snapshot.totals.value};
 return planDiscovery(p,snapshot.holdings,p.cash,'India',pol,ruleIdeas([p],pol,AT),{now:AT});
};
const orderCheck=(snapshot:any,policy:any,ticker:string,price:number)=>{
 const p=snapshot.portfolios[0],pol={...policy,rulesBased:true,combinedTotal:snapshot.totals.value};
 return executionFromContext({snap:snapshot,report:null,rulesBased:true,live:{discovery:pol,ideas:ruleIdeas([p],pol,AT)},targets:[{ticker,portfolio:p.name}]},tech(price),{ticker,portfolio:p.name}).plan;
};

// 1. Each representative case reaches the expected answer.
const fx=briefFixture();
const before=JSON.stringify(fx.snapshot);
const paused=decisionBrief({snapshot:fx.snapshot,policy:fx.policy,research:{enabled:false},now:AT});
assert.equal(JSON.stringify(fx.snapshot),before,'The brief must not change portfolio data or trade gates.');
const byTicker=Object.fromEntries(paused.opportunities.filter(o=>!o.held).map(o=>[o.ticker,o]));
for(const [ticker,cause] of Object.entries(EXPECTED))assert.equal(byTicker[ticker]?.cause,cause,ticker);
assert.equal(byTicker['HIDDEN.NS'],undefined,'A stock held in a locked portfolio is owned, not a new idea.');
assert.equal(paused.buy.proposed,5000);
assert.deepEqual(paused.buy.allocations.map((a:any)=>[a.ticker,a.amount,a.buyLimit.price]),[['BUY.NS',5000,103.64]]);
assert.match(paused.buy.answer,/^Yes\. 1 purchase for ₹5,000 of ₹10,000/);
assert.equal(byTicker['EXPENSIVE.NS'].trigger.price,110);
assert.equal(byTicker['HURDLE.NS'].trigger.price,84.52);
// The formula valuation is advisory: a stock above it is still worth researching, never written off.
assert.match(byTicker['ABOVEFORMULA.NS'].trigger.text,/Needs its first company review/);
assert.doesNotMatch(byTicker['ABOVEFORMULA.NS'].reason,/research cannot make this stock buyable/);
assert.match(byTicker['MISSING.NS'].trigger.text,/paused/);
assert.equal(byTicker['MISSING.NS'].trigger.when,null);
assert.equal(byTicker['COOL.NS'].trigger.when,new Date(AT+5*86400000).toISOString());
const call=Object.fromEntries(paused.own.calls.map(c=>[c.ticker,c]));
assert.equal(call['KEEP.NS'].call,'keep');assert.equal(call['PROFIT.NS'].call,'take-profit');assert.equal(call['TRIM.NS'].call,'trim');
assert.match(call['PROFIT.NS'].changed,/126\.0%.*100%/);
assert.equal(call['LOCKED.NS'],undefined,'Locked holdings never get an action.');
assert.equal(paused.own.locked,1);
assert(paused.next.some(s=>/Resume automatic research/.test(s)));

// 2. Every screen uses one price limit: brief, Deploy's decision, cash plan and order check.
const plan=independentPlan(fx.snapshot,fx.policy);
for(const o of paused.opportunities.filter(o=>!o.held&&o.maxPrice!==null)){
 const c=fx.candidates.find(c=>c.ticker===o.ticker)!;
 const deploy=candidateDecision(c,{...fx.policy,rulesBased:true},fx.snapshot,fx.snapshot.portfolios[0],plan,AT);
 assert.equal(o.maxPrice,deploy.buyLimit?.price,`${o.ticker}: brief vs Deploy`);
 const order=orderCheck(fx.snapshot,fx.policy,o.ticker,c.price);
 assert.equal(o.maxPrice,order.buyLimit?.price,`${o.ticker}: brief vs order check`);
 assert.equal(o.cause==='buy',!!order.canDraft,`${o.ticker}: buy decision vs draftable order`);
}
assert.deepEqual(plan.allocations.map((a:any)=>[a.ticker,a.amount]),paused.buy.allocations.map((a:any)=>[a.ticker,a.amount]));
// Known gap in the raw planner (Deploy cash): it does not see locked-portfolio holdings. Live impact today: none (only ORCL, hard-excluded).
assert(independentPlan(fx.snapshot,fx.policy,true).allocations.some((a:any)=>a.ticker==='HIDDEN.NS'));

// 3. A running research schedule gives each review a date; position 15 lands on the last slot of the next research day.
const running=decisionBrief({snapshot:fx.snapshot,policy:fx.policy,research:{enabled:true},now:AT});
const dated=running.opportunities.filter(o=>['research','refresh','numbers'].includes(o.cause));
assert(dated.length&&dated.every(o=>o.trigger.when),'Every research wait has an expected date while research runs.');
assert.equal(new Date(researchEta(0,{enabled:true},AT)!).toISOString(),'2026-11-30T09:45:00.000Z'); // 15:15 IST slot
assert.equal(new Date(researchEta(14,{enabled:true},AT)!).toISOString(),'2026-12-01T09:45:00.000Z'); // today's 15:15 slot + seven tomorrow
assert.equal(researchEta(0,{enabled:false},AT),null);

// 4. Separate decisions: a lower hurdle and a current screen each change cash only where evidence is usable.
const live=RETURN_POLICY.hurdles.INR;
try{
 RETURN_POLICY.hurdles.INR=comparisonReference(5).returnToBeat;
 const lower=decisionBrief({snapshot:fx.snapshot,policy:fx.policy,research:{enabled:false},now:AT});
 assert.deepEqual(lower.buy.allocations.map((a:any)=>a.ticker),['BUY.NS','HURDLE.NS']);
 assert.equal(lower.buy.proposed,10000);
 assert.equal(lower.opportunities.find(o=>o.ticker==='MISSING.NS')!.cause,'research','A lower hurdle cannot replace missing research.');
}finally{RETURN_POLICY.hurdles.INR=live;}
const freshScreen=briefFixture();
freshScreen.policy.candidates.forEach((c:any)=>{c.screenedAt=new Date(AT-3600000).toISOString();});
assert.equal(decisionBrief({snapshot:freshScreen.snapshot,policy:freshScreen.policy,research:{enabled:false},now:AT}).buy.proposed,10000);

// 5. Research triage: only stocks priced above the binding formula value leave the queue.
const ranked=cashResearchCandidates(fx.snapshot,{...fx.policy},fx.policy.fundamentalReviews);
assert.equal(ranked.find((c:any)=>c.ticker==='ABOVEFORMULA.NS')?.researchEligible,true,'Advisory formula: research can still change the outcome');
assert.equal(ranked.find((c:any)=>c.ticker==='PLAUSIBLE.NS')?.researchEligible,true);
assert.equal(ranked.find((c:any)=>c.ticker==='MISSING.NS')?.researchEligible,true,'No formula value: research decides.');

// 6. Stress: random prices, cash, waiting periods, news, quotes and research state.
let seed=20261130;const roll=()=>((seed=(1664525*seed+1013904223)>>>0)/2**32);
let buys=0,formulaDecided=0;
for(let i=0;i<400;i++){
 const s=briefFixture({screenAgeHours:-Math.floor(9*roll())});
 const p=s.snapshot.portfolios[0];p.cash=[0,2500,10000,60000][i%4];
 for(const c of s.policy.candidates){c.price=70+60*roll();c.stale=roll()<.08;
  if(roll()<.1)s.policy.events[c.ticker]={...s.policy.events[c.ticker],ok:false};}
 if(i%6===0)s.policy.buyGates['["Test","BUY.NS"]']={active:true,allowed:roll()<.5,target:90+15*roll(),reasons:['Wait after the last sale.']};
 const snapshotBefore=JSON.stringify(s.snapshot);
 const b=decisionBrief({snapshot:s.snapshot,policy:s.policy,research:{enabled:roll()<.5},now:AT});
 assert.equal(JSON.stringify(s.snapshot),snapshotBefore);
 const independent=independentPlan(s.snapshot,s.policy);
 assert.deepEqual(b.buy.allocations.map((a:any)=>[a.ticker,a.amount,a.buyLimit.price]),independent.allocations.map((a:any)=>[a.ticker,a.amount,a.buyLimit.price]));
 assert(b.buy.proposed<=p.cash+1e-6);
 for(const o of b.opportunities){
  assert(o.trigger.text.length>10,`${o.ticker} needs a concrete next step`);
  assert.equal(o.decided,DECIDED.includes(o.cause));
  assert(!['HIDDEN.NS','LOCKED.NS'].includes(o.ticker));
  const c=s.policy.candidates.find((c:any)=>c.ticker===o.ticker);
  const bound=c?formulaBound(c.price,'INR',c.scorecard?.intrinsic):null;
  if(o.cause==='buy'){buys++;assert(o.price!<=o.maxPrice!);assert(!bound||bound.kind!=='above-formula','A buy can never sit above the binding formula value.');
   const order=orderCheck(s.snapshot,s.policy,o.ticker,o.price!);assert.equal(order.buyLimit?.price,o.maxPrice);}
  if(o.cause==='formula'){formulaDecided++;assert(bound&&['above-formula','no-forecast'].includes(bound.kind));}
  if(o.cause==='price')assert(o.trigger.price!==null&&o.trigger.price<o.price!,`${o.ticker}: price trigger must be a number below today's price`);
 }
}
assert(buys>40,`coverage: ${buys} buys`);assert.equal(formulaDecided,0,'An advisory formula valuation never decides a stock on its own');
Date.now=clock;
console.log(`PASS: 10 representative cases, locked/owned exclusions, one price limit across brief/Deploy/plan/order check, dated research triggers, separate hurdle and screen what-ifs, research triage, and 400 randomized briefs (${buys} buys, ${formulaDecided} formula decisions).`);
