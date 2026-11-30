// Run against decision-browser-entry.tsx on localhost:58928 with a Firefox BiDi endpoint.
// All API responses are synthetic; the fixture rejects every write.
import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';
const socket=new WebSocket(`ws://127.0.0.1:${process.env.BROWSER_PORT||9259}/session`);await new Promise((r,j)=>{socket.onopen=r;socket.onerror=j});let id=0;const pending=new Map();const call=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});socket.send(JSON.stringify({id:n,method,params}));setTimeout(()=>{if(pending.has(n)){pending.delete(n);reject(Error('Browser timeout: '+method))}},45000).unref()});socket.onmessage=e=>{const d=JSON.parse(e.data);if(d.id&&pending.has(d.id)){const p=pending.get(d.id);pending.delete(d.id);d.type==='error'?p.reject(Error(d.error+': '+d.message)):p.resolve(d.result)}};


try{await call('session.end')}catch{}
await call('session.new',{capabilities:{alwaysMatch:{acceptInsecureCerts:true}}});const {context}=await call('browsingContext.create',{type:'tab'});const evaluate=async(expression)=>{const r=await call('script.evaluate',{expression,target:{context},awaitPromise:true});if(r.type==='exception')throw Error(JSON.stringify(r.exceptionDetails));return r.result;};const value=async expression=>JSON.parse((await evaluate('JSON.stringify('+expression+')')).value);

const pause=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async(expr)=>{for(let i=0;i<60;i++){if(await value(expr))return;await pause(200)}throw Error('Not rendered: '+expr)};
const click=async(text,selector='button')=>evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(e=>e.textContent.trim().startsWith(${JSON.stringify(text)})).click()`);
try{
await call('browsingContext.setViewport',{context,viewport:{width:1440,height:1100},devicePixelRatio:1});
await call('browsingContext.navigate',{context,url:'http://127.0.0.1:58928/',wait:'complete'});
await wait(`document.body.innerText.includes('Review profit-taking')`);
assert((await value('document.body.innerText')).includes('What needs my attention?'));
assert(!(await value('document.body.innerText')).includes('Gates pass'));
await click('Holdings','nav a');
await wait(`document.body.textContent.includes('Your holdings')`);
await wait(`document.body.innerText.includes('Wait for a lower price')`);
for(const label of ['Review profit-taking','Wait for a lower price','Consider buying','Locked'])assert((await value('document.body.innerText')).includes(label),label);
await evaluate(`Array.from(document.querySelectorAll('tbody tr')).find(e=>e.innerText.includes('WAIT')).click()`);
await wait(`!!document.querySelector('[role="dialog"]')`);
let drawer=await value(`document.querySelector('[role="dialog"]').innerText`);
assert(drawer.includes('Wait for a lower price'));assert(drawer.includes('Maximum buy price: ₹150.00'));assert(drawer.includes('Expected annual return'));assert(!drawer.includes('Proposal: trim'));
// A completed metadata refresh must update an already-open drawer and the grid together.
await evaluate(`window.__mode='missing';document.dispatchEvent(new Event('visibilitychange'))`);
await wait(`document.querySelector('[role="dialog"]').innerText.includes('Research needed')`);
assert(!(await value(`document.querySelector('[role="dialog"]').innerText`)).includes('Maximum buy price: ₹150.00'));
await evaluate(`window.__mode='offline';document.dispatchEvent(new Event('visibilitychange'))`);
await wait(`document.querySelector('[role="dialog"]').innerText.includes('Updating decision')`);
assert((await value('document.body.innerText')).includes('Review profit-taking'),'Research outage must not hide a sale review');
await evaluate(`window.__mode='closed';document.dispatchEvent(new Event('visibilitychange'))`);
await wait(`!document.querySelector('[role="dialog"]')`);
await evaluate(`window.__mode='ready';document.dispatchEvent(new Event('visibilitychange'))`);
await wait(`document.body.innerText.includes('Wait for a lower price')`);
await click('Decisions','nav a');
await wait(`!!document.querySelector('article')`);
let card=await value(`document.querySelector('article').innerText`);assert(card.includes('TANLA'));assert(card.includes('26.0%'));assert(card.includes('17 Nov 2099'));assert(card.includes('waiting period after your last sale'));
await click('Check order');await wait(`!!document.querySelector('[aria-label="Price-plan scenario"]')`);
assert.equal(await value(`document.querySelector('[aria-label="Price-plan scenario"]').value`),'profit');
assert((await value(`document.querySelector('[role="dialog"]').innerText`)).includes('Review profit-taking'));
await evaluate(`document.querySelector('[aria-label="Close price plan"]').click()`);
// Every core view must fit narrow and wide screens in both themes.
for(const path of ['/','/holdings','/recommendations','/deploy-cash?portfolio=Test']){
 await call('browsingContext.navigate',{context,url:'http://127.0.0.1:58928'+path,wait:'complete'});await pause(700);
 if(path.startsWith('/deploy')){
  await wait(`document.body.textContent.includes('Proposed spend')`);
  assert(!(await value('document.body.innerText')).includes('BUY-ONLY'));
  assert(!await value(`Array.from(document.querySelectorAll('details')).find(d=>d.querySelector('summary')?.textContent==='Explore stocks and research').open`));
  await wait(`Array.from(document.querySelectorAll('article')).some(a=>a.innerText.includes('NEW61')&&a.innerText.includes('₹103.64')&&a.innerText.includes('50 shares'))`);
  assert((await value('document.body.innerText')).includes('What are we waiting for?'));
  await click('NEW00 · Wait for a lower price');
  await wait(`!!document.querySelector('tr[aria-expanded="true"]')`);
  await click('Price & shares');
  await wait(`!!document.querySelector('[role="dialog"]')?.innerText.toLowerCase().includes('maximum buy price')`);
  const pricing=await value(`document.querySelector('[role="dialog"]').innerText`);
  assert(pricing.includes('₹150.00'));assert(!pricing.includes('Copy limit-order draft'));
  await evaluate(`document.querySelector('[aria-label="Close price plan"]').click()`);
  await evaluate(`const search=document.querySelector('input[placeholder="Ticker, name, sector…"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(search,'');search.dispatchEvent(new Event('input',{bubbles:true}))`);
  await evaluate(`document.querySelector('tr[aria-expanded="true"]')?.click()`);
  await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.innerText.startsWith('Reviewed')).click()`);
  await wait(`document.querySelectorAll('tbody tr').length===50`);
  await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.innerText.startsWith('Show 12 more')).click()`);
  assert.equal(await value('document.querySelectorAll("tbody tr").length'),62);
  assert(await value(`Array.from(document.querySelectorAll('tbody tr')).some(row=>row.innerText.includes('Wait for a lower price'))`));
 }
 for(const theme of ['light','dark'])for(const width of [1440,768,390,320]){
  await call('browsingContext.setViewport',{context,viewport:{width,height:1100},devicePixelRatio:1});
  await evaluate(`document.documentElement.dataset.theme='${theme}'`);
  const layout=await value('({width:innerWidth,scroll:document.documentElement.scrollWidth})');assert(layout.scroll<=layout.width+1,JSON.stringify({path,theme,...layout}));
 }
 assert(!(await value('document.body.innerText')).includes('Something went wrong'),path);
 assert(!(await value('window.__requests')).some(r=>r.method!=='GET'));
 console.log('PASS browser:',path);
}
await call('browsingContext.setViewport',{context,viewport:{width:1440,height:1100},devicePixelRatio:1});
await call('browsingContext.navigate',{context,url:'http://127.0.0.1:58928/deploy-cash?portfolio=Test',wait:'complete'});
await wait(`document.body.innerText.includes('What are we waiting for?')`);
const shot=await call('browsingContext.captureScreenshot',{context,format:{type:'image/png'}});writeFileSync('/tmp/arthapalana-practicality-cash.png',Buffer.from(shot.data,'base64'));
console.log('PASS: shared decisions, open-drawer refresh, service outage, profit intent, matching order/cash limits, 62 reviewed candidates across pagination, 32 viewport/theme combinations and no writes.');
}catch(e){console.log('FAIL_BODY',await value('document.body.innerText'));throw e;}finally{try{await call('session.end')}catch{}socket.close()}
