'use client';
import {holdingReturnPct} from '../../lib/portfolio-values';

import { useMemo, useState } from 'react';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getExpandedRowModel,
  getSortedRowModel,
  type ExpandedState,
  useReactTable,
  type SortingState,
  type RowData,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronRight, LockKeyhole } from 'lucide-react';
import { groupByCompany } from '../../lib/company-groups';
import { RULES } from '../../lib/engine';
import { cn } from '@/lib/utils';
import { inr, px, pct, qty, tone, symbol } from './format';
import { SignalBadge, Sparkline, WeightBar, Empty, decisionSignal } from './ui';

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    num?: boolean;
    className?: string;
  }
}

type H = any;
const col = createColumnHelper<H>();
const returnPct = (h: H) => (holdingReturnPct(h));

/** Every row is a company (so weights are all household shares); only companies in several portfolios expand. */
const multi = (h: H) => h.isGroup && h.subRows.length > 1;

/**
 * Dense, sortable holdings grid. Columns drop away by breakpoint; phones get stacked rows.
 * With `grouped`, rows are companies (household view) that expand into their portfolio holdings.
 */
export function HoldingsGrid({
  holdings,
  onSelect,
  search = '',
  limit,
  footer,
  grouped = false,
  householdValue,
}: {
  holdings: H[];
  onSelect: (h: H) => void;
  search?: string;
  limit?: number;
  footer?: React.ReactNode;
  grouped?: boolean;
  householdValue?: number;
}) {
  const [sorting, setSorting] = useState<SortingState>([{ id: 'value', desc: true }]);
  const [expanded, setExpanded] = useState<ExpandedState>({});
  const columns = useMemo(
    () => [
      col.accessor('ticker', {
        header: 'Symbol',
        cell: ({ row }) => {
          const h = row.original;
          if (row.depth > 0)
            return (
              <span className="flex min-w-0 items-center gap-1.5 pl-5 text-muted-foreground">
                <span className="truncate md:hidden">{h.portfolio}</span>
                <span className="hidden font-mono text-[12px] md:inline">{symbol(h.ticker)}</span>
                {h.nonDiscretionary && <LockKeyhole className="size-3" aria-label="Locked plan" />}
              </span>
            );
          return (
          <span className="flex min-w-0 items-center gap-1.5" title={h.sector}>
            {row.getCanExpand() ? (
              <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', row.getIsExpanded() && 'rotate-90')} aria-hidden />
            ) : grouped ? (
              <span className="w-3.5 shrink-0" aria-hidden />
            ) : null}
            <span className="font-mono font-semibold text-foreground">{symbol(h.ticker)}</span>
            {multi(h) && <span className="rounded-sm bg-raised px-1 font-mono text-[10px] text-muted-foreground" title={h.portfolio}>×{h.subRows.length}</span>}
            {h.nonDiscretionary && <LockKeyhole className="size-3 text-muted-foreground" aria-label="Locked plan" />}
            {h.quote?.stale && <span className="font-mono text-[10px] text-warn">DELAYED</span>}
          </span>
          );
        },
        meta: { className: 'pl-3' },
      }),
      col.accessor('portfolio', {
        header: 'Portfolio',
        cell: (c) => <span className="block truncate text-muted-foreground" title={c.getValue()}>{c.getValue()}</span>,
        meta: { className: 'hidden md:table-cell' },
      }),
      col.accessor('sector', {
        header: 'Sector',
        cell: (c) => <span className="truncate text-muted-foreground">{c.getValue()}</span>,
        meta: { className: 'hidden 2xl:table-cell' },
      }),
      col.accessor('shares', { header: 'Qty', cell: (c) => qty(c.getValue()), meta: { num: true, className: 'hidden xl:table-cell' } }),
      col.accessor('price', { header: 'Price', cell: ({ row: { original: h } }) => px(h.price, h.currency), meta: { num: true, className: 'hidden lg:table-cell' } }),
      col.accessor('value', { header: 'Value', cell: (c) => <span className="text-foreground">{inr(c.getValue())}</span>, meta: { num: true } }),
      col.accessor('unrealised', {
        header: 'P&L',
        cell: (c) => <span className={tone(c.getValue())}>{inr(c.getValue(), { signed: true })}</span>,
        meta: { num: true, className: 'hidden lg:table-cell' },
      }),
      col.accessor(returnPct, {
        id: 'return',
        header: 'P&L %',
        cell: (c) => <span className={tone(c.getValue())}>{pct(c.getValue())}</span>,
        meta: { num: true },
      }),
      col.accessor('weight', {
        header: grouped ? 'Household' : 'Weight',
        cell: ({ row: { original: h } }) =>
          h.isGroup ? (
            <span className="inline-flex flex-col items-end" title={`Share of household value. The ${RULES.single}% limit and ${RULES.trimTrigger}% trim apply in each portfolio; largest: ${h.maxWeightPortfolio} ${Number(h.maxWeight).toFixed(1)}%.`}>
              <span>{Number.isFinite(h.weight) ? `${h.weight.toFixed(1)}%` : '—'}</span>
              {h.nearTrim && <span className="text-[10px] text-warn">{Number(h.maxWeight).toFixed(1)}% {h.maxWeightPortfolio}</span>}
            </span>
          ) : (
            <WeightBar weight={h.weight} />
          ),
        meta: { num: true },
      }),
      col.accessor('action', { header: 'Next step', cell: (c) => <SignalBadge action={decisionSignal(c.row.original.decision)} label={c.row.original.decision?.label} title={c.row.original.decision?.reason}/>, meta: { className: 'hidden md:table-cell' } }),
      col.display({ id: 'trend', header: '1Y', cell: ({ row: { original: h } }) => <Sparkline points={h.quote?.history || []} />, meta: { className: 'hidden lg:table-cell pr-3' } }),
    ],
    [grouped],
  );
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? holdings.filter((h) => `${h.ticker} ${h.sector} ${h.portfolio} ${h.action} ${h.decision?.label||''}`.toLowerCase().includes(q)) : holdings;
  }, [holdings, search]);
  const data = useMemo(() => (grouped ? groupByCompany(filtered, householdValue) : filtered), [grouped, filtered, householdValue]);
  const table = useReactTable({
    data,
    columns,
    state: { sorting, expanded },
    onSortingChange: setSorting,
    onExpandedChange: setExpanded,
    getSubRows: (h: H) => (multi(h) ? h.subRows : undefined),
    getRowId: (h: H, i, parent) => (h.isGroup ? h.key : `${parent ? parent.id + '/' : ''}${h.portfolio}:${h.ticker}:${i}`),
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    sortDescFirst: true,
  });
  // The limit counts companies (top-level rows); expanded portfolio rows come along with their company.
  const rows = useMemo(() => {
    const all = table.getRowModel().rows;
    if (limit === undefined) return all;
    let top = 0;
    return all.filter((r) => (r.depth === 0 ? ++top <= limit : top <= limit));
  }, [table.getRowModel().rows, limit]);
  const activate = (row: (typeof rows)[number]) => (row.getCanExpand() ? row.toggleExpanded() : onSelect(row.original.isGroup ? row.original.subRows[0] : row.original));

  return (
    <div>
      {/* Desktop and tablet: table */}
      <div className="hidden overflow-x-auto sm:block lg:overflow-x-visible">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            {table.getHeaderGroups().map((g) => (
              <tr key={g.id}>
                {g.headers.map((header) => {
                  const meta: any = header.column.columnDef.meta || {};
                  const sorted = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      className={cn(
                        'h-8 whitespace-nowrap border-b border-line bg-raised px-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground lg:sticky lg:top-12 lg:z-10',
                        meta.num ? 'text-right' : 'text-left',
                        meta.className,
                      )}
                    >
                      {header.column.getCanSort() ? (
                        <button
                          onClick={header.column.getToggleSortingHandler()}
                          className={cn('inline-flex items-center gap-1 uppercase hover:text-foreground', sorted && 'text-foreground')}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === 'desc' ? <ArrowDown className="size-3 text-brand" /> : sorted === 'asc' ? <ArrowUp className="size-3 text-brand" /> : null}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                tabIndex={0}
                onClick={() => activate(row)}
                onKeyDown={(e) => e.key === 'Enter' && activate(row)}
                aria-expanded={row.getCanExpand() ? row.getIsExpanded() : undefined}
                aria-label={row.getCanExpand() ? `${row.original.ticker} in ${row.original.portfolio}; show each portfolio` : `Open ${row.original.ticker} in ${row.original.portfolio}`}
                className={cn('h-9 cursor-pointer border-b border-line/70 outline-none last:border-0 hover:bg-hover focus-visible:bg-hover focus-visible:shadow-[inset_2px_0_0_var(--t-accent)]', row.depth > 0 && 'bg-raised/40 text-[12px]')}
              >
                {row.getVisibleCells().map((cell) => {
                  const meta: any = cell.column.columnDef.meta || {};
                  return (
                    <td key={cell.id} className={cn('max-w-48 px-2 align-middle', meta.num && 'text-right font-mono tabular-nums', meta.className)}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Phones: stacked rows */}
      <ul className="divide-y divide-line sm:hidden">
        {rows.map((row) => { const h = row.original; return (
          <li key={row.id} className={cn(row.depth > 0 && 'bg-raised/40')}>
            <button onClick={() => activate(row)} aria-expanded={row.getCanExpand() ? row.getIsExpanded() : undefined} className={cn('grid w-full grid-cols-[1fr_auto] gap-x-3 gap-y-1 px-3 py-2.5 text-left active:bg-hover', row.depth > 0 && 'pl-8')}>
              <span className="flex min-w-0 items-center gap-1.5">
                {row.getCanExpand() && <ChevronRight className={cn('size-3.5 text-muted-foreground transition-transform', row.getIsExpanded() && 'rotate-90')} aria-hidden />}
                <span className={cn('font-mono font-semibold', row.depth > 0 && 'text-[13px] font-normal text-muted-foreground')}>{row.depth > 0 ? h.portfolio : symbol(h.ticker)}</span>
                {multi(h) && <span className="rounded-sm bg-raised px-1 font-mono text-[10px] text-muted-foreground">×{h.subRows.length}</span>}
                {h.nonDiscretionary && <LockKeyhole className="size-3 text-muted-foreground" />}
              </span>
              <span className="text-right font-mono tabular-nums">{inr(h.value)}</span>
              <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                {row.depth === 0 && <span className="truncate">{h.portfolio}</span>}
                <SignalBadge action={decisionSignal(h.decision)} label={h.decision?.label} title={h.decision?.reason}/>
              </span>
              <span className={cn('text-right font-mono text-xs tabular-nums', tone(returnPct(h)))}>
                {pct(returnPct(h))} · <span className={cn(h.isGroup ? h.nearTrim && 'text-warn' : (h.weight ?? 0) > RULES.single && 'text-warn')}>{(h.weight ?? 0).toFixed(1)}%</span>
              </span>
            </button>
          </li>
        ); })}
      </ul>

      {!rows.length && <Empty>No holdings match.</Empty>}
      {footer}
    </div>
  );
}
