// Date helpers for 'YYYY-MM-DD' strings. Pure string/UTC arithmetic — no local
// timezone involved, so a date can never slip a day (Ghana is UTC+0 but dev
// machines and phones travelling abroad are not).
//
// Called during render, so nothing here may throw: anything that isn't a full
// YYYY-MM-DD string is returned unchanged (a date input is '' until complete).
const DAY = /^\d{4}-\d{2}-\d{2}$/

export const today = () => new Date().toISOString().slice(0, 10)
export const thisMonth = () => today().slice(0, 7)

export function addDays(dateStr, n) {
  if (typeof dateStr !== 'string' || !DAY.test(dateStr)) return dateStr
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (Number.isNaN(dt.getTime())) return dateStr
  dt.setUTCDate(dt.getUTCDate() + n)
  return dt.toISOString().slice(0, 10)
}

// Month arithmetic on the 1st, so stepping back from the 31st can't skip a month.
export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
}

export function monthRange(month) {
  return { start: `${month}-01`, end: addDays(`${addMonths(month, 1)}-01`, -1) }
}

const fmt = (value, options) => {
  const dt = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(dt.getTime()) ? value : dt.toLocaleDateString('en-GB', { timeZone: 'UTC', ...options })
}
const guard = (f) => (d) => (typeof d === 'string' && DAY.test(d) ? f(d) : d || '')

export const dayShort = guard(d => fmt(d, { weekday: 'short', day: 'numeric', month: 'short' }))
export const dayLong = guard(d => fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }))
export const dayYear = guard(d => fmt(d, { day: 'numeric', month: 'short', year: 'numeric' }))
export const dayMonth = guard(d => fmt(d, { day: 'numeric', month: 'short' }))
export const monthName = (m) => (/^\d{4}-\d{2}$/.test(m || '') ? fmt(`${m}-01`, { month: 'long', year: 'numeric' }) : '')
export const monthShort = (m) => (/^\d{4}-\d{2}$/.test(m || '') ? fmt(`${m}-01`, { month: 'short' }) : '')

// Messages from the report carry ISO dates; people read "12 Nov".
export const prettyDates = (text) => String(text ?? '').replace(/\b\d{4}-\d{2}-\d{2}\b/g, d => dayMonth(d))
