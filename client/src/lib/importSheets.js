import api, { errorText } from './api'

// SheetJS 0.18.5 on npm and cdnjs has CVE-2023-30533 (prototype pollution) and
// CVE-2024-22363 (ReDoS), both set off by reading a crafted file, and the fixed
// builds are only published on SheetJS's own CDN. The hash pins this exact build:
// if the file there ever changes, the browser refuses to run it.
// Loaded only when someone opens a file here; it used to hold up every page.
const SRC = 'https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js'
const HASH = 'sha384-gx12pQMMYnabkTgbCHqqrT65RwDnXI/f/dU2H9JUmT0KUeiMF5bf+yroQBmX0Nuk'
let loading = null
export function loadXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX)
  loading = loading || new Promise((resolve, reject) => {
    const s = Object.assign(document.createElement('script'), { src: SRC, integrity: HASH, crossOrigin: 'anonymous' })
    s.onload = () => resolve(window.XLSX)
    s.onerror = () => { loading = null; s.remove(); reject(new Error('The Excel reader could not be downloaded. Check your connection and choose the file again.')) }
    document.head.append(s)
  })
  return loading
}

// In the order they must go in: the sales book is checked against the meters and
// credit sales when it is saved, so those two have to be there first.
export const TYPES = [
  { key: 'meter', label: 'Meter book', names: ['meter book', 'meterbook', 'meter'] },
  { key: 'creditors', label: 'Credit sales', names: ['creditors', 'merka wood', 'credit sales'] },
  { key: 'sales', label: 'Sales book', names: ['sales book', 'salesbook', 'sales'] },
  { key: 'banking', label: 'Banking', names: ['banking', 'bank'] },
  { key: 'expenses', label: 'Expenses', names: ['expenses', 'expense'] },
]
export const typeOf = (sheet) => TYPES.find(t => t.names.includes(sheet.toLowerCase().trim()))?.key || ''

const pad = (n) => String(n).padStart(2, '0')
export function parseDate(v) {
  if (v === '' || v === null || v === undefined) return null
  if (typeof v === 'number') return new Date(Math.round((v - 25569) * 86400) * 1000).toISOString().slice(0, 10)
  const s = String(v).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/) // day first, as written in Ghana
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${pad(m[2])}-${pad(m[1])}`
  const d = new Date(s)
  // Read back in local time: converting to UTC could land on the day before.
  return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// "GHS 1,250.50" -> 1250.5
const n = (v) => { const x = parseFloat(String(v ?? '').replace(/[^\d.-]/g, '')); return Number.isFinite(x) ? x : 0 }
const CATEGORIES = ['Salaries', 'Maintenance', 'Utilities', 'Supplies', 'Transport', 'Other']

// One spreadsheet row -> the saves it needs: [{ url, body, what }]
function requestsFor(type, date, cell, creditors, defaultCreditor) {
  if (type === 'meter') {
    return [['P1', 'SXP'], ['P1', 'DXP'], ['P2', 'SXP'], ['P2', 'DXP'], ['P3', 'DXP']].flatMap(([pump, fuel]) => {
      const open = cell(`${pump} ${fuel} Open`), close = cell(`${pump} ${fuel} Close`)
      if (open === '' && close === '') return [] // nothing written for this nozzle
      return [{ url: '/meter', what: `Pump ${pump.slice(1)} ${fuel}`, body: { reading_date: date, pump_id: pump, fuel_type: fuel, opening_meter: n(open), closing_meter: n(close), rtt_litres: n(cell(`${pump} ${fuel} RTT`)) } }]
    })
  }
  if (type === 'creditors') {
    const name = String(cell('Creditor', 'Company', 'Name')).trim().toLowerCase()
    const creditor = name ? creditors.find(c => c.name.toLowerCase() === name) || creditors.find(c => c.name.toLowerCase().includes(name)) : creditors.find(c => c.id === defaultCreditor)
    const sxp = n(cell('SXP Litres', 'SXP')), dxp = n(cell('DXP Litres', 'DXP', 'Litres'))
    if (!sxp && !dxp) return []
    if (!creditor) throw new Error(name ? `no creditor called “${cell('Creditor', 'Company', 'Name')}”` : 'choose which creditor these sales belong to')
    return [{ url: '/creditors/credit-sales', what: creditor.name, body: { sale_date: date, creditor_id: creditor.id, sxp_litres: sxp, dxp_litres: dxp } }]
  }
  if (type === 'sales') {
    return [{ url: '/sales', what: 'sales', body: { entry_date: date, physical_cash_ghs: n(cell('Cash', 'Physical Cash')), coupons_ghs: n(cell('Coupons')), gocard_ghs: n(cell('GoCard', 'Go Card')), momo_ghs: n(cell('MoMo', 'Mobile Money')), genset_ghs: n(cell('Genset')), lubricant_ghs: n(cell('Lubricant', 'Lubricants')) } }]
  }
  if (type === 'banking') {
    return [{ url: '/banking', what: 'banking', body: { entry_date: date, nib_ghs: n(cell('NIB')), umb_momo_ghs: n(cell('MoMo', 'UMB', 'UMB/MoMo')), gocard_ghs: n(cell('GoCard', 'Go Card')), coupons_50_ghs: n(cell('Coupons 50', 'Coupons @50')), coupons_100_ghs: n(cell('Coupons 100', 'Coupons @100')) } }]
  }
  const category = CATEGORIES.find(c => c.toLowerCase() === String(cell('Category')).trim().toLowerCase()) || 'Other'
  return [{ url: '/expenses', what: 'expense', body: { expense_date: date, category, amount_ghs: n(cell('Amount', 'Amount (GHS)')), description: String(cell('Description', 'Details') || 'Imported'), receipt_number: String(cell('Receipt', 'Receipt No')) } }]
}

// Each row goes through the same endpoint as typing it in, so it gets the same checks.
export async function importSheet(XLSX, workbook, sheet, type, { creditors, defaultCreditor, onProgress, cancelled }) {
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheet], { defval: '' })
  const out = { imported: 0, skipped: 0, warnings: [] }
  const skip = (why) => { out.skipped++; out.warnings.push(why) }
  for (let i = 0; i < rows.length; i++) {
    if (cancelled()) { out.warnings.push(`Stopped at row ${i + 2}. Rows before it were saved.`); break }
    onProgress(i, rows.length)
    // Headings are matched without caring about capitals, spaces or underscores.
    const flat = Object.fromEntries(Object.entries(rows[i]).map(([k, v]) => [k.toLowerCase().replace(/[\s_]/g, ''), v]))
    const cell = (...names) => { for (const name of names) { const v = flat[name.toLowerCase().replace(/[\s_]/g, '')]; if (v !== undefined && v !== '') return v } return '' }
    if (cell('Date') === '') { if (Object.values(flat).some(v => v !== '')) skip(`Row ${i + 2}: no date`); continue }
    const date = parseDate(cell('Date'))
    if (!date) { skip(`Row ${i + 2}: “${cell('Date')}” is not a date`); continue }
    let requests
    try { requests = requestsFor(type, date, cell, creditors, defaultCreditor) } catch (e) { skip(`Row ${i + 2}, ${date}: ${e.message}`); continue }
    for (const r of requests) {
      try { await api.post(r.url, r.body); out.imported++ } catch (e) { skip(`Row ${i + 2}, ${date}, ${r.what}: ${errorText(e)}`) }
    }
  }
  return out
}
