// The figures behind the report's charts. Pure functions over rows the report
// has already fetched, so the screen and the PDF draw from the same numbers.
const { SALES_TOLERANCE, TANKS, num, sumBy, pct, netOfRtt } = require('./station');

const CHANNELS = [
  ['physical_cash_ghs', 'Cash'], ['momo_ghs', 'MoMo'], ['merka_wood_ghs', 'Credit'], ['gocard_ghs', 'GoCard'],
  ['coupons_ghs', 'Coupons'], ['genset_ghs', 'Genset'], ['lubricant_ghs', 'Lubricant'],
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const NOZZLES = ['P1_SXP', 'P1_DXP', 'P2_SXP', 'P2_DXP', 'P3_DXP'];

// One row per business day: litres by nozzle and fuel, revenue net of RTT, dealer earnings.
function dailyRows(meter, margin) {
  const map = new Map();
  meter.forEach(r => {
    const d = map.get(r.reading_date) || { date: r.reading_date, sxp: 0, dxp: 0, revenue: 0, rtt: 0, nozzles: {} };
    const litres = num(r.litres_sold);
    const key = `${r.pump_id}_${r.fuel_type}`;
    d[r.fuel_type === 'SXP' ? 'sxp' : 'dxp'] += litres;
    d.nozzles[key] = (d.nozzles[key] || 0) + litres;
    d.revenue += netOfRtt(r);
    d.rtt += num(r.rtt_litres);
    map.set(r.reading_date, d);
  });
  return [...map.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(d => ({ ...d, litres: d.sxp + d.dxp, earnings: (d.sxp + d.dxp) * margin }));
}

// Average litres by weekday. Only worth showing once most weekdays have been seen
// at least twice; before that one odd Tuesday would read as "Tuesdays are slow".
function weekdayPattern(days) {
  const trading = days.filter(d => d.litres > 0);
  const rows = [1, 2, 3, 4, 5, 6, 0].map(dow => {
    const list = trading.filter(d => new Date(`${d.date}T00:00:00Z`).getUTCDay() === dow);
    return { weekday: WEEKDAYS[dow], days: list.length, avg_litres: list.length ? sumBy(list, 'litres') / list.length : 0 };
  });
  return { enough: rows.filter(r => r.days >= 2).length >= 6, rows };
}

function pumpShares(meter) {
  const total = sumBy(meter, 'litres_sold');
  return ['P1', 'P2', 'P3'].map(id => {
    const rows = meter.filter(r => r.pump_id === id);
    const litres = sumBy(rows, 'litres_sold');
    return { pump_id: id, sxp: sumBy(rows.filter(r => r.fuel_type === 'SXP'), 'litres_sold'), dxp: sumBy(rows.filter(r => r.fuel_type === 'DXP'), 'litres_sold'), litres, share_pct: pct(litres, total) };
  }).filter(p => p.litres > 0);
}

function channelMix(sales) {
  const total = sumBy(sales, 'total_sales_ghs');
  return CHANNELS.map(([key, label]) => ({ key, label, amount: sumBy(sales, key), share_pct: pct(sumBy(sales, key), total) }))
    .filter(c => c.amount > 0).sort((a, b) => b.amount - a.amount);
}

function expenseMix(expenses) {
  const total = sumBy(expenses, 'amount_ghs');
  const map = {};
  expenses.forEach(e => { map[e.category] = (map[e.category] || 0) + num(e.amount_ghs); });
  return Object.entries(map).map(([category, amount]) => ({ category, amount, share_pct: pct(amount, total) })).sort((a, b) => b.amount - a.amount);
}

// Who worked the pumps. Days count dates worked, however many nozzles were read that day.
function attendantTotals(meter, attendants) {
  const names = new Map(attendants.map(a => [a.id, a.name]));
  const map = new Map();
  meter.forEach(r => {
    if (!r.attendant_id) return;
    const a = map.get(r.attendant_id) || { name: names.get(r.attendant_id) || 'Unknown attendant', dates: new Set(), sxp: 0, dxp: 0, revenue: 0, rtt: 0 };
    a[r.fuel_type === 'SXP' ? 'sxp' : 'dxp'] += num(r.litres_sold);
    a.revenue += netOfRtt(r);
    a.rtt += num(r.rtt_litres);
    if (num(r.litres_sold) > 0) a.dates.add(r.reading_date);
    map.set(r.attendant_id, a);
  });
  return [...map.values()]
    .map(({ dates, ...a }) => ({ ...a, litres: a.sxp + a.dxp, days: dates.size }))
    .sort((a, b) => b.litres - a.litres);
}

// The little of last month the report sets beside this one.
function monthOutline({ meter, sales, expenses }) {
  return {
    daily: dailyRows(meter, 0).map(({ date, litres, revenue }) => ({ date, litres, revenue })),
    channels: channelMix(sales),
    expenses: expenseMix(expenses),
  };
}

// Tank level at each closing dip, with deliveries, so a low point or a sudden drop is visible.
function tankHistory(tankStock, deliveries) {
  return TANKS.map(t => {
    const rows = tankStock.filter(r => r.tank_id === t.tank_id);
    const levels = rows.map(r => ({ date: r.stock_date, level: num(r.closing_stock_dip), received: num(r.delivery_litres), variance: num(r.actual_variance) }));
    const lowest = levels.length ? levels.reduce((a, b) => (b.level < a.level ? b : a)) : null;
    const got = deliveries.filter(d => d.tank_id === t.tank_id);
    return {
      tank_id: t.tank_id, label: t.label, fuel_type: t.fuel_type, capacity: t.capacity,
      levels, lowest,
      deliveries: got.length, delivered_litres: sumBy(got, 'actual_litres'), waybill_litres: sumBy(got, 'expected_litres'), shortage_litres: sumBy(got, 'shortage_litres'),
    };
  });
}

// Days where the Sales Book and the meters disagree by enough to look into.
function salesGaps(sales, tolerance = SALES_TOLERANCE) {
  return sales.map(s => ({ date: s.entry_date, variance: num(s.variance_ghs) })).filter(s => Math.abs(s.variance) > tolerance);
}

// Month against month. When either month is missing days (this month always is,
// until it ends), totals are not comparable: "litres down 55%" on the 14th only
// means half the month is left. Those are compared per trading day instead.
const MIN_DAYS_TO_COMPARE = 5;
function compareMonths({ current, previous, currentDays, previousDays, salesBookComparable, isCurrentMonth }) {
  if (!previous || !(previousDays > 0) || !(currentDays > 0)) return { available: false };
  // One slow Tuesday is not a slow month.
  if (isCurrentMonth && currentDays < MIN_DAYS_TO_COMPARE) return { available: false, too_early: true, current_days: currentDays, previous_days: previousDays };
  const perDay = isCurrentMonth || Math.abs(currentDays - previousDays) > 2;
  const at = (v, days) => (perDay ? v / days : v);
  const metric = (key) => {
    const now = at(num(current[key]), currentDays);
    const before = at(num(previous[key]), previousDays);
    return { now, before, change_pct: before > 0 ? ((now - before) / before) * 100 : null };
  };
  const metrics = {};
  ['total_litres', 'total_sxp_litres', 'total_dxp_litres', 'dealer_earnings', 'total_banked', 'total_credit', 'total_expenses'].forEach(k => { metrics[k] = metric(k); });
  if (salesBookComparable) metrics.total_revenue = metric('total_revenue');
  return { available: true, basis: perDay ? 'per_day' : 'total', current_days: currentDays, previous_days: previousDays, metrics };
}

// The days of this month that nobody has entered, up to yesterday. Yesterday alone is no
// delay: its readings are taken this morning.
function daysBehind(daily, month, today) {
  const next = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
  const from = daily.length ? next(daily.at(-1).date) : `${month}-01`;
  let to = null, count = 0;
  for (let d = from; d < today && d.startsWith(month); d = next(d)) { to = d; count++; }
  return count > 1 ? { from, to, count } : null;
}

function buildInsights({ meter, sales, expenses, tankStock, deliveries, margin, isCurrentMonth, daysInMonth, attendants = [], month, today }) {
  const daily = dailyRows(meter, margin);
  const trading = daily.filter(d => d.litres > 0);
  const litres = sumBy(trading, 'litres');
  const avg = trading.length ? litres / trading.length : 0;
  return {
    nozzles: NOZZLES,
    daily,
    trading_days: trading.length,
    days_in_month: daysInMonth,
    days_behind: isCurrentMonth ? daysBehind(daily, month, today) : null,
    avg_daily_litres: avg,
    // Straight-line: this month's average day, repeated to month end.
    projection: isCurrentMonth && trading.length >= MIN_DAYS_TO_COMPARE
      ? { litres: avg * daysInMonth, earnings: avg * daysInMonth * margin, based_on_days: trading.length }
      : null,
    weekday: weekdayPattern(daily),
    pumps: pumpShares(meter),
    attendants: attendantTotals(meter, attendants),
    channels: channelMix(sales),
    expenses: expenseMix(expenses),
    tanks: tankHistory(tankStock, deliveries),
    sales_gaps: salesGaps(sales),
  };
}

module.exports = { buildInsights, compareMonths, monthOutline, MIN_DAYS_TO_COMPARE };
