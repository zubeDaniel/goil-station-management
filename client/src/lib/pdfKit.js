// The page furniture every PDF report is built from: headings, tables, rings and the running
// head. Millimetres on A4. `p.y` is where the next thing goes; everything here moves it down.
import regular from '../assets/fonts/Archivo-Regular.ttf?inline'
import bold from '../assets/fonts/Archivo-Bold.ttf?inline'
import display from '../assets/fonts/Archivo-Display.ttf?inline'
import { INK } from './pdfCharts'
import { percent, sum } from './format'

export const W = 210, H = 297, X = 18, CW = W - X * 2, TOP = 24, BOTTOM = H - 21
const DEEP = [154, 63, 8], HEAD = [243, 238, 225]
export const UPDOWN = { 'is-up': INK.green, 'is-down': INK.red }
// Shares run from dark to light, biggest first, so the order still reads in black and white.
export const SHADES = [[143, 54, 8], [200, 79, 18], [238, 138, 69], [247, 188, 139], [200, 189, 168], [226, 219, 204]]
const shade = (n, colors = SHADES) => colors[Math.min(n, colors.length - 1)]
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
export const and = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`)
// More slices than shades cannot be told apart, so the small ones are added together.
export const few = (list, most = 5) => { const l = [...list].filter(x => x.value > 0).sort((a, b) => b.value - a.value); return l.length <= most ? l : [...l.slice(0, most - 1), { label: 'All others', value: sum(l.slice(most - 1), 'value') }] }
// The built-in letters stop at Latin-1, so Twi names are written with the nearest plain letter.
const SWAP = { ɛ: 'e', Ɛ: 'E', ɔ: 'o', Ɔ: 'O', ŋ: 'n', Ŋ: 'N' }
const plain = (t) => Array.from(String(t ?? ''), c => SWAP[c] ?? (c.codePointAt(0) < 256 || '−–—‘’“”…'.includes(c) ? c : c.normalize('NFKD').replace(/[^\x20-\xFF]/g, '') || '?')).join('')

export function startPdf(JsPDF, { station, period }) {
  const doc = new JsPDF({ unit: 'mm', format: 'a4', compress: true })
  ;[['normal', regular], ['bold', bold], ['display', display]].forEach(([s, url]) => { doc.addFileToVFS(`Archivo-${s}.ttf`, url.slice(url.indexOf(',') + 1)); doc.addFont(`Archivo-${s}.ttf`, 'Archivo', s) })
  const write = doc.text.bind(doc), measure = doc.getTextWidth.bind(doc)
  doc.text = (t, ...rest) => write(plain(t).replaceAll('\xA0', ' '), ...rest)
  doc.getTextWidth = (t) => measure(plain(t))
  const p = { y: 0 }, toc = []
  let figures = 0, tables = 0, secNo = '', subNo = 0

  const font = (size, style = 'normal', color = INK.text) => { doc.setFont('Archivo', style); doc.setFontSize(size); doc.setTextColor(...color) }
  const fill = (c, x, at, w, h, round = 0) => { doc.setFillColor(...c); if (round) doc.roundedRect(x, at, w, h, round, round, 'F'); else doc.rect(x, at, w, h, 'F') }
  const rule = (c, width, at = p.y, x = X, w = CW) => { doc.setDrawColor(...c); doc.setLineWidth(width); doc.line(x, at, x + w, at) }
  const fit = (t, size, style, color, width) => { font(size, style, color); while (size > 6.5 && doc.getTextWidth(t) > width) { size -= 0.5; doc.setFontSize(size) } }
  const wrap = (t, w) => doc.splitTextToSize(plain(t).replace(/GHS (?=\d)/g, 'GHS\xA0').replace(/(\d) (L|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b/g, '$1\xA0$2'), w * 0.985)
  const newPage = () => { doc.addPage(); p.y = TOP }
  const need = (h) => { if (p.y + h > BOTTOM) newPage() }
  const para = (t, { size = 9, color = INK.charcoal, after = 3.5, x = X, w = CW, style = 'normal' } = {}) => {
    if (!t) return
    font(size, style, color); wrap(t, w).forEach(line => { need(5); font(size, style, color); doc.text(line, x, p.y); p.y += size * 0.5 }); p.y += after
  }
  // A new part starts on the same page when a good half of it is still free.
  const section = (no, title, message, { fresh = p.y > 125 } = {}) => {
    if (fresh) newPage(); else p.y += 12
    secNo = no; subNo = 0; toc.push([no, title, doc.getNumberOfPages(), 0])
    font(22, 'bold', INK.canopy); doc.text(no, X, p.y + 7); const at = no ? X + Math.max(doc.getTextWidth(no) + 5, 13) : X
    font(22, 'bold'); doc.text(title, at, p.y + 7, { charSpace: -0.12 }); p.y += 12; rule(INK.text, 0.6); p.y += 7.5
    if (message) para(message, { size: 11.5, color: INK.text, after: 1 })
  }
  const sub = (title, keep = 30) => {
    if (p.y > TOP + 1) p.y += 3
    need(keep + 8); subNo++; const no = secNo && `${secNo}.${subNo}`; if (no) toc.push([no, title, doc.getNumberOfPages(), 1])
    font(12.5, 'bold', INK.canopy); doc.text(no, X, p.y + 3); font(12.5, 'bold'); doc.text(title, no ? X + 10 : X, p.y + 3); p.y += 9
  }
  const caption = (kind, title, x = X, w = CW, at = p.y) => {
    const label = `${kind} ${kind === 'Figure' ? ++figures : ++tables}`
    font(8.5, 'bold', DEEP); doc.text(label, x, at); const left = doc.getTextWidth(label) + 2.4
    font(8.5, 'bold'); wrap(title, w - left).forEach((t, n) => doc.text(t, x + left, at + n * 4))
  }
  // The answer first, in bold; under it, what is drawn. Returns where the drawing starts.
  const figure = (answer, drawn, { x = X, w = CW, at = p.y } = {}) => {
    const label = `Figure ${++figures}`
    font(8.5, 'bold', DEEP); doc.text(label, x, at); const left = doc.getTextWidth(label) + 2.4
    font(9, 'bold'); const lines = wrap(answer, w - left); lines.forEach((t, n) => doc.text(t, x + left, at + n * 4.1))
    font(7.5, 'normal', INK.soft); const under = wrap(drawn, w - left); under.forEach((t, n) => doc.text(t, x + left, at + lines.length * 4.1 + n * 3.4))
    return at + lines.length * 4.1 + under.length * 3.4 + 2.5
  }
  const source = (t, x = X, at = p.y) => { font(7, 'normal', INK.faint); doc.text(`Source: ${t}`, x, at) }

  // Four figures between thin rules.
  const kpis = (list) => {
    const w = CW / 4; need(25); rule(INK.text, 0.4)
    list.forEach(([label, value, note, change], n) => {
      const x = X + n * w + (n ? 4 : 0), room = w - 7
      if (n) { doc.setDrawColor(...INK.head); doc.setLineWidth(0.2); doc.line(X + n * w, p.y + 3.5, X + n * w, p.y + 19) }
      font(8, 'normal', INK.charcoal); doc.text(label, x, p.y + 6); fit(value, 16, 'bold', INK.text, room); doc.text(value, x, p.y + 13.2)
      let at = x
      if (change) { font(7.5, 'bold', UPDOWN[change.tone] || INK.text); const t = `${change.text}${note ? ', ' : ''}`; doc.text(t, at, p.y + 18.4); at += doc.getTextWidth(t) }
      fit(note || '', 7.5, 'normal', INK.soft, x + room - at); doc.text(note || '', at, p.y + 18.4)
    })
    p.y += 22; rule(INK.head, 0.2); p.y += 1
  }

  // Shape and word both carry the status, so it survives a black and white copy.
  const mark = (tone, x, at) => {
    doc.setFillColor(...(tone === 'good' ? INK.green : tone === 'bad' ? INK.red : tone === 'info' ? INK.blue : INK.amber))
    if (tone === 'bad') doc.rect(x, at - 2.5, 2.7, 2.7, 'F')
    else if (tone === 'warn') doc.triangle(x - 0.1, at + 0.2, x + 3, at + 0.2, x + 1.45, at - 2.6, 'F')
    else doc.circle(x + 1.4, at - 1.1, 1.4, 'F')
  }
  const status = (tone, text) => ({ mark: tone, text, bold: true })

  // heads: [[heading, isNumber, share?], ...]. Text wraps inside a column that has a share.
  const table = (title, heads, rows, { foot, size: wanted = 8, x = X, w = CW, pad = 1.55, src } = {}) => {
    const cell = (c) => (Array.isArray(c) ? { list: c } : c !== null && typeof c === 'object' ? c : { text: c ?? '' })
    const all = foot ? [...rows, foot] : rows, edge = 1.8, inner = w - edge * 2, line0 = (s) => s * 0.46 + 0.35
    let size = wanted, widths; const fixed = heads.some(h => h[2])
    const gap = 3.2, own = (c) => { const v = cell(c); return Math.max(v.width || 0, ...(v.list || [v.text]).map(t => doc.getTextWidth(String(t)) + (v.mark ? 4.4 : 0))) }
    for (;; size -= 0.5) {
      font(size, 'bold'); widths = heads.map(([h], n) => Math.max(doc.getTextWidth(h), ...all.map(row => own(row[n]))) + gap)
      if (fixed) { const free = inner - widths.reduce((a, v, n) => a + (heads[n][2] ? 0 : v), 0), parts = sum(heads, h => h[2] || 0); widths = widths.map((v, n) => (heads[n][2] ? (free * heads[n][2]) / parts : v)); break }
      if (sum(widths, v => v) <= inner || size <= 6) break
    }
    if (!fixed) { const over = sum(widths, v => v) - inner; if (over > 0) { const words = heads.map(([, n], k) => (n ? 0 : widths[k])), total = sum(words, v => v) || 1; widths = widths.map((v, k) => v - (words[k] / total) * over) } else widths = widths.map(v => v - over / heads.length) }
    const line = line0(size), leftOf = (n) => x + edge + sum(widths.slice(0, n), v => v)
    const clip = (t, room) => { let s = String(t); while (s.length > 1 && doc.getTextWidth(s) > room) s = `${s.replace(/…$/, '').slice(0, -1)}…`; return s }
    const linesOf = (c, n) => { const v = cell(c); font(size, v.bold ? 'bold' : 'normal'); return v.list || (heads[n][2] ? wrap(String(v.text), widths[n] - gap) : [v.text]) }
    const put = (t, n, at, style, color, shift = 0) => { font(size, style, color); if (heads[n][1]) doc.text(String(t), leftOf(n) + widths[n] - (n === heads.length - 1 ? 0 : gap), at, { align: 'right' }); else doc.text(clip(t, widths[n] - 1 - shift), leftOf(n) + shift, at) }
    const header = () => { fill(HEAD, x, p.y, w, line + 3.4); rule(INK.text, 0.35, p.y, x, w); heads.forEach(([h], n) => put(h, n, p.y + line + 0.9, 'bold', INK.text)); p.y += line + 3.4; rule(INK.head, 0.2, p.y, x, w); p.y += line + pad - 0.5 }
    const body = (row, strong, end) => {
      const sets = row.map((c, n) => linesOf(c, n)), high = Math.max(...sets.map(t => t.length))
      if (p.y + (high - 1) * line + pad + (end && foot ? line + pad * 2 : 0) > BOTTOM) { newPage(); if (title) { font(8.5, 'bold', DEEP); doc.text(`${name}, continued`, x, p.y + 1); p.y += 4 } header() }
      if (strong) rule(INK.text, 0.35, p.y - line - pad + 0.7, x, w)
      row.forEach((c, n) => {
        const v = cell(c)
        if (v.draw) v.draw(leftOf(n), p.y - 2.5, widths[n] - gap)
        if (v.mark) mark(v.mark, leftOf(n), p.y)
        sets[n].forEach((t, k) => put(t, n, p.y + k * line, strong || v.bold || (v.list && k === sets[n].length - 1) ? 'bold' : 'normal', v.color || INK.text, v.mark ? 4.4 : 0))
      })
      p.y += (high - 1) * line + pad; rule(strong ? INK.text : INK.rule, strong ? 0.35 : 0.2, p.y, x, w); p.y += line + pad - 0.5
    }
    // A short table is not split over two pages.
    need(rows.length > 14 ? 24 : (rows.length + (foot ? 3 : 2)) * (line + pad * 2) + 6); const name = `Table ${tables + 1}`
    if (title) { caption('Table', title, x, w, p.y + 1); p.y += 4 }
    header(); rows.forEach((row, n) => body(row, false, n === rows.length - 1)); if (foot) body(foot, true)
    p.y += 1; if (src) { source(src, x, p.y); p.y += 3 } ; p.y += 3
  }

  // A ring of shares. Each slice is named, with its share, beside it.
  const donut = ({ cx, cy, radius, parts, middle, under, colors = SHADES }) => {
    const total = sum(parts, 'value') || 1, hole = radius * 0.58
    const at = (a, d) => [cx + d * Math.sin(a), cy - d * Math.cos(a)]
    let from = 0
    const named = [] // where shares are written, so two thin slices never print over each other
    parts.forEach((p, n) => {
      const sweep = (p.value / total) * Math.PI * 2, to = from + sweep, steps = Math.max(Math.ceil(sweep / (Math.PI / 6)), 1), path = []
      const arc = (a0, a1, d) => { const k = (4 / 3) * Math.tan((a1 - a0) / 4) * d; const [x0, y0] = at(a0, d), [x1, y1] = at(a1, d); path.push([k * Math.cos(a0), k * Math.sin(a0), x1 - x0 - k * Math.cos(a1), y1 - y0 - k * Math.sin(a1), x1 - x0, y1 - y0]) }
      const [sx, sy] = at(from, radius)
      for (let q = 0; q < steps; q++) arc(from + (sweep * q) / steps, from + (sweep * (q + 1)) / steps, radius)
      const [ox, oy] = at(to, radius), [ix, iy] = at(to, hole); path.push([ix - ox, iy - oy])
      for (let q = steps; q > 0; q--) arc(from + (sweep * q) / steps, from + (sweep * (q - 1)) / steps, hole)
      doc.setFillColor(...shade(n, colors)); doc.setDrawColor(...INK.white); doc.setLineWidth(0.5); doc.lines(path, sx, sy, [1, 1], 'FD', true)
      const mid = (from + to) / 2, share = percent((p.value / total) * 100, 0)
      const [lx, ly] = at(mid, radius + 3.2), right = Math.sin(mid) >= 0
      if (p.value / total >= 0.015 && !named.some(([a, b]) => Math.abs(a - lx) < 5 && Math.abs(b - ly) < 3)) { named.push([lx, ly]); font(7.5, 'bold'); doc.text(share, lx, ly + 1 + (Math.abs(Math.sin(mid)) < 0.35 ? -Math.cos(mid) * 1 : 0), { align: Math.abs(Math.sin(mid)) < 0.2 ? 'center' : right ? 'left' : 'right' }) }
      from = to
    })
    if (middle) { fit(middle, 10.5, 'bold', INK.text, hole * 1.75); doc.text(middle, cx, cy + 0.6, { align: 'center' }); font(7, 'normal', INK.soft); doc.text(under || '', cx, cy + 4.4, { align: 'center' }) }
  }
  // A small coloured square in front of a name, so the table is the chart's key.
  const keyed = (rows, colors = SHADES) => rows.map((row, n) => [{ text: '', width: 1.5, draw: (x, top) => fill(shade(n, colors), x, top + 0.1, 2.6, 2.6, 0.5) }, ...row])

  // The orange bar at the head of a page, as on the site.
  const runningHead = (name) => {
    const tall = 10
    ;[[tall + 0.9, INK.edge], [tall, INK.canopy]].forEach(([h, c]) => { fill(c, 0, 0, W, h - 4.5); fill(c, 0, h - 5, W - 4.5, 5); doc.setFillColor(...c); doc.circle(W - 4.5, h - 4.5, 4.5, 'F') })
    font(8.5, 'display', INK.white); doc.text(station, X, 6.4); font(8, 'normal', INK.white); doc.text(`${name}, ${period}`, X + CW, 6.4, { align: 'right' })
  }
  // The deeper orange head that opens a report with no front page.
  const banner = (title, notes) => {
    const high = 41
    ;[[high + 1.2, INK.edge], [high, INK.canopy]].forEach(([h, c]) => { fill(c, 0, 0, W, h - 9); fill(c, 0, h - 10, W - 9, 10); doc.setFillColor(...c); doc.circle(W - 9, h - 9, 9, 'F') })
    font(9, 'display', INK.white); doc.text(station, X, 12); font(24, 'bold', INK.white); doc.text(title, X, 25.5, { charSpace: -0.2 }); font(11, 'normal', INK.white); doc.text(period, X, 33)
    font(8.5, 'normal', INK.white); notes.forEach((t, n) => doc.text(t, X + CW, 23.4 + n * 4.8, { align: 'right' })); p.y = high + 11
  }
  // Up to three rings side by side, each with its key underneath.
  const rings = (list) => {
    const third = (CW - 12) / 3, at = p.y + 3
    list.forEach(({ title, parts, middle, under, show, colors }, n) => {
      if (!parts.length) return
      const x = X + n * (third + 6); font(10.5, 'bold'); doc.text(title, x, at + 3); donut({ cx: x + third / 2, cy: at + 25, radius: 14.5, parts, middle, under, colors })
      parts.forEach((part, q) => { const ty = at + 51 + q * 4.7; fill(shade(q, colors), x, ty - 2.3, 2.5, 2.5, 0.5); font(8); doc.text(part.label, x + 4.4, ty); font(8, 'bold'); doc.text(show(part.value), x + third, ty, { align: 'right' }) })
    })
    p.y = at + 51 + Math.max(...list.map(l => l.parts.length)) * 4.7
  }
  // A ring with its table beside it. The table is the key.
  const beside = ({ answer, drawn, title, parts, middle, under, heads, rows, foot, src, colors }) => {
    const wide = 62, high = Math.max(62, rows.length * 6.2 + 28); need(high); const at = p.y
    const from = figure(answer, drawn, { w: wide, at: at + 1 }); donut({ cx: X + 27, cy: from + 24, radius: 17, parts, middle, under, colors })
    p.y = at; table(title, [['', false], ...heads], keyed(rows, colors), { foot: foot && ['', ...foot], x: X + wide + 2, w: CW - wide - 2, src }); p.y = Math.max(p.y, from + 53)
  }
  const contents = (basis) => {
    doc.setPage(2); p.y = TOP
    font(22, 'bold'); doc.text('Contents', X, p.y + 7, { charSpace: -0.12 }); p.y += 12; rule(INK.text, 0.6); p.y += 7
    toc.filter(([no, , , level]) => !level || /^\d/.test(no)).forEach(([no, title, page, level]) => {
      if (!level) p.y += 2.2
      font(level ? 8.5 : 10, level ? 'normal' : 'bold', level ? INK.charcoal : INK.canopy); doc.text(no, X + (level ? 9 : 0), p.y)
      font(level ? 8.5 : 10, level ? 'normal' : 'bold', level ? INK.charcoal : INK.text); const tx = X + (level ? 18 : no ? 9 : 0); doc.text(title, tx, p.y); doc.text(String(page), X + CW, p.y, { align: 'right' })
      doc.setDrawColor(...INK.mute); doc.setLineWidth(0.2); doc.setLineDashPattern([0.3, 1.2], 0); doc.line(tx + doc.getTextWidth(title) + 2, p.y, X + CW - 7, p.y); doc.setLineDashPattern([], 0)
      doc.link(X, p.y - 4, CW, 5, { pageNumber: page }); p.y += level ? 4.5 : 5.2
    })
    p.y += 5; rule(INK.head, 0.25); p.y += 6.5
    font(11, 'bold'); doc.text('Basis of preparation', X, p.y); p.y += 5.5; para(basis, { size: 8.5 })
  }
  const signOff = () => {
    const gap = 6, box = (CW - gap * 2) / 3
    ;['Prepared by', 'Reviewed by', 'Approved by'].forEach((t, n) => { const x = X + n * (box + gap); font(9, 'bold'); doc.text(t, x, p.y + 1); ['Name', 'Signature', 'Date'].forEach((l, q) => { const at = p.y + 14 + q * 13; rule(INK.mute, 0.25, at, x, box); font(7.5, 'normal', INK.soft); doc.text(l, x, at + 3.8) }) }); p.y += 50
  }
  // Page numbers can only be written once the last page exists.
  const finish = ({ name, note, from }) => {
    const pages = doc.getNumberOfPages()
    for (let n = from; n <= pages; n++) {
      doc.setPage(n); if (n > 1) runningHead(name)
      rule(INK.head, 0.25, H - 14); font(7.5, 'normal', INK.faint); doc.text(note, X, H - 9.5); doc.text(`Page ${n} of ${pages}`, X + CW, H - 9.5, { align: 'right' })
    }
    doc.setProperties({ title: `${station}, ${name.toLowerCase()}, ${period}`, subject: name, creator: 'Kuntunso GOIL station books' }); doc.setLanguage('en-GB')
    return doc
  }
  return { doc, p, font, fill, rule, fit, wrap, newPage, need, para, section, sub, caption, figure, source, kpis, status, table, donut, keyed, banner, rings, beside, contents, signOff, finish }
}
