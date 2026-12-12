import { formatDisplayAmount } from './displayAmounts.js'
import { calculateAdjustedEmissions } from './trustBondingMath.js'

export function personalSummary(rows, epoch) {
  const ended = [...new Map(rows.filter(r=>r.epoch<epoch).map(r=>[r.epoch,r])).values()]
  const claims=ended.map(r=>r.claimed).filter(v=>typeof v==='bigint')
  const ratios=ended.map(r=>r.archive?.personal??r.personal).filter(v=>typeof v==='bigint')
  const max=values=>values.length?values.reduce((a,b)=>a>b?a:b):null
  return {total:claims.length?claims.reduce((a,b)=>a+b,0n):null, highest:max(claims), highestRatio:max(ratios), avgRatio:ratios.length?Number(ratios.reduce((a,b)=>a+b,0n))/ratios.length/100:null, claims:claims.length, ratios:ratios.length, expected:Number(epoch)}
}
export function networkSummary(rows, epoch) {
  const closed=[...new Map(rows.filter(r=>r.epoch+2n<=epoch).map(r=>[r.epoch,r])).values()]
  const totals={scheduled:0n,adjusted:0n,claimed:0n,unclaimed:0n,reclaimed:0n,remaining:0n}
  let covered=0
  for(const r of closed){
    if(![r.scheduled,r.adjusted,r.claimed,r.unclaimed,r.reclaimed,r.remaining,r.ratio].every(v=>typeof v==='bigint'&&v>=0n))continue
    if(r.ratio>10000n||r.adjusted!==calculateAdjustedEmissions(r.scheduled,r.ratio,r.epoch)||r.claimed>r.adjusted||r.unclaimed!==r.scheduled-r.claimed||r.reclaimed>r.unclaimed||r.remaining!==r.unclaimed-r.reclaimed)continue
    for(const key of Object.keys(totals))totals[key]+=r[key]
    covered++
  }
  return {totals,covered,expected:Number(epoch>1n?epoch-1n:0n)}
}
export function windowRows(rows, range){const ordered=[...rows].sort((a,b)=>a.epoch<b.epoch?-1:a.epoch>b.epoch?1:0);return range==='all'?ordered:ordered.slice(-Number(range))}
export function chartNumber(raw,percent=false){return raw==null?null:Number(raw)/(percent?100:1e18)}
export function personalFields(row,epoch){return {...row,personal:row.archive?.personal??row.personal,eligible:row.archive?.eligible??row.eligible,claimed:row.epoch===epoch?null:row.claimed}}

// Signed second-minus-first difference. Utilization is represented in basis points.
export function compareMetric(first,second){
  if(typeof first!=='bigint'||typeof second!=='bigint')return null
  return {difference:second-first}
}
// Format the absolute change in the original unit, not the relative percentage change.
// For utilization, the % sign represents direct subtraction of two displayed ratios.
export function formatComparisonChange(delta, {percent=false, unit='TRUST'}={}){
  if(delta==null)return 'Not available'
  const n=delta.difference
  if(!percent)return `${n>0n?'+':''}${formatDisplayAmount(n,unit)}`
  const magnitude=n<0n?-n:n
  return `${n<0n?'-':n>0n?'+':''}${magnitude/100n}.${(magnitude%100n).toString().padStart(2,'0')}%`
}
// These fields cannot be finalized until the claim window has closed.
export function isUnsettledRewardField(row,key){
  return ['unclaimed','reclaimed','remaining'].includes(key)&&['current','claim window'].includes(row.status)
}
