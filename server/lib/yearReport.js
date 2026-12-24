// The annual report is the monthly reports side by side, so its totals can never disagree
// with them. This keeps from each month only what the year needs.
const { num, sumBy } = require('./station');

const DIP_TOLERANCE = 50; // litres; client/src/lib/report.js uses the same figure

function yearMonth(r) {
  const { insights: i, section11_creditor_exposure: credit, section12_banking_health: bank, section10_variance_reconciliation: stock, section13_meter_checks: meters } = r;
  const days = i.daily.filter(d => d.litres > 0);
  const dips = i.tanks.flatMap(t => t.levels);
  return {
    month: r.month, has_data: r.has_data, is_current_month: r.is_current_month, days: i.trading_days, days_in_month: i.days_in_month, days_behind: i.days_behind,
    margin_rate: r.dealer_margin_per_litre,
    totals: r.section5_consolidated,
    pump_sales: { sxp: r.fuel_revenue_split.sxp.revenue, dxp: r.fuel_revenue_split.dxp.revenue, total: r.fuel_revenue_split.total.revenue },
    daily: i.daily.map(d => ({ date: d.date, litres: d.litres })),
    weekdays: i.weekday.rows.map(w => ({ weekday: w.weekday, days: w.days, litres: w.avg_litres * w.days })),
    pumps: i.pumps.map(({ pump_id, sxp, dxp, litres }) => ({ pump_id, sxp, dxp, litres })),
    attendants: i.attendants.map(({ name, days: worked, sxp, dxp, litres }) => ({ name, days: worked, sxp, dxp, litres })),
    channels: i.channels.map(({ key, label, amount }) => ({ key, label, amount })),
    expenses: i.expenses.map(({ category, amount }) => ({ category, amount })),
    stock: { recorded: dips.length > 0, ...r.section6_summary },
    stock_check: stock && stock.available ? { rtt: stock.combined.rtt, unexplained: stock.combined.unexplained, tolerance: stock.tolerance_litres, needs_review: stock.needs_review } : null,
    deliveries: { count: sumBy(i.tanks, 'deliveries'), waybill: sumBy(i.tanks, 'waybill_litres'), received: sumBy(i.tanks, 'delivered_litres'), short: sumBy(i.tanks, 'shortage_litres') },
    banking: bank && bank.available ? { sales: bank.gross_sales, credit: bank.merka_credit, payments: bank.merka_payments, expected: bank.expected_banked, banked: bank.total_banked, gap: bank.gap, one_day: bank.threshold_ghs, late: bank.flagged_windows.length } : null,
    creditors: credit.creditors.map(c => ({ id: c.creditor_id, name: c.name, opening: c.opening_balance_est, credit: c.credit_sales, payments: c.payments, closing: c.closing_balance, limit: c.credit_limit })),
    checks: {
      dips_out: dips.filter(l => Math.abs(num(l.variance)) > DIP_TOLERANCE).length, dips: dips.length,
      sales_gaps: i.sales_gaps.length, meter_errors: meters ? meters.implausible_rows.length + meters.continuity_breaks.length : 0,
    },
    prices: r.price_changes,
    best: days.length ? days.reduce((a, b) => (b.litres > a.litres ? b : a)).date : null,
  };
}

// The same month a year earlier: only the totals, for the comparison.
const lastYearMonth = (month, r) => ({
  month, totals: r.section5_consolidated,
  days: new Set(r.section1_fuel_sales.filter(x => num(x.litres_sold) > 0).map(x => x.reading_date)).size,
});

module.exports = { yearMonth, lastYearMonth };
