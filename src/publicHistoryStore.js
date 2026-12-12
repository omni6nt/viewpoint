import { decodePublicDataset, encodePublicDataset } from './publicNetworkHistory.js'
export const PUBLIC_DB = 'viewpoint-public-network-v1'
const STORE='aggregate-history', KEY='intuition-1155', TIMEOUT=5000
function openDatabase(factory){return new Promise((resolve,reject)=>{
  let finished=false
  const fail=error=>{if(!finished){finished=true;clearTimeout(timer);reject(error)}}
  const timer=setTimeout(()=>fail(Error('Storage timeout')),TIMEOUT)
  let req
  try{req=factory.open(PUBLIC_DB,1)}catch(error){fail(error);return}
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE)}
  req.onsuccess=()=>{if(finished){req.result.close();return}finished=true;clearTimeout(timer);resolve(req.result)}
  req.onerror=()=>fail(req.error);req.onblocked=()=>fail(Error('Storage blocked'))
})}
async function transact(factory,mode,action){
  if(!factory)return null
  const db=await openDatabase(factory)
  try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,mode);let result
    const timer=setTimeout(()=>{try{tx.abort()}catch{/* already finished */}reject(Error('Storage transaction timeout'))},TIMEOUT)
    tx.oncomplete=()=>{clearTimeout(timer);resolve(result??null)}
    tx.onerror=()=>{clearTimeout(timer);reject(tx.error)}
    tx.onabort=()=>{clearTimeout(timer);reject(tx.error??Error('Storage aborted'))}
    try{action(tx.objectStore(STORE),v=>{result=v})}catch(error){clearTimeout(timer);try{tx.abort()}catch{/* already finished */}reject(error)}
  })}finally{db.close()}
}
const browserDB=()=>{try{return globalThis.indexedDB}catch{return null}}
export async function readPublicHistory(factory=browserDB()){
  try{const raw=await transact(factory,'readonly',(store,done)=>{const req=store.get(KEY);req.onsuccess=()=>done(req.result)});return raw?decodePublicDataset(raw):null}catch{return null}
}
export async function writePublicHistory(dataset,factory=browserDB()){
  // Do not pass arbitrary app state or accept additional fields.
  const raw=encodePublicDataset(dataset)
  try{
    if(!factory)return false
    return await transact(factory,'readwrite',(store,done)=>{
      const req=store.get(KEY)
      req.onsuccess=()=>{
        let existing=null
        try{if(req.result)existing=decodePublicDataset(req.result)}catch{/* invalid stored data is replaceable */}
        // Another tab may have synchronized while this tab was retrieving history.
        if(existing&&existing.anchor.number>dataset.anchor.number){done(false);return}
        const put=store.put(raw,KEY);put.onsuccess=()=>done(true)
      }
    })
  }catch{return false}
}
