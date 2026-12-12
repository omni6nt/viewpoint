import test from 'node:test'
import assert from 'node:assert/strict'
import { COUNT_UP_MS, motionTextAt, parseMotionText, splitTokenAmount, withTokenUnit } from './numberMotion.js'

test('count-up starts at zero and settles on exact displayed reward within 400ms', () => {
  assert.ok(COUNT_UP_MS <= 400)
  assert.equal(motionTextAt('10.9379 TRUST', 0), '0.0000 TRUST')
  assert.equal(motionTextAt('10.9379 TRUST', 1), '10.9379 TRUST')
  assert.ok(parseMotionText(motionTextAt('10.9379 TRUST', .5)).units > 0n)
})
test('large amounts are interpolated without floating point rounding', () => {
  const text = '77,596,153.8462 TRUST'
  assert.equal(motionTextAt(text, 1), text)
  assert.equal(motionTextAt(text, 0), '0.0000 TRUST')
  assert.equal(motionTextAt('999,999,999,999,999,999.1234 TRUST', 1), '999,999,999,999,999,999.1234 TRUST')
})
test('live updates begin at the previous displayed value when units agree', () => {
  assert.equal(motionTextAt('25.00%', 0, '40%'), '40.00%')
  assert.equal(motionTextAt('50%', 0, '25.00%'), '25%')
  assert.equal(motionTextAt('5.93 TRUST', 0, '25%'), '0.00 TRUST')
  assert.equal(motionTextAt('25%', 1, '40%'), '25%')
})
test('missing, unsettled, dust, dates and status never animate as zero', () => {
  for (const text of ['Unavailable', 'Recovering…', 'Not settled yet', 'Not yet claimable', '<0.0001 TRUST', 'December 15, 2026', 'No active lock', '—']) {
    assert.equal(parseMotionText(text), null)
    assert.equal(motionTextAt(text, 0), text)
  }
})
test('signed and compact display amounts preserve formatting at completion', () => {
  assert.equal(motionTextAt('−28.33 TRUST', 1), '−28.33 TRUST')
  assert.ok(motionTextAt('−28.33 TRUST', .5).startsWith('−'))
  assert.equal(motionTextAt('+12.5%', 1), '+12.5%')
  assert.equal(motionTextAt('23.1M', 0), '0.0M')
  assert.equal(motionTextAt('23.1M', 1), '23.1M')
})

test('token units separate without changing numeric content or official notation', () => {
  assert.deepEqual(splitTokenAmount('37,297.31 TRUST'), {number:'37,297.31',unit:'TRUST'})
  assert.deepEqual(splitTokenAmount('27.2M veTRUST'), {number:'27.2M',unit:'veTRUST'})
  assert.deepEqual(splitTokenAmount('−<0.0001 TRUST'), {number:'−<0.0001',unit:'TRUST'})
  assert.deepEqual(splitTokenAmount('1.234,56 TRUST'), {number:'1.234,56',unit:'TRUST'})
  assert.deepEqual(splitTokenAmount('0 TRUST'), {number:'0',unit:'TRUST'})
})
test('non-token values and unavailable states are not turned into amounts', () => {
  for(const text of ['Unavailable','—','Loading…','Not settled yet','25%','Locked TRUST','1 year','1 TRUST extra']) assert.equal(splitTokenAmount(text),null)
  for(const text of ['Unavailable','—','Loading…','Not settled yet']) assert.equal(withTokenUnit(text,'TRUST'),text)
  assert.equal(withTokenUnit('27.2M','TRUST'),'27.2M TRUST')
  assert.equal(withTokenUnit('27.2M TRUST','TRUST'),'27.2M TRUST')
  assert.equal(withTokenUnit('25%',undefined),'25%')
})
test('compact token count-up preserves scale and never mixes distinct units', () => {
  assert.equal(motionTextAt('27.2M TRUST',0),'0.0M TRUST')
  assert.equal(motionTextAt('27.2M TRUST',0,'26.0M TRUST'),'26.0M TRUST')
  assert.equal(motionTextAt('27.2M veTRUST',0,'26.0M TRUST'),'0.0M veTRUST')
  assert.equal(motionTextAt('27.2M TRUST',0,'26.0K TRUST'),'0.0M TRUST')
  assert.equal(motionTextAt('27.2M TRUST',1),'27.2M TRUST')
  assert.equal(splitTokenAmount(motionTextAt('27.2M TRUST',.5)).unit,'TRUST')
})
