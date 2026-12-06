import assert from 'node:assert/strict';
import {contributions,ledgerReturns,moneyWeightedReturn,xirr} from '../lib/xirr';

const DAY=86400000,t=(d:string)=>Date.parse(d+'T00:00:00Z');
const close=(a:number|null,b:number,eps=1e-6)=>assert.ok(a!==null&&Math.abs(a-b)<eps,`${a} != ${b}`);

// One year, 100 in and 110 out is exactly 10%.
close(xirr([{t:t('2025-01-01'),amount:-100},{t:t('2026-01-01'),amount:110}]),0.10);
// Two equal deposits a year apart growing to a known value: 100·1.2² + 100·1.2 = 264.
close(xirr([{t:t('2024-01-01'),amount:-100},{t:t('2024-12-31'),amount:-100},{t:t('2025-12-31'),amount:264}]),0.2,1e-3);
// Losses solve too, and no sign change means no answer.
close(xirr([{t:t('2025-01-01'),amount:-100},{t:t('2026-01-01'),amount:70}]),-0.30);
assert.equal(xirr([{t:t('2025-01-01'),amount:-100},{t:t('2026-01-01'),amount:-10}]),null);
assert.equal(xirr([{t:t('2025-01-01'),amount:-100}]),null);

// A buy with its paired cash withdrawal on the same day is not new money; a standalone deposit is.
const rows:any[]=[
 {Id:1,Portfolio:'A',Ticker:'CASH',Date:'2025-01-01',TransactionType:'Deposit',NoOfShares:1,CostPerShare:1000},
 {Id:2,Portfolio:'A',Ticker:'TCS.NS',Date:'2025-01-02',TransactionType:'Buy',NoOfShares:2,CostPerShare:300},
 {Id:3,Portfolio:'A',Ticker:'CASH',Date:'2025-01-02',TransactionType:'Withdraw',NoOfShares:1,CostPerShare:600},
 {Id:4,Portfolio:'A',Ticker:'TCS.NS',Date:'2025-06-01',TransactionType:'Sell',NoOfShares:1,CostPerShare:350},
 {Id:5,Portfolio:'A',Ticker:'CASH',Date:'2025-06-01',TransactionType:'Deposit',NoOfShares:1,CostPerShare:350},
 {Id:6,Portfolio:'A',Ticker:'INFY.NS',Date:'2025-07-01',TransactionType:'Buy',NoOfShares:1,CostPerShare:500},
 {Id:7,Portfolio:'B',Ticker:'ORCL',Date:'2025-03-01',TransactionType:'Buy',NoOfShares:1,CostPerShare:100},
 {Id:8,Portfolio:'B',Ticker:'KIRLPNU.NS',Date:'2025-04-01',TransactionType:'Buy',NoOfShares:20,CostPerShare:0},
];
const c=contributions(rows,90);
assert.deepEqual(c.flows.A,[{date:'2025-01-01',amount:1000},{date:'2025-07-01',amount:500}],'paired legs cancel; a buy without a cash leg is new money');
assert.deepEqual(c.flows.B,[{date:'2025-03-01',amount:9000}],'USD trades convert at the given rate; zero-cost bonus shares add nothing');
assert.ok(c.usd.has('B')&&!c.usd.has('A'));
assert.ok(contributions(rows,null).invalid.has('B'),'no USD rate, no figure for a USD portfolio');
assert.ok(contributions([{Id:9,Portfolio:'C',Ticker:'CASH',Date:'2025-01-01',TransactionType:'Transfer',NoOfShares:1,CostPerShare:5}] as any,1).invalid.has('C'));

// Whole-ledger returns: A grew 1500 in to 1650 by year end.
const asOf=t('2026-01-01');
const r=ledgerReturns(rows,[{name:'A',value:1650},{name:'B',value:9000,unpriced:1}],90,asOf);
assert.ok(r.portfolios.A.xirr!>0&&r.portfolios.A.xirr!<20);
assert.equal(r.portfolios.A.netContributed,1500);
assert.equal(r.portfolios.A.since,'2025-01-01');
assert.equal(r.portfolios.A.days,365);
assert.equal(r.portfolios.A.gain,150);
assert.equal(r.portfolios.B.gain,null);
assert.equal(r.portfolios.B.xirr,null);
assert.equal(r.portfolios.B.reason,'Some holdings cannot be valued.');
assert.equal(r.portfolios.B.usdAtTodayRate,true);
assert.equal(r.household.xirr,null,'one unvalued portfolio leaves the household without a figure');
const both=ledgerReturns(rows,[{name:'A',value:1650},{name:'B',value:9900}],90,asOf);
assert.ok(both.household.xirr!>0);
assert.equal(both.household.netContributed,10500);

// Too little history, or no transactions, gives a reason instead of a number.
assert.equal(moneyWeightedReturn([{date:'2025-12-20',amount:100}],101,asOf).reason,'Less than a month of history.');
assert.equal(moneyWeightedReturn([],0,asOf).reason,'No transactions recorded.');
// Under a year the annualised rate exceeds the plain gain; the gain stays exact.
const half=moneyWeightedReturn([{date:'2025-07-01',amount:100}],110,asOf);
close(half.gain!,10);
assert.ok(half.xirr!>10);
assert.equal(moneyWeightedReturn([{date:'2025-12-20',amount:100}],101,asOf).gain,1,'gain is known even with too little history for a rate');
console.log('xirr ok');
