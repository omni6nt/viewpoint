import test from 'node:test'
import assert from 'node:assert/strict'
import { personalPageRange, rewardHistoryStatus, loadPersonalHistory, findEpochEndBlock, loadArchivedPosition, loadClosedEmissionsTotals, loadFullPersonalHistory, summarizePersonalHistory } from './historicalAnalytics.js'
const address = '0x1111111111111111111111111111111111111111'
const vault = '0x2222222222222222222222222222222222222222'
const controller = '0x3333333333333333333333333333333333333333'
const blockNumber = 100n
const epoch = 28n
function personalFixture(overrides = {}) {
  const calls=[]
  const defaults={currentEpoch:epoch,multiVault:vault,userBondedBalanceAtEpochEnd:500n,getPersonalUtilizationRatio:2500n,getSystemUtilizationRatio:4000n,userEligibleRewardsForEpoch:100n,userClaimedRewardsForEpoch:0n,epochTimestampEnd:1000n}
  const read=async(name,args,block)=>{calls.push([name,args,block]);const value=Object.hasOwn(overrides,name)?overrides[name]:defaults[name];return typeof value==='function'?value(args):value}
  const readVault=async(v,name,args,block)=>{assert.equal(v,vault);calls.push([name,args,block]);return args[1]*10n-300n}
  return {calls,read,readVault,address,epoch,blockNumber}
}
function networkFixture(overrides={}) {
  const calls=[]
  const base={currentEpoch:4n,satelliteEmissionsController:controller,totalClaimedRewardsForEpoch:30n,getUnclaimedRewardsForEpoch:70n,emissionsForEpoch:100n,getSystemUtilizationRatio:10000n,getEmissionsAtEpoch:100n,getReclaimedEmissions:20n}
  function value(name,args,block){calls.push([name,args,block]);const v=Object.hasOwn(overrides,name)?overrides[name]:base[name];return typeof v==='function'?v(args):v}
  return {calls,read:async(...args)=>value(...args),readController:async(a,...args)=>{assert.equal(a,controller);return value(...args)},epoch:4n,blockNumber}
}
const blocks = n => ({number:n,timestamp:n*10n,hash:`hash${n}`})

test('Personal pagination covers epoch zero through current exactly once',()=>{
  const all=Array.from({length:5},(_,p)=>personalPageRange(28n,p)).flat()
  assert.deepEqual(all,Array.from({length:29},(_,i)=>BigInt(28-i)))
})
test('Invalid and future personal pages are rejected',()=>{
  assert.throws(()=>personalPageRange(28n,5));assert.throws(()=>personalPageRange(28n,-1));assert.throws(()=>personalPageRange(28n,0,0));assert.deepEqual(personalPageRange(0n,0),[0n])
})
test('Personal rows are block-pinned and keep signed activity',async()=>{
  const f=personalFixture();const rows=await loadPersonalHistory(f);assert.equal(rows.length,6);assert.equal(rows[0].epoch,28n);assert.equal(rows[0].activity,-20n);assert.equal(rows[0].delta,10n);assert.equal(rows[0].reward,25n);assert.ok(f.calls.every(c=>c[2]===100n));assert.equal(f.calls.filter(c=>c[0]==='getUserUtilizationInEpoch').length,7)
})
test('Historical getter failure does not erase independent claim record',async()=>{
  const f=personalFixture({userClaimedRewardsForEpoch:39n,getPersonalUtilizationRatio:()=>{throw Error('pruned')},userEligibleRewardsForEpoch:()=>{throw Error('pruned')}});f.readVault=async()=>{throw Error('pruned')};const [r]=await loadPersonalHistory({...f,page:1});assert.equal(r.claimed,39n);assert.equal(r.reward,null);assert.equal(r.activity,null);assert.equal(r.delta,null);assert.equal(r.status,'Claim recorded')
})
test('Zero values stay distinct from missing and epoch zero has no prior delta',async()=>{
  const f=personalFixture({userEligibleRewardsForEpoch:0n});f.readVault=async()=>0n;const rows=await loadPersonalHistory({...f,page:4});const r=rows.at(-1);assert.equal(r.epoch,0n);assert.equal(r.activity,0n);assert.equal(r.delta,null);assert.equal(r.reward,0n);assert.equal(r.target,null);assert.equal(r.unclaimedEstimate,0n)
})
test('Invalid ratio is unavailable; no invented reward estimate',async()=>{
  const [r]=await loadPersonalHistory(personalFixture({getPersonalUtilizationRatio:10001n}));assert.equal(r.personal,null);assert.equal(r.reward,null)
})
test('Wallet epoch mismatch stops reads',async()=>{
  const f=personalFixture({currentEpoch:29n});await assert.rejects(loadPersonalHistory(f),/mismatch/);assert.equal(f.calls.length,1)
})
test('Closed reward estimate is not presented as an actual missed payout',()=>{
  assert.match(rewardHistoryStatus({epoch:1n,currentEpoch:4n,claimed:0n,reward:5n}),/positive estimate/);assert.match(rewardHistoryStatus({epoch:1n,currentEpoch:4n,claimed:0n,reward:null}),/unavailable/);assert.match(rewardHistoryStatus({epoch:3n,currentEpoch:4n,claimed:0n,reward:5n}),/Claim window/)
})
test('Archived search chooses last block at or before epoch end',async()=>{
  const b=await findEpochEndBlock({getBlock:async n=>blocks(n),blockNumber,end:455n});assert.equal(b.number,45n);assert.equal(b.timestamp,450n)
})
test('Archived search rejects future end, missing state and changed anchors',async()=>{
  await assert.rejects(findEpochEndBlock({getBlock:async n=>blocks(n),blockNumber,end:1000n}));await assert.rejects(findEpochEndBlock({getBlock:async()=>{throw Error('RPC')},blockNumber,end:450n}));let seen=0;await assert.rejects(findEpochEndBlock({getBlock:async n=>({...blocks(n),hash:n===100n?`anchor${++seen}`:`hash${n}`}),blockNumber,end:455n}),/changed/)
})
test('Archived state uses historical block, never current locked principal',async()=>{
  const calls=[];const read=async(name,args,b)=>{calls.push([name,b]);return ({currentEpoch:b===100n?4n:2n,epochTimestampEnd:455n,multiVault:vault,locked:{amount:120n,end:800n},balanceOf:45n})[name]};const data=await loadArchivedPosition({read,readVault:async(v,n,a,b)=>{assert.equal(b,45n);return a[1]*10n},getBlock:async n=>blocks(n),address,epoch:2n,currentEpoch:4n,blockNumber,end:455n});assert.equal(data.locked,120n);assert.equal(data.weight,45n);assert.equal(data.delta,10n);assert.equal(data.blockNumber,45n);assert.ok(calls.filter(c=>c[0]==='locked'||c[0]==='balanceOf').every(c=>c[1]===45n))
})
test('Archived reads reject wrong historical epoch',async()=>{
  await assert.rejects(loadArchivedPosition({read:async(n)=>n==='epochTimestampEnd'?455n:4n,readVault:async()=>0n,getBlock:async n=>blocks(n),address,epoch:2n,currentEpoch:4n,blockNumber,end:455n}),/mismatch/)
})
test('All closed emissions summed with exact integer arithmetic and pinned reads',async()=>{
  const f=networkFixture();const progress=[];const r=await loadClosedEmissionsTotals({...f,onProgress:(a,b)=>progress.push([a,b])});assert.equal(r.expected,3);assert.equal(r.covered,3);assert.equal(r.adjustedCovered,3);assert.deepEqual(r.totals,{scheduled:300n,claimed:90n,unclaimed:210n,reclaimed:60n,remaining:150n,adjusted:300n});assert.ok(f.calls.every(c=>c[2]===100n));assert.ok(f.calls.filter(c=>c[1].length).every(c=>c[1][0]<=2n));assert.deepEqual(progress,[[1,3],[2,3],[3,3]])
})
test('Reclaim failure excludes row from core totals, not adjusted coverage',async()=>{
  const r=await loadClosedEmissionsTotals(networkFixture({getReclaimedEmissions:([e])=>{if(e===1n)throw Error('RPC');return 20n}}));assert.deepEqual(r.missing,[1n]);assert.equal(r.covered,2);assert.equal(r.totals.remaining,100n);assert.equal(r.adjustedCovered,3)
})
test('Inconsistent scheduled-minus-claimed and excessive reclaim are excluded',async()=>{
  const r=await loadClosedEmissionsTotals(networkFixture({getUnclaimedRewardsForEpoch:([e])=>e===0n?71n:70n,getReclaimedEmissions:([e])=>e===1n?71n:20n}));assert.deepEqual(r.missing,[0n,1n]);assert.equal(r.totals.remaining,50n)
})
test('Adjusted coverage is separately checked against utilization formula',async()=>{
  const r=await loadClosedEmissionsTotals(networkFixture({getSystemUtilizationRatio:([e])=>e===2n?4000n:10000n}));assert.equal(r.covered,3);assert.deepEqual(r.adjustedMissing,[2n]);assert.equal(r.totals.adjusted,200n)
})
test('No closed epochs and scan limit handled explicitly',async()=>{
  const f=networkFixture({currentEpoch:1n});const r=await loadClosedEmissionsTotals({...f,epoch:1n});assert.equal(r.expected,0);assert.equal(r.totals.remaining,0n);assert.equal(f.calls.length,1);await assert.rejects(loadClosedEmissionsTotals({...networkFixture({currentEpoch:514n}),epoch:514n}),/scan limit/)
})

function fullFixture() {
  const epoch=9n,blockNumber=95n,calls=[]
  const read=async(name,args,b)=>{
    calls.push([name,args,b])
    const e=args.at(-1)
    if(name==='currentEpoch')return b/10n
    if(name==='multiVault')return vault
    if(name==='epochTimestampEnd')return (e+1n)*100n-1n
    if(name==='locked')return {amount:600n,end:2000n}
    if(name==='balanceOf'||name==='userBondedBalanceAtEpochEnd')return 300n
    if(name==='getPersonalUtilizationRatio'){
      if(b===blockNumber&&e<7n&&e>=2n)throw Error('old activity unavailable')
      return 10000n
    }
    if(name==='getSystemUtilizationRatio')return 4000n
    if(name==='userEligibleRewardsForEpoch')return 100n
    if(name==='userClaimedRewardsForEpoch')return b===blockNumber?e*10n:3n
    throw Error('Unexpected getter')
  }
  const readVault=async(v,n,args,b)=>{if(b===blockNumber&&args[1]<7n)throw Error('old activity unavailable');return args[1]*10n}
  return {epoch,blockNumber,calls,read,readVault,address,getBlock:async n=>blocks(n)}
}
test('One full-history request traverses all epochs and archives every ended epoch',async()=>{
  const f=fullFixture(),progress=[];const rows=await loadFullPersonalHistory({...f,onProgress:p=>progress.push([p.phase,p.done,p.expected])})
  assert.deepEqual(rows.map(r=>r.epoch),Array.from({length:10},(_,i)=>BigInt(9-i)))
  assert.equal(rows[0].archive,undefined);assert.ok(rows.slice(1).every(r=>r.archiveStatus==='ready'))
  assert.deepEqual(progress.slice(0,2),[['records',6,10],['records',10,10]])
  assert.deepEqual(progress.at(-1),['archive',9,9])
})
test('Archived activity and utilization recover missing values without rewriting snapshot claims',async()=>{
  const f=fullFixture();const rows=await loadFullPersonalHistory(f),r=rows.find(r=>r.epoch===4n)
  assert.equal(r.activity,null);assert.equal(r.personal,null);assert.equal(r.reward,null)
  assert.equal(r.archive.blockNumber,49n);assert.equal(r.archive.activity,40n);assert.equal(r.archive.delta,10n)
  assert.equal(r.archive.personal,10000n);assert.equal(r.archive.reward,100n);assert.equal(r.archive.target,3n)
  assert.equal(r.claimed,40n);assert.equal(r.target,30n)
  assert.ok(f.calls.some(([name,args,b])=>name==='getPersonalUtilizationRatio'&&args[1]===4n&&b===49n))
})
test('Archive failure preserves independently recorded claims and reports incomplete coverage',async()=>{
  const f=fullFixture();const rows=await loadFullPersonalHistory({...f,getBlock:async()=>{throw Error('archive unavailable')}})
  assert.ok(rows.slice(1).every(r=>r.archiveStatus==='unavailable'&&r.archive===null))
  const s=summarizePersonalHistory(rows,f.epoch);assert.equal(s.claimedTotal,450n);assert.equal(s.claimCoverage,10);assert.equal(s.lockedCoverage,0);assert.equal(s.activityCoverage,3)
})
test('Lifetime summary counts only distinct in-range claims and preserves true zero',()=>{
  const rows=[{epoch:0n,claimed:0n,activity:0n,personal:10000n,archive:{locked:0n}},{epoch:1n,claimed:null},{epoch:2n,claimed:7n},{epoch:2n,claimed:7n},{epoch:99n,claimed:500n}]
  const s=summarizePersonalHistory(rows,2n);assert.equal(s.claimCoverage,2);assert.equal(s.claimedTotal,7n);assert.equal(s.lockedCoverage,1);assert.equal(s.activityCoverage,1)
  assert.equal(summarizePersonalHistory([],2n).claimedTotal,null)
  assert.equal(summarizePersonalHistory([rows[0]],0n).claimedTotal,0n)
})
test('Full history cancellation stops the next page and archival phase',async()=>{
  const f=fullFixture(),controller=new AbortController();let updates=0
  await assert.rejects(loadFullPersonalHistory({...f,signal:controller.signal,onProgress:()=>{updates++;controller.abort()}}),/cancelled/)
  assert.equal(updates,1);assert.ok(f.calls.every(c=>c[2]===f.blockNumber))
})
test('Archived block search may reuse midpoints but revalidates selected blocks and anchor',async()=>{
  const blockCache=new Map(),seen=[];const getBlock=async n=>{seen.push(n);return blocks(n)}
  const args={getBlock,blockNumber:100n,end:455n,blockCache}
  await findEpochEndBlock(args);const before=seen.length;const result=await findEpochEndBlock(args)
  assert.equal(result.number,45n);assert.ok(seen.length-before<before);assert.ok(seen.slice(before).includes(100n));assert.ok(seen.slice(before).includes(45n));assert.ok(seen.slice(before).includes(46n))
})
test('Full history refuses excessive scans before any RPC reads',async()=>{
  const f=fullFixture();await assert.rejects(loadFullPersonalHistory({...f,epoch:512n}),/scan limit/);assert.equal(f.calls.length,0)
})

test('Archive-first mode avoids old snapshot utilization reads and preserves recovered values',async()=>{
  const f=fullFixture();const rows=await loadFullPersonalHistory({...f,archiveFirst:true})
  assert.ok(!f.calls.some(([n,a,b])=>n==='getPersonalUtilizationRatio'&&b===f.blockNumber&&a[1]>=2n&&a[1]+2n<f.epoch))
  assert.ok(rows.slice(1).every(r=>r.archive?.personal===10000n));assert.equal(rows.find(r=>r.epoch===4n).claimed,40n)
})
test('Archive-first mode tries direct historical getters if archive unavailable',async()=>{
  const f=fullFixture();const rows=await loadFullPersonalHistory({...f,archiveFirst:true,getBlock:async()=>{throw Error('archive unavailable')}})
  assert.ok(f.calls.some(([n,a,b])=>n==='getPersonalUtilizationRatio'&&b===f.blockNumber&&a[1]===4n))
  assert.equal(rows.find(r=>r.epoch===4n).personal,null);assert.equal(rows.find(r=>r.epoch===4n).claimed,40n)
})

test('bounded parallel archival recovery preserves every row and emits full progress',async()=>{const f=fullFixture(),updates=[];let active=0,peak=0;const rows=await loadFullPersonalHistory({...f,archiveConcurrency:3,archiveLoader:async(options,loader)=>{active++;peak=Math.max(active,peak);try{return await loader(options)}finally{active--}},onProgress:p=>updates.push([p.phase,p.done,p.expected])});assert.equal(rows.length,10);assert.equal(peak,3);assert.ok(rows.slice(1).every(r=>r.archiveStatus==='ready'));assert.deepEqual(updates.at(-1),['archive',9,9])})

test('verified settled rows skip historical contract reads but active and claim-window rows refresh',async()=>{
  const cold=fullFixture(),original=await loadFullPersonalHistory({...cold,archiveFirst:true})
  const warm=fullFixture(),rows=await loadFullPersonalHistory({...warm,archiveFirst:true,cachedRows:original})
  assert.deepEqual(rows,original)
  assert.ok(warm.calls.length<cold.calls.length)
  assert.ok(warm.calls.some(([n,a,b])=>n==='userClaimedRewardsForEpoch'&&a[1]===9n&&b===warm.blockNumber))
  assert.ok(warm.calls.some(([n,a,b])=>n==='userClaimedRewardsForEpoch'&&a[1]===8n&&b===warm.blockNumber))
  assert.ok(!warm.calls.some(([n,a,b])=>n==='userBondedBalanceAtEpochEnd'&&a[1]===4n&&b===warm.blockNumber))
})
