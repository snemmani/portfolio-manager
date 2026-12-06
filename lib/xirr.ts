/**
 * Money-weighted return (XIRR) from the transaction ledger.
 *
 * The ledger records a buy as a share purchase plus a separate CASH Withdraw (and a sale as a sale plus a
 * CASH Deposit), and cash only moves through CASH rows. So, per day, the money that actually entered or left a
 * portfolio is: buys − sells + deposits − withdrawals. Paired legs cancel; a standalone deposit is new money.
 * From the investor's side that is an outflow, and today's value (shares + cash) is the final inflow.
 */
import type {Row} from './engine';

export type Flow={date:string;amount:number};
export type PortfolioReturn={
 /** Annualised money-weighted return, as a percentage. */
 xirr:number|null;
 /** Today's value less the net money put in: every rupee of gain, realised or not. */
 gain:number|null;
 since:string|null;days:number;
 /** Net money put in (deposits and direct buys, less withdrawals and sales taken out). */
 netContributed:number;
 /** Why no figure is shown, if one isn't. */
 reason?:string;
};

const DAY=86400000;
const india=(t:string)=>/\.(NS|BO)$/.test(t);
const finite=(v:any)=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v));

/** Net money into each portfolio per day (positive = money put in). USD trades use today's USD/INR rate. */
export function contributions(rows:Row[],fx:number|null):{flows:Record<string,Flow[]>;usd:Set<string>;invalid:Set<string>}{
 const byDay:Record<string,Record<string,number>>={},usd=new Set<string>(),invalid=new Set<string>();
 for(const r of rows||[]){
  const portfolio=r.Portfolio?.trim()||'Default',ticker=r.Ticker?.trim().toUpperCase(),type=r.TransactionType;
  if(!ticker)continue;
  const day=/^\d{4}-\d{2}-\d{2}/.test(r.Date||'')?r.Date.slice(0,10):null;
  if(!day||!finite(r.CostPerShare)||!finite(r.NoOfShares)){invalid.add(portfolio);continue;}
  const n=Number(r.NoOfShares),cost=Number(r.CostPerShare);
  let amount:number;
  if(ticker==='CASH'){const sign=type==='Deposit'?1:type==='Withdraw'?-1:null;if(sign===null){invalid.add(portfolio);continue;}amount=sign*(n||1)*cost;}
  else{
   const sign=type==='Buy'?1:type==='Sell'?-1:null;if(sign===null){invalid.add(portfolio);continue;}
   let rate=1;if(!india(ticker)){usd.add(portfolio);if(fx===null){invalid.add(portfolio);continue;}rate=fx;}
   amount=sign*n*cost*rate;
  }
  ((byDay[portfolio]??={})[day]??=0);byDay[portfolio][day]+=amount;
 }
 const flows:Record<string,Flow[]>={};
 for(const [p,days] of Object.entries(byDay))flows[p]=Object.entries(days).filter(([,a])=>Math.abs(a)>0.005).map(([date,amount])=>({date,amount})).sort((a,b)=>a.date.localeCompare(b.date));
 return {flows,usd,invalid};
}

/** Annual rate r with Σ amountᵢ / (1+r)^(tᵢ/365) = 0, where amounts are from the investor's side. */
export function xirr(cash:{t:number;amount:number}[]):number|null{
 if(cash.length<2||!cash.some(c=>c.amount>0)||!cash.some(c=>c.amount<0))return null;
 const t0=Math.min(...cash.map(c=>c.t)),years=cash.map(c=>({y:(c.t-t0)/(365*DAY),a:c.amount}));
 const npv=(r:number)=>years.reduce((s,c)=>s+c.a/Math.pow(1+r,c.y),0);
 const slope=(r:number)=>years.reduce((s,c)=>s-c.y*c.a/Math.pow(1+r,c.y+1),0);
 let r=0.1;
 for(let i=0;i<50;i++){
  const v=npv(r),d=slope(r);if(!Number.isFinite(v)||!Number.isFinite(d)||d===0)break;
  const next=r-v/d;if(!Number.isFinite(next)||next<=-0.9999)break;
  if(Math.abs(next-r)<1e-10)return next;r=next;
 }
 // Bisection fallback over a wide bracket.
 let lo=-0.9999,hi=10,flo=npv(lo),fhi=npv(hi);
 if(!Number.isFinite(flo)||!Number.isFinite(fhi)||flo*fhi>0)return null;
 for(let i=0;i<200;i++){const mid=(lo+hi)/2,fm=npv(mid);if(Math.abs(fm)<1e-7||hi-lo<1e-12)return mid;if(flo*fm<0){hi=mid;fhi=fm;}else{lo=mid;flo=fm;}}
 return (lo+hi)/2;
}

/** XIRR for a set of contribution flows ending at `value` on `asOf`. */
export function moneyWeightedReturn(flows:Flow[],value:number|null,asOf:number):PortfolioReturn{
 const netContributed=flows.reduce((s,f)=>s+f.amount,0);
 const since=flows[0]?.date??null;
 const days=since?Math.max(0,Math.floor((asOf-Date.parse(since+'T00:00:00Z'))/DAY)):0;
 const gain=value!==null&&Number.isFinite(value)?value-netContributed:null;
 const none=(reason:string):PortfolioReturn=>({xirr:null,gain:reason==='Some holdings cannot be valued.'?null:gain,since,days,netContributed,reason});
 if(!flows.length)return none('No transactions recorded.');
 if(gain===null)return none('Some holdings cannot be valued.');
 if(days<30)return none('Less than a month of history.');
 const cash=[...flows.map(f=>({t:Date.parse(f.date+'T00:00:00Z'),amount:-f.amount})),{t:asOf,amount:value as number}];
 const rate=xirr(cash);
 if(rate===null)return none('The cash flows do not give a single return.');
 return {xirr:rate*100,gain,since,days,netContributed};
}

/** Per-portfolio and household returns. Portfolios with unusable rows get no figure. */
export function ledgerReturns(rows:Row[],portfolios:{name:string;value:number;unpriced?:number;invalidLedger?:boolean}[],fx:number|null,asOf=Date.now()){
 const {flows,usd,invalid}=contributions(rows,fx);
 const byName:Record<string,PortfolioReturn&{usdAtTodayRate:boolean}>={};
 const household:Flow[]=[];let householdValue:number|null=0;
 for(const p of portfolios){
  const f=flows[p.name]||[],bad=invalid.has(p.name)||p.invalidLedger;
  const value=bad||(p.unpriced||0)>0?null:p.value;
  const r=bad?{...moneyWeightedReturn(f,null,asOf),reason:'Some ledger rows need reconciling.'}:moneyWeightedReturn(f,value,asOf);
  byName[p.name]={...r,usdAtTodayRate:usd.has(p.name)};
  household.push(...f);householdValue=householdValue===null||value===null?null:householdValue+value;
 }
 const merged=Object.entries(household.reduce((m:Record<string,number>,f)=>{m[f.date]=(m[f.date]||0)+f.amount;return m;},{})).map(([date,amount])=>({date,amount})).sort((a,b)=>a.date.localeCompare(b.date));
 return {portfolios:byName,household:{...moneyWeightedReturn(merged,householdValue,asOf),usdAtTodayRate:portfolios.some(p=>usd.has(p.name))}};
}
