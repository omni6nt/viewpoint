import { useEffect, useRef, useState } from 'react'
import { COUNT_UP_MS, motionTextAt, parseMotionText, splitTokenAmount } from './numberMotion.js'
import './NumberMotion.css'

// Frame state is local to the value; no chart, RPC or parent updates are triggered.
export function useAnimatedText(value) {
  const text = String(value ?? 'Unavailable')
  const [frame, setFrame] = useState(null)
  const last = useRef('')
  useEffect(() => {
    const target = parseMotionText(text)
    if (!target) { last.current = ''; return }
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const prior = last.current
    let id
    const started = performance.now()
    const tick = now => {
      const progress = media.matches || prior === text || (target.units === 0n && !prior) ? 1 : Math.min(1, (now - started) / COUNT_UP_MS)
      const next = motionTextAt(text, progress, prior)
      last.current = next
      setFrame({ target: text, display: next })
      if (progress < 1) id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [text])
  if (!parseMotionText(text)) return text
  return frame?.target === text ? frame.display : motionTextAt(text, 0, frame?.display)
}

// Static token values use exactly the same unit treatment as animated values.
export function TokenText({ value }) {
  const text = String(value ?? 'Unavailable')
  const parts = splitTokenAmount(text)
  return parts ? <>{parts.number}{' '}<span className="vp-token-unit">{parts.unit}</span></> : text
}

export function AnimatedText({ value }) {
  const text = String(value ?? 'Unavailable')
  const displayed = useAnimatedText(text)
  if (!parseMotionText(text)) return <TokenText value={text}/>
  return <><span className="vp-motion-visual" aria-hidden="true"><TokenText value={displayed}/></span><span className="vp-motion-final"><TokenText value={text}/></span></>
}

export function AnimatedNumber({ value, decimals = 2, suffix = '', prefix = '' }) {
  return <AnimatedText value={Number.isFinite(value) ? `${prefix}${value.toFixed(decimals)}${suffix}` : 'Unavailable'} />
}

export function AnimatedSvgText({ value, ...props }) {
  const displayed = useAnimatedText(value)
  return <g aria-hidden="true"><text {...props} className="vp-motion-svg-visual">{displayed}</text><text {...props} className="vp-motion-svg-final">{value}</text></g>
}
