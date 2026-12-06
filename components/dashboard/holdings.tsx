'use client';

import { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { date } from './shared';
import { useHoldings } from './view-data';
import type { ViewProps } from './types';
import { HoldingsGrid } from '../terminal/holdings-grid';
import { Panel, Segmented } from '../terminal/ui';
import { inr } from '../terminal/format';

const FILTERS=[['attention','Needs attention'],['buy','Consider buying'],['wait','Waiting'],['quiet','No change']];

export default function HoldingsView({ data, portfolio, setSelected }: ViewProps) {
  const holdings = useHoldings(data, portfolio);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All');
  const [byCompany, setByCompany] = useState(true);
  const household = portfolio === 'All portfolios';
  const grouped = household && byCompany;

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    const seen = new Set<string>();
    for (const h of holdings) {
      const g = h.decision?.group || 'wait';
      if (grouped && seen.has(g + ':' + h.ticker)) continue;
      seen.add(g + ':' + h.ticker);
      c[g] = (c[g] || 0) + 1;
    }
    return c;
  }, [holdings, grouped]);

  const visible = filter === 'All' ? holdings : holdings.filter((h: any) => h.decision?.group === filter);
  const value = visible.reduce((n: number, h: any) => n + (h.value || 0), 0);
  const companies = new Set(visible.map((h: any) => h.ticker)).size;

  const csv = () => {
    const q = search.toLowerCase();
    const rows = [
      ['Portfolio', 'Ticker', 'Shares', 'Price', 'Currency', 'Value INR', 'Weight %', 'Action', 'Quote time'],
      ...visible
        .filter((h: any) => `${h.ticker} ${h.sector} ${h.portfolio}`.toLowerCase().includes(q))
        .map((h: any) => [h.portfolio, h.ticker, h.shares, h.price, h.currency, h.value, h.weight, h.decision?.label||'Updating decision', date(h.quote?.time)]),
    ];
    const blob = new Blob([rows.map((r: any[]) => r.map((v) => '"' + String(v ?? '').replaceAll('"', '""') + '"').join(',')).join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `arthapalana-holdings-${portfolio.toLowerCase().replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Panel
      title="Your holdings"
      meta={grouped ? `${companies} companies · ${visible.length} holdings · ${inr(value)}` : `${visible.length} · ${inr(value)}`}
      flush
      actions={
        <>
          {household && (
            <Segmented
              value={byCompany ? 'company' : 'holding'}
              onChange={(v) => setByCompany(v === 'company')}
              options={[{ value: 'company', label: 'By company' }, { value: 'holding', label: 'By portfolio' }]}
            />
          )}
          <label className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ticker, sector, portfolio…"
              className="h-7 w-52 rounded-md border border-line bg-background pr-2 pl-7 text-xs outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
          <button onClick={csv} className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-panel px-2 text-xs text-muted-foreground hover:bg-hover hover:text-foreground">
            <Download className="size-3.5" /> CSV
          </button>
        </>
      }
    >
      <div className="no-scrollbar overflow-x-auto border-b border-line px-3 py-2">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[{ value: 'All', label: 'All', count: grouped ? new Set(holdings.map((h: any) => h.ticker)).size : holdings.length }, ...FILTERS.map(([value,label]) => ({ value,label,count:counts[value]||0 }))]}
          className="flex-nowrap"
        />
      </div>
      <HoldingsGrid holdings={visible} onSelect={setSelected} search={search} grouped={grouped} householdValue={data?.totals?.value} />
    </Panel>
  );
}
