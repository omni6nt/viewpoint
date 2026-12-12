import { MAX_LOCK_SECONDS, parseLockAmount, projectNewLock } from './lockProjection.js'

export const lockOptions = [
  { label: '3 months', seconds: 90 * 86400 },
  { label: '6 months', seconds: 180 * 86400 },
  { label: '1 year', seconds: 365 * 86400 },
  { label: '2 years (max)', seconds: Number(MAX_LOCK_SECONDS) },
]
export function averageRemainingDays(data) {
  if (!data || !Number.isFinite(data.totalLocked) || data.totalLocked <= 0 || !Number.isFinite(data.totalBondedBalance) || data.totalBondedBalance < 0) return null
  return data.totalBondedBalance / data.totalLocked * Number(MAX_LOCK_SECONDS) / 86400
}
export function epochClock(data, now) {
  if (!data || !Number.isFinite(data.epochEndTimestamp) || !Number.isFinite(data.epochLengthSeconds) || data.epochLengthSeconds <= 0) return null
  const seconds = Math.max(0, Math.floor((data.epochEndTimestamp - now) / 1000))
  return { elapsed: Math.max(0, Math.min(100, 100 * (1 - (data.epochEndTimestamp - now) / (data.epochLengthSeconds * 1000)))), parts: [Math.floor(seconds / 86400), Math.floor(seconds % 86400 / 3600), Math.floor(seconds % 3600 / 60), seconds % 60], ended: now >= data.epochEndTimestamp }
}
export function calculateScenarios(amount, utilization, data) {
  if (parseLockAmount(amount) <= 0n) throw new Error('Enter an amount greater than zero.')
  if (!data) throw new Error('Network inputs are unavailable.')
  return lockOptions.map(option => ({ ...option, ...projectNewLock({amount, lockSeconds:option.seconds, liveData:data, personalUtilization:utilization}) }))
}
