// Charts for the PDF report, drawn with jsPDF lines and rectangles so they print
// sharp at any size. Same scales and colours as components/charts.jsx. Millimetres.
import { dayOf, isWeekend, niceScale } from './scale'
import { compact, money, percent, signed, sum } from './format'

export const INK = {
  orange: [171, 108, 69], canopy: [158, 88, 54], charcoal: [43, 49, 55], window: [32, 38, 43],
  sxpLit: [215, 155, 119], dxpLit: [141, 173, 203], pale: [195, 201, 207], rest: [217, 192, 176],
  text: [43, 49, 55], soft: [74, 83, 93], faint: [98, 108, 119], rule: [208, 213, 214], wash: [240, 242, 244], mute: [129, 139, 147],
  sxp: [181, 116, 77], dxp: [74, 111, 148], green: [63, 107, 83], red: [156, 64, 59], amber: [118, 86, 35], blue: [55, 90, 127], white: [255, 255, 255],
  lit: [241, 238, 233], tile: [240, 242, 242],
}
const AXIS = 11 // room for the numbers on the left

const small = (doc, color = INK.faint, size = 7.5, style = 'normal') => { doc.setFont('Archivo', style); doc.setFontSize(size); doc.setTextColor(...color) }
const dashed = (doc, x1, y1, x2, y2, color = INK.soft) => {
  doc.setDrawColor(...color); doc.setLineWidth(0.3); doc.setLineDashPattern([1.4, 1], 0)
  doc.line(x1, y1, x2, y2); doc.setLineDashPattern([], 0)
}
// A label over a plot needs a patch of white behind it to stay readable.
const onPlot = (doc, text, right, y) => {
  small(doc, INK.text, 7.5, 'bold')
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
    small(doc, INK.text, 7.5, 'bold'); doc.text(m.label, mx + (flip ? -1 : 1), y - 2, { align: flip ? 'right' : 'left' })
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
    else if (v > 0) { doc.setFillColor(...(v === best ? INK.orange : INK.rest)); doc.rect(mid - bar / 2, at(v), bar, at(0) - at(v), 'F') }
    if (v > 0) { small(doc, INK.text, 7.5, 'bold'); doc.text(v >= 1e5 ? compact(v) : money(v, 0), mid, at(v) - 1.2, { align: 'center' }) }
    small(doc, INK.soft, 7.5); doc.text(r.label, mid, y + h + 3.6, { align: 'center' })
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
    doc.setFillColor(...(Math.abs(p.value) <= tolerance ? INK.mute : p.value < 0 ? INK.red : tolerance ? INK.amber : INK.green))
    doc.rect(left + step * (i + 0.5) - bar / 2, p.value > 0 ? mid - bh : mid, bar, bh, 'F')
  })
  dayLabels(doc, points, (i) => left + step * (i + 0.5), step, y + h + 3.4)
}

// Ranked shares, one line each, split by fuel when a row says how. Returns the height used.
export function bars(doc, { x, y, w, rows, color = INK.soft, format = (v) => money(v, 0) }) {
  const max = Math.max(...rows.map(r => r.value), 1), total = sum(rows, 'value'), line = 6
  small(doc, INK.text, 8)
  const name = Math.max(...rows.map(r => doc.getTextWidth(r.label))) + 3
  const value = Math.max(...rows.map(r => doc.getTextWidth(format(r.value)))) + 11
  rows.forEach((r, i) => {
    const ty = y + i * line + 3
    small(doc, INK.text, 8); doc.text(r.label, x, ty)
    const long = Math.max((r.value / max) * (w - name - value), 0.4)
    if (r.sxp === undefined) { doc.setFillColor(...color); doc.rect(x + name, ty - 3.1, long, 4.2, 'F') }
    else {
      const first = long * (r.sxp / r.value)
      doc.setFillColor(...INK.sxp); if (r.sxp > 0) doc.rect(x + name, ty - 3.1, first, 4.2, 'F')
      doc.setFillColor(...INK.dxp); if (r.dxp > 0) doc.rect(x + name + first + (r.sxp > 0 ? 0.4 : 0), ty - 3.1, long - first - (r.sxp > 0 ? 0.4 : 0), 4.2, 'F')
    }
    doc.text(format(r.value), x + w - 9, ty, { align: 'right' })
    small(doc, INK.faint, 7.5); doc.text(percent((r.value / total) * 100, 0), x + w, ty, { align: 'right' })
  })
  return rows.length * line
}

// The month's days along the foot of the cover, on charcoal.
export function skyline(doc, { x, y, w, h, days, slots }) {
  const by = Object.fromEntries(days.map(d => [d.date, d])), max = Math.max(...days.map(d => d.litres), 1), step = w / slots.length, bar = step * 0.8
  const best = days.reduce((a, b) => (a && a.litres >= b.litres ? a : b), null)
  slots.forEach((date, i) => {
    const d = by[date], left = x + step * i + (step - bar) / 2, mid = x + step * (i + 0.5), tall = (v) => (v / max) * h
    if (d?.sxp > 0) { doc.setFillColor(...INK.sxpLit); doc.rect(left, y + h - tall(d.sxp), bar, tall(d.sxp), 'F') }
    if (d?.dxp > 0) { doc.setFillColor(...INK.dxpLit); doc.rect(left, y + h - tall(d.litres), bar, Math.max(tall(d.dxp) - 0.4, 0.2), 'F') }
    if (d && d === best) { small(doc, INK.white, 7.5, 'bold'); doc.text(`Best day, ${money(d.litres, 0)} L`, Math.min(Math.max(mid, x + 16), x + w - 16), y - 1.8, { align: 'center' }) }
    small(doc, INK.pale, 7.5); doc.text(String(dayOf(date)), mid, y + h + 3.4, { align: 'center' })
  })
}

const HEAT = [INK.wash, [240, 230, 222], [230, 210, 196], [218, 185, 163], [203, 154, 123], [134, 72, 40]]
// The month as a calendar, darker for busier. Returns the height used.
export function monthCalendar(doc, { x, y, w, weeks, headings, cell = 12 }) {
  const step = w / 7
  headings.forEach((d, i) => { small(doc, INK.soft, 7.5, 'bold'); doc.text(d.slice(0, 3), x + step * (i + 0.5), y, { align: 'center' }) })
  weeks.forEach((week, r) => week.forEach((c, i) => {
    if (!c) return
    const left = x + step * i, top = y + 2 + r * cell, color = c.level === 5 ? INK.white : INK.text
    doc.setFillColor(...HEAT[c.level]); doc.roundedRect(left + 0.4, top, step - 0.8, cell - 0.8, 1.1, 1.1, 'F')
    small(doc, c.level ? color : INK.faint, 7.5); doc.text(String(c.day), left + 1.8, top + 3.4)
    if (c.mark) { small(doc, color, 6, 'bold'); doc.text(c.mark, left + step - 1.6, top + 3.4, { align: 'right' }) }
    if (c.litres > 0) { small(doc, color, 8, 'bold'); doc.text(money(c.litres, 0), left + 1.8, top + cell - 2.8) }
  }))
  const foot = y + 2 + weeks.length * cell + 3.2
  small(doc, INK.soft, 7.5); doc.text('Quietest', x + 0.4, foot)
  let at = x + 13
  HEAT.slice(1).forEach(color => { doc.setFillColor(...color); doc.rect(at, foot - 2.3, 5, 2.6, 'F'); at += 5.4 })
  doc.text('Busiest', at + 1.5, foot)
  return weeks.length * cell + 6
}

// From the dealer margin down to what is left, a step for each kind of expense.
export function fall(doc, { x, y, w, h, steps }) {
  const color = { start: INK.orange, less: INK.charcoal, end: INK.green, loss: INK.red }
  const low = Math.min(...steps.map(s => Math.min(s.from, s.to)), 0), high = Math.max(...steps.map(s => Math.max(s.from, s.to)), 1)
  const at = (v) => y + ((high - v) / (high - low)) * h, step = w / steps.length, bar = Math.min(step * 0.74, 22)
  steps.forEach((s, i) => {
    const left = x + step * i + (step - bar) / 2, top = at(Math.max(s.from, s.to)), tall = Math.max(Math.abs(at(s.from) - at(s.to)), 0.5)
    if (i < steps.length - 1) { doc.setDrawColor(...INK.mute); doc.setLineWidth(0.15); doc.line(left + bar, at(s.to), left + step, at(s.to)) }
    doc.setFillColor(...color[s.kind]); doc.rect(left, top, bar, tall, 'F')
    small(doc, INK.text, 7.5, 'bold'); doc.text(`${s.value < 0 ? '−' : ''}${money(Math.abs(s.value), 0)}`, left + bar / 2, top - 1.4, { align: 'center' })
    small(doc, INK.soft, 7.5)
    const words = s.label.split(' '), lines = doc.getTextWidth(s.label) > step - 1 && words.length > 1 ? [words.slice(0, -1).join(' '), words.at(-1)] : [s.label]
    lines.forEach((t, k) => doc.text(t, left + bar / 2, y + h + 3.6 + k * 2.9 + (step < 16 && i % 2 ? 6 : 0), { align: 'center' }))
  })
  doc.setDrawColor(...INK.mute); doc.setLineWidth(0.2); doc.line(x, at(0), x + w, at(0))
}

// A tank, filled to the last dip and dashed at its lowest point.
export function gauge(doc, { x, y, w, h, tank }) {
  const color = tank.fuel_type === 'SXP' ? INK.sxp : INK.dxp, depth = (v) => y + h - v * h
  doc.setFillColor(221, 227, 232); doc.rect(x, y, w, h, 'F')
  doc.setFillColor(...color); doc.rect(x, depth(tank.fill), w, tank.fill * h, 'F')
  dashed(doc, x, depth(tank.low), x + w, depth(tank.low), INK.charcoal)
  doc.setDrawColor(...INK.charcoal); doc.setLineWidth(1.2); doc.rect(x, y, w, h, 'S')
  doc.setFillColor(...INK.window); doc.roundedRect(x + w / 2 - 9, y + 3, 18, 10.5, 1.2, 1.2, 'F')
  small(doc, tank.fuel_type === 'SXP' ? INK.sxpLit : INK.dxpLit, 12, 'display'); doc.text(percent(tank.fill * 100, 0), x + w / 2, y + 8.4, { align: 'center' })
  small(doc, INK.white, 7.5); doc.text('full', x + w / 2, y + 11.8, { align: 'center' })
}

// Days across, books down. Missing days are outlined, so they show in black and white too.
export function recordGrid(doc, { x, y, w, dates, rows }) {
  const name = 24, end = 18, step = (w - name - end) / dates.length, box = Math.min(step - 0.7, 5.2)
  small(doc, INK.faint, 7.5); dates.forEach((d, i) => doc.text(String(dayOf(d)), x + name + step * (i + 0.5), y, { align: 'center' }))
  rows.forEach((r, k) => {
    const top = y + 1.8 + k * 7
    small(doc, INK.text, 8, 'bold'); doc.text(r.label, x, top + 3.7)
    r.days.forEach((s, i) => {
      const left = x + name + step * (i + 0.5) - box / 2
      if (s === 'full') { doc.setFillColor(...INK.green); doc.rect(left, top, box, 5.2, 'F') }
      else { doc.setDrawColor(...(s === 'part' ? INK.amber : INK.red)); doc.setLineWidth(0.5); doc.rect(left + 0.25, top + 0.25, box - 0.5, 4.7, 'S'); if (s === 'part') doc.line(left + 0.3, top + 4.9, left + box - 0.3, top + 0.3) }
    })
    small(doc, INK.text, 8); doc.text(`${r.kept} of ${dates.length}`, x + w, top + 3.7, { align: 'right' })
  })
  return 2 + rows.length * 7
}

// A bar leaning left or right of a centre line, for a change against last month.
export function lean(doc, { x, y, w, value, most, color }) {
  const mid = x + w / 2, long = Math.max((Math.abs(value) / most) * (w / 2), 0.4)
  doc.setFillColor(...color); doc.rect(value < 0 ? mid - long : mid, y, long, 2.8, 'F')
  doc.setDrawColor(...INK.mute); doc.setLineWidth(0.2); doc.line(mid, y - 0.6, mid, y + 3.4)
}
