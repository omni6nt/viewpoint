// Presentation only. Interpolate already formatted values, never contract inputs.
export const COUNT_UP_MS = 380
export function parseMotionText(text) {
  const match = /^([+−-]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?( ?(?:TRUST|veTRUST|%|[KMBT]))?$/.exec(String(text))
  if (!match) return null
  const [, sign, whole, fraction = '', suffix = ''] = match
  if (fraction.length > 18 || whole.length > 80) return null
  const digits = BigInt(whole.replaceAll(',', '') + fraction)
  return { units: sign === '-' || sign === '−' ? -digits : digits, decimals: fraction.length, suffix, grouped: whole.includes(','), plus: sign === '+', minus: sign === '−' ? '−' : '-' }
}
export function motionTextAt(text, progress, previous = '') {
  const target = parseMotionText(text)
  if (!target || progress >= 1 || !Number.isFinite(progress)) return String(text)
  const prior = parseMotionText(previous)
  let start = 0n
  if (prior && prior.suffix === target.suffix) {
    const d = target.decimals - prior.decimals
    start = d >= 0 ? prior.units * 10n ** BigInt(d) : prior.units / 10n ** BigInt(-d)
  }
  const t = Math.max(0, Math.min(1, progress))
  const eased = BigInt(Math.round((1 - (1 - t) ** 3) * 10000))
  const value = start + (target.units - start) * eased / 10000n
  const magnitude = value < 0n ? -value : value
  const scale = 10n ** BigInt(target.decimals)
  const whole = (magnitude / scale).toString()
  const fraction = target.decimals ? '.' + (magnitude % scale).toString().padStart(target.decimals, '0') : ''
  return `${value < 0n ? target.minus : target.plus && value > 0n ? '+' : ''}${target.grouped ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole}${fraction}${target.suffix}`
}
