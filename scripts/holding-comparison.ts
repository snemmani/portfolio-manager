import {readFileSync} from 'node:fs';
import {compareHoldings, SHADOW_REFERENCE} from '../lib/holding-comparison';

// Bundle with esbuild --bundle --platform=node --format=esm, then pass a local
// JSON file with {snapshot, review} from the portfolio and holding-review GETs.
// This script never connects to the app or reaches any provider.
const file=process.argv[2];
if(!file)throw Error('Specify a local portfolio and company review capture.');
const {snapshot,review}=JSON.parse(readFileSync(file,'utf8'));
const base=compareHoldings(snapshot,review);
const sensitivity=[.06,.08,.10].map(indexPriceGrowth=>{
 const result=indexPriceGrowth===.08?base:compareHoldings(snapshot,review,{...SHADOW_REFERENCE,indexPriceGrowth});
 return {indexPriceGrowth,reference:result.reference,eligible:result.positions.filter(p=>p.shadow.eligible).length,additions:result.shadow.reduce((n,p)=>n+p.allocations.length,0),cashLeft:result.shadow.reduce((n,p)=>n+p.cashLeft,0)};
});
process.stdout.write(JSON.stringify({...base,sensitivity},null,2)+'\n');
