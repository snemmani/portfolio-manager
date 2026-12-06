import assert from 'node:assert/strict';
import {build} from '../node_modules/esbuild/lib/main.js';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
const dir=await mkdtemp(join(tmpdir(),'arthapalana-ceiling-ui-'));
try{const file=join(dir,'render.cjs');await build({entryPoints:['tests/ceiling-ui-entry.tsx'],bundle:true,platform:'node',format:'cjs',outfile:file});// The formula valuation is advisory (CODE_MODEL_ROLE): its lower 3,096.21 return entry no longer caps the price; the researched maximum entry 4,400 binds.
const views=createRequire(import.meta.url)(file).renderCases();
for(const [name,html] of Object.entries(views)){assert(html.includes('4,400'),name+' must display the enforced ceiling');assert(!html.includes('3,096'),name+' must not enforce the advisory formula value');}
assert(views.watch.includes('ceiling'));assert.match(views.watch,/Enforced buy ceiling[\s\S]*?4,400/);assert(views.research.includes('Enforced buy ceiling'));assert(views.band.includes('Maximum buy price'));
console.log('PASS: watch planning, investment details and valuation band render the researched ceiling; the advisory formula value is not enforced.');
}finally{await rm(dir,{recursive:true,force:true})}
