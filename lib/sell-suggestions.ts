/** Discord sell suggestions under the two-reason sell policy: a Satellite profit lock whose trigger fired, or a confirmed
 * capital-preservation exit. Concentration trims keep their existing price-alert flow. Written to the research alert outbox (deduplicated by trigger),
 * never an order. */
import {RESEARCH_ALERT_TTL_MS,initResearchAlerts} from './research-change-alerts';
export const SELL_SCAN_MINUTES=30;
const finite=(v:any):v is number=>typeof v==='number'&&Number.isFinite(v);
const money=(v:any,ccy:string)=>finite(v)?(ccy==='INR'?'₹':ccy==='USD'?'$':'')+v.toLocaleString('en-IN',{maximumFractionDigits:2}):'—';

export function sellSuggestion(h:any,d:any){
 const a=d?.saleAssessment;if(!a||!(a.reviewable||a.justified))return null;
 const kind=a.kind,lock=d.technical?.profitLock,qty=d.plan?.quantity,ccy=d.technical?.currency||h.currency;
 if(!['profit','thesis'].includes(kind)||!finite(qty)||qty<=0)return null;
 const trigger=kind==='profit'?`profit:${lock?.breakOn||''}:${h.profitReview?.tranche||1}`:`exit:${h.newsReview?.reviewedAt||''}`;
 const title=kind==='profit'?`SATELLITE PROFIT LOCK — ${h.ticker} (${h.portfolio})`:`EXIT REVIEW — ${h.ticker} (${h.portfolio}) · capital preservation`;
 const lines=[title,`Suggested: sell ${qty} shares${finite(d.plan?.limit)?` near ${money(d.plan.limit,ccy)}`:''} · price ${money(d.technical?.price,ccy)}${finite(h.weight)?` · weight ${h.weight.toFixed(1)}%`:''}`];
 if(kind==='profit'&&finite(h.profitReview?.gainPct))lines.push(`Gain ${h.profitReview.gainPct.toFixed(0)}% · tranche ${h.profitReview.tranche} · keeps at least ${h.profitReview.keepShares} shares (half the peak)`);
 for(const r of (a.reasons||[]).slice(0,4))lines.push('• '+String(r).slice(0,300));
 if(!a.justified&&a.checks?.length)lines.push('Before selling: '+String(a.checks[0]).slice(0,240));
 lines.push('Suggestion only. Review in the app; no order placed.');
 return {id:`sell:${h.portfolio}:${h.ticker}:${trigger}`,ticker:h.ticker,content:lines.join('\n').slice(0,1900)};
}

export async function processSellSuggestions(env:any,deps:{snapshot:()=>Promise<any>,execution:(portfolio:string,ticker:string)=>Promise<any>},now=Date.now()){
 const db=env.DB;
 await db.prepare('CREATE TABLE IF NOT EXISTS sell_suggestion_scan(id TEXT PRIMARY KEY,scanned_at TEXT NOT NULL)').run();
 const last=await db.prepare("SELECT scanned_at FROM sell_suggestion_scan WHERE id='owner'").first();
 if(last&&now-Date.parse(last.scanned_at)<SELL_SCAN_MINUTES*60000)return;
 const time=new Date(now).toISOString();
 await db.prepare("INSERT INTO sell_suggestion_scan(id,scanned_at) VALUES('owner',?) ON CONFLICT(id) DO UPDATE SET scanned_at=excluded.scanned_at").bind(time).run();
 await initResearchAlerts(db);
 const snap=await deps.snapshot();
 for(const h of snap.holdings||[]){
  if(h.nonDiscretionary||!['Profit review','Exit review'].includes(h.action))continue;
  try{const s=sellSuggestion(h,await deps.execution(h.portfolio,h.ticker));if(!s)continue;
   await db.prepare("INSERT OR IGNORE INTO research_change_alerts(id,run_id,ticker,content,status,created_at,expires_at) VALUES(?,?,?,?,'pending',?,?)").bind(s.id,'sell-scan',s.ticker,s.content,time,new Date(now+RESEARCH_ALERT_TTL_MS).toISOString()).run();
  }catch{}
 }
}
