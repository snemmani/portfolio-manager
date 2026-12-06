'use client';
import {useState} from 'react';
import {Sparkles, X} from 'lucide-react';
import {useResearchStatus} from './activity';
import {invalidateResources} from '../../lib/client/resource-store';

const NOTE_LIMIT = 1500;
const draftKey = (ticker: string) => 'arthapalana-ai-note:' + ticker;

/** Per-ticker AI analysis (render with key={ticker} so the saved draft reloads per company): an optional investor note plus Perform (slot free) or Queue (a review is already running). */
export default function AiAnalysis({ticker}: {ticker: string}) {
  const status = useResearchStatus();
  const data: any = status.data;
  const [note, setNote] = useState(() => { try { return localStorage.getItem(draftKey(ticker)) || ''; } catch { return ''; } });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  function edit(value: string) {
    setNote(value);
    try {
      if (value.trim()) localStorage.setItem(draftKey(ticker), value);
      else localStorage.removeItem(draftKey(ticker));
    } catch {}
  }

  const current = data?.current;
  const active = ['queued', 'running'].includes(current?.status);
  const runningHere = active && (current?.focus === ticker || (current?.scope || []).includes(ticker));
  const pending: any[] = data?.pendingRequests || [];
  const position = pending.findIndex(r => r.ticker === ticker) + 1;

  async function send(body: any) {
    setBusy(true);
    try {
      const r = await fetch('/api/analysis', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ticker, ...body}),
        signal: AbortSignal.timeout(20000),
      });
      const d: any = await r.json();
      setNotice(d.message || d.error || (r.ok ? 'Done.' : 'AI analysis could not be requested.'));
    } catch (e: any) {
      setNotice(e?.name === 'TimeoutError' ? 'The request timed out. Check AI reviews before trying again.' : 'AI analysis is unavailable. Please retry.');
    } finally {
      setBusy(false);
      invalidateResources(['/api/research/status', '/api/analysis?holdings=1']);
      window.dispatchEvent(new Event('arthapalana-research-change'));
    }
  }

  const label = busy ? 'Requesting…' : runningHere ? 'Analysis running' : position ? `Queued · #${position}` : active ? 'Queue AI analysis' : 'Perform AI analysis';

  return (
    <section className="grid gap-2 border-b border-line px-4 py-3">
      <label htmlFor={'ai-note-' + ticker} className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        Your context for the AI <span className="font-normal normal-case tracking-normal">(optional)</span>
      </label>
      <textarea
        id={'ai-note-' + ticker}
        value={note}
        maxLength={NOTE_LIMIT}
        onChange={e => edit(e.target.value)}
        rows={3}
        placeholder="e.g. Management guided 20% growth on the last call; I'm worried about the receivables build-up in FY26."
        className="w-full resize-y rounded-md border border-line bg-background px-2.5 py-2 text-sm leading-relaxed placeholder:text-muted-foreground/70 focus:outline-none focus:ring-1 focus:ring-brand"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => send({note, queueIfBusy: true})}
          disabled={busy || runningHere || !!position}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
        >
          <Sparkles className={'size-3.5' + (runningHere ? ' animate-pulse' : '')} /> {label}
        </button>
        {!!position && (
          <button onClick={() => send({cancelQueued: true})} disabled={busy} className="inline-flex h-8 items-center gap-1 rounded-md border border-line px-2.5 text-xs hover:bg-hover disabled:opacity-50">
            <X className="size-3" /> Cancel
          </button>
        )}
        <span className="ml-auto font-mono text-[10px] text-muted-foreground">{note.length}/{NOTE_LIMIT}</span>
      </div>
      <p className="text-[11px] text-muted-foreground">
        {active && !runningHere && !position
          ? 'A review is running now; this request will wait its turn and start automatically.'
          : 'Your note is tested against sourced evidence. It cannot relax the evidence, valuation or return checks, and it is never used in web searches.'}
      </p>
      {notice && <p role="status" className="text-xs">{notice}</p>}
    </section>
  );
}
