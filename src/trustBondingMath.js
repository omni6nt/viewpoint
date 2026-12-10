export const BPS = 10000n
export const YEAR_SECONDS = 365n * 86400n

export function calculateSystemUtilization({
  epoch,
  currentEpoch,
  delta,
  target,
  lowerBound,
}) {
  if (epoch > currentEpoch) return 0n
  if (epoch < 2n) return BPS
  if (delta <= 0n) return lowerBound
  if (delta >= target) return BPS

  return lowerBound +
    delta * (BPS - lowerBound) / target
}

export function calculatePersonalUtilization({
  epoch,
  currentEpoch,
  delta,
  target,
  lowerBound,
  previousEligibleRewards,
}) {
  if (epoch > currentEpoch) return 0n
  if (epoch < 2n) return BPS
  if (delta <= 0n) return lowerBound

  if (target === 0n) {
    return previousEligibleRewards === 0n
      ? BPS
      : lowerBound
  }

  if (delta >= target) return BPS

  return lowerBound +
    delta * (BPS - lowerBound) / target
}

export function calculateAdjustedEmissions(
  scheduledEmissions,
  systemUtilization,
  epoch
) {
  if (epoch < 2n) return scheduledEmissions

  return scheduledEmissions *
    systemUtilization / BPS
}

export function calculateEligibleRewards(
  userWeight,
  totalWeight,
  adjustedEmissions
) {
  if (userWeight === 0n || totalWeight === 0n) {
    return 0n
  }

  return userWeight *
    adjustedEmissions / totalWeight
}

export function calculatePersonalRewards(
  eligibleRewards,
  personalUtilization
) {
  return eligibleRewards *
    personalUtilization / BPS
}

export function annualizeRewards(
  epochRewards,
  epochLength
) {
  if (epochLength <= 0n) {
    throw new Error('Invalid epoch length')
  }

  return epochRewards *
    YEAR_SECONDS / epochLength
}

export function calculatePersonalApy({
  eligibleRewards,
  personalUtilization,
  lockedAmount,
  epochLength,
}) {
  if (eligibleRewards === 0n || lockedAmount <= 0n) {
    return {
      currentApy: 0n,
      maxApy: 0n,
    }
  }

  const annualized = annualizeRewards(
    eligibleRewards,
    epochLength
  )

  return {
    currentApy:
      annualized * personalUtilization / lockedAmount,
    maxApy:
      annualized * BPS / lockedAmount,
  }
}

export function calculateSystemApy({
  adjustedEmissions,
  scheduledEmissions,
  bondedWeight,
  epochLength,
}) {
  if (bondedWeight === 0n) {
    return {
      currentApy: 0n,
      maxApy: 0n,
    }
  }

  return {
    currentApy:
      annualizeRewards(adjustedEmissions, epochLength) *
      BPS / bondedWeight,
    maxApy:
      annualizeRewards(scheduledEmissions, epochLength) *
      BPS / bondedWeight,
  }
}

export function calculateOutstandingEntitlement(
  calculatedRewards,
  claimedRewards
) {
  return calculatedRewards > claimedRewards
    ? calculatedRewards - claimedRewards
    : 0n
}