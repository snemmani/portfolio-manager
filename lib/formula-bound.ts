import {codeFutureValue,hurdleFor,CODE_MODEL_ROLE} from './return-potential';

/**
 * What the app's own formula valuation already says about a stock before any AI research.
 *
 * A binding formula value is always one of the limits in the enforced buy price
 * (buyCeiling), and its five-year roll-forward caps the return target. Research can
 * lower a buy limit but can never raise it above that value. So when today's price is
 * above the binding formula value, no review can make the stock buyable at this price;
 * only a lower price or new annual statements can. The value comes from multi-year
 * statements, not from the quote.
 *
 * - above-formula: decided now. Research cannot help until the price falls to `reachPrice`.
 * - no-forecast:   the binding value cannot be rolled forward; nothing qualifies until new statements.
 * - unlikely:      the price-only roll-forward is below the hurdle. Dividends are unknown, so this is
 *                  indicative and never used to skip research.
 * - plausible:     the formula allows today's price; research decides.
 * - needs-research: no binding formula value (lenders, insurers, specialists, missing statements).
 */
export type FormulaBound={
 kind:'above-formula'|'no-forecast'|'unlikely'|'plausible'|'needs-research';
 formulaValue:number|null;year5Value:number|null;indicativeReturn:number|null;
 /** Highest price at which research could still matter (formula value, or the price-only return limit). */
 reachPrice:number|null;hurdle:number;reason:string;
};
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const cents=(v:number)=>Math.floor(v*100+1e-9)/100;

export function formulaBound(price:unknown,currency:string|undefined,intrinsic:any):FormulaBound{
 const hurdle=hurdleFor(currency);
 const base={formulaValue:null,year5Value:null,indicativeReturn:null,reachPrice:null,hurdle};
 const binding=positive(intrinsic?.value)&&intrinsic.binding!==false&&(!intrinsic.currency||!currency||intrinsic.currency===currency);
 if(!binding)return {...base,kind:'needs-research',reason:'No binding formula valuation is available, so company research is needed to judge the price.'};
 const value=intrinsic.value as number,year5=codeFutureValue(intrinsic,5);
 if(!positive(year5))return {...base,formulaValue:value,kind:'no-forecast',reason:'The formula valuation cannot be rolled forward five years with its current inputs. No purchase can qualify until new annual statements arrive.'};
 if(!positive(price))return {...base,formulaValue:value,year5Value:year5,kind:'plausible',reachPrice:cents(value),reason:'A valid price is needed to compare with the formula valuation.'};
 const indicative=Math.expm1(Math.log(year5/price)/5),returnLimit=year5/Math.pow(1+hurdle,5);
 const out={...base,formulaValue:value,year5Value:year5,indicativeReturn:indicative};
 if(price>value)return {...out,kind:'above-formula',reachPrice:cents(value),reason:`The price is above the formula valuation of ${cents(value)} ${currency||''}. ${CODE_MODEL_ROLE==='binding'?`That valuation is always part of the maximum buy price, so research cannot make this stock buyable unless the price falls to ${cents(value)} or new annual statements raise the valuation.`:'The formula is a cross-check only; company research decides the buy price.'}`.replace(/ +/g,' ')};
 if(indicative<hurdle)return {...out,kind:'unlikely',reachPrice:cents(Math.min(value,returnLimit)),reason:`The formula's five-year value implies about ${(indicative*100).toFixed(1)}% a year before dividends, below the ${Math.round(hurdle*100)}% hurdle. Dividends could close part of the gap, so research is still allowed.`};
 return {...out,kind:'plausible',reachPrice:cents(Math.min(value,returnLimit)),reason:`The formula allows today's price (indicative ${(indicative*100).toFixed(1)}% a year before dividends). Company research decides whether to buy.`};
}

/** Research that cannot change the outcome at today's price is not worth a scarce slot. */
export const researchCanChangeOutcome=(b:FormulaBound)=>CODE_MODEL_ROLE==='advisory'||b.kind!=='above-formula'&&b.kind!=='no-forecast';
