import {test} from 'node:test'
import assert from 'node:assert/strict'
import {claimStatus,deadlineState,loadClaimSnapshot,averageRemainingDays,remainingUnclaimed,loadEpochPage} from './rewardIntelligence.js'
import {boundedRange,normalizeEvents,validateAnchors} from '../scripts/index-core.mjs'
const base={epoch:27n,deadline:1000n,timestamp:900n,eligible:100n,ratio:2500n,claimed:0n,reported:25n,paused:false}
test('Positive previous entitlement',()=>assert.equal(claimStatus(base).status,'open'))
test('Recorded claim cannot be claimed again',()=>assert.equal(claimStatus({...base,claimed:20n,reported:5n}).status,'claimed'))
test('Pause prevents open status',()=>assert.equal(claimStatus({...base,paused:true}).status,'paused'))
test('No reward is distinct from unavailable',()=>assert.equal(claimStatus({...base,eligible:0n,reported:0n}).status,'none'))
test('Reject inconsistent entitlement',()=>assert.throws(()=>claimStatus({...base,reported:1n})))
test('Reject ended snapshot',()=>assert.throws(()=>claimStatus({...base,timestamp:1000n})))
test('48-hour deadline threshold and expiry',()=>{assert.equal(deadlineState(172800000,0).urgent,true);assert.equal(deadlineState(172800001,0).urgent,false);assert.equal(deadlineState(100,100).ended,true)})
test('First epoch has no claim',async()=>{const result=await loadClaimSnapshot({read:async n=>({currentEpoch:0n,epochTimestampEnd:1000n,paused:false,getUserCurrentClaimableRewards:0n})[n],getBlock:async()=>({timestamp:900n}),address:'x',epoch:0n,blockNumber:1n});assert.equal(result.status,'first')})
test('Claim reads pinned and old history distinguished',async()=>{const result=await loadClaimSnapshot({read:async(n,args,b)=>{assert.equal(b,9n);return ({currentEpoch:28n,epochTimestampEnd:1000n,paused:false,getUserCurrentClaimableRewards:25n,userEligibleRewardsForEpoch:100n,getPersonalUtilizationRatio:2500n,userClaimedRewardsForEpoch:args[1]===26n?25n:0n})[n]},getBlock:async b=>{assert.equal(b,9n);return {timestamp:900n}},address:'x',epoch:28n,blockNumber:9n});assert.equal(result.status,'open');assert.equal(result.history[0].status,'claimed');assert.equal(result.history[1].status,'expired')})
test('Average lock ratio and empty network',()=>{assert.equal(averageRemainingDays(100n,50n),365);assert.equal(averageRemainingDays(0n,0n),null);assert.throws(()=>averageRemainingDays(10n,11n))})
test('Unreclaimed emissions never negative',()=>{assert.equal(remainingUnclaimed(100n,40n),60n);assert.throws(()=>remainingUnclaimed(40n,100n))})
const read=async(n,args,b)=>{assert.equal(b,99n);return ({currentEpoch:3n,satelliteEmissionsController:'controller',getSystemUtilizationRatio:4000n,emissionsForEpoch:40n,totalClaimedRewardsForEpoch:10n,totalBondedBalanceAtEpochEnd:100n,epochTimestampEnd:1000n,getUnclaimedRewardsForEpoch:90n})[n]}
const readController=async(a,n,args,b)=>{assert.equal(a,'controller');assert.equal(b,99n);return n==='getEmissionsAtEpoch'?100n:20n}
test('Epoch page separates open, claimable, closed and excludes future',async()=>{const rows=await loadEpochPage({read,readController,epoch:3n,blockNumber:99n});assert.deepEqual(rows.map(r=>r.status),['current','claim window','closed','closed']);assert.equal(rows[1].remaining,null);assert.equal(rows[2].remaining,70n)})
test('Failed historical read remains unavailable',async()=>{const rows=await loadEpochPage({read:async(n,a,b)=>{if(n==='emissionsForEpoch'&&a[0]===1n)throw Error('RPC');return read(n,a,b)},readController,epoch:3n,blockNumber:99n});assert.equal(rows[2].status,'unavailable')})
test('Failed reclaim read does not become zero',async()=>{const rows=await loadEpochPage({read,readController:async(a,n,args,b)=>{if(n==='getReclaimedEmissions')throw Error('RPC');return readController(a,n,args,b)},epoch:3n,blockNumber:99n});assert.equal(rows[2].remaining,null)})
test('Sample range bounded',()=>{assert.deepEqual(boundedRange(100n,10n,20n),{from:71n,to:80n});assert.throws(()=>boundedRange(100n,10001n))})
const log={blockNumber:80n,blockHash:'hash',transactionHash:'tx',logIndex:1,eventName:'Deposit',args:{provider:'0xABC',value:5n,ts:9n,locktime:10n,deposit_type:1}}
test('Event normalization deduplicates and preserves raw amounts',()=>{const rows=normalizeEvents([log,log],71n,80n);assert.equal(rows.length,1);assert.equal(rows[0].amount,'5');assert.equal(rows[0].account,'0xabc')})
test('Reject removed and conflicting logs',()=>{assert.throws(()=>normalizeEvents([{...log,removed:true}],71n,80n));assert.throws(()=>normalizeEvents([log,{...log,args:{...log.args,value:6n}}],71n,80n))})
test('Reorg anchor mismatch aborts',()=>{validateAnchors({hash:'a',number:1n},{hash:'a',number:1n});assert.throws(()=>validateAnchors({hash:'a',number:1n},{hash:'b',number:1n}))})

test('Claim card can omit unused old history reads',async()=>{
  const seen=[];const result=await loadClaimSnapshot({read:async(n,args)=>{seen.push([n,args]);return ({currentEpoch:28n,epochTimestampEnd:1000n,paused:false,getUserCurrentClaimableRewards:25n,userEligibleRewardsForEpoch:100n,getPersonalUtilizationRatio:2500n,userClaimedRewardsForEpoch:0n})[n]},getBlock:async()=>({timestamp:900n}),address:'x',epoch:28n,blockNumber:9n,includeHistory:false})
  assert.equal(result.status,'open');assert.deepEqual(result.history,[]);assert.equal(seen.filter(([n])=>n==='getPersonalUtilizationRatio').length,1)
})
