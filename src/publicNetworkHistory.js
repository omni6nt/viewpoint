import { calculateAdjustedEmissions } from './trustBondingMath.js'
import { publicNetworkSeed } from './publicNetworkSeed.js'

// The persisted schema accepts only protocol-wide fields. No wallet data enters it.
export const PUBLIC_CHAIN = 1155
export const PUBLIC_CONTRACT = '0x635bbd1367b66e7b16a21d6e5a63c812ffc00617'
export const MAX_EPOCH = 511n
export const RECLAIM_INTERVAL = 300n
export const BASE_RECHECK_INTERVAL = 7n * 86400n
const addressPattern = /^0x[0-9a-f]{40}$/i
const hashPattern = /^0x[0-9a-f]{64}$/i
const uint = v => typeof v === 'bigint' && v >= 0n
const decimal = v => typeof v === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(v)
const parseUint = v => { if (!decimal(v)) throw Error('Invalid public history integer'); return BigInt(v) }
const fields = ['epoch','ratio','scheduled','adjusted','claimed','weight','end','unclaimed','reclaimed','remaining','baseBlock','baseTime','reclaimBlock','reclaimTime','endBlock']
const baseFields = ['epoch','ratio','scheduled','adjusted','claimed','weight','end','unclaimed']
const keysExactly = (obj,allowed) => !!obj && typeof obj === 'object' && !Array.isArray(obj) && Object.keys(obj).length===allowed.length && allowed.every(k=>Object.hasOwn(obj,k))
export function validClosedRow(r) {
  return !!r && baseFields.every(k=>uint(r[k])) && r.end>0n && r.ratio<=10000n && r.adjusted===calculateAdjustedEmissions(r.scheduled,r.ratio,r.epoch) && r.claimed<=r.adjusted && r.unclaimed===r.scheduled-r.claimed && uint(r.reclaimed) && r.reclaimed<=r.unclaimed && r.remaining===r.unclaimed-r.reclaimed
}
export function decodePublicDataset(raw) {
  if (!keysExactly(raw,['version','chainId','contract','controller','anchor','rows']) || raw.version!==1 || raw.chainId!==PUBLIC_CHAIN || raw.contract!==PUBLIC_CONTRACT || typeof raw.controller!=='string' || !addressPattern.test(raw.controller) || /^0x0{40}$/.test(raw.controller) || !keysExactly(raw.anchor,['number','hash','timestamp','epoch']) || !hashPattern.test(raw.anchor.hash) || !Array.isArray(raw.rows) || raw.rows.length>512) throw Error('Invalid public dataset')
  const anchor={number:parseUint(raw.anchor.number),hash:raw.anchor.hash,timestamp:parseUint(raw.anchor.timestamp),epoch:parseUint(raw.anchor.epoch)}
  if(anchor.epoch>MAX_EPOCH||anchor.number===0n||anchor.timestamp===0n)throw Error('Invalid public anchor')
  const seen=new Set()
  const rows=raw.rows.map(source=>{
    if(!keysExactly(source,fields))throw Error('Unexpected public row field')
    const row=Object.fromEntries(fields.map(k=>[k,k==='endBlock'&&source[k]===null?null:parseUint(source[k])]))
    if(!validClosedRow(row)||row.epoch+2n>anchor.epoch||seen.has(row.epoch)||row.baseBlock>anchor.number||row.reclaimBlock>anchor.number||row.baseTime>anchor.timestamp||row.reclaimTime>anchor.timestamp||row.end>=row.baseTime||row.end>=row.reclaimTime||(row.endBlock!=null&&row.endBlock>=row.baseBlock))throw Error('Invalid closed epoch row')
    seen.add(row.epoch);return row
  })
  return {version:1,chainId:PUBLIC_CHAIN,contract:PUBLIC_CONTRACT,controller:raw.controller.toLowerCase(),anchor,rows}
}
export function encodePublicDataset(dataset) {
  // Reject unexpected input rather than serializing a generic application object.
  const raw=JSON.parse(JSON.stringify(dataset,(_,v)=>typeof v==='bigint'?v.toString():v))
  decodePublicDataset(raw)
  return raw
}
export const initialPublicDataset=()=>decodePublicDataset(publicNetworkSeed)
export function publicHistoryView(dataset, extras={}) {
  const {anchor,rows}=dataset
  return {epoch:anchor.epoch,blockNumber:anchor.number,observedAt:Number(anchor.timestamp)*1000,rows:rows.map(r=>({...r,status:'closed'})).reverse(),status:'cached',source:'stored',...extras}
}
const sameAnchor=(block,a)=>block?.number===a.number&&block.hash===a.hash&&block.timestamp===a.timestamp
export async function validatePublicAnchor(dataset,getBlock) { return sameAnchor(await getBlock(dataset.anchor.number),dataset.anchor) }
const safe=async fn=>{try{return await fn()}catch{return null}}
export async function syncPublicNetwork({previous,epoch,blockNumber,getBlock,getChainId,read,readController,loadRow,signal,forceReclaim=false,getBoundary,onInvalidated=()=>{}}) {
  const guard=()=>{if(signal?.aborted)throw Error('Cancelled')}
  guard(); if(!uint(epoch)||epoch>MAX_EPOCH||!uint(blockNumber))throw Error('History scan limit')
  if(await getChainId()!==PUBLIC_CHAIN)throw Error('Wrong chain')
  const head=await getBlock(blockNumber);guard()
  if(head?.number!==blockNumber||!hashPattern.test(head.hash)||!uint(head.timestamp))throw Error('Block unavailable')
  if(await read('currentEpoch',[],blockNumber)!==epoch)throw Error('Epoch mismatch')
  const controller=String(await read('satelliteEmissionsController',[],blockNumber)).toLowerCase()
  if(!addressPattern.test(controller)||/^0x0{40}$/.test(controller))throw Error('Controller unavailable')
  // Never reuse observations from a different chain/controller or a displaced anchor.
  let prior=previous
  if(prior){
    if(prior.anchor.number>blockNumber||prior.anchor.epoch>epoch)throw Error('Live node behind cached observation')
    if(prior.controller!==controller||!await validatePublicAnchor(prior,getBlock)){prior=null;onInvalidated()}
  }
  guard()
  const old=new Map(prior?.rows.map(r=>[r.epoch,r])??[]),closed=[],rows=[]
  let incomplete=false,reclaimStale=false
  const readRow=async e=>safe(()=>loadRow(e))
  // Current epoch and open claim window never enter permanent storage.
  for(let e=epoch;e>=0n&&e+2n>epoch;e--){
    const row=await readRow(e);guard()
    if(row?.epoch===e&&row.status!=='unavailable'&&['ratio','scheduled','adjusted','weight','end','claimed'].every(k=>uint(row[k]))&&row.ratio<=10000n&&row.adjusted===calculateAdjustedEmissions(row.scheduled,row.ratio,e)&&row.claimed<=row.adjusted){
      rows.push({...row,status:e===epoch?'current':'claim window',claimed:e===epoch?null:row.claimed,unclaimed:null,reclaimed:null,remaining:null})
    }else{incomplete=true;rows.push({epoch:e,status:e===epoch?'current':'claim window'})}
  }
  async function closedRow(e){
    guard(); const saved=old.get(e)
    const due=!saved||head.timestamp-saved.baseTime>=BASE_RECHECK_INTERVAL
    let result=saved
    if(due){
      const fresh=await readRow(e);guard()
      if(fresh?.epoch===e&&validClosedRow(fresh)){
        result={...Object.fromEntries(baseFields.map(k=>[k,fresh[k]])),reclaimed:fresh.reclaimed,remaining:fresh.remaining,baseBlock:blockNumber,baseTime:head.timestamp,reclaimBlock:blockNumber,reclaimTime:head.timestamp,endBlock:saved?.end===fresh.end?saved.endBlock:null}
      }else{incomplete=true;if(!saved){rows.push({epoch:e,status:'unavailable'});return}}
    }
    // Only the mutable reclamation reading is refreshed for ordinary closed epochs.
    if(result===saved&&(forceReclaim||head.timestamp-saved.reclaimTime>=RECLAIM_INTERVAL)){
      const reclaimed=await safe(()=>readController(controller,'getReclaimedEmissions',[e],blockNumber));guard()
      if(uint(reclaimed)&&reclaimed<=saved.unclaimed&&reclaimed>=saved.reclaimed){result={...saved,reclaimed,remaining:saved.unclaimed-reclaimed,reclaimBlock:blockNumber,reclaimTime:head.timestamp}}
      else{reclaimStale=true;incomplete=true}
    }
    // Discover a boundary for the newly settled epoch independently of wallet activity.
    // If unavailable, personal history falls back to its validated binary search.
    if(result.endBlock==null&&e===epoch-2n&&getBoundary){
      const hint=await safe(()=>getBoundary(result.end));guard()
      if(uint(hint)&&hint<result.baseBlock)result={...result,endBlock:hint}
    }
    closed.push(result);rows.push({...result,status:'closed'})
  }
  // Bound network load, rather than blasting every historical request simultaneously.
  for(let e=epoch-2n;e>=0n;e-=4n){guard();await Promise.all(Array.from({length:Number(e>=3n?4n:e+1n)},(_,i)=>closedRow(e-BigInt(i))))}
  guard(); const check=await getBlock(blockNumber);guard()
  if(!sameAnchor(check,head))throw Error('Chain changed during public synchronization')
  const dataset={version:1,chainId:PUBLIC_CHAIN,contract:PUBLIC_CONTRACT,controller,anchor:{number:blockNumber,hash:head.hash,timestamp:head.timestamp,epoch},rows:closed.sort((a,b)=>a.epoch<b.epoch?-1:1)}
  // Validate before publishing or storing. Missing closed rows are retried on next sync.
  encodePublicDataset(dataset)
  return {dataset,state:{epoch,blockNumber,observedAt:Number(head.timestamp)*1000,rows:rows.sort((a,b)=>a.epoch>b.epoch?-1:1),status:incomplete?'partial':'ready',source:'synchronized',reclaimStale}}
}
