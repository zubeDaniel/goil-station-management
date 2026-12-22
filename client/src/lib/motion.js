import { useEffect, useLayoutEffect, useRef, useState } from 'react'

// Motion that needs JavaScript. The timings and everything else live in motion.css.
// A device that asks for less movement gets less, unless the person has chosen in the account
// menu. Windows often has its animations off for speed, not because anyone wanted that here.
// The answer sits on <html data-motion>, which is all the stylesheets look at.
const KEY = 'goil_motion', still = window.matchMedia('(prefers-reduced-motion: reduce)')
const chosen = () => { try { return localStorage.getItem(KEY) } catch { return null } }
const settle = () => { document.documentElement.dataset.motion = chosen() || (still.matches ? 'off' : 'on') }
settle()
still.addEventListener('change', settle)

export const motionOK = () => document.documentElement.dataset.motion === 'on'
export function setMotion(on) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* storage is blocked; it lasts until the page closes */ }
  document.documentElement.dataset.motion = on ? 'on' : 'off'
}

// Says when something first comes into view, so a chart far down the page draws itself
// when it is reached and not while nobody is looking. Returns [ref, class name].
export function useSeen() {
  const ref = useRef(null)
  const [state, setState] = useState(() => (motionOK() ? 'is-waiting' : ''))
  useEffect(() => {
    if (!ref.current || !motionOK()) return undefined
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setState('is-seen'); io.disconnect() }
    }, { threshold: 0.15 })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [])
  return [ref, state]
}

// Which way the page moves: going down the menu it comes up from below, going back up it
// comes from above.
export function useDirection(at) {
  const [last, setLast] = useState({ at, way: 1 })
  if (last.at === at) return last.way
  const way = at > last.at ? 1 : -1
  setLast({ at, way })
  return way
}

// Keeps a marker behind the open item of a menu, so it glides from one to the next.
export function useMarker(key) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const mark = ref.current, menu = mark.parentElement
    const place = () => {
      const on = menu.querySelector('a.active')
      mark.hidden = !on
      if (on) Object.assign(mark.style, { transform: `translate(${on.offsetLeft}px, ${on.offsetTop}px)`, width: `${on.offsetWidth}px`, height: `${on.offsetHeight}px` })
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(menu)
    return () => ro.disconnect()
  }, [key])
  return ref
}

// React takes a closed dialog off the page at once. This leaves a still copy behind for a
// moment so it can be seen to leave. The real one is already gone, so nothing waits for it.
export function useParting(ref) {
  useLayoutEffect(() => {
    const dialog = ref.current
    return () => {
      const box = dialog.querySelector('.modal-box')
      if (!box || !motionOK()) return
      const { left, top, width, height } = box.getBoundingClientRect(), copy = box.cloneNode(true)
      const scrolled = box.querySelector('.modal-body').scrollTop
      queueMicrotask(() => {
        if (dialog.isConnected) return // still open: React only ran its double check
        const scrim = document.createElement('div')
        copy.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'))
        Object.assign(copy.style, { position: 'fixed', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` })
        scrim.className = 'modal is-parting no-print'
        scrim.inert = true
        scrim.append(copy)
        document.body.append(scrim)
        copy.querySelector('.modal-body').scrollTop = scrolled
        setTimeout(() => scrim.remove(), 200)
      })
    }
  }, [ref])
}
