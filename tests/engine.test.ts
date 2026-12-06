import assert from 'node:assert/strict';
import {ledger,assess,deployment,isStale} from '../lib/engine';
const q=(ticker='AAA.NS',price=100):any=>({ticker,price,currency:'INR',time:Date.now()/1000,previous:99,history:[],splits:[],stale:false});
const row=(Id:number,type:string,shares:number,cost:number,date='2025-01-01',Ticker='AAA.NS',Portfolio='Test'):any=>({Id,TransactionType:type,NoOfShares:shares,CostPerShare:cost,Date:date,Ticker,Portfolio});
const rows=[row(1,'Buy',10,100),row(2,'Buy',10,200),row(3,'Sell',15,250),row(4,'Deposit',1,5000,'2025-01-01','CASH')];
const book=ledger(rows,{'AAA.NS':q()},85),p=book.portfolios[0],h=book.holdings[0];
assert.equal(h.shares,5);assert.equal(h.basisNative,1000);assert.equal(p.realised,1750);assert.equal(p.cash,5000);assert.equal(h.value,500);assert.equal(p.value,5500);
assert.equal(ledger(rows,{},85).holdings[0].value,null);assert.equal(ledger(rows,{},85).portfolios[0].complete,false);
const nofx=ledger([row(1,'Buy',2,100,'2025-01-01','ORCL'),row(2,'Buy',1,50,'2025-01-01','MSFT')],{ORCL:{...q('ORCL'),currency:'USD'},MSFT:{...q('MSFT'),currency:'USD'}},null);const orcl=nofx.holdings.find((h:any)=>h.ticker==='ORCL');assert.equal(orcl.value,null);assert.equal(orcl.nonDiscretionary,true);
// A portfolio holding only locked plans is hidden from holdings, portfolios, totals and household weights.
const locked=ledger([row(1,'Buy',10,100),row(2,'Buy',5,100,'2025-01-01','ORCL','Plan')],{'AAA.NS':q(),ORCL:{...q('ORCL',100),currency:'USD'}},85);
assert.deepEqual(locked.portfolios.map((p:any)=>p.name),['Test']);assert.ok(locked.holdings.every((h:any)=>h.ticker!=='ORCL'));assert.equal(locked.totals.value,1000);assert.equal(locked.holdings[0].aggregateWeight,100);
assert.deepEqual(locked.hiddenPortfolios.map((p:any)=>[p.name,p.value]),[['Plan',42500]]);assert.ok(locked.tradeHistory.every((h:any)=>h.portfolio!=='Plan'));
const oversold=ledger([row(1,'Sell',10,100)],{'AAA.NS':q()},85);assert.equal(oversold.warnings.length,1);
const split=ledger([row(1,'Buy',10,100)],{'AAA.NS':{...q(),splits:[{date:'2025-06-01',ratio:2}]}},85);assert.equal(split.holdings[0].invalid,true);assert.equal(split.holdings[0].shares,10);
const trim=assess({...h,value:3000,weight:30,shares:30,recent:true}, {...p,value:10000},undefined);assert.equal(trim.action,'Trim');assert.equal(trim.quantity,15);assert.match(trim.reasons.join(' '),/recently/);assert.doesNotMatch(trim.reasons.join(' '),/Is this too early/);
assert.equal(assess({...h,nonDiscretionary:true,weight:80},p,undefined).action,'Locked');
assert.equal(assess({...h,quote:{...q(),stale:true}},p,undefined).action,'Review');
const f:any={date:'2026-03-31',fresh:true,roe:20,revenueGrowth:20,earningsGrowth:20,pe:20,peg:1,fcf:100,cashConversion:1,debtEquity:.3,pb:2};
const add=assess({...h,weight:5},p,f);assert.equal(add.action,'Add candidate');
assert.equal(assess({...h,weight:5,recent:true},p,{...f,cashConversion:.5}).action,'Watch');
assert.equal(assess({...h,sector:'Financials',weight:5},p,f).action,'Hold');
const dp={name:'Test',cash:1000,value:10000,complete:true};const dh={...add,price:100,fx:1,value:500,weight:5,aggregateWeight:5,aggregateValue:500,combinedTotal:10000,currency:'INR',sector:'Technology'};
const plan=deployment(dp,[dh],10000,'India');assert.equal(plan.budget,1000);assert.equal(plan.allocations[0].quantity,10);assert.equal(plan.reserve,0);assert.ok(plan.allocations[0].amount<=dp.cash);
assert.equal(deployment(dp,[{...dh,aggregateWeight:16}],1000,'India').reserve,1000);
assert.equal(deployment({...dp,complete:false},[dh],1000,'India').allocations.length,0);
assert.equal(isStale(null),true);assert.equal(isStale(Date.parse('2026-11-03T10:00:00Z')/1000,Date.parse('2026-11-03T13:00:00Z'),'INR'),false);
// Held-company sectors: the reviewed SECTORS map wins, screener sectors fill gaps, the rest stay Unclassified.
{const t=['SARDAEN.NS','HDFCBANK.NS','ZZZ.NS'],sb=ledger(t.map((x,i)=>row(i+1,'Buy',1,100,'2025-01-01',x)),Object.fromEntries(t.map(x=>[x,q(x)])),85,{'SARDAEN.NS':{sector:'Commodities',industry:'Steel'},'HDFCBANK.NS':{sector:'Technology',industry:'Software'}});
 const by=(x:string)=>sb.holdings.find((h:any)=>h.ticker===x);
 assert.equal(by('SARDAEN.NS').sector,'Commodities');assert.equal(by('SARDAEN.NS').industry,'Steel');assert.equal(by('HDFCBANK.NS').sector,'Financials');assert.equal(by('HDFCBANK.NS').industry,undefined);assert.equal(by('ZZZ.NS').sector,'Unclassified');}
console.log('PASS: FIFO, explicit cash, missing prices/FX, oversells, corporate actions, ORCL lock, hidden locked-only portfolios, stale-price gates, recent-lot patience, sector gates and cash caps.');
// Cash dates obey the same integrity boundary as stock trades.
for(const date of ['2099-01-01','not-a-date','']){
 const b=ledger([row(1,'Buy',10,100),row(2,'Deposit',1,100000,date,'CASH')],{'AAA.NS':q()},85);
 assert.equal(b.portfolios[0].cash,0);assert.equal(b.portfolios[0].complete,false);assert.equal(deployment(b.portfolios[0],b.holdings,100000,'India').allocations.length,0);
}
for(const cash of [0,1,100000,-1]){
 const b=ledger([row(1,'Buy',10,100),row(2,'Buy',5,100,'2025-01-01','ORCL','Plan'),row(3,cash<0?'Withdraw':'Deposit',1,Math.abs(cash),'2025-01-01','CASH','Plan')],{'AAA.NS':q(),ORCL:{...q('ORCL'),currency:'USD'}},85);
 assert.equal(b.totals.value,1000);assert.equal(b.holdings[0].aggregateWeight,100);assert.equal(b.portfolios.length,1);assert.equal(b.hiddenPortfolios[0].value,42500+cash);
}
