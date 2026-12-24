// What the monthly report says, worked out once so the Reports page and the PDF
// always show the same figures in the same words. Takes the report exactly as the
// server sends it; nothing here fetches, and nothing is laid out for one page.
import { addDays, dayMonth, monthName, monthRange, prettyDates } from './dates'
import { ghs, litres, money, num, percent, SALES_TOLERANCE, signed, sum, TANK } from './format'

// The server's flags point at these by name ("see Checks"), so keep the titles in step.
export const SECTIONS = [
  { key: 'summary', title: 'Summary' }, { key: 'fuel', title: 'Fuel' }, { key: 'stock', title: 'Stock' }, { key: 'credit', title: 'Credit' },
  { key: 'money', title: 'Money' }, { key: 'checks', title: 'Checks' }, { key: 'daily', title: 'Daily records' },
]
export const FUEL = { SXP: 'Super', DXP: 'Diesel' }
// A dip this close to the meters needs no second look. Home uses the same line.
export const DIP_TOLERANCE = 50
export { SALES_TOLERANCE }

const RANK = { bad: 0, warn: 1, info: 2, good: 3 }
const worstFirst = (a, b) => RANK[a.tone] - RANK[b.tone]
export const TONE = { critical: 'bad', warning: 'warn', positive: 'good' }
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const listDates = (dates, max = 8) => `${dates.slice(0, max).map(dayMonth).join(', ')}${dates.length > max ? ` and ${dates.length - max} more` : ''}`
// The server writes "15 day(s)" and joins clauses with " - ".
const tidy = (text) => prettyDates(text)
  .replace(/(\d[\d,]*)((?: \w+)* \w+)\(s\)/g, (_, n, words) => `${n}${words}${n === '1' ? '' : 's'}`)
  .replace(/ - /g, ', ')

export const attention = (r) => (r.flags || []).map(f => ({
  tone: TONE[f.severity] || 'info',
  text: tidy(f.message),
  section: SECTIONS.find(s => new RegExp(`see ${s.title}\\b`, 'i').test(f.message))?.key,
}))

// A line that only says there is too little to go on did not stand out.
export const headlines = (r) => (r.section9_headlines || []).filter(h => !/no earlier months|too little to judge/.test(h.text)).map(h => {
  const text = tidy(h.text), at = text.indexOf(': ')
  const rest = at > 0 ? text.slice(at + 2) : ''
  return { tone: TONE[h.tone] || 'info', title: at > 0 ? text.slice(0, at) : text, text: rest && rest[0].toUpperCase() + rest.slice(1) }
})

// The days nobody has entered yet, as { from, to, count }, or null when the books are up to date.
export const behind = (r) => r.insights.days_behind || null
export const spanOf = (from, to) => (from === to ? dayMonth(from) : from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))} to ${dayMonth(to)}` : `${dayMonth(from)} to ${dayMonth(to)}`)
export const comparisonNote = (r) => {
  const days = plural(r.insights.trading_days, 'trading day')
  const c = r.comparison
  if (c?.too_early) return `${days}, too few to compare with ${monthName(r.previous_month.month)}.`
  if (!c?.available) return `${days}. There is no earlier month to compare with.`
  const before = monthName(r.previous_month.month)
  return c.basis === 'per_day' ? `${days}. Changes compare the average trading day with ${before}.` : `${days}. Changes are against ${before}.`
}

export function keyFigures(r) {
  const s = r.section5_consolidated, m = r.comparison?.metrics || {}, split = r.fuel_revenue_split
  const change = (key, neutral) => {
    const p = m[key]?.change_pct
    if (p === null || p === undefined) return null
    return { text: `${p >= 0 ? 'Up' : 'Down'} ${percent(Math.abs(p))}`, tone: neutral ? '' : p >= 0 ? 'is-up' : 'is-down' }
  }
  const net = num(s.net_dealer_profit), spent = num(s.total_expenses)
  return [
    // The headline already gives the month's litres, so this is the average day.
    { label: 'Sold a day', value: litres(r.insights.avg_daily_litres), note: `on average, over ${plural(r.insights.trading_days, 'day')}` },
    { label: 'Super', value: litres(s.total_sxp_litres), change: change('total_sxp_litres'), note: `${percent(split.sxp.litres_pct, 0)} of litres` },
    { label: 'Diesel', value: litres(s.total_dxp_litres), change: change('total_dxp_litres'), note: `${percent(split.dxp.litres_pct, 0)} of litres` },
    { label: 'Total sales', value: ghs(s.total_revenue, 0), change: change('total_revenue'), note: 'sales book, all channels' },
    { label: 'Dealer margin', value: ghs(s.dealer_earnings, 0), change: change('dealer_earnings'), note: `GHS ${money(r.dealer_margin_per_litre)} a litre` },
    { label: netLabel(r), value: ghs(net, 0), tone: net < 0 ? 'is-down' : '', note: spent > 0 ? `${ghs(spent, 0)} of expenses` : 'no expenses entered' },
    { label: 'Banked', value: ghs(s.total_banked, 0), change: change('total_banked'), note: 'all channels' },
    { label: 'Credit sales', value: ghs(s.total_credit, 0), change: change('total_credit', true), note: plural(creditTotals(r).length, 'creditor') },
  ]
}
// With no expenses typed in, what is left is not profit yet, so it is not called that.
export const netLabel = (r) => (num(r.section5_consolidated.total_expenses) > 0 ? 'Margin after expenses' : 'Margin before expenses')

export const projectionText = (r) => {
  const p = r.insights.projection
  return p && `At this pace the month ends near ${litres(p.litres)} sold and ${ghs(p.earnings, 0)} of dealer margin. Worked out from ${plural(p.based_on_days, 'trading day')}.`
}

// Litres per trading day, so a 31-day month or a late start does not look like growth.
// Months before the first one with readings are left out.
export const trendRows = (r) => (r.revenue_trend || []).slice(Math.max((r.revenue_trend || []).findIndex(t => t.days > 0), 0)).map(t => ({
  month: t.month, days: num(t.days),
  sxp: t.days > 0 ? t.sxp_litres / t.days : 0,
  dxp: t.days > 0 ? t.dxp_litres / t.days : 0,
  margin: (num(t.sxp_litres) + num(t.dxp_litres)) * r.dealer_margin_per_litre,
}))

export const marginSteps = (r) => {
  const s = r.section5_consolidated
  return [
    ['Litres sold', litres(s.total_litres, 2), 'From the meters, Super and Diesel'],
    ['Dealer margin', ghs(s.dealer_earnings), `Litres times GHS ${money(r.dealer_margin_per_litre)}${r.margin_frozen ? ', the rate when this month was first reported' : ''}`],
    ['Expenses', ghs(s.total_expenses), r.expenses_detail.length ? plural(r.expenses_detail.length, 'entry', 'entries') : 'None entered for this month'],
  ]
}

// Room for the whole month once it is over, or up to the last day with readings while it runs.
export function daySlots(r) {
  const { start, end } = monthRange(r.month)
  const last = r.is_current_month ? r.insights.daily.at(-1)?.date || start : end
  const out = []
  for (let d = start; d <= last; d = addDays(d, 1)) out.push(d)
  return out
}

// One mark per date, even when both fuels changed price.
export function priceMarks(r) {
  const days = {}
  ;(r.price_changes || []).forEach(p => { if (p.date.startsWith(r.month)) (days[p.date] = days[p.date] || []).push(p) })
  return Object.entries(days).map(([date, list]) => ({ date, label: list.map(p => `${FUEL[p.fuel_type]} ${money(p.price)}`).join(', ') }))
}

export const weeks = (r) => (r.section8_volume_averages?.weeks || []).map(w => ({
  label: w.label.replace('Days ', ''), days: w.days_with_data, sxp: w.sxp_total, dxp: w.dxp_total, total: w.combined_total, perDay: w.combined_litres_per_reported_day,
}))

export function stockRows(r) {
  const { sxp, dxp, combined } = r.section6_summary
  const each = (f) => [f(sxp), f(dxp), f(combined)]
  return {
    rows: [
      ['Opening stock', each(t => num(t.opening))],
      ['Received', each(t => num(t.received))],
      ['Sold through the meters', each(t => num(t.sold))],
      ['Should be in the tank', each(t => num(t.opening) + num(t.received) - num(t.sold))],
      ['Last dip', each(t => num(t.closing))],
    ],
    variance: each(t => num(t.variance)),
  }
}

// Fuel returned to the tank went through a meter without leaving the station, so it
// shows up as extra stock. That is the only part of a difference that explains itself.
export function reconciliation(r) {
  const v = r.section10_variance_reconciliation
  if (!v?.available) return null
  const each = (k) => [v.sxp[k], v.dxp[k], v.combined[k]].map(num)
  const left = num(v.combined.unexplained), limit = litres(v.tolerance_litres), why = v.tolerance_litres > num(v.combined.sold) * 0.005 + 0.01 ? '50 L for each tank' : '0.5% of litres sold'
  return {
    rtt: each('rtt'), unexplained: each('unexplained'), review: v.needs_review,
    text: v.needs_review
      ? `${litres(Math.abs(left), 2)} ${left < 0 ? 'is missing' : 'is extra'} without an explanation. That is past the ${limit} allowed for a month of this size (${why}).`
      : `The ${litres(Math.abs(left), 2)} left unexplained is within the ${limit} allowed for a month of this size (${why}).`,
  }
}
export const tankNote = (t) => {
  const short = num(t.shortage_litres)
  const low = t.lowest ? `Lowest on ${dayMonth(t.lowest.date)} at ${litres(t.lowest.level)}. ` : ''
  if (!t.deliveries) return `${low}No deliveries.`
  return `${low}${plural(t.deliveries, 'delivery', 'deliveries')} of ${litres(t.delivered_litres)}${short > 0.005 ? `, ${litres(short, 2)} short of the waybills` : ', in full'}.`
}

const creditorOf = (c) => c.creditors?.name || 'Unknown creditor'
export const creditRows = (r) => [...r.section4_credit_sales]
  .sort((a, b) => a.sale_date.localeCompare(b.sale_date) || creditorOf(a).localeCompare(creditorOf(b)))
  .map(c => ({ ...c, name: creditorOf(c) }))

export function creditTotals(r) {
  const map = new Map()
  creditRows(r).forEach(c => {
    const t = map.get(c.creditor_id) || { name: c.name, sxp: 0, dxp: 0, total: 0 }
    t.sxp += num(c.sxp_litres); t.dxp += num(c.dxp_litres); t.total += num(c.total_amount_ghs)
    map.set(c.creditor_id, t)
  })
  return [...map.values()].sort((a, b) => b.total - a.total)
}

export const creditLead = (r) => {
  const e = r.section11_creditor_exposure, share = e.credit_share_of_revenue_pct
  return `In GHS.${share === null || share === undefined ? '' : ` Credit was ${percent(share)} of total sales.`} Balances are ${e.is_current_month ? 'as they stand now' : 'worked back to the end of the month'}.`
}

export function creditNotes(r) {
  const e = r.section11_creditor_exposure, out = []
  if (!e.payments_available) out.push({ tone: 'warn', title: 'Payments could not be loaded', text: 'The change in each balance is missing. Load the report again.' })
  if (!e.balances_available) out.push({ tone: 'warn', title: 'Balances could not be worked out', text: 'Load the report again.' })
  if (Math.abs(e.credit_source_gap) > 1) {
    const days = (e.credit_source_gap_days || []).slice(0, 6).map(g => `${dayMonth(g.date)} (${signed(g.gap)})`).join(', ')
    out.push({ tone: 'warn', title: `The sales book and the credit sales are ${ghs(Math.abs(e.credit_source_gap))} apart`, text: `The sales book has ${ghs(e.sales_book_merka)} on credit, the credit sales add up to ${ghs(e.total_credit_sales)}. One was typed wrong.${days ? ` Check ${days}.` : ''}` })
  }
  e.creditors.forEach(c => {
    if (c.direction === 'growing') out.push({ tone: 'warn', title: `${c.name} owes ${ghs(c.net_change)} more than when the month began`, text: num(c.payments) > 0 ? `Payments covered ${percent(c.collection_rate_pct, 0)} of what was taken on credit.` : 'No payment was recorded this month.' })
    if (c.limit_missing) out.push({ tone: 'warn', title: `${c.name} has no credit limit`, text: 'Set one on the Creditors page so there is a warning in time.' })
    if (c.direction === 'shrinking') out.push({ tone: 'good', title: `${c.name} owes ${ghs(Math.abs(c.net_change))} less than when the month began`, text: 'Payments were more than the new credit.' })
  })
  return out.sort(worstFirst)
}

export function bankingSteps(r) {
  const b = r.section12_banking_health
  if (!b?.available) return null
  const oneDay = ghs(b.threshold_ghs, 0)
  return {
    rows: [
      ['Total sales', num(b.gross_sales), 'Sales book, all channels'],
      ['Less credit sales', -num(b.merka_credit), 'Not paid for yet, so nothing to bank'],
      ['Plus creditor payments', num(b.merka_payments), b.payments_available ? 'Received this month' : 'Could not be loaded'],
      ['Should have been banked', num(b.expected_banked), '', true],
      ['Banked', num(b.total_banked), '', true],
    ],
    gap: num(b.gap),
    notes: b.flagged_windows.length
      ? b.flagged_windows.map(w => ({ tone: 'warn', title: `Banking ran behind sales from ${dayMonth(w.from)} to ${dayMonth(w.to)}`, text: `For ${plural(w.days, 'day')} more than one day of sales (${oneDay}) was waiting to be banked, ${ghs(w.peak_gap_ghs, 0)} at the most.` }))
      : [{ tone: 'good', title: 'Banking kept up with sales', text: `There were never more than two days in a row with over one day of sales (${oneDay}) waiting to be banked.` }],
    note: b.note,
  }
}

// Every check the report runs, passed or not. A clean result is worth seeing too.
export function checks(r) {
  const c = r.section13_meter_checks, out = []
  if (c && c.reported_days > 0) {
    const fuelGaps = c.fuel_zero_days || []
    c.implausible_rows.forEach(x => out.push({ tone: 'bad', title: `${x.pump_id} ${x.fuel_type} reads ${money(x.litres)} L on ${dayMonth(x.date)}`, text: `Opening ${money(x.opening_meter)}, closing ${money(x.closing_meter)}. ${x.issue === 'negative' ? 'The closing is below the opening.' : 'That is more than one nozzle can sell in a day.'} The totals include it until it is corrected in the meter book.` }))
    c.continuity_breaks.forEach(x => out.push({ tone: 'warn', title: `${x.pump_id} ${x.fuel_type} opening does not follow on, ${dayMonth(x.date)}`, text: `Opened at ${money(x.opening)} after closing at ${money(x.previous_closing)}, a jump of ${signed(x.jump)}. Expected if the meter was replaced, otherwise a typing error.` }))
    fuelGaps.forEach(x => out.push({ tone: 'warn', title: `No ${FUEL[x.fuel_type]} sold on ${plural(x.dates.length, 'day')}`, text: `${listDates(x.dates)}. The station was trading, so ${x.tank || 'the tank'} may have run dry.` }))
    c.zero_nozzles.forEach(x => {
      if (x.zero_dates.length) out.push({ tone: 'warn', title: `${x.pump_id} ${x.fuel_type} sold nothing on ${plural(x.zero_dates.length, 'day')}`, text: `${listDates(x.zero_dates)}, while the station was trading.` })
      if (x.missing_dates.length) out.push({ tone: 'warn', title: `${x.pump_id} ${x.fuel_type} has no reading on ${plural(x.missing_dates.length, 'day')}`, text: `${listDates(x.missing_dates)}, while other nozzles were recorded.` })
    })
    if (c.closed_dates.length) out.push({ tone: 'info', title: `Nothing sold on ${plural(c.closed_dates.length, 'day')}`, text: `${listDates(c.closed_dates)}. Counted as closed.` })
    if (!c.implausible_rows.length && !c.continuity_breaks.length) out.push({ tone: 'good', title: 'The meter readings hold together', text: 'Every opening matches the closing before it, and no nozzle reads an impossible amount.' })
    if (!fuelGaps.length && !c.zero_nozzles.length) out.push({ tone: 'good', title: 'Every nozzle sold fuel on every trading day', text: 'There are no gaps in either fuel.' })
  }
  if (r.section2_sales_book.length) {
    const gaps = r.insights.sales_gaps, net = sum(gaps, 'variance')
    if (!gaps.length) out.push({ tone: 'good', title: 'The sales book agrees with the meters', text: `Never more than ${ghs(SALES_TOLERANCE, 0)} apart.` })
    else out.push({ tone: 'warn', title: `The sales book and the meters disagree on ${plural(gaps.length, 'day')}`, text: `The sales book is ${ghs(Math.abs(net))} ${net < 0 ? 'short' : 'over'} on those days together. ${listDates(gaps.map(g => g.date))}.` })
  }
  return out.sort(worstFirst)
}

export const salesDifference = (r) => [...r.section2_sales_book]
  .sort((a, b) => a.entry_date.localeCompare(b.entry_date))
  .map(s => ({ date: s.entry_date, value: num(s.variance_ghs) }))

export const certificates = (r) => (r.section14_compliance_expiry?.items || []).map(c => ({
  ...c, tone: TONE[c.severity] || 'info',
  status: c.days_left < 0 ? `Expired ${plural(-c.days_left, 'day')} ago` : c.days_left === 0 ? 'Expires today' : `${plural(c.days_left, 'day')} left`,
}))

// ── Daily records ──────────────────────────────────────────────
const byDate = (key) => (a, b) => a[key].localeCompare(b[key])
const deposits = (list) => (list?.length > 1 ? list.map(d => num(d.amount_ghs)) : null)
export const isNumber = (kind) => kind === 'litres' || kind === 'money'
export const cellOf = (row, get) => (typeof get === 'function' ? get(row) : row[get])

// columns: [heading, key or function, kind, parts?] where kind is date, text, litres or money
// and parts lists the amounts that make up a cell. csv is the fuller version for the file.
export function dailyTables(r) {
  const days = r.insights.daily
  const table = (key, title, note, columns, rows, csv) => ({
    key, title, note, columns, rows, csv: csv || { columns, rows },
    totals: columns.map(([, get, kind]) => (isNumber(kind) ? sum(rows, row => cellOf(row, get)) : null)),
  })
  const nozzles = r.insights.nozzles.filter(n => days.some(d => d.nozzles[n] !== undefined))
  return [
    table('meters', 'Meters', `Litres by nozzle. Sales are litres times the pump price, less fuel returned to the tank. Margin is GHS ${money(r.dealer_margin_per_litre)} a litre.`, [
      ['Date', 'date', 'date'], ...nozzles.map(n => [n.replace('_', ' '), d => d.nozzles[n] ?? 0, 'litres']),
      ['Total litres', 'litres', 'litres'], ['Returned', 'rtt', 'litres'], ['Sales GHS', 'revenue', 'money'], ['Margin GHS', 'earnings', 'money'],
    ], days, {
      rows: [...r.section1_fuel_sales].sort((a, b) => a.reading_date.localeCompare(b.reading_date) || `${a.pump_id}${a.fuel_type}`.localeCompare(`${b.pump_id}${b.fuel_type}`)),
      columns: [['Date', 'reading_date'], ['Pump', 'pump_id'], ['Fuel', 'fuel_type'], ['Opening meter', 'opening_meter'], ['Closing meter', 'closing_meter'], ['Litres', 'litres_sold'], ['Returned to tank', 'rtt_litres'], ['Amount GHS', 'amount_ghs']],
    }),
    table('sales', 'Sales book', 'Money taken each day, in GHS, by the way it was paid.', [
      ['Date', 'entry_date', 'date'], ['Cash', 'physical_cash_ghs', 'money'], ['MoMo', 'momo_ghs', 'money'], ['GoCard', 'gocard_ghs', 'money'], ['Coupons', 'coupons_ghs', 'money'],
      ['Credit', 'merka_wood_ghs', 'money'], ['Genset', 'genset_ghs', 'money'], ['Lubricant', 'lubricant_ghs', 'money'], ['Total', 'total_sales_ghs', 'money'],
    ], [...r.section2_sales_book].sort(byDate('entry_date'))),
    table('banking', 'Banking', 'In GHS. Days with more than one deposit list each amount above the total.', [
      ['Date', 'entry_date', 'date'], ['NIB', 'nib_ghs', 'money', b => deposits(b.nib_deposits)], ['UMB and MoMo', 'umb_momo_ghs', 'money', b => deposits(b.umb_deposits)], ['GoCard', 'gocard_ghs', 'money'],
      ['Coupons 50', 'coupons_50_ghs', 'money'], ['Coupons 100', 'coupons_100_ghs', 'money'], ['Total', 'total_banked_ghs', 'money'],
    ], [...r.section3_banking].sort(byDate('entry_date'))),
    table('credit', 'Credit sales', '', [
      ['Date', 'sale_date', 'date'], ['Creditor', 'name', 'text'], ['Super L', 'sxp_litres', 'litres'], ['Diesel L', 'dxp_litres', 'litres'],
      ['Super GHS', 'sxp_amount_ghs', 'money'], ['Diesel GHS', 'dxp_amount_ghs', 'money'], ['Total GHS', 'total_amount_ghs', 'money'],
    ], creditRows(r)),
    table('deliveries', 'Deliveries', 'Litres on the waybill against litres measured on arrival.', [
      ['Date', 'delivery_date', 'date'], ['Tank', d => TANK[d.tank_id] || d.tank_id || '', 'text'], ['Waybill no.', d => d.bol_number || '', 'text'], ['Truck', d => d.truck_registration || '', 'text'],
      ['On waybill', 'expected_litres', 'litres'], ['Received', 'actual_litres', 'litres'], ['Short by', 'shortage_litres', 'litres'],
    ], [...r.deliveries_detail].sort(byDate('delivery_date'))),
    table('expenses', 'Expenses', '', [
      ['Date', 'expense_date', 'date'], ['Category', 'category', 'text'], ['For', e => e.description || '', 'text'], ['Receipt', e => e.receipt_number || '', 'text'], ['Amount GHS', 'amount_ghs', 'money'],
    ], [...r.expenses_detail].sort(byDate('expense_date'))),
  ]
}
