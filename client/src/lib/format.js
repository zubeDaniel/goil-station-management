export const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0 }
export const sum = (rows, key) => (rows || []).reduce((s, r) => s + num(typeof key === 'function' ? key(r) : r[key]), 0)

const at = (d) => ({ minimumFractionDigits: d, maximumFractionDigits: d })
export const money = (n, d = 2) => num(n).toLocaleString('en-GB', at(d))
export const ghs = (n, d = 2) => `${num(n) < 0 ? '−' : ''}GHS ${money(Math.abs(num(n)), d)}`
export const litres = (n, d = 0) => `${money(n, d)} L`
export const signed = (n, d = 2) => {
  const v = Math.round(num(n) * 10 ** d) / 10 ** d
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${money(Math.abs(v), d)}`
}
export const percent = (n, d = 1) => (n === null || n === undefined ? 'n/a' : `${money(n, d)}%`)
export const compact = (n) => {
  const v = num(n), a = Math.abs(v)
  if (a >= 1e6) return `${(v / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`
  if (a >= 1e4) return `${Math.round(v / 1e3)}K`
  return money(v, 0)
}
export const initials = (name) => (name || '').split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()
export const TANK = { TANK_A: 'Tank A', TANK_B: 'Tank B' }

// Opens in Excel with accents intact (BOM). A cell starting with = + - @ would be
// run as a formula there, so text like that is kept as text; real numbers pass through.
// columns: [[heading, key or (row) => value], ...]
export function downloadCsv(filename, columns, rows) {
  const cell = (v) => {
    if (v === null || v === undefined) return ''
    let s = String(v)
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = rows.map(r => columns.map(([, get]) => cell(typeof get === 'function' ? get(r) : r[get])).join(','))
  const body = [columns.map(([h]) => cell(h)).join(','), ...lines].join('\r\n')
  const url = URL.createObjectURL(new Blob([`\ufeff${body}`], { type: 'text/csv;charset=utf-8' }))
  Object.assign(document.createElement('a'), { href: url, download: filename }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// The sales book and the meters may differ by this many GHS in a day before anyone is told.
// server/lib/station.js has the same figure for the monthly report.
export const SALES_TOLERANCE = 50
