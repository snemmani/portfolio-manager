/** Storage and completion for the daily holding news review. Discord delivery goes through the research alert outbox. */
import {validateNewsReviews,newsAlertMessage,newsAlertWanted} from './news-review';
import {RESEARCH_ALERT_TTL_MS,initResearchAlerts} from './research-change-alerts';

export async function initNewsReviews(db:any){
 await db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS holding_news_reviews(ticker TEXT PRIMARY KEY,data_json TEXT NOT NULL,reviewed_at TEXT NOT NULL,run_id TEXT)'),
  db.prepare('CREATE TABLE IF NOT EXISTS news_review_runs(run_date TEXT PRIMARY KEY,created_at TEXT NOT NULL,companies INTEGER NOT NULL DEFAULT 0,run_id TEXT)'),
 ]);
}
export async function storedNewsReviews(db:any):Promise<Record<string,any>>{
 try{const rows=(await db.prepare('SELECT ticker,data_json FROM holding_news_reviews').all()).results||[];return Object.fromEntries(rows.map((r:any)=>[r.ticker,JSON.parse(r.data_json)]));}catch{return {};}
}
export async function lastNewsRunDate(db:any):Promise<string|null>{
 try{return (await db.prepare('SELECT run_date FROM news_review_runs ORDER BY run_date DESC LIMIT 1').first())?.run_date||null;}catch{return null;}
}

/** Save validated reviews, queue a full company review for each thesis-review, and Discord messages that need attention. */
export async function completeNewsReview(env:any,job:any,result:any,time:string){
 const snapshot=JSON.parse(job.input_json||'{}'),reviews=validateNewsReviews(result,snapshot,time),previous=await storedNewsReviews(env.DB);
 await initResearchAlerts(env.DB);
 const scope=new Map<string,any>((snapshot.newsScope||[]).map((c:any)=>[c.ticker,c])),expires=new Date(Date.parse(time)+RESEARCH_ALERT_TTL_MS).toISOString();
 const pending=new Set<string>(((await env.DB.prepare("SELECT ticker FROM research_requests WHERE status='pending'").all()).results||[]).map((r:any)=>r.ticker));
 const statements:any[]=[];let alerts=0;
 for(const r of reviews){
  statements.push(env.DB.prepare('INSERT INTO holding_news_reviews(ticker,data_json,reviewed_at,run_id) VALUES(?,?,?,?) ON CONFLICT(ticker) DO UPDATE SET data_json=excluded.data_json,reviewed_at=excluded.reviewed_at,run_id=excluded.run_id').bind(r.ticker,JSON.stringify(r),time,job.run_id));
  if(r.action!=='keep'&&!pending.has(r.ticker)){pending.add(r.ticker);statements.push(env.DB.prepare("INSERT INTO research_requests(id,ticker,note,status,created_at) VALUES(?,?,?,'pending',?)").bind(crypto.randomUUID(),r.ticker,`Daily news review (${r.action}): ${r.summary}`.slice(0,1500),time));}
  if(newsAlertWanted(r,previous[r.ticker])&&++alerts)statements.push(env.DB.prepare("INSERT OR IGNORE INTO research_change_alerts(id,run_id,ticker,content,status,created_at,expires_at) VALUES(?,?,?,?,'pending',?,?)").bind(`${job.run_id}:news:${r.ticker}`,job.run_id,r.ticker,newsAlertMessage(r,previous[r.ticker],scope.get(r.ticker)?.positions||[]),time,expires));
 }
 const flagged=reviews.filter(r=>r.action!=='keep');
 if(reviews.length&&!alerts){
  // A short daily confirmation so a quiet day is distinguishable from a review that did not run.
  const negative=reviews.filter(r=>['negative','mixed'].includes(r.stance)).map(r=>r.ticker),positive=reviews.filter(r=>r.stance==='positive').map(r=>r.ticker);
  statements.push(env.DB.prepare("INSERT OR IGNORE INTO research_change_alerts(id,run_id,ticker,content,status,created_at,expires_at) VALUES(?,?,NULL,?,'pending',?,?)").bind(`${job.run_id}:news:summary`,job.run_id,`NEWS REVIEW — ${reviews.length} holdings checked · no thesis broken\nPositive: ${positive.join(', ')||'none'} · Negative/mixed: ${negative.join(', ')||'none'} · the rest noise.\nResearch only. No order placed.`,time,expires));
 }
 return {reviews,flagged,statements};
}
