/** Sector exposure measured the way the buy caps measure it: as a share of portfolio value including cash. */
import {RULES} from './engine';

export type CapState='ok'|'near'|'over';
export type ExposureRow={sector:string;value:number;pct:number;cap:number|null;state:CapState};
export type CapCheck={key:'financials'|'cyclical'|'commodity';label:string;pct:number;cap:number;state:CapState};

/** Within this many percentage points of a cap counts as near it. */
export const NEAR_CAP=2;

const SECTOR_CAPS:Record<string,number>={Financials:RULES.financials,Commodities:RULES.commodity};

export function capState(pct:number,cap:number|null):CapState{
 if(cap===null||!Number.isFinite(pct))return 'ok';
 return pct>cap?'over':pct>=cap-NEAR_CAP?'near':'ok';
}

const share=(value:number,total:number)=>total>0?value/total*100:0;

/** Rows per sector (largest first) plus a cash row, all as % of `total` (equities + cash). */
export function sectorExposure(holdings:any[],total:number,cash:number):ExposureRow[]{
 const map:Record<string,number>={};
 for(const h of holdings){const v=Number(h?.value);if(Number.isFinite(v)&&v>0)map[h.sector||'Unclassified']=(map[h.sector||'Unclassified']||0)+v;}
 const rows:ExposureRow[]=Object.entries(map).sort((a,b)=>b[1]-a[1]).map(([sector,value])=>{const pct=share(value,total),cap=SECTOR_CAPS[sector]??null;return {sector,value,pct,cap,state:capState(pct,cap)};});
 if(Number.isFinite(cash)&&cash>0)rows.push({sector:'Cash',value:cash,pct:share(cash,total),cap:null,state:'ok'});
 return rows;
}

/** The three buy caps for one portfolio (or the household), as % of `total`. */
export function capChecks(holdings:any[],total:number):CapCheck[]{
 const sum=(sectors:string[])=>holdings.reduce((n,h)=>n+(sectors.includes(h?.sector)&&Number.isFinite(Number(h?.value))?Number(h.value):0),0);
 const make=(key:CapCheck['key'],label:string,sectors:string[],cap:number):CapCheck=>{const pct=share(sum(sectors),total);return {key,label,pct,cap,state:capState(pct,cap)};};
 return [
  make('financials','Financials',['Financials'],RULES.financials),
  make('cyclical','Cyclical',['Industrials','Commodities'],RULES.cyclical),
  make('commodity','Commodities',['Commodities'],RULES.commodity),
 ];
}
