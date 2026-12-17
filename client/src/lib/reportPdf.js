// The monthly report as a PDF. Same parts, names and wording as the Reports page
// (both read lib/report.js): what happened and what needs attention first, the
// day-by-day records they come from at the end.
import * as R from './report'
import { bars, columns, dayBars, FUELS, INK, legend, lines, overUnder } from './pdfCharts'
import { dayShort, dayYear, monthName, monthShort } from './dates'
import { ghs, litres, money, num, percent, signed, sum } from './format'

const W = 210, H = 297, X = 16, CW = W - X * 2, TOP = 20, BOTTOM = H - 18
const TONE = { bad: INK.red, warn: INK.amber, info: INK.blue, good: INK.green }

// The fonts built into every PDF reader only know Western European letters, and
// silently print the wrong one for the rest.
const SWAP = { '−': '-', '–': '-', '—': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '…': '...', ɛ: 'e', Ɛ: 'E', ɔ: 'o', Ɔ: 'O', ŋ: 'n', Ŋ: 'N', ɖ: 'd', ƒ: 'f', ɣ: 'g', ʋ: 'v' }
const plain = (text) => Array.from(String(text ?? ''), c => SWAP[c] ?? (c.codePointAt(0) < 256 ? c : c.normalize('NFKD').replace(/[^\x20-\xFF]/g, '') || '?')).join('')

export function buildReportPdf(JsPDF, r) {
  const doc = new JsPDF({ unit: 'mm', format: 'a4', compress: true })
  // Every string goes through here, charts included.
  const write = doc.text.bind(doc), measure = doc.getTextWidth.bind(doc)
  doc.text = (text, ...rest) => write(plain(text), ...rest)
  doc.getTextWidth = (text) => measure(plain(text))

  const month = monthName(r.month), station = r.station_name || 'Kuntunso GOIL Station'
  let y = 0

  // ── Building blocks ───────────────────────────────────────────
  const font = (size, style = 'normal', color = INK.text) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color) }
  // jsPDF wraps with letter pairs pulled together but prints them apart, so lines come out a little long.
  const wrap = (text, width) => doc.splitTextToSize(plain(text), width * 0.985)
  const newPage = () => { doc.addPage(); y = TOP }
  const need = (h) => { if (y + h > BOTTOM) newPage() }
  const rule = (color = INK.charcoal, width = 0.5, at = y) => { doc.setDrawColor(...color); doc.setLineWidth(width); doc.line(X, at, X + CW, at) }

  const part = (key, lead, keep = 80) => {
    if (y + 12 + keep > BOTTOM) newPage()
    else if (y > TOP) y += 8
    doc.setFillColor(...INK.canopy); doc.rect(X, y - 4.6, 2.6, 6.2, 'F')
    font(16, 'bold'); doc.text(R.SECTIONS.find(s => s.key === key).title, X + 5.5, y)
    y += 3.4; rule(); y += 5
    if (lead) para(lead)
  }
  const sub = (title, keep = 24) => { need(keep + 6); y += 3; font(10, 'bold'); doc.text(title, X, y); y += 4.6 }
  const para = (text, { size = 8.5, color = INK.soft, after = 3 } = {}) => {
    font(size, 'normal', color)
    wrap(text, CW).forEach(line => { need(5); font(size, 'normal', color); doc.text(line, X, y); y += size * 0.47 })
    y += after
  }

  // A mark, a heading and a sentence. The mark differs in shape as well as colour,
  // because most copies are printed in black and white.
  const notes = (items, empty) => (items.length ? items : [{ tone: 'good', title: empty }]).forEach(n => {
    font(8.5, 'bold'); const title = n.title ? wrap(n.title, CW - 7) : []
    font(8.5); const text = n.text ? wrap(n.text, CW - 7) : []
    const h = title.length * 4.1 + text.length * 4 + 2.4
    need(h)
    doc.setFillColor(...TONE[n.tone])
    if (n.tone === 'bad') doc.rect(X, y - 3, 3.8, 3.8, 'F')
    else if (n.tone === 'warn') doc.triangle(X - 0.2, y + 0.8, X + 4, y + 0.8, X + 1.9, y - 3.1, 'F')
    else doc.circle(X + 1.9, y - 1.1, 1.9, 'F')
    if (n.tone === 'good') {
      doc.setDrawColor(...INK.white); doc.setLineWidth(0.5); doc.line(X + 1, y - 1.1, X + 1.7, y - 0.4); doc.line(X + 1.7, y - 0.4, X + 2.9, y - 1.9)
    } else { font(7, 'bold', INK.white); doc.text(n.tone === 'info' ? 'i' : '!', X + 1.9, y + (n.tone === 'warn' ? 0.35 : -0.25), { align: 'center' }) }
    font(8.5, 'bold'); title.forEach(line => { doc.text(line, X + 7, y); y += 4.1 })
    font(8.5, 'normal', title.length ? INK.soft : INK.text); text.forEach(line => { doc.text(line, X + 7, y); y += 4 })
    y += 2.4
  })

  // heads: [[heading, isNumber], ...]. A cell is text, { text, color, bold }, or an array
  // of amounts with their total last. Column widths follow the contents, and the
  // headings repeat when the table runs onto another page.
  const table = (heads, rows, { foot, size: wanted = 8 } = {}) => {
    const cell = (c) => (Array.isArray(c) ? { list: c } : c !== null && typeof c === 'object' ? c : { text: c ?? '' })
    const parts = (c) => cell(c).list || [cell(c).text]
    const all = foot ? [...rows, foot] : rows
    let size = wanted, widths
    for (;; size -= 0.5) {
      font(size, 'bold')
      widths = heads.map(([h], i) => Math.max(doc.getTextWidth(h), ...all.flatMap(row => parts(row[i]).map(t => doc.getTextWidth(t)))) + 3.4)
      if (sum(widths, v => v) <= CW || size <= 6) break
    }
    const over = sum(widths, v => v) - CW
    // Only words can be cut short, never figures.
    if (over > 0) { const words = heads.map(([, n], i) => (n ? 0 : widths[i])); const total = sum(words, v => v) || 1; widths = widths.map((v, i) => v - (words[i] / total) * over) }
    else widths = widths.map(v => v - over / heads.length)
    const clip = (text, width) => { let t = String(text); while (t.length > 1 && doc.getTextWidth(t) > width) t = `${t.replace(/\.\.$/, '').slice(0, -1)}..`; return t }
    const put = (c, i, at, style, color) => {
      const n = heads[i][1], left = X + sum(widths.slice(0, i), v => v)
      const last = i === heads.length - 1
      font(size, style, color)
      if (n) doc.text(c, left + widths[i] - (last ? 0 : 3.4), at, { align: 'right' })
      else doc.text(clip(c, widths[i] - 1.5), left, at)
    }
    const line = size * 0.46 + 0.4, pad = 1.75
    const header = () => { if (heads.some(([h]) => h)) { heads.forEach(([h], i) => put(h, i, y, 'bold', INK.faint)); y += 1.8 } else y -= 1.6; rule(INK.charcoal, 0.4); y += line + pad - 0.6 }
    const body = (row, strong) => {
      const high = Math.max(...row.map(c => parts(c).length))
      if (y + (high - 1) * line + pad > BOTTOM) { newPage(); header() }
      row.forEach((c, i) => {
        const one = cell(c), list = parts(c)
        list.forEach((t, k) => put(String(t), i, y + k * line, strong || one.bold || (list.length > 1 && k === list.length - 1) ? 'bold' : 'normal', one.color || INK.text))
      })
      y += (high - 1) * line + pad
      if (!strong) rule(INK.rule, 0.15)
      y += line + pad - 0.6
    }
    need(22); header()
    rows.forEach(row => body(row))
    if (foot) { if (y + 4 > BOTTOM) { newPage(); header() } rule(INK.charcoal, 0.4, y - line - pad + 0.6); body(foot, true) }
    y += 1.5
  }

  // ── Front page ────────────────────────────────────────────────
  const canopy = (color, drop) => {
    const right = W - 8, bottom = 42 + drop, round = 26
    doc.setFillColor(...color)
    doc.rect(0, 0, right, bottom - round, 'F'); doc.rect(0, 0, right - round, bottom, 'F'); doc.circle(right - round, bottom - round, round, 'F')
  }
  canopy(INK.deep, 2); canopy(INK.canopy, 0)
  font(10.5, 'bold', INK.white); doc.text(station, X, 13)
  font(25, 'bold', INK.white); doc.text(month, X, 26)
  font(9.5, 'normal', INK.white)
  doc.text(`Monthly report${r.is_current_month ? ', month still running' : ''}`, X, 33)
  const made = [r.setup?.location, r.setup?.dealer_code && `Dealer ${r.setup.dealer_code}`, `Put together ${dayYear(r.generated_on)}`].filter(Boolean)
  font(8.5, 'normal', INK.white); made.forEach((t, i) => doc.text(t, W - 22, 13 + i * 4.4, { align: 'right' }))

  // ── Summary ───────────────────────────────────────────────────
  y = 56
  para(R.comparisonNote(r), { after: 2.5 })
  const figures = R.keyFigures(r), gap = 6, fw = (CW - gap * 3) / 4
  figures.forEach((f, i) => {
    const fx = X + (i % 4) * (fw + gap), fy = y + Math.floor(i / 4) * 23
    doc.setDrawColor(...INK.charcoal); doc.setLineWidth(0.8); doc.line(fx, fy, fx + fw, fy)
    font(8, 'normal', INK.soft); doc.text(f.label, fx, fy + 5)
    font(13.5, 'bold', f.tone === 'is-down' ? INK.red : INK.text); doc.text(f.value, fx, fy + 11)
    if (f.change) { font(7.5, 'bold', f.change.tone === 'is-up' ? INK.green : f.change.tone === 'is-down' ? INK.red : INK.soft); doc.text(f.change.text, fx, fy + 15) }
    font(7.5, 'normal', INK.faint); doc.text(f.note, fx, fy + (f.change ? 18.6 : 15))
  })
  y += Math.ceil(figures.length / 4) * 23 + 3
  const pace = R.projectionText(r)
  if (pace) para(pace, { color: INK.text })
  sub('Needs attention'); notes(R.attention(r), 'Nothing needs attention')
  const stood = R.headlines(r)
  if (stood.length) { sub('What stood out'); table([['', false], ['', false]], stood.map(h => [{ text: h.title, bold: true }, h.text])) }

  const trend = R.trendRows(r)
  if (trend.length > 1) {
    sub('Litres per trading day, month by month', 62)
    legend(doc, X, y, FUELS); y += 7
    columns(doc, { x: X, y, w: CW, h: 42, stacked: true, rows: trend.map(t => ({ label: monthShort(t.month), sxp: t.sxp, dxp: t.dxp })) }); y += 51
  }
  const net = num(r.section5_consolidated.net_dealer_profit)
  sub('From litres to margin', 36)
  table([['', false], ['', false], ['', true]], R.marginSteps(r).map(([label, value, note]) => [label, { text: note, color: INK.faint }, value]),
    { foot: [R.netLabel(r), '', { text: ghs(net), color: net < 0 ? INK.red : INK.green }] })

  // ── Fuel ──────────────────────────────────────────────────────
  const i = r.insights, f = r.fuel_revenue_split
  part('fuel', i.daily.length ? `Sales are litres times the pump price${f.rtt_litres > 0 ? `, less ${litres(f.rtt_litres, 2)} returned to the tank (${ghs(f.rtt_revenue_excluded)})` : ''}.` : 'No meter readings this month.', i.daily.length ? 100 : 10)
  if (i.daily.length) {
    const marks = R.priceMarks(r)
    sub('Litres per day', 70)
    legend(doc, X, y, [...FUELS, ['Weekend', INK.rule]]); y += marks.length ? 10 : 6
    dayBars(doc, { x: X, y, w: CW, h: 48, days: i.daily, slots: R.daySlots(r), average: i.avg_daily_litres, marks }); y += 57
    if (marks.length) { y -= 2; para('An upright line marks a day the pump price changed.', { size: 7.5, color: INK.faint }) }
    sub('Super and Diesel', 26)
    table([['Fuel', false], ['Litres', true], ['Share', true], ['Sales GHS', true], ['Share', true], ['Litres a day', true], ['GHS a day', true]], [
      ['Super', money(f.sxp.litres), percent(f.sxp.litres_pct), money(f.sxp.revenue), percent(f.sxp.revenue_pct), money(f.per_day.sxp_litres), money(f.per_day.sxp_revenue)],
      ['Diesel', money(f.dxp.litres), percent(f.dxp.litres_pct), money(f.dxp.revenue), percent(f.dxp.revenue_pct), money(f.per_day.dxp_litres), money(f.per_day.dxp_revenue)],
    ], { foot: ['Both', money(f.total.litres), '', money(f.total.revenue), '', money(f.per_day.combined_litres), money(f.per_day.combined_revenue)] })
    sub('Week by week, counted from the 1st', 30)
    table([['Days', false], ['Days recorded', true], ['Super', true], ['Diesel', true], ['Total litres', true], ['Litres a day', true]],
      R.weeks(r).map(w => [w.label, w.days, money(w.sxp), money(w.dxp), money(w.total), { text: money(w.perDay), bold: true }]))
    if (i.weekday.enough) {
      sub('An average week, litres per day', 46)
      y += 3; columns(doc, { x: X, y, w: CW, h: 32, rows: i.weekday.rows.map(w => ({ label: w.weekday, value: w.avg_litres })) }); y += 40
    }
    sub('By pump', i.pumps.length * 6); y += bars(doc, { x: X, y, w: CW, rows: i.pumps.map(p => ({ label: p.pump_id, value: p.litres })), format: v => litres(v) }) + 3
  }

  // ── Stock ─────────────────────────────────────────────────────
  const tanks = i.tanks.filter(t => t.levels.length > 0)
  const shade = (v) => ({ text: signed(v), color: Math.abs(v) < 0.005 ? INK.text : v > 0 ? INK.green : INK.red })
  part('stock', tanks.length ? 'In litres, from the first opening to the last dip of the month.' : 'No tank dips this month.', tanks.length ? 60 : 10)
  if (tanks.length) {
    const s = R.stockRows(r), fix = R.reconciliation(r)
    table([['', false], ['Super, Tank A', true], ['Diesel, Tank B', true], ['Both', true]], [
      ...s.rows.map(([label, cells]) => [label, ...cells.map(v => money(v))]),
      [{ text: 'Difference', bold: true }, ...s.variance.map(shade)],
      ...(fix ? [['Less fuel returned to the tank', ...fix.rtt.map(v => money(v))]] : []),
    ], fix ? { foot: ['Not explained', ...fix.unexplained.map(shade)] } : {})
    notes([{ tone: fix && !fix.review ? 'good' : 'warn', text: fix ? fix.text : r.section10_variance_reconciliation?.reason || 'The difference could not be checked for this month.' }])
    tanks.forEach(t => {
      sub(`${R.FUEL[t.fuel_type]}, ${t.label}`, 58)
      para(R.tankNote(t), { after: 1.5 })
      const half = (CW - 8) / 2
      font(7.5, 'bold', INK.soft); doc.text('Level at closing, dots are deliveries', X, y); doc.text(`Dip against the meters, grey is within ${R.DIP_TOLERANCE} L`, X + half + 8, y)
      y += 4.5
      lines(doc, { x: X, y, w: half, h: 32, points: t.levels, series: [{ key: 'level', color: t.fuel_type === 'SXP' ? INK.sxp : INK.dxp }] })
      overUnder(doc, { x: X + half + 8, y, w: half, h: 32, points: t.levels.map(l => ({ date: l.date, value: l.variance })), tolerance: R.DIP_TOLERANCE })
      y += 40
    })
  }

  // ── Credit ────────────────────────────────────────────────────
  const e = r.section11_creditor_exposure
  const owed = (v, show = money) => (v === null || v === undefined ? 'n/a' : show(v))
  if (!e?.creditors.length) part('credit', 'No credit sales this month.', 10)
  else {
    part('credit', `${R.creditLead(r)} Days unpaid is the balance divided by an average day of credit.`, 50)
    table([['Creditor', false], ['On credit', true], ['Paid', true], ['Change', true], ['Balance', true], ['Limit', true], ['Used', true], ['Days unpaid', true]],
      e.creditors.map(c => [
        { text: c.name, bold: true }, money(c.credit_sales), owed(c.payments), c.net_change === null ? 'n/a' : { text: signed(c.net_change), color: c.net_change > 0.005 ? INK.red : c.net_change < -0.005 ? INK.green : INK.text },
        { text: owed(c.closing_balance), bold: true }, c.credit_limit > 0 ? money(c.credit_limit, 0) : { text: 'None set', color: INK.amber }, c.credit_limit > 0 ? percent(c.utilisation_pct, 0) : 'n/a', owed(c.days_outstanding, v => `about ${money(v, 0)}`),
      ]), e.creditors.length > 1 ? { foot: ['All', money(e.total_credit_sales), e.payments_available ? money(sum(e.creditors, 'payments')) : 'n/a', e.payments_available ? signed(sum(e.creditors, 'net_change')) : 'n/a', e.balances_available ? money(sum(e.creditors, 'closing_balance')) : 'n/a', '', '', ''] } : {})
    sub('What to follow up', 14); notes(R.creditNotes(r), 'Nothing to follow up')
    const totals = R.creditTotals(r)
    if (totals.length) {
      sub('Fuel taken on credit', 20)
      table([['Creditor', false], ['Super litres', true], ['Diesel litres', true], ['GHS', true]], totals.map(c => [c.name, money(c.sxp), money(c.dxp), money(c.total)]))
    }
  }

  // ── Money ─────────────────────────────────────────────────────
  const b = R.bankingSteps(r)
  part('money', b ? 'Running totals through the month. The shaded gap is money not banked yet.' : r.section12_banking_health?.reason || 'Not enough records to check the banking.', b ? 110 : 10)
  if (b) {
    const series = [{ key: 'expected', color: INK.charcoal }, { key: 'banked', color: INK.orange }]
    legend(doc, X, y, [['Should be banked', INK.charcoal], ['Banked', INK.orange]]); y += 5
    lines(doc, { x: X, y, w: CW, h: 42, points: r.section12_banking_health.series, series }); y += 54
    table([['', false], ['', false], ['GHS', true]], b.rows.map(([label, value, note, strong]) => [{ text: label, bold: strong }, { text: note, color: INK.faint }, { text: value < 0 ? signed(value) : money(value), bold: strong }]),
      { foot: [b.gap > 0.005 ? 'Banked less than expected by' : 'Banked more than expected by', '', { text: money(Math.abs(b.gap)), color: b.gap > 0.005 ? INK.red : INK.green }] })
    notes(b.notes); para(b.note, { size: 7.5, color: INK.faint })
  }
  if (i.channels.length) { sub('How customers paid, GHS', i.channels.length * 6); y += bars(doc, { x: X, y, w: CW, rows: i.channels.map(c => ({ label: c.label, value: c.amount })) }) + 3 }
  if (i.expenses.length) { sub('Where the expenses went, GHS', i.expenses.length * 6); y += bars(doc, { x: X, y, w: CW, rows: i.expenses.map(c => ({ label: c.category, value: c.amount })) }) + 3 }

  // ── Checks ────────────────────────────────────────────────────
  part('checks', 'Every meter reading and sales book entry in the month is checked.', 40)
  notes(R.checks(r), 'There is nothing to check yet')
  const diff = R.salesDifference(r)
  if (diff.length > 1) {
    sub(`Sales book against the meters, GHS over or short each day. Grey is within ${ghs(R.SALES_TOLERANCE, 0)}.`, 44)
    overUnder(doc, { x: X, y, w: CW, h: 32, points: diff, tolerance: R.SALES_TOLERANCE }); y += 40
  }
  const certs = R.certificates(r), expiry = r.section14_compliance_expiry
  sub('Certificates', 18)
  if (expiry) para(`Expired, or expiring within ${expiry.horizon_days} days of ${dayYear(expiry.as_of)}.${certs.length ? '' : ' Every certificate is in date.'}`)
  if (certs.length) table([['Certificate', false], ['Issued by', false], ['Expires', false], ['Status', false]], certs.map(c => [{ text: c.certificate_name, bold: true }, c.issuing_authority, dayYear(c.expiry_date), { text: c.status, color: TONE[c.tone], bold: true }]))

  // ── Daily records ─────────────────────────────────────────────
  newPage()
  part('daily', 'The records behind the figures. Sales, meters, dips and credit are dated by the day the fuel was sold, one day before they were entered.')
  R.dailyTables(r).filter(t => t.rows.length).forEach(t => {
    sub(t.title, 40)
    if (t.note) para(t.note, { after: 2 })
    table(t.columns.map(([h, , kind]) => [h, R.isNumber(kind)]),
      t.rows.map(row => t.columns.map(([, get, kind, pieces]) => {
        const value = R.cellOf(row, get), list = pieces?.(row)
        if (list) return [...list.map(v => money(v)), money(value)]
        return kind === 'date' ? dayShort(value) : R.isNumber(kind) ? money(value) : value
      })),
      { foot: t.totals.map((v, k) => (k === 0 ? 'Total' : v === null ? '' : money(v))), size: 7.5 })
  })

  // ── Foot of every page ────────────────────────────────────────
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); rule(INK.rule, 0.2, H - 12)
    font(7.5, 'normal', INK.faint)
    doc.text(`${station}, ${month}`, X, H - 7.5); doc.text(`Page ${p} of ${pages}`, X + CW, H - 7.5, { align: 'right' })
  }
  doc.setProperties({ title: `${station}, ${month} report`, subject: 'Monthly report', creator: 'Kuntunso GOIL station books' })
  doc.setLanguage('en-GB')
  return doc
}
