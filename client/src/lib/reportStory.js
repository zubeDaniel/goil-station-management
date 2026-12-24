// The five questions the PDF report answers, worked out from the same report the page shows.
// report.js and reportDetail.js hold the sums; this puts them in the order an owner asks.
import { addDays, dayMonth, dayYear, monthName } from './dates'
import { ghs, litres, money, num, percent, SALES_TOLERANCE, signed, sum } from './format'
import * as R from './report'
import * as D from './reportDetail'

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const and = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`)
const word = (m) => monthName(m).split(' ')[0]
export const LOW_DAYS = 3 // Home turns red at the same point
export const HIGH_CREDIT = 80 // per cent of a limit; the server warns from here too
export const BIG_DEBT = 7 // days of sales owed with no limit set, and it is a risk

// Running steps: each one starts where the last one ended.
export function stepsOf(list) {
  let level = 0
  return list.map(s => {
    const whole = ['start', 'total', 'end', 'loss'].includes(s.kind), from = whole ? 0 : level, to = whole ? s.value : level + s.value
    level = to
    return { ...s, from, to }
  })
}

// ── 1 Did we make money, and what changed it? ──────────────────
// Last month's margin after expenses, step by step to this month's. A month that is still
// running, or missing days, is set against last month as an average trading day.
export function marginBridge(now, before, { perDay, names }) {
  if (!before || !(before.days > 0) || !(now.days > 0) || !(before.litres > 0) || !(now.litres > 0)) return null
  const scale = (m) => (perDay ? { days: 1, litres: m.litres / m.days, margin: m.margin / m.days, expenses: m.expenses / m.days } : m)
  const a = scale(before), b = scale(now), perA = a.litres / a.days, perB = b.litres / b.days, rateA = a.margin / a.litres, rateB = b.margin / b.litres
  const parts = [
    { key: 'days', label: b.days >= a.days ? 'More trading days' : 'Fewer trading days', value: (b.days - a.days) * perA * rateA },
    { key: 'litres', label: perB >= perA ? 'More litres a day' : 'Fewer litres a day', value: b.days * (perB - perA) * rateA },
    { key: 'rate', label: 'Margin a litre', value: b.litres * (rateB - rateA) },
    { key: 'expenses', label: b.expenses <= a.expenses ? 'Lower expenses' : 'Higher expenses', value: a.expenses - b.expenses },
  ].filter(s => Math.abs(s.value) >= 0.5).map(s => ({ ...s, show: signed(s.value, 0), kind: s.value > 0 ? 'up' : 'down' }))
  const from = a.margin - a.expenses, to = b.margin - b.expenses, biggest = [...parts].sort((x, y) => Math.abs(y.value) - Math.abs(x.value))[0]
  return { perDay, from, to, change: to - from, biggest, steps: stepsOf([{ label: names[0], value: from, kind: from < 0 ? 'loss' : 'start' }, ...parts, { label: names[1], value: to, kind: to < 0 ? 'loss' : 'end' }]) }
}
export function monthBridge(r) {
  const c = r.comparison, s = r.section5_consolidated, q = r.previous_month?.section5_consolidated
  if (!c?.available || !q) return null
  // With expenses missing from either month, only what was earned can be compared.
  const spent = num(s.total_expenses) > 0 && num(q.total_expenses) > 0
  const of = (x, days) => ({ days, litres: num(x.total_litres), margin: num(x.dealer_earnings), expenses: spent ? num(x.total_expenses) : 0 })
  const bridge = marginBridge(of(s, c.current_days), of(q, c.previous_days), { perDay: c.basis === 'per_day', names: [word(r.previous_month.month), word(r.month)] })
  return bridge && { ...bridge, earned: !spent }
}
export const bridgeAnswer = (b, before) => {
  const was = b.earned ? 'earned' : 'left'
  if (Math.abs(b.change) < 1) return `The same was ${was} as in ${before}.`
  const why = { days: 'the number of trading days', litres: 'the litres sold a day', rate: 'the margin on each litre', expenses: 'the expenses' }[b.biggest.key]
  return `${ghs(Math.abs(b.change), 0)} ${b.change > 0 ? 'more' : 'less'} was ${was}${b.perDay ? ' each trading day' : ''} than in ${before}, mostly because of ${why}.`
}

// ── 2 Did all the money reach the bank? ────────────────────────
// From the pumps to the bank, one step at a time.
export function moneyTrail({ pump, other, total, credit, paid, banked }) {
  const expected = total - credit + paid, between = total - pump - other
  return {
    expected, between, gap: expected - banked,
    steps: stepsOf([
      { label: 'Pump sales', value: pump, kind: 'start', note: 'Meters times pump price, less fuel returned to the tank' },
      ...(other > 0.5 ? [{ label: 'Lubricant and genset', value: other, kind: 'add', note: 'Sales book' }] : []),
      ...(Math.abs(between) > 0.5 ? [{ label: 'Sales book difference', value: between, kind: between > 0 ? 'add' : 'less', note: 'Sales book against the meters' }] : []),
      { label: 'Total sales', value: total, kind: 'total', note: 'Sales book, all channels' },
      ...(credit > 0.5 ? [{ label: 'Sold on credit', value: -credit, kind: 'less', note: 'Not paid for yet, so nothing to bank' }] : []),
      ...(paid > 0.5 ? [{ label: 'Creditors paid', value: paid, kind: 'add', note: 'Received in the period' }] : []),
      { label: 'Should be banked', value: expected, kind: 'total', note: '' },
      { label: 'Banked', value: banked, kind: 'end', note: 'All deposits' },
    ]),
  }
}
export function monthMoney(r) {
  const b = r.section12_banking_health
  if (!b?.available) return null
  const other = sum(r.insights.channels.filter(c => c.key === 'lubricant_ghs' || c.key === 'genset_ghs'), 'amount')
  return { ...moneyTrail({ pump: num(r.fuel_revenue_split.total.revenue), other, total: num(b.gross_sales), credit: num(b.merka_credit), paid: num(b.merka_payments), banked: num(b.total_banked) }), oneDay: num(b.threshold_ghs), late: b.flagged_windows }
}
// The margin, the expenses and what they left, in a sentence for the top of a report.
export const marginLine = (margin, spent, left) => (spent <= 0 ? `The dealer margin was ${ghs(margin, 0)}. No expenses are entered.`
  : left < 0 ? `The dealer margin was ${ghs(margin, 0)} and expenses were ${ghs(spent, 0)}, a loss of ${ghs(-left, 0)}.`
  : `The dealer margin was ${ghs(margin, 0)}, and ${ghs(left, 0)} of it was left after expenses of ${ghs(spent, 0)}.`)
// The last sales of one month are banked early in the next, so a day too much is normal.
// More than two days too much means something was left out of the books.
export const overBanked = (t) => t.oneDay > 0 && -t.gap > 2 * t.oneDay
export const moneyAnswer = (t, open) => {
  const share = t.expected > 0 ? percent(((t.expected - t.gap) / t.expected) * 100) : null
  if (Math.abs(t.gap) < 1) return 'Yes. Every cedi that should have been banked was banked.'
  if (overBanked(t)) return `Yes, but ${ghs(-t.gap, 0)} more than the books explain. Some sales or payments may not be entered.`
  if (t.gap < 0) return `Yes, and ${ghs(-t.gap, 0)} more than the sales explain.`
  return `${share === '0.0%' ? 'None of it yet' : share === '100.0%' ? 'Almost all of it did' : `${share} of it did`}. ${ghs(t.gap, 0)} had not been banked${open ? ', part of it from the latest sales' : ''}.`
}

// ── 3 Is all the fuel accounted for? ───────────────────────────
export function fuelTrail(t) {
  const left = num(t.opening) + num(t.received) - num(t.sold)
  return { left, gap: num(t.closing) - left, steps: stepsOf([
    { label: 'Opening stock', value: num(t.opening), kind: 'start' }, { label: 'Delivered', value: num(t.received), kind: 'add' }, { label: 'Sold through the meters', value: -num(t.sold), kind: 'less' },
    { label: 'Should be left', value: left, kind: 'total' }, { label: 'Last dip', value: num(t.closing), kind: 'end' },
  ]) }
}
export const fuelAnswer = (left, limit, review) => (Math.abs(left) < 1 ? 'Yes. The dips agree with the meters and the deliveries.'
  : `${litres(Math.abs(left))} ${left < 0 ? 'is missing' : 'is extra'} without an explanation, ${review ? 'more than' : 'within'} the ${litres(limit)} allowed.`)

// ── 4 What drives sales? ───────────────────────────────────────
// Average litres of each nozzle on each day of the week, over the days it had a reading.
export function nozzleWeek(r) {
  if (!r.insights.weekday.enough) return null
  const order = [1, 2, 3, 4, 5, 6, 0], days = r.insights.daily.filter(d => d.litres > 0), dow = (d) => new Date(`${d.date}T00:00:00Z`).getUTCDay()
  return r.insights.nozzles.filter(n => days.some(d => num(d.nozzles[n]) > 0)).map(n => {
    const [pump, fuel] = n.split('_')
    return { label: `${pump} ${R.FUEL[fuel]}`, values: order.map(w => { const own = days.filter(d => dow(d) === w && d.nozzles[n] !== undefined); return own.length ? sum(own, d => d.nozzles[n]) / own.length : 0 }) }
  })
}
export const weekdayAnswer = (rows) => {
  const list = rows.filter(d => d.days > 0).sort((a, b) => b.avg_litres - a.avg_litres), top = list[0], low = list.at(-1)
  return `${top.weekday}s sell the most, ${litres(top.avg_litres)} on average. ${low.weekday}s sell the least, ${litres(low.avg_litres)}.`
}

// ── 5 What could go wrong next? ────────────────────────────────
// Whoever is furthest past the limit comes first.
export const closeToLimit = (r) => (r.section11_creditor_exposure?.creditors || []).filter(c => c.utilisation_pct >= HIGH_CREDIT).sort((a, b) => b.utilisation_pct - a.utilisation_pct)
// Owing a week of sales or more, with no limit to warn anyone.
export const bigDebts = (list, dayOfSales) => (dayOfSales > 0 ? list.filter(c => !(c.limit > 0) && num(c.owes) >= BIG_DEBT * dayOfSales).map(c => ({ ...c, days: Math.round(c.owes / dayOfSales) })).sort((a, b) => b.owes - a.owes) : [])
const monthDebts = (r) => bigDebts((r.section11_creditor_exposure?.creditors || []).map(c => ({ id: c.creditor_id, name: c.name, limit: num(c.credit_limit), owes: num(c.closing_balance) })), num(r.fuel_revenue_split.per_day.combined_revenue))
export const debtRisk = (c) => `${c.name} owes ${ghs(c.owes, 0)} with no credit limit`
export const debtAction = (c) => [1, `Agree a payment plan and a credit limit with ${c.name}.`, `Owes ${ghs(c.owes, 0)}, about ${c.days} days of sales, and has no limit.`, '5']
export function monthRisks(r) {
  const out = [], tanks = D.tankFacts(r), certs = R.certificates(r), late = R.behind(r)
  if (late) out.push(`the books are ${late.count} days behind (${R.spanOf(late.from, late.to)})`)
  monthDebts(r).forEach(c => out.push(debtRisk(c)))
  if (r.is_current_month && !late) tanks.filter(t => t.cover !== null && t.cover < LOW_DAYS).forEach(t => out.push(`${t.name} may run out in about ${money(t.cover, 1)} days`))
  closeToLimit(r).forEach(c => out.push(`${c.name} has used ${percent(c.utilisation_pct, 0)} of the credit limit`))
  certs.forEach(c => out.push(`the ${c.certificate_name.toLowerCase()} ${c.days_left < 0 ? 'has expired' : `runs out on ${dayYear(c.expiry_date)}`}`))
  return out
}
const start = (t) => t[0].toUpperCase() + t.slice(1)
// The first answer when no expenses are entered: what was earned is known, what was left is not.
export const earnedAnswer = (margin) => `${ghs(margin, 0)} of margin was earned. No expenses are entered, so what was left is not known.`
export const riskAnswer = (risks) => (!risks.length ? 'Nothing in the books points to trouble ahead.' : `${start(and(risks.slice(0, 2)))}${risks.length > 2 ? `, and ${risks.length - 2} more to watch` : ''}.`)

// The five answers on the first page. tone: good, warn or info.
export function monthAnswers(r) {
  const s = r.section5_consolidated, net = num(s.net_dealer_profit), bridge = monthBridge(r), t = monthMoney(r), fix = R.reconciliation(r), v = r.section10_variance_reconciliation, risks = monthRisks(r)
  const off = D.tankFacts(r).flatMap(x => x.levels).filter(l => Math.abs(l.variance) > R.DIP_TOLERANCE).length
  const early = r.comparison?.too_early, spent = num(s.total_expenses) > 0, few = early && `Only ${plural(r.insights.trading_days, 'day')} ${r.insights.trading_days === 1 ? 'is' : 'are'} entered`
  return [
    { ask: 'Did we make money, and what changed it?', tone: net <= 0 || (bridge && bridge.change <= -1) ? 'warn' : spent ? 'good' : 'info', say: `${net > 0 && !spent ? earnedAnswer(num(s.dealer_earnings)) : net >= 0 ? `${net > 0 ? 'Yes' : 'No'}. ${ghs(net, 0)} was left after expenses.` : `No. Expenses were ${ghs(-net, 0)} more than the margin.`}${bridge ? ` ${bridgeAnswer(bridge, word(r.previous_month.month))}` : early ? ` ${few}, too few to compare with ${word(r.previous_month.month)}.` : ''}` },
    { ask: 'Did all the money reach the bank?', tone: !t || early ? 'info' : t.late.length || t.gap > t.oneDay || overBanked(t) ? 'warn' : 'good', say: t ? early ? `Too early to say. ${ghs(t.expected - t.gap, 0)} was banked, but part of it may be the last sales of ${word(r.previous_month.month)}.` : moneyAnswer(t, r.is_current_month) : 'Nothing is entered in the sales book or the bank book.' },
    { ask: 'Is all the fuel accounted for?', tone: !fix ? 'info' : fix.review || off ? 'warn' : 'good', say: fix ? `${fuelAnswer(fix.unexplained[2], v.tolerance_litres, fix.review)}${off ? ` ${plural(off, 'dip was', 'dips were')} more than ${R.DIP_TOLERANCE} L out.` : ''}` : 'No tank dips are entered.' },
    { ask: 'What drives sales?', tone: 'info', say: r.insights.weekday.enough ? weekdayAnswer(r.insights.weekday.rows) : D.takeaway(r, 'fuel') },
    { ask: 'What could go wrong next?', tone: risks.length ? 'warn' : 'good', say: riskAnswer(risks) },
  ]
}

// What to do about it, most urgent first. level: 1 high, 2 medium, 3 low.
export function monthActions(r) {
  const out = [], add = (level, what, why, see) => out.push({ level, what, why, see })
  const tanks = D.tankFacts(r), fix = R.reconciliation(r), close = closeToLimit(r), got = D.deliveryStats(r), all = R.checks(r), last = r.insights.daily.at(-1)?.date, late = R.behind(r), debts = monthDebts(r), t = monthMoney(r)
  if (late) add(1, `Enter the books for ${R.spanOf(late.from, late.to)}.`, `${plural(late.count, 'day')} without meters, sales or dips, so every total here is too low.`, '5')
  D.recordGrid(r).rows.forEach(b => {
    const gone = b.missing.filter(d => !late || d < late.from)
    if (gone.length) add(1, `Complete the ${b.label.toLowerCase()} for ${and(gone.slice(0, 4).map(dayMonth))}${gone.length > 4 ? ' first' : ''}.`, `${plural(gone.length, 'day is', 'days are')} not complete, so ${b.label === 'Tank dips' ? 'the stock cannot be checked in full' : 'the totals are too low'}. Sales of ${dayMonth(gone[0])} are entered under ${dayMonth(addDays(gone[0], 1))}.`, '5')
  })
  debts.forEach(c => add(...debtAction(c)))
  if (r.is_current_month && !late) tanks.filter(t => t.cover !== null && t.cover < LOW_DAYS).forEach(t => add(1, `Order ${t.name} for ${t.label}.`, `${litres(t.closing)} left, about ${money(t.cover, 1)} days of sales.`, '5'))
  tanks.forEach(t => {
    const off = t.levels.filter(l => Math.abs(l.variance) > R.DIP_TOLERANCE)
    if (!off.length) return
    const w = off.reduce((a, c) => (Math.abs(c.variance) > Math.abs(a.variance) ? c : a))
    add(1, `Dip ${t.label} again and check the ${t.name} readings for ${and([...off.slice(0, 3).map(l => dayMonth(l.date)), ...(off.length > 3 ? [plural(off.length - 3, 'more day')] : [])])}.`, `${litres(Math.abs(w.variance))} ${w.variance < 0 ? 'short' : 'over'} on ${dayMonth(w.date)}. The limit is ${R.DIP_TOLERANCE} L.`, '3')
  })
  if (fix?.review) add(1, 'Find the cause of the stock difference.', fix.text, '3')
  close.forEach(c => add(1, `Agree a payment date with ${c.name} before giving more fuel on credit.`, `Owes ${ghs(c.closing_balance, 0)}, ${percent(c.utilisation_pct, 0)} of the ${ghs(c.credit_limit, 0)} limit.`, '5'))
  R.certificates(r).forEach(c => add(c.days_left <= 30 ? 1 : 2, `Renew the ${c.certificate_name.toLowerCase()}.`, `Expires on ${dayYear(c.expiry_date)}. ${c.status}.`, '5'))
  all.filter(c => c.tone === 'bad').forEach(c => add(1, `Correct the meter book: ${c.title}.`, c.text, '5'))
  const gaps = r.insights.sales_gaps
  if (gaps.length) add(2, `Go through the sales book for ${and(gaps.slice(0, 4).map(g => dayMonth(g.date)))}${gaps.length > 4 ? ' first' : ''}.`, `The sales book and the meters are more than ${ghs(SALES_TOLERANCE, 0)} apart on ${plural(gaps.length, 'day')}.`, '2')
  if (t && !r.comparison?.too_early && overBanked(t)) add(2, `Find what the extra ${ghs(-t.gap, 0)} in the bank was for.`, 'Enter the sales or the creditor payments that are missing from the books.', '2')
  if (r.insights.daily.length && !(num(r.section5_consolidated.total_expenses) > 0) && !r.comparison?.too_early) add(2, `Enter the expenses for ${word(r.month)}.`, 'None are entered, so nobody can see what was really left.', '1')
  const unbanked = D.bankingStats(r).missedWeekdays.filter(d => !r.is_current_month || d < last)
  if (unbanked.length) add(2, `Bank the takings, or enter the deposit, for ${and(unbanked.slice(0, 4).map(dayMonth))}${unbanked.length > 4 ? ' first' : ''}.`, `No deposit is entered for ${plural(unbanked.length, 'working day')}.`, '2')
  if (got.list.length) add(2, 'Take up the short delivery with the supplier.', `${litres(got.short)} below the waybill, worth about ${ghs(got.worth, 0)}.`, '3')
  const missing = (r.section11_creditor_exposure?.creditors || []).filter(c => c.limit_missing && !debts.some(d => d.id === c.creditor_id))
  if (missing.length) add(2, `Set a credit limit for ${missing.length > 4 ? `${missing.slice(0, 3).map(c => c.name).join(', ')} and ${missing.length - 3} more` : and(missing.map(c => c.name))}.`, 'Without one there is no warning when they owe too much.', '5')
  const growing = (r.section11_creditor_exposure?.creditors || []).filter(c => c.direction === 'growing' && !close.includes(c) && !debts.some(d => d.id === c.creditor_id))
  if (growing.length) add(3, `Set payment dates with ${growing.length > 4 ? `${growing.slice(0, 3).map(c => c.name).join(', ')} and ${growing.length - 3} more` : and(growing.map(c => c.name))}.`, 'They took more on credit than they paid back.', '5')
  return out.sort((a, b) => a.level - b.level)
}

// The limits the station works to, and how the month did against each.
export function monthLimits(r) {
  const fix = R.reconciliation(r), books = D.recordGrid(r), certs = R.certificates(r), late = r.section12_banking_health?.flagged_windows || []
  const biggest = (list, key) => list.reduce((a, c) => (!a || Math.abs(c[key]) > Math.abs(a[key]) ? c : a), null)
  const worst = biggest(D.tankFacts(r).flatMap(t => t.levels.map(l => ({ ...l, tank: t.label }))), 'variance'), far = biggest(R.salesDifference(r), 'value')
  const top = (r.section11_creditor_exposure?.creditors || []).filter(c => c.credit_limit > 0 && c.utilisation_pct !== null).sort((a, c) => c.utilisation_pct - a.utilisation_pct)[0]
  const kept = sum(books.rows, 'kept'), due = books.rows.length * books.dates.length
  const owe = (r.section11_creditor_exposure?.creditors || []).filter(c => num(c.closing_balance) > 0.5), open = owe.filter(c => !(c.credit_limit > 0)).length
  const line = (label, result, limit, good, yes = 'Within limit', no = 'Over limit') => ({ label, result, limit, good, word: good ? yes : no })
  return [
    fix && line('Stock difference with no explanation', litres(Math.abs(fix.unexplained[2])), litres(r.section10_variance_reconciliation.tolerance_litres), !fix.review),
    worst && line(`Largest dip difference in a day (${worst.tank})`, litres(Math.abs(worst.variance)), `${R.DIP_TOLERANCE} L`, Math.abs(worst.variance) <= R.DIP_TOLERANCE),
    far && line('Largest gap, sales book and meters', ghs(Math.abs(far.value), 0), ghs(SALES_TOLERANCE, 0), Math.abs(far.value) <= SALES_TOLERANCE),
    r.section12_banking_health?.available && line('Banking more than a day behind', late.length ? plural(Math.max(...late.map(w => w.days)), 'day') : 'Up to 2 days', '2 days running', !late.length),
    top && line(`Highest use of a credit limit (${top.name})`, percent(top.utilisation_pct, 0), `${HIGH_CREDIT}%`, top.utilisation_pct < HIGH_CREDIT, 'Within limit', top.utilisation_pct < 100 ? 'Near limit' : 'Over limit'),
    owe.length > 0 && line('Creditors who owe with no credit limit', String(open), '0', !open, 'All have one', 'Set a limit'),
    due > 0 && line('Books filled in', percent(Math.floor((kept / due) * 100), 0), '100%', kept === due, 'Complete', 'Days missing'),
    r.section14_compliance_expiry && line(`Certificates that run out within ${r.section14_compliance_expiry.horizon_days} days`, String(certs.length), '0', !certs.length, 'In date', 'Renewal due'),
  ].filter(Boolean)
}
