// Synthetic, representative cases for the decision brief and workflow comparison.
// Extends the practicality fixture with cases the live capture cannot show.
import {storedFundamental,withFinancialAssumptions} from './fundamental-fixture.mjs';
import {decorateTrades,DEFAULT_TRADE_POLICY,tradeKey} from '../lib/trade-policy';
import {companyGateIndex,GATE_POLICY} from '../lib/jarvis-gates';
import {withHoldingSteps,decisionResearchPolicy} from '../lib/holding-steps';

export const AT=Date.parse('2026-11-30T09:30:00Z'); // Monday 15:00 IST, NSE open
const iso=(hours=0)=>new Date(AT+hours*3600000).toISOString();
const period='2026-03-31',quoteTime=AT/1000-30;
// Two-stage earnings-power inputs that roll forward (see codeFutureValue).
const formula=(value:number)=>({value,method:'Synthetic two-stage earnings power',binding:true,currency:'INR',
 inputs:{earningsPerShare:value/16,startGrowthPct:12,terminalGrowthPct:4,discountPct:12,rocePct:22}});

export function candidate(ticker:string,price=100,hours=-3,intrinsic:any=null){
 return {ticker,name:ticker.replace('.NS',''),price,researchPrice:price===100?98.71:price,quoteTime,screenedAt:iso(hours),currency:'INR',market:'IN',
  status:'eligible',screenPolicy:GATE_POLICY,sector:'Technology',category:'B',stale:false,metrics:{statementDate:period,roce:22},
  gateReasons:[],evidenceGaps:[],matchedScreens:['quality'],...(intrinsic?{scorecard:{status:'eligible',warningCount:0,intrinsic,severe:[]}}:{})};
}
export function review(ticker:string,maxEntry=115,target=237.5,bear=122){
 const value:any=storedFundamental(ticker,'INR',maxEntry);
 value.statementPeriod=period;
 value.annuals.forEach((row:any,i:number)=>{row.period=`${2022+i}-03-31`;});
 Object.assign(value,{researchedAt:iso(),expiresAt:iso(30*24),policyVersion:'materiality-v3',blockingReasons:[],warnings:[],eventFingerprint:'clear'});
 value.sources.forEach((s:any)=>{s.publishedAt=s.kind==='annual_report'?'2026-06-25':iso();});
 Object.assign(value.valuation.returnProjection,{asOf:iso(),epsNow:7,year5Value:target,year3Value:target<172?148:172,
  year5Eps:target/19,exitPe:19,historicalMedianPe:19,peAtReview:14.3,priceAtReview:100,year5BearValue:bear,dividendPerShare:0});
 withFinancialAssumptions(value);
 value.financialAssumptions.multipleEvidence.period='2022-03-31 to 2026-03-31';
 return value;
}
function holding(ticker:string,price:number,action='Hold',extra:any={}){
 return {ticker,price,avg:100,shares:20,lots:[{date:'2026-09-01',shares:20,cost:100}],portfolio:'Test',currency:'INR',fx:1,
  value:price*20,weight:price*20/1000,sector:'Technology',category:'B',historyKey:'synthetic lots',action,quote:{time:quoteTime,stale:false},
  lastBuy:'2026-09-01',fundamentals:{date:period},reasons:['Latest company figures and position size were checked.'],risks:[],...extra};
}

/** Case → what a careful investor should conclude. */
export const EXPECTED:Record<string,string>={
 'BUY.NS':'buy','EXPENSIVE.NS':'price','MISSING.NS':'research','CONFLICT.NS':'numbers','STALESCREEN.NS':'data',
 'FAILEDQUOTE.NS':'data','HURDLE.NS':'price','ABOVEFORMULA.NS':'research','PLAUSIBLE.NS':'research','COOL.NS':'cooldown',
};

export function briefFixture({screenAgeHours=-3}:{screenAgeHours?:number}={}){
 const candidates=[
  candidate('BUY.NS',100,screenAgeHours),candidate('EXPENSIVE.NS',120,screenAgeHours),candidate('MISSING.NS',100,screenAgeHours),
  candidate('CONFLICT.NS',100,screenAgeHours),candidate('STALESCREEN.NS',100,-7),{...candidate('FAILEDQUOTE.NS',100,screenAgeHours),stale:true},
  candidate('HURDLE.NS',100,screenAgeHours),
  candidate('ABOVEFORMULA.NS',100,screenAgeHours,formula(80)), // unresearched; price above its binding formula value
  candidate('PLAUSIBLE.NS',100,screenAgeHours,formula(160)),   // unresearched; the formula allows the price
  candidate('COOL.NS',100,screenAgeHours),                     // sold recently; waiting period still running
  candidate('HIDDEN.NS',100,screenAgeHours),                   // held in the locked portfolio
 ];
 const holdings=[holding('KEEP.NS',108),holding('PROFIT.NS',226),{...holding('LOCKED.NS',100,'Locked'),nonDiscretionary:true},
  holding('TRIM.NS',110,'Trim',{weight:18.2,quantity:3,reasons:['Position is 18.2%: above the 17% trim trigger.']})];
 const seed={asOf:iso(),portfolios:[{name:'Test',cash:10000,value:100000,complete:true,holdings}],holdings,
  hiddenPortfolios:[{name:'Locked',value:50000,holdings:['HIDDEN.NS']}],tradeHistory:[],totals:{value:100000},fx:90};
 const snap:any=decorateTrades(seed,DEFAULT_TRADE_POLICY);
 snap.buyGates[tradeKey('Test','COOL.NS')]={active:true,allowed:false,status:'cooldown',cooldownUntil:iso(5*24),reasons:['Buying waits 14 calendar days after the recorded sale.']};
 const fundamentalReviews:any=Object.fromEntries([...candidates,...holdings]
  .filter(c=>!['MISSING.NS','ABOVEFORMULA.NS','PLAUSIBLE.NS'].includes(c.ticker)).map(c=>[c.ticker,review(c.ticker)]));
 fundamentalReviews['EXPENSIVE.NS']=review('EXPENSIVE.NS',110,260,110);
 fundamentalReviews['HURDLE.NS']=review('HURDLE.NS',115,170,108);
 fundamentalReviews['CONFLICT.NS'].financialAssumptions.payoutRatio=.25;
 const events=Object.fromEntries([...candidates,...holdings].map(c=>[c.ticker,{ok:true,checkedAt:iso(),issues:[],fingerprint:'clear'}]));
 const evidence={fundamentalReviews,events,eventAcks:{},annualDocuments:[],annualDocumentsAvailable:true,current:null};
 const decorated=withHoldingSteps(snap,evidence);
 const screen={asOf:iso(-7),criteriaVersion:'jarvis-paginated-v2',rulesBased:true,candidates,fx:90,householdComplete:true,
  buyGates:snap.buyGates,combinedTotal:100000,companyGates:companyGateIndex(candidates,holdings)};
 const policy=decisionResearchPolicy(screen,decorated.decisionPolicy,decorated.holdings);
 return {snapshot:decorated,policy,at:AT,candidates};
}
