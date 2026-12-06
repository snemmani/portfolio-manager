import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {newsReviewDue,newsReviewScope,validateNewsReviews,newsVerdict,newsAlertWanted,newsAlertMessage,investorExitNotes,primaryEventUrl,newsReviewPrompt,NEWS_REVIEW_POLICY} from '../lib/news-review';
import {completeNewsReview,initNewsReviews,storedNewsReviews} from '../lib/news-review-store';
import {attachNews} from '../lib/trade-store';
import {sellSuggestion} from '../lib/sell-suggestions';
import {initResearchAlerts} from '../lib/research-change-alerts';

// 1. Schedule: weekdays after 16:00 IST, once per IST day.
const ist=(s:string)=>Date.parse(s+'+05:30');
assert.equal(newsReviewDue(ist('2026-12-03T15:59:00'),null),false,'Not before the close');
assert.equal(newsReviewDue(ist('2026-12-03T16:05:00'),null),true);
assert.equal(newsReviewDue(ist('2026-12-03T21:00:00'),'2026-12-03'),false,'Once a day');
assert.equal(newsReviewDue(ist('2026-12-04T16:30:00'),'2026-12-03'),true);
assert.equal(newsReviewDue(ist('2026-12-05T17:00:00'),null),false,'Not on Saturday');

// 2. Scope: held names with new headlines or an open thesis flag; locked holdings excluded; own exit notes kept, boilerplate dropped.
const now=ist('2026-12-03T16:30:00'),recent=new Date(now-86400000).toISOString(),old=new Date(now-20*86400000).toISOString();
const h=(ticker:string,extra:any={})=>({ticker,portfolio:'Sumedha',shares:10,price:100,avg:50,value:1000,weight:6,currency:'INR',role:'Satellite',action:'Hold',reasons:[],notes:[],...extra});
const snap={holdings:[
 h('NEWS.NS',{notes:[{note:'Bought 10 shares · Role: Satellite'},{note:'Exit if margin falls below 16% · Role: Core'}],role:'Core'}),
 h('NEWS.NS',{portfolio:'Other',weight:3}),
 h('QUIET.NS'),h('OLD.NS'),
 h('FLAG.NS',{action:'Thesis review',reasons:['Latest annual evidence (2026): …','Operating cash flow is below 60% of reported earnings.']}),
 h('ESPP.NS',{nonDiscretionary:true}),
]};
const events={'NEWS.NS':{headlines:[{title:'NEWS wins order',publishedAt:recent},{title:'Future',publishedAt:new Date(now+86400000*3).toISOString()}]},'OLD.NS':{headlines:[{title:'Stale story',publishedAt:old}]},'ESPP.NS':{headlines:[{title:'ESPP news',publishedAt:recent}]}};
const reviews={'NEWS.NS':{thesis:'Order book compounding.',breakConditions:['Order inflow falls two years running.'],decision:'supported'}};
const scope=newsReviewScope(snap,events,reviews,{},now);
assert.deepEqual(scope.map(s=>s.ticker).sort(),['FLAG.NS','NEWS.NS']);
const news=scope.find(s=>s.ticker==='NEWS.NS')!;
assert.equal(news.role,'Core');assert.equal(news.positions.length,2);assert.equal(news.headlines.length,1,'Future-dated headlines are ignored');
assert.deepEqual(news.investorExitNotes,['Exit if margin falls below 16%']);assert.deepEqual(news.breakConditions,['Order inflow falls two years running.']);
assert.deepEqual(scope.find(s=>s.ticker==='FLAG.NS')!.thesisFlags,['Operating cash flow is below 60% of reported earnings.']);
assert.deepEqual(investorExitNotes([{note:'Sold 5 shares'},{note:'Trim if SUV share drops 200 bps'}]),['Trim if SUV share drops 200 bps']);
// Already seen headlines and a recently reviewed flag are not re-sent.
const seen={'NEWS.NS':{fingerprint:news.fingerprint,headlineTitles:['NEWS wins order'],reviewedAt:new Date(now-86400000).toISOString()},'FLAG.NS':{reviewedAt:new Date(now-86400000).toISOString()}};
assert.equal(newsReviewScope(snap,events,reviews,seen,now).length,0);
assert.match(newsReviewPrompt({asOf:'x',newsScope:scope}),/capital-preservation/);

// 3. Validation: exits need a confirmed capital-preservation event backed by an exchange/regulator filing.
assert(primaryEventUrl('https://www.bseindia.com/xml-data/corpfiling/x.pdf'));assert(!primaryEventUrl('https://economictimes.com/x'));assert(!primaryEventUrl('http://nseindia.com/x'));assert(!primaryEventUrl('https://nseindia.com.evil.io/x'));
const at=new Date(now).toISOString(),snapshot={newsScope:scope};
const raw=(ticker:string,action:string,event:any)=>({ticker,stance:'negative',thesisStatus:'broken',action,summary:'Auditor resigned citing concerns.',reasons:['Meets an investor exit note.'],headlines:[{title:'NEWS wins order',impact:'negative'},{title:'Invented',impact:'negative'}],event});
let out=validateNewsReviews({news_reviews:[raw('NEWS.NS','exit-review',{category:'capital-preservation',type:'auditor resignation',confirmed:true,sourceUrl:'https://news.example.com/x'}),raw('UNKNOWN.NS','exit-review',{})]},snapshot,at);
assert.equal(out.length,1,'Unscoped tickers are dropped');assert.equal(out[0].action,'thesis-review','Unconfirmed exit is downgraded');assert.match(out[0].reasons.join(' '),/not yet confirmed/);
assert.deepEqual(out[0].headlines.map((x:any)=>x.title),['NEWS wins order'],'Invented headlines are dropped');
out=validateNewsReviews({news_reviews:[raw('NEWS.NS','exit-review',{category:'capital-preservation',type:'auditor resignation',confirmed:true,sourceUrl:'https://www.nseindia.com/corporate/x.pdf'})]},snapshot,at);
assert.equal(out[0].action,'exit-review');assert.equal(out[0].policy,NEWS_REVIEW_POLICY);
assert.equal(validateNewsReviews({news_reviews:[{...raw('NEWS.NS','exit-review',{category:'possible-break',confirmed:true,sourceUrl:'https://www.nseindia.com/x'})}]},snapshot,at)[0].action,'thesis-review','A possible break is never an exit');

// 4. Verdicts expire, and only a confirmed exit turns a holding into an Exit review.
const v=newsVerdict(out[0],now);assert(v?.exit);assert.equal(newsVerdict(out[0],now+6*86400000)!.action,'keep','Old verdicts do not keep proposing a sale');
const held:any={holdings:[h('NEWS.NS',{action:'Hold'}),h('ESPP.NS',{nonDiscretionary:true,action:'Locked'}),h('FLAG.NS',{action:'Hold'})]};
attachNews(held,{'NEWS.NS':out[0],'ESPP.NS':out[0],'FLAG.NS':{...out[0],ticker:'FLAG.NS',action:'thesis-review'}},now);
assert.equal(held.holdings[0].action,'Exit review');assert.equal(held.holdings[0].baseAction,'Hold');assert.match(held.holdings[0].reasons[0],/Capital preservation/);
assert.equal(held.holdings[1].action,'Locked','Employer plan holdings are never sold');
assert.equal(held.holdings[2].action,'Thesis review');

// 5. Alerts: actionable verdicts and stance changes only.
assert(newsAlertWanted({action:'thesis-review',stance:'negative'},null));
assert(!newsAlertWanted({action:'keep',stance:'neutral'},{stance:'positive'}));
assert(newsAlertWanted({action:'keep',stance:'positive'},{stance:'negative'}));
assert(!newsAlertWanted({action:'keep',stance:'positive'},null));
const msg=newsAlertMessage(out[0],null,news.positions);assert.match(msg,/^NEWS REVIEW — NEWS\.NS · EXIT REVIEW/);assert.match(msg,/Filing: https:\/\/www\.nseindia\.com/);assert.match(msg,/No order placed\.$/);assert(msg.length<=1900);

// 6. Completion: saves reviews, queues a full review once, writes outbox rows; a quiet day sends one summary.
const sql=new DatabaseSync(':memory:');
const DB:any={prepare(s:string){const make=(args:any[]):any=>({bind(...a:any[]){return make(a)},async first(){return sql.prepare(s).get(...args)||null},async all(){return {results:sql.prepare(s).all(...args)}},async run(){const r=sql.prepare(s).run(...args);return {meta:{changes:r.changes}}}});return make([])},async batch(st:any[]){for(const s of st)await s.run();}};
sql.exec("CREATE TABLE research_requests(id TEXT PRIMARY KEY,ticker TEXT,note TEXT,status TEXT,created_at TEXT)");
await initNewsReviews(DB);await initResearchAlerts(DB);
const job={run_id:'run-n1',input_json:JSON.stringify({kind:'news-review',newsScope:scope})};
let done=await completeNewsReview({DB},job,{news_reviews:[raw('NEWS.NS','thesis-review',{category:'possible-break',type:'',confirmed:false,sourceUrl:''}),{...raw('FLAG.NS','keep',{category:'none',type:'',confirmed:false,sourceUrl:''}),stance:'neutral',thesisStatus:'intact'}]},at);
await DB.batch(done.statements);
assert.equal(Object.keys(await storedNewsReviews(DB)).length,2);
assert.equal((sql.prepare("SELECT count(*) n FROM research_requests WHERE ticker='NEWS.NS'").get() as any).n,1);
assert.deepEqual(sql.prepare('SELECT id FROM research_change_alerts').all().map((r:any)=>r.id),['run-n1:news:NEWS.NS']);
done=await completeNewsReview({DB},{...job,run_id:'run-n2'},{news_reviews:[raw('NEWS.NS','thesis-review',{category:'none',type:'',confirmed:false,sourceUrl:''})]},at);await DB.batch(done.statements);
assert.equal((sql.prepare("SELECT count(*) n FROM research_requests WHERE ticker='NEWS.NS'").get() as any).n,1,'A pending review is not duplicated');
done=await completeNewsReview({DB},{...job,run_id:'run-n3'},{news_reviews:[{...raw('FLAG.NS','keep',{category:'none',type:'',confirmed:false,sourceUrl:''}),stance:'neutral',thesisStatus:'intact'}]},at);await DB.batch(done.statements);
assert.match((sql.prepare("SELECT content FROM research_change_alerts WHERE id='run-n3:news:summary'").get() as any).content,/1 holdings checked · no thesis broken/);

// 7. Sell suggestions: only reviewable sells reach Discord, keyed by trigger so each fires once.
const d=(kind:string,extra:any={})=>({saleAssessment:{kind,reviewable:true,justified:false,reasons:['Overheated, then the uptrend broke.'],checks:['Approve this assessment.']},plan:{quantity:5,limit:220},technical:{price:226,currency:'INR',profitLock:{breakOn:'2026-12-01'},sessionDate:'2026-12-03'},...extra});
const sat={...h('SAT.NS'),profitReview:{gainPct:126,tranche:1,keepShares:5}};
const s=sellSuggestion(sat,d('profit'))!;assert.equal(s.id,'sell:Sumedha:SAT.NS:profit:2026-12-01:1');assert.match(s.content,/^SATELLITE PROFIT LOCK — SAT\.NS/);assert.match(s.content,/sell 5 shares near ₹220/);assert.match(s.content,/no order placed\.$/);
assert.equal(sellSuggestion(sat,{...d('profit'),saleAssessment:{kind:'profit',reviewable:false,justified:false,reasons:[],checks:[]}}),null);
assert.equal(sellSuggestion(sat,d('manual')),null,'A user-selected exit scenario is not a suggestion');
assert.match(sellSuggestion({...sat,newsReview:{reviewedAt:at}},d('thesis'))!.content,/^EXIT REVIEW/);
console.log('PASS news review: schedule, scope, exit confirmation rule, expiry, holding override, alerts, completion and sell suggestions.');
