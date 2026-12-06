'use client';

import { useMemo } from 'react';
import { Panel } from '../terminal/ui';
import { cn } from '@/lib/utils';
import { capChecks, sectorExposure, type CapState } from '../../lib/sector-exposure';

const fill = (state: CapState, cash = false) => (cash ? 'bg-line-strong' : state === 'ok' ? 'bg-brand' : 'bg-warn');
const capText = (state: CapState) => (state === 'over' ? 'font-semibold text-warn' : state === 'near' ? 'text-warn' : '');
const STATE_WORD: Record<CapState, string> = { ok: 'within', near: 'close to', over: 'over' };

function Row({ label, title, pct, cap, state, scale, cash = false }: { label: string; title?: string; pct: number; cap: number | null; state: CapState; scale: number; cash?: boolean }) {
  return (
    <li className="grid grid-cols-[96px_minmax(0,1fr)_48px] items-center gap-2 text-xs" title={cap === null ? title : `${title || label}: ${pct.toFixed(1)}%, ${STATE_WORD[state]} the ${cap}% buy cap`}>
      <span className="truncate text-muted-foreground">{label}</span>
      <span className="relative h-2 rounded-full bg-raised">
        <span className={cn('absolute inset-y-0 left-0 rounded-full', fill(state, cash))} style={{ width: `${Math.min(100, (pct / scale) * 100)}%` }} />
        {cap !== null && <span aria-hidden className="absolute -inset-y-1 w-0.5 rounded-full bg-foreground/80" style={{ left: `calc(${(cap / scale) * 100}% - 1px)` }} />}
      </span>
      <span className={cn('text-right font-mono tabular-nums', capText(state))}>{pct.toFixed(1)}%</span>
    </li>
  );
}

export function SectorExposurePanel({ holdings, total, cash, portfolios, allHoldings, showPortfolios }: { holdings: any[]; total: number; cash: number; portfolios: any[]; allHoldings: any[]; showPortfolios: boolean }) {
  const rows = useMemo(() => sectorExposure(holdings, total, cash), [holdings, total, cash]);
  const cyclical = useMemo(() => capChecks(holdings, total).find((c) => c.key === 'cyclical')!, [holdings, total]);
  const byPortfolio = useMemo(
    () => (showPortfolios ? portfolios.filter((p: any) => p?.value > 0).map((p: any) => ({ name: p.name, checks: capChecks(allHoldings.filter((h: any) => h.portfolio === p.name), p.value) })) : []),
    [showPortfolios, portfolios, allHoldings],
  );
  const largest = Math.max(0, ...rows.map((r) => r.pct), cyclical.pct);
  const scale = Math.max(50, Math.ceil((largest + 5) / 10) * 10);
  const breaches = byPortfolio.flatMap((p) => p.checks.filter((c) => c.state === 'over').map((c) => `${p.name} ${c.label.toLowerCase()}`));

  if (!(total > 0) || !rows.length) return <Panel title="Sector exposure"><p className="text-xs text-muted-foreground">No priced holdings yet.</p></Panel>;
  return (
    <Panel title="Sector exposure" meta="% of value incl. cash">
      <ul className="grid gap-1.5">
        {rows.map((r) => (
          <Row key={r.sector} label={r.sector} pct={r.pct} cap={r.cap} state={r.state} scale={scale} cash={r.sector === 'Cash'} />
        ))}
        <li aria-hidden className="my-0.5 border-t border-line" />
        <Row label="Cyclical" title="Industrials + Commodities" pct={cyclical.pct} cap={cyclical.cap} state={cyclical.state} scale={scale} />
      </ul>
      <p className="mt-2 text-[11px] text-muted-foreground">
        Ticks mark buy caps. Cyclical is industrials plus commodities. Caps apply to each portfolio and only limit new buys; bar scale ends at {scale}%.
      </p>
      {byPortfolio.length > 1 && (
        <div className="mt-3 border-t border-line pt-2">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[11px] text-muted-foreground">
                <th className="py-1 text-left font-medium">By portfolio</th>
                {byPortfolio[0].checks.map((c) => (
                  <th key={c.key} className="py-1 text-right font-medium">{c.label} <span className="font-mono">≤{c.cap}</span></th>
                ))}
              </tr>
            </thead>
            <tbody>
              {byPortfolio.map((p) => (
                <tr key={p.name} className="border-t border-line/60">
                  <td className="py-1 pr-2 truncate">{p.name}</td>
                  {p.checks.map((c) => (
                    <td key={c.key} className="py-1 text-right font-mono tabular-nums">
                      <span className={cn(c.state === 'over' && 'rounded-sm bg-warn-soft px-1 font-semibold text-warn', c.state === 'near' && 'text-warn')} title={`${p.name}: ${c.label.toLowerCase()} ${c.pct.toFixed(1)}%, ${STATE_WORD[c.state]} the ${c.cap}% cap`}>
                        {c.pct.toFixed(1)}%
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            {breaches.length ? `Over the cap, so new buys there are blocked: ${breaches.join(', ')}.` : 'Every portfolio is within its caps.'}
          </p>
        </div>
      )}
    </Panel>
  );
}
