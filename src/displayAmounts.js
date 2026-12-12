// Formatting only: never round values used by reward calculations.
const UNIT = 10n ** 18n
export function formatDisplayAmount(raw, unit = 'TRUST') {
  if (raw == null) return 'Unavailable'
  const value = BigInt(raw)
  const sign = value < 0n ? '-' : ''
  const magnitude = value < 0n ? -value : value
  if (magnitude > 0n && magnitude < 10n ** 14n) {
    return `${sign}<0.0001 ${unit}`
  }
  const rounded = (magnitude + 5n * 10n ** 13n) / (10n ** 14n)
  const whole = (rounded / 10000n).toLocaleString('en-US')
  const fraction = (rounded % 10000n).toString().padStart(4, '0').replace(/0+$/, '')
  return `${sign}${whole}${fraction ? '.' + fraction : ''} ${unit}`
}
export function exactDisplayAmount(raw, unit = 'TRUST') {
  if (raw == null) return 'Unavailable'
  const value = BigInt(raw)
  const magnitude = value < 0n ? -value : value
  const fraction = (magnitude % UNIT).toString().padStart(18, '0').replace(/0+$/, '')
  return `${value < 0n ? '-' : ''}${magnitude / UNIT}${fraction ? '.' + fraction : ''} ${unit}`
}
