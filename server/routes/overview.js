const express = require('express');
const router = express.Router();
const { authenticate, adminOrManager } = require('../middleware/auth');
const { fetchAll, dbError, today: todayStr, addDays } = require('../lib/db');
const { TANKS, num, sumBy, netOfRtt } = require('../lib/station');

// Everything the home page needs, in one request (it used to be seven).
//
// Meter, tank and sales entries dated D are typed in on the morning of D and
// describe the day before (see the one-day lag note in reports.js). "business
// date" below is that earlier day; "entry date" is the date on the record.
const STRIP_DAYS = 14;
const CHART_DAYS = 30;

const ACTIVITY_TABLES_HIDDEN = '(bank_deposits,users)';

router.get('/', authenticate, adminOrManager, async (req, res) => {
  try {
    const db = req.supabaseAdmin;
    const today = todayStr();
    const monthStart = `${today.slice(0, 7)}-01`;
    const from = addDays(today, -62); // covers last month to date and the 30-day chart

    const [setupRes, meterRes, tankRes, salesRes, bankingRes, deliveriesRes, creditorsRes, complianceRes, expensesRes, priceRes, auditRes] = await Promise.all([
      db.from('station_setup').select('*').maybeSingle(),
      fetchAll(db.from('pump_meter_readings').select('id, reading_date, pump_id, fuel_type, litres_sold, amount_ghs, rtt_litres').gte('reading_date', from)),
      fetchAll(db.from('tank_stock').select('id, stock_date, tank_id, fuel_type, opening_stock, litres_sold, delivery_litres, closing_stock_dip, actual_variance').gte('stock_date', from)),
      fetchAll(db.from('sales_book').select('id, entry_date, total_sales_ghs, meter_amount_ghs, variance_ghs').gte('entry_date', from)),
      fetchAll(db.from('banking').select('id, entry_date, total_banked_ghs').gte('entry_date', from)),
      db.from('tanker_deliveries').select('id, delivery_date, tank_id, fuel_type, actual_litres, shortage_litres').gte('delivery_date', from).order('delivery_date', { ascending: false }),
      db.from('creditors').select('id, name, current_balance_ghs, credit_limit_ghs, is_active').is('deleted_at', null).order('name'),
      db.from('compliance_certificates').select('id, certificate_name, expiry_date, alert_days_before, status').is('deleted_at', null).order('expiry_date'),
      fetchAll(db.from('expenses').select('id, expense_date, amount_ghs').gte('expense_date', monthStart).is('deleted_at', null)),
      db.from('fuel_prices').select('fuel_type, price_per_litre, effective_date, effective_time').lte('effective_date', today)
        .order('effective_date', { ascending: false }).order('effective_time', { ascending: false }).limit(40),
      req.user.role === 'admin'
        ? db.from('audit_log').select('id, table_name, action, changed_at, users(name)').not('table_name', 'in', ACTIVITY_TABLES_HIDDEN).order('changed_at', { ascending: false }).limit(6)
        : Promise.resolve({ data: [] }),
    ]);

    // The meter book is the one thing the page can't do without. Anything else
    // that fails is named in `unavailable` and its panel says so, instead of the
    // whole page going blank or quietly showing zeros.
    if (meterRes.error) return dbError(res, meterRes.error);
    const unavailable = [];
    const take = (name, r) => { if (r.error) { console.error(`Overview ${name}:`, r.error.message); unavailable.push(name); return []; } return r.data || []; };
    const tanks = take('tank stock', tankRes);
    const sales = take('sales book', salesRes);
    const banking = take('banking', bankingRes);
    const deliveries = take('deliveries', deliveriesRes);
    const creditors = take('creditors', creditorsRes);
    const certificates = take('compliance', complianceRes);
    const expenses = take('expenses', expensesRes);
    const prices = take('prices', priceRes);
    const activity = take('activity', auditRes);
    if (setupRes.error) unavailable.push('setup');
    const setup = setupRes.data || {};
    const margin = num(setup.dealer_margin_per_litre) || 0.3;

    // ── Daily series, by business date ────────────────────────────
    const byDay = new Map();
    meterRes.data.forEach(r => {
      const date = addDays(r.reading_date, -1);
      const d = byDay.get(date) || { date, sxp: 0, dxp: 0, revenue: 0 };
      d[r.fuel_type === 'SXP' ? 'sxp' : 'dxp'] += num(r.litres_sold);
      d.revenue += netOfRtt(r);
      byDay.set(date, d);
    });
    // The setup wizard stores a zero-litre baseline the day before go-live; it is not a trading day.
    const days = [...byDay.values()].filter(d => d.sxp + d.dxp > 0).sort((a, b) => a.date.localeCompare(b.date));
    const latest = days[days.length - 1] || null;
    const sinceChart = addDays(today, -(CHART_DAYS + 1));
    const daily = days.filter(d => d.date >= sinceChart);

    // ── This month so far vs the same days of last month ─────────
    const total = (rows) => ({
      days: rows.length,
      sxp: sumBy(rows, 'sxp'), dxp: sumBy(rows, 'dxp'),
      litres: sumBy(rows, 'sxp') + sumBy(rows, 'dxp'),
      revenue: sumBy(rows, 'revenue'),
    });
    const thisMonth = today.slice(0, 7);
    const lastMonth = addDays(monthStart, -1).slice(0, 7);
    const monthRows = days.filter(d => d.date.slice(0, 7) === thisMonth);
    const lastDayNo = monthRows.length ? monthRows[monthRows.length - 1].date.slice(8) : '00';
    const prevRows = days.filter(d => d.date.slice(0, 7) === lastMonth && d.date.slice(8) <= lastDayNo);
    const spent = sumBy(expenses, 'amount_ghs');
    const month = {
      ...total(monthRows), month: thisMonth,
      earnings: total(monthRows).litres * margin,
      expenses: spent,
      banked: sumBy(banking.filter(b => b.entry_date >= monthStart), 'total_banked_ghs'),
      previous: prevRows.length ? { ...total(prevRows), month: lastMonth } : null,
    };

    // ── Tanks: last dip, pace of sales, days of fuel left ────────
    const recent = days.slice(-14);
    const tankCards = TANKS.map(t => {
      const last = tanks.filter(r => r.tank_id === t.tank_id).sort((a, b) => b.stock_date.localeCompare(a.stock_date))[0];
      const perDay = recent.length ? sumBy(recent, t.fuel_type.toLowerCase()) / recent.length : 0;
      const level = last ? num(last.closing_stock_dip) : null;
      const lastDelivery = deliveries.find(d => d.tank_id === t.tank_id) || null;
      const daysLeft = level !== null && perDay > 0 ? level / perDay : null;
      return {
        ...t, level,
        dip_date: last ? last.stock_date : null,
        variance: last ? num(last.actual_variance) : null,
        avg_daily_litres: perDay,
        avg_basis_days: recent.length,
        days_left: daysLeft,
        // A dip dated D is the level at the start of D.
        runs_out_on: daysLeft !== null ? addDays(last.stock_date, Math.floor(daysLeft)) : null,
        last_delivery: lastDelivery && { date: lastDelivery.delivery_date, litres: num(lastDelivery.actual_litres), shortage: num(lastDelivery.shortage_litres) },
      };
    });

    // ── Which books have been filled in, day by day ──────────────
    const start = setup.system_start_date || null;
    const has = (rows, field) => new Set(rows.map(r => r[field]));
    const filled = {
      meter: has(meterRes.data, 'reading_date'), tank: has(tanks, 'stock_date'),
      sales: has(sales, 'entry_date'), banking: has(banking, 'entry_date'),
    };
    const entry_log = [];
    for (let i = STRIP_DAYS - 1; i >= 0; i--) {
      const date = addDays(today, -i);
      if (start && date < start) continue;
      entry_log.push({ date, meter: filled.meter.has(date), tank: filled.tank.has(date), sales: filled.sales.has(date), banking: filled.banking.has(date) });
    }

    const current = {};
    prices.forEach(p => { if (!current[p.fuel_type]) current[p.fuel_type] = { price: num(p.price_per_litre), since: p.effective_date }; });

    const certs = certificates.filter(c => c.status !== 'archived' && c.expiry_date).map(c => {
      const days_left = Math.round((Date.parse(c.expiry_date) - Date.parse(today)) / 86400000);
      return { id: c.id, name: c.certificate_name, expiry_date: c.expiry_date, days_left, window: c.alert_days_before ?? 30 };
    }).filter(c => c.days_left <= c.window);

    const latestSales = [...sales].sort((a, b) => b.entry_date.localeCompare(a.entry_date))[0];

    res.json({
      today,
      station: { name: setup.station_name || null, location: setup.location || null, pump_count: setup.pump_count || null, margin, setup_completed: !!setup.setup_completed },
      latest: latest && { ...latest, litres: latest.sxp + latest.dxp, earnings: (latest.sxp + latest.dxp) * margin, entry_date: addDays(latest.date, 1) },
      latest_sales_check: latestSales ? { entry_date: latestSales.entry_date, variance: num(latestSales.variance_ghs), total: num(latestSales.total_sales_ghs) } : null,
      daily, month, tanks: tankCards, entry_log,
      prices: current,
      creditors: creditors
        .filter(c => num(c.current_balance_ghs) > 0)
        .map(c => ({ id: c.id, name: c.name, balance: num(c.current_balance_ghs), limit: num(c.credit_limit_ghs) }))
        .sort((a, b) => b.balance - a.balance),
      certificates: certs,
      activity,
      unavailable,
    });
  } catch (err) {
    console.error('Overview error:', err);
    res.status(500).json({ error: 'The overview could not be loaded.' });
  }
});

module.exports = router;
