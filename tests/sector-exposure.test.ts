import assert from 'node:assert/strict';
import {capChecks,capState,sectorExposure} from '../lib/sector-exposure';
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);

// Cap states: near means within 2 points of the cap; above the cap is over.
assert.equal(capState(30,35),'ok');
assert.equal(capState(33,35),'near');
assert.equal(capState(35,35),'near');
assert.equal(capState(35.1,35),'over');
assert.equal(capState(80,null),'ok');

// Shares use portfolio value including cash, not equity alone.
const holdings=[
 {sector:'Financials',value:41},
 {sector:'Industrials',value:15},
 {sector:'Commodities',value:14},
 {sector:undefined,value:5},
 {sector:'Technology',value:NaN},
];
const rows=sectorExposure(holdings,100,25);
assert.deepEqual(rows.map(r=>r.sector),['Financials','Industrials','Commodities','Unclassified','Cash']);
near(rows[0].pct,41);
assert.equal(rows[0].cap,35);
assert.equal(rows[0].state,'over');
assert.equal(rows[1].cap,null);
assert.equal(rows[2].cap,20);
near(rows.at(-1)!.pct,25);
assert.equal(sectorExposure(holdings,100,0).some(r=>r.sector==='Cash'),false);
assert.deepEqual(sectorExposure(holdings,0,0).map(r=>r.pct),[0,0,0,0]);

// Cyclical combines industrials and commodities against the 25% cap.
const checks=Object.fromEntries(capChecks(holdings,100).map(c=>[c.key,c]));
near(checks.financials.pct,41);
near(checks.cyclical.pct,29);
assert.equal(checks.cyclical.cap,25);
assert.equal(checks.cyclical.state,'over');
near(checks.commodity.pct,14);
assert.equal(checks.commodity.state,'ok');
console.log('sector exposure ok');
