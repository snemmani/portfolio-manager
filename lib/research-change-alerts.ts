/** Discord "what changed" messages after an AI company review. Research only: never a trade instruction.
 * Messages are written to an outbox when a run finishes and delivered by the alert monitor through the
 * owner's encrypted webhook, so a slow or failed Discord call can never fail or delay the research save. */
import {fundamentalCheck,FUNDAMENTAL_POLICY} from './fundamental-policy';
import {companyDecisionSummary} from './decision-summary';
import {companyGateIndex} from './jarvis-gates';
import {withCurrentBridge} from './financial-assumptions';
import {formatIST} from './time';

export const RESEARCH_ALERT_TTL_MS=24*3600000;
const LIMIT=1900;

export async function initResearchAlerts(db:any){
 await db.prepare('CREATE TABLE IF NOT EXISTS research_change_alerts(id TEXT PRIMARY KEY,run_id TEXT NOT NULL,ticker TEXT,content TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,expires_at TEXT NOT NULL,delivered_at TEXT,error TEXT,next_attempt TEXT)').run();
}

const finite=(v:any):v is number=>typeof v==='number'&&Number.isFinite(v);
const symbol=(ccy:string)=>ccy==='INR'?'₹':ccy==='USD'?'$':'';
const money=(v:any,ccy:string)=>finite(v)?symbol(ccy)+v.toLocaleString('en-IN',{maximumFractionDigits:2})+(symbol(ccy)?'':' '+ccy):'—';
const pct=(v:any)=>finite(v)?`${v<0?'−':''}${Math.abs(v*100).toFixed(1)}%`:'—';
const clip=(s:any,n:number)=>{const t=String(s||'').replace(/\s+/g,' ').trim();return t.length>n?t.slice(0,n-1)+'…':t;};

/** What the app concludes about one company from one review, at the given price. */
export function companyState(ticker:string,review:any,scope:any,captured:any,now=Date.now()){
 if(!review)return null;
 const r=withCurrentBridge(review),currency=scope?.currency||r.valuation?.currency||'';
 const policy={fundamentalPolicy:FUNDAMENTAL_POLICY,fundamentalReviews:{[ticker]:r},companyGates:companyGateIndex(captured?.discovery?.candidates||[],captured?.holdings||[]),events:captured?.events||{}};
 const check:any=fundamentalCheck(policy,ticker,scope?.price,scope?.statementPeriod,now);
 const potential=check.returnPotential,five=potential?.scenarios?.find((s:any)=>s.years===5);
 return {
  decision:r.decision||'—',verdict:companyDecisionSummary(check).label,clear:!!check.clear,reason:check.reason||'',
  ret5:five?.cagr??null,bear5:five?.bearCagr??null,hurdle:potential?.hurdle??null,
  ceiling:check.valuation?.ceiling??potential?.ceiling??null,base:r.valuation?.baseValue??null,currency,
  blockers:[...(r.gaps||[]),...(r.financialAssumptionBlockers||[])].filter(Boolean),summary:r.summary||'',
 };
}

const arrow=(a:string,b:string)=>a===b?`${b} (unchanged)`:`${a} → ${b}`;

/** One Discord message per company: before → after for the verdict and the numbers behind it. */
export function researchChangeMessage(ticker:string,before:any,after:any,ctx:{price?:number|null,source?:string,note?:string,at:string}){
 const ccy=after.currency,lines=[`AI ANALYSIS DONE — ${ticker} (${ctx.source==='manual'?'your request':'scheduled review'}) · ${formatIST(ctx.at)}`];
 lines.push(`Verdict: ${before?arrow(before.verdict,after.verdict):after.verdict+' (first review)'}${after.clear?' ✅':''}`);
 if(before&&before.decision!==after.decision)lines.push(`Review: ${before.decision} → ${after.decision}`);
 const ret=(s:any)=>finite(s?.ret5)?`${pct(s.ret5)} a year`:'—';
 lines.push(`5-year return: ${before?arrow(ret(before),ret(after)):ret(after)}${finite(after.hurdle)?` (target ${pct(after.hurdle)})`:''}${finite(after.bear5)?` · worst case ${pct(after.bear5)} a year`:''}`);
 const cap=(s:any)=>money(s?.ceiling,ccy);
 lines.push(`Max buy price: ${before?arrow(cap(before),cap(after)):cap(after)}${finite(ctx.price)?` · price now ${money(ctx.price,ccy)}`:''}`);
 if(finite(after.base)||finite(before?.base))lines.push(`Fair value today: ${before?arrow(money(before.base,ccy),money(after.base,ccy)):money(after.base,ccy)}`);
 const added=after.blockers.filter((b:string)=>!(before?.blockers||[]).includes(b)),cleared=(before?.blockers||[]).filter((b:string)=>!after.blockers.includes(b));
 if(cleared.length)lines.push(`Resolved (${cleared.length}): ${clip(cleared[0],220)}`);
 if(added.length)lines.push(`New blockers (${added.length}): ${clip(added[0],260)}`);
 else if(after.blockers.length)lines.push(`Still blocking (${after.blockers.length}): ${clip(after.blockers[0],220)}`);
 if(!after.clear&&after.reason)lines.push(`Why: ${clip(after.reason,300)}`);
 if(ctx.note)lines.push(`Your note was given to the AI: “${clip(ctx.note,120)}” — see the review for how it was addressed.`);
 if(after.summary)lines.push(`Summary: ${clip(after.summary,360)}`);
 lines.push('Research only. No order placed.');
 return lines.join('\n').slice(0,LIMIT);
}

/** Outbox rows for a completed run. Failures here must never block saving the research. */
export function researchChangeAlerts(runId:string,captured:any,priorReviews:Record<string,any>,newReviews:any[],source:string,at:string){
 const out:{id:string,ticker:string,content:string}[]=[];
 const scope=new Map<string,any>((captured?.fundamentalScope||[]).map((s:any)=>[s.ticker,s]));const notes=captured?.investorNotes||{};
 for(const review of newReviews||[]){try{
  const t=review.ticker,s=scope.get(t)||{},after=companyState(t,review,s,captured);if(!after)continue;
  const before=companyState(t,priorReviews[t],s,captured);
  out.push({id:`${runId}:${t}`,ticker:t,content:researchChangeMessage(t,before,after,{price:s.price,source,note:typeof notes[t]==='string'?notes[t]:'',at})});
 }catch{}}
 return out;
}

export function researchFailedMessage(tickers:string[],error:string,at:string){
 return `AI ANALYSIS DID NOT FINISH — ${tickers.join(', ')||'company research'} · ${formatIST(at)}\n${clip(error||'The research run failed.',400)}\nNothing changed: the previous review stays in place. This is not a verdict on the company.`.slice(0,LIMIT);
}

/** Deliver pending messages. Claimed before sending so an ambiguous network failure never sends twice. */
export async function deliverResearchAlerts(db:any,cfg:any,send:(content:string)=>Promise<Response>){
 if(!cfg?.enabled||!cfg?.webhook||cfg.research_done===0)return;
 const time=new Date().toISOString();
 await db.prepare("UPDATE research_change_alerts SET status='expired' WHERE status='pending' AND expires_at<=?").bind(time).run();
 const rows=(await db.prepare("SELECT * FROM research_change_alerts WHERE status='pending' AND (next_attempt IS NULL OR next_attempt<=?) ORDER BY created_at,id LIMIT 10").bind(time).all()).results||[];
 for(const row of rows){
  const claim=await db.prepare("UPDATE research_change_alerts SET status='sending' WHERE id=? AND status='pending'").bind(row.id).run();if(!claim.meta.changes)continue;
  try{
   const sent=await send(row.content);
   if(sent.status===429){const seconds=Math.min(3600,Math.max(1,Number(sent.headers.get('Retry-After'))||60));await db.prepare("UPDATE research_change_alerts SET status='pending',next_attempt=?,error='Discord rate limit; delivery will retry.' WHERE id=?").bind(new Date(Date.now()+seconds*1000).toISOString(),row.id).run();break;}
   if(!sent.ok)throw Error('HTTP '+sent.status);
   await db.prepare("UPDATE research_change_alerts SET status='delivered',delivered_at=?,error=NULL,next_attempt=NULL WHERE id=?").bind(new Date().toISOString(),row.id).run();
  }catch{await db.prepare("UPDATE research_change_alerts SET status='failed',error='Discord delivery failed or could not be confirmed. Not retried automatically to prevent duplicates.' WHERE id=?").bind(row.id).run();}
 }
}
