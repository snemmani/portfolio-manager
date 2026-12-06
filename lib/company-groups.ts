/** Household view of holdings: one entry per company across every portfolio that owns it. */
import {RULES} from './engine';

const GROUP_RANK:Record<string,number>={attention:0,buy:1,wait:2,quiet:3};

/** Lower is more urgent: attention, then buy, then wait, then no change; ties go to the decision's own priority. */
export function decisionRank(decision:any):number{
 const rank=GROUP_RANK[decision?.group]??GROUP_RANK.wait;
 const priority=Number.isFinite(decision?.priority)?decision.priority:9;
 return rank*100+priority;
}

const num=(v:any)=>Number.isFinite(v)?Number(v):null;
const total=(rows:any[],key:string)=>{let sum=0;for(const r of rows){const v=num(r?.[key]);if(v===null)return null;sum+=v;}return sum;};

export type CompanyGroup={
 key:string;isGroup:true;ticker:string;sector?:string;currency?:string;price?:number;quote?:any;
 portfolio:string;portfolios:string[];shares:number|null;value:number|null;invested:number|null;unrealised:number|null;
 /** Share of the household value (equities + cash), when a household value is given. */
 weight:number|null;
 /** Largest single-portfolio weight, the one the concentration rule acts on. */
 maxWeight:number|null;maxWeightPortfolio:string|null;nearTrim:boolean;
 decision:any;decisionsDiffer:boolean;nonDiscretionary:boolean;subRows:any[];
};

/**
 * Groups holdings by ticker. Members are sorted by value (largest first) and the company takes the
 * most urgent member decision. Totals are null when any member's figure is unknown.
 */
export function groupByCompany(holdings:any[],householdValue?:number):CompanyGroup[]{
 const byTicker=new Map<string,any[]>();
 for(const h of holdings||[]){if(!h?.ticker)continue;const list=byTicker.get(h.ticker);if(list)list.push(h);else byTicker.set(h.ticker,[h]);}
 const groups:CompanyGroup[]=[];
 for(const [ticker,members] of byTicker){
  const sorted=[...members].sort((a,b)=>(num(b.value)??-1)-(num(a.value)??-1)||String(a.portfolio).localeCompare(String(b.portfolio)));
  const lead=sorted[0];
  const urgent=[...sorted].sort((a,b)=>decisionRank(a.decision)-decisionRank(b.decision))[0];
  const value=total(sorted,'value');
  const weighted=sorted.filter(h=>num(h.weight)!==null).sort((a,b)=>b.weight-a.weight)[0];
  const labels=new Set(sorted.map(h=>h.decision?.label??''));
  groups.push({
   key:'company:'+ticker,isGroup:true,ticker,sector:lead.sector,currency:lead.currency,price:lead.price,quote:lead.quote,
   portfolio:sorted.map(h=>h.portfolio).join(', '),portfolios:sorted.map(h=>h.portfolio),
   shares:total(sorted,'shares'),value,invested:total(sorted,'invested'),unrealised:total(sorted,'unrealised'),
   weight:value!==null&&Number.isFinite(householdValue)&&householdValue!>0?value/householdValue!*100:null,
   maxWeight:weighted?weighted.weight:null,maxWeightPortfolio:weighted?weighted.portfolio:null,
   nearTrim:!!weighted&&weighted.weight>RULES.single,
   decision:urgent?.decision,decisionsDiffer:labels.size>1,nonDiscretionary:sorted.every(h=>h.nonDiscretionary),
   subRows:sorted,
  });
 }
 return groups;
}
