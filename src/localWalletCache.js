// Local-only, bounded convenience cache. No network transport or analytics here.
import {calculatePersonalRewards} from './trustBondingMath.js'
export const SEARCH_KEY='viewpoint-local-search-v2'
export const HISTORY_KEY='viewpoint-local-personal-v1'
export const NAME_TTL=15*60*1000
export const HISTORY_TTL=7*86400000
const MAX_SEARCHES=12, MAX_WALLETS=5
const addr=v=>typeof v==='string'&&/^0x[0-9a-f]{40}$/i.test(v)&&!/^0x0{40}$/i.test(v)
const name=v=>typeof v==='string'&&v.length<=253&&/^[^\s/\\?#<>"'\u0000-\u001f]+\.(eth|trust)$/i.test(v)
const hash=v=>typeof v==='string'&&/^0x[0-9a-f]{64}$/i.test(v)
const entryOk=v=>addr(v)||name(v)
const safeTime=v=>Number.isSafeInteger(v)&&v>=0
export function browserWalletStorage(){try{return globalThis.localStorage??null}catch{return null}}
function read(storage,key){try{return JSON.parse(storage?.getItem(key)??'null')}catch{return null}}
function write(storage,key,value){try{if(!storage)return false;storage.setItem(key,JSON.stringify(value));return true}catch{return false}}
function remove(storage,key){try{storage?.removeItem(key)}catch{/* optional storage */}}
function searchRecords(storage){const raw=read(storage,SEARCH_KEY);return Array.isArray(raw?.recent)?raw.recent.filter(r=>entryOk(r?.entry)&&safeTime(r.at)&&(name(r.entry)?(r.address===null||addr(r.address)):addr(r.address)&&r.entry.toLowerCase()===r.address.toLowerCase())).slice(0,MAX_SEARCHES):[]}
export function recentWallets(storage=browserWalletStorage()){return searchRecords(storage).map(r=>r.entry)}
// Suggestions preserve recency order and match either a wallet address or name.
export function filterWalletSearches(entries,query=''){
  const needle=query.trim().toLowerCase();
  return entries.filter(entry=>entryOk(entry)&&entry.toLowerCase().includes(needle));
}
export function removeRecentWallet(entry,storage=browserWalletStorage()){
  if(!entryOk(entry))return false;
  const recent=searchRecords(storage).filter(r=>r.entry.toLowerCase()!==entry.toLowerCase());
  const selected=rememberedWallet(storage);
  return write(storage,SEARCH_KEY,{selected:selected&&selected.toLowerCase()!==entry.toLowerCase()?selected:null,recent});
}
export function rememberedWallet(storage=browserWalletStorage()){const selected=read(storage,SEARCH_KEY)?.selected;return entryOk(selected)&&searchRecords(storage).some(r=>r.entry===selected)?selected:''}
export function cachedResolution(entry,storage=browserWalletStorage(),now=Date.now()){
  if(!name(entry))return null
  const found=searchRecords(storage).find(r=>r.entry.toLowerCase()===entry.toLowerCase())
  return found&&addr(found.address)&&now>=found.at&&now-found.at<NAME_TTL?{address:found.address,resolvedFrom:entry,resolvedAt:found.at}:null
}
export function rememberWallet(entry,address,storage=browserWalletStorage(),at=Date.now()){
  if(!entryOk(entry)||!addr(address)||!safeTime(at)||(!name(entry)&&entry.toLowerCase()!==address.toLowerCase()))return false
  const recent=[{entry,address:address.toLowerCase(),at},...searchRecords(storage).filter(r=>r.entry.toLowerCase()!==entry.toLowerCase())].slice(0,MAX_SEARCHES)
  return write(storage,SEARCH_KEY,{selected:entry,recent})
}
// Migrate the pre-history release's on-device convenience data, without inventing name resolutions.
export function migrateLegacyWallets(storage=browserWalletStorage()){
  try{
    if(!storage)return false
    const oldSelected=storage.getItem('viewpoint-selected-wallet-v1'),oldRecent=read(storage,'trust-apy-recent-wallets')
    if(!oldSelected&&!oldRecent)return true
    const recent=searchRecords(storage),seen=new Set(recent.map(r=>r.entry.toLowerCase()))
    for(const entry of [oldSelected,...(Array.isArray(oldRecent)?oldRecent:[])])if(entryOk(entry)&&!seen.has(entry.toLowerCase())){recent.push({entry,address:addr(entry)?entry.toLowerCase():null,at:0});seen.add(entry.toLowerCase())}
    const selected=rememberedWallet(storage)||(addr(oldSelected)?oldSelected:null)
    if(!write(storage,SEARCH_KEY,{selected,recent:recent.slice(0,MAX_SEARCHES)}))return false
    remove(storage,'viewpoint-selected-wallet-v1');remove(storage,'trust-apy-recent-wallets');return true
  }catch{return false}
}
export function deselectWallet(storage=browserWalletStorage()){return write(storage,SEARCH_KEY,{selected:null,recent:searchRecords(storage)})}
let generation=0
export const walletCacheGeneration=()=>generation
export function invalidateWalletCache(){generation++}
export function clearLocalWalletData(storage=browserWalletStorage()){
  invalidateWalletCache()
  for(const key of [SEARCH_KEY,HISTORY_KEY,'viewpoint-selected-wallet-v1','trust-apy-recent-wallets'])remove(storage,key)
}
// Explicit allowlist, raw integers only. Never serialize an arbitrary application object.
const ROW=['epoch','weight','personal','system','eligible','claimed','end','activity','delta','target','reward','unclaimedEstimate']
const ARCH=['blockNumber','timestamp','locked','unlock','weight','activity','delta','personal','system','eligible','target','reward']
const signed=new Set(['activity','delta'])
function integer(v,key){if(v===null||v===undefined)return null;if(typeof v!=='string'||!/^-?(0|[1-9][0-9]{0,77})$/.test(v))throw Error('Invalid local integer');const n=BigInt(v);if((n<0n&&!signed.has(key))||(['personal','system'].includes(key)&&n>10000n))throw Error('Invalid local value');return n}
const encodeFields=(obj,fields)=>Object.fromEntries(fields.map(k=>[k,typeof obj[k]==='bigint'?obj[k].toString():null]))
function decodeRow(raw,epoch,block){
  const r=Object.fromEntries(ROW.map(k=>[k,integer(raw[k],k)])),a=Object.fromEntries(ARCH.map(k=>[k,integer(raw.archive?.[k],k)]))
  if(r.epoch===null||r.epoch+2n>epoch||['weight','system','eligible','claimed','end'].some(k=>r[k]===null)||r.end===0n||!hash(raw.archive?.blockHash)||['blockNumber','timestamp','locked','unlock','weight','activity','personal','system','eligible','reward'].some(k=>a[k]===null)||a.blockNumber>=block||a.timestamp>r.end||a.reward!==calculatePersonalRewards(a.eligible,a.personal)||(r.epoch>0n&&a.delta===null)||(r.epoch>=2n&&a.target===null))throw Error('Incomplete settled record')
  if(!safeTime(raw.baseObservedAt))throw Error('Invalid record time')
  return {...r,baseObservedAt:raw.baseObservedAt,status:r.claimed>0n?'Claim recorded':'Closed — no claim recorded',archive:{...a,blockHash:raw.archive.blockHash},archiveStatus:'ready'}
}
export function completeSettledRow(r,epoch,block,observedAt){
  try{decodeRow({...encodeFields(r,ROW),baseObservedAt:r.baseObservedAt??observedAt,archive:{...encodeFields(r.archive,ARCH),blockHash:r.archive.blockHash}},epoch,block);return true}catch{return false}
}
function decodeRecord(raw,address){
  if(!addr(address)||raw?.address!==address.toLowerCase()||raw.version!==1||raw.chainId!==1155||!hash(raw.anchorHash)||!safeTime(raw.observedAt)||!Array.isArray(raw.rows)||raw.rows.length>510)throw Error('Invalid wallet cache')
  const epoch=integer(raw.epoch,'epoch'),blockNumber=integer(raw.blockNumber,'blockNumber')
  if(epoch===null||epoch>511n||blockNumber===null||blockNumber===0n)throw Error('Invalid cache anchor')
  const rows=raw.rows.map(r=>decodeRow(r,epoch,blockNumber));if(rows.some(r=>r.baseObservedAt>raw.observedAt))throw Error('Invalid row observation time');if(new Set(rows.map(r=>r.epoch)).size!==rows.length)throw Error('Duplicate epoch')
  return {epoch,blockNumber,anchorHash:raw.anchorHash,observedAt:raw.observedAt,rows}
}
export function readLocalPersonal(address,storage=browserWalletStorage()){
  try{return decodeRecord(read(storage,HISTORY_KEY)?.find(r=>r?.address===address.toLowerCase()),address)}catch{return null}
}
export function writeLocalPersonal(address,state,storage=browserWalletStorage(),expectedGeneration=generation){
  if(expectedGeneration!==generation||!addr(address))return false
  try{
    const raw={version:1,chainId:1155,address:address.toLowerCase(),epoch:String(state.epoch),blockNumber:String(state.blockNumber),anchorHash:state.anchorHash,observedAt:state.observedAt,rows:[]}
    for(const r of state.rows){if(r.epoch+2n>state.epoch||!r.archive)continue;const encoded={...encodeFields(r,ROW),baseObservedAt:r.baseObservedAt??state.observedAt,archive:{...encodeFields(r.archive,ARCH),blockHash:r.archive.blockHash}};try{decodeRow(encoded,state.epoch,state.blockNumber);raw.rows.push(encoded)}catch{/* retry incomplete records next time */}}
    decodeRecord(raw,address)
    const existing=read(storage,HISTORY_KEY);const prior=Array.isArray(existing)?existing:[]
    const old=prior.find(r=>r?.address===raw.address);if(old&&readLocalPersonal(address,storage)?.blockNumber>state.blockNumber)return false
    return write(storage,HISTORY_KEY,[raw,...prior.filter(r=>addr(r?.address)&&r.address!==raw.address)].slice(0,MAX_WALLETS))
  }catch{return false}
}
export async function verifiedCachedRows({cached,epoch,blockNumber,getBlock,now,signal}){
  if(!cached||cached.epoch>epoch||cached.blockNumber>blockNumber||now<cached.observedAt||now-cached.observedAt>=HISTORY_TTL||signal?.aborted)return []
  try{const b=await getBlock(cached.blockNumber);return !signal?.aborted&&b?.number===cached.blockNumber&&b.hash===cached.anchorHash&&Number(b.timestamp)*1000===cached.observedAt?cached.rows.filter(r=>r.epoch+2n<=epoch&&safeTime(r.baseObservedAt??cached.observedAt)&&now>=(r.baseObservedAt??cached.observedAt)&&now-(r.baseObservedAt??cached.observedAt)<HISTORY_TTL):[]}catch{return []}
}
