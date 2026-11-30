import assert from 'node:assert/strict';
import {compareScreen, US_SHADOW_REFERENCE} from '../lib/screen-comparison';
import {SHADOW_REFERENCE} from '../lib/holding-comparison';
import {storedFundamental, withFinancialAssumptions} from './fundamental-fixture.mjs';

const at=Date.parse('2026-11-30T09:45:00Z');
const date=new Date(at).toISOString(),period='2026-03-31';
function example(currencies:('INR'|'USD')[]=['INR'],base=170,bear=95){
 const fundamentalReviews:Record<string,any>={},events:Record<string,any>={};
 const candidates=currencies.map((currency,i)=>{
  const ticker=currency==='INR'?`TRIAL${i}.NS`:`TRIAL${i}`;
  const r:any=storedFundamental(ticker,currency,130),p=r.valuation.returnProjection;
  r.researchedAt=date;r.expiresAt='2026-12-30T00:00:00Z';r.statementPeriod=period;
  r.annuals.forEach((row:any,index:number)=>{row.period=`${2022+index}-03-31`;});
  r.sources.forEach((source:any)=>{source.publishedAt=source.kind==='annual_report'?'2026-06-30':date;});
  Object.assign(p,{asOf:date,year3Value:145,year5Value:base,year5Eps:base/60,year5BearValue:bear});
  withFinancialAssumptions(r);r.financialAssumptions.evidence.period=period;r.financialAssumptions.multipleEvidence.period='2022-03-31 to 2026-03-31';
  fundamentalReviews[ticker]=r;events[ticker]={ok:true,checkedAt:date,issues:[],fingerprint:'healthy'};
  return {ticker,name:ticker,price:100,researchPrice:100,market:currency==='INR'?'IN':'US',currency,quoteTime:currency==='INR'?at/1000-30:Date.parse('2026-11-27T18:00:00Z')/1000,status:'eligible',sector:'Technology',category:'B',metrics:{statementDate:period},scorecard:{status:'eligible',warningCount:0,severe:[],intrinsic:null}};
 });
 const snapshot:any={asOf:date,fxTime:at/1000-30,portfolios:[{name:'Active',cash:5000,value:10000,complete:true}],holdings:[],hiddenPortfolios:[],buyGates:{}};
 const review:any={asOf:date,annualDocuments:[],fundamentalReviews,events};
 const screen:any={rulesBased:true,discovery:{asOf:date,fx:90,fundamentalPolicy:'investor-v1',candidates}};
 return {snapshot,review,screen};
}
const run=(s:ReturnType<typeof example>,refs?:Parameters<typeof compareScreen>[3])=>compareScreen(s.snapshot,s.screen,s.review,refs);
const candidate=(s:ReturnType<typeof example>)=>s.screen.discovery.candidates[0];
const caseReview=(s:ReturnType<typeof example>)=>s.review.fundamentalReviews[candidate(s).ticker];
const s=example(),frozen=JSON.stringify(s),base=run(s);
assert.equal(base.current[0].spend,0);assert.equal(base.shadow[0].spend,500,'A screened stock with sufficient relative return can qualify');
assert.equal(base.shadow[0].allocations[0].quantity,5);assert.equal(base.shadow[0].cashLeft,4500);
assert.equal(JSON.stringify(s),frozen);
assert.equal(run(example(['INR'],240,100)).current[0].spend,500);
assert.equal(run(example(['INR'],170,80)).shadow[0].spend,0,'Bear budget blocks an undersized new entry');

const dual=example(['INR','USD'],240,100);dual.snapshot.portfolios[0].cash=800;
const both=run(dual);
for(const plan of [both.current[0],both.shadow[0]]){
 assert.equal(plan.allocations.length,2);assert(plan.allocations.some(a=>a.currency==='USD'&&a.quantity>0&&a.quantity<1));
 assert(plan.spend<=800&&Math.abs(plan.spend+plan.cashLeft-800)<.011);
}
const locks=example();locks.screen.discovery.candidates.push({...candidate(locks),ticker:'ORCL',market:'US',currency:'USD'}, {...candidate(locks),ticker:'INFY',market:'US',currency:'USD'});
locks.snapshot.hiddenPortfolios.push({name:'Locked',holdings:['ORCL']});
locks.snapshot.portfolios.push({name:'Locked',cash:8e8,value:8e8,complete:false});
locks.snapshot.holdings.push({ticker:'INFY.BO',portfolio:'Active',value:1000,price:100,currency:'INR',quote:{time:at/1000-30},action:'Add candidate'});
const excluded=run(locks);
assert.deepEqual(excluded.excludedOwned,['ORCL','INFY']);assert.deepEqual(excluded.excludedPortfolios,['Locked']);
assert.equal(excluded.current.length,1);assert.equal(excluded.shadow[0].allocations[0].ticker,'TRIAL0.NS');

const cases:Array<(s:ReturnType<typeof example>)=>void>=[
 s=>{s.screen.discovery.asOf='2026-11-30T03:44:00Z';},
 s=>{s.screen.discovery.asOf='2026-11-30T10:45:00Z';},
 s=>{candidate(s).status='watchlist';},
 s=>{candidate(s).status='rejected';},
 s=>{candidate(s).researchPrice=90;},
 s=>{candidate(s).price=131;},
 s=>{candidate(s).stale=true;},
 s=>{candidate(s).market='US';},
 s=>{s.snapshot.portfolios[0].complete=false;},
 s=>{s.snapshot.buyGates['["Active","TRIAL0.NS"]']={allowed:false,active:true,reasons:['Re-entry cooldown']};},
 s=>{s.snapshot.buyGates['["Active","TRIAL0.NS"]']={allowed:true,active:true,target:99};},
 s=>{s.review.events['TRIAL0.NS'].ok=false;},
 s=>{s.review.events['TRIAL0.NS'].issues=['Possible material news: fraud investigation'];},
 s=>{caseReview(s).valuation.returnProjection=null;},
 s=>{caseReview(s).financialAssumptions.payoutRatio=.1;},
 s=>{caseReview(s).accountingQuality='serious_red_flag';},
 s=>{s.review.current={status:'running',scope:['TRIAL0.NS']};},
];
for(const [i,block] of cases.entries()){
 const scenario=example(['INR'],240,100);block(scenario);const result=run(scenario);
 assert.equal(result.current[0].spend,0,`Current block ${i}`);assert.equal(result.shadow[0].spend,0,`Shadow block ${i}`);
}
const noFx=example(['USD'],240,100);noFx.snapshot.fxTime=1;
assert.equal(run(noFx).current[0].spend,0);assert.equal(run(noFx).shadow[0].spend,0);
const aggregate=example(['INR'],240,100);
aggregate.snapshot.portfolios.push({name:'Second',cash:500,value:10000,complete:true});
const across=run(aggregate);
for(const plans of [across.current,across.shadow])assert.deepEqual(plans.map(p=>p.spend),[500,500]);

const sector=example(['INR'],240,100);candidate(sector).sector='Industrials';
sector.snapshot.holdings.push({ticker:'INDUSTRIAL.NS',portfolio:'Active',value:2400,currency:'INR',price:100,quote:{time:at/1000-30},sector:'Industrials'});
assert.equal(run(sector).current[0].spend,0);assert.equal(run(sector).shadow[0].spend,0);
const correlated=run(example(['INR','INR','INR'],240,88));
assert.equal(correlated.current[0].allocations.length,0);assert.equal(correlated.shadow[0].allocations.length,2);
assert.equal(correlated.shadow[0].modeledLoss,96);

let seed=117;
const next=()=>((seed=(1664525*seed+1013904223)>>>0)/2**32);
for(let i=0;i<300;i++){
 const x=example(['INR','USD','INR'],150+next()*100,65+next()*65);x.snapshot.portfolios[0].cash=next()*1700;
 const r=run(x),p=x.snapshot.portfolios[0];
 for(const mode of [r.current,r.shadow]){
  const plan=mode[0];assert(plan.spend<=p.cash+.005&&plan.cashLeft>=0);assert(Math.abs(plan.starting-plan.spend-plan.cashLeft)<.011);
  for(const a of plan.allocations)assert(a.amount<=p.value*.05+1e-9);
 }
 assert(r.shadow[0].modeledLoss<=100.005);
 for(const a of r.shadow[0].allocations)assert(a.amount*r.screened.find(q=>q.ticker===a.ticker)!.bearLoss!<=50+1e-8);
}
const harder=run(example(),{INR:{...SHADOW_REFERENCE,indexPriceGrowth:.15},USD:US_SHADOW_REFERENCE});assert.equal(harder.shadow[0].spend,0);
console.log('PASS: screened entries, market-specific references, mixed-market cash, alias and locked exclusions, unchanged purchase checks, 18 safeguards and 300 varied sizing cases.');
