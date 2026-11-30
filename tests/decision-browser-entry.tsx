/** Browser-only synthetic portfolio: no provider calls, research, trades or alerts. */
import React from 'react';
import {createRoot} from 'react-dom/client';
import DashboardShell from '../components/dashboard/shell';
import {storedFundamental} from './fundamental-fixture.mjs';
import {executionFromContext} from '../lib/execution-engine';
import {ruleIdeas} from '../lib/event-policy';
import {companyGateIndex,GATE_POLICY} from '../lib/jarvis-gates';
const now=new Date().toISOString();
const make=(ticker:string,price=200)=>({ticker,portfolio:'Test',action:'Add candidate',currency:'INR',sector:'Technology',category:'A',price,avg:100,value:price*10,shares:10,weight:5,aggregateWeight:5,aggregateValue:price*10,combinedTotal:100000,unrealised:(price-100)*10,fx:1,quote:{price,previous:price-1,time:Date.now()/1000,stale:false,history:[]},fundamentals:{date:'2026-03-31'},reasons:['Financial checks pass.'],risks:[],notes:[],scorecard:{status:'eligible',warningCount:0,gates:[{id:'solvency',status:'pass',label:'Debt',detail:'Checked'}],warnings:[],metrics:{latestPeriod:'2026-03-31'}}});
const holdings:any[]=[make('WAIT.NS'),make('READY.NS',100),{...make('TANLA.NS',126),action:'Hold',profitReview:{triggered:true,gainPct:26,threshold:25,cooldownUntil:'2099-11-17T18:29:59Z'},buyGate:{active:true,allowed:false,reasons:['Wait after the sale.']}},{...make('LOCK.NS'),nonDiscretionary:true,action:'Locked'}];
const candidates=Array.from({length:62},(_,i)=>({...make('NEW'+String(i).padStart(2,'0')+'.NS',i===61?100:200),researchPrice:i===61?98.71:200,name:'Example company '+i,market:'IN',status:'eligible',screenPolicy:GATE_POLICY,metrics:{statementDate:'2026-03-31'},matchedScreens:[],gateReasons:[],evidenceGaps:[],quoteTime:Date.now()/1000,stale:false,sourceUrl:'https://example.com'}));
const reviews=Object.fromEntries([...holdings,...candidates].map(h=>{const r:any=storedFundamental(h.ticker,'INR',150);return[h.ticker,{...r,policyVersion:'materiality-v3',blockingReasons:[],warnings:[]}]}));
const events=Object.fromEntries([...holdings,...candidates].map(h=>[h.ticker,{ok:true,checkedAt:now,issues:[]} ]));
const portfolio={name:'Test',value:100000,equity:90000,invested:80000,cash:10000,complete:true,holdings};
const snapshot={asOf:now,holdings,portfolios:[portfolio],totals:portfolio,fx:85,indices:[],warnings:[]};
const policy={fundamentalPolicy:'investor-v1',fundamentalReviews:reviews,events,annualDocuments:[],annualDocumentsAvailable:true};
const discovery={...policy,asOf:now,candidates,screens:[],errors:[],fx:85,householdComplete:true,rulesBased:true,companyGates:companyGateIndex(candidates,holdings)};
const ideas=ruleIdeas([portfolio],discovery);
(window as any).__mode='ready';(window as any).__requests=[];
window.fetch=async(input:any,init:any={})=>{
 const url=new URL(String(input),location.origin);(window as any).__requests.push({path:url.pathname,method:init.method||'GET'});
 if(init.method&&init.method!=='GET')throw Error('Writes forbidden in browser test');
 if((window as any).__mode==='offline'&&url.pathname==='/api/analysis')return new Response(JSON.stringify({error:'Synthetic connection failure'}),{status:503});
 let body:any={};
 if(url.pathname==='/api/portfolio')body=(window as any).__mode==='closed'?{...snapshot,holdings:holdings.filter(h=>h.ticker!=='WAIT.NS')}:snapshot;
 else if(url.pathname==='/api/analysis')body={...policy,fundamentalReviews:(window as any).__mode==='missing'?{}:reviews};
 else if(url.pathname==='/api/discovery')body={discovery,ideas,rulesBased:true,holdingRecommendations:[]};
 else if(url.pathname==='/api/research/status')body={current:null,runner:{online:true},history:[]};
 else if(url.pathname==='/api/reports')body={reports:[]};
 else if(url.pathname==='/api/execution'){
  const ticker=url.searchParams.get('ticker');
  body=ticker==='NEW61.NS'||ticker==='NEW00.NS'
   ? executionFromContext({snap:snapshot,report:null,rulesBased:true,live:{discovery,ideas}},
    {price:ticker==='NEW61.NS'?100:200,currency:'INR',quoteTime:Date.now()/1000,sessionOpen:true,fresh:true,sufficient:true,reasons:[],atr14:4,levels:{low20:ticker==='NEW61.NS'?98:198},recentCloses:ticker==='NEW61.NS'?[100,100,100]:[200,200,200]},
    {ticker,portfolio:'Test',budget:url.searchParams.get('budget')})
   : {ticker,portfolio:'Test',limitations:[],sources:[],technical:{currency:'INR',quoteTime:Date.now()/1000,sessionOpen:false},plan:{authorized:false,canDraft:false,side:url.searchParams.get('intent')==='profit'?'sell':'buy',quantity:null,limit:null,zone:null,rewardRisk:null,decisionReason:'Waiting period and order checks have not cleared.',reasons:[],blockers:['Waiting period and order checks have not cleared.']}};
 }
 return new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}});
};
createRoot(document.getElementById('root')!).render(<DashboardShell/>);
