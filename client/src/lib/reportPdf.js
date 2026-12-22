// The monthly report as a PDF. Same parts, colours, names and wording as the Reports page
// (both read lib/report.js and lib/reportDetail.js). The cover makes the point, each part
// opens with a coloured sign, and the day-by-day records come at the end.
import regular from '../assets/fonts/Archivo-Regular.ttf?inline'
import bold from '../assets/fonts/Archivo-Bold.ttf?inline'
import display from '../assets/fonts/Archivo-Display.ttf?inline'
import * as R from './report'
import * as D from './reportDetail'
import { bars, columns, dayBars, fall, FUELS, gauge, INK, lean, legend, lines, monthCalendar, overUnder, recordGrid, skyline } from './pdfCharts'
import { dayMonth, dayShort, dayYear, monthName, monthShort } from './dates'
import { ghs, litres, money, num, percent, signed, sum } from './format'

const W = 210, H = 297, X = 15, CW = W - X * 2, TOP = 20, BOTTOM = H - 17
const TONE = { bad: INK.red, warn: INK.amber, info: INK.blue, good: INK.green }
const TINT = { bad: [241, 228, 226], warn: [239, 232, 216], info: [227, 233, 239], good: [227, 235, 229] }
const rgb = (hex) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const UPDOWN = { 'is-up': INK.green, 'is-down': INK.red }

// The typeface has Western European letters and the punctuation used here. Anything else,
// some Ghanaian letters among them, is written with its nearest plain letter.
const SWAP = { ɛ: 'e', Ɛ: 'E', ɔ: 'o', Ɔ: 'O', ŋ: 'n', Ŋ: 'N', ɖ: 'd', ƒ: 'f', ɣ: 'g', ʋ: 'v' }
const plain = (text) => Array.from(String(text ?? ''), c => SWAP[c] ?? (c.codePointAt(0) < 256 || '−–—‘’“”…'.includes(c) ? c : c.normalize('NFKD').replace(/[^\x20-\xFF]/g, '') || '?')).join('')

export function buildReportPdf(JsPDF, r) {
  const doc = new JsPDF({ unit: 'mm', format: 'a4', compress: true })
  ;[['normal', regular], ['bold', bold], ['display', display]].forEach(([style, url]) => {
    doc.addFileToVFS(`Archivo-${style}.ttf`, url.slice(url.indexOf(',') + 1)); doc.addFont(`Archivo-${style}.ttf`, 'Archivo', style)
  })
  // Every string goes through here, charts included.
  const write = doc.text.bind(doc), measure = doc.getTextWidth.bind(doc)
  doc.text = (text, ...rest) => write(plain(text).replaceAll('\xA0', ' '), ...rest)
  doc.getTextWidth = (text) => measure(plain(text))

  const month = monthName(r.month), station = r.station_name || 'Kuntunso GOIL Station'
  const pageOf = ['summary'], opens = { summary: 1 } // which part each page belongs to, and where each part starts
  let y = 0, current = 'summary', main = INK.charcoal, wash = INK.wash, floor = BOTTOM

  // ── Building blocks ───────────────────────────────────────────
  const font = (size, style = 'normal', color = INK.text) => { doc.setFont('Archivo', style); doc.setFontSize(size); doc.setTextColor(...color) }
  const fill = (color, x, at, w, h, round = 0) => { doc.setFillColor(...color); if (round) doc.roundedRect(x, at, w, h, round, round, 'F'); else doc.rect(x, at, w, h, 'F') }
  // The largest size up to the one asked for at which the text fits.
  const fit = (text, size, style, color, width) => { font(size, style, color); while (size > 6 && doc.getTextWidth(text) > width) { size -= 0.5; doc.setFontSize(size) } return size }
  // An amount never parts from its GHS or its L.
  const wrap = (text, width) => doc.splitTextToSize(plain(text).replace(/GHS (?=\d)/g, 'GHS\xA0').replace(/(\d) L\b/g, '$1\xA0L'), width * 0.985)
  // Headlines break into lines of much the same length, with no word left alone on the last.
  const headline = (text, width) => {
    const count = wrap(text, width).length
    while (count > 1 && wrap(text, width - 4).length === count) width -= 4
    return wrap(text, width)
  }
  const newPage = () => { doc.addPage(); pageOf.push(current); y = TOP; floor = BOTTOM }
  const need = (h) => { if (y + h > floor) newPage() }
  const rule = (color, width, at = y, x = X, w = CW) => { doc.setDrawColor(...color); doc.setLineWidth(width); doc.line(x, at, x + w, at) }

  const para = (text, { size = 8.5, color = INK.soft, after = 3, x = X, w = CW } = {}) => {
    font(size, 'normal', color)
    wrap(text, w).forEach(line => { need(5); font(size, 'normal', color); doc.text(line, x, y); y += size * 0.47 })
    y += after
  }
  const sub = (title, keep = 24, note) => {
    if (y > TOP) y += 5
    need(keep + 8); font(12, 'display'); doc.text(title, X, y + 1.5); y += 6.5
    if (note) para(note, { after: 2 })
  }

  // Four lit windows, like the figures on a pump.
  const dials = (list, at, h = 22) => {
    const gap = 3, w = (CW - gap * 3) / 4
    list.forEach(([label, value, note, change], i) => {
      const x = X + i * (w + gap)
      fill(INK.window, x, at, w, h, 1.6)
      font(7.5, 'normal', INK.pale); doc.text(label, x + 3, at + 5.4)
      fit(value, 15, 'bold', INK.lit, w - 6); doc.text(value, x + 3, at + 12.2)
      let left = x + 3
      if (change) { font(7.5, 'bold', change.tone === 'is-up' ? [156, 197, 172] : change.tone === 'is-down' ? [224, 165, 157] : INK.white); doc.text(`${change.text}, `, left, at + 17.4); left += doc.getTextWidth(`${change.text}, `) }
      fit(note || '', 7.5, 'normal', INK.pale, x + w - 2 - left); doc.text(note || '', left, at + 17.4)
    })
  }

  // Each part starts on a page of its own, under a sign in its colour.
  const part = (key) => {
    current = key; [main, wash] = D.PART_COLOR[key].map(rgb)
    newPage(); opens[key] = doc.getNumberOfPages()
    font(20, 'display'); const said = headline(D.takeaway(r, key), CW), figures = D.dials(r, key)
    const deep = 22 + said.length * 8.4 + (figures.length ? 27 : 2)
    fill(INK.charcoal, 0, 0, W, deep); fill(main, 0, 0, W, 3)
    font(9.5, 'bold', INK.white); doc.text(R.SECTIONS.find(s => s.key === key).title, X, 12); font(8.5, 'normal', INK.white); doc.text(month, X + CW, 12, { align: 'right' })
    font(20, 'display', INK.white); said.forEach((line, i) => doc.text(line, X, 23 + i * 8.4))
    if (figures.length) dials(figures, 21.5 + said.length * 8.4)
    y = deep + 6
  }

  // A mark, a heading and a sentence on a tint. The mark differs in shape as well as
  // colour, because most copies are printed in black and white.
  const notes = (items, empty) => {
    (items.length ? items : [{ tone: 'good', title: empty }]).forEach(n => {
      font(8.5, 'bold'); const title = n.title ? wrap(n.title, CW - 14) : []
      font(8.5); const text = n.text ? wrap(n.text, CW - 14) : []
      const h = (title.length + text.length) * 4 + 3.6
      need(h + 1.4)
      fill(TINT[n.tone], X, y, CW, h, 1.4); doc.setFillColor(...TONE[n.tone])
      const at = y + 4.6, x = X + 3
      if (n.tone === 'bad') doc.rect(x, at - 3, 3.8, 3.8, 'F')
      else if (n.tone === 'warn') doc.triangle(x - 0.2, at + 0.8, x + 4, at + 0.8, x + 1.9, at - 3.1, 'F')
      else doc.circle(x + 1.9, at - 1.1, 1.9, 'F')
      if (n.tone === 'good') {
        doc.setDrawColor(...INK.white); doc.setLineWidth(0.5); doc.line(x + 1, at - 1.1, x + 1.7, at - 0.4); doc.line(x + 1.7, at - 0.4, x + 2.9, at - 1.9)
      } else { font(7, 'bold', INK.white); doc.text(n.tone === 'info' ? 'i' : '!', x + 1.9, at + (n.tone === 'warn' ? 0.35 : -0.25), { align: 'center' }) }
      font(8.5, 'bold'); title.forEach((line, i) => doc.text(line, X + 10, at + i * 4))
      font(8.5, 'normal', title.length ? INK.soft : INK.text); text.forEach((line, i) => doc.text(line, X + 10, at + (title.length + i) * 4))
      y += h + 1.4
    })
    y += 2
  }

  // heads: [[heading, isNumber], ...]. A cell is text, { text, color, bold, draw, width }, or an
  // array of amounts with their total last. Column widths follow the contents, and the
  // headings repeat when the table runs onto another page.
  const table = (heads, rows, { foot, size: wanted = 8, pad = 1.75 } = {}) => {
    const cell = (c) => (Array.isArray(c) ? { list: c } : c !== null && typeof c === 'object' ? c : { text: c ?? '' })
    const parts = (c) => cell(c).list || [cell(c).text ?? '']
    const all = foot ? [...rows, foot] : rows, edge = 2, inner = CW - edge * 2
    let size = wanted, widths
    for (;; size -= 0.5) {
      font(size, 'bold')
      widths = heads.map(([h], i) => Math.max(doc.getTextWidth(h), ...all.flatMap(row => [cell(row[i]).width || 0, ...parts(row[i]).map(t => doc.getTextWidth(t))])) + 3.4)
      if (sum(widths, v => v) <= inner || size <= 6) break
    }
    const over = sum(widths, v => v) - inner
    // Only words can be cut short, never figures.
    if (over > 0) { const words = heads.map(([, n], i) => (n ? 0 : widths[i])); const total = sum(words, v => v) || 1; widths = widths.map((v, i) => v - (words[i] / total) * over) }
    else widths = widths.map(v => v - over / heads.length)
    const clip = (text, width) => { let t = String(text); while (t.length > 1 && doc.getTextWidth(t) > width) t = `${t.replace(/…$/, '').slice(0, -1)}…`; return t }
    const leftOf = (i) => X + edge + sum(widths.slice(0, i), v => v)
    const put = (c, i, at, style, color) => {
      font(size, style, color)
      if (heads[i][1]) doc.text(c, leftOf(i) + widths[i] - (i === heads.length - 1 ? 0 : 3.4), at, { align: 'right' })
      else doc.text(clip(c, widths[i] - 1.5), leftOf(i), at)
    }
    const line = size * 0.46 + 0.4
    const header = () => {
      if (!heads.some(([h]) => h)) { rule(main, 0.5); y += line + pad - 0.4; return }
      fill(wash, X, y, CW, line + 3.4); heads.forEach(([h], i) => put(h, i, y + line + 0.9, 'bold', INK.text))
      y += line + 3.4; rule(main, 0.5); y += line + pad - 0.4
    }
    const body = (row, strong, last) => {
      const high = Math.max(...row.map(c => parts(c).length))
      // The last row takes the total with it, so a total never stands alone on a page.
      if (y + (high - 1) * line + pad + (last && foot ? line + pad * 2 : 0) > floor) { newPage(); header() }
      if (strong) { fill(wash, X, y - line - pad + 0.8, CW, line + pad * 2); rule(main, 0.5, y - line - pad + 0.8) }
      row.forEach((c, i) => {
        const one = cell(c), list = parts(c)
        if (one.draw) one.draw(leftOf(i), y - 2.5, widths[i] - 3.4)
        list.forEach((t, k) => put(String(t), i, y + k * line, strong || one.bold || (list.length > 1 && k === list.length - 1) ? 'bold' : 'normal', one.color || INK.text))
      })
      y += (high - 1) * line + pad
      if (!strong) rule(INK.rule, 0.15)
      y += line + pad - 0.6
    }
    need(22); header()
    rows.forEach((row, i) => body(row, false, i === rows.length - 1))
    if (foot) body(foot, true)
    y -= 0.5
  }

  const i = r.insights, f = r.fuel_revenue_split, net = num(r.section5_consolidated.net_dealer_profit)
  const half = (CW - 8) / 2, right = X + half + 8

  // ── Cover ─────────────────────────────────────────────────────
  const figures = R.keyFigures(r), figure = (label) => figures.find(x => x.label === label)
  font(25, 'display'); const said = headline(D.takeaway(r, 'summary'), CW)
  const dialsAt = 66 + said.length * 10, sky = i.daily.length > 0
  const hero = dialsAt + 22 + (sky ? 50 : 8)
  fill(INK.charcoal, 0, 0, W, hero); fill(INK.canopy, 0, 0, W, 3)
  font(10.5, 'bold', INK.white); doc.text(station, X, 11)
  font(8.5, 'normal', INK.white); doc.text([r.setup?.location, r.setup?.dealer_code && `Dealer ${r.setup.dealer_code}`, `Put together ${dayYear(r.generated_on)}`].filter(Boolean).join(', '), X + CW, 11, { align: 'right' })
  font(38, 'display', INK.lit); doc.text(month, X, 38)
  font(25, 'display', INK.white); said.forEach((line, n) => doc.text(line, X, 53 + n * 10))
  const left = `${ghs(net, 0)} ${net < 0 ? 'lost' : num(r.section5_consolidated.total_expenses) > 0 ? 'left after expenses' : 'earned, before any expenses are entered'}. `
  font(9, 'bold', INK.lit); doc.text(left, X, dialsAt - 5); const at = X + doc.getTextWidth(left)
  fit(R.comparisonNote(r), 9, 'normal', [213, 217, 221], X + CW - at); doc.text(R.comparisonNote(r), at, dialsAt - 5)
  dials(['Sold a day', 'Total sales', 'Dealer margin', R.netLabel(r)].map(figure).map(x => [x.label, x.value, x.note, x.change]), dialsAt)
  if (sky) {
    [['Super', INK.sxpLit], ['Diesel', INK.dxpLit]].forEach(([label, color], n) => { fill(color, X + n * 18, dialsAt + 26.4, 2.6, 2.6); font(7.5, 'normal', INK.white); doc.text(label, X + n * 18 + 4, dialsAt + 28.7) })
    skyline(doc, { x: X, y: dialsAt + 34, w: CW, h: 29, days: i.daily, slots: R.daySlots(r) })
  }
  y = hero + 4
  ;[['Super', INK.canopy], ['Diesel', INK.dxp], ['Banked', INK.green], ['Credit sales', INK.amber]].forEach(([label, color], n) => {
    const w = (CW - 9) / 4, x = X + n * (w + 3), v = figure(label)
    fill(INK.tile, x, y, w, 19); fill(color, x, y, 1.4, 19)
    font(7.5, 'bold', INK.soft); doc.text(label, x + 4, y + 5); fit(v.value, 14, 'bold', INK.text, w - 6); doc.text(v.value, x + 4, y + 11.3)
    const note = [v.change?.text, v.note].filter(Boolean).join(', '); fit(note, 7.5, 'normal', INK.soft, w - 6); doc.text(note, x + 4, y + 15.9)
  })
  y += 25
  floor = H - 33 // the list of parts sits under this on the cover
  const pace = R.projectionText(r)
  if (pace) para(pace, { color: INK.text })
  font(12, 'display'); doc.text('Needs attention', X, y + 1); y += 4
  notes(R.attention(r), 'Nothing needs attention')

  // ── Summary ───────────────────────────────────────────────────
  // A month with nothing entered has no second page.
  const trend = R.trendRows(r).some(t => t.sxp + t.dxp > 0) ? R.trendRows(r) : [], weeks = D.weekRows(r), stood = R.headlines(r)
  if (doc.getNumberOfPages() === 1 && (trend.length > 1 || weeks.length || stood.length || D.compareRows(r).length)) newPage()
  if (i.daily.length) {
    need(96)
    const title = (text, x) => { font(12, 'display'); doc.text(text, x, y + 1.5) }
    title('The month at a glance', X); title('Where the margin went', right)
    font(7.5, 'normal', INK.soft); doc.text('Litres sold each day', X, y + 6); doc.text('GHS, from what was earned to what is left', right, y + 6)
    const tall = monthCalendar(doc, { x: X, y: y + 12, w: half, weeks: D.calendar(r), headings: D.WEEK })
    fall(doc, { x: right, y: y + 15, w: half, h: tall - 18, steps: D.marginFall(r) })
    y += tall + 14
  }
  const compare = D.compareRows(r)
  if (compare.length) {
    const most = Math.max(...compare.map(c => Math.abs(c.change || 0)), 5)
    sub(`Against ${monthName(r.previous_month.month)}`, 50, r.comparison.basis === 'per_day' ? 'Both months as an average trading day, because one of them is missing days.' : '')
    table([['', false], ...D.compareNames(r).map(n => [n, true]), ['Difference', true], ['Change', true], ['', true]], compare.map(c => [
      { text: c.label, bold: true }, { text: c.now, bold: true }, c.before, c.difference, { text: c.change === null ? 'n/a' : `${signed(c.change, 1)}%`, color: UPDOWN[c.tone], bold: true },
      c.change === null ? '' : { width: 28, draw: (x, top, w) => lean(doc, { x: x + 3, y: top, w, value: c.change, most, color: UPDOWN[c.tone] || INK.mute }) },
    ]))
  }
  if (stood.length) { sub('What stood out', 30); table([['', false], ['', false]], stood.map(h => [{ text: h.title, bold: true }, h.text])) }
  const race = D.race(r)
  if (race) {
    sub('Ahead of last month, or behind?', 54, `${race.text} Litres counted from the 1st: green is ahead, red is behind.`)
    overUnder(doc, { x: X, y, w: CW, h: 34, points: race.points }); y += 41
  }
  if (trend.length > 1) {
    sub('Month by month', 62)
    legend(doc, X, y, FUELS); y += 6
    font(8.5, 'normal', INK.soft); doc.text('Litres per trading day', X, y); doc.text('Pump sales in GHS, where price changes show too', right, y); y += 6
    const months = (rows) => rows.map(t => ({ label: monthShort(t.month), sxp: t.sxp, dxp: t.dxp }))
    columns(doc, { x: X, y, w: half, h: 38, stacked: true, rows: months(trend) })
    columns(doc, { x: right, y, w: half, h: 38, stacked: true, rows: months(D.salesTrend(r)) }); y += 44
  }
  if (weeks.length) {
    sub('Week by week, every book', 46, 'Counted from the 1st, so the last week is short. Everything but litres is in GHS.')
    const of = (w) => [w.litres, w.perDay, w.margin, w.sales, w.credit, w.banked, w.expenses].map(v => money(v, 0))
    table([['Days', false], ...['Litres', 'Litres a day', 'Dealer margin', 'Total sales', 'On credit', 'Banked', 'Expenses'].map(h => [h, true])],
      weeks.map(w => [{ text: w.label, bold: true }, ...of(w)]), { foot: ['Month', ...of({ ...Object.fromEntries(['litres', 'margin', 'sales', 'credit', 'banked', 'expenses'].map(k => [k, sum(weeks, k)])), perDay: i.avg_daily_litres })] })
  }

  // ── Fuel ──────────────────────────────────────────────────────
  if (i.daily.length) {
    part('fuel')
    const marks = R.priceMarks(r)
    font(12, 'display'); doc.text('Litres per day', X, y + 1.5); y += 7
    legend(doc, X, y, [...FUELS, ['Weekend', INK.rule]]); y += marks.length ? 10 : 6
    dayBars(doc, { x: X, y, w: CW, h: 44, days: i.daily, slots: R.daySlots(r), average: i.avg_daily_litres, marks }); y += marks.length ? 53 : 50
    if (marks.length) para('An upright line marks a day the pump price changed.', { size: 7.5, color: INK.faint, after: 1 })

    const ranked = D.rankedDays(r)
    if (ranked) {
      const tall = 14 + ranked.best.length * 8.4
      need(tall + 6); y += 2
      ;[['Best days', ranked.best, INK.canopy, X], ['Slowest days', ranked.slow, INK.mute, right]].forEach(([title, list, color, x]) => {
        fill(INK.charcoal, x, y, half, tall); fill(color, x, y, half, 1.2)
        font(12, 'display', INK.white); doc.text(title, x + 4, y + 7.6); font(7.5, 'normal', INK.white); doc.text('against the average', x + half - 4, y + 7.4, { align: 'right' })
        list.forEach((d, n) => {
          const ty = y + 16.4 + n * 8.4
          doc.setDrawColor(255, 255, 255); doc.setLineWidth(0.1); doc.line(x + 4, ty - 5.2, x + half - 4, ty - 5.2)
          font(9.5, 'bold', INK.white); doc.text(d.label, x + 4, ty); doc.text(`${signed(d.against, 0)}%`, x + half - 4, ty, { align: 'right' })
          font(8, 'normal', INK.white); doc.text(litres(d.litres), x + half - 40, ty, { align: 'right' }); doc.text(ghs(d.revenue, 0), x + half - 17, ty, { align: 'right' })
        })
      })
      y += tall + 3
    }

    sub('Super and Diesel', 30, `Sales are litres times the pump price${f.rtt_litres > 0 ? `, less ${litres(f.rtt_litres, 2)} returned to the tank (${ghs(f.rtt_revenue_excluded)})` : ''}.`)
    table([['Fuel', false], ['Litres', true], ['Share', true], ['Sales GHS', true], ['Share', true], ['Litres a day', true], ['GHS a day', true]], [
      ['Super', money(f.sxp.litres), percent(f.sxp.litres_pct), money(f.sxp.revenue), percent(f.sxp.revenue_pct), money(f.per_day.sxp_litres), money(f.per_day.sxp_revenue)],
      ['Diesel', money(f.dxp.litres), percent(f.dxp.litres_pct), money(f.dxp.revenue), percent(f.dxp.revenue_pct), money(f.per_day.dxp_litres), money(f.per_day.dxp_revenue)],
    ], { foot: ['Both', money(f.total.litres), '', money(f.total.revenue), '', money(f.per_day.combined_litres), money(f.per_day.combined_revenue)] })

    if (i.weekday.enough) {
      sub('An average week, litres per day', 46, D.weekendSplit(r))
      y += 3; columns(doc, { x: X, y, w: CW, h: 26, rows: i.weekday.rows.map(w => ({ label: w.weekday, value: w.avg_litres })) }); y += 32
    }

    sub('Pumps and nozzles', i.pumps.length * 6 + 40, 'P1 and P2 sell both fuels, P3 only Diesel. A nozzle far behind its twin may need servicing.')
    y += bars(doc, { x: X, y, w: CW, rows: i.pumps.map(p => ({ label: p.pump_id, value: p.litres, sxp: p.sxp, dxp: p.dxp })), format: v => litres(v) }) + 2
    table([['Nozzle', false], ['Litres', true], ['Share of all', true], ['Share of its fuel', true], ['Days sold', true], ['Litres a day', true], ['Best day', true], ['', true]],
      D.nozzleRows(r).map(n => [{ text: `${n.pump} ${R.FUEL[n.fuel]}`, bold: true }, money(n.litres), percent(n.share), percent(n.ofFuel), String(n.days), money(n.perDay), litres(n.best), { text: dayMonth(n.bestDate), color: INK.faint }]))

    const people = D.attendantRows(r)
    if (people.length) {
      sub('Who sold the fuel', people.length * 6 + 36, 'Names come from the meter book. The pump and the day matter as well as the person, so look at days worked too.')
      y += bars(doc, { x: X, y, w: CW, rows: people.map(a => ({ label: a.name, value: a.litres, sxp: a.sxp, dxp: a.dxp })), format: v => litres(v) }) + 2
      table([['Attendant', false], ['Days worked', true], ['Super L', true], ['Diesel L', true], ['Total litres', true], ['Litres a day', true], ['Sales GHS', true], ['Returned L', true]],
        people.map(a => [{ text: a.name, bold: true }, String(a.days), money(a.sxp), money(a.dxp), { text: money(a.litres), bold: true }, money(a.perDay), money(a.revenue), money(a.rtt)]))
    }

    const prices = D.priceRows(r), whole = (v) => (v === null ? 'n/a' : money(v, 0))
    const paid = ['SXP', 'DXP'].map(x => `${ghs(D.averagePrice(r, x))} a litre for ${R.FUEL[x]}`).join(' and ')
    sub('Pump prices', prices.length ? 24 : 4, `On average customers paid ${paid}. ${prices.length ? 'Other things move sales besides the price, so treat the litres as a hint.' : 'No price changed this month.'}`)
    if (prices.length) table([['Fuel', false], ['From', false], ['Old price', true], ['New price', true], ['Change', true], ['Litres a day before', true], ['Litres a day after', true]],
      prices.map(p => [R.FUEL[p.fuel], dayMonth(p.date), money(p.before), { text: money(p.price), bold: true }, signed(p.change), whole(p.litresBefore), whole(p.litresAfter)]))
  }

  // ── Stock ─────────────────────────────────────────────────────
  const tanks = D.tankFacts(r)
  const shade = (v) => ({ text: signed(v), color: Math.abs(v) < 0.005 ? INK.text : v > 0 ? INK.green : INK.red })
  if (tanks.length) {
    part('stock')
    const s = R.stockRows(r), fix = R.reconciliation(r)
    font(12, 'display'); doc.text('Where the fuel went', X, y + 1.5); y += 6.5; para('In litres, from the first opening to the last dip of the month.', { after: 2 })
    table([['', false], ['Super, Tank A', true], ['Diesel, Tank B', true], ['Both', true]], [
      ...s.rows.map(([label, cells]) => [label, ...cells.map(v => money(v))]),
      [{ text: 'Difference', bold: true }, ...s.variance.map(shade)],
      ...(fix ? [['Less fuel returned to the tank', ...fix.rtt.map(v => money(v))]] : []),
    ], fix ? { foot: ['Not explained', ...fix.unexplained.map(shade)] } : {})
    y += 1.5; notes([{ tone: fix && !fix.review ? 'good' : 'warn', text: fix ? fix.text : r.section10_variance_reconciliation?.reason || 'The difference could not be checked for this month.' }])
    tanks.forEach(t => {
      sub(`${t.name}, ${t.label}`, 84, R.tankNote(t))
      gauge(doc, { x: X + 0.6, y: y + 1, w: 34, h: 31, tank: t })
      t.rows.forEach(([label, value, note], n) => {
        const x = X + 42 + (n % 3) * ((CW - 42) / 3), ty = y + 4 + Math.floor(n / 3) * 17
        font(7.5, 'bold', INK.soft); doc.text(label, x, ty); font(13, 'bold'); doc.text(value, x, ty + 5.8); fit(note, 7.5, 'normal', INK.soft, (CW - 42) / 3 - 2); doc.text(note, x, ty + 9.6)
      })
      y += 40
      font(7.5, 'bold', INK.soft); doc.text('Level at closing, dots are deliveries', X, y); doc.text(`Dip against the meters, grey is within ${R.DIP_TOLERANCE} L`, right, y)
      y += 4
      lines(doc, { x: X, y, w: half, h: 28, points: t.levels, series: [{ key: 'level', color: t.fuel_type === 'SXP' ? INK.sxp : INK.dxp }] })
      overUnder(doc, { x: right, y, w: half, h: 28, points: t.levels.map(l => ({ date: l.date, value: l.variance })), tolerance: R.DIP_TOLERANCE })
      y += 34
    })
    const got = D.deliveryStats(r)
    if (got.count) {
      sub('Deliveries against their waybills', 24, got.list.length ? `${got.list.length} of ${got.count} deliveries were short, ${litres(got.short, 2)} in all. That fuel would have sold for about ${ghs(got.worth, 0)}.` : `All ${got.count} deliveries matched their waybills.`)
      if (got.list.length) {
        table([['Date', false], ['Tank', false], ['Waybill no.', false], ['Truck', false], ['Driver', false], ['On waybill', true], ['Received', true], ['Short by', true], ['Worth GHS', true]],
          got.list.map(d => [dayShort(d.delivery_date), d.tank, d.bol_number || '', d.truck_registration || '', d.driver_name || 'Not entered', money(d.expected_litres), money(d.actual_litres), { text: money(d.short), color: INK.red, bold: true }, money(d.worth, 0)]))
      }
    }
  }

  // ── Credit ────────────────────────────────────────────────────
  const e = r.section11_creditor_exposure
  const owed = (v, show = money) => (v === null || v === undefined ? 'n/a' : show(v))
  if (e?.creditors.length) {
    part('credit')
    font(12, 'display'); doc.text('Who owes what', X, y + 1.5); y += 6.5
    para(`${R.creditLead(r)} Days unpaid is the balance divided by an average day of credit.`, { after: 2 })
    const both = e.payments_available && e.balances_available
    table([['Creditor', false], ['Owed before', true], ['On credit', true], ['Paid', true], ['Change', true], ['Balance', true], ['Limit', true], ['Limit used', true], ['Days unpaid', true]],
      e.creditors.map(c => [
        { text: c.name, bold: true }, owed(c.opening_balance_est), money(c.credit_sales), owed(c.payments), c.net_change === null ? 'n/a' : { text: signed(c.net_change), color: c.net_change > 0.005 ? INK.red : c.net_change < -0.005 ? INK.green : INK.text },
        { text: owed(c.closing_balance), bold: true }, c.credit_limit > 0 ? money(c.credit_limit, 0) : { text: 'None set', color: INK.amber },
        c.credit_limit > 0 ? { text: percent(c.utilisation_pct, 0), bold: true, color: c.utilisation_pct >= 100 ? INK.red : c.utilisation_pct >= 80 ? INK.amber : INK.green } : 'n/a', owed(c.days_outstanding, v => `about ${money(v, 0)}`),
      ]), e.creditors.length > 1 ? { foot: ['All', both ? money(sum(e.creditors, 'opening_balance_est')) : 'n/a', money(e.total_credit_sales), e.payments_available ? money(sum(e.creditors, 'payments')) : 'n/a', e.payments_available ? signed(sum(e.creditors, 'net_change')) : 'n/a', e.balances_available ? money(sum(e.creditors, 'closing_balance')) : 'n/a', '', '', ''] } : {})
    sub('What to follow up', 14); notes(R.creditNotes(r), 'Nothing to follow up')
    const totals = R.creditTotals(r)
    if (totals.length) {
      sub('Fuel taken on credit', 20)
      y += bars(doc, { x: X, y, w: CW, color: main, rows: totals.map(c => ({ label: c.name, value: c.total })), format: v => ghs(v, 0) }) + 2
      table([['Creditor', false], ['Super litres', true], ['Diesel litres', true], ['GHS', true]], totals.map(c => [c.name, money(c.sxp), money(c.dxp), money(c.total)]))
    }
    const paid = D.paymentRows(r)
    if (paid.length) {
      sub('Payments received', 20)
      table([['Date', false], ['Creditor', false], ['How', false], ['Reference', false], ['GHS', true]], paid.map(p => [dayShort(p.date), { text: p.name, bold: true }, p.method || 'Not entered', p.reference, money(p.amount)]), { foot: ['Total', '', '', '', money(sum(paid, 'amount'))] })
    }
  }

  // ── Money ─────────────────────────────────────────────────────
  part('money')
  const b = R.bankingSteps(r)
  font(12, 'display'); doc.text('Did the money reach the bank?', X, y + 1.5); y += 6.5
  para(b ? 'Running totals through the month. The shaded gap is money not banked yet.' : r.section12_banking_health?.reason || 'Not enough records to check the banking.', { after: 2 })
  if (b) {
    const series = [{ key: 'expected', color: INK.charcoal }, { key: 'banked', color: INK.green }]
    legend(doc, X, y + 1, [['Should be banked', INK.charcoal], ['Banked', INK.green]]); y += 6
    lines(doc, { x: X, y, w: CW, h: 40, points: r.section12_banking_health.series, series }); y += 48
    table([['', false], ['', false], ['GHS', true]], b.rows.map(([label, value, note, strong]) => [{ text: label, bold: strong }, { text: note, color: INK.faint }, { text: value < 0 ? signed(value) : money(value), bold: strong }]),
      { foot: [b.gap > 0.005 ? 'Banked less than expected by' : 'Banked more than expected by', '', { text: money(Math.abs(b.gap)), color: b.gap > 0.005 ? INK.red : INK.green }] })
    y += 1.5; notes(b.notes); para(b.note, { size: 7.5, color: INK.faint })
  }
  const ways = D.channelRows(r), bank = D.bankingStats(r), spent = D.expenseRows(r)
  if (ways.length) {
    sub('How customers paid', ways.length * 6 + 30, 'From the sales book, in GHS, beside last month.')
    y += bars(doc, { x: X, y, w: CW, color: main, rows: ways.map(c => ({ label: c.label, value: c.amount })) }) + 2
    table([['Paid by', false], ['GHS', true], ['Days used', true], ['On those days', true], ['Biggest day', true], ['', true], ['Last month', true], [D.changeHeading(r), true]],
      ways.map(c => [{ text: c.label, bold: true }, money(c.amount), String(c.days), money(c.perDay, 0), money(c.best, 0), { text: dayMonth(c.bestDate), color: INK.faint }, c.before === null ? 'n/a' : money(c.before, 0), { text: c.change.text, bold: true }]))
  }
  if (bank.where.length) {
    sub('Where the money was banked', bank.where.length * 6 + 12, bank.text)
    y += bars(doc, { x: X, y, w: CW, color: main, rows: bank.where.map(w => ({ label: w.count ? `${w.label}, ${w.count} deposits` : w.label, value: w.amount })) })
  }
  if (spent.length) {
    sub('Where the expenses went', spent.length * 6 + 18, D.expenseNote(r))
    table([['Category', false], ['Entries', true], ['GHS', true], ['Share', true], ['Of the margin', true], ['Last month', true], ['Change', true]],
      spent.map(x => [{ text: x.label, bold: true }, String(x.count), money(x.amount), percent(x.share, 0), percent(x.ofMargin, 0), x.before === null ? 'n/a' : money(x.before, 0), { text: x.change.text, bold: true, color: !x.change.by ? INK.text : x.change.by > 0 ? INK.red : INK.green }]),
      { foot: ['All', '', money(sum(spent, 'amount')), '', percent(sum(spent, 'ofMargin'), 0), '', ''] })
  }

  // ── Checks ────────────────────────────────────────────────────
  part('checks')
  font(12, 'display'); doc.text('What the checks found', X, y + 1.5); y += 6.5; para('Every meter reading and sales book entry in the month is checked.', { after: 2 })
  notes(R.checks(r), 'There is nothing to check yet')
  const books = D.recordGrid(r)
  if (books.dates.length) { sub('Which books were filled in', 30, D.recordNote(r)); y += 1 + recordGrid(doc, { x: X, y: y + 1, w: CW, ...books }) }
  const diff = R.salesDifference(r)
  if (diff.length > 1) {
    sub('Sales book against the meters', 48, `GHS over or short each day. Grey is within ${ghs(R.SALES_TOLERANCE, 0)}. ${D.salesNet(r)}`)
    overUnder(doc, { x: X, y, w: CW, h: 32, points: diff, tolerance: R.SALES_TOLERANCE }); y += 38
  }
  const certs = R.certificates(r), expiry = r.section14_compliance_expiry
  sub('Certificates', 18, expiry ? `Expired, or expiring within ${expiry.horizon_days} days of ${dayYear(expiry.as_of)}.${certs.length ? '' : ' Every certificate is in date.'}` : '')
  if (certs.length) table([['Certificate', false], ['Issued by', false], ['Expires', false], ['Status', false]], certs.map(c => [{ text: c.certificate_name, bold: true }, c.issuing_authority, dayYear(c.expiry_date), { text: c.status, color: TONE[c.tone], bold: true }]))

  // ── Daily records ─────────────────────────────────────────────
  const records = R.dailyTables(r).filter(t => t.rows.length)
  if (records.length) {
    part('daily')
    para('Sales, meters, dips and credit are dated by the day the fuel was sold, one day before they were entered.', { after: 0 })
  }
  records.forEach(t => {
    sub(t.title, 40, t.note)
    table(t.columns.map(([h, , kind]) => [h, R.isNumber(kind)]),
      t.rows.map(row => t.columns.map(([, get, kind, pieces]) => {
        const value = R.cellOf(row, get), list = pieces?.(row)
        if (list) return [...list.map(v => money(v)), money(value)]
        return kind === 'date' ? dayShort(value) : R.isNumber(kind) ? money(value) : value
      })),
      { foot: t.totals.map((v, k) => (k === 0 ? 'Total' : v === null ? '' : money(v))), size: 7.5, pad: 1.5 })
  })

  // ── Finishing every page ──────────────────────────────────────
  const listed = R.SECTIONS.filter(s => opens[s.key]), pages = doc.getNumberOfPages()
  doc.setPage(1)
  listed.forEach((s, n) => {
    const gap = 2, w = (CW - gap * (listed.length - 1)) / listed.length, x = X + n * (w + gap), top = H - 28
    fill(rgb(D.PART_COLOR[s.key][0]), x, top, w, 11, 1.2)
    font(7.5, 'bold', INK.white); doc.text(s.title, x + 2.4, top + 4.7); font(7.5, 'normal', INK.white); doc.text(`page ${opens[s.key]}`, x + 2.4, top + 8.6)
    doc.link(x, top, w, 11, { pageNumber: opens[s.key] })
  })
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    // A tab on the edge, so a part can be found by flicking through a printed copy.
    const n = listed.findIndex(s => s.key === pageOf[p - 1]), title = listed[n].title, tall = 27
    if (p > 1) { fill(rgb(D.PART_COLOR[listed[n].key][0]), W - 6.5, 74 + n * (tall + 2), 6.5, tall); font(8, 'bold', INK.white); doc.text(title, W - 2.2, 74 + n * (tall + 2) + tall / 2 + doc.getTextWidth(title) / 2, { angle: 90 }) }
    rule(INK.rule, 0.2, H - 12)
    font(7.5, 'normal', INK.faint)
    doc.text(`${station}, ${month}`, X, H - 7.5); doc.text(`Page ${p} of ${pages}`, X + CW, H - 7.5, { align: 'right' })
  }
  doc.setProperties({ title: `${station}, ${month} report`, subject: 'Monthly report', creator: 'Kuntunso GOIL station books' })
  doc.setLanguage('en-GB')
  return doc
}
