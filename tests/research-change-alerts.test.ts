import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {researchChangeAlerts,researchFailedMessage,deliverResearchAlerts,initResearchAlerts,companyState} from '../lib/research-change-alerts';
import {storedFundamental} from './fundamental-fixture.mjs';

const T='HERO.NS',at=new Date().toISOString();
const captured={fundamentalScope:[{ticker:T,currency:'INR',price:3000,statementPeriod:null}],investorNotes:{[T]:'Management guided 20% growth on the last call.'},discovery:{candidates:[]},holdings:[],events:{}};

// 1. A changed review reports before → after, the note, and never reads as an order.
{const before:any=storedFundamental(T,'INR',2500),after:any=storedFundamental(T,'INR',3500);before.decision='incomplete';before.gaps=['Valuation still needs source-backed analysis.'];after.gaps=[];
 const [a]=researchChangeAlerts('run1',captured,{[T]:before},[{...after,ticker:T}],'manual',at);
 assert.equal(a.id,'run1:'+T);assert.equal(a.ticker,T);
 assert.match(a.content,/^AI ANALYSIS DONE — HERO\.NS \(your request\)/);
 assert.match(a.content,/Verdict: /);assert.match(a.content,/Review: incomplete → supported/);
 assert.match(a.content,/Resolved \(1\): Valuation still needs/);
 assert.match(a.content,/Your note was given to the AI: “Management guided 20% growth/);
 assert.match(a.content,/No order placed\.$/);assert(a.content.length<=1900);}

// 2. A first review says so; a scheduled run is labelled; no note line without a note.
{const [a]=researchChangeAlerts('run2',{...captured,investorNotes:{}},{},[storedFundamental(T,'INR',3500)],'automatic',at);
 assert.match(a.content,/\(scheduled review\)/);assert.match(a.content,/\(first review\)/);assert.doesNotMatch(a.content,/Your note/);}

// 3. Unchanged numbers are marked unchanged rather than shown as a change.
{const r=storedFundamental(T,'INR',3500),[a]=researchChangeAlerts('run3',captured,{[T]:r},[r],'automatic',at);
 assert.match(a.content,/Verdict: .*\(unchanged\)/);}

// 4. A malformed review is skipped, never thrown into the research save.
{assert.deepEqual(researchChangeAlerts('run4',captured,{},[{ticker:'BAD',valuation:{baseValue:'x'}} as any,null as any],'manual',at).filter(a=>a.ticker==='BAD').length<=1,true);
 assert.equal(companyState(T,null,{},captured),null);}

// 5. Failure message is explicit that nothing changed.
assert.match(researchFailedMessage([T],'Timed out after 25 minutes',at),/DID NOT FINISH — HERO\.NS[\s\S]*previous review stays in place/);

// 6. Delivery: claim-then-send, 429 retries later, failure is not retried, disabled settings send nothing.
const sql=new DatabaseSync(':memory:');
const DB:any={prepare(s:string){const make=(args:any[]):any=>({bind(...a:any[]){return make(a)},async first(){return sql.prepare(s).get(...args)||null},async all(){return {results:sql.prepare(s).all(...args)}},async run(){const r=sql.prepare(s).run(...args);return {meta:{changes:r.changes}}}});return make([])},async batch(st:any[]){for(const s of st)await s.run();}};
await initResearchAlerts(DB);
const add=(id:string,expires=new Date(Date.now()+3600000).toISOString())=>sql.prepare("INSERT INTO research_change_alerts(id,run_id,ticker,content,status,created_at,expires_at) VALUES(?,?,?,?,'pending',?,?)").run(id,'r',T,'msg '+id,new Date().toISOString(),expires);
const status=(id:string)=>(sql.prepare('SELECT status FROM research_change_alerts WHERE id=?').get(id) as any).status;
const cfg={enabled:1,webhook:'enc',research_done:1};
add('a');add('old',new Date(Date.now()-1000).toISOString());
const sent:string[]=[];
await deliverResearchAlerts(DB,{...cfg,research_done:0},async c=>{sent.push(c);return new Response(null,{status:204});});
assert.equal(sent.length,0,'Turned off: nothing is sent');assert.equal(status('a'),'pending');
await deliverResearchAlerts(DB,cfg,async c=>{sent.push(c);return new Response(null,{status:204});});
assert.deepEqual(sent,['msg a']);assert.equal(status('a'),'delivered');assert.equal(status('old'),'expired');
await deliverResearchAlerts(DB,cfg,async c=>{sent.push(c);return new Response(null,{status:204});});
assert.equal(sent.length,1,'Delivered once only');
add('b');await deliverResearchAlerts(DB,cfg,async()=>new Response(null,{status:429,headers:{'Retry-After':'30'}}));
assert.equal(status('b'),'pending','Rate-limited messages wait and retry');
add('c');sql.prepare("UPDATE research_change_alerts SET next_attempt=NULL WHERE id='b'").run();
await deliverResearchAlerts(DB,cfg,async()=>{throw Error('network');});
assert.equal(status('b'),'failed');assert.equal(status('c'),'failed','Ambiguous failures are not resent');
console.log('PASS research change alerts');
