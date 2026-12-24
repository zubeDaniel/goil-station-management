import { useCallback, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { thisMonth, today } from '../lib/dates'

// Sets one value in the address and leaves the others alone; the default is left out.
const put = (setParams, key, value, fallback) => setParams(prev => {
  const next = new URLSearchParams(prev)
  if (value === fallback) next.delete(key)
  else next.set(key, value)
  return next
}, { replace: true })

// The day being entered lives in the address (?date=2026-12-01), so the home page
// can link straight to a missed day and the back button works.
export function useEntryDate() {
  const [params, setParams] = useSearchParams()
  const asked = params.get('date')
  const date = /^\d{4}-\d{2}-\d{2}$/.test(asked || '') && asked <= today() ? asked : today()
  const setDate = useCallback((d) => {
    if (d && d <= today()) put(setParams, 'date', d, today())
    document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [setParams])
  return [date, setDate]
}

export function useMonth() {
  const [params, setParams] = useSearchParams()
  const asked = params.get('month')
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked || '') && asked <= thisMonth() ? asked : thisMonth()
  const setMonth = useCallback((m) => put(setParams, 'month', m, thisMonth()), [setParams])
  return [month, setMonth]
}

export function useYear() {
  const [params, setParams] = useSearchParams()
  const now = thisMonth().slice(0, 4), asked = params.get('year')
  const year = /^20\d{2}$/.test(asked || '') && asked <= now ? asked : now
  const setYear = useCallback((y) => put(setParams, 'year', y, now), [setParams, now])
  return [year, setYear, now]
}

// Asks before the tab closes while something typed has not been saved.
export function useUnsaved(dirty) {
  useEffect(() => {
    if (!dirty) return undefined
    const warn = (e) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
}
