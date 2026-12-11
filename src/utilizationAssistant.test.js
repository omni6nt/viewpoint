import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildUtilizationAnalysis, loadUtilizationSnapshot } from './utilizationAssistant.js'

const base = { epoch: 28n, floor: 2500n, eligible: 1000n, reportedRatio: 2500n, previousActivity: 100n, currentActivity: 100n, target: 100n, previousEligible: null }
const analyze = (overrides = {}) => buildUtilizationAnalysis({ ...base, ...overrides })
test('Unchanged activity uses floor and full target remains', () => {
  const p = analyze(); assert.equal(p.delta, 0n); assert.equal(p.remaining, 100n); assert.equal(p.reward, 250n)
})
test('Negative delta includes deficit in remaining activity', () => {
  const p = analyze({ currentActivity: 60n }); assert.equal(p.delta, -40n); assert.equal(p.remaining, 140n)
})
test('Positive partial activity matches interpolation', () => {
  const p = analyze({ currentActivity: 160n, reportedRatio: 7000n }); assert.equal(p.remaining, 40n); assert.equal(p.reward, 700n)
})
test('Target reached or exceeded needs no further activity', () => {
  for (const currentActivity of [200n, 300n]) assert.equal(analyze({ currentActivity, reportedRatio: 10000n }).remaining, 0n)
})
test('Zero target with previous eligibility cannot reach full by activity alone', () => {
  const p = analyze({ target: 0n, previousEligible: 1n, currentActivity: 1000n }); assert.equal(p.remaining, null); assert.equal(p.scenarios.length, 1)
})
test('Zero target and zero previous eligibility require strictly positive delta', () => {
  assert.equal(analyze({ target: 0n, previousEligible: 0n }).remaining, 1n)
  assert.equal(analyze({ target: 0n, previousEligible: 0n, currentActivity: 50n }).remaining, 51n)
  assert.equal(analyze({ target: 0n, previousEligible: 0n, currentActivity: 101n, reportedRatio: 10000n }).remaining, 0n)
})
test('Bootstrap epochs do not require activity evidence', () => {
  for (const epoch of [0n,1n]) assert.equal(buildUtilizationAnalysis({ epoch, floor: 2500n, eligible: 1000n, reportedRatio: 10000n }).remaining, 0n)
})
test('Zero eligibility gives no reward in every scenario', () => {
  assert.ok(analyze({ eligible: 0n }).scenarios.every(s => s.reward === 0n))
})
test('Scenario rewards respect current ratio and floor', () => {
  assert.deepEqual(analyze().scenarios.map(s => s.reward), [250n,500n,750n,1000n])
  assert.deepEqual(analyze({ floor: 8000n, reportedRatio: 8000n }).scenarios.map(s => s.reward), [800n,1000n])
})
test('Nonmatching contract ratio is rejected', () => assert.throws(() => analyze({ reportedRatio: 3000n }), /does not match/))
test('Missing previous eligibility cannot silently become zero', () => assert.throws(() => analyze({ target: 0n }), /Incomplete/))
test('Invalid floor is rejected', () => assert.throws(() => analyze({ floor: 10001n }), /Invalid/))

function mockReads(overrides = {}) {
  const calls = []
  const values = { currentEpoch: 28n, personalUtilizationLowerBound: 2500n, multiVault: 'vault', userClaimedRewardsForEpoch: 100n, getPersonalUtilizationRatio: 2500n, ...overrides }
  return { calls, readBonding: async (name,args,block) => {
    calls.push({name,args,block}); if (name === 'userEligibleRewardsForEpoch') return args[1] === 28n ? 1000n : 0n
    if (!(name in values)) throw new Error('Unexpected function'); return values[name]
  }, readVault: async (vault,name,args,block) => { calls.push({vault,name,args,block}); return 100n } }
}
const snapshot = { address: 'wallet', epoch: 28n, blockNumber: 123n }
test('All snapshot reads use the same block and correct epochs', async () => {
  const mock = mockReads(); const result = await loadUtilizationSnapshot({ ...snapshot, ...mock }); assert.equal(result.remaining,100n)
  assert.ok(mock.calls.every(c => c.block === 123n)); assert.deepEqual(mock.calls.filter(c => c.vault).map(c => c.args[1]), [27n,28n]); assert.ok(mock.calls.some(c => c.name === 'userClaimedRewardsForEpoch' && c.args[1] === 27n))
})
test('Zero-target branch reads previous eligibility', async () => {
  const mock = mockReads({ userClaimedRewardsForEpoch: 0n }); const result = await loadUtilizationSnapshot({ ...snapshot, ...mock }); assert.equal(result.remaining,1n); assert.ok(mock.calls.some(c => c.name === 'userEligibleRewardsForEpoch' && c.args[1] === 27n))
})
test('Epoch mismatch is rejected before reading activity', async () => {
  const mock = mockReads({ currentEpoch: 29n }); await assert.rejects(loadUtilizationSnapshot({ ...snapshot, ...mock }), /epoch differs/); assert.ok(!mock.calls.some(c => c.vault))
})
test('RPC failure is not substituted with zero', async () => {
  const mock = mockReads(); await assert.rejects(loadUtilizationSnapshot({ ...snapshot, ...mock, readVault: async () => { throw new Error('RPC unavailable') } }), /RPC unavailable/)
})
