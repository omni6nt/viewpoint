import { test } from 'node:test'
import assert from 'node:assert/strict'
import { averageRemainingDays, epochClock, calculateScenarios, lockOptions } from './obsidianDashboardMath.js'
import { projectNewLock } from './lockProjection.js'
const data={totalLocked:1000,totalBondedBalance:500,currentEpoch:28,blockTimestamp:1814400000000,epochEndTimestamp:1815004800000,epochLengthSeconds:1209600,raw:{epochLength:'1209600',adjustedEmissions:'1000000000000000000000000',totalBondedBalanceAtEpochEnd:'20000000000000000000000000',personalUtilizationFloor:'2500'}}
test('Average remaining lock is amount weighted, not a count average',()=>assert.equal(averageRemainingDays(data),365))
test('Missing or zero principal is unavailable, real zero weight stays zero',()=>{assert.equal(averageRemainingDays(null),null);assert.equal(averageRemainingDays({...data,totalLocked:0}),null);assert.equal(averageRemainingDays({...data,totalBondedBalance:0}),0)})
test('Epoch countdown and elapsed are calculated from one deadline',()=>{assert.deepEqual(epochClock(data,data.blockTimestamp),{elapsed:50,parts:[7,0,0,0],ended:false})})
test('Expired clock cannot go negative; unknown clock stays unknown',()=>{assert.deepEqual(epochClock(data,data.epochEndTimestamp+10000),{elapsed:100,parts:[0,0,0,0],ended:true});assert.equal(epochClock(null,0),null)})
test('Scenarios cover only four approved positive lock durations',()=>{const rows=calculateScenarios('1000',100,data);assert.deepEqual(rows.map(r=>r.seconds),lockOptions.map(r=>r.seconds));assert.equal(rows.length,4);assert.ok(rows.every(r=>r.seconds>0))})
test('Every scenario retains existing engine output',()=>{for(const {label,seconds,...row} of calculateScenarios('1000',25,data)){assert.ok(label);assert.deepEqual(row,projectNewLock({amount:'1000',lockSeconds:seconds,liveData:data,personalUtilization:25}))}})
test('Invalid, zero or missing inputs are rejected',()=>{for(const amount of ['0','-1','1e3',''])assert.throws(()=>calculateScenarios(amount,100,data));assert.throws(()=>calculateScenarios('1000',100,null))})
test('Utilization floor is enforced through the existing projection engine',()=>assert.ok(calculateScenarios('1000',0,data).every(r=>r.effectiveUtilizationPercent===25)))
