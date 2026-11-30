import type {purchaseLimit} from '../lib/buy-ceiling';
import {px} from './terminal/format';

export default function BuyLimit({value,currency,details=false}:{
 value:ReturnType<typeof purchaseLimit>;currency:string;details?:boolean;
}){
 if(!value)return null;
 return <div className="grid gap-1 text-xs">
  <p>Maximum buy price: <strong className="font-mono">{px(value.price,currency)}</strong>
   <span className="text-muted-foreground"> · {value.binding}</span></p>
  {details&&<details>
   <summary className="cursor-pointer text-brand">Where this price comes from</summary>
   <p className="mt-1 text-muted-foreground">The lowest of these limits applies. A technical order may use a lower price.</p>
   <dl className="mt-1 grid gap-1">{value.limits.map(limit=><div key={limit.source} className="flex justify-between gap-2">
    <dt>{limit.source}</dt><dd className="font-mono">{px(limit.price,currency)}</dd>
   </div>)}</dl>
  </details>}
 </div>;
}
