import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {ClaudeThread,claudeTool,researchEnvironment,researchSettings,verifyAuthentication} from '../runner/claude.mjs';
import {runResearchTurn} from '../runner/research-turn.mjs';
assert.deepEqual(researchEnvironment({HOME:'/safe',PATH:'/bin',ANTHROPIC_API_KEY:'secret',CLAUDE_CODE_OAUTH_TOKEN:'secret',ANTHROPIC_BASE_URL:'other',CLAUDE_CODE_USE_BEDROCK:'1',OPENAI_API_KEY:'secret',NODE_OPTIONS:'--import=bad'}),{HOME:'/safe',PATH:'/bin'});
for(const name of ['Bash','Read','Edit','Agent','Task','Skill','ToolSearch','mcp__other__read','mcp__annual_reports__delete'])assert.throws(()=>claudeTool(name,{allowReports:true}),/outside/);
assert.deepEqual(claudeTool('WebSearch'),{type:'web_search'});assert.equal(claudeTool('StructuredOutput'),null);
assert.throws(()=>claudeTool('WebSearch',{documentOnly:true}),/outside/);assert.throws(()=>claudeTool('mcp__annual_reports__read_public_document',{allowReports:true,documentOnly:true}),/outside/);
assert(!researchSettings({allowReports:true,documentOnly:true}).permissions.allow.includes('WebSearch'));
const root=await mkdtemp(join(tmpdir(),'arthapalana-claude-')),auth=join(root,'auth'),sessions=join(root,'sessions');await mkdir(auth);
const credentials={claudeAiOauth:{accessToken:'synthetic',refreshToken:'synthetic-refresh',scopes:['user:inference'],subscriptionType:'pro'}};
await writeFile(join(auth,'.credentials.json'),JSON.stringify(credentials),{mode:0o600});await writeFile(join(auth,'.claude.json'),JSON.stringify({oauthAccount:{hasExtraUsageEnabled:false}}),{mode:0o600});assert.equal(verifyAuthentication(auth),'claude-code');
try{
 const success={type:'result',subtype:'success',is_error:false,structured_output:{ok:true},usage:{input_tokens:2,output_tokens:1}};
 const request=(name,id='t1')=>({type:'assistant',message:{content:[{type:'tool_use',name,id,input:{}}]}}),response=(id='t1',is_error=false)=>({type:'user',message:{content:[{type:'tool_result',tool_use_id:id,is_error,content:'synthetic evidence'}]}});
 let counter=0;
 async function run(events,{code=0,wait=false,abort=false,documentOnly=false,reports,missingBinary=false}={}){
  const script=join(root,'fake-'+counter+++'.mjs');await writeFile(script,`let prompt='';for await(const b of process.stdin)prompt+=b;if(prompt!=='Synthetic research prompt')process.exit(7);for(const e of ${JSON.stringify(events)})process.stdout.write((typeof e==='string'?e:JSON.stringify(e))+'\\n');${wait?'setInterval(()=>{},1000);':'process.exitCode='+code+';'}`);
  const spawnProcess=(binary,args,options)=>{
   assert.equal(binary,'synthetic-claude');assert(!args.includes('--dangerously-skip-permissions'));assert(!args.includes('--bare'));assert(!args.includes('Synthetic research prompt'));
   assert(args.includes('--strict-mcp-config'));assert(args.includes('--no-session-persistence'));assert(args.includes('--setting-sources'));assert(!options.env.ANTHROPIC_API_KEY);assert(!options.env.CLAUDE_CODE_OAUTH_TOKEN);assert(options.env.HOME.startsWith(sessions));
   return spawn(missingBinary?join(root,'not-installed'):process.execPath,missingBinary?[]:[script],options);
  };
  const thread=new ClaudeThread({binary:'synthetic-claude',authRoot:auth,sessionRoot:sessions,spawnProcess,documentOnly,reports});const controller=new AbortController();if(abort)setTimeout(()=>controller.abort(),80);
  try{return {thread,result:await runResearchTurn(thread,'Synthetic research prompt',{outputSchema:{type:'object',properties:{ok:{type:'boolean'}}},signal:controller.signal},{allowReports:!!reports})};}
  finally{assert.equal((await readdir(sessions)).length,0,'Raw sessions removed after success, failure and cancellation');}
 }
 const normal=await run([{type:'system',subtype:'init',session_id:'synthetic-id',model:'claude-test',apiKeySource:'none'},request('WebSearch'),response(),response(),success]);assert.equal(normal.result.webSearches,1,'Duplicate tool results are not counted twice');assert.equal(normal.result.finalResponse,'{"ok":true}');assert.equal(normal.thread.modelUsed,'claude-test');assert.equal(normal.thread.id,'synthetic-id');
 const reports={manifest:[{id:'scoped'}],sessionFile:'/synthetic/scoped.json'};
 const docs=await run([request('mcp__annual_reports__read_report_pages'),response(),success],{reports,documentOnly:true});assert.equal(docs.result.documentReads,1);
 const denied=await run([request('WebSearch'),response('t1',true),success]);assert.equal(denied.result.webSearches,0,'Failed searches cannot satisfy the public evidence requirement');
 const fetched=await run([request('WebFetch'),response(),response(),success]);assert.equal(fetched.result.publicLookups,1);assert.equal(fetched.result.webSearches,0);
 const failedFetch=await run([request('WebFetch'),response('t1',true),success]);assert.equal(failedFetch.result.publicLookups,0,'Failed direct retrieval cannot satisfy the public evidence requirement');
 for(const events of [[request('Bash')],[{type:'system',subtype:'init',apiKeySource:'env'}],[{...success,permission_denials:[{tool_name:'Read'}]}],[{...success,structured_output:null}],['not-json'],[success,success],[{type:'result',subtype:'error_during_execution',is_error:true,errors:['Usage limit reached']}],[]])await assert.rejects(run(events));
 await assert.rejects(run([request('WebSearch')],{documentOnly:true}),/outside/);
 await assert.rejects(run([success],{code:1}),/exited/);await assert.rejects(run([],{wait:true,abort:true}),/cancelled/);await assert.rejects(run([],{missingBinary:true}),/could not start/);
 await writeFile(join(auth,'.claude.json'),JSON.stringify({oauthAccount:{hasExtraUsageEnabled:true}}));assert.throws(()=>verifyAuthentication(auth),/extra usage/);
 await writeFile(join(auth,'.claude.json'),JSON.stringify({oauthAccount:{hasExtraUsageEnabled:false}}));await writeFile(join(auth,'.credentials.json'),JSON.stringify({apiKey:'forbidden'}));assert.throws(()=>verifyAuthentication(auth),/refused/);
 console.log('PASS: Claude subscription-only auth, API environment isolation, no inherited hooks/tools, web and scoped report progress, model provenance, malformed/failed/quota output, tool denials, process failures, cancellation and session cleanup. No AI calls.');
}finally{await rm(root,{recursive:true,force:true});}
