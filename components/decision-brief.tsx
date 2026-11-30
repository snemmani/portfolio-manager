'use client';
import type {decisionBrief} from '../lib/decision-brief';
import {Panel} from './terminal/ui';
import {px,symbol} from './terminal/format';

type Brief=ReturnType<typeof decisionBrief>;
const rupees=(v:number)=>'₹'+v.toLocaleString('en-IN',{maximumFractionDigits:0});

/** The three questions, answered from the same checks as the cash plan and the order check. */
export default function DecisionBrief({brief,onDecisions,onSettings}:{brief:Brief;onDecisions?:()=>void;onSettings?:()=>void}){
 const waiting=brief.wait.groups.filter(g=>!g.decided),decided=brief.wait.groups.filter(g=>g.decided);
 return <Panel title="Today's answer" meta={`${brief.portfolios.join(', ')}${brief.excluded.length?` · excludes locked ${brief.excluded.join(', ')}`:''}`}>
  <div className="grid gap-3 lg:grid-cols-3">
   <section aria-labelledby="q-buy" className="rounded-md border border-line p-3">
    <h4 id="q-buy" className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Should I buy anything?</h4>
    <p className="mt-1 text-sm font-medium">{brief.buy.answer}</p>
    {brief.buy.allocations.length>0&&<ul className="mt-2 grid gap-2 text-xs">{brief.buy.allocations.map(a=><li key={a.portfolio+a.ticker} className="rounded border border-line p-2">
     <p><strong className="font-mono">{symbol(a.ticker)}</strong> · {a.portfolio}: {a.quantity} share{a.quantity===1?'':'s'}, {rupees(a.amount)}</p>
     <p>Maximum price <strong className="font-mono">{px(a.buyLimit.price,a.currency)}</strong> <span className="text-muted-foreground">· set by {a.buyLimit.binding.toLowerCase()}</span></p>
     <details><summary className="cursor-pointer text-brand">Where these numbers come from</summary>
      <dl className="mt-1 grid gap-0.5">{a.buyLimit.limits.map((l:any)=><div key={l.source} className="flex justify-between gap-2"><dt>{l.source}</dt><dd className="font-mono">{px(l.price,a.currency)}</dd></div>)}</dl>
      <p className="mt-1 text-muted-foreground">The lowest limit applies. The amount comes from available cash and the position, household and sector caps. The order check confirms the live price before anything is placed.</p>
     </details>
    </li>)}</ul>}
   </section>
   <section aria-labelledby="q-own" className="rounded-md border border-line p-3">
    <h4 id="q-own" className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Keep, trim or sell?</h4>
    <p className="mt-1 text-sm font-medium">{brief.own.answer}</p>
    {brief.own.reviews.length>0&&<ul className="mt-2 grid gap-2 text-xs">{brief.own.reviews.map(r=><li key={r.portfolio+r.ticker} className="rounded border border-line p-2">
     <p><strong className="font-mono">{symbol(r.ticker)}</strong> · {r.portfolio} · {r.label}</p>
     <p><span className="text-muted-foreground">What changed:</span> {r.changed}</p>
     <p className="text-muted-foreground">{r.next}</p>
    </li>)}</ul>}
    {brief.own.locked>0&&<p className="mt-2 text-xs text-muted-foreground">{brief.own.locked} locked holding{brief.own.locked>1?'s are':' is'} excluded from all actions.</p>}
    {onDecisions&&brief.own.reviews.length>0&&<button className="mt-2 text-xs text-brand hover:underline" onClick={onDecisions}>Open Decisions</button>}
   </section>
   <section aria-labelledby="q-wait" className="rounded-md border border-line p-3">
    <h4 id="q-wait" className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">What am I waiting for?</h4>
    <p className="mt-1 text-sm font-medium">{brief.wait.answer}</p>
    <ol className="mt-2 grid list-decimal gap-1 pl-4 text-xs">{brief.next.map(s=><li key={s}>{s}</li>)}</ol>
    {onSettings&&brief.next.some(s=>s.startsWith('Resume automatic research'))&&<button className="mt-2 text-xs text-brand hover:underline" onClick={onSettings}>Open research settings</button>}
   </section>
  </div>
  <div className="mt-3 grid gap-1 text-xs">
   {[...waiting,...decided].map(g=><details key={g.cause} className="rounded border border-line px-2 py-1">
    <summary className="cursor-pointer"><strong>{g.count}</strong> {g.label}<span className="text-muted-foreground"> · {g.decided?'answered':'waiting'}</span></summary>
    <ul className="mt-1 grid gap-1 pb-1">{g.items.slice(0,8).map(o=><li key={(o.portfolio||'')+o.ticker} className="grid gap-0.5 sm:grid-cols-[8rem_minmax(0,1fr)]">
     <span className="font-mono">{symbol(o.ticker)}{o.held?` · ${o.portfolio}`:''}</span>
     <span>{o.trigger.text}</span>
    </li>)}{g.count>8&&<li className="text-muted-foreground">…and {g.count-8} more, ordered by how close each is to changing.</li>}</ul>
   </details>)}
  </div>
 </Panel>;
}
