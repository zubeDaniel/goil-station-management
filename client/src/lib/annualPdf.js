// The year as a PDF: the same front page, the same five questions and the same page furniture
// as the monthly report, drawn from the twelve monthly reports added together.
import { dayMonth, dayYear } from './dates'
import { ghs, litres, money, num, percent, signed, sum } from './format'
import { CW, few, plural, startPdf, X } from './pdfKit'
import { columns, FUELS, INK, legend, monthBars, trail, yearGrid } from './pdfCharts'
import { drawCover } from './pdfCover'
import { answerWords, biggest, bold, changeCells, levels, none, terms } from './monthlyPdf'
import { FUEL } from './report'
import { bridgeAnswer, HIGH_CREDIT, weekdayAnswer } from './reportStory'
import * as Y from './yearStory'

const { word } = Y
const and = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`)

const STATION = 'Kuntunso GOIL'

export function buildAnnualReport(JsPDF, y, { photo, sample } = {}) {
  const f = Y.yearFigures(y), kit = startPdf(JsPDF, { station: STATION, period: f.year }), { doc, p, need, para, section, sub, figure, source, kpis, table, status, beside } = kit
  const shown = (answer, drawn, high, draw, src) => { need(high + 16); p.y = figure(answer, drawn); draw(p.y); p.y += high; if (src) { source(src); p.y += 7 } }
  const { t, months } = f, answers = Y.yearAnswers(f), actions = Y.yearActions(f), name = (m) => bold(word(m.month)), G = (v) => money(v, 0)
  const spent = t.total_expenses > 0, partMonths = months.filter(m => !f.full.includes(m)), parts = f.full.length > 1 && partMonths.length ? ` ${and(partMonths.map(m => word(m.month)))} ${partMonths.length === 1 ? 'is a part month' : 'are part months'}.` : ''
  const tall = months.length * 6.2 + 32 // a table with a line for each month, and its heading
  const byMonth = (title, heads, cells, foot, src) => table(title, [['Month', false], ...heads.map(h => [h, true])], months.map(m => [name(m), ...cells(m)]), { foot: foot && ['Total', ...foot], pad: 1.3, src })

  drawCover(doc, { station: STATION, tagline: 'Station performance and accounts', first: 'ANNUAL', when: f.year, photo, foot: 'For management use only', notes: [f.whole ? `January to December ${f.year}` : `${f.span}, part of the year`, `Prepared ${dayYear(f.prepared)}`, ...(sample ? ['Sample: every figure and name is made up'] : [])] })
  doc.addPage() // contents, filled in at the end

  // ── Summary ───────────────────────────────────────────────────
  section('', 'The year in five answers', Y.yearLead(f), { fresh: true })
  if (f.partly) para(f.partly, { style: 'bold', after: 2 })
  kpis([['Litres sold', litres(t.total_litres), `${litres(f.perDay)} a day`], ['Total sales', ghs(t.total_revenue, 0), 'all channels'], ['Dealer margin', ghs(t.dealer_earnings, 0), parts ? `${ghs(sum(f.full, 'margin') / f.full.length, 0)} in a full month` : `${ghs(t.dealer_earnings / months.length, 0)} a month`], spent ? ['Left after expenses', ghs(t.net_dealer_profit, 0), `${ghs(t.total_expenses, 0)} of expenses`] : ['Margin before expenses', ghs(t.net_dealer_profit, 0), 'no expenses entered']])
  kpis([['Super', litres(t.total_sxp_litres), `${percent((t.total_sxp_litres / (t.total_litres || 1)) * 100, 0)} of litres`], ['Diesel', litres(t.total_dxp_litres), `${percent((t.total_dxp_litres / (t.total_litres || 1)) * 100, 0)} of litres`], ['Banked', ghs(t.total_banked, 0), 'all channels'], ['Credit sales', ghs(t.total_credit, 0), plural(f.creditors.length, 'creditor')]]); p.y += 6
  table('', [['', false], ['Question', false, 3.6], ['Answer', false, 7], ['', false]], answers.map((a, n) => [bold(String(n + 1), INK.canopy), bold(a.ask), a.say, status(a.tone, answerWords[a.tone])]), { size: 9, pad: 2.1 })
  if (f.versus) {
    sub(`Against ${f.versus.was}`, 60)
    table(`${f.versus.span}, ${f.year} and ${f.versus.was}`, [['Measure', false], [f.year, true], [f.versus.was, true], ['Difference', true], ['Change', true], ['', false]], f.versus.rows.map(c => [bold(c.label), bold(c.now), c.before, c.difference, ...changeCells(c, biggest(f.versus.rows), doc, 34)]), { src: `the monthly reports. Only the ${plural(f.versus.months.length, 'month')} that both years have.` })
  }

  // ── 1 ─────────────────────────────────────────────────────────
  section('1', answers[0].ask, answers[0].say)
  const top = f.top
  sub('Month by month', 70)
  shown(months.length > 1 ? `${word(top.month)} ${spent ? 'left' : 'earned'} the most${f.among}, ${ghs(top.left, 0)}.` : `${ghs(top.left, 0)} was ${spent ? 'left' : 'earned'}.`, `${spent ? 'Dealer margin less expenses' : 'Dealer margin'} each month, in GHS.${parts}`, 50, at => monthBars(doc, { x: X, y: at + 5, w: CW, h: 34, rows: months.map(m => ({ label: m.label, value: m.left, color: m.left < 0 ? INK.red : m === top ? INK.orange : INK.rest })) }), 'meter book and expenses.')
  byMonth(spent ? 'Margin and expenses by month' : 'Margin by month, with no expenses entered', ['Trading days', 'Litres', 'Margin a litre', 'Dealer margin', 'Expenses', 'Left GHS'], m => [String(m.days), G(m.litres), money(m.margin_rate), G(m.margin), G(m.spent), bold(G(m.left), m.left < 0 ? INK.red : undefined)], [String(f.days), G(t.total_litres), '', G(t.dealer_earnings), G(t.total_expenses), G(t.net_dealer_profit)], 'meter book and expenses.')
  if (f.versus?.bridge) { sub(`What changed since ${f.versus.was}`, 74); shown(bridgeAnswer(f.versus.bridge, f.versus.was), `What was left after expenses over ${f.versus.span}, in GHS.`, 52, at => trail(doc, { x: X, y: at + 4, w: CW, h: 38, steps: f.versus.bridge.steps }), 'the monthly reports of both years.') }
  if (f.expenses.length) {
    sub('Where the margin went', 74)
    shown(t.dealer_earnings > 0 ? `Expenses took ${percent((t.total_expenses / t.dealer_earnings) * 100, 0)} of the margin.` : 'There was no margin to set against the expenses.', 'From the dealer margin to what was left, in GHS.', 52, at => trail(doc, { x: X, y: at + 4, w: CW, h: 38, steps: Y.yearFall(f) }), 'meter book and expenses.')
    beside({ answer: `${f.expenses[0].category} took ${percent((f.expenses[0].amount / t.total_expenses) * 100, 0)} of expenses.`, drawn: 'Share of expenses by category.', title: 'Expenses by category', parts: few(f.expenses.map(e => ({ label: e.category, value: e.amount })), 6), middle: G(t.total_expenses), under: 'GHS',
      heads: [['Category', false], ['GHS', true], ['Share', true], ['Of margin', true], ['A month', true]], rows: f.expenses.map(e => [bold(e.category), G(e.amount), percent((e.amount / t.total_expenses) * 100, 0), t.dealer_earnings > 0 ? percent((e.amount / t.dealer_earnings) * 100, 0) : 'n/a', G(e.amount / months.length)]), foot: ['Total', G(t.total_expenses), '100%', t.dealer_earnings > 0 ? percent((t.total_expenses / t.dealer_earnings) * 100, 0) : '', G(t.total_expenses / months.length)], src: 'expenses book.' })
  }

  // ── 2 ─────────────────────────────────────────────────────────
  section('2', answers[1].ask, answers[1].say)
  if (f.money) {
    const gaps = f.bankMonths, wide = gaps.reduce((a, m) => (!a || m.banking.gap < a.banking.gap ? m : a), null), worst = gaps.reduce((a, m) => (!a || m.banking.gap > a.banking.gap ? m : a), null)
    sub('Month by month', 82)
    shown(-wide.banking.gap > Math.max(worst.banking.gap, 2 * wide.banking.one_day) ? `${word(wide.month)} banked ${ghs(-wide.banking.gap, 0)} more than the books explain.` : worst.banking.gap > 0.5 ? `The widest gap was in ${word(worst.month)}, ${ghs(worst.banking.gap, 0)}.` : 'No month banked less than it should have.', 'Banked, less what should have been banked, in GHS. Red months are short by more than one day of sales.', 49, at => monthBars(doc, { x: X, y: at + 5, w: CW, h: 29, format: v => signed(v, 0), rows: gaps.map(m => ({ label: m.label, value: -m.banking.gap, color: m.banking.gap > m.banking.one_day ? INK.red : INK.mute })) }), 'sales book, creditor payments and bank deposits.')
    para('Money from the last days of a month is often banked early in the next one, so a gap can close in the month after it.')
    table('Sales and banking by month, in GHS', [['Month', false], ...['Total sales', 'On credit', 'Creditors paid', 'Should be banked', 'Banked', 'Gap'].map(h => [h, true])], gaps.map(m => { const b = m.banking; return [name(m), G(b.sales), G(b.credit), G(b.payments), G(b.expected), G(b.banked), bold(signed(-b.gap, 0), Math.abs(b.gap) < 0.5 ? undefined : b.gap > b.one_day ? INK.red : undefined)] }),
      { foot: ['Total', ...['sales', 'credit', 'payments', 'expected', 'banked'].map(k => G(sum(gaps, m => m.banking[k]))), signed(-f.money.gap, 0)], pad: 1.3, src: 'sales book, creditor payments and bank deposits. Red gaps are more than one day of sales.' })
  }
  if (f.channels.length) {
    const all = sum(f.channels, 'amount'), share = (m, k) => { const of = sum(m.channels, 'amount'); return of ? (num(m.channels.find(c => c.key === k)?.amount) / of) * 100 : 0 }, span = f.full.length > 1 ? f.full : f.months, a = span[0], b = span.at(-1)
    sub('How customers paid', 66)
    beside({ answer: `${f.channels[0].label} was ${percent((f.channels[0].amount / all) * 100, 0)} of sales.`, drawn: 'Share of total sales by way of paying.', title: 'Sales by way of paying', parts: few(f.channels.map(c => ({ label: c.label, value: c.amount })), 6), middle: G(all), under: 'GHS',
      heads: [['Method', false], ['GHS', true], ['Share', true], ...(a === b ? [] : [[`${a.label} share`, true], [`${b.label} share`, true]])], rows: f.channels.map(c => [bold(c.label), G(c.amount), percent((c.amount / all) * 100), ...(a === b ? [] : [percent(share(a, c.key)), percent(share(b, c.key))])]), foot: ['Total', G(all), '100.0%', ...(a === b ? [] : ['', ''])], src: 'sales book.' })
  }

  // ── 3 ─────────────────────────────────────────────────────────
  section('3', answers[2].ask, answers[2].say)
  if (f.fuel) {
    const path = Y.yearFuel(f)
    sub('From the first dip to the last', 50)
    table('Fuel in both tanks over the period, in litres', [['First dip', true], ['Delivered', true], ['Sold', true], ['Should be left', true], ['Last dip', true], ['Difference', true]], [[G(f.fuel.opening), `+${G(f.fuel.received)}`, `−${G(f.fuel.sold)}`, G(f.fuel.opening + f.fuel.received - f.fuel.sold), G(f.fuel.closing), bold(signed(path.gap, 0))]], { src: 'tank dips, deliveries and meter book. Fuel returned to the tank explains part of a difference.' })
    if (f.checked.length) {
      sub('Difference each month', 70)
      shown(f.reviewed.length ? `${plural(f.reviewed.length, 'month')} went past the limit.` : 'Every month stayed within the limit.', 'Litres that no record explains, above or below the line. Red months are past what is allowed.', 47, at => monthBars(doc, { x: X, y: at + 5, w: CW, h: 28, format: v => signed(v, 0), rows: f.checked.map(m => ({ label: m.label, value: m.stock_check.unexplained, color: m.stock_check.needs_review ? INK.red : INK.mute })) }), 'tank dips, deliveries and meter book.')
    }
    byMonth('Stock and deliveries by month, in litres', ['Opening', 'Delivered', 'Sold', 'Last dip', 'Not explained', 'Allowed', 'Deliveries', 'Short'], m => [G(m.stock.combined.opening), G(m.stock.combined.received), G(m.stock.combined.sold), G(m.stock.combined.closing), bold(m.stock_check ? signed(m.stock_check.unexplained, 0) : 'n/a', m.stock_check?.needs_review ? INK.red : undefined), m.stock_check ? G(m.stock_check.tolerance) : 'n/a', String(m.deliveries.count), G(m.deliveries.short)],
      ['', G(f.fuel.received), G(f.fuel.sold), '', signed(f.unexplained, 0), G(f.allowed), String(f.deliveries.count), G(f.deliveries.short)], 'tank dips, delivery records and meter book.')
    if (f.deliveries.count) para(f.deliveries.short > 0.5 ? `The tankers brought ${litres(f.deliveries.short)} less than the waybills said, out of ${litres(f.deliveries.waybill)}.` : `All ${f.deliveries.count} deliveries matched their waybills.`)
  }

  // ── 4 ─────────────────────────────────────────────────────────
  section('4', answers[3].ask, answers[3].say)
  sub('Busy months and slow months', 76)
  shown(f.slow ? `${word(f.best.month)} sold ${percent((f.best.perDay / f.slow.perDay - 1) * 100, 0)} more a day than ${word(f.slow.month)}.` : `An average day sold ${litres(f.perDay)}.`, `Litres for each trading day, by fuel, so months of different lengths compare fairly.${parts}`, 52, at => { legend(doc, X, at + 1, FUELS); columns(doc, { x: X, y: at + 9, w: CW, h: 34, stacked: true, rows: months.map(m => ({ label: m.label, sxp: m.days ? m.totals.total_sxp_litres / m.days : 0, dxp: m.days ? m.totals.total_dxp_litres / m.days : 0 })) }) }, 'meter book.')
  if (f.ranked.length > 3) {
    const half = Math.min(3, Math.floor(f.ranked.length / 2)), row = (m) => [name(m), G(m.perDay), G(m.litres), `${signed((m.perDay / f.perDay - 1) * 100, 0)}%`]
    table(`Best and slowest${f.among || ' months'}`, [['Best', false], ['Litres a day', true], ['Litres', true], ['Against average', true], ['', false], ['Slowest', false], ['Litres a day', true], ['Litres', true], ['Against average', true]], f.ranked.slice(0, half).map((m, n) => [...row(m), '', ...row(f.ranked.at(-1 - n))]), { src: 'meter book.' })
  }
  sub('Every day of the year', months.length * 5.1 + 26)
  shown(weekdayAnswer(f.weekdays), 'Litres sold each day, darker for busier. Pale days have no sales entered.', months.length * 5.1 + 11, at => yearGrid(doc, { x: X, y: at + 2, w: CW, cell: 5.1, rows: Y.yearDays(f) }), 'meter book.')
  sub('Pumps and fuels', 60)
  const fuels = [['Super', t.total_sxp_litres, f.pump.sxp, INK.sxp], ['Diesel', t.total_dxp_litres, f.pump.dxp, INK.dxp]].sort((a, b) => b[1] - a[1])
  beside({ answer: `${fuels[0][0]} was ${percent((fuels[0][1] / (t.total_litres || 1)) * 100, 0)} of the litres.`, drawn: 'Share of litres by fuel.', title: 'Volume and value by fuel', parts: fuels.map(x => ({ label: x[0], value: x[1] })), middle: G(t.total_litres), under: 'litres', colors: fuels.map(x => x[3]),
    heads: [['Fuel', false], ['Litres', true], ['Sales GHS', true], ['Share of sales', true], ['GHS a litre', true]], rows: fuels.map(x => [bold(x[0]), G(x[1]), G(x[2]), percent((x[2] / (f.pump.total || 1)) * 100), x[1] ? money(x[2] / x[1]) : 'n/a']), foot: ['Total', G(t.total_litres), G(f.pump.total), '100.0%', ''], src: 'meter book and pump prices.' })
  table('Output of each pump', [['Pump', false], ['Super L', true], ['Diesel L', true], ['Total L', true], ['Share', true]], f.pumps.map(x => [bold(x.pump_id), G(x.sxp), G(x.dxp), bold(G(x.litres)), percent((x.litres / t.total_litres) * 100)]), { src: 'meter book.' })
  if (f.prices.length) table('Pump price changes', [['Fuel', false], ['From', false], ['Old price', true], ['New price', true], ['Change', true]], f.prices.map(x => [bold(FUEL[x.fuel_type]), dayMonth(x.date), money(x.previous_price), money(x.price), signed(num(x.price) - num(x.previous_price))]), { src: 'price settings.' })
  if (f.attendants.length) table('Litres sold by each attendant', [['Attendant', false], ['Days worked', true], ['Super L', true], ['Diesel L', true], ['Total L', true], ['Litres a day', true]], f.attendants.map(a => [bold(a.name), String(a.days), G(a.sxp), G(a.dxp), bold(G(a.litres)), a.days ? G(a.litres / a.days) : 'n/a']), { src: 'meter book. The pump and the day affect these figures as well as the person.' })

  // ── 5 ─────────────────────────────────────────────────────────
  section('5', answers[4].ask, answers[4].say)
  if (f.creditors.length) {
    const owed = f.balances.filter(b => b.value !== null), a = owed[0], b = owed.at(-1)
    sub('Credit that is not paid back', 70)
    if (owed.length > 1) shown(Math.abs(b.value - a.value) < 1 ? 'What creditors owe did not change.' : `Creditors owe ${ghs(Math.abs(b.value - a.value), 0)} ${b.value > a.value ? 'more' : 'less'} than at the end of ${word(months.find(m => m.label === a.label).month)}.`, 'What all creditors together owed at the end of each month, in GHS.', 46, at => monthBars(doc, { x: X, y: at + 5, w: CW, h: 30, rows: f.balances.map(x => ({ ...x, color: x === b ? INK.orange : INK.rest })) }), 'credit sales and creditor payments.')
    const state = (c) => (!(num(c.closing) > 0.5) ? status('good', 'Paid up') : !(c.limit > 0) ? status('warn', 'No limit') : c.used === null ? '' : c.used >= 100 ? status('bad', 'Over limit') : c.used >= HIGH_CREDIT ? status('warn', 'Near limit') : status('good', 'Within limit'))
    table('Each account over the year, in GHS', [['Creditor', false], ['Owed at start', true], ['On credit', true], ['Paid', true], ['Owed at end', true], ['Limit', true], ['Used', true], ['Status', false]], f.creditors.map(c => [bold(c.name), none(c.opening), G(c.credit), G(c.payments), bold(none(c.closing)), c.limit > 0 ? G(c.limit) : 'None', c.used === null ? '' : percent(c.used, 0), state(c)]),
      { foot: ['Total', none(sum(f.creditors, 'opening')), G(sum(f.creditors, 'credit')), G(sum(f.creditors, 'payments')), none(sum(f.creditors, 'closing')), '', '', ''], src: 'credit sales and creditor payments. Used is what was owed at the end as a share of the limit.' })
  } else para('No fuel was sold on credit.')
  if (f.certificatesChecked) {
    sub('Certificates that run out', 22)
    if (f.certificates.length) table('Certificates to renew', [['Certificate', false], ['Issued by', false], ['Expires', false], ['Status', false]], f.certificates.map(c => [bold(c.certificate_name), c.issuing_authority || '', dayYear(c.expiry_date), status(c.tone, c.days_left < 0 ? 'Expired' : `${plural(c.days_left, 'day')} left`)]), { src: `certificates on file on ${dayYear(f.prepared)}.` })
    else para('Every certificate is in date.')
  }
  sub('How well the books were kept', tall)
  byMonth('Points found by the monthly checks', ['Trading days', 'Days in month', 'Dips past 50 L', 'Sales book gaps', 'Meter errors'], m => [String(m.days), String(m.days_in_month), `${m.checks.dips_out} of ${m.checks.dips}`, String(m.checks.sales_gaps), String(m.checks.meter_errors)], [String(f.days), String(sum(months, 'days_in_month')), `${sum(months, m => m.checks.dips_out)} of ${sum(months, m => m.checks.dips)}`, String(sum(months, m => m.checks.sales_gaps)), String(sum(months, m => m.checks.meter_errors))], 'the checks in each monthly report, which lists the days. A sales book gap is a day more than GHS 50 from the meters.')

  // ── 6 ─────────────────────────────────────────────────────────
  section('6', 'What to settle next', actions.length ? `${plural(actions.length, 'point')} to settle ${f.whole ? `for ${num(f.year) + 1}` : 'before the year ends'}.` : 'Nothing in this report calls for action.')
  if (actions.length) {
    const LEVEL = levels(kit)
    table('Actions, most urgent first', [['No.', false], ['Action', false, 5], ['Reason', false, 5], ['Part', false], ['Priority', false], ['Person in charge', false], ['Due date', false]], actions.map((a, n) => [String(n + 1), bold(a.what), a.why, a.see, LEVEL[a.level], '', '']))
  }
  sub('Sign-off', 62); kit.signOff()

  // ── Appendices ────────────────────────────────────────────────
  section('A', 'The months in full', 'Each row is the total of that month’s own report, so the last line is those reports added together.', { fresh: true })
  const col = (k) => [m => G(m.totals[k]), G(t[k])], set = (keys) => [m => keys.map(k => col(k)[0](m)), keys.map(k => col(k)[1])]
  const [c1, t1] = set(['total_sxp_litres', 'total_dxp_litres', 'total_litres', 'total_revenue', 'dealer_earnings', 'total_expenses', 'net_dealer_profit', 'total_banked', 'total_credit'])
  sub('Main figures', tall); byMonth('Litres and money by month', ['Super L', 'Diesel L', 'Total L', 'Total sales', 'Margin', 'Expenses', 'Left', 'Banked', 'On credit'], c1, t1, 'all station books. In GHS except litres.')
  if (f.channels.length) { sub('Ways of paying', tall); byMonth('Sales by way of paying, in GHS', f.channels.map(c => c.label), m => f.channels.map(c => G(m.channels.find(x => x.key === c.key)?.amount)), f.channels.map(c => G(c.amount)), 'sales book.') }
  if (f.expenses.length) { const kinds = f.expenses.slice(0, 8), rest = f.expenses.slice(8), of = (m, k) => num(m.expenses.find(x => x.category === k)?.amount); sub('Expenses', tall); byMonth('Expenses by category, in GHS', [...kinds.map(e => e.category), ...(rest.length ? ['All others'] : [])], m => [...kinds.map(e => G(of(m, e.category))), ...(rest.length ? [G(sum(rest, e => of(m, e.category)))] : [])], [...kinds.map(e => G(e.amount)), ...(rest.length ? [G(sum(rest, 'amount'))] : [])], 'expenses book.') }
  section('B', 'Terms and methods', 'What the words in this report mean, and how the figures are worked out.')
  terms(kit, new Set(months.map(m => m.margin_rate)).size === 1 ? f.first.margin_rate : null)

  kit.contents(`Prepared for the station owner and management. Money is in Ghana cedis (GHS) and fuel in litres (L). This report covers ${f.span}, ${plural(f.days, 'trading day')}. ${f.partly ? `${f.partly} ` : ''}Every total is the monthly reports added together. The figures have not been audited. Shares may not add up to exactly 100% because of rounding.`)
  return kit.finish({ name: 'Annual report', from: 2, note: `${sample ? 'Sample with made-up figures. ' : ''}For management use only.` })
}
