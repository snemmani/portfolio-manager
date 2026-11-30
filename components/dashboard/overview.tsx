'use client';

import { useMemo, useState } from 'react';
import { ArrowRight, ChevronRight, Search, ShieldCheck } from 'lucide-react';
import { useHoldings } from './view-data';
import type { ViewProps } from './types';
import { HoldingsGrid } from '../terminal/holdings-grid';
import { Panel, Kpi, SignalBadge, Empty } from '../terminal/ui';
import { inr, pct, symbol, tone } from '../terminal/format';
import { cn } from '@/lib/utils';

export default function OverviewView({ data, portfolio, navigate, setSelected }: ViewProps) {
  const holdings = useHoldings(data, portfolio);
  const [search, setSearch] = useState('');
  const priorities = useMemo(() => holdings.filter((h:any)=>h.decision?.group==='attention').sort((a:any,b:any)=>a.decision.priority-b.decision.priority||a.ticker.localeCompare(b.ticker)),[holdings]);
  const waiting=holdings.filter((h:any)=>h.decision?.group==='wait').length;
  const totals = data?.portfolios?.find((p: any) => p.name === portfolio) || data?.totals;
  const unrealised = totals && !totals.unpriced ? totals.equity - totals.invested : null;
  const unrealisedPct = totals?.invested && !totals?.unpriced ? (totals.equity / totals.invested - 1) * 100 : null;

  const sectors = useMemo(() => {
    const map: Record<string, number> = {};
    for (const h of holdings) map[h.sector || 'Unclassified'] = (map[h.sector || 'Unclassified'] || 0) + (h.value || 0);
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [holdings]);
  const equity = sectors.reduce((n, [, v]) => n + v, 0);

  const open = (h: any) => setSelected(holdings.find((x: any) => x.ticker === h.ticker && x.portfolio === h.portfolio) || h);

  return (
    <div className="grid gap-3">
      {/* KPI strip */}
      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-3 xl:grid-cols-6 [&>*]:bg-panel">
        <Kpi
          label="Portfolio value"
          value={inr(totals?.value)}
          sub={
            totals?.unpriced
              ? 'Partial · missing prices'
              : portfolio === 'All portfolios' && data?.hiddenPortfolios?.length
                ? `Excl. locked ${data.hiddenPortfolios.map((p: any) => `${p.name} ${inr(p.value)}`).join(', ')}`
                : 'Equities + cash'
          }
        />
        <Kpi label="Invested" value={inr(totals?.invested)} sub="Cost of shares held" />
        <Kpi label="Gain / loss" value={inr(unrealised, { signed: true })} tone={tone(unrealised)} sub={<span className={tone(unrealisedPct)}>{pct(unrealisedPct)} · current exchange rate</span>} />
        <Kpi label="Cash" value={inr(totals?.cash)} sub={<span className="text-brand">Invest cash →</span>} onClick={() => navigate('Deploy cash')} />
        <Kpi label="Needs attention" value={priorities.length} tone={priorities.length ? 'text-warn' : undefined} sub="Position and profit reviews" onClick={() => navigate('Recommendations')} />
        <Kpi label="Waiting" value={waiting} sub="Research, data or price" onClick={() => navigate('Recommendations')} />
      </section>

      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {/* Needs you */}
        <Panel
          title="What needs my attention?"
          meta={priorities.length || undefined}
          flush
          actions={
            <button onClick={() => navigate('Recommendations')} className="inline-flex items-center gap-1 text-xs text-brand hover:underline">
              All decisions <ArrowRight className="size-3" />
            </button>
          }
        >
          {priorities.length ? (
            <ul className="divide-y divide-line">
              {priorities.slice(0, 6).map((h: any) => (
                <li key={h.portfolio + h.ticker}>
                  <button onClick={() => open(h)} className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-left hover:bg-hover">
                    <SignalBadge action="Review" label={h.decision.label} title={h.decision.reason} className="max-w-48 justify-center" />
                    <span className="min-w-0">
                      <span className="flex items-baseline gap-2">
                        <span className="font-mono text-[13px] font-semibold">{symbol(h.ticker)}</span>
                        <span className="truncate text-[11px] text-muted-foreground">{h.portfolio}</span>
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">{h.decision.reason}</span>
                    </span>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>
              <ShieldCheck className="mx-auto mb-2 size-5 text-gain" />
              No position change needs attention right now. Research and price checks may still be pending.
            </Empty>
          )}
        </Panel>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
          {/* Sector exposure */}
          <Panel title="Sector exposure" meta={inr(equity)}>
            <ul className="grid gap-1.5">
              {sectors.slice(0, 7).map(([sector, value]) => {
                const w = equity > 0 ? (value / equity) * 100 : 0;
                return (
                  <li key={sector} className="grid grid-cols-[96px_minmax(0,1fr)_44px] items-center gap-2 text-xs">
                    <span className="truncate text-muted-foreground">{sector}</span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-raised">
                      <span className={cn('block h-full', w > 25 ? 'bg-warn' : 'bg-brand')} style={{ width: `${Math.min(100, w)}%` }} />
                    </span>
                    <span className="text-right font-mono tabular-nums">{w.toFixed(1)}%</span>
                  </li>
                );
              })}
            </ul>
          </Panel>
          <Panel title="Where should I invest cash?">
            <p className="text-sm">{inr(totals?.cash)} available across the selected portfolios.</p>
            <p className="mt-1 text-xs text-muted-foreground">Choose a portfolio to see possible purchases, suggested amounts and why any cash should remain unspent.</p>
            <button onClick={()=>navigate('Deploy cash')} className="mt-3 text-xs text-brand hover:underline">See cash plan →</button>
          </Panel>
        </div>
      </div>

      {/* Holdings */}
      <Panel
        title="Largest holdings"
        meta={`${holdings.length} positions`}
        flush
        actions={
          <label className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter…"
              className="h-7 w-40 rounded-md border border-line bg-background pr-2 pl-7 text-xs outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
        }
      >
        <HoldingsGrid
          holdings={holdings}
          onSelect={setSelected}
          search={search}
          limit={search ? undefined : 12}
          footer={
            !search &&
            holdings.length > 12 && (
              <button onClick={() => navigate('Holdings')} className="flex w-full items-center justify-center gap-1 border-t border-line py-2 text-xs text-brand hover:bg-hover">
                All {holdings.length} holdings <ArrowRight className="size-3" />
              </button>
            )
          }
        />
      </Panel>
    </div>
  );
}
