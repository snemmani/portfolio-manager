export async function revision(value:any){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))).map(n=>n.toString(16).padStart(2,'0')).join('');}
export function ledgerRows(rows:any[]){return [...rows].sort((a,b)=>Number(a.Id)-Number(b.Id));}
export async function pack(value:any){const bytes=new Uint8Array(await new Response(new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());if(bytes.length>1400000)throw Error('Review snapshot exceeds the safe storage limit');let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(binary);}
export async function unpack(value:string){return JSON.parse(await new Response(new Blob([Uint8Array.from(atob(value),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).text());}
export function compactSnapshot(s:any){
 const holding=(h:any)=>{const {history,...rest}=h;return {...rest,quote:h.quote?{...h.quote,history:[]}:h.quote};};
 const {indices,recent,reentries,...rest}=s;
 const portfolios=s.portfolios.map(({holdings,...portfolio}:any)=>portfolio);
 return {...rest,portfolios,holdings:s.holdings.map(holding),tradeHistory:(s.tradeHistory||[]).map(holding)};
}

/** Only execution inputs go in the saved context. The portfolio snapshot is stored separately. */
export function compactReviewFrame({snap,live,report,...rest}:any){
 const {monitor,technicalPlans,discovery,ideas,...other}=live;
 const candidates=discovery.candidates.filter((c:any)=>c.status==='eligible');
 // Include the full eligible pool for shared cash and exposure sizing, including non-targets.
 const tickers=new Set<string>([...snap.holdings,...candidates].map(x=>x.ticker));
 const scoped=(values:any)=>Object.fromEntries(Object.entries(values||{}).filter(([ticker])=>tickers.has(ticker)));
 const {events,eventAcks,companyGates,fundamentalReviews,annualDocuments,screens,errors,coverage,...meta}=discovery;
 return {...rest,live:{...other,ideas:rest.rulesBased?ideas.filter((i:any)=>i.decision==='enter'&&tickers.has(i.ticker)):ideas,
  discovery:{...meta,candidates,events:scoped(events),eventAcks:scoped(eventAcks),companyGates:scoped(companyGates),
   fundamentalReviews:scoped(fundamentalReviews),annualDocuments:annualDocuments?.filter((d:any)=>tickers.has(d.ticker))}},
  report:report?{as_of:report.as_of,recommendations_json:report.recommendations_json,new_stock_ideas_json:report.new_stock_ideas_json}:null};
}
