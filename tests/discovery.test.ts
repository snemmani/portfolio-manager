import assert from 'node:assert/strict';
import {reviewed} from './fundamental-fixture.mjs';
import {validateDiscovery,validateIdeas,planDiscovery} from '../lib/discovery';
const time=Date.now()/1000;
const portfolio={name:'Test',cash:5000,value:10000,complete:true};
const snapshot={holdings:[{ticker:'OLD.NS',portfolio:'Test'}],portfolios:[portfolio]};
const candidate:any={ticker:'NEW.NS',market:'IN',name:'New company',category:'B',sector:'Technology',currency:'INR',status:'eligible',price:100,quoteTime:time,matchedScreens:[{category:'B',bucket:'General GARP',criteria:'PEG<1.5'}],metrics:{revenue_growth_yoy:20,earnings_growth_yoy:20,cash_conversion_ratio:1},gateReasons:[]};
const raw={asOf:new Date().toISOString(),screens:[],errors:[],candidates:[candidate]};
const discovery=reviewed(validateDiscovery(raw,snapshot),[{ticker:'NEW',currency:'USD'}]);assert.equal(discovery.candidates[0].status,'eligible');
assert.throws(()=>validateDiscovery({...raw,candidates:[{...candidate,ticker:'OLD.NS'}]},snapshot));
assert.throws(()=>validateDiscovery({...raw,candidates:[candidate,candidate]},snapshot));
assert.equal(validateDiscovery({...raw,candidates:[{...candidate,quoteTime:1}]},snapshot).candidates[0].status,'watchlist');
const idea:any={portfolio:'Test',ticker:'NEW.NS',decision:'enter',conviction:'medium',targetWeightPct:10,thesis:'Growth and cash conversion support a review.',driver:'Revenue grew 20%.',risk:'Forward visibility unverified.',portfolioFit:'Adds a missing technology exposure.'};
const ideas=validateIdeas([idea],{...snapshot,discovery});assert.equal(ideas[0].decision,'enter');
assert.throws(()=>validateIdeas([{...idea,ticker:'MADEUP.NS'}],{...snapshot,discovery}));
assert.equal(validateIdeas([{...idea,conviction:'low',targetWeightPct:15}],{...snapshot,discovery})[0].targetWeightPct,5);
assert.equal(validateIdeas([idea],{...snapshot,discovery:{...discovery,candidates:[{...candidate,status:'watchlist'}]}})[0].decision,'watch');
const holdings=[{ticker:'OLD.NS',portfolio:'Test',value:5000,combinedTotal:10000,sector:'Consumer',action:'Hold'}];
let plan=planDiscovery(portfolio,holdings,5000,'India',discovery,ideas);assert.equal(plan.allocations.length,1);assert.equal(plan.allocations[0].quantity,10);assert.equal(plan.allocations[0].amount,1000);assert.equal(plan.reserve,4000);
plan=planDiscovery(portfolio,holdings,100,'India',discovery,ideas);assert.equal(plan.allocations.length,0);assert.equal(plan.reserve,100);
plan=planDiscovery(portfolio,holdings,5000,'India',{...discovery,candidates:[{...candidate,researchPrice:80}]},ideas);assert.equal(plan.allocations.length,0);
plan=planDiscovery(portfolio,holdings,5000,'India',{...discovery,candidates:[{...candidate,quoteTime:1}]},ideas);assert.equal(plan.allocations.length,0);
plan=planDiscovery(portfolio,holdings,5000,'US',discovery,ideas);assert.equal(plan.allocations.length,0);
const commodityIdea={...ideas[0],category:'C'};
plan=planDiscovery(portfolio,[{...holdings[0],sector:'Commodities',value:1900}],5000,'India',{...discovery,candidates:[{...candidate,sector:'Commodities',category:'C'}]},[commodityIdea]);assert.equal(plan.allocations.length,0);
// Financials cap (35%): existing financials at 3,400 of 10,000 leave 100 of room, below the 5% minimum position.
// (A supplied company check stands in for a supported lender review, so only the sizing rules are exercised.)
const finIdea={...ideas[0]},finCheck={checkNew:()=>({clear:true,status:'supported',reason:'Supported.',review:null,positionCapPct:15} as any)};
plan=planDiscovery(portfolio,[{...holdings[0],sector:'Financials',value:3400}],5000,'India',{...discovery,candidates:[{...candidate,sector:'Financials'}]},[finIdea],finCheck);assert.equal(plan.allocations.length,0,'Financials cap blocks the entry');assert.match(plan.skipped[0].reason,/Financials exposure cap \(35%\)/);
plan=planDiscovery(portfolio,[{...holdings[0],sector:'Financials',value:2000}],5000,'India',{...discovery,candidates:[{...candidate,sector:'Financials'}]},[finIdea],finCheck);assert.equal(plan.allocations.length,1,'Room under the financials cap still allows a position');assert.ok(plan.allocations[0].amount<=1500);
// Held-company sectors from the screener are kept only when well formed.
assert.deepEqual(validateDiscovery({...raw,heldSectors:{'SARDAEN.NS':{sector:'Commodities',industry:'Steel'},'BAD.NS':{sector:'Crypto'},'bad ticker':{sector:'Financials'}}},snapshot).heldSectors,{'SARDAEN.NS':{sector:'Commodities',industry:'Steel'}});
assert.deepEqual(validateDiscovery(raw,snapshot).heldSectors,{});
const us={...candidate,ticker:'NEW',market:'US',currency:'USD',price:30};
plan=planDiscovery(portfolio,holdings,5000,'US',{...discovery,fx:80,candidates:[us]},[{...ideas[0],ticker:'NEW',market:'US'}]);assert.equal(plan.allocations[0].quantity,.4166);assert.ok(plan.allocations[0].amount<=1000);
console.log('PASS: candidate provenance, duplicate/held rejection, stale gates, model whitelist, low-conviction cap, whole/fractional sizing, reserves, FX, price gaps, commodity and financials caps, held-company sectors.');
