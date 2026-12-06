'use client';

import { ArrowRight } from 'lucide-react';
import { inr } from '../terminal/format';
import { cn } from '@/lib/utils';

/** Cash share of each portfolio, largest first; null when the portfolio has no value. */
export function cashRows(portfolios: any[]) {
  return (portfolios || [])
    .filter((p: any) => p?.name)
    .map((p: any) => ({ name: p.name as string, cash: Number(p.cash) || 0, share: Number(p.value) > 0 ? ((Number(p.cash) || 0) / Number(p.value)) * 100 : null }))
    .sort((a, b) => (b.share ?? -1) - (a.share ?? -1) || b.cash - a.cash || a.name.localeCompare(b.name));
}

/** Per-portfolio cash, sorted by how much of each portfolio is uninvested, with a link to each cash plan. */
export function CashTable({ portfolios, onPlan, className }: { portfolios: any[]; onPlan: (name: string) => void; className?: string }) {
  const rows = cashRows(portfolios);
  if (!rows.length) return null;
  const top = Math.max(1, ...rows.map((r) => r.share ?? 0));
  return (
    <table className={cn('w-full border-collapse text-xs', className)}>
      <thead>
        <tr className="text-[11px] text-muted-foreground">
          <th className="py-1.5 pl-3 text-left font-medium">Portfolio</th>
          <th className="py-1.5 text-right font-medium">Cash</th>
          <th className="py-1.5 pl-3 text-right font-medium">Of value</th>
          <th className="py-1.5 pr-3" aria-label="Cash plan" />
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.name} className="group cursor-pointer border-t border-line hover:bg-hover" onClick={() => onPlan(r.name)}>
            <td className="py-2 pl-3">{r.name}</td>
            <td className={cn('py-2 text-right font-mono tabular-nums', r.cash < 0 && 'text-loss')}>{inr(r.cash)}</td>
            <td className="py-2 pl-3">
              <span className="flex items-center justify-end gap-2">
                <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-raised sm:block" aria-hidden>
                  <span className="block h-full rounded-full bg-line-strong" style={{ width: `${Math.max(0, ((r.share ?? 0) / top) * 100)}%` }} />
                </span>
                <span className="w-12 text-right font-mono tabular-nums">{r.share === null ? '—' : `${r.share.toFixed(1)}%`}</span>
              </span>
            </td>
            <td className="py-2 pr-3 text-right">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPlan(r.name);
                }}
                className="inline-flex items-center gap-1 whitespace-nowrap text-brand hover:underline"
              >
                Plan <ArrowRight className="size-3" />
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
