import {
  BPS,
  calculateEligibleRewards,
  calculatePersonalRewards,
  calculatePersonalApy,
} from './trustBondingMath.js'

export const WEEK_SECONDS = 604800n
export const MAX_LOCK_SECONDS = 63072000n
export const MIN_LOCK_SECONDS = 1209600n

const TOKEN_UNIT = 10n ** 18n
const MAX_INT128 = (1n << 127n) - 1n

export function parseLockAmount(value) {
  const text = String(value)

  if (text.length > 60) throw new Error('Amount exceeds input limit')

  if (!/^\d+(?:\.\d{0,18})?$/.test(text)) {
    throw new Error('Invalid TRUST amount')
  }

  const [whole, fraction = ''] = text.split('.')
  const amount = BigInt(whole) * TOKEN_UNIT +
    BigInt(fraction.padEnd(18, '0'))

  if (amount > MAX_INT128) {
    throw new Error('Amount exceeds lock limit')
  }

  return amount
}

export function isValidLockAmount(value) {
  try {
    parseLockAmount(value)
    return true
  } catch {
    return false
  }
}

export function roundUnlockTime(timestamp, duration) {
  return (timestamp + duration) / WEEK_SECONDS * WEEK_SECONDS
}

export function calculateBondedWeight(amount, unlockTime, timestamp) {
  if (amount <= 0n || unlockTime <= timestamp) return 0n

  const remaining = unlockTime - timestamp

  return (amount / MAX_LOCK_SECONDS) * remaining
}

export function effectiveUtilizationBps(epoch, requested, floor) {
  if (epoch < 2n) return BPS

  const capped = requested > BPS
    ? BPS
    : requested < 0n
      ? 0n
      : requested

  return capped < floor ? floor : capped
}

export function projectNewLock({
  amount,
  lockSeconds,
  liveData,
  personalUtilization,
}) {
  const amountRaw = parseLockAmount(amount)

  const snapshotTime = BigInt(
    Math.floor(liveData.blockTimestamp / 1000)
  )

  const epochEnd = BigInt(
    Math.floor(liveData.epochEndTimestamp / 1000)
  )

  const duration = BigInt(lockSeconds)
  const epoch = BigInt(liveData.currentEpoch)

  const epochLength = BigInt(liveData.raw.epochLength)
  const emissions = BigInt(liveData.raw.adjustedEmissions)

  const existingWeight = BigInt(
    liveData.raw.totalBondedBalanceAtEpochEnd
  )

  const floor = BigInt(
    liveData.raw.personalUtilizationFloor
  )

  const requested = BigInt(
    Math.round(personalUtilization * 100)
  )

  const utilization = effectiveUtilizationBps(
    epoch, requested, floor
  )

  const unlockTime = duration === 0n
    ? snapshotTime
    : roundUnlockTime(snapshotTime, duration)

  const validLock =
    amountRaw > 0n &&
    duration > 0n &&
    duration <= MAX_LOCK_SECONDS &&
    unlockTime - snapshotTime >= MIN_LOCK_SECONDS

  const initialWeight = validLock
    ? calculateBondedWeight(amountRaw, unlockTime, snapshotTime)
    : 0n

  const epochEndWeight = validLock
    ? calculateBondedWeight(amountRaw, unlockTime, epochEnd)
    : 0n

  const combinedWeight = existingWeight + epochEndWeight

  const eligible = calculateEligibleRewards(
    epochEndWeight,
    combinedWeight,
    emissions
  )

  const actual = calculatePersonalRewards(
    eligible,
    utilization
  )

  const { currentApy, maxApy } = calculatePersonalApy({
    eligibleRewards: eligible,
    personalUtilization: utilization,
    lockedAmount: amountRaw,
    epochLength,
  })

  const share = combinedWeight === 0n
    ? 0
    : Number(epochEndWeight * 10n ** 12n / combinedWeight) / 1e12

  const tokens = raw => Number(raw) / 1e18

  return {
    projectedVeTrust: tokens(epochEndWeight),
    initialVeTrust: tokens(initialWeight),
    networkShare: share,
    maxRewardPerEpoch: tokens(eligible),
    actualRewardPerEpoch: tokens(actual),
    annualizedApyPercent: Number(currentApy) / 100,
    maximumAnnualizedPercent: Number(maxApy) / 100,
    effectiveUtilizationPercent: Number(utilization) / 100,
    unlockTimestamp: validLock ? Number(unlockTime) * 1000 : null,
    raw: {
      initialWeight: initialWeight.toString(),
      epochEndWeight: epochEndWeight.toString(),
      eligibleRewards: eligible.toString(),
      actualRewards: actual.toString(),
    },
  }
}
