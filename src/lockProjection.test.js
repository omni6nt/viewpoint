import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  parseLockAmount,
  isValidLockAmount,
  roundUnlockTime,
  calculateBondedWeight,
  effectiveUtilizationBps,
  projectNewLock,
  WEEK_SECONDS,
  MAX_LOCK_SECONDS,
} from './lockProjection.js'

const timestamp = 3000n * WEEK_SECONDS

const liveData = {
  currentEpoch: 28,
  blockTimestamp: Number(timestamp) * 1000,
  epochEndTimestamp: Number(timestamp + WEEK_SECONDS) * 1000,
  raw: {
    epochLength: '1209600',
    adjustedEmissions: '1000000000000000000000000',
    totalBondedBalanceAtEpochEnd: '20000000000000000000000000',
    personalUtilizationFloor: '2500',
  },
}

const scenario = {
  amount: '1000',
  lockSeconds: Number(MAX_LOCK_SECONDS),
  liveData,
  personalUtilization: 100,
}

test('Decimal input preserves exact base units', () => {
  assert.equal(parseLockAmount('1.000000000000000001'),
    1000000000000000001n)
})

test('Invalid token amounts are rejected', () => {
  for (const value of ['-1', 'NaN', 'Infinity', '', '1e3',
    '0.0000000000000000001']) {
    assert.equal(isValidLockAmount(value), false)
  }
})

test('Negative amount cannot enter the projection engine', () => {
  assert.throws(() => projectNewLock({ ...scenario, amount: '-10' }), /Invalid TRUST amount/)
})

test('Unlock timestamp is rounded down to a week', () => {
  const result = roundUnlockTime(timestamp, MAX_LOCK_SECONDS)
  assert.equal(result % WEEK_SECONDS, 0n)
  assert.ok(result <= timestamp + MAX_LOCK_SECONDS)
})

test('Expired lock has no bonded weight', () => {
  assert.equal(calculateBondedWeight(1000n, timestamp, timestamp), 0n)
})

test('Voting escrow weight decays over time', () => {
  const amount = parseLockAmount('1000')
  const end = timestamp + MAX_LOCK_SECONDS
  const initial = calculateBondedWeight(amount, end, timestamp)
  const later = calculateBondedWeight(amount, end, timestamp + WEEK_SECONDS)
  assert.ok(later < initial)
})

test('Requested utilization respects the protocol floor', () => {
  assert.equal(effectiveUtilizationBps(28n, 0n, 2500n), 2500n)
})

test('First two epochs use full utilization', () => {
  assert.equal(effectiveUtilizationBps(0n, 0n, 2500n), 10000n)
  assert.equal(effectiveUtilizationBps(1n, 0n, 2500n), 10000n)
})

test('Zero lock produces zero rewards', () => {
  const p = projectNewLock({ ...scenario, lockSeconds: 0 })
  assert.equal(p.actualRewardPerEpoch, 0)
  assert.equal(p.networkShare, 0)
  assert.equal(p.annualizedApyPercent, 0)
})

test('Zero amount produces finite zero results', () => {
  const p = projectNewLock({ ...scenario, amount: '0' })
  assert.equal(p.actualRewardPerEpoch, 0)
  assert.equal(p.networkShare, 0)
})

test('Epoch-end weight is below initial weight', () => {
  const p = projectNewLock(scenario)
  assert.ok(p.projectedVeTrust < p.initialVeTrust)
  assert.ok(p.projectedVeTrust > 0)
})

test('Lower utilization reduces the projected reward', () => {
  const full = projectNewLock(scenario)
  const floor = projectNewLock({
    ...scenario,
    personalUtilization: 0,
  })

  assert.equal(floor.effectiveUtilizationPercent, 25)
  assert.equal(
    BigInt(floor.raw.actualRewards),
    BigInt(full.raw.actualRewards) / 4n
  )
})

test('Longer locks produce more epoch-end weight', () => {
  const short = projectNewLock({
    ...scenario,
    lockSeconds: 90 * 86400,
  })

  const long = projectNewLock(scenario)

  assert.ok(long.projectedVeTrust > short.projectedVeTrust)
  assert.ok(long.actualRewardPerEpoch > short.actualRewardPerEpoch)
})

test('Empty existing network does not cause division by zero', () => {
  const p = projectNewLock({
    ...scenario,
    liveData: {
      ...liveData,
      raw: {
        ...liveData.raw,
        totalBondedBalanceAtEpochEnd: '0',
      },
    },
  })

  assert.equal(p.networkShare, 1)
  assert.ok(Number.isFinite(p.annualizedApyPercent))
})

test('Rounded lock duration below minimum receives no projection', () => {
  const p = projectNewLock({
    ...scenario,
    lockSeconds: 86400,
  })

  assert.equal(p.unlockTimestamp, null)
  assert.equal(p.actualRewardPerEpoch, 0)
})
