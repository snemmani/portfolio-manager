import {issuerProfile} from './issuer-hints';
import {newsReviewDue,newsReviewScope,newsRunDate,newsVerdict} from './news-review';
import {initNewsReviews,storedNewsReviews,lastNewsRunDate,completeNewsReview} from './news-review-store';
import {initResearchAlerts,researchChangeAlerts,researchFailedMessage,RESEARCH_ALERT_TTL_MS} from './research-change-alerts';
import {enableCampaign,nextCampaign,prepareCampaign,finishCampaign,campaignsStatus} from './research-campaigns';
import {researchStatus,runClaimed,writeResearchProgress,terminalRun,safeResearchError} from './research-progress';
import {annualDocumentIndex,currentAnnualDocuments,documentEvidence,documentRequest,DOCUMENT_POLICY} from './annual-documents';
import {fundamentalReviews,fundamentalScope,staleHoldings} from './fundamental-store';
import {companyGateIndex} from './jarvis-gates';
import {fundamentalCheck,FUNDAMENTAL_POLICY} from './fundamental-policy';
import {publicSourceUrl,validateFundamentals} from './fundamental-contract';
import {forecastLogRow,fromDb,scoreForecasts} from './forecast-calibration';
import {storedDiscovery,researchDiscovery,retainReviewedCandidates,reviewedCandidateStatements,invalidateDiscoveryCache} from './discovery-store';
import {rulesMode,liveMarket,marketState} from './market-store';
import {recheckCandidate} from './discovery-review';
import {researchSlot,researchSchedule,RESEARCH_SCHEDULE} from './research-schedule';
import { validateDiscovery } from './discovery';
import { quote } from './data';
import { dashboard } from './data';
import { snapshotForRunner,validateRecommendations,reportMarkdown,mergeSavedRecommendations } from './runner-contract';
type Env={DB:D1Database;RUNNER_SHARED_SECRET?:string;NOCODB_TOKEN?:string;CF_ACCESS_CLIENT_ID?:string;CF_ACCESS_CLIENT_SECRET?:string};
const json=(data:any,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const now=()=>new Date().toISOString();
const leaseMs=12*60*1000;
async function init(env:Env){const time=now();await env.DB.batch([
 env.DB.prepare('INSERT OR IGNORE INTO settings (id,model,encrypted_key,enabled,interval_minutes,updated_at) VALUES (?,?,?,?,?,?)').bind('owner','',null,1,RESEARCH_SCHEDULE.intervalMinutes,time),
 env.DB.prepare('UPDATE settings SET encrypted_key=NULL WHERE encrypted_key IS NOT NULL'),
 env.DB.prepare('INSERT OR IGNORE INTO runner_state (id,status,updated_at) VALUES (?,?,?)').bind('local','offline',time)
]);}
async function config(env:Env){return env.DB.prepare('SELECT model,enabled,interval_minutes,updated_at FROM settings WHERE id=?').bind('owner').first<any>();}
async function state(env:Env){const row=await env.DB.prepare('SELECT * FROM runner_state WHERE id=?').bind('local').first<any>();return {...row,online:!!row?.heartbeat_at&&Date.now()-Date.parse(row.heartbeat_at)<120000,provider:'claude-code',apiCreditsUsed:false};}
async function getReport(env:Env){const r=await env.DB.prepare("SELECT status,body,error,as_of,model,updated_at,provider,recommendations_json,discovery_json,new_stock_ideas_json FROM reports WHERE id='latest' AND provider IN ('claude-code','antigravity','codex-subscription')").first<any>();if(!r)return null;const {recommendations_json,discovery_json,new_stock_ideas_json,...report}=r;return {...report,recommendations:JSON.parse(recommendations_json||'[]'),discovery:JSON.parse(discovery_json||'null'),newStockIdeas:JSON.parse(new_stock_ideas_json||'[]')};}
async function jobState(env:Env){return env.DB.prepare("SELECT id,status,created_at,updated_at,error,request_source,last_auto_slot FROM research_jobs ORDER BY created_at DESC LIMIT 1").first<any>();}
async function expire(env:Env){const time=now();await env.DB.batch([env.DB.prepare("UPDATE research_jobs SET status='failed',error='Runner lease expired; the machine may be offline. Queue a fresh report.',updated_at=? WHERE status='running' AND lease_until<?").bind(time,time),env.DB.prepare("UPDATE research_runs SET status='failed',phase='failed',error='Runner lease expired; queue a fresh review.',finished_at=?,updated_at=? WHERE status='running' AND id=(SELECT run_id FROM research_jobs WHERE status='failed' AND error LIKE 'Runner lease expired%')").bind(time,time)]);}
async function body(request:Request,max=1000000){const raw=await request.text();if(raw.length>max)throw Error('Request too large');return JSON.parse(raw);}
function sameOrigin(r:Request){return r.headers.get('Origin')===new URL(r.url).origin;}
export async function settingsHandler(request:Request,env:Env){
 await init(env);
 if(request.method==='GET'){const c=await config(env);const job=await jobState(env);return json({schedule:researchSchedule(!!c.enabled,job?.last_auto_slot),model:c.model,enabled:!!c.enabled,intervalMinutes:RESEARCH_SCHEDULE.intervalMinutes,updatedAt:c.updated_at,provider:'claude-code',runner:await state(env)});}
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(!sameOrigin(request))return json({error:'Invalid request origin'},403);
 const b=await body(request,5000);if('apiKey' in b)return json({error:'API keys are not accepted. This site uses the local Claude Code subscription runner.'},400);
 const model=String(b.model||'').trim();if(model&&!/^(opus|sonnet|haiku|claude-[\w.-]{1,90})$/.test(model))return json({error:'Enter a valid Claude model name or leave it blank for the default.'},400);
 const interval=RESEARCH_SCHEDULE.intervalMinutes;
 await env.DB.prepare('UPDATE settings SET model=?,enabled=?,interval_minutes=?,encrypted_key=NULL,updated_at=? WHERE id=?').bind(model,b.enabled?1:0,interval,now(),'owner').run();
 return json({ok:true,message:'Saved. Research uses the local Claude Code subscription session; API billing is disabled.'});
}
const NOTE_LIMIT=1500;
/** Manual requests waiting for the single research slot, oldest first. */
async function pendingRequests(env:Env){try{return ((await env.DB.prepare("SELECT ticker,note,created_at FROM research_requests WHERE status='pending' ORDER BY created_at LIMIT 50").all<any>()).results||[]).map((r:any)=>({ticker:r.ticker,note:r.note||'',createdAt:r.created_at}));}catch{return [];}}
/** Start the oldest waiting manual request when the slot is free; manual requests go before automatic work. */
async function startPendingRequest(env:Env){let next:any;try{next=await env.DB.prepare("SELECT id,ticker,note FROM research_requests WHERE status='pending' ORDER BY created_at LIMIT 1").first<any>();}catch{return;}if(!next)return;const q=await queue(env,false,next.ticker,null,next.note||'');if(q.queued)await env.DB.prepare("UPDATE research_requests SET status='started',started_at=?,run_id=(SELECT run_id FROM research_jobs WHERE id='current') WHERE id=? AND status='pending'").bind(now(),next.id).run();}
async function queue(env:Env,automatic=false,focusTicker='',requestContext:any=null,investorNote=''){
 await expire(env);const c=await config(env);
 if(automatic&&!c.enabled)return {queued:false,reason:'paused'};
 const slot=researchSlot();if(automatic&&!slot)return {queued:false,reason:'outside Indian business hours; on demand only'};
 if(automatic&&!requestContext){const campaign=await nextCampaign(env);if(campaign)requestContext={intent:'research-queue',campaignId:campaign.id};}
 const time=now();
 // The singleton queue row is also a cross-tab/cross-runner lock. Completion keeps
 // updated_at for throttling; no duplicate paid or subscription work is launched.
 await env.DB.prepare("INSERT OR IGNORE INTO research_jobs (id,status,model,created_at,updated_at) VALUES ('current','idle','',?,?)").bind(time,time).run();
 const cutoff=new Date(Date.now()-60000).toISOString();
 const runId=crypto.randomUUID();
 const locks=await env.DB.batch([env.DB.prepare("UPDATE research_jobs SET run_id=?,status='queued',model=?,request_source=?,focus_ticker=?,last_auto_slot=CASE WHEN ? THEN ? ELSE last_auto_slot END,input_json=?,result_json=NULL,error=NULL,lease_token=NULL,lease_until=NULL,created_at=?,updated_at=? WHERE id='current' AND status NOT IN ('queued','running') AND (status='idle' OR updated_at<=?) AND (?=0 OR last_auto_slot IS NULL OR last_auto_slot<>?)").bind(runId,c.model,automatic?'automatic':'manual',focusTicker||null,automatic?1:0,slot,requestContext||investorNote&&focusTicker?JSON.stringify({...(requestContext?{requestedResearch:requestContext}:{}),...(investorNote&&focusTicker?{investorNotes:{[focusTicker]:investorNote}}:{})}):null,time,time,cutoff,automatic?1:0,slot),env.DB.prepare("INSERT INTO research_runs(id,status,phase,request_source,focus_ticker,created_at,updated_at,events_json,scope_json) SELECT run_id,'queued','queued',request_source,focus_ticker,created_at,updated_at,?,? FROM research_jobs WHERE run_id=?").bind(JSON.stringify([{phase:'queued',at:time}]),JSON.stringify(requestContext?.tickers||(focusTicker?[focusTicker]:[])),runId)]);const lock=locks[0];
 return {queued:!!lock.meta.changes,reason:lock.meta.changes?'queued':'already active or throttled'};
}
/** Once each weekday after the Indian close, review held companies' new headlines (one light run, no company dossiers). */
async function queueNewsReview(env:Env){
 try{
  if(!rulesMode(env))return;
  await initNewsReviews(env.DB);const at=Date.now(),date=newsRunDate(at);
  if(!newsReviewDue(at,await lastNewsRunDate(env.DB)))return;
  const busy=await env.DB.prepare("SELECT status FROM research_jobs WHERE id='current'").first<any>();if(['queued','running'].includes(busy?.status))return;
  const [snap,market,reviews,previous]=await Promise.all([dashboard(env),marketState(env),fundamentalReviews(env),storedNewsReviews(env.DB)]);
  const scope=newsReviewScope(snap,JSON.parse(market?.events_json||'{}'),reviews,previous,at);
  if(!scope.length){await env.DB.prepare('INSERT OR IGNORE INTO news_review_runs(run_date,created_at,companies) VALUES(?,?,0)').bind(date,now()).run();return;}
  const c=await config(env),time=now(),runId=crypto.randomUUID(),cutoff=new Date(Date.now()-60000).toISOString();
  await env.DB.prepare("INSERT OR IGNORE INTO research_jobs (id,status,model,created_at,updated_at) VALUES ('current','idle','',?,?)").bind(time,time).run();
  const locks=await env.DB.batch([env.DB.prepare("UPDATE research_jobs SET run_id=?,status='queued',model=?,request_source='news',focus_ticker=NULL,input_json=?,result_json=NULL,error=NULL,lease_token=NULL,lease_until=NULL,created_at=?,updated_at=? WHERE id='current' AND status NOT IN ('queued','running') AND (status='idle' OR updated_at<=?)").bind(runId,c.model,JSON.stringify({kind:'news-review',newsScope:scope}),time,time,cutoff),
   env.DB.prepare("INSERT INTO research_runs(id,status,phase,request_source,focus_ticker,created_at,updated_at,events_json,scope_json) SELECT run_id,'queued','queued',request_source,NULL,created_at,updated_at,?,? FROM research_jobs WHERE run_id=?").bind(JSON.stringify([{phase:'queued',at:time}]),JSON.stringify(scope.map((s:any)=>s.ticker)),runId)]);
  if(locks[0].meta.changes)await env.DB.prepare('INSERT OR IGNORE INTO news_review_runs(run_date,created_at,companies,run_id) VALUES(?,?,?,?)').bind(date,time,scope.length,runId).run();
 }catch{/* the review is retried on the next poll */}
}
export async function analysisHandler(request:Request,env:Env){
 if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed'},405);
 if(request.method==='POST'&&!sameOrigin(request))return json({error:'Invalid request origin'},403);
 await init(env);await expire(env);let queued;
 if(request.method==='POST'){const input=await body(request,5000),focus=String(input.ticker||'').toUpperCase();if(focus&&!/^[A-Z0-9.&-]{1,25}(\.NS|\.BO)?$/.test(focus))return json({error:'Invalid company ticker'},400);const note=typeof input.note==='string'?input.note.trim().slice(0,NOTE_LIMIT):'';if(note&&!focus)return json({error:'Investor notes need a company ticker.'},400);if(input.cancelQueued){if(!focus)return json({error:'Choose a company.'},400);await env.DB.prepare("UPDATE research_requests SET status='cancelled' WHERE ticker=? AND status='pending'").bind(focus).run();return json({message:'Queued analysis cancelled.',pendingRequests:await pendingRequests(env)});}const documents=await annualDocumentIndex(env);if(documents.enabled&&!documents.available)return json({error:'The report library is offline. Retry when it returns.'},503);if(focus&&documents.reports.some((d:any)=>d.ticker===focus&&d.status==='processing'))return json({error:'The PDF is still being prepared. Wait for processing to finish before requesting research.'},409);let context=null;
 if(input.intent==='holding-review'){
  const tickers=input.tickers;
  if(focus||!Array.isArray(tickers)||tickers.length<1||tickers.length>2||new Set(tickers).size!==tickers.length||tickers.some((t:any)=>typeof t!=='string'||!/^[A-Z0-9.&-]{1,25}(\.NS|\.BO)?$/.test(t)))return json({error:'Choose one or two distinct held companies.'},400);
  const snap=await dashboard(env);if(tickers.some((t:string)=>!snap.holdings.some((h:any)=>h.ticker===t&&!h.nonDiscretionary)))return json({error:'Only current discretionary holdings can be selected for this review.'},400);
  if(documents.reports.some((d:any)=>tickers.includes(d.ticker)&&d.status==='processing'))return json({error:'An annual report is still being prepared. Wait before reviewing these companies.'},409);
  context={intent:'holding-review',tickers};
 }
 if(input.intent==='deploy-cash'){if(focus||!['India','US'].includes(input.market)||typeof input.portfolio!=='string'||input.portfolio.length>100||input.budget!==undefined&&(!Number.isFinite(input.budget)||input.budget<=0))return json({error:'Choose a portfolio, market and positive available budget.'},400);const portfolio= (await dashboard(env)).portfolios.find((p:any)=>p.name===input.portfolio);if(!portfolio||!portfolio.complete||portfolio.cash<=0)return json({error:'This portfolio has no verified available cash.'},400);context={intent:'deploy-cash',portfolio:portfolio.name,market:input.market,budget:Math.min(portfolio.cash,input.budget??portfolio.cash),campaignId:await enableCampaign(env)};}queued=await queue(env,false,focus,context,note);if(!queued.queued&&focus&&!context&&input.queueIfBusy){const time=now();await env.DB.batch([env.DB.prepare("UPDATE research_requests SET status='cancelled' WHERE ticker=? AND status='pending'").bind(focus),env.DB.prepare("INSERT INTO research_requests(id,ticker,note,status,created_at) VALUES(?,?,?,'pending',?)").bind(crypto.randomUUID(),focus,note||null,time)]);const pending=await pendingRequests(env),position=pending.findIndex((r:any)=>r.ticker===focus)+1;return json({queued:false,waiting:true,position,pendingRequests:pending,message:`AI analysis queued (position ${position}). It starts after the current review finishes.`});}}
 if(request.method==='GET'&&new URL(request.url).searchParams.get('calibration')==='1')return json(await forecastCalibration(env));
 if(request.method==='GET'&&new URL(request.url).searchParams.get('holdings')==='1'){
  const [reviews,market,acks,documents,run,pending]=await Promise.all([fundamentalReviews(env),marketState(env),env.DB.prepare('SELECT ticker,fingerprint FROM event_acknowledgements').all(),annualDocumentIndex(env),env.DB.prepare("SELECT status,scope_json,focus_ticker FROM research_runs WHERE id=(SELECT run_id FROM research_jobs WHERE id='current')").first<any>(),pendingRequests(env)]);
  const news=await storedNewsReviews(env.DB);
  return json({asOf:now(),newsReviews:Object.fromEntries(Object.entries(news).map(([t,v])=>[t,newsVerdict(v)])),fundamentalReviews:reviews,events:JSON.parse(market?.events_json||'{}'),eventAcks:Object.fromEntries(acks.results.map((r:any)=>[r.ticker,r.fingerprint])),documentPolicy:documents.enabled?'annual-reports-v1':null,annualDocumentsAvailable:documents.available,annualDocuments:documents.reports,pendingRequests:pending,current:run?{status:run.status,scope:JSON.parse(run.scope_json||'[]').length?JSON.parse(run.scope_json):run.focus_ticker?[run.focus_ticker]:[]}:null});
 }
 if(request.method==='GET'&&new URL(request.url).searchParams.get('compact')==='1'){const report=await env.DB.prepare("SELECT as_of,updated_at,recommendations_json FROM reports WHERE id='latest' AND provider IN ('claude-code','antigravity','codex-subscription')").first<any>();return json({report:report?{as_of:report.as_of,updated_at:report.updated_at,recommendations:JSON.parse(report.recommendations_json||'[]')}:null});}
 const c=await config(env);const runner=await state(env);const report=await getReport(env);const age=report?Date.now()-Date.parse(report.as_of):null;
 const currentJob=await jobState(env);
 return json({schedule:researchSchedule(!!c.enabled,currentJob?.last_auto_slot),enabled:!!c.enabled,provider:'claude-code',intervalMinutes:RESEARCH_SCHEDULE.intervalMinutes,runner,report,job:currentJob,fundamentalReviews:await fundamentalReviews(env),reportStale:age!==null&&age>7200000,...(queued?{message:queued.queued?'Research queued. The local runner will pick it up shortly.':'A report is already queued, running or was just refreshed.'}:{})});
}
/** Append accepted forecasts to the track record. Logging never blocks publishing the reviews. */
async function logForecasts(env:Env,reviews:any[],snapshot:any){
 const rows=reviews.map(r=>{const target=snapshot.fundamentalScope?.find((s:any)=>s.ticker===r.ticker);return forecastLogRow(r,target?.intrinsic??null,target?.businessModel?.lender===true);}).filter(Boolean) as NonNullable<ReturnType<typeof forecastLogRow>>[];if(!rows.length)return;
 try{await env.DB.batch(rows.map(r=>env.DB.prepare('INSERT OR IGNORE INTO forecast_log(ticker,recorded_at,policy,currency,price_at,year5_target,year5_bear,dividend_per_share,hurdle,passed,data_json) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(r.ticker,r.recordedAt,r.policy,r.currency,r.priceAt,r.year5Target,r.year5Bear,r.dividendPerShare,r.hurdle,r.passed?1:0,JSON.stringify(r.data))));}
 catch(e){console.error('Forecast log write failed',e);}
}
/** Score logged forecasts against current prices (five-year history so later splits are restated). */
async function forecastCalibration(env:Env){
 let rows:any[]=[];try{rows=(await env.DB.prepare('SELECT * FROM forecast_log ORDER BY recorded_at DESC LIMIT 500').all()).results as any[];}catch{}
 const log=rows.map(fromDb),tickers=[...new Set(log.map(r=>r.ticker))];
 const quotes=Object.fromEntries(await Promise.all(tickers.map(async t=>[t,await quote(t,'5y')] as const)));
 return scoreForecasts(log,quotes);
}
async function authenticate(request:Request,env:Env){
 const expected=env.RUNNER_SHARED_SECRET;const auth=request.headers.get('Authorization')||'';
 if(!expected||!auth.startsWith('Bearer '))return false;
 const hash=async(s:string)=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
 const a=await hash(auth.slice(7)),b=await hash(expected);let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];return diff===0;
}
export async function runnerHandler(request:Request,env:Env){
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(!await authenticate(request,env))return json({error:'Unauthorized runner'},401);
 await init(env);const b=await body(request);const time=now();
 const safeError=(s:any)=>String(s||'').replace(/(?:sk-[\w-]+|Bearer\s+\S+)/g,'[redacted]').slice(0,1000);
 if(b.operation==='poll'){
 const auth=b.auth==='claude-code'?'claude-code':'unavailable';const status=auth==='claude-code'?'ready':'auth_required';
 await env.DB.prepare('UPDATE runner_state SET heartbeat_at=?,status=?,auth_mode=?,machine=?,last_error=?,updated_at=? WHERE id=?').bind(time,status,auth,String(b.machine||'Local machine').slice(0,100),safeError(b.error)||null,time,'local').run();
 await expire(env);const c=await config(env);if(auth!=='claude-code')return json({job:null,settings:c,reason:'Claude Code subscription login required. No API fallback.'});
 // Expire automatic work that was queued in a previous slot; manual requests
 // remain eligible around the clock, including when automatic research is paused.
 await env.DB.batch([env.DB.prepare("UPDATE research_jobs SET status='failed',error='Automatic research window ended; use Queue research now for an on-demand report.',updated_at=? WHERE status='queued' AND request_source='automatic' AND (?=0 OR last_auto_slot<>?)").bind(time,c.enabled&&researchSlot()?1:0,researchSlot()||''),env.DB.prepare("UPDATE research_runs SET status='failed',phase='failed',error='The scheduled research window ended before this review started.',finished_at=?,updated_at=? WHERE status='queued' AND id=(SELECT run_id FROM research_jobs WHERE status='failed' AND error LIKE 'Automatic research window ended%')").bind(time,time)]);
 await startPendingRequest(env);
 await queueNewsReview(env);
 await queue(env,true);
 const token=crypto.randomUUID(),until=new Date(Date.now()+leaseMs).toISOString();
 const lock=await env.DB.prepare("UPDATE research_jobs SET status='running',lease_token=?,lease_until=?,updated_at=? WHERE id='current' AND status='queued'").bind(token,until,time).run();
 if(!lock.meta.changes)return json({job:null,settings:c});
 await env.DB.prepare("UPDATE research_runs SET provider='claude-code',model=COALESCE(NULLIF((SELECT model FROM research_jobs WHERE lease_token=?),''),'opus') WHERE id=(SELECT run_id FROM research_jobs WHERE lease_token=?)").bind(token,token).run();
 const claimedJob=await env.DB.prepare("SELECT input_json,model FROM research_jobs WHERE id='current' AND lease_token=?").bind(token).first<any>();
 const claimedInput=JSON.parse(claimedJob?.input_json||'{}');
 if(claimedInput.kind==='news-review'){
  const snap={kind:'news-review',asOf:time,newsScope:claimedInput.newsScope||[]};
  await env.DB.prepare("UPDATE research_jobs SET input_json=?,snapshot_at=?,updated_at=? WHERE id='current' AND lease_token=? AND status='running'").bind(JSON.stringify(snap),time,time,token).run();
  await runClaimed(env,token,snap.newsScope.map((s:any)=>s.ticker));
  return json({job:{id:'current',kind:'news-review',leaseToken:token,model:claimedJob?.model||'',snapshot:snap,discoverySupported:false},settings:c});
 }
 await runClaimed(env,token);
 try{const snap=snapshotForRunner(await dashboard(env));if(rulesMode(env)){const market=await marketState(env);(snap as any).events=JSON.parse(market?.events_json||'{}');const saved=await storedDiscovery(env);(snap as any).discovery=researchDiscovery(saved?{...saved,candidates:saved.candidates.filter((c:any)=>!snap.holdings.some((h:any)=>h.ticker===c.ticker))}:null);const reviews=await fundamentalReviews(env),documents=await annualDocumentIndex(env);if(documents.enabled&&!documents.available)throw Error('DOCUMENT_SERVICE_UNAVAILABLE');const uploaded=[...new Set<string>(documents.reports.map((d:any)=>d.ticker))].flatMap(ticker=>currentAnnualDocuments(documents.reports,ticker));const queued=await env.DB.prepare("SELECT focus_ticker,input_json,run_id,request_source FROM research_jobs WHERE id='current'").first<any>();const queuedInput=JSON.parse(queued?.input_json||'{}');(snap as any).requestedResearch=queuedInput.requestedResearch||null;(snap as any).investorNotes=queuedInput.investorNotes&&typeof queuedInput.investorNotes==='object'?queuedInput.investorNotes:{};if((snap as any).requestedResearch?.campaignId){const recent=await env.DB.prepare("SELECT scope_json FROM research_runs WHERE created_at>=? AND id<>?").bind(new Date(Date.now()-86400000).toISOString(),queued?.run_id||'').all<any>(),cooling=[...new Set<string>((recent.results||[]).flatMap((r:any)=>{try{return JSON.parse(r.scope_json||'[]')}catch{return []}}))];const seat=queued?.request_source==='automatic'&&staleHoldings(snap,saved,reviews,uploaded).some((h:any)=>!cooling.includes(h.ticker));(snap as any).requestedResearch=await prepareCampaign(env,snap,saved,reviews,uploaded,(snap as any).requestedResearch,true,queued?.run_id,seat?1:2);if((snap as any).requestedResearch)(snap as any).requestedResearch.holdingCooldown=seat?cooling:null;if(queued?.request_source==='automatic'&&!(snap as any).requestedResearch.tickers.length)(snap as any).requestedResearch=null;}(snap as any).fundamentalPolicy=FUNDAMENTAL_POLICY;(snap as any).fundamentalScope=fundamentalScope(snap,saved,reviews,queued?.focus_ticker||'',queued?.focus_ticker?1:2,uploaded,(snap as any).requestedResearch||{});if((snap as any).requestedResearch?.intent==='holding-review'&&(snap as any).fundamentalScope.length!==(snap as any).requestedResearch.tickers.length)throw Error('The selected holdings changed before research started; refresh the holding review request.');const scopeTickers=new Set((snap as any).fundamentalScope.map((c:any)=>c.ticker));(snap as any).discovery={...((snap as any).discovery||{}),candidates:(saved?.candidates||[]).filter((c:any)=>scopeTickers.has(c.ticker))};const manifest=uploaded.filter((d:any)=>scopeTickers.has(d.ticker)).slice(0,12);(snap as any).annualDocumentManifest=manifest;(snap as any).annualDocumentEvidence=await documentEvidence(env,manifest.map((d:any)=>d.id));const relevant=new Set([...snap.holdings.map((h:any)=>h.ticker),...((snap as any).discovery?.candidates||[]).map((c:any)=>c.ticker),...(snap as any).fundamentalScope.map((c:any)=>c.ticker)]);(snap as any).fundamentalReviews=Object.fromEntries(Object.entries(reviews).filter(([ticker])=>relevant.has(ticker)));(snap as any).fundamentalProfiles={};}
 if(rulesMode(env)&&!(snap as any).fundamentalScope?.length){await env.DB.batch([terminalRun(env,'completed',time,token,null,{assessed:0,supported:0,withWarnings:0,needsAttention:0}),env.DB.prepare("UPDATE research_jobs SET status='completed',updated_at=? WHERE id='current' AND lease_token=?").bind(time,token)]);return json({job:null,settings:c,reason:'No affordable companies need a fresh investment review in this selection.'});}
 await env.DB.prepare("UPDATE research_jobs SET input_json=?,snapshot_at=?,updated_at=? WHERE id='current' AND lease_token=? AND status='running'").bind(JSON.stringify(snap),snap.asOf,time,token).run();
 const claimed=await env.DB.prepare("SELECT model FROM research_jobs WHERE id='current' AND lease_token=?").bind(token).first<any>();
 await runClaimed(env,token,((snap as any).fundamentalScope||[]).map((c:any)=>c.ticker));
 return json({job:{id:'current',leaseToken:token,model:claimed?.model||'',snapshot:snap,discoverySupported:!rulesMode(env)},settings:c});
 }catch{await terminalRun(env,'failed',time,token,'Portfolio snapshot unavailable.').run();await env.DB.prepare("UPDATE research_jobs SET status='failed',error='Portfolio snapshot unavailable. Retry when market and NocoDB feeds recover.',updated_at=? WHERE id='current' AND lease_token=?").bind(time,token).run();return json({error:'Portfolio snapshot unavailable'},502);}
 }
 if(b.operation==='heartbeat'){
 const r=await env.DB.prepare("UPDATE research_jobs SET lease_until=?,updated_at=? WHERE id='current' AND status='running' AND lease_token=? AND lease_until>=?").bind(new Date(Date.now()+leaseMs).toISOString(),time,b.leaseToken||'',time).run();
 if(!r.meta.changes)return json({error:'Lease expired or replaced'},409);
 await env.DB.prepare("UPDATE research_runs SET heartbeat_at=? WHERE id=(SELECT run_id FROM research_jobs WHERE lease_token=?) AND status='running'").bind(time,b.leaseToken).run();
 await env.DB.prepare("UPDATE runner_state SET heartbeat_at=?,status='researching',updated_at=? WHERE id='local'").bind(time,time).run();return json({ok:true});
 }
 if(b.operation==='progress'){const result=await writeResearchProgress(env,b.leaseToken||'',b.progress||{});return json(result,result.status||200);}
 if(b.operation==='document_summaries'){
 const job=await env.DB.prepare("SELECT input_json FROM research_jobs WHERE id='current' AND status='running' AND lease_token=? AND lease_until>=?").bind(b.leaseToken||'',time).first<any>();if(!job)return json({error:'Lease expired or replaced'},409);const snap=JSON.parse(job.input_json),manifest=snap.annualDocumentManifest||[];
 if(!Array.isArray(b.summaries)||b.summaries.length>12||b.summaries.some((s:any)=>!manifest.some((d:any)=>d.id===s.reportId&&d.sha256===s.sha256&&d.ticker===s.ticker&&d.period===s.period)))return json({error:'The summary is outside the captured report scope or its file has changed.'},400);
 const companies=Object.fromEntries(Object.entries(snap.fundamentalProfiles||{}).map(([ticker,p]:any)=>[ticker,p.name]));const response=await documentRequest(env,'/v1/summaries',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({summaries:b.summaries,companies})});if(!response.ok)return json({error:'Uploaded summary validation could not finish.'},503);const checks=await response.json();
 snap.annualDocumentEvidence=await documentEvidence(env,manifest.map((d:any)=>d.id));snap.annualDocumentManifest=snap.annualDocumentEvidence.map(({summary,summaryAttempt,...meta}:any)=>meta);await env.DB.prepare("UPDATE research_jobs SET input_json=?,updated_at=? WHERE id='current' AND status='running' AND lease_token=?").bind(JSON.stringify(snap),time,b.leaseToken).run();return json({ok:true,snapshot:snap,checks});
 }
 if(b.operation==='fundamental_profiles'){
 const job=await env.DB.prepare("SELECT input_json FROM research_jobs WHERE id='current' AND status='running' AND lease_token=? AND lease_until>=?").bind(b.leaseToken||'',time).first<any>();if(!job)return json({error:'Lease expired or replaced'},409);
 const snap=JSON.parse(job.input_json),scope=new Set((snap.fundamentalScope||[]).map((s:any)=>s.ticker));if(!Array.isArray(b.profiles)||b.profiles.length>4)return json({error:'Invalid company profiles'},400);
 snap.fundamentalProfiles=Object.fromEntries(b.profiles.filter((p:any)=>scope.has(p.ticker)&&typeof p.name==='string').map((p:any)=>[p.ticker,issuerProfile(p)]));
 await env.DB.prepare("UPDATE research_jobs SET input_json=?,updated_at=? WHERE id='current' AND lease_token=? AND status='running'").bind(JSON.stringify(snap),time,b.leaseToken).run();return json({ok:true,snapshot:snap});
 }
 if(b.operation==='discovery'){
 const job=await env.DB.prepare("SELECT input_json FROM research_jobs WHERE id='current' AND status='running' AND lease_token=? AND lease_until>=?").bind(b.leaseToken||'',time).first<any>();
 if(!job)return json({error:'Lease expired or replaced'},409);
 try{const snap=JSON.parse(job.input_json);snap.discovery=validateDiscovery(b.discovery,snap);await env.DB.prepare("UPDATE research_jobs SET input_json=?,updated_at=? WHERE id='current' AND lease_token=? AND status='running'").bind(JSON.stringify(snap),time,b.leaseToken).run();return json({ok:true,snapshot:snap});}catch{return json({error:'Invalid discovery evidence'},400);}
 }
 if(['complete','fail'].includes(b.operation)){
 const job=await env.DB.prepare("SELECT * FROM research_jobs WHERE id='current' AND lease_token=?").bind(b.leaseToken||'').first<any>();
 if(b.operation==='complete'&&job?.status==='completed'){const saved=await getReport(env);return json({ok:true,positions:saved?.recommendations?.length||0,asOf:job.snapshot_at,alreadySaved:true});}
 if(!job||job.status!=='running'||job.lease_until<time)return json({error:'Lease expired or replaced'},409);
 if(b.operation==='complete'&&JSON.parse(job.input_json||'{}').kind==='news-review'){
  let done;try{done=await completeNewsReview(env,job,b.result,time);}catch{return json({error:'Invalid news review output'},400);}
  await env.DB.batch([...done.statements,
   terminalRun(env,'completed',time,b.leaseToken,null,{assessed:done.reviews.length,supported:0,withWarnings:0,needsAttention:done.flagged.length,kind:'news-review'}),
   env.DB.prepare("UPDATE research_jobs SET status='completed',result_json=?,updated_at=? WHERE id='current' AND lease_token=?").bind(JSON.stringify({usage:b.usage||null,kind:'news-review'}),time,b.leaseToken),
   env.DB.prepare("UPDATE runner_state SET heartbeat_at=?,status='ready',auth_mode='claude-code',last_error=NULL,last_completed_at=?,updated_at=? WHERE id='local'").bind(time,time,time)]);
  return json({ok:true,reviewed:done.reviews.length,flagged:done.flagged.length});
 }
 if(b.operation==='fail'){
 const failedSnapshot=JSON.parse(job.input_json||'{}');await finishCampaign(env,failedSnapshot,[],safeError(b.error)||'Research failed.');const missed=validateFundamentals([],failedSnapshot);for(const r of missed){r.summary='Company research did not finish; the investment case is unverified.';r.gaps=['The research attempt failed or exceeded its time limit. No investment case was established.'];await env.DB.prepare("INSERT INTO fundamental_reviews(ticker,data_json,researched_at) VALUES(?,?,?) ON CONFLICT(ticker) DO NOTHING").bind(r.ticker,JSON.stringify(r),r.researchedAt).run();}
 await retainReviewedCandidates(env,failedSnapshot.discovery?.candidates||[]);
 await env.DB.batch([env.DB.prepare("UPDATE research_jobs SET status='failed',error=?,updated_at=? WHERE id='current' AND lease_token=?").bind(safeError(b.error)||'Claude Code research failed. No API fallback was used.',time,b.leaseToken),terminalRun(env,'failed',time,b.leaseToken,safeResearchError(b.error))]);
 await env.DB.prepare("UPDATE runner_state SET heartbeat_at=?,status='error',last_error=?,updated_at=? WHERE id='local'").bind(time,safeError(b.error),time).run();
 try{await initResearchAlerts(env.DB);await env.DB.prepare("INSERT OR IGNORE INTO research_change_alerts(id,run_id,ticker,content,status,created_at,expires_at) VALUES(?,?,NULL,?,'pending',?,?)").bind(job.run_id+':failed',job.run_id,researchFailedMessage((failedSnapshot.fundamentalScope||failedSnapshot.newsScope||[]).map((s:any)=>s.ticker),(failedSnapshot.kind==='news-review'?'Daily news review: ':'')+(safeResearchError(b.error)||''),time),time,new Date(Date.parse(time)+RESEARCH_ALERT_TTL_MS).toISOString()).run();}catch{}
 return json({ok:true});
 }
 let result;try{result=validateRecommendations(b.result,JSON.parse(job.input_json),Array.isArray(b.sourceChecks)?b.sourceChecks:[]);}catch{return json({error:'Invalid recommendation output'},400);}
 const captured=JSON.parse(job.input_json),prior=await getReport(env);result.recommendations=mergeSavedRecommendations(prior?.recommendations||[],result.recommendations,captured.holdings,captured.fundamentalScope);
 await finishCampaign(env,captured,result.fundamental_reviews);
 let priorReviews:Record<string,any>={};try{const tickers=(result.fundamental_reviews||[]).map((r:any)=>r.ticker);if(tickers.length)priorReviews=Object.fromEntries(((await env.DB.prepare(`SELECT ticker,data_json FROM fundamental_reviews WHERE ticker IN (${tickers.map(()=>'?').join(',')})`).bind(...tickers).all<any>()).results||[]).map((r:any)=>[r.ticker,JSON.parse(r.data_json)]));}catch{}
 const model=typeof b.model==='string'&&/^(claude-[\w.-]+|opus|sonnet|haiku)$/.test(b.model)?b.model:job.model||'opus';
 result.fundamental_reviews=result.fundamental_reviews.map((r:any)=>({...r,researchProvider:'claude-code',researchModel:model,researchRunId:job.run_id}));
 await env.DB.batch([
 env.DB.prepare('UPDATE research_runs SET model=? WHERE id=?').bind(model,job.run_id),
 terminalRun(env,'completed',time,b.leaseToken,null,{forecastsReady:result.fundamental_reviews.filter((r:any)=>!!r.valuation?.returnProjection&&!r.financialAssumptionBlockers?.length).length,financialInputsBlocked:result.fundamental_reviews.filter((r:any)=>r.financialAssumptionBlockers?.length).length,assessed:result.fundamental_reviews.length,supported:result.fundamental_reviews.filter((r:any)=>r.decision==='supported').length,withWarnings:result.fundamental_reviews.filter((r:any)=>r.decision==='supported'&&r.warnings?.length).length,needsAttention:result.fundamental_reviews.filter((r:any)=>r.decision!=='supported').length}),
 ...(result.fundamental_reviews||[]).map((r:any)=>env.DB.prepare('INSERT INTO fundamental_reviews(ticker,data_json,researched_at) VALUES(?,?,?) ON CONFLICT(ticker) DO UPDATE SET data_json=excluded.data_json,researched_at=excluded.researched_at').bind(r.ticker,JSON.stringify(r),r.researchedAt)),
 ...reviewedCandidateStatements(env,captured.discovery?.candidates||[]),
 env.DB.prepare("INSERT INTO reports (id,status,body,error,as_of,model,updated_at,provider,recommendations_json,discovery_json,new_stock_ideas_json) VALUES ('latest','completed',?,NULL,?,?,?,'claude-code',?,?,?) ON CONFLICT(id) DO UPDATE SET status='completed',body=excluded.body,error=NULL,as_of=excluded.as_of,model=excluded.model,updated_at=excluded.updated_at,provider='claude-code',recommendations_json=excluded.recommendations_json,discovery_json=excluded.discovery_json,new_stock_ideas_json=excluded.new_stock_ideas_json,response_id=NULL").bind(reportMarkdown(result),job.snapshot_at,model,time,JSON.stringify(result.recommendations),JSON.stringify(JSON.parse(job.input_json).discovery||null),JSON.stringify(result.new_stock_ideas||[])),
 env.DB.prepare("UPDATE research_jobs SET status='completed',result_json=?,updated_at=? WHERE id='current' AND lease_token=?").bind(JSON.stringify({usage:b.usage||null,threadId:String(b.threadId||'').slice(0,100)}),time,b.leaseToken),
 env.DB.prepare("UPDATE runner_state SET heartbeat_at=?,status='ready',auth_mode='claude-code',last_error=NULL,last_completed_at=?,updated_at=? WHERE id='local'").bind(time,time,time),
 ...(rulesMode(env)?[env.DB.prepare("UPDATE market_state SET requested=1 WHERE id='local'")]:[]),
 ...(job.request_source==='automatic'&&!rulesMode(env)?[env.DB.prepare("INSERT OR IGNORE INTO buy_review_runs(id,as_of,completed_at,status) VALUES(?,?,?,'pending')").bind(job.lease_token,job.snapshot_at,time)]:[])
 ]);
 try{await initResearchAlerts(env.DB);const alerts=researchChangeAlerts(job.run_id,captured,priorReviews,result.fundamental_reviews||[],job.request_source,time),expires=new Date(Date.parse(time)+RESEARCH_ALERT_TTL_MS).toISOString();if(alerts.length)await env.DB.batch(alerts.map(a=>env.DB.prepare("INSERT OR IGNORE INTO research_change_alerts(id,run_id,ticker,content,status,created_at,expires_at) VALUES(?,?,?,?,'pending',?,?)").bind(a.id,job.run_id,a.ticker,a.content,time,expires)));}catch{}
 await logForecasts(env,result.fundamental_reviews||[],captured);invalidateDiscoveryCache();return json({ok:true,positions:result.recommendations.length,asOf:job.snapshot_at});
 }
 return json({error:'Unknown operation'},400);
}

export async function discoveryHandler(request:Request,env:Env){
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 const report=await getReport(env);if(rulesMode(env)){const snap=await dashboard(env);const name=new URL(request.url).searchParams.get('portfolio');const selected=name==='All portfolios'?[]:name?snap.portfolios.filter((p:any)=>p.name===name):snap.portfolios;if(name&&name!=='All portfolios'&&!selected.length)return json({error:'Unknown portfolio'},400);const market=await liveMarket(env,selected,report?.discovery,snap);return json({...market,holdingRecommendations:report?.recommendations||[],reportAsOf:report?.as_of||null});}const discovery=report?.discovery;
 if(!discovery)return json({discovery:null,ideas:[],message:'Queue research to screen new stocks.'});
 const candidates=await Promise.all(discovery.candidates.map(async(c:any)=>{const q=await quote(c.ticker);return recheckCandidate({...c,researchPrice:c.price,price:q.price,quoteTime:q.time,stale:q.stale||q.currency!==c.currency});}));
 const fxQuote=await quote('USDINR=X');const fx=fxQuote.price&&!fxQuote.stale?fxQuote.price:null;
 const snap=await dashboard(env),state=await marketState(env),docs=await annualDocumentIndex(env);
 const policy={...discovery,candidates,fx,fundamentalPolicy:FUNDAMENTAL_POLICY,fundamentalReviews:await fundamentalReviews(env),companyGates:companyGateIndex(candidates,snap.holdings),events:JSON.parse(state?.events_json||'{}'),documentPolicy:docs.enabled?DOCUMENT_POLICY:null,annualDocumentsAvailable:docs.available,annualDocuments:docs.reports};
 const ideas=(report.newStockIdeas||[]).map((i:any)=>{const c=candidates.find((c:any)=>c.ticker===i.ticker),check=fundamentalCheck(policy,i.ticker,c?.price,c?.metrics?.statementDate);return {...i,fundamentalStatus:check.status,decision:i.decision==='enter'&&!check.clear?'watch':i.decision,...(!check.clear?{thesis:check.reason,risk:check.reason}:{})};});
 return json({discovery:policy,ideas,holdingRecommendations:report.recommendations||[],reportAsOf:report.as_of});
}

export async function researchStatusHandler(request:Request,env:any){if(request.method!=='GET')return json({error:'Method not allowed'},405);return json(await researchStatus(env));}

export async function researchCampaignsHandler(request:Request,env:any){
 if(request.method==='GET')return json({campaigns:await campaignsStatus(env)});
 if(request.method!=='POST')return json({error:'Method not allowed'},405);if(!sameOrigin(request))return json({error:'Invalid request origin'},403);
 await body(request,5000);
 const [snap,discovery,reviews,documents]=await Promise.all([dashboard(env),storedDiscovery(env),fundamentalReviews(env),annualDocumentIndex(env)]);if(!snap.portfolios.some((p:any)=>p.complete&&p.cash>0))return json({error:'Verified available cash is required in at least one portfolio.'},400);if(!documents.available)return json({error:'The report library is offline.'},503);
 const id=await enableCampaign(env);await prepareCampaign(env,snap,discovery,reviews,documents.reports,{intent:'research-queue',campaignId:id});return json({ok:true,campaigns:await campaignsStatus(env),message:'Automatic research enabled. One shared queue serves every portfolio and market; the next scheduled review takes the next two companies.'});
}
