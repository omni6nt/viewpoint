// Bounded local proof of concept. No signing, database server or external API.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createPublicClient,http,parseAbi,parseAbiItem} from 'viem'
import {boundedRange,normalizeEvents,validateAnchors} from './index-core.mjs'
const address='0x635bBD1367B66E7B16a21D6E5A63C812fFC00617'
const rpc=process.env.VIEWPOINT_RPC||'https://rpc.intuition.systems'
const client=createPublicClient({transport:http(rpc,{timeout:15000,retryCount:1})})
if(await client.getChainId()!==1155) throw new Error('Wrong RPC chain')
const span=BigInt(process.argv[2]||'1000')
const {from,to}=boundedRange(await client.getBlockNumber({cacheTime:0}),span)
const anchor=await client.getBlock({blockNumber:to})
const start=await client.getBlock({blockNumber:from})
const cache=path.join(os.tmpdir(),'viewpoint-index-prototype')
fs.mkdirSync(cache,{recursive:true})
const output=path.join(cache,`1155-${from}-${to}-${anchor.hash}.json`)
if(fs.existsSync(output)) {console.log('Existing cache for the same range and end-block hash:',output);process.exit(0)}
const events=[parseAbiItem('event Deposit(address indexed provider,uint256 value,uint256 indexed locktime,uint8 deposit_type,uint256 ts)'),parseAbiItem('event Withdraw(address indexed provider,uint256 value,uint256 ts)')]
let logs=[]
for(let a=from;a<=to;a+=500n){
  const b=a+499n<to?a+499n:to
  for(const event of events) logs.push(...await client.getLogs({address,event,fromBlock:a,toBlock:b,strict:true}))
}
const rows=normalizeEvents(logs,from,to)
const abi=parseAbi(['function totalLocked() view returns (uint256)','function totalBondedBalance() view returns (uint256)','function locked(address) view returns (int128 amount,uint256 end)','function balanceOf(address) view returns (uint256)'])
const read=(functionName,args=[])=>client.readContract({address,abi,functionName,args,blockNumber:to})
const [totalLocked,totalBonded]=await Promise.all([read('totalLocked'),read('totalBondedBalance')])
const accounts=[...new Set(rows.map(r=>r.account))]
const sample=[]
for(const account of accounts.slice(0,25)){
  const [[locked,end],weight]=await Promise.all([read('locked',[account]),read('balanceOf',[account])])
  sample.push({account,locked:locked.toString(),unlock:end.toString(),weight:weight.toString()})
}
validateAnchors(start,await client.getBlock({blockNumber:from}));validateAnchors(anchor,await client.getBlock({blockNumber:to}))
const payload={schema:1,chainId:1155,contract:address,from:from.toString(),to:to.toString(),startHash:start.hash,endHash:anchor.hash,timestamp:anchor.timestamp.toString(),totalLocked:totalLocked.toString(),totalBonded:totalBonded.toString(),coverage:'Bounded event sample only; not a complete holder index or reconstructed supply. Account state sampled at end block.',eventCount:rows.length,observedAccounts:accounts.length,sampledAccounts:sample.length,events:rows,positions:sample}
fs.writeFileSync(output,JSON.stringify(payload,null,2),{flag:'wx'})
console.log(JSON.stringify({output,from:payload.from,to:payload.to,eventCount:rows.length,observedAccounts:accounts.length,sampledAccounts:sample.length,totalLocked:payload.totalLocked,totalBonded:payload.totalBonded},null,2))
