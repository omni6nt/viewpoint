import { calculatePersonalRewards, calculateAdjustedEmissions } from './trustBondingMath.js'

export const PERSONAL_PAGE_SIZE = 6
const MAX_TOTAL_EPOCHS = 512n
const nonnegative = v => typeof v === 'bigint' && v >= 0n
const signed = v => typeof v === 'bigint'
const ratio = v => nonnegative(v) && v <= 10000n

// Preserve each successful read even when another historical getter reverts.
async function optional(call, valid = nonnegative) {
  try { const value = await call(); return valid(value) ? value : null }
  catch { return null }
}
async function assertSnapshot(read, epoch, blockNumber) {
  if (!nonnegative(epoch) || !nonnegative(blockNumber) || blockNumber === 0n ||
      await read('currentEpoch', [], blockNumber) !== epoch) throw new Error('Snapshot epoch mismatch')
}
export function personalPageRange(epoch, page, size = PERSONAL_PAGE_SIZE) {
  if (!nonnegative(epoch) || !Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(size) || size < 1 || size > 12) throw new Error('Invalid history page')
  const lastPage = epoch / BigInt(size)
  if (BigInt(page) > lastPage) throw new Error('Page outside epoch history')
  const rows = []
  for (let e = epoch - BigInt(page)*BigInt(size); e >= 0n && rows.length < size; e--) rows.push(e)
  return rows
}
export function rewardHistoryStatus({epoch, currentEpoch, claimed, reward}) {
  if (epoch === currentEpoch) return 'Current epoch — estimated'
  if (claimed === null) return 'Claim record unavailable'
  if (claimed > 0n) return 'Claim recorded'
  if (epoch + 1n === currentEpoch) return 'Claim window — check claim intelligence'
  if (reward === null) return 'Closed — reward estimate unavailable'
  return reward > 0n ? 'Closed — no claim recorded; positive estimate' : 'Closed — zero reward estimated'
}
export async function loadPersonalHistory({read, readVault, address, epoch, blockNumber, page = 0, size = PERSONAL_PAGE_SIZE, archiveFirst = false}) {
  const epochs = personalPageRange(epoch, page, size)
  await assertSnapshot(read, epoch, blockNumber)
  const tb = (name, args) => read(name, args, blockNumber)
  const vault = await optional(() => tb('multiVault', []), v => typeof v === 'string' && /^0x[0-9a-f]{40}$/i.test(v) && !/^0x0{40}$/i.test(v))
  const activityCache = new Map()
  function activity(e) {
    if (!vault || e < 0n || (archiveFirst && e+3n<epoch)) return Promise.resolve(null)
    if (!activityCache.has(e)) activityCache.set(e, optional(() => readVault(vault, 'getUserUtilizationInEpoch', [address,e], blockNumber), signed))
    return activityCache.get(e)
  }
  const rows = []
  for (const e of epochs) {
    const [weight, personal, system, eligible, claimed, end, currentActivity, previousActivity, target] = await Promise.all([
      optional(() => tb('userBondedBalanceAtEpochEnd', [address,e])),
      archiveFirst && e>=2n && e+2n<epoch ? Promise.resolve(null) : optional(() => tb('getPersonalUtilizationRatio', [address,e]), ratio),
      optional(() => tb('getSystemUtilizationRatio', [e]), ratio),
      optional(() => tb('userEligibleRewardsForEpoch', [address,e])),
      optional(() => tb('userClaimedRewardsForEpoch', [address,e])),
      optional(() => tb('epochTimestampEnd', [e]), v => nonnegative(v) && v > 0n),
      activity(e), activity(e-1n),
      e < 2n ? Promise.resolve(null) : optional(() => tb('userClaimedRewardsForEpoch', [address,e-1n])),
    ])
    const reward = eligible === null || personal === null ? null : calculatePersonalRewards(eligible, personal)
    const delta = currentActivity === null || previousActivity === null ? null : currentActivity - previousActivity
    const unclaimedEstimate = e + 2n <= epoch && claimed === 0n && reward !== null ? reward : null
    rows.push({epoch:e, weight, personal, system, eligible, claimed, end, activity:currentActivity, delta, target, reward, unclaimedEstimate, status:rewardHistoryStatus({epoch:e,currentEpoch:epoch,claimed,reward})})
  }
  return rows
}

// Find the last block at or before epoch end. Archive availability is not assumed.
export async function findEpochEndBlock({getBlock, blockNumber, end, blockCache, hint}) {
  if (!nonnegative(blockNumber) || !nonnegative(end) || blockNumber === 0n) throw new Error('Invalid archival bounds')
  async function at(n) {
    const b = await getBlock(n)
    if (!b || b.number !== n || !nonnegative(b.timestamp) || typeof b.hash !== 'string') throw new Error('Block unavailable')
    return b
  }
  let low = await at(0n), high = await at(blockNumber)
  if (low.timestamp > end || high.timestamp <= end) throw new Error('Epoch end not within historical block range')
  const anchorHash = high.hash
  // A public epoch-boundary hint can skip the binary search, but only after
  // verifying both adjacent blocks and the same anchor independently.
  if (nonnegative(hint) && hint < blockNumber) {
    try {
      const [candidate,next,anchor]=await Promise.all([at(hint),at(hint+1n),at(blockNumber)])
      if(anchor.hash===anchorHash && candidate.timestamp<=end && next.timestamp>end) return candidate
    } catch { /* A bad or unavailable hint is never treated as historical evidence. */ }
  }
  let steps = 0
  while (high.number - low.number > 1n) {
    if (++steps > 64) throw new Error('Archival search limit exceeded')
    const midNumber = (low.number+high.number)/2n
    const mid = blockCache?.get(midNumber) ?? await at(midNumber)
    blockCache?.set(midNumber,mid)
    if (mid.timestamp < low.timestamp || mid.timestamp > high.timestamp) throw new Error('Inconsistent block timestamps')
    if (mid.timestamp <= end) low = mid
    else high = mid
  }
  const [anchor, candidate, next] = await Promise.all([at(blockNumber),at(low.number),at(high.number)])
  if (anchor.hash !== anchorHash || candidate.hash !== low.hash || next.hash !== high.hash || candidate.timestamp > end || next.timestamp <= end) throw new Error('Chain changed during archival search')
  return candidate
}
export async function loadArchivedPosition({read, readVault, getBlock, address, epoch, currentEpoch, blockNumber, end, blockCache, boundaryHint}) {
  if (!nonnegative(epoch) || epoch >= currentEpoch) throw new Error('Current epoch has not ended')
  await assertSnapshot(read,currentEpoch,blockNumber)
  if (await read('epochTimestampEnd',[epoch],blockNumber) !== end) throw new Error('Epoch end mismatch')
  const block = await findEpochEndBlock({getBlock,blockNumber,end,blockCache,hint:boundaryHint?.(epoch)})
  await assertSnapshot(read,epoch,block.number)
  const tb = (name,args) => read(name,args,block.number)
  const vault = await optional(() => tb('multiVault',[]), v => typeof v === 'string' && /^0x[0-9a-f]{40}$/i.test(v) && !/^0x0{40}$/i.test(v))
  const [lock, weight, activity, previous, personal, system, eligible, target] = await Promise.all([
    optional(() => tb('locked',[address]), v => v && nonnegative(v.amount) && nonnegative(v.end)),
    optional(() => tb('balanceOf',[address])),
    vault ? optional(() => readVault(vault,'getUserUtilizationInEpoch',[address,epoch],block.number),signed) : null,
    vault && epoch > 0n ? optional(() => readVault(vault,'getUserUtilizationInEpoch',[address,epoch-1n],block.number),signed) : null,
    optional(() => tb('getPersonalUtilizationRatio',[address,epoch]),ratio),
    optional(() => tb('getSystemUtilizationRatio',[epoch]),ratio),
    optional(() => tb('userEligibleRewardsForEpoch',[address,epoch])),
    epoch < 2n ? null : optional(() => tb('userClaimedRewardsForEpoch',[address,epoch-1n])),
  ])
  const check = await getBlock(block.number)
  if (check.hash !== block.hash) throw new Error('Archival block changed')
  return {blockNumber:block.number, blockHash:block.hash, timestamp:block.timestamp, locked:lock?.amount ?? null, unlock:lock?.end ?? null, weight, activity, delta:activity === null || previous === null ? null : activity-previous, personal, system, eligible, target, reward:eligible === null || personal === null ? null : calculatePersonalRewards(eligible,personal)}
}

// Load every epoch once, then recover archived observations sequentially.
// Keep current-snapshot and historical observations separate: reward values can change.
export function summarizePersonalHistory(rows, epoch) {
  const expected = Number(epoch + 1n)
  const unique = new Map(rows.map(row => [row.epoch,row]))
  let claimedTotal = 0n, claimCoverage = 0, activityCoverage = 0, utilizationCoverage = 0, archiveCoverage = 0, lockedCoverage = 0
  for (const row of unique.values()) {
    if (row.epoch < 0n || row.epoch > epoch) continue
    if (nonnegative(row.claimed)) { claimedTotal += row.claimed; claimCoverage++ }
    if (signed(row.activity) || signed(row.archive?.activity)) activityCoverage++
    if (ratio(row.personal) || ratio(row.archive?.personal)) utilizationCoverage++
    if (row.epoch < epoch && row.archive) { archiveCoverage++; if (nonnegative(row.archive.locked)) lockedCoverage++ }
  }
  return {expected, claimedTotal:claimCoverage ? claimedTotal : null, claimCoverage, activityCoverage, utilizationCoverage, archiveCoverage, lockedCoverage}
}
export async function loadFullPersonalHistory(options) {
  const {epoch,signal,onProgress=()=>{}} = options
  if (!nonnegative(epoch) || epoch+1n>MAX_TOTAL_EPOCHS) throw new Error('History exceeds client-side scan limit; use indexed data')
  const expected=Number(epoch+1n), rows=[]
  const abort=()=>{if(signal?.aborted) throw new Error('History load cancelled')}
  const guarded=fn=>(...args)=>{abort();return fn(...args)}
  const io={...options,read:guarded(options.read),readVault:guarded(options.readVault),getBlock:guarded(options.getBlock)}
  const blockCache=new Map()
  abort()
  const cached = new Map((options.cachedRows ?? []).filter(r=>r.epoch+2n<=epoch).map(r=>[r.epoch,r]))
  if(cached.size){
    for(let e=epoch;e>=0n;e--){
      abort(); const saved=cached.get(e)
      rows.push(saved ?? (await loadPersonalHistory({...io,page:Number(epoch-e),size:1}))[0])
      onProgress({phase:'records',done:rows.length,expected,rows:[...rows]})
    }
  }else for(let page=0;page<=Number(epoch/BigInt(PERSONAL_PAGE_SIZE));page++) {
    abort()
    const batch=await loadPersonalHistory({...io,page,size:PERSONAL_PAGE_SIZE})
    abort()
    rows.push(...batch)
    onProgress({phase:'records',done:rows.length,expected,rows:[...rows]})
  }
  let done=0
  async function recover(i) {
    abort()
    const row=rows[i]
    if(row.epoch===epoch) return
    if(cached.has(row.epoch)){onProgress({phase:'archive',done:++done,expected:expected-1,rows:[...rows]});return}
    let archive=null
    if(row.end!==null) {
      try {
        const args={...io,blockCache,epoch:row.epoch,currentEpoch:epoch,end:row.end}
        archive=options.archiveLoader ? await options.archiveLoader(args,loadArchivedPosition) : await loadArchivedPosition(args)
      } catch { /* missing archived state remains unknown */ }
    }
    abort()
    // Old snapshot getters are often unavailable. Try them only if the archive did not recover the fields.
    let fallback={}
    if(options.archiveFirst && row.epoch+2n<epoch && (archive?.personal==null || archive?.activity==null)) {
      try {
        const [recovered]=await loadPersonalHistory({...io,archiveFirst:false,page:Number(epoch-row.epoch),size:1})
        for(const field of ['personal','activity','delta','reward','unclaimedEstimate'])if(row[field]==null&&recovered?.[field]!=null)fallback[field]=recovered[field]
      } catch { /* unavailable remains unknown */ }
    }
    abort()
    rows[i]={...row,...fallback,archive,archiveStatus:archive?'ready':'unavailable'}
    onProgress({phase:'archive',done:++done,expected:expected-1,rows:[...rows]})
  }
  const concurrency=Math.max(1,Math.min(3,Number(options.archiveConcurrency)||1))
  for(let i=0;i<rows.length;i+=concurrency){abort();await Promise.all(Array.from({length:Math.min(concurrency,rows.length-i)},(_,j)=>recover(i+j)))}
  return rows
}

export async function loadClosedEmissionsTotals({read, readController, epoch, blockNumber, onProgress = () => {}}) {
  await assertSnapshot(read,epoch,blockNumber)
  const count = epoch > 1n ? epoch-1n : 0n
  if (count > MAX_TOTAL_EPOCHS) throw new Error('History exceeds client-side scan limit; use indexed data')
  const expected = Number(count)
  const totals = {scheduled:0n,claimed:0n,unclaimed:0n,reclaimed:0n,remaining:0n,adjusted:0n}
  const missing = [], adjustedMissing = []
  if (count === 0n) return {expected, covered:0, adjustedCovered:0, missing, adjustedMissing, totals}
  const controller = await read('satelliteEmissionsController',[],blockNumber)
  const tb = (name,e) => read(name,[e],blockNumber)
  const sc = (name,e) => readController(controller,name,[e],blockNumber)
  for (let e = 0n; e < count; e++) {
    const [scheduled, claimed, unclaimed, reclaimed, adjusted, utilization] = await Promise.all([
      optional(() => sc('getEmissionsAtEpoch',e)), optional(() => tb('totalClaimedRewardsForEpoch',e)),
      optional(() => tb('getUnclaimedRewardsForEpoch',e)), optional(() => sc('getReclaimedEmissions',e)),
      optional(() => tb('emissionsForEpoch',e)), optional(() => tb('getSystemUtilizationRatio',e),ratio),
    ])
    if ([scheduled,claimed,unclaimed,reclaimed].every(nonnegative) && claimed <= scheduled && unclaimed === scheduled-claimed && reclaimed <= unclaimed) {
      totals.scheduled += scheduled; totals.claimed += claimed; totals.unclaimed += unclaimed; totals.reclaimed += reclaimed; totals.remaining += unclaimed-reclaimed
    } else missing.push(e)
    if (scheduled !== null && adjusted !== null && utilization !== null && adjusted === calculateAdjustedEmissions(scheduled,utilization,e)) totals.adjusted += adjusted
    else adjustedMissing.push(e)
    onProgress(Number(e+1n),expected)
  }
  return {expected,covered:expected-missing.length,adjustedCovered:expected-adjustedMissing.length,missing,adjustedMissing,totals}
}
