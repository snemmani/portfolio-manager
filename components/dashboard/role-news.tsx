/** Core/Satellite label and the daily news verdict for a holding. */
export function RoleTag({role,locked}:{role?:string|null,locked?:boolean}){
  if(locked||!role)return null;
  const core=role==='Core';
  return <span title={core?'Core: held for the long term; never trimmed for profit. Sold only if the investment case breaks.':'Satellite: may be partly trimmed after a very large gain when an overheated chart breaks its uptrend; at least half is always kept.'}
    className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${core?'border-brand/40 text-brand':'border-line text-muted-foreground'}`}>{core?'Core':'Satellite'}</span>;
}
const stanceTone:Record<string,string>={positive:'text-gain',negative:'text-loss',mixed:'text-warn',neutral:'text-muted-foreground'};
const stanceLabel:Record<string,string>={positive:'Positive',negative:'Negative',mixed:'Mixed',neutral:'Noise only'};
export function NewsVerdict({review}:{review?:any}){
  if(!review)return null;
  const flagged=(review.headlines||[]).filter((h:any)=>h.impact!=='noise');
  return <section className="border-b border-line px-4 py-3 text-sm leading-relaxed">
    <h3 className="text-[10px] uppercase tracking-[0.08em] text-muted-foreground">Daily news review · {String(review.reviewedAt||'').slice(0,10)}</h3>
    <p className="mt-1"><span className={`font-semibold ${stanceTone[review.stance]||''}`}>{stanceLabel[review.stance]||review.stance}</span> · thesis {review.thesisStatus}{review.action==='exit-review'?<span className="font-semibold text-loss"> · Exit review (capital preservation)</span>:review.action==='thesis-review'?<span className="text-warn"> · Full review queued</span>:null}</p>
    {review.summary&&<p className="mt-1">{review.summary}</p>}
    {review.reasons?.length>0&&<ul className="mt-1 list-disc pl-5 text-xs">{review.reasons.map((r:string)=><li key={r}>{r}</li>)}</ul>}
    {flagged.length>0&&<ul className="mt-1 text-xs">{flagged.map((h:any)=><li key={h.title} className={h.impact==='positive'?'text-gain':'text-loss'}>{h.impact==='positive'?'+':'−'} {h.title}</li>)}</ul>}
    {review.exit?.sourceUrl&&<a className="mt-1 block text-xs text-brand underline" href={review.exit.sourceUrl} target="_blank" rel="noreferrer noopener">Filing</a>}
    <p className="mt-1 text-[11px] text-muted-foreground">Price moves, valuation and analyst calls are never sell reasons on their own. Research only; no order placed.</p>
  </section>;
}
