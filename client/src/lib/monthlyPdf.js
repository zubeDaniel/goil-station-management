// The month as a PDF, in two versions: the detailed report, built around five questions the
// owner asks, and a summary that always fits on two pages. Both read the same workings.
import { dayMonth, dayShort, dayYear, monthName, monthShort } from './dates'
import { ghs, litres, money, num, percent, signed, sum } from './format'
import { and, CW, few, H, plural, startPdf, UPDOWN, X } from './pdfKit'
import { columns, dayBars, FUELS, heatGrid, INK, lean, legend, monthCalendar, overUnder, recordGrid, trail } from './pdfCharts'
import { drawCover } from './pdfCover'
import * as R from './report'
import * as D from './reportDetail'
import * as S from './reportStory'

const STATION = 'Kuntunso GOIL'
export const bold = (text, color) => ({ text, bold: true, color })
export const none = (v, d = 0) => (v === null || v === undefined ? 'n/a' : money(v, d))

function workings(r) {
  const word = monthName(r.month).split(' ')[0], s = r.section5_consolidated, last = r.is_current_month ? r.insights.daily.at(-1)?.date || `${r.month}-01` : R.daySlots(r).at(-1)
  const fig = Object.fromEntries(R.keyFigures(r).map(f => [f.label, f])), k = (label) => { const f = fig[label]; return [label, f.value, f.note?.replace('sales book, ', ''), f.change] }
  const owing = [...(r.section11_creditor_exposure?.creditors || [])].sort((a, b) => num(b.closing_balance) - num(a.closing_balance))
  return {
    word, last, owing, k, span: R.spanOf(`${r.month}-01`, last), month: monthName(r.month), before: r.previous_month && monthName(r.previous_month.month).split(' ')[0], perDay: r.comparison?.basis === 'per_day',
    lead: r.insights.daily.length ? `${D.takeaway(r, 'summary')} ${S.marginLine(num(s.dealer_earnings), num(s.total_expenses), num(s.net_dealer_profit))}` : 'No meter readings are entered for this month, so there is little to report yet.',
    top: [['Litres sold', litres(s.total_litres), `${litres(r.insights.avg_daily_litres)} a day`], k('Total sales'), k('Dealer margin'), k(R.netLabel(r))],
    more: [k('Super'), k('Diesel'), k('Banked'), k('Credit sales')],
    answers: S.monthAnswers(r), actions: S.monthActions(r), limits: S.monthLimits(r), compare: D.compareRows(r), pace: R.projectionText(r),
  }
}
export const answerWords = { good: 'Fine', warn: 'Look into', info: 'Note' }
export const levels = (kit) => ({ 1: kit.status('bad', 'High'), 2: kit.status('warn', 'Medium'), 3: kit.status('info', 'Low') })
export const changeCells = (c, most, doc, room) => [{ text: c.change === null ? 'n/a' : `${signed(c.change, 1)}%`, bold: true, color: UPDOWN[c.tone] },
  c.change === null ? '' : { text: '', width: room, draw: (x, t, w) => lean(doc, { x: x + 3, y: t, w, value: c.change, most, color: UPDOWN[c.tone] || INK.mute }) }]
export const biggest = (rows) => Math.max(...rows.map(c => Math.abs(c.change || 0)), 5)

export function buildMonthlySummary(JsPDF, r, { sample } = {}) {
  const w = workings(r), kit = startPdf(JsPDF, { station: STATION, period: w.month }), { doc, p, font, rule, para, kpis, table, status } = kit
  const s = r.section5_consolidated, split = r.fuel_revenue_split, e = r.section11_creditor_exposure
  const head = (t, up = 0) => { p.y += 2.5 - up; font(12.5, 'bold'); doc.text(t, X, p.y + 3); p.y += 6.5 }
  kit.banner('Monthly summary', [`${w.span}${r.is_current_month ? ', month not closed' : ''}`, `Prepared ${dayYear(r.generated_on)}`, 'Not audited'])
  para(w.lead, { size: 11.5, color: INK.text, after: 0 }); kpis(w.top); kpis(w.more)
  if (r.insights.daily.length) {
    head('Litres sold each day'); p.y += 1.5; legend(doc, X, p.y, [...FUELS, ['Weekend', INK.rule]]); p.y += 6
    dayBars(doc, { x: X, y: p.y, w: CW, h: 42, days: r.insights.daily, slots: R.daySlots(r), average: r.insights.avg_daily_litres }); p.y += 49
  }
  const G = (v) => `GHS ${money(v, 0)}`, rows = (list) => few(list.map(c => ({ label: c.label, value: c.amount })))
  kit.rings([
    { title: 'Fuel sold', parts: few([{ label: 'Super', value: split.sxp.litres }, { label: 'Diesel', value: split.dxp.litres }]), middle: money(split.total.litres, 0), under: 'litres', show: v => litres(v), colors: split.sxp.litres >= split.dxp.litres ? [INK.sxp, INK.dxp] : [INK.dxp, INK.sxp] },
    { title: 'How customers paid', parts: rows(D.channelRows(r)), middle: money(s.total_revenue, 0), under: 'GHS', show: G },
    { title: 'Expenses', parts: rows(D.expenseRows(r)), middle: money(s.total_expenses, 0), under: 'GHS', show: G },
  ])
  if (w.pace) { font(9, 'normal', INK.charcoal); rule(INK.head, 0.25, H - 27.5); doc.text(w.pace, X, H - 21.5) }

  kit.newPage(); p.y -= 5
  head('Five questions'); table('', [['Question', false, 3.6], ['Answer', false, 7], ['', false]], w.answers.map(a => [bold(a.ask), a.say, status(a.tone, answerWords[a.tone])]), { pad: 1.2 })
  if (w.actions.length) {
    const shown = w.actions.length > 5 ? 4 : 5, LEVEL = levels(kit)
    head('What needs doing', 4); table('', [['Action', false, 5], ['Reason', false, 5.4], ['Priority', false]], w.actions.slice(0, shown).map(a => [bold(a.what), a.why, LEVEL[a.level]]), { pad: 1.2 })
    if (w.actions.length > shown) { p.y -= 3; para(`${plural(w.actions.length - shown, 'more action')} in the detailed report.`, { size: 8, color: INK.soft, after: 4 }) }
  }
  if (w.compare.length) {
    head(`${w.perDay ? 'An average day' : 'The month'} against ${monthName(r.previous_month.month)}`, 4)
    table('', [['Measure', false], [w.word, true], [w.before, true], ['Change', true], ['', false]], w.compare.filter(c => !/_(sxp|dxp)_/.test(c.key)).map(c => [bold(c.label), bold(c.now), c.before, ...changeCells(c, biggest(w.compare), doc, 44)]), { pad: 1.1 })
  }
  if (w.owing.length) {
    const shown = w.owing.length > 5 ? 3 : 5, rest = w.owing.slice(shown)
    head('Who owes what', 4); table('', [['Creditor', false], ['On credit GHS', true], ['Paid GHS', true], ['Owed now GHS', true], ['Limit used', true]], [
      ...w.owing.slice(0, shown).map(c => [bold(c.name), none(c.credit_sales), none(c.payments), bold(none(c.closing_balance)), c.credit_limit > 0 ? percent(c.utilisation_pct, 0) : 'No limit']),
      ...(rest.length ? [[plural(rest.length, 'other'), none(sum(rest, 'credit_sales')), none(sum(rest, 'payments')), none(sum(rest, 'closing_balance')), '']] : []),
    ], { foot: ['Total', none(e.total_credit_sales), none(sum(w.owing, 'payments')), none(sum(w.owing, 'closing_balance')), ''], pad: 1.1 })
  }
  return kit.finish({ name: 'Monthly summary', from: 1, note: `${sample ? 'Sample with made-up figures. ' : ''}From the station's own books. The detailed report has every figure behind this one.` })
}

export function buildMonthlyReport(JsPDF, r, { photo, sample } = {}) {
  const w = workings(r), kit = startPdf(JsPDF, { station: STATION, period: w.month }), { doc, p, need, para, section, sub, figure, source, kpis, table, status, beside } = kit
  const s = r.section5_consolidated, i = r.insights, split = r.fuel_revenue_split, half = CW / 2
  const shown = (answer, drawn, high, draw, src) => { need(high + 16); p.y = figure(answer, drawn); draw(p.y); p.y += high; if (src) { source(src); p.y += 7 } }

  drawCover(doc, {
    station: STATION, tagline: 'Station performance and accounts', first: 'MONTHLY', when: w.month.toUpperCase(), photo, foot: 'For management use only',
    notes: [`${w.span}${r.is_current_month ? ', month not closed' : ''}`, `Prepared ${dayYear(r.generated_on)}`, ...(sample ? ['Sample: every figure and name is made up'] : [])],
  })
  doc.addPage() // contents, filled in at the end

  // ── Summary ───────────────────────────────────────────────────
  section('', 'The month in five answers', w.lead, { fresh: true })
  kpis(w.top); kpis(w.more); p.y += 6
  table('', [['', false], ['Question', false, 3.6], ['Answer', false, 7], ['', false]], w.answers.map((a, n) => [bold(String(n + 1), INK.canopy), bold(a.ask), a.say, status(a.tone, answerWords[a.tone])]), { size: 9, pad: 2.1 })
  para('Each question has its own part in this report, with the same number.', { size: 8, color: INK.soft, after: 2 })
  if (w.limits.length) { sub('How the month did against the limits', w.limits.length * 7 + 30); table('Results against the limits the station works to', [['Control', false], ['Result', true], ['Limit', true], ['Status', false]], w.limits.map(l => [bold(l.label), l.result, l.limit, status(l.good ? 'good' : 'warn', l.word)]), { src: 'checks run on the station books each time the report is made.' }) }

  // ── 1 ─────────────────────────────────────────────────────────
  section('1', w.answers[0].ask, w.answers[0].say)
  const bridge = S.monthBridge(r)
  if (bridge) {
    sub('What changed it', 74)
    shown(bridge.biggest ? `${bridge.biggest.label} ${bridge.biggest.value > 0 ? 'added' : 'took away'} the most, ${ghs(Math.abs(bridge.biggest.value), 0)}${bridge.perDay ? ' a day' : ''}.` : 'Nothing changed.', `${bridge.earned ? 'Dealer margin' : 'What was left after expenses'}, ${w.before} to ${w.word}, in GHS${bridge.perDay ? ' for an average trading day' : ''}.`, 52, y => trail(doc, { x: X, y: y + 4, w: CW, h: 38, steps: bridge.steps }), bridge.earned ? 'meter book.' : 'meter book and expenses.')
  }
  if (w.compare.length) {
    table(w.perDay ? 'Average trading day, this month and last month' : 'This month and last month', [['Measure', false], [w.word, true], [w.before, true], ['Difference', true], ['Change', true], ['', false]],
      w.compare.filter(c => !/_(sxp|dxp)_/.test(c.key)).map(c => [bold(c.label), bold(c.now), c.before, c.difference, ...changeCells(c, biggest(w.compare), doc, 34)]), { src: `meter book, sales book, bank deposits and expenses.${w.perDay ? ' Per trading day, because the months have different numbers of days.' : ''}` })
  }
  const spent = D.expenseRows(r)
  if (spent.length) {
    sub('Where the margin went', 70); const top = spent[0]
    beside({ answer: `${top.label} took ${percent(top.share, 0)} of expenses.`, drawn: 'Share of expenses by category.', title: 'Expenses by category', parts: few(spent.map(x => ({ label: x.label, value: x.amount })), 6), middle: money(s.total_expenses, 0), under: 'GHS',
      heads: [['Category', false], ['GHS', true], ['Share', true], ['Of margin', true], [w.before || 'Before', true]], rows: spent.map(x => [bold(x.label), money(x.amount, 0), percent(x.share, 0), percent(x.ofMargin, 0), none(x.before)]),
      foot: ['Total', money(sum(spent, 'amount'), 0), '100%', percent(sum(spent, 'ofMargin'), 0), spent.some(x => x.before !== null) ? money(sum(spent, 'before'), 0) : ''], src: `expenses book.${w.before ? ` ${w.before} is the whole month.` : ''}` })
    para(D.expenseNote(r))
  }
  if (r.comparison?.too_early) para('This part compares the month with the one before it once 5 trading days are entered.')
  if (w.pace) para(w.pace)

  // ── 2 ─────────────────────────────────────────────────────────
  section('2', w.answers[1].ask, w.answers[1].say)
  const cash = S.monthMoney(r), bank = D.bankingStats(r), diff = R.salesDifference(r), ways = D.channelRows(r)
  if (cash) {
    sub('From the pumps to the bank', 100)
    shown(Math.abs(cash.gap) < 1 ? 'All of it was banked.' : `${ghs(Math.abs(cash.gap), 0)} ${cash.gap > 0 ? 'less' : 'more'} was banked than the books say.`, 'Each step from pump sales to the money in the bank, in GHS.', 53, y => trail(doc, { x: X, y: y + 4, w: CW, h: 38, steps: cash.steps }))
    table('The same steps in figures', [['Step', false], ['Where it comes from', false], ['GHS', true]], cash.steps.map(t => { const strong = t.kind === 'total' || t.kind === 'end'; return [{ text: t.label, bold: strong }, { text: t.note, color: INK.soft }, { text: t.value < 0 ? signed(t.value) : money(t.value), bold: strong }] }),
      { foot: [cash.gap > 0.005 ? 'Banked less than expected by' : 'Banked more than expected by', '', money(Math.abs(cash.gap))], src: 'meter book, sales book, creditor payments and bank deposits.' })
    if (r.is_current_month && cash.gap > 0) para('Part of this gap is the latest sales, which are banked the next working day.')
    const series = r.section12_banking_health.series
    if (series.length > 1) {
      sub('When it was banked', 74); const notes = R.bankingSteps(r).notes
      shown(`${notes[0].title}.`, `Money waiting to be banked at the end of each day, in GHS. The shaded band is one day of sales, ${ghs(cash.oneDay, 0)}.`, 47, y => overUnder(doc, { x: X, y, w: CW, h: 38, points: series.map(d => ({ date: d.date, value: Math.max(num(d.expected) - num(d.banked), 0) })), tolerance: cash.oneDay, oneWay: true }), 'sales book, creditor payments and bank deposits.')
      notes.forEach(n => para(n.text, { after: 2 }))
    }
    if (bank.where.length) table('Deposits by bank or channel', [['Paid into', false], ['Deposits', true], ['GHS', true], ['Share', true]], bank.where.map(x => [bold(x.label), x.count ? String(x.count) : 'n/a', money(x.amount), percent(x.share)]), { foot: ['Total', '', money(bank.total), '100.0%'], src: 'bank deposits.' })
    para(bank.text)
  }
  if (diff.length > 1) {
    sub('Does the sales book agree with the meters?', 56); const gaps = i.sales_gaps.length
    shown(gaps ? `They were more than ${ghs(R.SALES_TOLERANCE, 0)} apart on ${plural(gaps, 'day')}.` : `They were never more than ${ghs(R.SALES_TOLERANCE, 0)} apart.`, `Sales book less the meters each day, in GHS. The shaded band is the ${ghs(R.SALES_TOLERANCE, 0)} allowed.`, 34, y => overUnder(doc, { x: X, y, w: CW, h: 25, points: diff, tolerance: R.SALES_TOLERANCE }), 'sales book and meter book.')
    if (D.salesNet(r)) para(D.salesNet(r))
  }
  if (ways.length) {
    sub('How customers paid', 62); const top = [...ways].sort((a, b) => b.amount - a.amount)
    beside({ answer: `${top[0].label} was ${percent(top[0].share, 0)} of sales.`, drawn: 'Share of total sales by way of paying.', title: 'Sales by way of paying', parts: few(ways.map(c => ({ label: c.label, value: c.amount })), 6), middle: money(sum(ways, 'amount'), 0), under: 'GHS',
      heads: [['Method', false], ['GHS', true], ['Share', true], ['Per day used', true], [D.changeHeading(r), true]], rows: top.map(c => [bold(c.label), money(c.amount, 0), percent(c.share), money(c.perDay, 0), bold(c.change.text)]), foot: ['Total', money(sum(ways, 'amount'), 0), '100.0%', '', ''], src: 'sales book.' })
  }

  // ── 3 ─────────────────────────────────────────────────────────
  section('3', w.answers[2].ask, w.answers[2].say)
  const tanks = D.tankFacts(r), got = D.deliveryStats(r), fix = R.reconciliation(r)
  if (tanks.length) {
    const t = r.section6_summary.combined, path = S.fuelTrail(t), rows = R.stockRows(r), show = (v) => bold(signed(v, 0), Math.abs(v) < 0.5 ? INK.text : v > 0 ? INK.green : INK.red)
    sub('From the first dip to the last', 100)
    shown(Math.abs(path.gap) < 1 ? 'The last dip is what it should be.' : `The last dip is ${litres(Math.abs(path.gap))} ${path.gap < 0 ? 'below' : 'above'} what should be left.`, 'Litres in both tanks together, from the opening stock to the last dip.', 52, y => trail(doc, { x: X, y: y + 4, w: CW, h: 38, steps: path.steps }))
    table('The same steps for each tank, in litres', [['Step', false], ['Super, Tank A', true], ['Diesel, Tank B', true], ['Total', true]], [...rows.rows.map(([l, c]) => [l, ...c.map(v => money(v, 0))]), [bold('Difference'), ...rows.variance.map(show)], ...(fix ? [['Less fuel returned to the tank', ...fix.rtt.map(v => money(v, 0))]] : [])],
      { foot: fix ? ['Not explained', ...fix.unexplained.map(show)] : undefined, src: 'tank dips, deliveries and meter book.' })
    const off = tanks.flatMap(x => x.levels).filter(l => Math.abs(l.variance) > R.DIP_TOLERANCE).length
    sub('Day by day', 66)
    shown(off ? `${plural(off, 'dip was', 'dips were')} more than ${R.DIP_TOLERANCE} L away from the meters.` : `Every dip was within ${R.DIP_TOLERANCE} L of the meters.`, `Each dip less what the meters say should be there, in litres. The shaded band is the ${R.DIP_TOLERANCE} L allowed in a day.`, 47,
      y => tanks.slice(0, 2).forEach((x, n) => { const left = X + n * (half + 4); kit.font(8, 'bold'); doc.text(`${x.name}, ${x.label}`, left, y + 1); overUnder(doc, { x: left, y: y + 5, w: half - 4, h: 32, points: x.levels.map(l => ({ date: l.date, value: l.variance })), tolerance: R.DIP_TOLERANCE }) }), 'tank dips and meter book.')
  }
  if (got.count) {
    sub('Did every delivery arrive in full?', 30); para(got.list.length ? `Not all of them: ${got.list.length} of ${got.count} came in short, by ${litres(got.short)} in all. That fuel would have sold for about ${ghs(got.worth, 0)}.` : `Yes. All ${got.count} matched their waybills.`)
    if (got.list.length) table('Deliveries below the waybill', [['Date', false], ['Tank', false], ['Waybill', false], ['Truck', false], ['On waybill L', true], ['Received L', true], ['Short by L', true], ['Worth GHS', true]], got.list.map(d => [dayShort(d.delivery_date), d.tank, d.bol_number || '', d.truck_registration || '', money(d.expected_litres, 0), money(d.actual_litres, 0), bold(money(d.short, 0), INK.red), money(d.worth, 0)]), { src: 'delivery records.' })
  }

  // ── 4 ─────────────────────────────────────────────────────────
  section('4', w.answers[3].ask, w.answers[3].say)
  if (i.daily.length) {
    const cal = D.calendar(r), week = S.nozzleWeek(r), trend = R.trendRows(r).filter(t => t.sxp + t.dxp > 0), prices = D.priceRows(r), people = D.attendantRows(r)
    sub('Busy days and slow days', cal.length * 12 + 32)
    shown(D.takeaway(r, 'fuel').split('. ')[0].replace(/\.?$/, '.'), 'Litres sold each day. Darker is busier.', cal.length * 12 + 14, y => monthCalendar(doc, { x: X, y: y + 2, w: CW, weeks: cal, headings: D.WEEK }), 'meter book.')
    para(D.weekendSplit(r))
    if (week?.length) {
      need(week.length * 8.2 + 34); const best = week.map(n => ({ ...n, at: n.values.indexOf(Math.max(...n.values)) }))
      shown(best.every(n => n.at === best[0].at) ? `Every nozzle is busiest on ${D.WEEK[best[0].at]}s.` : `${best[0].label} is busiest on ${D.WEEK[best[0].at]}s, ${best.find(n => n.at !== best[0].at).label} on ${D.WEEK[best.find(n => n.at !== best[0].at).at]}s.`, 'Average litres from each nozzle on each day of the week. Each row has its own shading, from its slowest day to its busiest.', week.length * 8.2 + 9, y => heatGrid(doc, { x: X, y: y + 2, w: CW, headings: D.WEEK.map(d => d.slice(0, 3)), rows: week }), 'meter book.')
    }
    sub('Pumps and fuels', 60)
    table('Output of each nozzle', [['Nozzle', false], ['Litres', true], ['Share of all', true], ['Share of its fuel', true], ['Days sold', true], ['Litres a day', true], ['Best day', true], ['Date', true]], D.nozzleRows(r).map(n => [bold(`${n.pump} ${R.FUEL[n.fuel]}`), money(n.litres, 0), percent(n.share), percent(n.ofFuel), String(n.days), money(n.perDay, 0), money(n.best, 0), dayMonth(n.bestDate)]), { src: 'meter book.' })
    table('Volume and value by fuel', [['Fuel', false], ['Litres', true], ['Share', true], ['Sales GHS', true], ['Share', true], ['Litres a day', true], ['GHS a litre', true]], [['Super', 'sxp', 'SXP'], ['Diesel', 'dxp', 'DXP']].map(([n, q, f]) => [bold(n), money(split[q].litres, 0), percent(split[q].litres_pct), money(split[q].revenue, 0), percent(split[q].revenue_pct), money(split.per_day[`${q}_litres`], 0), money(D.averagePrice(r, f))]),
      { foot: ['Total', money(split.total.litres, 0), '100.0%', money(split.total.revenue, 0), '100.0%', money(split.per_day.combined_litres, 0), ''], src: 'meter book and pump prices.' })
    if (prices.length) table('Pump price changes, and litres a day before and after', [['Fuel', false], ['From', false], ['Old price', true], ['New price', true], ['Change', true], ['Before L', true], ['After L', true]], prices.map(x => [bold(R.FUEL[x.fuel]), dayMonth(x.date), money(x.before), money(x.price), signed(x.change), none(x.litresBefore), none(x.litresAfter)]), { src: 'price settings and meter book. Averages need at least 3 days on each side.' })
    else para('No pump price changed, so price did not drive sales this month.', { after: 2 })
    if (people.length) table('Litres sold by each attendant', [['Attendant', false], ['Days worked', true], ['Super L', true], ['Diesel L', true], ['Total L', true], ['Share', true], ['Litres a day', true]], people.map(a => [bold(a.name), String(a.days), money(a.sxp, 0), money(a.dxp, 0), bold(money(a.litres, 0)), percent(a.share), money(a.perDay, 0)]), { src: 'meter book. The pump and the day affect these figures as well as the person.' })
    if (trend.length > 1) {
      sub('Over the last months', 66); const total = (t) => t.sxp + t.dxp, now = trend.at(-1), few = trend.filter(t => t.days < 20), whole = trend.filter(t => t.days >= 20), top = whole.length ? whole.reduce((a, b) => (total(b) > total(a) ? b : a)) : now
      const short = few.length ? ` ${and(few.map(t => `${monthShort(t.month)} has only ${plural(t.days, 'day')}`))}.` : ''
      shown(!whole.length ? `${w.word} sold ${litres(total(now))} a trading day.` : top === now ? `${w.word} is the best month here, at ${litres(total(now))} a trading day.` : `${monthName(top.month).split(' ')[0]} is still the best ${few.length ? 'full ' : ''}month here, at ${litres(total(top))} a trading day.`, `Litres for each trading day, ${monthShort(trend[0].month)} to ${monthShort(now.month)}.${short}`, 54, y => { legend(doc, X, y + 1, FUELS); columns(doc, { x: X, y: y + 8, w: CW, h: 36, stacked: true, rows: trend.map(t => ({ label: monthShort(t.month), sxp: t.sxp, dxp: t.dxp })) }) }, 'meter book.')
    }
    sub('What the books cannot show', 20)
    para('The meters are read once a day, so this report cannot say which hours are busiest or how many customers came. It also cannot say why a day was slow, such as rain, a closed road or a competitor’s price.')
  }

  // ── 5 ─────────────────────────────────────────────────────────
  section('5', w.answers[4].ask, w.answers[4].say)
  if (tanks.length) {
    sub('Running out of fuel', 34); const least = [...tanks].filter(t => t.cover !== null).sort((a, b) => a.cover - b.cover)[0], late = R.behind(r)
    if (least) para(late ? `The last dip was at the end of ${dayMonth(least.dipped)}, so what is in the tanks today is not known. ${least.name} then had about ${money(least.cover, 1)} days of sales left.` : r.is_current_month ? `At the usual pace ${least.name} lasts about ${money(least.cover, 1)} more days without a delivery.` : `At the end of the month ${least.name} had about ${money(least.cover, 1)} days of sales left.`)
    table('Fuel left in each tank', [['Tank', false], ['Last dip', true], ['Full', true], ['Sold a day', true], ['Days left', true], ['Lowest this month', true], ['Status', false]], tanks.map(t => [bold(`${t.name}, ${t.label}`), litres(t.closing), percent(t.fill * 100, 0), litres(t.perDay), bold(t.cover === null ? 'n/a' : money(t.cover, 1)), `${litres(t.lowest.level)} on ${dayMonth(t.lowest.date)}`, late ? status('warn', 'Dip again') : t.cover !== null && t.cover < S.LOW_DAYS ? status('bad', 'Order now') : status('good', 'Enough')]), { src: `tank dips and meter book. Under ${S.LOW_DAYS} days counts as low.` })
  }
  const e = r.section11_creditor_exposure
  if (w.owing.length) {
    const list = w.owing
    sub('Credit that is not paid back', 50); para(`${D.takeaway(r, 'credit')}${e.credit_share_of_revenue_pct ? ` Credit was ${percent(e.credit_share_of_revenue_pct)} of total sales.` : ''}`)
    const state = (c) => (!(c.credit_limit > 0) ? status('warn', 'No limit') : c.utilisation_pct >= 100 ? status('bad', 'Over limit') : c.utilisation_pct >= S.HIGH_CREDIT ? status('warn', 'Near limit') : status('good', 'Within limit'))
    table('Each account, in GHS', [['Creditor', false], ['Owed before', true], ['On credit', true], ['Paid', true], ['Owed now', true], ['Limit', true], ['Used', true], ['Days unpaid', true], ['Status', false]], list.map(c => [bold(c.name), none(c.opening_balance_est), money(c.credit_sales, 0), none(c.payments), bold(none(c.closing_balance)), c.credit_limit > 0 ? money(c.credit_limit, 0) : 'None', c.credit_limit > 0 ? percent(c.utilisation_pct, 0) : '', none(c.days_outstanding), state(c)]),
      { foot: ['Total', none(sum(list, 'opening_balance_est')), money(e.total_credit_sales, 0), none(sum(list, 'payments')), none(sum(list, 'closing_balance')), '', '', '', ''], src: 'credit sales and creditor payments.' })
  }
  if (r.section14_compliance_expiry) {
    const certs = R.certificates(r); sub('Certificates that run out', 22)
    if (certs.length) table('Certificates to renew', [['Certificate', false], ['Issued by', false], ['Expires', false], ['Status', false]], certs.map(c => [bold(c.certificate_name), c.issuing_authority || '', dayYear(c.expiry_date), status(c.tone, c.status)]), { src: `certificates on file. Shows those that run out within ${r.section14_compliance_expiry.horizon_days} days.` })
    else para('Every certificate is in date.')
  }
  const all = R.checks(r), books = D.recordGrid(r)
  if (all.length) {
    sub('Mistakes and gaps in the books', 60); para(D.takeaway(r, 'checks'))
    if (books.dates.length) shown(R.behind(r) ? `The books stop at ${dayMonth(w.last)}.` : books.rows.some(x => x.missing.length) ? 'Some days are missing from the books.' : 'All three books were filled in every day.', 'Green days are filled in. Outlined days are not complete.', 28, y => recordGrid(doc, { x: X, y: y + 1, w: CW, ...books }), 'meter book, sales book and tank dips.')
    if (books.rows.some(x => x.missing.length)) para(D.recordNote(r))
    const WORDS = { good: 'Passed', warn: 'To look at', bad: 'To correct', info: 'Note' }
    table('Result of each check', [['Status', false], ['Check', false, 4], ['Detail', false, 6]], all.map(c => [status(c.tone, WORDS[c.tone]), bold(c.title), c.text]), { src: 'checks run on every meter reading and sales book entry in the period.' })
  }

  // ── 6 ─────────────────────────────────────────────────────────
  section('6', 'What to do now', w.actions.length ? `${plural(w.actions.length, 'action')} ${w.actions.length === 1 ? 'follows' : 'follow'} from this report. Start with those marked High.` : 'Nothing in this report calls for action.')
  if (w.actions.length) {
    const LEVEL = levels(kit)
    table('Actions, most urgent first', [['No.', false], ['Action', false, 5], ['Reason', false, 5], ['Part', false], ['Priority', false], ['Person in charge', false], ['Due date', false]], w.actions.map((a, n) => [String(n + 1), bold(a.what), a.why, a.see, LEVEL[a.level], '', '']))
    para('Person in charge and due date are left blank, to be filled in when the report is reviewed.', { size: 8, color: INK.soft })
  }
  sub('Sign-off', 62); kit.signOff()

  // ── Appendices ────────────────────────────────────────────────
  const records = R.dailyTables(r).filter(t => t.rows.length), paid = D.paymentRows(r)
  if (records.length || paid.length) {
    section('A', 'Daily records', 'Every entry behind this report. Sales, meters, dips and credit are dated by the day the fuel was sold.', { fresh: true })
    const from = { meters: 'meter book', sales: 'sales book', banking: 'bank deposits', credit: 'credit sales', deliveries: 'delivery records', expenses: 'expenses book' }
    records.forEach(t => {
      sub(t.title, 46)
      table(t.key === 'meters' ? 'Litres by nozzle and day' : `${t.title} by day`, t.columns.map(([h, , kind]) => [h, R.isNumber(kind)]), t.rows.map(row => t.columns.map(([, get, kind, pieces]) => { const v = R.cellOf(row, get), l = pieces?.(row); return l ? [...l.map(q => money(q)), money(v)] : kind === 'date' ? dayShort(v) : R.isNumber(kind) ? money(v) : v })),
        { foot: t.totals.map((v, n) => (n === 0 ? 'Total' : v === null ? '' : money(v))), size: 7.5, pad: 1.25, src: `${from[t.key]}.${t.note ? ` ${t.note}` : ''}` })
    })
    if (paid.length) { sub('Payments from creditors', 46); table('Payments from creditors by day', [['Date', false], ['Creditor', false], ['Method', false], ['Reference', false], ['GHS', true]], paid.map(x => [dayShort(x.date), x.name, x.method || 'Not entered', x.reference, money(x.amount)]), { foot: ['Total', '', '', '', money(sum(paid, 'amount'))], size: 7.5, pad: 1.25, src: 'creditor payments.' }) }
  }
  section('B', 'Terms and methods', 'What the words in this report mean, and how the figures are worked out.')
  terms(kit, r.dealer_margin_per_litre)

  kit.contents(`Prepared for the station owner and management. Money is in Ghana cedis (GHS) and fuel in litres (L). This report covers ${w.span} ${r.month.slice(0, 4)}, ${plural(i.trading_days, 'trading day')}. It is made from the station's own books: meters, sales, banking, credit, expenses, tank dips and deliveries. The figures have not been audited.${w.perDay && w.compare.length ? ` ${and([w.word, w.before])} are compared per trading day, because they have different numbers of days.` : ''} Shares may not add up to exactly 100% because of rounding.`)
  return kit.finish({ name: 'Monthly report', from: 2, note: `${sample ? 'Sample with made-up figures. ' : ''}For management use only.` })
}

// Shared with the annual report, which can cover more than one margin rate.
export function terms({ table, sub, para, need, doc, p }, rate) {
  table('Terms used', [['Term', false], ['Meaning', false, 1]], [
    ['Trading day', 'A day on which the meters show fuel was sold.'], ['Total sales', 'All money in the sales book: cash, mobile money, cards, coupons, credit and other income.'],
    ['Pump sales', 'Litres through the meters times the pump price, less fuel returned to the tank.'], ['Dealer margin', `What the station earns on fuel: litres sold times ${rate ? `GHS ${money(rate)}` : 'the margin rate of the month'}.`],
    ['Margin after expenses', 'Dealer margin less the expenses entered for the period.'], ['Should be banked', 'Total sales, less credit sales, plus what creditors paid.'], ['Dip', 'The litres measured in a tank at closing.'],
    ['Dip difference', 'The dip less what the tank should hold: opening stock plus deliveries less litres sold.'], ['Allowed stock difference', '0.5% of the litres sold, and never less than 50 L for each tank.'], ['Waybill', 'The document that states how many litres a tanker was loaded with.'],
    ['Limit used', 'What a creditor owes as a share of the credit limit.'], ['Days unpaid', 'What a creditor owes divided by an average day of credit.'], ['Super, SXP', 'Super petrol, kept in Tank A.'], ['Diesel, DXP', 'Diesel, kept in Tank B.'],
  ].map(([a, t]) => [bold(a), t]))
  sub('How to read the charts', 30)
  ;['The bold line above each chart is what it shows. The line under it says what is drawn.', 'Super is always orange and Diesel always blue. Shares run from dark to light, largest first.', 'Every chart of amounts starts at zero, so the height or length of a bar can be compared fairly.', 'Status is shown by shape as well as colour: a circle is fine, a triangle needs a look and a square needs action first.']
    .forEach(t => { need(6); doc.setFillColor(...INK.canopy); doc.circle(X + 1.2, p.y - 1.1, 0.7, 'F'); para(t, { x: X + 5, w: CW - 5, after: 1.6 }) })
}
