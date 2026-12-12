import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatDisplayAmount, exactDisplayAmount } from './displayAmounts.js'
test('display rounds only the presentation', () => {
  const raw = 612926989342045233574n
  assert.equal(formatDisplayAmount(raw), '612.927 TRUST')
  assert.equal(exactDisplayAmount(raw), '612.926989342045233574 TRUST')
})
test('zero, missing and dust remain distinguishable', () => {
  assert.equal(formatDisplayAmount(0n), '0 TRUST')
  assert.equal(formatDisplayAmount(null), 'Unavailable')
  assert.equal(formatDisplayAmount(1n), '<0.0001 TRUST')
  assert.equal(formatDisplayAmount(-1n), '-<0.0001 TRUST')
})
test('negative activity keeps its sign', () => {
  assert.equal(formatDisplayAmount(-10937916442959965368n), '-10.9379 TRUST')
})
test('rounding carries into the whole part', () => {
  assert.equal(formatDisplayAmount(999999999999999999n), '1 TRUST')
})
test('large balances stay exact before display rounding', () => {
  assert.equal(formatDisplayAmount(22512431436698694994683339n, 'veTRUST'), '22,512,431.4367 veTRUST')
  assert.equal(exactDisplayAmount(22512431436698694994683339n, 'veTRUST'), '22512431.436698694994683339 veTRUST')
})
