// In-memory read memo; persistent device-only personal history is managed separately.
const keyOf = values => JSON.stringify(values, (_, value) => typeof value === 'bigint' ? `${value}n` : value)
function boundedMap(limit) {
  const map = new Map()
  return {
    get(key) { if (!map.has(key)) return undefined; const value = map.get(key); map.delete(key); map.set(key,value); return value },
    set(key,value) { map.delete(key); map.set(key,value); while (map.size>limit) map.delete(map.keys().next().value) },
    delete(key) { map.delete(key) }, clear() { map.clear() },
  }
}
export function createReadMemo(limit=4096) {
  const values=boundedMap(limit), pending=new Map()
  return (namespace,fn) => async (...args) => {
    const key=keyOf([namespace,args]); const cached=values.get(key)
    if(cached!==undefined)return cached
    if(pending.has(key))return pending.get(key)
    const promise=Promise.resolve().then(()=>fn(...args)).then(value=>{
      if(value!==undefined&&value!==null)values.set(key,value)
      return value
    }).finally(()=>pending.delete(key))
    pending.set(key,promise);return promise
  }
}
export function createHistorySession() {
  const scopes=boundedMap(4),views=boundedMap(8),archives=boundedMap(256)
  let generation=0
  return {
    view(key) { return views.get(key) },
    clear() { generation++; scopes.clear();views.clear();archives.clear() },
    async open({blockNumber,getBlock,signal}) {
      const started=generation
      const guard=()=>{if(signal?.aborted||generation!==started)throw Error('History load cancelled')}
      guard(); const anchor=await getBlock(blockNumber);guard()
      if(anchor?.number!==blockNumber||typeof anchor.hash!=='string'||typeof anchor.timestamp!=='bigint')throw Error('Snapshot block unavailable')
      const key=keyOf([blockNumber,anchor.hash]);let memo=scopes.get(key)
      if(!memo){memo=createReadMemo();scopes.set(key,memo)}
      return {
        anchor,
        wrap(namespace,fn){const cached=memo(namespace,fn);return async(...args)=>{guard();const value=await cached(...args);guard();return value}},
        async archive(options,loader){
          guard();const archiveKey=keyOf([options.address.toLowerCase(),options.epoch,options.end]);const saved=archives.get(archiveKey)
          if(saved){
            try {
              const [block,next]=await Promise.all([getBlock(saved.blockNumber),getBlock(saved.blockNumber+1n)]);guard()
              if(block.number===saved.blockNumber&&block.hash===saved.blockHash&&block.timestamp===saved.timestamp&&block.timestamp<=options.end&&next.number===saved.blockNumber+1n&&next.number<=blockNumber&&next.timestamp>options.end)return saved
            } catch {guard()}
            archives.delete(archiveKey)
          }
          const result=await loader(options);guard()
          if(options.epoch+2n<=options.currentEpoch&&typeof result.blockHash==='string'&&['locked','unlock','weight','activity','personal','system','eligible','reward'].every(k=>typeof result[k]==='bigint')&&(options.epoch===0n||typeof result.delta==='bigint')&&(options.epoch<2n||typeof result.target==='bigint'))archives.set(archiveKey,result)
          return result
        },
        async finish(viewKey,state){
          guard();const check=await getBlock(blockNumber);guard()
          if(check?.number!==blockNumber||check.hash!==anchor.hash){scopes.delete(key);views.delete(viewKey);throw Error('Chain changed during history load')}
          views.set(viewKey,state)
        },
      }
    },
  }
}
export const historySession=createHistorySession()
export const personalHistoryKey=(address,epoch,block)=>`personal:${address.toLowerCase()}:${epoch}:${block}`
export const networkHistoryKey='network:latest-observation'
