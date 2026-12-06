import assert from 'node:assert/strict';
import {decisionRank,groupByCompany} from '../lib/company-groups';

const hold={group:'quiet',priority:5,label:'Hold'};
const wait={group:'wait',priority:4,label:'Wait for a lower price'};
const review={group:'attention',priority:0,label:'Review this holding'};
const profit={group:'attention',priority:1,label:'Review profit-taking'};

// Urgency: attention before buy before wait before no change; priority breaks ties.
assert.ok(decisionRank(review)<decisionRank(profit));
assert.ok(decisionRank(profit)<decisionRank({group:'buy',priority:2}));
assert.ok(decisionRank({group:'buy',priority:2})<decisionRank(wait));
assert.ok(decisionRank(wait)<decisionRank(hold));
assert.equal(decisionRank(undefined),decisionRank({group:'wait'}));

const holdings=[
 {ticker:'HDFCBANK.NS',portfolio:'Ishaan',shares:61,value:52588,invested:47894,unrealised:4694,weight:16.4,decision:hold},
 {ticker:'HDFCBANK.NS',portfolio:'Sumedha',shares:70,value:60347,invested:53169,unrealised:7178,weight:10.8,decision:hold},
 {ticker:'HDFCBANK.NS',portfolio:'Nandan',shares:46,value:39657,invested:36618,unrealised:3039,weight:16.5,decision:wait},
 {ticker:'COALINDIA.NS',portfolio:'Ishaan',shares:30,value:10850,invested:11989,unrealised:-1139,weight:3.4,decision:review},
 {ticker:'INFY.NS',portfolio:'ShankarIndia',shares:43,value:50400,invested:null,unrealised:null,weight:10,decision:wait,nonDiscretionary:true},
];
const groups=groupByCompany(holdings,1_000_000);
assert.equal(groups.length,3);
const hdfc=groups.find(g=>g.ticker==='HDFCBANK.NS')!;
assert.deepEqual(hdfc.portfolios,['Sumedha','Ishaan','Nandan'],'members sort by value, largest first');
assert.equal(hdfc.shares,177);
assert.equal(hdfc.value,152592);
assert.equal(hdfc.unrealised,14911);
assert.ok(Math.abs(hdfc.weight!-15.2592)<1e-9,'weight is share of household value');
assert.equal(hdfc.maxWeight,16.5);
assert.equal(hdfc.maxWeightPortfolio,'Nandan');
assert.equal(hdfc.nearTrim,true);
assert.equal(hdfc.decision,wait,'most urgent member decision wins');
assert.equal(hdfc.decisionsDiffer,true);
assert.equal(hdfc.subRows.length,3);
assert.equal(hdfc.nonDiscretionary,false);

const coal=groups.find(g=>g.ticker==='COALINDIA.NS')!;
assert.equal(coal.decision,review);
assert.equal(coal.decisionsDiffer,false);
assert.equal(coal.nearTrim,false);

const infy=groups.find(g=>g.ticker==='INFY.NS')!;
assert.equal(infy.invested,null,'unknown cost stays unknown');
assert.equal(infy.unrealised,null);
assert.equal(infy.nonDiscretionary,true);

assert.equal(groupByCompany(holdings)[0].weight,null,'no household value, no household weight');
assert.deepEqual(groupByCompany([]),[]);
console.log('company groups ok');
