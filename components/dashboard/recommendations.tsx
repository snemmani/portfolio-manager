'use client';
import {RoleTag} from './role-news';
import {useState} from 'react';
import {useHoldings} from './view-data';
import type {ViewProps} from './types';
import {decisionAction} from '../../lib/trade-policy';
import {holdingDecisionSummary} from '../../lib/decision-summary';
import InlineTradePlan from '../inline-trade-plan';
import BuyLimit from '../buy-limit';
import {Panel,SignalBadge,Segmented,Empty,decisionSignal} from '../terminal/ui';
import {inr,px,symbol} from '../terminal/format';

type Group='attention'|'buy'|'wait'|'quiet';
const groups:[Group,string][]=[['attention','Needs attention'],['buy','Consider buying'],['wait','Waiting'],['quiet','No change']];
export default function RecommendationsView({data,portfolio,setSelected,showExecution,navigate}:ViewProps){
 const holdings=useHoldings(data,portfolio);
 const [group,setGroup]=useState<Group>('attention');
 const rows=holdings.map((h:any)=>({...h,decision:h.decision||holdingDecisionSummary(h,h.purchaseStep)}));
 const selected=rows.filter((h:any)=>h.decision.group===group).sort((a:any,b:any)=>a.decision.priority-b.decision.priority||a.ticker.localeCompare(b.ticker));
 // One card per company: portfolios holding the same stock share a card, each keeping its own order checks.
 const companies=Object.values<any[]>(selected.reduce((m:Record<string,any[]>,h:any)=>{(m[h.ticker]||=[]).push(h);return m;},{})).map((list:any[])=>list.sort((a:any,b:any)=>a.decision.priority-b.decision.priority||(b.value||0)-(a.value||0)));
 // A plain function, not a component: InlineTradePlan must keep its state across re-renders.
 const body=(h:any,reason?:boolean,compact?:boolean)=>{
  const d=h.decision,action=decisionAction(h),sale=['Trim','Profit review','Exit review'].includes(action);
  return <>
   {reason&&<><p className={compact?'mt-1.5 text-xs':'mt-2 text-sm'}>{d.reason}</p><p className="mt-1 text-xs text-muted-foreground">{d.next}</p></>}
   {d.group==='wait'&&d.detail&&<p className="mt-1 text-xs">{d.detail}</p>}
   {d.buyLimit&&!sale&&<div className="mt-2"><BuyLimit value={d.buyLimit} currency={h.currency}/></div>}
   {(sale||d.group==='buy')&&<div className={compact?'mt-2':'mt-3'}><InlineTradePlan ticker={h.ticker} portfolio={h.portfolio} action={sale?action:'buy'} revision={data?.asOf} referencePrice={h.price} currency={h.currency}/></div>}
   <footer className={(compact?'mt-2':'mt-3')+' flex gap-4 text-xs'}><button onClick={()=>setSelected(h)} className="text-brand hover:underline">Why this decision?</button>{(sale||d.group==='buy')&&<button onClick={()=>showExecution(h.ticker,h.portfolio,undefined,!h.nonDiscretionary,action==='Profit review'?'profit':undefined)} className="text-brand hover:underline">Check order</button>}</footer>
  </>;
 };
 return <div className="grid gap-3">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h3 className="text-sm font-semibold">Should I keep, trim or sell anything I own?</h3>
   <button className="text-xs text-brand hover:underline" onClick={()=>navigate('Deploy cash')}>Check what I can buy</button>
  </div>
  <Segmented value={group} onChange={setGroup} options={groups.map(([value,label])=>({value,label,count:new Set(rows.filter((h:any)=>h.decision.group===value).map((h:any)=>h.ticker)).size}))}/>
  <p className="text-xs text-muted-foreground">{group==='attention'?'Review position risks first, then profit-taking. The order check confirms quantities, waiting periods and any required approval.':group==='buy'?'These holdings may support an addition. Cash, position limits and order checks still apply.':group==='wait'?'Each stock shows what needs to change before the next step.':'No position change is currently proposed. Buying more still needs its own checks.'}</p>
  {companies.length?<div className="grid gap-3 xl:grid-cols-2">{companies.map((members:any[])=>{
   const lead=members[0],d=lead.decision,shared=members.every((h:any)=>h.decision.label===d.label&&h.decision.reason===d.reason);
   if(members.length===1)return <article key={lead.portfolio+':'+lead.ticker} className="rounded-md border border-line bg-panel p-3">
    <header className="flex flex-wrap items-center gap-2"><button className="font-mono font-semibold text-brand" onClick={()=>setSelected(lead)}>{symbol(lead.ticker)}</button><span className="text-xs text-muted-foreground">{lead.portfolio}</span><RoleTag role={lead.role} locked={lead.nonDiscretionary}/><SignalBadge action={decisionSignal(d)} label={d.label}/><span className="ml-auto font-mono text-xs">{px(lead.price,lead.currency)}</span></header>
    {body(lead,true)}
   </article>;
   return <article key={'company:'+lead.ticker} className="rounded-md border border-line bg-panel p-3">
    <header className="flex flex-wrap items-center gap-2"><button className="font-mono font-semibold text-brand" onClick={()=>setSelected(lead)}>{symbol(lead.ticker)}</button><span className="text-xs text-muted-foreground">{members.length} portfolios</span>{shared&&<SignalBadge action={decisionSignal(d)} label={d.label}/>}<span className="ml-auto font-mono text-xs">{px(lead.price,lead.currency)}</span></header>
    {shared&&<><p className="mt-2 text-sm">{d.reason}</p><p className="mt-1 text-xs text-muted-foreground">{d.next}</p></>}
    <ul className="mt-3 divide-y divide-line rounded-md border border-line">{members.map((h:any)=><li key={h.portfolio} className="p-2.5">
     <div className="flex flex-wrap items-center gap-2 text-xs"><span className="font-medium">{h.portfolio}</span><RoleTag role={h.role} locked={h.nonDiscretionary}/>{!shared&&<SignalBadge action={decisionSignal(h.decision)} label={h.decision.label}/>}<span className="ml-auto font-mono text-muted-foreground">{inr(h.value)} · {Number.isFinite(h.weight)?h.weight.toFixed(1)+'%':'—'}</span></div>
     {body(h,!shared,true)}
    </li>)}</ul>
   </article>;
  })}</div>:<Panel><Empty>{group==='attention'?'No position change needs attention right now. Check Waiting for unfinished research and data checks.':'No holdings in this group.'}</Empty></Panel>}
 </div>;
}
