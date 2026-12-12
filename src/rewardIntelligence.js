import { calculatePersonalRewards, calculateOutstandingEntitlement } from './trustBondingMath.js'

export function claimStatus({ epoch, deadline, timestamp, eligible, ratio, claimed, reported, paused }) {
  if (epoch < 0n || deadline <= timestamp || eligible < 0n || ratio < 0n || ratio > 10000n || claimed < 0n || reported < 0n) throw new Error('Invalid claim snapshot')
  const reward = calculatePersonalRewards(eligible, ratio)
  const outstanding = calculateOutstandingEntitlement(reward, claimed)
  if (outstanding !== reported) throw new Error('Claim entitlement mismatch')
  return { epoch, deadline, reward, claimed, outstanding, paused, status: claimed > 0n ? 'claimed' : outstanding === 0n ? 'none' : paused ? 'paused' : 'open' }
}
export function deadlineState(deadline, now) {
  if (!Number.isFinite(deadline) || !Number.isFinite(now)) throw new Error('Invalid time')
  const remaining = Math.max(0, deadline - now)
  return { remaining, ended: remaining === 0, urgent: remaining > 0 && remaining <= 48 * 3600000 }
}
export async function loadClaimSnapshot({ read, getBlock, address, epoch, blockNumber, includeHistory = true }) {
  const [current, block, deadline, paused, reported] = await Promise.all([
    read('currentEpoch', [], blockNumber), getBlock(blockNumber), read('epochTimestampEnd', [epoch], blockNumber),
    read('paused', [], blockNumber), read('getUserCurrentClaimableRewards', [address], blockNumber),
  ])
  if (current !== epoch || block.timestamp >= deadline || reported < 0n) throw new Error('Wallet snapshot mismatch')
  if (epoch === 0n) {
    if (reported !== 0n) throw new Error('Unexpected first epoch claim')
    return { epoch, deadline, status: 'first', outstanding: 0n, paused, history: [] }
  }
  async function record(e) {
    const [eligible, ratio, claimed] = await Promise.all([
      read('userEligibleRewardsForEpoch', [address, e], blockNumber),
      read('getPersonalUtilizationRatio', [address, e], blockNumber),
      read('userClaimedRewardsForEpoch', [address, e], blockNumber),
    ])
    if (eligible < 0n || claimed < 0n || ratio < 0n || ratio > 10000n) throw new Error('Invalid reward history')
    return { epoch: e, eligible, ratio, claimed, reward: calculatePersonalRewards(eligible, ratio) }
  }
  const prev = await record(epoch - 1n)
  const result = claimStatus({ ...prev, deadline, timestamp: block.timestamp, reported, paused })
  const history = []
  for (let e = epoch - 2n; includeHistory && e >= 0n && history.length < 3; e--) {
    try { const row = await record(e); history.push({ ...row, status: row.claimed > 0n ? 'claimed' : row.reward > 0n ? 'expired' : 'none' }) }
    catch { history.push({ epoch: e, status: 'unavailable' }) }
  }
  return { ...result, history }
}
export function averageRemainingDays(locked, weight) {
  if (locked < 0n || weight < 0n || weight > locked) throw new Error('Invalid network weights')
  return locked === 0n ? null : Number(weight * 73000n / locked) / 100
}
export function remainingUnclaimed(unclaimed, reclaimed) {
  if (unclaimed < 0n || reclaimed < 0n || reclaimed > unclaimed) throw new Error('Invalid emissions data')
  return unclaimed - reclaimed
}
export async function loadEpochPage({ read, readController, epoch, blockNumber, page = 0, size = 8 }) {
  if (!Number.isSafeInteger(page) || page < 0 || !Number.isSafeInteger(size) || size < 1 || size > 12) throw new Error('Invalid page')
  const current = await read('currentEpoch', [], blockNumber)
  if (current !== epoch) throw new Error('Network snapshot mismatch')
  const controller = await read('satelliteEmissionsController', [], blockNumber)
  const rows = []
  for (let e = epoch - BigInt(page * size); e >= 0n && rows.length < size; e--) {
    const closed = e + 2n <= epoch
    try {
      const [ratio, adjusted, scheduled, claimed, weight, end] = await Promise.all([
        read('getSystemUtilizationRatio', [e], blockNumber), read('emissionsForEpoch', [e], blockNumber),
        readController(controller, 'getEmissionsAtEpoch', [e], blockNumber), read('totalClaimedRewardsForEpoch', [e], blockNumber),
        read('totalBondedBalanceAtEpochEnd', [e], blockNumber), read('epochTimestampEnd', [e], blockNumber),
      ])
      if (ratio < 0n || ratio > 10000n || adjusted < 0n || scheduled < adjusted || claimed < 0n || weight < 0n) throw new Error('Invalid epoch data')
      let unclaimed = null, reclaimed = null, remaining = null
      if (closed) {
        try {
          const [u, r] = await Promise.all([read('getUnclaimedRewardsForEpoch', [e], blockNumber), readController(controller, 'getReclaimedEmissions', [e], blockNumber)])
          remaining = remainingUnclaimed(u, r); unclaimed = u; reclaimed = r
        } catch { /* Do not substitute zero. */ }
      }
      rows.push({ epoch: e, status: e === epoch ? 'current' : closed ? 'closed' : 'claim window', ratio, adjusted, scheduled, claimed, weight, end, unclaimed, reclaimed, remaining })
    } catch { rows.push({ epoch: e, status: 'unavailable' }) }
  }
  return rows
}
