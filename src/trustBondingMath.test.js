import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  calculateSystemUtilization,
  calculatePersonalUtilization,
  calculateAdjustedEmissions,
  calculateEligibleRewards,
  calculatePersonalRewards,
  annualizeRewards,
  calculatePersonalApy,
  calculateSystemApy,
  calculateOutstandingEntitlement,
} from './trustBondingMath.js'

const EPOCH = 28n
const EPOCH_LENGTH = 1209600n

const SCHEDULED = 2596153846153846153846153n
const ADJUSTED = 1038461538461538461538461n
const BONDED = 22678213444823477888799581n
const ELIGIBLE = 23731025726097549761n
const LOCKED = 601326000000000000000n

const system = {
  epoch: EPOCH,
  currentEpoch: EPOCH,
  delta: -222377074386491327207804n,
  target: 759729002998813591283227n,
  lowerBound: 4000n,
}

const personal = {
  epoch: EPOCH,
  currentEpoch: EPOCH,
  delta: 0n,
  target: 10937916442959965368n,
  lowerBound: 2500n,
  previousEligibleRewards: 1n,
}

test('Live system utilization parity', () => {
  assert.equal(
    calculateSystemUtilization(system),
    4000n
  )
})

test('Live adjusted emissions parity', () => {
  assert.equal(
    calculateAdjustedEmissions(
      SCHEDULED, 4000n, EPOCH
    ),
    ADJUSTED
  )
})

test('Live personal utilization parity', () => {
  assert.equal(
    calculatePersonalUtilization(personal),
    2500n
  )
})

test('Live personal reward parity', () => {
  assert.equal(
    calculatePersonalRewards(ELIGIBLE, 2500n),
    5932756431524387440n
  )
})

test('Live personal APY parity', () => {
  assert.deepEqual(
    calculatePersonalApy({
      eligibleRewards: ELIGIBLE,
      personalUtilization: 2500n,
      lockedAmount: LOCKED,
      epochLength: EPOCH_LENGTH,
    }),
    {
      currentApy: 2572n,
      maxApy: 10288n,
    }
  )
})

test('Live system APY parity', () => {
  assert.deepEqual(
    calculateSystemApy({
      adjustedEmissions: ADJUSTED,
      scheduledEmissions: SCHEDULED,
      bondedWeight: BONDED,
      epochLength: EPOCH_LENGTH,
    }),
    {
      currentApy: 11938n,
      maxApy: 29846n,
    }
  )
})

test('Personal utilization interpolation', () => {
  assert.equal(
    calculatePersonalUtilization({
      ...personal,
      delta: 60n,
      target: 100n,
    }),
    7000n
  )
})

test('System utilization interpolation', () => {
  assert.equal(
    calculateSystemUtilization({
      ...system,
      delta: 50n,
      target: 100n,
    }),
    7000n
  )
})

test('Target reached', () => {
  assert.equal(
    calculatePersonalUtilization({
      ...personal,
      delta: 100n,
      target: 100n,
    }),
    10000n
  )
})

test('Utilization cannot exceed 100 percent', () => {
  assert.equal(
    calculatePersonalUtilization({
      ...personal,
      delta: 200n,
      target: 100n,
    }),
    10000n
  )
})

test('Negative activity returns floor', () => {
  assert.equal(
    calculatePersonalUtilization({
      ...personal,
      delta: -1n,
    }),
    2500n
  )
})

test('Positive activity with no previous eligibility', () => {
  assert.equal(
    calculatePersonalUtilization({
      ...personal,
      delta: 10n,
      target: 0n,
      previousEligibleRewards: 0n,
    }),
    10000n
  )
})

test('Previously eligible but did not claim', () => {
  assert.equal(
    calculatePersonalUtilization({
      ...personal,
      delta: 10n,
      target: 0n,
      previousEligibleRewards: 100n,
    }),
    2500n
  )
})

test('No positive activity and zero target', () => {
  assert.equal(
    calculatePersonalUtilization({
      ...personal,
      delta: 0n,
      target: 0n,
      previousEligibleRewards: 0n,
    }),
    2500n
  )
})

test('First two epochs use full utilization', () => {
  for (const epoch of [0n, 1n]) {
    assert.equal(
      calculatePersonalUtilization({
        ...personal, epoch
      }),
      10000n
    )

    assert.equal(
      calculateSystemUtilization({
        ...system, epoch
      }),
      10000n
    )
  }
})

test('Future epoch utilization returns zero', () => {
  assert.equal(
    calculatePersonalUtilization({
      ...personal,
      epoch: 29n,
    }),
    0n
  )
})

test('Zero network weight returns zero rewards', () => {
  assert.equal(
    calculateEligibleRewards(100n, 0n, 500n),
    0n
  )
})

test('Proportional reward uses integer arithmetic', () => {
  assert.equal(
    calculateEligibleRewards(1n, 3n, 100n),
    33n
  )
})

test('Zero locked amount returns zero APY', () => {
  assert.deepEqual(
    calculatePersonalApy({
      eligibleRewards: ELIGIBLE,
      personalUtilization: 2500n,
      lockedAmount: 0n,
      epochLength: EPOCH_LENGTH,
    }),
    {
      currentApy: 0n,
      maxApy: 0n,
    }
  )
})

test('Previously claimed reward has no outstanding balance', () => {
  assert.equal(
    calculateOutstandingEntitlement(100n, 100n),
    0n
  )
})

test('Outstanding reward is never negative', () => {
  assert.equal(
    calculateOutstandingEntitlement(50n, 100n),
    0n
  )
})

test('Partial outstanding reward', () => {
  assert.equal(
    calculateOutstandingEntitlement(100n, 40n),
    60n
  )
})

test('Invalid epoch length is rejected', () => {
  assert.throws(
    () => annualizeRewards(100n, 0n)
  )
})