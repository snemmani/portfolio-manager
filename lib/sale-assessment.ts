import {saleImpact,partialQuantity,profitFingerprint,profitSaleBlockers,DEFAULT_TRADE_POLICY} from './trade-policy';
export function saleAssessment(h:any,p:any,technical:any,policy=DEFAULT_TRADE_POLICY,intent='recommended',quantity?:number|null){
 if(h.nonDiscretionary)return {kind:'locked',justified:false,reviewable:false,illustrative:true,impact:null,reasons:['This employer share-plan holding is excluded from selling and re-entry proposals.'],checks:[] as string[],thesisNotes:[],outlook:'Holding restriction takes priority.'};
 const price=technical.price,profit=h.profitReview,review=h.action==='Exit review';
 const kind=intent==='exit'?'manual':h.action==='Trim'?'concentration':h.action==='Profit review'?'profit':review?'thesis':'none';
 const q=quantity??(kind==='profit'?(Number.isFinite(profit?.quantity)?profit.quantity:partialQuantity(h,policy)):kind==='thesis'?h.shares:null),impact=q?saleImpact(h,p,q,price):null;
 const reasons=[],checks=[];
 let justified=false,reviewable=false;
 if(kind==='concentration'){justified=true;reasons.push('Reduce the holding to the 15% portfolio limit. This limits the damage one company can do to the portfolio, even if selling realises a loss.');checks.push('The business outlook has not been proven negative. The reason for this sale is concentration risk.');}
 else if(kind==='manual'){justified=true;reasons.push('This full-exit scenario was selected by you. It is not an independently verified recommendation to exit.');}
 else if(kind==='profit'){
  reasons.push(`Satellite profit lock, tranche ${profit?.tranche??1}: the gain passed +${profit?.threshold??policy.gainThresholdPct}%. That alone is not a reason to sell.`);
  const currentGain=h.avg>0?(price/h.avg-1)*100:null;
  if(currentGain===null||currentGain+1e-8<(profit?.threshold??policy.gainThresholdPct))checks.push('The refreshed price no longer reaches the profit-lock level.');
  if(h.role==='Core')checks.push('Core holdings are not trimmed for profit.');
  // Overheated arms the trim; the first close below the 50-day average executes it (winners are not cut while the trend holds).
  const lock=technical.profitLock;
  if(!lock||lock.status==='insufficient')checks.push('Five years of daily prices are needed to judge whether this chart is overheated.');
  else if(lock.status==='none')checks.push('The chart is not overheated (two of: far above its own usual 200-day range, weekly RSI ≥ 75, daily RSI ≥ 75 at a 52-week high, climax volume). Keep holding: winners often keep running.');
  else if(lock.status==='armed')checks.push(`Armed on ${lock.armedOn}: the chart is overheated (${lock.armedSignals.join(' ')}). The trim waits for the uptrend to break, a daily close below the 50-day average, so the winner is not cut while it is still rising.`);
  else reasons.push(`Overheated on ${lock.armedOn} (${lock.armedSignals.join(' ')}), and the uptrend broke on ${lock.breakOn} with a close below the 50-day average. Trim ${profit?.quantity??''} shares (about ${policy.trimPct}%); at least half of the peak holding is kept.`);
  checks.push(...profitSaleBlockers(profit,h.buyGate));
  if(!impact||impact.grossPnl<=0)checks.push('This proposed FIFO sale does not show a positive profit, or its cost basis cannot be verified.');
  if(!p?.complete||h.invalid||h.quote?.stale)checks.push('Current prices and reconciled portfolio records are required.');
  reviewable=lock?.status==='trim'&&!checks.length;
  justified=reviewable&&!!profit?.approved;
  if(reviewable&&!profit?.approved)checks.push('Review the company outlook and approve this specific profit-taking assessment before enabling a sale plan.');
 }
 else if(kind==='thesis'){const n=h.newsReview;justified=!!n?.exit;reviewable=justified;reasons.push(...(n?.exit?[`Capital preservation: ${n.exit.type} — ${n.exit.summary}`,`Confirmed by ${n.exit.sourceUrl}.`]:['An exit needs a confirmed capital-preservation event.']));if(n?.reasons?.length)reasons.push(...n.reasons.slice(0,3));}
 else reasons.push('No sale is proposed by the current checks.');
 if(['concentration','manual'].includes(kind)&&!impact){justified=false;checks.push('FIFO cost basis is incomplete; reconcile the purchase records before selling.');}
 if(impact&&impact.grossPnl<0)checks.push('This sale would realise a loss. The justification must be the risk reduction or a changed investment case—not an assumption that the price will recover after selling.');
 if(kind!=='none'){checks.push('Forward returns and recovery prices are not established by these figures. Stored thesis conditions have not been verified automatically.');}
 return {reviewToken:profitFingerprint(h,policy),kind,justified,reviewable,illustrative:!justified,impact,reasons,checks,thesisNotes:(h.notes||[]).slice(-3),outlook:'Current financial evidence and flagged events are available; a complete forward business outlook is unverified.'};
}
