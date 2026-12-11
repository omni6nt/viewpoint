import { BPS, calculatePersonalUtilization, calculatePersonalRewards } from './trustBondingMath.js'

export function buildUtilizationAnalysis({ epoch, floor, eligible, reportedRatio, previousActivity = null, currentActivity = null, target = null, previousEligible = null }) {
  if (epoch < 0n || floor < 0n || floor > BPS || eligible < 0n || reportedRatio < 0n || reportedRatio > BPS) {
    throw new Error('Invalid utilization snapshot')
  }
  const bootstrap = epoch < 2n
  if (!bootstrap && (typeof previousActivity !== 'bigint' || typeof currentActivity !== 'bigint' || typeof target !== 'bigint' || target < 0n || (target === 0n && (typeof previousEligible !== 'bigint' || previousEligible < 0n)))) {
    throw new Error('Incomplete activity evidence')
  }
  const delta = bootstrap ? null : currentActivity - previousActivity
  const ratio = bootstrap ? BPS : calculatePersonalUtilization({
    epoch, currentEpoch: epoch, delta, target, lowerBound: floor,
    previousEligibleRewards: previousEligible ?? 0n,
  })
  if (ratio !== reportedRatio) throw new Error('Activity calculation does not match the contract ratio')
  let remaining = null
  let reason
  if (bootstrap) {
    remaining = 0n
    reason = 'bootstrap'
  } else if (ratio === BPS) {
    remaining = 0n
    reason = 'full'
  } else if (target === 0n && previousEligible > 0n) {
    reason = 'zero-target-prior-eligible'
  } else if (target === 0n) {
    // The contract requires strictly positive change, not merely zero.
    remaining = 1n - delta
    reason = 'positive-change-required'
  } else {
    remaining = target - delta
    reason = delta <= 0n ? 'non-positive-change' : 'below-target'
  }
  const reward = calculatePersonalRewards(eligible, ratio)
  const scenarios = [...new Set([ratio, 5000n, 7500n, BPS].filter(value => value >= floor && value >= ratio && (remaining !== null || value === ratio)))].sort((a,b) => a < b ? -1 : a > b ? 1 : 0).map(value => ({ ratio: value, reward: calculatePersonalRewards(eligible, value) }))
  return { epoch, floor, eligible, ratio, previousActivity, currentActivity, target, previousEligible, delta, remaining, reason, reward, potentialIncrease: eligible - reward, scenarios }
}

// All reads, including discovery of MultiVault, use the wallet's block.
export async function loadUtilizationSnapshot({ readBonding, readVault, address, epoch, blockNumber }) {
  if (typeof epoch !== 'bigint' || epoch < 0n || typeof blockNumber !== 'bigint' || blockNumber <= 0n) throw new Error('Missing wallet snapshot')
  const tb = (name, args = []) => readBonding(name, args, blockNumber)
  const [currentEpoch, floor, eligible, reportedRatio] = await Promise.all([
    tb('currentEpoch'), tb('personalUtilizationLowerBound'),
    tb('userEligibleRewardsForEpoch', [address, epoch]),
    tb('getPersonalUtilizationRatio', [address, epoch]),
  ])
  if (currentEpoch !== epoch) throw new Error('Wallet epoch differs from snapshot epoch')
  const base = { epoch, floor, eligible, reportedRatio }
  if (epoch < 2n) return buildUtilizationAnalysis(base)
  const [vault, target] = await Promise.all([
    tb('multiVault'), tb('userClaimedRewardsForEpoch', [address, epoch - 1n]),
  ])
  const [previousActivity, currentActivity, previousEligible] = await Promise.all([
    readVault(vault, 'getUserUtilizationInEpoch', [address, epoch - 1n], blockNumber),
    readVault(vault, 'getUserUtilizationInEpoch', [address, epoch], blockNumber),
    target === 0n ? tb('userEligibleRewardsForEpoch', [address, epoch - 1n]) : Promise.resolve(null),
  ])
  return buildUtilizationAnalysis({ ...base, target, previousActivity, currentActivity, previousEligible })
}
