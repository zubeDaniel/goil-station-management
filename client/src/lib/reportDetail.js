// The fuller analysis behind the monthly report: what each part comes down to, how the
// month compares, and who, what and where the figures came from. Like report.js, the
// page and the PDF both read it, so they cannot drift apart. Fields that an older
// server does not send yet are treated as empty, and the part that needs them is left out.
import { addDays, dayMonth, dayShort, monthName, monthRange } from './dates'
import { ghs, litres, money, num, percent, signed, sum, TANK } from './format'
import { behind, checks, daySlots, DIP_TOLERANCE, FUEL, netLabel, SALES_TOLERANCE, spanOf, weeks } from './report'
import { isWeekend } from './scale'

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay()
const monthWord = (m) => monthName(m).split(' ')[0]
const highest = (rows, key) => rows.reduce((a, b) => (a && a[key] >= b[key] ? a : b), null)
const tradingDays = (r) => r.insights.daily.filter(d => d.litres > 0)
const millions = (v) => (Math.abs(v) >= 1e6 ? `GHS ${(v / 1e6).toFixed(2)}M` : ghs(v, 0))

// Each part's colour and its wash, used by report.css.
export const PART_COLOR = {
  summary: ['#4C463B', '#F3EEE1'], fuel: ['#C9540F', '#FFF0E2'], stock: ['#1C4F8C', '#E4EDF8'], credit: ['#7A4300', '#FCEBCB'],
  money: ['#2B5E35', '#E3F0E1'], checks: ['#4C463B', '#F3EEE1'], daily: ['#4C463B', '#F3EEE1'],
}

// ── What each part comes down to ───────────────────────────────
// One sentence to open each part, so the point is made before the figures.
export function takeaway(r, part) {
  const s = r.section5_consolidated, i = r.insights
  const c = r.comparison?.metrics?.total_litres?.change_pct
  if (part === 'summary') {
    if (!i.daily.length) return 'No meter readings have been entered for this month.'
    const sold = `${litres(s.total_litres)} sold`
    if (c === null || c === undefined) return `${sold}${r.is_current_month ? ' so far' : ''}.`
    const than = `${percent(Math.abs(c))} ${c >= 0 ? 'more' : 'less'}${r.comparison.basis === 'per_day' ? ' a day' : ''} than ${monthWord(r.previous_month.month)}`
    return `${sold}${r.is_current_month ? ' so far' : ''}, ${than}.`
  }
  if (part === 'fuel') {
    const best = highest(tradingDays(r), 'litres')
    if (!best) return 'No fuel sales were recorded.'
    const n = tradingDays(r).length
    if (n < 3) return `Only ${plural(n, 'day')} ${n === 1 ? 'is' : 'are'} entered, too few to say which sells best.`
    const top = i.weekday.enough && highest(i.weekday.rows, 'avg_litres')
    return `${dayMonth(best.date)} was the best day, with ${litres(best.litres)}.${top ? ` ${top.weekday}s are the busiest.` : ''}`
  }
  if (part === 'stock') {
    const t = r.section6_summary.combined
    if (!i.tanks.some(x => x.levels.length)) return 'No tank dips were recorded.'
    return `${litres(t.received)} came in and ${litres(t.sold)} went out.`
  }
  if (part === 'credit') {
    const e = r.section11_creditor_exposure
    if (!e?.creditors.length) return 'No fuel was sold on credit.'
    if (!e.balances_available || !e.payments_available) return `${ghs(e.total_credit_sales, 0)} of fuel was sold on credit.`
    const owed = sum(e.creditors, 'closing_balance'), change = sum(e.creditors, 'net_change')
    return `Creditors owe ${ghs(owed, 0)}${Math.abs(change) < 1 ? '' : `, ${ghs(Math.abs(change), 0)} ${change > 0 ? 'more' : 'less'} than when the month began`}.`
  }
  if (part === 'money') {
    const b = r.section12_banking_health
    if (!b?.available) return `${millions(num(s.total_banked))} was banked.`
    const gap = num(b.gap)
    return `${millions(num(b.total_banked))} reached the bank${Math.abs(gap) < 1 ? ', as expected' : `, ${ghs(Math.abs(gap), 0)} ${gap > 0 ? 'less' : 'more'} than expected`}.`
  }
  if (part === 'checks') {
    const all = checks(r), bad = all.filter(x => x.tone === 'bad' || x.tone === 'warn').length
    return bad ? `${bad} of ${plural(all.length, 'check')} on the meters and the sales book ${bad === 1 ? 'needs' : 'need'} a look.` : all.length ? `Every check on the meters and the sales book passed${behind(r) ? ', on the days that are entered' : ''}.` : 'There is nothing to check yet.'
  }
  return 'Every entry behind this report, day by day.'
}

// The four figures at the top of each part.
export function dials(r, part) {
  const i = r.insights, s = r.section5_consolidated, f = r.fuel_revenue_split
  if (part === 'fuel') return [
    ['Litres sold', litres(s.total_litres), `${litres(i.avg_daily_litres)} a day`],
    ['Pump sales', ghs(f.total.revenue, 0), `${ghs(f.per_day.combined_revenue, 0)} a day`],
    ['Super', percent(f.sxp.litres_pct, 0), `${litres(f.sxp.litres)}`],
    ['Diesel', percent(f.dxp.litres_pct, 0), `${litres(f.dxp.litres)}`],
  ]
  if (part === 'stock') {
    const t = r.section6_summary.combined, d = deliveryStats(r)
    return [
      ['In the tanks at the end', litres(t.closing), 'last dip, both tanks'],
      ['Deliveries', String(d.count), `${litres(d.received)} received`],
      ['Short on delivery', litres(d.short), d.short > 0.5 ? `about ${ghs(d.worth, 0)} at pump price` : 'nothing missing'],
      ['Dip against meters', `${signed(t.variance, 0)} L`, 'whole month, both tanks'],
    ]
  }
  if (part === 'credit') {
    const e = r.section11_creditor_exposure, paid = sum(e.creditors, 'payments')
    return [
      ['Sold on credit', ghs(e.total_credit_sales, 0), e.credit_share_of_revenue_pct ? `${percent(e.credit_share_of_revenue_pct)} of total sales` : `${plural(r.section4_credit_sales.length, 'sale')}`],
      ['Paid back', e.payments_available ? ghs(paid, 0) : 'n/a', e.payments_available && e.total_credit_sales > 0 ? `${percent((paid / e.total_credit_sales) * 100, 0)} of new credit` : ''],
      ['Owed at the end', e.balances_available ? ghs(sum(e.creditors, 'closing_balance'), 0) : 'n/a', plural(e.creditors.length, 'creditor')],
      ['Credit sales', String(r.section4_credit_sales.length), `${litres(sum(r.section4_credit_sales, c => num(c.sxp_litres) + num(c.dxp_litres)))} of fuel`],
    ]
  }
  if (part === 'money') {
    const b = bankingStats(r), extra = otherIncome(r)
    return [
      ['Total sales', ghs(s.total_revenue, 0), 'sales book, all channels'],
      ['Banked', ghs(s.total_banked, 0), `on ${plural(b.days, 'day')}`],
      ['Expenses', ghs(s.total_expenses, 0), s.dealer_earnings > 0 ? `${percent((num(s.total_expenses) / s.dealer_earnings) * 100, 0)} of the dealer margin` : plural(r.expenses_detail.length, 'entry', 'entries')],
      ['Lubricant and genset', ghs(extra, 0), s.total_revenue > 0 ? `${percent((extra / s.total_revenue) * 100)} of total sales` : ''],
    ]
  }
  if (part === 'checks') {
    const all = checks(r), books = recordGrid(r)
    const kept = sum(books.rows, 'kept'), due = books.rows.length * books.dates.length
    const c = r.section14_compliance_expiry?.items?.length || 0
    return [
      ['Passed', String(all.filter(x => x.tone === 'good').length), 'checks with nothing wrong'],
      ['To look at', String(all.filter(x => x.tone === 'bad' || x.tone === 'warn').length), 'listed below, worst first'],
      ['Books filled in', due ? percent((kept / due) * 100, 0) : 'n/a', 'meters, sales and dips'],
      ['Certificates', String(c), c ? 'expired or close to it' : 'all in date'],
    ]
  }
  return []
}

// ── Summary ────────────────────────────────────────────────────
// The month as a calendar, Monday first. level runs 1 (quietest) to 5 (busiest) between
// the slowest and the best trading day, so an ordinary month still shows its shape.
export function calendar(r) {
  const days = tradingDays(r), by = Object.fromEntries(r.insights.daily.map(d => [d.date, d]))
  const amounts = days.map(d => d.litres), low = Math.min(...amounts), span = Math.max(...amounts) - low
  const best = highest(days, 'litres')?.date, slow = days.reduce((a, b) => (a && a.litres <= b.litres ? a : b), null)?.date
  const { start, end } = monthRange(r.month)
  const cells = Array(((weekday(start) + 6) % 7)).fill(null)
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const x = by[d]
    cells.push({
      date: d, day: parseInt(d.slice(8), 10), litres: x?.litres || 0, revenue: x?.revenue || 0, earnings: x?.earnings || 0, recorded: !!x,
      level: x?.litres > 0 ? (span > 0 ? Math.min(5, 1 + Math.floor(((x.litres - low) / span) * 5)) : 3) : 0,
      mark: days.length > 2 && d === best ? 'Best' : days.length > 2 && d === slow ? 'Slow' : '',
    })
  }
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))
}
export const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

// This month beside last month. `good` says which direction is welcome, null when neither is.
export function compareRows(r) {
  const c = r.comparison
  if (!c?.available) return []
  const L = (v) => litres(v), G = (v) => ghs(v, 0)
  return [
    ['total_litres', 'Litres sold', L, 1], ['total_sxp_litres', 'Super', L, 1], ['total_dxp_litres', 'Diesel', L, 1],
    ['total_revenue', 'Total sales', G, 1], ['dealer_earnings', 'Dealer margin', G, 1],
    // Early in a month the big monthly bills are not in yet, so fewer expenses is no good news.
    ['total_expenses', 'Expenses', G, r.is_current_month ? null : -1],
    ['total_banked', 'Banked', G, 1], ['total_credit', 'Credit sales', G, null],
  ].filter(([k]) => c.metrics[k] && (k !== 'total_expenses' || c.metrics[k].now || c.metrics[k].before)).map(([k, label, show, good]) => {
    const m = c.metrics[k], p = m.change_pct
    return { key: k, label, now: show(m.now), before: show(m.before), difference: `${m.now - m.before >= 0 ? '+' : '−'}${show(Math.abs(m.now - m.before))}`, change: p, tone: p === null || good === null || Math.abs(p) < 0.05 ? '' : p * good > 0 ? 'is-up' : 'is-down' }
  })
}
export const compareNames = (r) => {
  const perDay = r.comparison?.basis === 'per_day' ? ', a day' : ''
  return [`${monthWord(r.month)}${perDay}`, `${monthWord(r.previous_month.month)}${perDay}`]
}

// How far ahead of last month the station was on each day, counting litres from the 1st.
// Drawn as the gap: the two running totals on their own are too close to tell apart.
export function race(r) {
  const before = r.previous_month?.daily || []
  if (!before.length || r.insights.daily.length < 2) return null
  const of = (rows) => Object.fromEntries(rows.map(d => [parseInt(d.date.slice(8), 10), num(d.litres)]))
  const a = of(r.insights.daily), b = of(before), last = Math.max(...Object.keys(a).map(Number))
  const points = []
  let gap = 0
  for (let n = 1, d = monthRange(r.month).start; n <= last; n++, d = addDays(d, 1)) {
    gap += (a[n] || 0) - (b[n] || 0)
    points.push({ date: d, value: gap })
  }
  return {
    points,
    text: Math.abs(gap) < 1 ? 'Level with last month.' : `Over the first ${plural(last, 'day')}, ${monthWord(r.month)} is ${litres(Math.abs(gap))} ${gap > 0 ? 'ahead of' : 'behind'} ${monthWord(r.previous_month.month)}.`,
  }
}

// Dealer margin down to what is left, one step for each kind of expense.
export function marginFall(r, most = 5) {
  const s = r.section5_consolidated, all = r.insights.expenses
  // The station's own "Other" joins the small ones, so the chart never has two bars of that name.
  const shown = all.length > most ? all.filter(e => e.category !== 'Other').slice(0, most - 1) : all, rest = all.filter(e => !shown.includes(e))
  let level = num(s.dealer_earnings)
  const steps = [{ label: 'Dealer margin', from: 0, to: level, value: level, kind: 'start' }]
  ;[...shown, ...(rest.length ? [{ category: 'Other', amount: sum(rest, 'amount') }] : [])].forEach(e => {
    steps.push({ label: e.category, from: level, to: level - e.amount, value: -e.amount, kind: 'less' })
    level -= e.amount
  })
  steps.push({ label: netLabel(r).replace('Margin ', 'Left '), from: 0, to: level, value: level, kind: level < 0 ? 'loss' : 'end' })
  return steps
}

// Every book side by side for each week, so a slow or unbanked week is easy to find.
export function weekRows(r) {
  const within = (rows, key, from, to) => rows.filter(x => { const n = parseInt(x[key].slice(8), 10); return n >= from && n <= to })
  return weeks(r).map(w => {
    const [from, to = from] = w.label.split(/\D+/).map(Number)
    const add = (rows, dateKey, key) => sum(within(rows, dateKey, from, to), key)
    return {
      label: w.label, days: w.days, sxp: w.sxp, dxp: w.dxp, litres: w.total, perDay: w.perDay,
      pump: add(r.insights.daily, 'date', 'revenue'), margin: add(r.insights.daily, 'date', 'earnings'),
      sales: add(r.section2_sales_book, 'entry_date', 'total_sales_ghs'), credit: add(r.section4_credit_sales, 'sale_date', 'total_amount_ghs'),
      banked: add(r.section3_banking, 'entry_date', 'total_banked_ghs'), expenses: add(r.expenses_detail, 'expense_date', 'amount_ghs'),
    }
    // Money can be banked or spent in a week that sold nothing, and it still counts.
  }).filter(w => w.days || w.sales || w.credit || w.banked || w.expenses)
}

// ── Fuel ───────────────────────────────────────────────────────
export function rankedDays(r, n = 5) {
  const days = [...tradingDays(r)].sort((a, b) => b.litres - a.litres), take = Math.min(n, Math.floor(days.length / 2))
  const row = (d) => ({ date: d.date, label: dayShort(d.date), litres: d.litres, revenue: d.revenue, earnings: d.earnings, against: r.insights.avg_daily_litres > 0 ? (d.litres / r.insights.avg_daily_litres - 1) * 100 : 0 })
  return take < 1 ? null : { best: days.slice(0, take).map(row), slow: days.slice(-take).reverse().map(row) }
}

export function weekendSplit(r) {
  const days = tradingDays(r), end = days.filter(d => isWeekend(d.date)), mid = days.filter(d => !isWeekend(d.date))
  if (!end.length || !mid.length) return ''
  const a = sum(mid, 'litres') / mid.length, b = sum(end, 'litres') / end.length
  return `An average weekday sells ${litres(a)} and an average weekend day ${litres(b)}, ${percent(Math.abs(b / a - 1) * 100, 0)} ${b < a ? 'less' : 'more'}.`
}

// Each nozzle on its own: a tired or neglected one shows up here first.
export function nozzleRows(r) {
  const days = r.insights.daily, total = sum(days, 'litres')
  return r.insights.nozzles.filter(n => days.some(d => num(d.nozzles[n]) > 0)).map(key => {
    const [pump, fuel] = key.split('_'), worked = days.filter(d => num(d.nozzles[key]) > 0)
    const own = sum(days, d => d.nozzles[key]), best = worked.reduce((a, b) => (a && a.nozzles[key] >= b.nozzles[key] ? a : b), null)
    const same = sum(days, d => d[fuel.toLowerCase()])
    return { key, pump, fuel, litres: own, share: total > 0 ? (own / total) * 100 : 0, ofFuel: same > 0 ? (own / same) * 100 : 0, days: worked.length, perDay: own / worked.length, best: best.nozzles[key], bestDate: best.date }
  })
}

export const attendantRows = (r) => (r.insights.attendants || []).filter(a => a.litres > 0).map(a => ({
  ...a, perDay: a.days > 0 ? a.litres / a.days : 0, share: r.insights.avg_daily_litres > 0 ? (a.litres / r.section5_consolidated.total_litres) * 100 : 0,
}))

// What the pump price did, and the litres a day before and after it.
export function priceRows(r) {
  const list = [...(r.price_changes || [])].filter(p => p.date.startsWith(r.month)).sort((a, b) => a.date.localeCompare(b.date) || b.fuel_type.localeCompare(a.fuel_type))
  return list.map(p => {
    const key = p.fuel_type.toLowerCase(), same = list.filter(x => x.fuel_type === p.fuel_type)
    const at = same.indexOf(p), from = same[at - 1]?.date || '', to = same[at + 1]?.date || '9'
    const average = (rows) => (rows.length >= 3 ? sum(rows, key) / rows.length : null)
    const days = tradingDays(r)
    return {
      date: p.date, fuel: p.fuel_type, before: num(p.previous_price), price: num(p.price), change: num(p.price) - num(p.previous_price),
      litresBefore: average(days.filter(d => d.date >= from && d.date < p.date)), litresAfter: average(days.filter(d => d.date >= p.date && d.date < to)),
    }
  })
}
export const averagePrice = (r, fuel) => { const f = r.fuel_revenue_split[fuel.toLowerCase()]; return f.litres > 0 ? f.revenue / f.litres : 0 }

export const salesTrend = (r) => {
  const all = r.revenue_trend || [], from = Math.max(all.findIndex(t => t.days > 0), 0)
  return all.slice(from).map(t => ({ month: t.month, days: num(t.days), sxp: num(t.sxp), dxp: num(t.dxp), litres: num(t.sxp_litres) + num(t.dxp_litres), total: num(t.sxp) + num(t.dxp), margin: (num(t.sxp_litres) + num(t.dxp_litres)) * r.dealer_margin_per_litre }))
}

// ── Stock ──────────────────────────────────────────────────────
export function tankFacts(r) {
  return r.insights.tanks.filter(t => t.levels.length).map(t => {
    const key = t.fuel_type.toLowerCase(), days = tradingDays(r).filter(d => d[key] > 0)
    const perDay = days.length ? sum(days, key) / days.length : 0, closing = t.levels.at(-1).level, cap = num(t.capacity) || 1
    // With days of entries missing, the last dip no longer says what is in the tank.
    const dipped = t.levels.at(-1).date, stale = !!behind(r)
    const off = t.levels.filter(l => Math.abs(l.variance) > DIP_TOLERANCE), worst = t.levels.reduce((a, b) => (Math.abs(b.variance) > Math.abs(a.variance) ? b : a))
    return {
      ...t, name: FUEL[t.fuel_type], dipped, stale, closing, fill: Math.min(closing / cap, 1), low: Math.min(num(t.lowest.level) / cap, 1), perDay, cover: perDay > 0 ? closing / perDay : null,
      rows: [
        ['Last dip', litres(closing), `${percent((closing / cap) * 100, 0)} of ${litres(cap)}${stale ? `, at the end of ${dayMonth(dipped)}` : ''}`],
        ['Enough for', perDay > 0 ? `${money(closing / perDay, 1)} days` : 'n/a', `at ${litres(perDay)} a day${stale ? `, counted from ${dayMonth(dipped)}` : ''}`],
        ['Lowest', litres(t.lowest.level), dayMonth(t.lowest.date)],
        ['Deliveries', String(t.deliveries), t.deliveries ? `${litres(t.delivered_litres / t.deliveries)} each on average` : 'none this month'],
        ['Short on delivery', litres(t.shortage_litres, 2), t.waybill_litres > 0 ? `${percent((t.shortage_litres / t.waybill_litres) * 100, 2)} of the waybills` : ''],
        ['Dips to look at', String(off.length), off.length ? `more than ${DIP_TOLERANCE} L out, worst ${signed(worst.variance, 0)} L on ${dayMonth(worst.date)}` : `all within ${DIP_TOLERANCE} L`],
      ],
    }
  })
}

export function deliveryStats(r) {
  const list = r.deliveries_detail || []
  const rows = list.map(d => ({ ...d, tank: TANK[d.tank_id] || d.tank_id || '', short: num(d.shortage_litres), worth: Math.max(num(d.shortage_litres), 0) * averagePrice(r, d.fuel_type || 'DXP') }))
  const short = rows.filter(d => d.short > 0.005).sort((a, b) => b.short - a.short)
  return { count: list.length, received: sum(list, 'actual_litres'), expected: sum(list, 'expected_litres'), short: sum(short, 'short'), worth: sum(short, 'worth'), list: short }
}

// ── Credit ─────────────────────────────────────────────────────
export const paymentRows = (r) => (r.creditor_payments || []).map(p => ({ date: p.payment_date, name: p.name, amount: num(p.amount_ghs), method: p.payment_method || '', reference: p.reference || '' }))

// ── Money ──────────────────────────────────────────────────────
const otherIncome = (r) => sum(r.insights.channels.filter(c => c.key === 'lubricant_ghs' || c.key === 'genset_ghs'), 'amount')

// Both months as an average trading day when one of them is missing days.
const changeFrom = (r, now, before) => {
  if (before === null || r.comparison?.too_early) return { text: 'n/a', by: 0 }
  if (!before) return { text: 'new', by: 0 }
  const c = r.comparison, scale = c?.basis === 'per_day' ? c.previous_days / c.current_days : 1
  const p = ((now * scale) / before - 1) * 100
  return Math.abs(p) < 0.5 ? { text: 'Same', by: 0 } : { text: `${p > 0 ? 'Up' : 'Down'} ${percent(Math.abs(p), 0)}`, by: p }
}
export const changeHeading = (r) => (r.comparison?.basis === 'per_day' ? 'Change a day' : 'Change')

export function channelRows(r) {
  const before = r.previous_month?.channels, rows = r.section2_sales_book, total = sum(r.insights.channels, 'amount')
  return r.insights.channels.map(c => {
    const last = before?.length ? num(before.find(b => b.key === c.key)?.amount) : null
    const used = rows.filter(s => num(s[c.key]) > 0), best = used.reduce((a, b) => (a && num(a[c.key]) >= num(b[c.key]) ? a : b), null)
    return {
      label: c.label, amount: c.amount, share: total > 0 ? (c.amount / total) * 100 : 0, days: used.length, perDay: used.length ? c.amount / used.length : 0,
      best: num(best?.[c.key]), bestDate: best?.entry_date, before: last, change: changeFrom(r, c.amount, last),
    }
  })
}

export function bankingStats(r) {
  const rows = r.section3_banking.filter(b => num(b.total_banked_ghs) > 0), dates = new Set(rows.map(b => b.entry_date))
  const best = rows.reduce((a, b) => (a && num(a.total_banked_ghs) >= num(b.total_banked_ghs) ? a : b), null), total = sum(rows, 'total_banked_ghs')
  const last = r.is_current_month ? r.insights.daily.at(-1)?.date : monthRange(r.month).end
  const missed = daySlots(r).filter(d => !dates.has(d) && d <= last)
  const slips = (key, list) => sum(rows, b => b[list]?.length || (num(b[key]) > 0 ? 1 : 0))
  const where = [
    ['NIB', sum(rows, 'nib_ghs'), slips('nib_ghs', 'nib_deposits')], ['UMB and MoMo', sum(rows, 'umb_momo_ghs'), slips('umb_momo_ghs', 'umb_deposits')],
    ['GoCard', sum(rows, 'gocard_ghs'), slips('gocard_ghs')], ['Coupons', sum(rows, b => num(b.coupons_50_ghs) + num(b.coupons_100_ghs)), null],
  ].filter(([, v]) => v > 0).map(([label, amount, count]) => ({ label, amount, count, share: total > 0 ? (amount / total) * 100 : 0 }))
  return {
    days: rows.length, perDay: rows.length ? total / rows.length : 0, missed, missedWeekdays: missed.filter(d => !isWeekend(d)), where, total,
    text: !rows.length ? 'Nothing was banked.' : `Money was banked on ${plural(rows.length, 'day')}, ${ghs(total / rows.length, 0)} each time on average. The biggest day was ${dayMonth(best.entry_date)} with ${ghs(best.total_banked_ghs, 0)}.${missed.length ? ` Nothing was banked on ${plural(missed.length, 'day')}${missed.length <= 10 ? `: ${missed.map(dayMonth).join(', ')}` : ''}.` : ''}`,
  }
}

export function expenseRows(r) {
  const before = r.previous_month?.expenses, margin = num(r.section5_consolidated.dealer_earnings), total = sum(r.insights.expenses, 'amount')
  // A month still running has not met its monthly bills yet, so it is not set against a full one.
  const last = (e) => (before?.length ? num(before.find(b => b.category === e.category)?.amount) : null)
  return r.insights.expenses.map(e => ({
    label: e.category, amount: e.amount, count: r.expenses_detail.filter(x => x.category === e.category).length, share: total > 0 ? (e.amount / total) * 100 : 0,
    ofMargin: margin > 0 ? (e.amount / margin) * 100 : null, before: last(e), change: changeFrom(r, e.amount, r.is_current_month ? null : last(e)),
  }))
}
export const expenseNote = (r) => {
  const s = r.section5_consolidated, big = [...r.expenses_detail].sort((a, b) => num(b.amount_ghs) - num(a.amount_ghs))[0]
  if (!big) return ''
  return `${s.total_litres > 0 ? `Expenses took GHS ${money(num(s.total_expenses) / s.total_litres, 3)} of the GHS ${money(r.dealer_margin_per_litre)} earned on each litre. ` : ''}The biggest was ${ghs(big.amount_ghs, 0)} on ${dayMonth(big.expense_date)} (${big.description || big.category}).`
}

// ── Checks ─────────────────────────────────────────────────────
// Which books were filled in on which day. Banking is left out: not every day has a deposit.
export function recordGrid(r) {
  const dates = daySlots(r), late = behind(r)
  if (late) { if (dates.at(-1) === late.from) dates.pop(); for (let d = late.from; d <= late.to; d = addDays(d, 1)) dates.push(d) }
  const row = (label, rows, key, want = 1) => {
    const n = {}
    rows.forEach(x => { n[x[key]] = (n[x[key]] || 0) + 1 })
    const days = dates.map(d => (n[d] >= want ? 'full' : n[d] ? 'part' : 'none'))
    return { label, days, kept: days.filter(d => d === 'full').length, missing: dates.filter((d, i) => days[i] !== 'full') }
  }
  const pumps = r.insights.nozzles.length
  return { dates, rows: [
    row('Meter book', [...new Set(r.section1_fuel_sales.map(x => `${x.reading_date} ${x.pump_id}${x.fuel_type}`))].map(k => ({ d: k.slice(0, 10) })), 'd', pumps),
    row('Sales book', r.section2_sales_book, 'entry_date'),
    row('Tank dips', r.section6_stock_movement, 'stock_date', 2),
  ] }
}
export const recordNote = (r) => {
  const { rows, dates } = recordGrid(r), short = rows.filter(x => x.missing.length)
  if (!dates.length) return ''
  const late = behind(r)
  if (late && short.length === 3 && short.every(x => x.missing.length === late.count)) return `Nothing is entered for ${spanOf(late.from, late.to)}, ${plural(late.count, 'day')}.`
  if (!short.length) return `All three books were filled in on all ${dates.length} days.`
  return short.map(x => `${x.label}: ${plural(x.missing.length, 'day')} not complete${x.missing.length <= 6 ? ` (${x.missing.map(dayMonth).join(', ')})` : ''}.`).join(' ')
}

export const salesNet = (r) => {
  const all = r.section2_sales_book.map(s => num(s.variance_ghs)), over = all.filter(v => v > SALES_TOLERANCE), short = all.filter(v => v < -SALES_TOLERANCE)
  if (!over.length && !short.length) return ''
  const parts = [over.length && `over on ${plural(over.length, 'day')} by ${ghs(sum(over, v => v))}`, short.length && `short on ${plural(short.length, 'day')} by ${ghs(Math.abs(sum(short, v => v)))}`].filter(Boolean).join(', ')
  return `${parts[0].toUpperCase()}${parts.slice(1)}.`
}
