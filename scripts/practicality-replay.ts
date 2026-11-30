import {existsSync,readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {compareScreen} from '../lib/screen-comparison';
import {withHoldingSteps} from '../lib/holding-steps';
import {compactReviewFrame,compactSnapshot} from '../lib/review-values';

// Replay three private GET captures: /api/portfolio, /api/discovery and /api/analysis?holdings=1.
// This process reads local files and emits aggregate statistics only.
const folder=process.argv[2];
if(!folder)throw Error('Pass the folder containing snapshot.json, screen.json and review.json.');
const read=(name:string)=>JSON.parse(readFileSync(`${folder}/${name}.json`,'utf8'));
const snapshot=read('snapshot'),screen=read('screen'),review=read('review');
const replay=compareScreen(snapshot,screen,review),eligible=replay.screened.filter(c=>c.screenStatus==='eligible');
const tally=(keys:string[])=>keys.reduce<Record<string,number>>((counts,key)=>({...counts,[key]:(counts[key]||0)+1}),{});
const size=(value:any)=>gzipSync(JSON.stringify(value)).length;
const savedReport=existsSync(`${folder}/full-report.json`)?read('full-report').report:null;
const report=savedReport?{as_of:savedReport.as_of,recommendations_json:JSON.stringify(savedReport.recommendations),new_stock_ideas_json:JSON.stringify(savedReport.newStockIdeas)}:null;
const {monitor,technicalPlans,holdingRecommendations,reportAsOf,...live}=screen;
const frame={snap:compactSnapshot(snapshot),live,report,rulesBased:screen.rulesBased};
const oldSnap={...frame.snap,portfolios:snapshot.portfolios,reentries:snapshot.reentries};
const oldFrame={...frame,snap:oldSnap,live:{...live,discovery:{...screen.discovery,candidates:screen.discovery.candidates.filter((c:any)=>c.status==='eligible')}}};
const clock=Date.now;
try{
 Date.now=()=>Date.parse(snapshot.asOf);
 console.log(JSON.stringify({
  at:replay.asOf,monitor:screen.monitor,unowned:replay.screened.length,eligible:eligible.length,
  quoteFresh:eligible.filter(c=>c.quoteFresh).length,screenFresh:eligible.filter(c=>c.screenFresh).length,
  savedForecasts:eligible.filter(c=>c.savedProjection).length,
  investmentChecks:tally(eligible.map(c=>c.current.status)),eventChecks:tally(eligible.map(c=>c.eventStatus)),
  holdingDecisions:tally(withHoldingSteps(snapshot,review).holdings.map((h:any)=>h.decision.label)),
  availableCash:replay.current.reduce((n,p)=>n+p.starting,0),
  proposedCash:replay.current.reduce((n,p)=>n+p.spend,0),shadowCash:replay.shadow.reduce((n,p)=>n+p.spend,0),
  gzipBytes:{previousSnapshot:size(oldSnap),previousContext:size(oldFrame),compactSnapshot:size(frame.snap),compactContext:size(compactReviewFrame(frame))},
 },null,2));
}finally{Date.now=clock;}
