import {readFileSync} from 'node:fs';
import {compareScreen, US_SHADOW_REFERENCE} from '../lib/screen-comparison';
import {SHADOW_REFERENCE} from '../lib/holding-comparison';

// Accept the three saved GET responses in the private capture directory.
// Bundle with esbuild. This comparison does not call live services.
const folder=process.argv[2];
if(!folder)throw Error('Specify the directory containing snapshot.json, screen.json and review.json.');
const read=(n:string)=>JSON.parse(readFileSync(`${folder}/${n}.json`,'utf8'));
const snapshot=read('snapshot'),screen=read('screen'),review=read('review');
const main=compareScreen(snapshot,screen,review);
const sensitivity=[.06,.08,.10].map(indexPriceGrowth=>{
 const result=indexPriceGrowth===.08?main:compareScreen(snapshot,screen,review,{INR:{...SHADOW_REFERENCE,indexPriceGrowth},USD:{...US_SHADOW_REFERENCE,indexPriceGrowth}});
 return {indexPriceGrowth,benchmarks:result.benchmarks,eligible:result.screened.filter(c=>c.shadow.eligiblePortfolios.length).length,spent:result.shadow.reduce((sum,p)=>sum+p.spend,0)};
});
process.stdout.write(JSON.stringify({...main,sensitivity},null,2)+'\n');
