import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {analysisHandler,researchStatusHandler} from '/tmp/arthapalana-runner-api.mjs';
import {companyResearchPrompt} from '/tmp/arthapalana-company-prompt.mjs';
const sqlite=new DatabaseSync(':memory:');for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort().map(f=>'drizzle/'+f))sqlite.exec(readFileSync(file,'utf8'));
const DB={prepare(sql){const make=args=>({bind(...bound){return make(bound)},async first(){return sqlite.prepare(sql).get(...args)||null},async all(){return {results:sqlite.prepare(sql).all(...args)}},async run(){const r=sqlite.prepare(sql).run(...args);return {meta:{changes:r.changes}}}});return make([])},async batch(statements){sqlite.exec('BEGIN');try{const r=[];for(const s of statements)r.push(await s.run());sqlite.exec('COMMIT');return r}catch(e){sqlite.exec('ROLLBACK');throw e}}};
const env={DB,RUNNER_SHARED_SECRET:'test-secret',NOCODB_TOKEN:'noco',CF_ACCESS_CLIENT_ID:'id',CF_ACCESS_CLIENT_SECRET:'secret'};
const post=data=>analysisHandler(new Request('https://test.site/api/analysis',{method:'POST',headers:{Origin:'https://test.site','Content-Type':'application/json'},body:JSON.stringify(data)}),env).then(r=>r.json().then(body=>({status:r.status,body})));

// Free slot: the note travels with the job.
let r=await post({ticker:'AAA.NS',note:'  Watch receivables growth.  ',queueIfBusy:true});
assert.equal(r.status,200);assert.match(r.body.message,/Research queued/);
const job=sqlite.prepare("SELECT status,focus_ticker,input_json FROM research_jobs WHERE id='current'").get();
assert.equal(job.status,'queued');assert.equal(job.focus_ticker,'AAA.NS');
assert.deepEqual(JSON.parse(job.input_json).investorNotes,{'AAA.NS':'Watch receivables growth.'});

// Busy slot: requests wait instead of being dropped; re-queuing a ticker replaces its note.
r=await post({ticker:'BBB.NS',note:'first',queueIfBusy:true});assert.equal(r.body.waiting,true);assert.equal(r.body.position,1);
r=await post({ticker:'CCC.NS',queueIfBusy:true});assert.equal(r.body.position,2);
r=await post({ticker:'BBB.NS',note:'second',queueIfBusy:true});assert.equal(r.body.position,2);
const status=await (await researchStatusHandler(new Request('https://test.site/api/research/status'),env)).json();
assert.deepEqual(status.pendingRequests.map(p=>p.ticker),['CCC.NS','BBB.NS']);
assert.equal(sqlite.prepare("SELECT note FROM research_requests WHERE ticker='BBB.NS' AND status='pending'").get().note,'second');

// Without queueIfBusy the old behaviour stands; cancellation removes a waiting request.
r=await post({ticker:'DDD.NS'});assert.equal(r.body.waiting,undefined);
r=await post({ticker:'CCC.NS',cancelQueued:true});assert.deepEqual(r.body.pendingRequests.map(p=>p.ticker),['BBB.NS']);
assert.equal((await post({note:'no ticker'})).status,400);

// Prompt: only scoped notes are included, framed as hypotheses.
const prompt=companyResearchPrompt({asOf:'x',fundamentalScope:[{ticker:'AAA.NS'}],holdings:[],investorNotes:{'AAA.NS':'Watch receivables growth.','ZZZ.NS':'out of scope'}});
assert.match(prompt,/INVESTOR NOTES/);assert.match(prompt,/Watch receivables growth/);assert.doesNotMatch(prompt,/out of scope/);
console.log('PASS: AI analysis notes reach the job and prompt; busy requests wait in order, dedupe and cancel');
