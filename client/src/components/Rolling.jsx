import { useEffect, useState } from 'react'
import { motionOK } from '../lib/motion'

const WHEEL = [...'0123456789'].join('\n')

// A figure that turns like the counter on a pump: each digit is a wheel, and the ones on
// the right spin longest. `value` is the finished text, so GHS, commas and L stay put.
// A screen reader is given the plain figure and never the wheels.
export default function Rolling({ value }) {
  const text = String(value), last = text.length - 1
  const [ready, setReady] = useState(() => !motionOK())
  useEffect(() => {
    if (ready) return undefined
    // Two frames: the wheels have to be painted at zero before they can turn.
    let id = requestAnimationFrame(() => { id = requestAnimationFrame(() => setReady(true)) })
    return () => cancelAnimationFrame(id)
  }, [ready])
  return (
    <span className="roll">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {/* Keys count from the right, so a figure that gains a digit keeps its other wheels. */}
        {[...text].map((c, i) => (/\d/.test(c)
          ? <span key={last - i} className="wheel" style={{ '--d': ready ? Number(c) : 0, '--n': Math.min(i, 9) }}><i>{c}</i><b>{WHEEL}</b></span>
          : <span key={`${last - i}${c}`}>{c}</span>))}
      </span>
    </span>
  )
}
