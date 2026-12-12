import {test} from 'node:test'
import assert from 'node:assert/strict'
import {initialPublicDataset,decodePublicDataset,encodePublicDataset,publicHistoryView,syncPublicNetwork,PUBLIC_CHAIN,BASE_RECHECK_INTERVAL} from './publicNetworkHistory.js'
import {readPublicHistory,writePublicHistory} from './publicHistoryStore.js'
import {networkSummary} from './obsidianHistoryView.js'
import {findEpochEndBlock} from './historicalAnalytics.js'
const seed=initialPublicDataset()
const clone=()=>decodePublicDataset(encodePublicDataset(seed))
const hash=n=>'0x'+n.toString(16).padStart(64,'0')
const fixture=({epoch=28n,elapsed=60n,previous=clone(),forceReclaim=false,changeAnchor=false,controller=seed.controller,failReclaim=null,failRow=null,chain=PUBLIC_CHAIN,signal,changeHead=false}={})=>{
  const blockNumber=seed.anchor.number+100n+elapsed, timestamp=seed.anchor.timestamp+elapsed
  let headReads=0;const reads=[],reclaims=[]
  const getBlock=async n=>n===seed.anchor.number?{...seed.anchor,hash:changeAnchor?hash(n):seed.anchor.hash}:({number:n,timestamp,hash:changeHead&&++headReads>1?hash(n+1n):hash(n)})
  const makeRow=e=>{
    const original=seed.rows.find(r=>r.epoch===e)
    if(original)return {...original,status:'closed'}
    const scheduled=100000n,ratio=4000n,adjusted=40000n,claimed=e===epoch?0n:25000n,unclaimed=scheduled-claimed
    return {epoch:e,ratio,scheduled,adjusted,claimed,weight:200000n,end:seed.anchor.timestamp-10n+(e-27n)*1209600n,status:e===epoch?'current':e+1n===epoch?'claim window':'closed',unclaimed,reclaimed:0n,remaining:unclaimed}
  }
  const run=()=>syncPublicNetwork({previous,epoch,blockNumber,getBlock,getChainId:async()=>chain,signal,forceReclaim,read:async(n,_args,b)=>{assert.equal(b,blockNumber);if(n==='currentEpoch')return epoch;if(n==='satelliteEmissionsController')return controller;throw Error('unexpected getter')},readController:async(a,n,[e],b)=>{assert.equal(a,controller);assert.equal(n,'getReclaimedEmissions');assert.equal(b,blockNumber);reclaims.push(e);if(e===failReclaim)throw Error('RPC');const r=seed.rows.find(row=>row.epoch===e);return e===0n?r.reclaimed+1n:r.reclaimed},loadRow:async e=>{reads.push(e);if(e===failRow)throw Error('RPC');return makeRow(e)}})
  return {run,reads,reclaims,blockNumber,timestamp}
}
test('bundled public seed reproduces all six audited totals exactly',()=>{
  assert.equal(seed.rows.length,27);assert.deepEqual(seed.rows.map(r=>r.epoch),Array.from({length:27},(_,i)=>BigInt(i)))
  const {totals,covered,expected}=networkSummary(seed.rows,28n);assert.equal(covered,27);assert.equal(expected,27)
  assert.deepEqual(Object.fromEntries(Object.entries(totals).map(([k,v])=>[k,v.toString()])),{scheduled:'77596153846153846153846143',adjusted:'62501769230769230769230750',claimed:'53108509854755391540615685',unclaimed:'24487643991398454613230458',reclaimed:'10015932176930205333044360',remaining:'14471711814468249280186098'})
})
test('cache serializes exact decimal strings and restores BigInt without precision loss',()=>assert.deepEqual(decodePublicDataset(encodePublicDataset(seed)),seed))
test('seed view is explicitly stored, dated and contains closed rows only',()=>{const v=publicHistoryView(seed);assert.equal(v.status,'cached');assert.equal(v.observedAt,Number(seed.anchor.timestamp)*1000);assert.equal(v.rows.length,27);assert.ok(v.rows.every(r=>r.status==='closed'))})
test('personal fields and arbitrary metadata are rejected at every persistence boundary',async()=>{
  const raw=encodePublicDataset(seed);assert.throws(()=>decodePublicDataset({...raw,wallet:'private'}));assert.throws(()=>decodePublicDataset({...raw,rows:[{...raw.rows[0],address:'private'}]}));assert.throws(()=>decodePublicDataset({...raw,anchor:{...raw.anchor,wallet:'private'}}));await assert.rejects(writePublicHistory({...seed,wallet:'private'},null))
})
test('bad chain, duplicates, future rows, incorrect accounting and bad timestamps are rejected',()=>{
  const raw=encodePublicDataset(seed),r=raw.rows[0];for(const v of [{...raw,chainId:1},{...raw,rows:[r,r]},{...raw,rows:[{...r,epoch:'27'}]},{...raw,rows:[{...r,remaining:'1'}]},{...raw,rows:[{...r,baseTime:'1'}]}])assert.throws(()=>decodePublicDataset(v))
})
test('ordinary sync loads only active and open-claim epochs; old aggregates reused',async()=>{const f=fixture();const result=await f.run();assert.deepEqual(f.reads,[28n,27n]);assert.equal(f.reclaims.length,0);assert.equal(result.dataset.rows.length,27);assert.equal(result.state.rows.length,29);assert.equal(result.state.rows[0].claimed,null);assert.equal(result.state.rows[1].unclaimed,null);assert.equal(result.state.status,'ready')})
test('reclamation changes are refreshed separately, without fetching all historical base data',async()=>{const f=fixture({forceReclaim:true});const r=await f.run();assert.deepEqual(f.reads,[28n,27n]);assert.equal(f.reclaims.length,27);assert.equal(r.dataset.rows[0].reclaimed,seed.rows[0].reclaimed+1n);assert.equal(r.dataset.rows[0].remaining,seed.rows[0].remaining-1n);assert.equal(r.dataset.rows[0].baseBlock,seed.anchor.number);assert.equal(r.dataset.rows[0].reclaimBlock,f.blockNumber)})
test('failed reclaim keeps last known exact value and old observation time',async()=>{const f=fixture({forceReclaim:true,failReclaim:0n});const r=await f.run();assert.equal(r.state.status,'partial');assert.equal(r.state.reclaimStale,true);assert.deepEqual(r.dataset.rows[0],seed.rows[0])})
test('epoch rollover adds only the newly settled closed epoch and never saves open or active claims',async()=>{const f=fixture({epoch:29n,elapsed:345600n});const r=await f.run();assert.deepEqual(f.reads,[29n,28n,27n]);assert.equal(r.dataset.rows.length,28);assert.equal(r.dataset.rows.at(-1).epoch,27n);assert.ok(r.dataset.rows.every(row=>row.epoch+2n<=29n));assert.equal(r.state.rows.find(row=>row.epoch===28n).status,'claim window')})
test('missing closed epoch is excluded instead of stored as zero and retried on subsequent sync',async()=>{const prev=clone();prev.rows=prev.rows.filter(r=>r.epoch!==0n);const f=fixture({previous:prev,failRow:0n});const r=await f.run();assert.equal(r.state.status,'partial');assert.equal(r.dataset.rows.length,26);assert.equal(r.state.rows.find(row=>row.epoch===0n).status,'unavailable');assert.ok(f.reads.includes(0n))})
test('periodic full recheck rereads closed base fields',async()=>{const f=fixture({elapsed:BASE_RECHECK_INTERVAL+1n});await f.run();assert.equal(f.reads.length,29)})
test('noncanonical cached anchor triggers rebuild; no old fields trusted',async()=>{const f=fixture({changeAnchor:true});const r=await f.run();assert.equal(f.reads.length,29);assert.equal(r.dataset.rows[0].baseBlock,f.blockNumber)})
test('controller change triggers complete refresh',async()=>{const f=fixture({controller:'0x'+'12'.repeat(20)});const r=await f.run();assert.equal(f.reads.length,29);assert.equal(r.dataset.controller,'0x'+'12'.repeat(20))})
test('wrong chain and changed current anchor cannot publish a dataset',async()=>{await assert.rejects(fixture({chain:1}).run(),/Wrong chain/);await assert.rejects(fixture({changeHead:true}).run(),/Chain changed/)})
test('aborted sync does not perform row reads',async()=>{const c=new AbortController();c.abort();const f=fixture({signal:c.signal});await assert.rejects(f.run(),/Cancelled/);assert.equal(f.reads.length,0)})
test('restricted or absent IndexedDB degrades to seed and memory',async()=>{assert.equal(await readPublicHistory(null),null);assert.equal(await writePublicHistory(seed,null),false);const denied={open(){throw Error('denied')}};assert.equal(await readPublicHistory(denied),null);assert.equal(await writePublicHistory(seed,denied),false)})
test('public boundary hint reduces archive search while verifying adjacent blocks',async()=>{let calls=0;const getBlock=async n=>{calls++;return {number:n,timestamp:n*10n,hash:hash(n)}};const b=await findEpochEndBlock({getBlock,blockNumber:100000n,end:543219n,hint:54321n});assert.equal(b.number,54321n);assert.ok(calls<=5)})
test('incorrect boundary hint falls back to actual search',async()=>{const getBlock=async n=>({number:n,timestamp:n*10n,hash:hash(n)});const b=await findEpochEndBlock({getBlock,blockNumber:100000n,end:543219n,hint:2n});assert.equal(b.number,54321n)})
