// The year, worked out from the monthly reports the server sends side by side. The Reports
// page and the annual PDF both read this, so they always show the same figures.
import { addDays, dayYear, monthName, monthRange, monthShort } from './dates'
import { ghs, litres, num, percent, sum } from './format'
import { bigDebts, bridgeAnswer, debtAction, debtRisk, earnedAnswer, fuelAnswer, fuelTrail, HIGH_CREDIT, marginBridge, marginLine, moneyAnswer, moneyTrail, overBanked, riskAnswer, stepsOf } from './reportStory'
import { spanOf, TONE } from './report'

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const and = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`)
export const word = (m) => monthName(m).split(' ')[0]
const KEYS = ['total_litres', 'total_sxp_litres', 'total_dxp_litres', 'total_revenue', 'dealer_earnings', 'total_expenses', 'net_dealer_profit', 'total_banked', 'total_credit']
const totalOf = (list) => Object.fromEntries(KEYS.map(k => [k, sum(list, m => m.totals[k])]))
// Adds up one list from every month, such as expenses by category, largest first.
const addUp = (months, list, name, fields) => {
  const map = new Map()
  months.forEach(m => m[list].forEach(x => { const t = map.get(x[name]) || { ...x, ...Object.fromEntries(fields.map(f => [f, 0])), months: 0 }; fields.forEach(f => { t[f] += num(x[f]) }); t.months++; map.set(x[name], t) }))
  return [...map.values()].sort((a, b) => b[fields[0]] - a[fields[0]])
}
const extreme = (rows, key, sign) => rows.reduce((a, b) => (a && a[key] * sign >= b[key] * sign ? a : b), null)

export function yearFigures(y) {
  const months = y.months.filter(m => m.has_data).map(m => ({
    ...m, label: monthShort(m.month), litres: num(m.totals.total_litres), margin: num(m.totals.dealer_earnings), spent: num(m.totals.total_expenses), left: num(m.totals.net_dealer_profit), perDay: m.days ? num(m.totals.total_litres) / m.days : 0,
  }))
  if (!months.length) return { year: y.year, months, empty: true }
  const first = months[0], last = months.at(-1), t = totalOf(months), days = sum(months, 'days')
  const inside = y.months.filter(m => !m.has_data && m.month > first.month && m.month < last.month).map(m => m.month)
  const upTo = last.is_current_month ? last.daily.at(-1)?.date || `${last.month}-01` : monthRange(last.month).end
  const whole = y.closed && months.length === 12
  // A running or part month sells less only because it has fewer days, so it never counts as the slowest.
  const full = months.filter(m => !m.is_current_month && m.days >= m.days_in_month - 5)
  const ranked = full.length > 1 ? full : months
  const stock = months.filter(m => m.stock.recorded), banking = months.filter(m => m.banking), checked = months.filter(m => m.stock_check)
  const deliveries = Object.fromEntries(['count', 'waybill', 'received', 'short'].map(k => [k, sum(months, m => m.deliveries[k])]))
  const creditors = addUp(months, 'creditors', 'id', ['credit', 'payments']).map(c => {
    const own = months.map(m => m.creditors.find(x => x.id === c.id)).filter(Boolean), end = own.at(-1)
    return { ...c, opening: own[0].opening, closing: end.closing, limit: num(end.limit), used: num(end.limit) > 0 && end.closing !== null ? (end.closing / end.limit) * 100 : null }
  }).sort((a, b) => num(b.closing) - num(a.closing))
  const weekdays = first.weekdays.map((w, i) => { const n = sum(months, m => m.weekdays[i].days); return { weekday: w.weekday, days: n, avg_litres: n ? sum(months, m => m.weekdays[i].litres) / n : 0 } })
  const fuel = stock.length ? { opening: num(stock[0].stock.combined.opening), received: sum(stock, m => m.stock.combined.received), sold: sum(stock, m => m.stock.combined.sold), closing: num(stock.at(-1).stock.combined.closing) } : null
  const pump = { sxp: sum(months, m => m.pump_sales.sxp), dxp: sum(months, m => m.pump_sales.dxp), total: sum(months, m => m.pump_sales.total) }
  const channels = addUp(months, 'channels', 'key', ['amount'])
  const trail = banking.length ? moneyTrail({ pump: pump.total, other: sum(channels.filter(c => c.key === 'lubricant_ghs' || c.key === 'genset_ghs'), 'amount'), total: sum(banking, m => m.banking.sales), credit: sum(banking, m => m.banking.credit), paid: sum(banking, m => m.banking.payments), banked: sum(banking, m => m.banking.banked) }) : null
  const money = trail && { ...trail, oneDay: sum(banking, m => m.banking.one_day) / banking.length }
  const cashOf = (m) => num(m.channels.find(c => c.key === 'physical_cash_ghs')?.amount), late = last.days_behind || null
  return {
    late, full,
    // Months where the sales book has entries but no cash, though the station does take cash.
    noCash: months.some(m => cashOf(m) > 0) ? banking.filter(m => m.banking.sales > 0 && !cashOf(m)).map(m => m.month) : [],
    // Months with no expenses at all. The running month may simply not have had its bills yet.
    noSpend: months.filter(m => !(m.spent > 0) && !(m.is_current_month && m.days < 20)).map(m => m.month),
    debts: bigDebts(creditors.map(c => ({ id: c.id, name: c.name, limit: c.limit, owes: num(c.closing) })), days ? pump.total / days : 0),
    // The best earner, among months whose bills are all in.
    top: extreme(ranked, 'left', 1),
    year: y.year, prepared: y.generated_on, months, first, last, t, days, whole, upTo, inside,
    span: `${word(first.month)}${first === last ? '' : ` to ${word(last.month)}`} ${y.year}`,
    // Why this is not the whole year, or nothing at all.
    partly: whole ? '' : [
      !y.closed && last.is_current_month && `The year is not over. Figures run up to ${dayYear(upTo)}.`,
      !y.closed && !last.is_current_month && 'The last entries of the year may still be missing.',
      first.month > `${y.year}-01` && `The books start in ${word(first.month)}.`,
      y.closed && last.month < `${y.year}-12` && `Nothing is entered after ${word(last.month)}.`,
      inside.length && `Nothing is entered for ${and(inside.map(word))}.`,
    ].filter(Boolean).join(' '),
    perDay: days ? t.total_litres / days : 0,
    best: extreme(ranked, 'perDay', 1), slow: ranked.length > 1 ? extreme(ranked, 'perDay', -1) : null, ranked: [...ranked].sort((a, b) => b.perDay - a.perDay),
    // Said beside a best month when an unfinished one was left out of the contest.
    among: ranked.length < months.length ? ' of the finished months' : '',
    pump, channels, money, bankMonths: banking,
    expenses: addUp(months, 'expenses', 'category', ['amount']), pumps: addUp(months, 'pumps', 'pump_id', ['litres', 'sxp', 'dxp']), attendants: addUp(months, 'attendants', 'name', ['litres', 'sxp', 'dxp', 'days']),
    weekdays, fuel, checked, unexplained: sum(checked, m => m.stock_check.unexplained), allowed: sum(checked, m => m.stock_check.tolerance), reviewed: checked.filter(m => m.stock_check.needs_review), deliveries,
    creditors, prices: months.flatMap(m => m.prices || []).sort((a, b) => a.date.localeCompare(b.date) || b.fuel_type.localeCompare(a.fuel_type)),
    balances: months.map(m => ({ label: m.label, value: m.creditors.every(c => c.closing === null) ? null : sum(m.creditors, 'closing') })),
    certificates: (y.certificates?.items || []).map(c => ({ ...c, tone: TONE[c.severity] || 'info' })), certificatesChecked: !!y.certificates,
    versus: lastYear(y, months),
  }
}

// The months both years have, added up on each side.
function lastYear(y, months) {
  const pairs = months.map(m => ({ now: m, before: (y.last_year || []).find(b => b.month.slice(5) === m.month.slice(5)) })).filter(p => p.before && !p.now.is_current_month)
  if (!pairs.length) return null
  const now = totalOf(pairs.map(p => p.now)), before = totalOf(pairs.map(p => p.before)), was = String(y.year - 1)
  const row = (key, label, show, good) => {
    const change = before[key] > 0 ? (now[key] / before[key] - 1) * 100 : null, gap = now[key] - before[key]
    return { key, label, now: show(now[key]), before: show(before[key]), difference: `${gap >= 0 ? '+' : '−'}${show(Math.abs(gap))}`, change, tone: change === null || !good || Math.abs(change) < 0.05 ? '' : change * good > 0 ? 'is-up' : 'is-down' }
  }
  const spentBoth = now.total_expenses > 0 && before.total_expenses > 0
  const G = (v) => ghs(v, 0), L = (v) => litres(v), of = (t, days) => ({ days, litres: t.total_litres, margin: t.dealer_earnings, expenses: t.total_expenses })
  return {
    was, months: pairs, span: `${word(pairs[0].now.month)}${pairs.length > 1 ? ` to ${word(pairs.at(-1).now.month)}` : ''}`,
    rows: [row('total_litres', 'Litres sold', L, 1), row('total_revenue', 'Total sales', G, 1), row('dealer_earnings', 'Dealer margin', G, 1), ...(now.total_expenses > 0 || before.total_expenses > 0 ? [row('total_expenses', 'Expenses', G, -1)] : []), row('net_dealer_profit', now.total_expenses > 0 ? 'Left after expenses' : 'Margin before expenses', G, 1), row('total_banked', 'Banked', G, 1), row('total_credit', 'Credit sales', G, 0)],
    bridge: spentBoth && marginBridge(of(now, sum(pairs, p => p.now.days)), of(before, sum(pairs, p => p.before.days)), { perDay: false, names: [was, y.year] }),
  }
}

// The margin of the year down to what was left, one step for each kind of expense.
export function yearFall(f, most = 5) {
  const few = f.expenses.length > most ? [...f.expenses.slice(0, most - 1), { category: 'All others', amount: sum(f.expenses.slice(most - 1), 'amount') }] : f.expenses
  return stepsOf([{ label: 'Dealer margin', value: f.t.dealer_earnings, kind: 'start' }, ...few.map(e => ({ label: e.category, value: -e.amount, kind: 'less' })), { label: f.t.total_expenses > 0 ? 'Left' : 'Before expenses', value: f.t.net_dealer_profit, kind: f.t.net_dealer_profit < 0 ? 'loss' : 'end' }])
}
export const yearFuel = (f) => f.fuel && fuelTrail(f.fuel)

export const yearLead = (f) => {
  const c = f.versus?.rows[0].change
  return `${litres(f.t.total_litres)} sold in ${f.whole ? f.year : f.span}${c === null || c === undefined ? '' : `. Over ${f.versus.span}, that is ${percent(Math.abs(c))} ${c >= 0 ? 'more' : 'less'} than in ${f.versus.was}`}. ${marginLine(f.t.dealer_earnings, f.t.total_expenses, f.t.net_dealer_profit)}`
}

const pastLimit = (f) => f.creditors.filter(c => c.used >= HIGH_CREDIT).sort((a, b) => b.used - a.used)
export function yearRisks(f) {
  return [
    ...(f.late ? [`the books are ${f.late.count} days behind (${spanOf(f.late.from, f.late.to)})`] : []),
    ...f.debts.map(debtRisk),
    ...pastLimit(f).map(c => `${c.name} has used ${percent(c.used, 0)} of the credit limit`),
    ...f.certificates.map(c => `the ${c.certificate_name.toLowerCase()} ${c.days_left < 0 ? 'has expired' : `runs out on ${dayYear(c.expiry_date)}`}`),
  ]
}
export function yearAnswers(f) {
  const net = f.t.net_dealer_profit, bridge = f.versus?.bridge, risks = yearRisks(f), late = f.bankMonths.filter(m => m.banking.late).length, losses = f.months.filter(m => m.left < 0)
  const spent = f.t.total_expenses > 0, over = f.money && overBanked(f.money), most = over && f.bankMonths.reduce((a, m) => (m.banking.gap < a.banking.gap ? m : a)), share = over && most.banking.gap / f.money.gap
  const where = over ? `${f.bankMonths.length > 1 && share > 0.5 ? ` ${percent(Math.min(share, 1) * 100, 0)} of it is in ${word(most.month)}.` : ''}${f.noCash.length ? ` The sales book has no cash for ${and(f.noCash.map(word))}.` : ''}` : ''
  return [
    { ask: 'Did we make money, and what changed it?', tone: net <= 0 || losses.length ? 'warn' : spent && !f.noSpend.length ? 'good' : 'info', say: `${net > 0 && !spent ? earnedAnswer(f.t.dealer_earnings) : net >= 0 ? `${net > 0 ? 'Yes' : 'No'}. ${ghs(net, 0)} was left after expenses.` : `No. Expenses were ${ghs(-net, 0)} more than the margin.`}${losses.length ? ` ${and(losses.map(m => word(m.month)))} ended with a loss.` : ''}${spent && f.noSpend.length ? ` No expenses are entered for ${and(f.noSpend.map(word))}.` : ''}${bridge ? ` Over ${f.versus.span}, ${bridgeAnswer(bridge, f.versus.was)}` : ''}` },
    { ask: 'Did all the money reach the bank?', tone: !f.money ? 'info' : late || over || f.money.gap > f.money.oneDay ? 'warn' : 'good', say: f.money ? `${moneyAnswer(f.money, !f.whole)}${where}${late ? ` Banking ran behind sales in ${plural(late, 'month')}.` : ''}` : 'Nothing is entered in the sales book or the bank book.' },
    { ask: 'Is all the fuel accounted for?', tone: !f.checked.length ? 'info' : f.reviewed.length ? 'warn' : 'good', say: f.checked.length ? `${fuelAnswer(f.unexplained, f.allowed, Math.abs(f.unexplained) > f.allowed)}${f.reviewed.length ? ` ${and(f.reviewed.map(m => word(m.month)))} went past the monthly limit.` : ''}` : 'No tank dips are entered.' },
    { ask: 'What drives sales?', tone: 'info', say: f.slow ? `${word(f.best.month)} was the best${f.among || ' month'}, at ${litres(f.best.perDay)} a day. ${word(f.slow.month)} was the slowest, at ${litres(f.slow.perDay)}.` : `An average day sold ${litres(f.perDay)}.` },
    { ask: 'What could go wrong next?', tone: risks.length ? 'warn' : 'good', say: riskAnswer(risks) },
  ]
}

// Points to settle before the next year, most urgent first.
export function yearActions(f) {
  const out = [], add = (level, what, why, see) => out.push({ level, what, why, see })
  if (f.late) add(1, `Enter the books for ${spanOf(f.late.from, f.late.to)}.`, `${plural(f.late.count, 'day')} without meters, sales or dips.`, 'A')
  f.debts.forEach(c => add(...debtAction(c)))
  pastLimit(f).forEach(c => add(1, `Agree a payment plan with ${c.name}.`, `Owes ${ghs(c.closing, 0)}, ${percent(c.used, 0)} of the limit.`, '5'))
  f.certificates.forEach(c => add(c.days_left <= 30 ? 1 : 2, `Renew the ${c.certificate_name.toLowerCase()}.`, c.days_left < 0 ? 'It has expired.' : `Expires on ${dayYear(c.expiry_date)}.`, '5'))
  if (f.reviewed.length) add(1, `Find out why stock did not agree in ${and(f.reviewed.map(m => word(m.month)))}.`, 'The difference was more than each month allows.', '3')
  if (f.inside.length) add(1, `Enter the books for ${and(f.inside.map(word))}.`, 'Those months are empty, so the totals of the year are too low.', 'A')
  if (f.noCash.length) add(1, `Enter the cash sales for ${and(f.noCash.map(word))} in the sales book.`, 'The sales book has no cash for that time, so total sales are too low.', '2')
  else if (f.money && overBanked(f.money)) add(2, `Find what the extra ${ghs(-f.money.gap, 0)} in the bank was for.`, 'Enter the sales or the creditor payments that are missing from the books.', '2')
  if (f.noSpend.length) add(2, `Enter the expenses for ${f.noSpend.length === f.months.length && f.noSpend.length > 2 ? 'every month' : and(f.noSpend.map(word))}.`, 'None are entered, so nobody can see what was really left.', '1')
  if (f.deliveries.short > 0.5) add(2, 'Take up the short deliveries with the supplier.', `${litres(f.deliveries.short)} below the waybills over the year.`, '3')
  const open = f.creditors.filter(c => !(c.limit > 0) && num(c.closing) > 0.5 && !f.debts.some(d => d.id === c.id)); if (open.length) add(2, `Set a credit limit for ${and(open.slice(0, 4).map(c => c.name))}.`, 'Without one there is no warning when they owe too much.', '5')
  const meters = sum(f.months, m => m.checks.meter_errors); if (meters) add(2, 'Correct the meter book.', `${plural(meters, 'reading')} do not follow on or read an impossible amount. The monthly reports list them.`, '5')
  const grew = f.creditors.filter(c => num(c.closing) - num(c.opening) > 1 && !(c.used >= HIGH_CREDIT) && !f.debts.some(d => d.id === c.id)); if (grew.length) add(3, `Bring down what ${and(grew.slice(0, 4).map(c => c.name))} ${grew.length === 1 ? 'owes' : 'owe'}.`, 'They owe more than when the period began.', '5')
  return out.sort((a, b) => a.level - b.level)
}

// One row for each day of the year, for the shaded calendar.
export function yearDays(f) {
  return f.months.map(m => {
    const by = Object.fromEntries(m.daily.map(d => [d.date, d.litres])), start = `${m.month}-01`
    return { label: m.label, values: Array.from({ length: 31 }, (_, i) => { const d = addDays(start, i); return d.startsWith(m.month) ? by[d] || 0 : null }) }
  })
}
