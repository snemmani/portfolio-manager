import assert from 'node:assert/strict';
import {multiYear} from '../lib/jarvis-gates';
import {financialAssumptionIssues,financialAssumptionReview,periodEnd,samePeriod,withCurrentBridge,isBridgeBlocker} from '../lib/financial-assumptions';
import {fundamentalCheck} from '../lib/fundamental-policy';
import {validateFundamentals} from '../lib/fundamental-contract';
import {forecastLogRow} from '../lib/forecast-calibration';
import {returnPotential} from '../lib/return-potential';
import {storedFundamental,withFinancialAssumptions,fundamentalFixture} from './fundamental-fixture.mjs';
const history=multiYear([{period:'2026-03-31',NetIncome:100,StockholdersEquity:500},{period:'2025-03-31',NetIncome:80,StockholdersEquity:300}]);
assert.deepEqual(history.roeYears,[25],'ROE uses average owner equity; the oldest row without opening equity is omitted');
const r:any=storedFundamental('PFC.NS','INR',150);
const p=r.valuation.returnProjection;
p.epsNow=20;p.year5Eps=20*1.1**5;p.exitPe=5;p.year5Value=p.year5Eps*5;p.dividendPerShare=10;p.year5BearValue=100;p.priceAtReview=50;p.peAtReview=2.5;
withFinancialAssumptions(r,{inputs:{bookPerShare:100}});
assert.deepEqual(financialAssumptionIssues(r,true),[]);
const policy=(x:any)=>({fundamentalPolicy:'investor-v1',fundamentalReviews:{'PFC.NS':x},companyGates:{'PFC.NS':{financial:true,currency:'INR'}}});
assert(fundamentalCheck(policy(r),'PFC.NS',50).clear);
// Reported-figure evidence: a fiscal year may be written as a range ending on the statement date, and 52/53-week years end up to a week early.
{const x=structuredClone(r);x.financialAssumptions.evidence.period=`${+r.statementPeriod.slice(0,4)-1}${r.statementPeriod.slice(4)} to ${r.statementPeriod}`;assert.deepEqual(financialAssumptionIssues(x,true),[],'fiscal-year range');
 assert(samePeriod('2025-12-27','2025-12-31'));assert(!samePeriod('2025-12-20','2025-12-31'));assert(!samePeriod('2026-01-02','2025-12-31'));
 x.financialAssumptions.evidence.period=`2020-01-01 to 2021-01-01`;assert.match(financialAssumptionIssues(x,true).join(' '),/current reporting period/,'An older fiscal year still fails');}
// Bridge failures saved in returnWarnings at validation time are dropped on load; the purchase gate evaluates the bridge live.
{const saved={...structuredClone(r),returnWarnings:['Financial inputs need a current reporting period, entity scope, metric definitions and precise primary-source references.','The forward forecast needs positive current and year-5 EPS.']};
 assert.deepEqual(withCurrentBridge(saved).returnWarnings,['The forward forecast needs positive current and year-5 EPS.']);}
// Reviews stored by the superseded interim bridge: only its messages are dropped; the current bridge re-checks the numbers at purchase.
{const legacy:any={...structuredClone(r),decision:'incomplete',blockingReasons:['Historical P/E needs a sourced lookback definition, calculation locator and matching value.','Opening-book ROE, retained earnings, other equity movements and forecast book/EPS growth do not reconcile.'],gaps:['Historical P/E needs a sourced lookback definition, calculation locator and matching value.']};delete legacy.financialAssumptionWarnings;
 const m=withCurrentBridge(legacy);assert.equal(m.decision,'supported');assert.deepEqual(m.blockingReasons,[]);assert.equal(m.supersededBridgeBlockers.length,2);assert.deepEqual(withCurrentBridge(m),m,'idempotent');
 assert(fundamentalCheck(policy(m),'PFC.NS',50).clear,'Numbers that pass the standard bridge are no longer blocked');
 const prose=structuredClone(legacy);prose.financialAssumptions.multipleEvidence.period='5-year lookback (FY2022-FY2026)';
 assert(fundamentalCheck(policy(withCurrentBridge(prose)),'PFC.NS',50).clear,'A prose lookback is a presentation warning, not a purchase block');
 assert(financialAssumptionReview(withCurrentBridge(prose),true).warnings.some(w=>/Historical P\/E evidence lacks an ISO period/.test(w)),'The prose period is still flagged to the reader');
 const broken=structuredClone(legacy);broken.financialAssumptions.historicalMedianPe=broken.financialAssumptions.historicalMedianPe*1.5;
 assert.equal(fundamentalCheck(policy(withCurrentBridge(broken)),'PFC.NS',50).status,'financial-reconciliation','A real current-bridge failure still blocks with the current message');
 const unsourced=structuredClone(legacy);unsourced.financialAssumptions.multipleEvidence.sourceIds=['NOT_A_SOURCE'];
 assert.equal(fundamentalCheck(policy(withCurrentBridge(unsourced)),'PFC.NS',50).status,'financial-reconciliation','An unsourced historical P/E still blocks');
 const mixed=withCurrentBridge({...legacy,blockingReasons:[...legacy.blockingReasons,'Recent company results from a primary source are required.']});assert.equal(mixed.decision,'incomplete');assert.deepEqual(mixed.blockingReasons,['Recent company results from a primary source are required.']);
 const current={...structuredClone(legacy),financialAssumptionWarnings:[]};assert.equal(withCurrentBridge(current),current,'Current-bridge reviews are untouched');}
// Presentation gaps warn the reader but do not block a purchase.
{// One extra weak citation beside a reachable primary filing warns; a figure resting only on weak or invented sources blocks.
 const extra=structuredClone(r);extra.sources=[...extra.sources,{id:'NEWS',url:'https://news.example/x',reachable:false,primary:false}];extra.financialAssumptions.evidence.sourceIds=[...extra.financialAssumptions.evidence.sourceIds,'NEWS'];
 assert.deepEqual(financialAssumptionIssues(extra,true),[]);assert(financialAssumptionReview(extra,true).warnings.some(w=>/reported earnings are unreachable or secondary/.test(w)));
 const only=structuredClone(extra);only.financialAssumptions.evidence.sourceIds=['NEWS'];assert(financialAssumptionIssues(only,true).length>0,'weak-only evidence blocks');
 const invented=structuredClone(r);invented.financialAssumptions.evidence.sourceIds=[...invented.financialAssumptions.evidence.sourceIds,'GHOST'];assert(financialAssumptionIssues(invented,true).length>0,'an invented source ID blocks');
}
for(const mutate of [(x:any)=>x.financialAssumptions.lender.assetQuality.scope='standalone',(x:any)=>x.financialAssumptions.multipleEvidence.locator='']){
 const soft=structuredClone(r);mutate(soft);assert.deepEqual(financialAssumptionIssues(soft,true),[],'presentation is not a blocker');assert(financialAssumptionReview(soft,true).warnings.length>0,'presentation gaps are still shown');
}
for(const mutate of [
 (x:any)=>delete x.financialAssumptions,
 (x:any)=>x.financialAssumptions.payoutRatio=.35,
 (x:any)=>x.financialAssumptions.earningsGrowth=.11,
 (x:any)=>x.financialAssumptions.lender.bookGrowth=.11,
 (x:any)=>x.financialAssumptions.lender.capital.secondaryValue=30,
 (x:any)=>x.financialAssumptions.lender.capital.sourceIds=['invented'],
 (x:any)=>x.financialAssumptions.reportedEps=21,
 (x:any)=>x.financialAssumptions.lender.exitPb=2,
 (x:any)=>x.valuation.returnProjection.year5Value*=1.1,
 (x:any)=>x.financialAssumptions.evidence.period='2099-03-31',
]){
 const bad=structuredClone(r);mutate(bad);
 assert(financialAssumptionIssues(bad,true).length);assert(financialAssumptionIssues(bad,true).every(isBridgeBlocker),'Every bridge blocker is recognised when normalising stored reviews');
 assert.equal(fundamentalCheck(policy(bad),'PFC.NS',50).clear,false,'Prose/source-backed passes cannot bypass an inconsistent numerical bridge');
 assert.equal(fundamentalCheck(policy(bad),'PFC.NS',50).status,'financial-reconciliation');
 assert.equal(fundamentalCheck(policy(bad),'PFC.NS',50,undefined,Date.now(),'business').clear,true,'The bridge gates buying only; holding and sale decisions use the business case');
}
// Statement-derived figures use other definitions (total vs owners' equity, share basis): differences warn, never block.
assert.deepEqual(financialAssumptionReview(r,true,{eps:19,bookPerShare:100}),{blockers:[],warnings:[]},'A 5% EPS basis difference is within tolerance');
{const x=financialAssumptionReview(r,true,{eps:15,bookPerShare:140,roe:9});assert.deepEqual(x.blockers,[]);assert.equal(x.warnings.length,3,'EPS, book and ROE gaps are reported as warnings');}
// A historical median P/E is a lookback statistic: a date range is valid, prose is not.
assert.equal(periodEnd('2021-03-31 to 2026-03-31',true),'2026-03-31');assert.equal(periodEnd('2021-03-31 to 2026-03-31'),null);
for(const bad of ['5-year lookback (FY2022-FY2026)','2026-03-31 to 2021-03-31','2021-02-30 to 2026-03-31'])assert.equal(periodEnd(bad,true),null,bad);
{const x=structuredClone(r);x.financialAssumptions.multipleEvidence.period='2021-03-31 to 2026-03-31';assert.deepEqual(financialAssumptionIssues(x,true),[]);
 x.financialAssumptions.multipleEvidence.period='5-year lookback (FY2022-FY2026)';assert.deepEqual(financialAssumptionIssues(x,true),[],'A prose lookback is not a blocker');assert(financialAssumptionReview(x,true).warnings.some(m=>m.includes('Historical P/E')),'but it is shown as a warning');}
// A large "other equity" plug is flagged even when the arithmetic closes.
{const x=structuredClone(r),b=x.financialAssumptions.lender;b.otherBookGrowth=-.06;b.otherBookGrowthReason='Sourced OCI and dividend-distribution adjustment.';b.bookGrowth=b.roe*(1-x.financialAssumptions.payoutRatio)-.06;
 assert(financialAssumptionReview(x,true).warnings.some(w=>w.includes('balancing figure')));}
// A missing bridge holds back the purchase forecast but does not downgrade a source-backed business case.
const raw:any=fundamentalFixture();delete raw.financialAssumptions;
const validated=validateFundamentals([raw],{fundamentalPolicy:'investor-v1',fundamentalScope:[{ticker:raw.ticker,currency:'INR',price:50}],fundamentalProfiles:{[raw.ticker]:{website:'https://issuer.example'}}},raw.sources.map((s:any)=>({ticker:raw.ticker,url:s.url,reachable:true})))[0];
assert.equal(validated.decision,'supported');assert(validated.financialAssumptionBlockers.some((s:string)=>s.includes('Financial assumptions')),'Recorded for audit');assert(!validated.returnWarnings.some(isBridgeBlocker),'Not duplicated into return warnings');assert(!validated.blockingReasons.some((s:string)=>s.includes('Financial assumptions')));
assert.equal(fundamentalCheck({fundamentalPolicy:'investor-v1',fundamentalReviews:{[raw.ticker]:validated}},raw.ticker,50).status,'financial-reconciliation');
// The log must use the exact same binding code scenario, not the more optimistic research target.
const intrinsic={value:40,inputs:{bookPerShare:100,roePct:20,growthPct:5,discountPct:12}};
const {codeModelKey}=await import('../lib/return-basis.mjs');
r.valuation.returnProjection.valuationBasis.codeModelKey=codeModelKey(intrinsic);
const result=returnPotential(50,intrinsic,r,'INR',Date.parse(r.researchedAt));
const row=forecastLogRow(r,intrinsic,true)!;
assert(row);assert.equal(row.passed,result.passes);assert.equal(row.year5Target,result.scenarios[1].targetValue);assert.equal(forecastLogRow(r)?.year5Target,row.year5Target,'With an advisory formula model the logged target does not depend on it');
// Stress rounding and coherent lender identities across a broad range of EPS and growth.
for(let i=1;i<=2000;i++){
 const x=structuredClone(r),f=x.valuation.returnProjection,g=(i%20)/100;
 f.epsNow=10+i%40;f.year5Eps=f.epsNow*(1+g)**5;f.exitPe=5+i%10;f.year5Value=f.year5Eps*f.exitPe;f.dividendPerShare=f.epsNow*.4;
 withFinancialAssumptions(x,{inputs:{bookPerShare:f.epsNow/.2}});
 assert.deepEqual(financialAssumptionIssues(x,true),[]);
 x.financialAssumptions.lender.bookGrowth+=.01;
 assert(financialAssumptionIssues(x,true).length,'A one-point growth inconsistency must fail');assert(financialAssumptionIssues(x,true).every(isBridgeBlocker));
}
console.log('PASS: standard-definition financial bridges, purchase-only gating, cross-source warnings, lookback and fiscal-year periods, superseded interim-bridge blockers, balancing-figure flags, captured-model logging and 2,000 lender stress cases');
