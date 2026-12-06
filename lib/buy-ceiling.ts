/** One price rule for the research gate, planning and presentation. A code estimate
 * alone is never a verified entry ceiling; the researched maximum must be usable. */
import {codeModelBinds} from './return-potential';
export function buyCeiling(researchedEntry:unknown,intrinsic:any,returnCeiling?:number|null){
 const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
 const maxEntry=positive(researchedEntry)?researchedEntry:null;
 const codeValue=positive(intrinsic?.value)?intrinsic.value as number:null;
 const codeBinding=codeValue!==null&&codeModelBinds(intrinsic);
 const validReturn=positive(returnCeiling)?returnCeiling:null;
 return {maxEntry,codeValue,codeBinding,returnCeiling:validReturn,ceiling:maxEntry===null||returnCeiling!==undefined&&validReturn===null?null:Math.min(maxEntry,...(codeBinding?[codeValue!]:[]),...(returnCeiling===undefined?[]:[validReturn!]))};
}
/** An incomplete/rejected research estimate is never an approved ceiling for display. */
export function hasUsableBuyCeiling(check:any){
 return ['supported','valuation','return'].includes(check?.status)&&Number.isFinite(check?.valuation?.ceiling)&&check.valuation.ceiling>0;
}

/** Price caps use the trading currency. Cash and technical timing are checked separately. */
export function purchaseLimit(check:any, candidate?:any, gate?:any){
 if(!hasUsableBuyCeiling(check))return null;
 const limits=[{price:check.valuation.maxEntry,source:'Company valuation'},
  ...(check.valuation.codeBinding?[{price:check.valuation.codeValue,source:'Formula valuation'}]:[]),
  {price:check.valuation.returnCeiling,source:'Five-year return and bear-case limits'},
  {price:positive(candidate?.researchPrice)?candidate.researchPrice*1.05:null,source:'5% above the screen price'},
  {price:gate?.active?gate.target:null,source:'Re-entry price after the recorded sale'}]
  .filter(({price})=>positive(price));
 const raw=Math.min(check.valuation.ceiling,...limits.map(l=>l.price));
 const cents=Math.floor(raw*100);
 const price=(cents/100<=raw?cents:cents-1)/100;
 return price>0?{price,limits,binding:limits.find(l=>l.price===raw)?.source||'Investment valuation'}:null;
}
const positive=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>0;
