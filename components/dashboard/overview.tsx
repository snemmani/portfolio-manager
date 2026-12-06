'use client';

import { useMemo, useState } from 'react';
import { ArrowRight, ChevronRight, Search, ShieldCheck } from 'lucide-react';
import { useHoldings } from './view-data';
import type { ViewProps } from './types';
import { HoldingsGrid } from '../terminal/holdings-grid';
import { SectorExposurePanel } from './sector-exposure';
import { CashTable } from './cash-table';
import { ReturnsPanel } from './returns-panel';
import { decisionRank, groupByCompany } from '../../lib/company-groups';
import { holdingReturnPct } from '../../lib/portfolio-values';
import { cn } from '@/lib/utils';
import { Panel, Kpi, SignalBadge, Empty, decisionSignal } from '../terminal/ui';
import { inr, pct, symbol, tone } from '../terminal/format';

export default function OverviewView({ data, portfolio, navigate, setSelected, openPortfolio }: ViewProps) {
  const holdings = useHoldings(data, portfolio);
  const [search, setSearch] = useState('');
  const priorities = useMemo(() => holdings.filter((h:any)=>h.decision?.group==='attention').sort((a:any,b:any)=>a.decision.priority-b.decision.priority||a.ticker.localeCompare(b.ticker)),[holdings]);
  const attention = useMemo(() => groupByCompany(priorities).sort((a, b) => decisionRank(a.decision) - decisionRank(b.decision) || a.ticker.localeCompare(b.ticker)), [priorities]);
  const waiting=holdings.filter((h:any)=>h.decision?.group==='wait').length;
  const totals = data?.portfolios?.find((p: any) => p.name === portfolio) || data?.totals;
  const unrealised = totals && !totals.unpriced ? totals.equity - totals.invested : null;
  const unrealisedPct = totals?.invested && !totals?.unpriced ? (totals.equity / totals.invested - 1) * 100 : null;

  const grouped = portfolio === 'All portfolios';
  const companies = useMemo(() => new Set(holdings.map((h: any) => h.ticker)).size, [holdings]);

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
        <Kpi label="Needs attention" value={attention.length} tone={attention.length ? 'text-warn' : undefined} sub={priorities.length > attention.length ? `${priorities.length} holdings to review` : 'Position and profit reviews'} onClick={() => navigate('Recommendations')} />
        <Kpi label="Waiting" value={waiting} sub="Research, data or price" onClick={() => navigate('Recommendations')} />
      </section>

      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {/* Needs you */}
        <div className="grid min-w-0 gap-3">
          <Panel
            title="What needs my attention?"
            meta={attention.length ? (priorities.length > attention.length ? `${attention.length} ${attention.length === 1 ? 'company' : 'companies'} · ${priorities.length} holdings` : attention.length) : undefined}
            flush
            actions={
              <button onClick={() => navigate('Recommendations')} className="inline-flex items-center gap-1 text-xs text-brand hover:underline">
                All decisions <ArrowRight className="size-3" />
              </button>
            }
          >
            {priorities.length ? (
              <ul className="divide-y divide-line">
                {attention.slice(0, 6).map((g) => {
                  const lead = g.subRows.find((h: any) => h.decision === g.decision) || g.subRows[0];
                  return (
                    <li key={g.key} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 hover:bg-hover">
                      <SignalBadge action={decisionSignal(g.decision)} label={g.decision?.label} title={g.decision?.reason} className="max-w-48 justify-center" />
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <button onClick={() => open(lead)} className="font-mono text-[13px] font-semibold hover:text-brand">{symbol(g.ticker)}</button>
                          {g.subRows.map((h: any) => (
                            <button
                              key={h.portfolio}
                              onClick={() => open(h)}
                              title={`${h.portfolio}: ${h.decision?.label || ''}`}
                              className={cn('rounded-sm border border-line px-1.5 text-[11px] leading-[18px] text-muted-foreground hover:border-line-strong hover:text-foreground', g.decisionsDiffer && h.decision !== g.decision && 'border-dashed')}
                            >
                              {h.portfolio}
                            </button>
                          ))}
                          {g.value !== null && <span className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground">{inr(g.value)} · <span className={tone(holdingReturnPct(g))}>{pct(holdingReturnPct(g))}</span></span>}
                        </span>
                        <button onClick={() => open(lead)} className="block w-full truncate text-left text-xs text-muted-foreground">{g.decision?.reason}</button>
                      </span>
                      <button onClick={() => open(lead)} aria-label={`Open ${symbol(g.ticker)}`}><ChevronRight className="size-4 text-muted-foreground" /></button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty>
                <ShieldCheck className="mx-auto mb-2 size-5 text-gain" />
                No position change needs attention right now. Research and price checks may still be pending.
              </Empty>
            )}
          </Panel>
            <ReturnsPanel portfolios={data?.portfolios || []} totals={data?.totals} portfolio={portfolio} />
            {grouped && data?.portfolios?.length > 1 ? (
              <Panel title="Where should I invest cash?" meta={inr(totals?.cash)} flush>
                <CashTable portfolios={data.portfolios} onPlan={(name) => (openPortfolio ? openPortfolio('Deploy cash', name) : navigate('Deploy cash'))} />
                <p className="border-t border-line px-3 py-2 text-[11px] text-muted-foreground">Largest share of uninvested value first. Each plan shows possible purchases and why any cash should stay unspent.</p>
              </Panel>
            ) : (
              <Panel title="Where should I invest cash?">
                <p className="text-sm">{inr(totals?.cash)} available in {portfolio}.</p>
                <p className="mt-1 text-xs text-muted-foreground">See possible purchases, suggested amounts and why any cash should remain unspent.</p>
                <button onClick={() => navigate('Deploy cash')} className="mt-3 text-xs text-brand hover:underline">See cash plan →</button>
              </Panel>
            )}
        </div>

        <div className="grid min-w-0 gap-3">
          <SectorExposurePanel
            holdings={holdings}
            total={totals?.value || 0}
            cash={totals?.cash || 0}
            portfolios={data?.portfolios || []}
            allHoldings={data?.holdings || []}
            showPortfolios={portfolio === 'All portfolios'}
          />
        </div>
      </div>

      {/* Holdings */}
      <Panel
        title="Largest holdings"
        meta={grouped ? `${companies} companies · ${holdings.length} holdings` : `${holdings.length} positions`}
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
          grouped={grouped}
          householdValue={totals?.value}
          limit={search ? undefined : 12}
          footer={
            !search &&
            (grouped ? companies : holdings.length) > 12 && (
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
