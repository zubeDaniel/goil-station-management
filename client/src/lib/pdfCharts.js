// Charts for the PDF report, drawn with jsPDF lines and rectangles so they print
// sharp at any size. Same scales and colours as components/charts.jsx. Millimetres.
import { dayOf, isWeekend, niceScale } from './scale'
import { compact, money, percent, signed, sum } from './format'

export const INK = {
  orange: [232, 103, 26], canopy: [200, 79, 18], deep: [169, 64, 12], charcoal: [28, 28, 30],
  text: [28, 28, 30], soft: [74, 83, 93], faint: [98, 108, 119], rule: [214, 219, 224], wash: [240, 242, 244], mute: [140, 150, 161],
  sxp: [217, 95, 20], dxp: [31, 95, 168], green: [26, 107, 58], red: [185, 28, 28], amber: [138, 75, 8], blue: [22, 72, 160], white: [255, 255, 255],
}
const AXIS = 11 // room for the numbers on the left

const small = (doc, color = INK.faint, size = 6.5, style = 'normal') => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color) }
const dashed = (doc, x1, y1, x2, y2, color = INK.soft) => {
  doc.setDrawColor(...color); doc.setLineWidth(0.3); doc.setLineDashPattern([1.4, 1], 0)
  doc.line(x1, y1, x2, y2); doc.setLineDashPattern([], 0)
}
// A label over a plot needs a patch of white behind it to stay readable.
const onPlot = (doc, text, right, y) => {
  small(doc, INK.text, 6.5, 'bold')
  const w = doc.getTextWidth(text)
  doc.setFillColor(...INK.white); doc.rect(right - w - 0.8, y - 2.4, w + 1.4, 3.1, 'F')
  doc.text(text, right, y, { align: 'right' })
}

function grid(doc, { x, y, w, h, max }) {
  const scale = niceScale(max), at = (v) => y + h - (v / scale.max) * h
  small(doc)
  scale.ticks.forEach(t => {
    doc.setDrawColor(...(t === 0 ? INK.mute : INK.rule)); doc.setLineWidth(0.15)
    doc.line(x + AXIS, at(t), x + w, at(t))
    doc.text(compact(t), x + AXIS - 1.5, at(t) + 0.8, { align: 'right' })
  })
  return { at, left: x + AXIS, width: w - AXIS }
}

// items: [[label, colour], ...]
export function legend(doc, x, y, items) {
  items.forEach(([label, color]) => {
    doc.setFillColor(...color); doc.rect(x, y - 2.1, 2.4, 2.4, 'F')
    small(doc, INK.soft, 7.5); doc.text(label, x + 3.6, y)
    x += doc.getTextWidth(label) + 9
  })
}
export const FUELS = [['Super', INK.sxp], ['Diesel', INK.dxp]]

const stack = (doc, x, w, at, sxp, dxp) => {
  doc.setFillColor(...INK.sxp); if (sxp > 0) doc.rect(x, at(sxp), w, at(0) - at(sxp), 'F')
  const gap = sxp > 0 && dxp > 0 ? 0.35 : 0
  doc.setFillColor(...INK.dxp); if (dxp > 0) doc.rect(x, at(sxp + dxp), w, Math.max(at(sxp) - at(sxp + dxp) - gap, 0.2), 'F')
}

// Litres per day. A day with no reading is a gap; weekends are shaded.
export function dayBars(doc, { x, y, w, h, days, slots, average, marks = [] }) {
  const byDate = Object.fromEntries(days.map(d => [d.date, d]))
  const { left, width } = { left: x + AXIS, width: w - AXIS }
  const step = width / slots.length, bar = Math.min(step * 0.66, 6)
  doc.setFillColor(...INK.wash)
  slots.forEach((d, i) => { if (isWeekend(d)) doc.rect(left + step * i, y, step, h, 'F') })
  const { at } = grid(doc, { x, y, w, h, max: Math.max(...days.map(d => d.sxp + d.dxp), 1) })
  slots.forEach((date, i) => {
    const d = byDate[date], mid = left + step * (i + 0.5)
    if (d) stack(doc, mid - bar / 2, bar, at, d.sxp, d.dxp)
    small(doc); doc.text(String(dayOf(date)), mid, y + h + 3.4, { align: 'center' })
  })
  marks.forEach(m => {
    const i = slots.indexOf(m.date)
    if (i < 0) return
    const mx = left + step * i, flip = mx > left + width * 0.6
    doc.setDrawColor(...INK.charcoal); doc.setLineWidth(0.25); doc.line(mx, y - 4, mx, y + h)
    small(doc, INK.text, 6.5, 'bold'); doc.text(m.label, mx + (flip ? -1 : 1), y - 2, { align: flip ? 'right' : 'left' })
  })
  if (average > 0) { dashed(doc, left, at(average), left + width, at(average)); onPlot(doc, `Average ${money(average, 0)} L`, left + width, at(average) - 1) }
}

// rows: [{ label, sxp, dxp }] stacked, or [{ label, value }] with the highest picked out.
export function columns(doc, { x, y, w, h, rows, stacked }) {
  const total = (r) => (stacked ? r.sxp + r.dxp : r.value), best = Math.max(...rows.map(total), 1)
  const { at, left, width } = grid(doc, { x, y, w, h, max: best })
  const step = width / rows.length, bar = Math.min(step * 0.56, 13)
  rows.forEach((r, i) => {
    const mid = left + step * (i + 0.5), v = total(r)
    if (stacked) stack(doc, mid - bar / 2, bar, at, r.sxp, r.dxp)
    else if (v > 0) { doc.setFillColor(...(v === best ? INK.orange : INK.mute)); doc.rect(mid - bar / 2, at(v), bar, at(0) - at(v), 'F') }
    if (v > 0) { small(doc, INK.text, 6.5, 'bold'); doc.text(money(v, 0), mid, at(v) - 1.2, { align: 'center' }) }
    small(doc, INK.soft, 7); doc.text(r.label, mid, y + h + 3.6, { align: 'center' })
  })
}

// series: [{ key, color }]. With two, the space between them is shaded. A point with
// `received` gets a dot, which is how a delivery shows on a tank level.
export function lines(doc, { x, y, w, h, points, series }) {
  const { at, left, width } = grid(doc, { x, y, w, h, max: Math.max(...points.flatMap(p => series.map(s => p[s.key])), 1) })
  const step = width / Math.max(points.length - 1, 1), px = (i) => left + step * i
  const py = (p, s) => at(Math.max(p[s.key], 0))
  if (series.length === 2 && points.length > 1) {
    const outline = [...points.map((p, i) => [px(i), py(p, series[0])]), ...points.map((p, i) => [px(i), py(p, series[1])]).reverse()]
    doc.setFillColor(...INK.wash)
    doc.lines(outline.slice(1).map((p, i) => [p[0] - outline[i][0], p[1] - outline[i][1]]), outline[0][0], outline[0][1], [1, 1], 'F', true)
  }
  series.forEach(s => {
    doc.setDrawColor(...s.color); doc.setLineWidth(0.55); doc.setLineJoin('round')
    points.slice(1).forEach((p, i) => doc.line(px(i), py(points[i], s), px(i + 1), py(p, s)))
    points.forEach((p, i) => {
      if (!(p.received > 0)) return
      doc.setFillColor(...s.color); doc.setDrawColor(...INK.white); doc.setLineWidth(0.3); doc.circle(px(i), py(p, s), 1.1, 'FD')
      doc.setDrawColor(...s.color); doc.setLineWidth(0.55)
    })
  })
  dayLabels(doc, points, px, step, y + h + 3.4)
}

const dayLabels = (doc, points, px, step, y) => {
  const every = Math.ceil(5 / step)
  small(doc)
  points.forEach((p, i) => { if (i % every === 0) doc.text(String(dayOf(p.date)), px(i), y, { align: 'center' }) })
}

// points: [{ date, value }]. Grey means close enough.
export function overUnder(doc, { x, y, w, h, points, tolerance = 0 }) {
  const max = niceScale(Math.max(...points.map(p => Math.abs(p.value)), tolerance * 1.3, 1), 2).max
  const left = x + AXIS, width = w - AXIS, mid = y + h / 2, k = h / 2 / max, step = width / points.length, bar = Math.min(step * 0.62, 5)
  doc.setFillColor(...INK.wash); doc.rect(left, mid - tolerance * k, width, tolerance * k * 2, 'F')
  small(doc)
  ;[max, 0, -max].forEach(v => {
    doc.setDrawColor(...(v ? INK.rule : INK.mute)); doc.setLineWidth(0.15); doc.line(left, mid - v * k, left + width, mid - v * k)
    doc.text(v ? signed(v, 0) : '0', left - 1.5, mid - v * k + 0.8, { align: 'right' })
  })
  points.forEach((p, i) => {
    const bh = Math.abs(p.value) * k
    if (bh < 0.05) return
    doc.setFillColor(...(Math.abs(p.value) <= tolerance ? INK.mute : p.value > 0 ? INK.green : INK.red))
    doc.rect(left + step * (i + 0.5) - bar / 2, p.value > 0 ? mid - bh : mid, bar, bh, 'F')
  })
  dayLabels(doc, points, (i) => left + step * (i + 0.5), step, y + h + 3.4)
}

// Ranked shares, one line each. Returns the height used.
export function bars(doc, { x, y, w, rows, format = (v) => money(v, 0) }) {
  const max = Math.max(...rows.map(r => r.value), 1), total = sum(rows, 'value'), line = 6
  small(doc, INK.text, 8)
  const name = Math.max(...rows.map(r => doc.getTextWidth(r.label))) + 3
  const value = Math.max(...rows.map(r => doc.getTextWidth(format(r.value)))) + 11
  rows.forEach((r, i) => {
    const ty = y + i * line + 3
    small(doc, INK.text, 8); doc.text(r.label, x, ty)
    doc.setFillColor(...INK.soft); doc.rect(x + name, ty - 2.6, Math.max((r.value / max) * (w - name - value), 0.3), 3.2, 'F')
    doc.text(format(r.value), x + w - 9, ty, { align: 'right' })
    small(doc, INK.faint, 7); doc.text(percent((r.value / total) * 100, 0), x + w, ty, { align: 'right' })
  })
  return rows.length * line
}
