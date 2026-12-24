// Charts for the PDF report, drawn with jsPDF lines and rectangles so they print
// sharp at any size. Same scales and colours as components/charts.jsx. Millimetres.
import { dayOf, isWeekend, niceScale } from './scale'
import { compact, money, signed } from './format'

export const INK = {
  orange: [240, 129, 47], canopy: [200, 79, 18], edge: [169, 64, 12], charcoal: [76, 70, 59],
  text: [29, 26, 22], soft: [92, 85, 72], faint: [107, 99, 85], rule: [236, 229, 214], head: [207, 197, 177], wash: [250, 247, 240], ground: [243, 238, 225], mute: [176, 166, 147], rest: [255, 208, 168],
  sxp: [232, 103, 26], dxp: [31, 95, 168], green: [43, 110, 63], red: [179, 38, 30], amber: [201, 100, 15], blue: [31, 95, 168], white: [255, 255, 255],
}
// Bars have softly rounded tops and stand flat on the line.
const topped = (doc, x, y, w, h, color, round = 0.9) => {
  if (!(h > 0)) return
  doc.setFillColor(...color); const r = Math.min(round, h, w / 2), k = r * 0.55
  doc.lines([[0, r - h], [0, -k, r - k, -r, r, -r], [w - 2 * r, 0], [k, 0, r, r - k, r, r], [0, h - r]], x, y + h, [1, 1], 'F', true)
}
const pill = (doc, x, y, w, h, color, round = 1) => { if (!(w > 0)) return; const r = Math.min(round, h / 2, w / 2); doc.setFillColor(...color); doc.roundedRect(x, y, w, h, r, r, 'F') }
const AXIS = 11 // room for the numbers on the left

const small = (doc, color = INK.faint, size = 7.5, style = 'normal') => { doc.setFont('Archivo', style); doc.setFontSize(size); doc.setTextColor(...color) }
const dashed = (doc, x1, y1, x2, y2, color = INK.soft) => {
  doc.setDrawColor(...color); doc.setLineWidth(0.3); doc.setLineDashPattern([1.4, 1], 0)
  doc.line(x1, y1, x2, y2); doc.setLineDashPattern([], 0)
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
    doc.setFillColor(...color); doc.roundedRect(x, y - 2.1, 2.4, 2.4, 0.6, 0.6, 'F')
    small(doc, INK.soft, 7.5); doc.text(label, x + 3.6, y)
    x += doc.getTextWidth(label) + 9
  })
}
export const FUELS = [['Super', INK.sxp], ['Diesel', INK.dxp]]

const stack = (doc, x, w, at, sxp, dxp) => {
  if (sxp > 0) { if (dxp > 0) { doc.setFillColor(...INK.sxp); doc.rect(x, at(sxp), w, at(0) - at(sxp), 'F') } else topped(doc, x, at(sxp), w, at(0) - at(sxp), INK.sxp) }
  const gap = sxp > 0 && dxp > 0 ? 0.35 : 0
  if (dxp > 0) topped(doc, x, at(sxp + dxp), w, Math.max(at(sxp) - at(sxp + dxp) - gap, 0.2), INK.dxp)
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
  if (average > 0) { dashed(doc, left, at(average), left + width, at(average)); const t = `Average ${money(average, 0)} L`, ty = y - (marks.length ? 10 : 6); small(doc, INK.soft, 7.5); doc.text(t, left + width, ty, { align: 'right' }); const tx = left + width - doc.getTextWidth(t) - 2; dashed(doc, tx - 7, ty - 0.9, tx, ty - 0.9) }
}

// rows: [{ label, sxp, dxp }] stacked, or [{ label, value }] with the highest picked out.
export function columns(doc, { x, y, w, h, rows, stacked }) {
  const total = (r) => (stacked ? r.sxp + r.dxp : r.value), best = Math.max(...rows.map(total), 1)
  const { at, left, width } = grid(doc, { x, y, w, h, max: best })
  const step = width / rows.length, bar = Math.min(step * 0.56, 13)
  rows.forEach((r, i) => {
    const mid = left + step * (i + 0.5), v = total(r)
    if (stacked) stack(doc, mid - bar / 2, bar, at, r.sxp, r.dxp)
    else if (v > 0) topped(doc, mid - bar / 2, at(v), bar, at(0) - at(v), v === best ? INK.orange : INK.rest)
    if (v > 0) { small(doc, INK.text, 7.5, 'bold'); doc.text(v >= 1e5 ? compact(v) : money(v, 0), mid, at(v) - 1.2, { align: 'center' }) }
    small(doc, INK.soft, 7.5); doc.text(r.label, mid, y + h + 3.6, { align: 'center' })
  })
}


const dayLabels = (doc, points, px, step, y) => {
  const every = Math.ceil(5 / step)
  small(doc)
  points.forEach((p, i) => { if (i % every === 0) doc.text(String(dayOf(p.date)), px(i), y, { align: 'center' }) })
}

// points: [{ date, value }]. Grey means close enough. oneWay keeps no room below the line.
export function overUnder(doc, { x, y, w, h, points, tolerance = 0, oneWay = !tolerance && points.every(p => p.value >= 0) }) {
  const max = niceScale(Math.max(...points.map(p => Math.abs(p.value)), tolerance * 1.3, 1), 2).max
  const left = x + AXIS, width = w - AXIS, mid = oneWay ? y + h : y + h / 2, k = (oneWay ? h : h / 2) / max, step = width / points.length, bar = Math.min(step * 0.62, 5)
  doc.setFillColor(...INK.wash); doc.rect(left, mid - tolerance * k, width, tolerance * k * (oneWay ? 1 : 2), 'F')
  small(doc)
  ;(oneWay ? [max, max / 2, 0] : [max, 0, -max]).forEach(v => {
    doc.setDrawColor(...(v ? INK.rule : INK.mute)); doc.setLineWidth(0.15); doc.line(left, mid - v * k, left + width, mid - v * k)
    doc.text(oneWay ? compact(v) : v ? signed(v, 0) : '0', left - 1.5, mid - v * k + 0.8, { align: 'right' })
  })
  points.forEach((p, i) => {
    const bh = Math.abs(p.value) * k
    if (bh < 0.05) return
    doc.setFillColor(...(Math.abs(p.value) <= tolerance ? INK.mute : p.value < 0 ? INK.red : tolerance ? INK.amber : INK.green))
    if (p.value > 0) topped(doc, left + step * (i + 0.5) - bar / 2, mid - bh, bar, bh, Math.abs(p.value) <= tolerance ? INK.mute : tolerance ? INK.amber : INK.green, 0.7)
    else doc.rect(left + step * (i + 0.5) - bar / 2, mid, bar, bh, 'F')
  })
  dayLabels(doc, points, (i) => left + step * (i + 0.5), step, y + h + 3.4)
}


const HEAT = [INK.wash, [255, 241, 227], [255, 221, 189], [255, 192, 138], [249, 156, 82], [232, 116, 42]]
const heatKey = (doc, x, y) => {
  small(doc, INK.soft, 7.5); doc.text('Quietest', x, y)
  let at = x + 12.6
  HEAT.slice(1).forEach(color => { doc.setFillColor(...color); doc.roundedRect(at, y - 2.3, 5, 2.6, 0.7, 0.7, 'F'); at += 5.4 })
  doc.text('Busiest', at + 1.5, y)
}
// The month as a calendar, darker for busier. Returns the height used.
export function monthCalendar(doc, { x, y, w, weeks, headings, cell = 12 }) {
  const step = w / 7
  headings.forEach((d, i) => { small(doc, INK.soft, 7.5, 'bold'); doc.text(d.slice(0, 3), x + step * (i + 0.5), y, { align: 'center' }) })
  weeks.forEach((week, r) => week.forEach((c, i) => {
    if (!c) return
    const left = x + step * i, top = y + 2 + r * cell, color = c.level ? [42, 18, 6] : INK.faint
    doc.setFillColor(...HEAT[c.level]); doc.roundedRect(left + 0.4, top, step - 0.8, cell - 0.8, 1.6, 1.6, 'F')
    small(doc, c.level ? color : INK.faint, 7.5); doc.text(String(c.day), left + 1.8, top + 3.4)
    if (c.mark) { small(doc, color, 6, 'bold'); doc.text(c.mark, left + step - 1.6, top + 3.4, { align: 'right' }) }
    if (c.litres > 0) { small(doc, color, 8, 'bold'); doc.text(money(c.litres, 0), left + 1.8, top + cell - 2.8) }
  }))
  const foot = y + 2 + weeks.length * cell + 3.2
  heatKey(doc, x + 0.4, foot)
  return weeks.length * cell + 6
}

// Steps from one total to another: what was added, what was taken off, what is left.
const STEP = { start: [240, 163, 102], total: [240, 163, 102], add: [200, 189, 168], less: [143, 133, 116], up: [104, 158, 120], down: INK.red, end: INK.green, loss: INK.red }
export function trail(doc, { x, y, w, h, steps }) {
  const low = Math.min(...steps.map(s => Math.min(s.from, s.to)), 0), high = Math.max(...steps.map(s => Math.max(s.from, s.to)), 1)
  const at = (v) => y + ((high - v) / (high - low)) * h, step = w / steps.length, bar = Math.min(step * 0.74, 22)
  steps.forEach((s, i) => {
    const left = x + step * i + (step - bar) / 2, top = at(Math.max(s.from, s.to)), tall = Math.max(Math.abs(at(s.from) - at(s.to)), 0.5)
    if (i < steps.length - 1) { doc.setDrawColor(...INK.mute); doc.setLineWidth(0.15); doc.line(left + bar, at(s.to), left + step, at(s.to)) }
    pill(doc, left, top, bar, tall, STEP[s.kind])
    small(doc, INK.text, 7.5, 'bold'); doc.text(s.show ?? `${s.value < 0 ? '−' : ''}${money(Math.abs(s.value), 0)}`, left + bar / 2, top - 1.4, { align: 'center' })
    small(doc, INK.soft, 7.5)
    const lines = []
    s.label.split(' ').forEach(word => { const line = lines.length ? `${lines.at(-1)} ${word}` : word; if (lines.length && doc.getTextWidth(line) <= step - 1.5) lines[lines.length - 1] = line; else lines.push(word) })
    lines.forEach((t, k) => doc.text(t, left + bar / 2, y + h + 3.6 + k * 2.9, { align: 'center' }))
  })
  doc.setDrawColor(...INK.mute); doc.setLineWidth(0.2); doc.line(x, at(0), x + w, at(0))
}

// Names down, headings across, darker for more. Each row is shaded on its own scale, so a
// small nozzle's busy day shows as clearly as a large one's.
export function heatGrid(doc, { x, y, w, headings, rows, name = 26, cell = 8.2 }) {
  const step = (w - name) / headings.length
  headings.forEach((t, i) => { small(doc, INK.soft, 7.5, 'bold'); doc.text(t, x + name + step * (i + 0.5), y, { align: 'center' }) })
  rows.forEach((r, k) => {
    const top = y + 2 + k * cell, seen = r.values.filter(v => v > 0), least = Math.min(...seen), span = Math.max(...seen) - least
    small(doc, INK.text, 8, 'bold'); doc.text(r.label, x, top + cell / 2 + 0.7)
    r.values.forEach((v, i) => {
      const level = v > 0 ? (span > 0 ? Math.min(5, 1 + Math.floor(((v - least) / span) * 5)) : 3) : 0
      doc.setFillColor(...HEAT[level]); doc.roundedRect(x + name + step * i + 0.4, top, step - 0.8, cell - 0.8, 1.2, 1.2, 'F')
      small(doc, level ? [42, 18, 6] : INK.faint, 8, level === 5 ? 'bold' : 'normal'); doc.text(v > 0 ? money(v, 0) : 'none', x + name + step * (i + 0.5), top + cell / 2 + 0.7, { align: 'center' })
    })
  })
  return 2 + rows.length * cell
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
      if (s === 'full') { doc.setFillColor(...INK.green); doc.roundedRect(left, top, box, 5.2, 1, 1, 'F') }
      else { doc.setDrawColor(...(s === 'part' ? INK.amber : INK.red)); doc.setLineWidth(0.5); doc.rect(left + 0.25, top + 0.25, box - 0.5, 4.7, 'S'); if (s === 'part') doc.line(left + 0.3, top + 4.9, left + box - 0.3, top + 0.3) }
    })
    small(doc, INK.text, 8); doc.text(`${r.kept} of ${dates.length}`, x + w, top + 3.7, { align: 'right' })
  })
  return 2 + rows.length * 7
}

// A bar leaning left or right of a centre line, for a change against last month.
export function lean(doc, { x, y, w, value, most, color }) {
  const mid = x + w / 2, long = Math.max((Math.abs(value) / most) * (w / 2), 0.4)
  pill(doc, value < 0 ? mid - long : mid, y, long, 2.8, color, 0.7)
  doc.setDrawColor(...INK.mute); doc.setLineWidth(0.2); doc.line(mid, y - 0.6, mid, y + 3.4)
}

// One bar for each month with its figure on it, above or below the line.
export function monthBars(doc, { x, y, w, h, rows, format = (v) => money(v, 0) }) {
  const seen = rows.filter(r => r.value !== null), high = Math.max(...seen.map(r => r.value), 0), low = Math.min(...seen.map(r => r.value), 0), span = high - low || 1
  const at = (v) => y + ((high - v) / span) * h, step = w / rows.length, bar = Math.min(step * 0.62, 13)
  rows.forEach((r, i) => {
    const mid = x + step * (i + 0.5)
    small(doc, INK.soft, 7.5); doc.text(r.label, mid, y + h + (low < 0 ? 7.4 : 3.8), { align: 'center' })
    if (r.value === null) return
    const color = r.color || INK.orange
    if (r.value >= 0) topped(doc, mid - bar / 2, at(r.value), bar, at(0) - at(r.value), color)
    else { doc.setFillColor(...(r.color || INK.red)); doc.rect(mid - bar / 2, at(0), bar, at(r.value) - at(0), 'F') }
    small(doc, INK.text, 7.5, 'bold'); doc.text(format(r.value), mid, r.value >= 0 ? at(r.value) - 1.3 : at(r.value) + 3.2, { align: 'center' })
  })
  doc.setDrawColor(...INK.mute); doc.setLineWidth(0.2); doc.line(x, at(0), x + w, at(0))
}

// Every day of the year: months down, days across, darker for busier.
export function yearGrid(doc, { x, y, w, rows, cell = 6 }) {
  const name = 11, step = (w - name) / 31, all = rows.flatMap(r => r.values).filter(v => v > 0).sort((a, b) => a - b)
  // Fifths of the days rather than of the litres, so one record day does not wash out the rest.
  const cuts = [0.2, 0.4, 0.6, 0.8].map(q => all[Math.floor(all.length * q)])
  small(doc, INK.faint, 7); for (let d = 1; d <= 31; d++) if (d === 1 || d % 5 === 0) doc.text(String(d), x + name + step * (d - 0.5), y, { align: 'center' })
  rows.forEach((r, k) => {
    const top = y + 1.6 + k * cell
    small(doc, INK.text, 7.5, 'bold'); doc.text(r.label, x, top + cell / 2 + 0.6)
    r.values.forEach((v, i) => { if (v === null) return; doc.setFillColor(...HEAT[v > 0 ? 1 + cuts.filter(c => v >= c).length : 0]); doc.roundedRect(x + name + step * i + 0.25, top, step - 0.5, cell - 0.5, 0.8, 0.8, 'F') })
  })
  const foot = y + 1.6 + rows.length * cell + 3.4; heatKey(doc, x + name, foot)
  return 1.6 + rows.length * cell + 5
}
