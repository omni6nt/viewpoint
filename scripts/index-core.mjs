export function boundedRange(head, span=1000n, confirmations=20n) {
  if (span<1n||span>10000n||confirmations<0n||head<confirmations) throw new Error('Invalid sample range')
  const to=head-confirmations
  return {from:to+1n>span?to+1n-span:0n,to}
}
export function normalizeEvents(logs,from,to) {
  const unique=new Map()
  for(const log of logs){
    if(log.removed||log.blockNumber==null||log.blockNumber<from||log.blockNumber>to||log.logIndex==null||!log.blockHash||!log.transactionHash||!log.args?.provider) throw new Error('Incomplete or out-of-range log')
    const id=`${log.blockHash}:${log.logIndex}`
    const row={id,block:log.blockNumber.toString(),blockHash:log.blockHash,transaction:log.transactionHash,index:log.logIndex,kind:log.eventName,account:log.args.provider.toLowerCase(),amount:log.args.value.toString(),timestamp:log.args.ts.toString(),unlock:log.args.locktime?.toString()??null,depositType:log.args.deposit_type??null}
    if(unique.has(id)&&JSON.stringify(unique.get(id))!==JSON.stringify(row)) throw new Error('Conflicting duplicate log')
    unique.set(id,row)
  }
  return [...unique.values()].sort((a,b)=>BigInt(a.block)<BigInt(b.block)?-1:BigInt(a.block)>BigInt(b.block)?1:a.index-b.index)
}
export function validateAnchors(before,after){
  if(!before.hash||before.hash!==after.hash||before.number!==after.number) throw new Error('Chain changed; discard sample and retry')
}
