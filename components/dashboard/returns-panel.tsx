'use client';

import { Panel } from '../terminal/ui';
import { inr, pct, tone } from '../terminal/format';
import { cn } from '@/lib/utils';

const since = (d?: string | null) => (d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');

function Row({ name, value, r, strong = false }: { name: string; value: number | null; r: any; strong?: boolean }) {
  const young = r && r.days < 365;
  return (
    <tr className={cn('border-t border-line', strong && 'font-semibold')}>
      <td className="py-2 pl-3">{name}</td>
      <td className="py-2 text-right font-mono tabular-nums">{inr(r?.netContributed)}</td>
      <td className="hidden py-2 text-right font-mono tabular-nums sm:table-cell">{inr(value)}</td>
      <td className={cn('py-2 text-right font-mono tabular-nums', tone(r?.gain))}>{inr(r?.gain, { signed: true })}</td>
      <td className="py-2 pr-3 text-right font-mono tabular-nums md:pr-0" title={r?.reason || (young ? 'Less than a year of history: the annualised rate swings a lot. The gain is exact.' : 'Annualised money-weighted return: accounts for when each rupee went in.')}>
        <span className={cn(r?.xirr === null || r?.xirr === undefined ? 'text-muted-foreground' : young ? 'text-muted-foreground' : tone(r.xirr))}>{pct(r?.xirr)}</span>
        {young && r?.xirr !== null && <sup className="ml-0.5 text-muted-foreground">*</sup>}
      </td>
      <td className="hidden py-2 pr-3 text-right text-muted-foreground md:table-cell">{since(r?.since)}</td>
    </tr>
  );
}

/** Money-weighted returns from the ledger: what went in, what it is worth, and the annual rate (XIRR). */
export function ReturnsPanel({ portfolios, totals, portfolio }: { portfolios: any[]; totals: any; portfolio: string }) {
  const household = portfolio === 'All portfolios';
  const rows = (household ? portfolios : portfolios.filter((p: any) => p.name === portfolio)).filter((p: any) => p?.returns);
  if (!rows.length) return null;
  const young = rows.some((p: any) => p.returns.days < 365 && p.returns.xirr !== null);
  const usd = household ? totals?.returns?.usdAtTodayRate : rows[0].returns.usdAtTodayRate;
  return (
    <Panel title="Returns" meta="money-weighted, from the ledger" flush>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="text-[11px] text-muted-foreground">
              <th className="py-1.5 pl-3 text-left font-medium">Portfolio</th>
              <th className="py-1.5 text-right font-medium">Put in</th>
              <th className="hidden py-1.5 text-right font-medium sm:table-cell">Value</th>
              <th className="py-1.5 text-right font-medium">Gain</th>
              <th className="py-1.5 pr-3 text-right font-medium md:pr-0">XIRR / yr</th>
              <th className="hidden py-1.5 pr-3 text-right font-medium md:table-cell">Since</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p: any) => (
              <Row key={p.name} name={p.name} value={p.value} r={p.returns} strong={!household} />
            ))}
            {household && rows.length > 1 && totals?.returns && <Row name="Household" value={totals.value} r={totals.returns} strong />}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-3 py-2 text-[11px] text-muted-foreground">
        Put in is deposits and direct purchases less withdrawals; gain is today's value less that, realised and unrealised together.
        {young && ' * Under a year of history: the annualised rate swings a lot.'}
        {usd && ' US trades use today’s USD/INR rate.'}
      </p>
    </Panel>
  );
}
