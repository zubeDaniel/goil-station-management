const express = require('express');
const { fetchBanking } = require('../lib/bankDeposits');
const router = express.Router();
// Uses req.supabaseAdmin (per-request, actor-attributed) attached by the auth middleware — see middleware/auth.js
const { authenticate, adminOrManager } = require('../middleware/auth');
const { dbError, fetchAll } = require('../lib/db');
const { num, sumBy, pct, netOfRtt } = require('../lib/station');
const { buildInsights, compareMonths, monthOutline, MIN_DAYS_TO_COMPARE } = require('../lib/reportInsights');
const { yearMonth, lastYearMonth } = require('../lib/yearReport');

// ── Report assembly — single source of truth ─────────────────────
// Previously this logic existed in three places: this file (Section 5
// only, Section 6 passed through raw), server/routes/pdf.js (a parallel
// route that re-ran the same 6 queries and did zero computation), and
// client/src/pages/Reports.jsx (which computed the Section 6 stock-
// movement rollup itself, twice — once for the in-app screen, once again
// for the PDF export, same formula copy-pasted). pdf.js has been retired;
// the PDF export now calls this same GET /:month endpoint the in-app
// screen already used. One formula, one place.

function monthDateRange(month) {
  const startDate = `${month}-01`;
  // UTC throughout: built from local time, this came out a day short on any
  // machine whose clock is ahead of Ghana's.
  const endDate = `${month}-${String(daysInMonthOf(month)).padStart(2, '0')}`;
  return { startDate, endDate };
}

// ── One-day entry lag — meter readings, Sales Book, Merka Wood credit ──
//
// Confirmed against the physical Merka Wood ledger: what's recorded under
// date N in the system actually happened on date N-1 (staff enter the
// previous day's business the next morning, tagged with that morning's
// date). Per Zube's direction this correction applies ONLY to
// pump_meter_readings, sales_book, and credit_sales — NOT banking (which
// is deliberately filed by physical deposit-slip date, a separate,
// intentional lag per the PRD — stacking this fix on top of that one would
// be wrong). tank_stock was originally left out of this list on the belief that
// dip readings aren't lagged — the database showed otherwise (see TANK STOCK below),
// so tank_stock IS lagged and is now handled like the meter readings.
//
// TANK STOCK: a tank_stock row dated D is entered the morning of D and closes the
// business day D-1. Evidence (September 2026, read directly from the database): the
// row dated 2026-09-01 has litres_sold 999.52 SXP / 1,869.97 DXP, which is exactly the
// meter total for business day 31 Aug (stored under 1 Sep); each row's opening_stock is
// the previous row's closing dip; and a tanker delivery_date D lands in the row dated
// D+1. With the plain calendar window, "September" tank figures were actually business
// 31 Aug - 29 Sep: tank "sold" disagreed with the meters by one day of sales at each end
// of the month, "closing stock" was the 29 Sep evening dip, and a delivery on 30 Sep was
// missed. With the lagged window below, tank "sold" equals the meters exactly and
// opening + received - sold + variance = closing holds for the true month.
//
// This is a report-generation-only fix: raw stored dates are never
// altered, no migration, no change to what the entry forms save. Two
// things have to move together for that to work:
//   1. The DB query window shifts one day LATER than the calendar month
//      (query Aug 2 -> Sep 1 to build the "August" report), because the
//      business-day-August data is stored one day ahead.
//   2. Each returned row's date field then shifts one day EARLIER before
//      it's used anywhere downstream, turning stored Aug 2..Sep 1 back
//      into displayed Aug 1..Aug 31.
// Skipping step 1 and only relabeling in place would either lose the last
// business day of the month (Aug 31, stored as Sep 1) or mislabel the
// first (stored Aug 1 would display as Jul 31 — a different month).
function shiftDateBack(dateStr) {
  if (!dateStr) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

function shiftDateForward(dateStr) {
  if (!dateStr) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

function previousMonthKey(month) {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7); // YYYY-MM
}

function lastNMonths(month, n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(`${month}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - i);
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

// Lightweight — only pump_meter_readings, only what the trend chart needs.
// Deliberately not the full assembleReport(): fetching sales/banking/
// credits/expenses/tanks for 5 extra months just to plot two numbers per
// month would be wasted work.
//
// Uses the same lagged query window as assembleReport() (see shiftDateBack/
// shiftDateForward above) — pump_meter_readings is one of the affected
// tables, so this has to stay in sync with Section 1/5's totals for the
// same month, or the trend chart and the KPI header would disagree.
async function getMonthlyFuelRevenue(supabaseAdmin, month) {
  const { startDate, endDate } = monthDateRange(month);
  const { data, error } = await fetchAll(supabaseAdmin
    .from('pump_meter_readings')
    .select('id, reading_date, fuel_type, amount_ghs, litres_sold')
    .gte('reading_date', shiftDateForward(startDate))
    .lte('reading_date', shiftDateForward(endDate)));
  if (error) throw new Error(`Trend for ${month}: ${error.message}`);
  return summariseMonth(month, (data || []).map(r => ({ ...r, reading_date: shiftDateBack(r.reading_date) })));
}

// `rows` carry business dates (already shifted back a day).
function summariseMonth(month, rows) {
  const sum = (fuel, field) => rows.filter(r => r.fuel_type === fuel).reduce((s, r) => s + parseFloat(r[field] || 0), 0);
  // sxp/dxp stay revenue (the existing chart reads them); litres and the
  // count of reported business days were added for the volume-trend callout —
  // revenue alone is distorted by NPA price changes, and `days` lets a
  // partial (in-progress) month be compared per reported day, not per month.
  const days = new Set(rows.map(r => r.reading_date)).size;
  return { month, sxp: sum('SXP', 'amount_ghs'), dxp: sum('DXP', 'amount_ghs'), sxp_litres: sum('SXP', 'litres_sold'), dxp_litres: sum('DXP', 'litres_sold'), days };
}

// Flag thresholds — defaults, not yet exposed as configuration anywhere.
// Same status as dealer_margin_per_litre before it got a station_setup
// field: reasonable starting values, worth tuning after real usage, not
// worth blocking this feature on building a settings UI for them first.
const FLAG_THRESHOLDS = {
  revenueSwingPct: 0.10,     // ±10% MoM revenue change (Sales Book basis — only when both months are comparable)
  volumeSwingPct: 0.10,      // ±10% MoM litres change — the primary month-on-month comparison
  tankVarianceLitres: 50,    // |actual_variance| on any single tank_stock day
  creditorExposurePct: 0.80, // balance / credit_limit
  unexplainedVariancePct: 0.005, // |monthly unexplained tank residue| / litres sold
  unexplainedVarianceLitres: 100, // but never less than one day's dip limit for each of the two tanks
};

// Deterministic, rule-based — no AI narration (matches what was agreed:
// deterministic only, PDF only). Every flag here traces to a specific
// number already computed elsewhere in this file; nothing is generated.
function computeFlags({ current, previousSection5, comparison = null, salesBookComparable = true, salesBookGap = null, creditors, compliance, today, isCurrentMonth }) {
  const flags = [];

  // Month-on-month is led by LITRES: a dealer is paid per litre, and litres do not depend on
  // which Sales Book channels were being recorded or on NPA price moves.
  const litresChange = comparison && comparison.available ? comparison.metrics.total_litres.change_pct : null;
  const basis = comparison && comparison.basis === 'per_day' ? ' per trading day' : '';
  if (litresChange !== null && Math.abs(litresChange) >= FLAG_THRESHOLDS.volumeSwingPct * 100) {
    flags.push({
      severity: litresChange > 0 ? 'positive' : 'warning',
      message: `Litres sold${basis} went ${litresChange > 0 ? 'up' : 'down'} ${Math.abs(litresChange).toFixed(1)}% on last month`,
    });
  }

  // Sales Book revenue is compared only when both months recorded the same channels. The cash
  // channel was added to the Sales Book after the first months were keyed, so a month without it
  // is missing most of its revenue and any comparison against it is a data artefact, not growth.
  if (previousSection5 && previousSection5.total_revenue > 0) {
    if (!salesBookComparable) {
      flags.push({
        severity: 'notice',
        message: `Total sales are not compared with last month: ${salesBookGap || 'one of the two months has no cash entries'}. Compare litres instead.`,
      });
    } else {
      const change = comparison && comparison.available ? comparison.metrics.total_revenue?.change_pct : null;
      const delta = (change ?? 0) / 100;
      if (Math.abs(delta) >= FLAG_THRESHOLDS.revenueSwingPct) {
        flags.push({
          severity: delta > 0 ? 'positive' : 'warning',
          message: `Total sales${basis} went ${delta > 0 ? 'up' : 'down'} ${Math.abs(delta * 100).toFixed(1)}% on last month`,
        });
      }
    }
  }

  const varianceDays = (current.section6_stock_movement || [])
    .filter(row => Math.abs(parseFloat(row.actual_variance || 0)) > FLAG_THRESHOLDS.tankVarianceLitres);
  if (varianceDays.length > 0) {
    const worst = varianceDays.reduce((a, b) =>
      Math.abs(parseFloat(a.actual_variance)) > Math.abs(parseFloat(b.actual_variance)) ? a : b);
    const wv = parseFloat(worst.actual_variance);
    flags.push({
      severity: 'warning',
      message: `The dip and the meters were more than ${FLAG_THRESHOLDS.tankVarianceLitres} L apart on ${varianceDays.length} day${varianceDays.length > 1 ? 's' : ''}. The worst was ${worst.tank_id === 'TANK_A' ? 'Tank A' : 'Tank B'} on ${worst.stock_date}, ${nf(Math.abs(wv), 0)} L ${wv < 0 ? 'short' : 'over'}.`,
    });
  }

  // creditors.current_balance_ghs is TODAY's balance, so a credit-limit flag
  // is only truthful on the current month's report; on a past month it would
  // present today's balance as that month's.
  (isCurrentMonth ? (creditors || []).filter(c => c.is_active !== false) : []).forEach(c => {
    const limit = parseFloat(c.credit_limit_ghs || 0);
    const balance = parseFloat(c.current_balance_ghs || 0);
    if (limit > 0) {
      const pct = balance / limit;
      if (pct >= FLAG_THRESHOLDS.creditorExposurePct) {
        flags.push({
          severity: pct >= 1 ? 'critical' : 'warning',
          message: `${c.name} has used ${(pct * 100).toFixed(0)}% of the credit limit (GHS ${nf(balance)} of GHS ${nf(limit)}).`,
        });
      }
    }
  });

  (compliance || []).forEach(cert => {
    if (cert.status === 'archived' || !cert.expiry_date) return;
    // Measured from the generation date, not month-end: the report is read
    // to act on, and "expires in 12 days" must mean from today.
    const daysLeft = daysBetween(today, cert.expiry_date);
    const window = cert.alert_days_before ?? 30;
    if (daysLeft <= window) {
      flags.push({
        severity: daysLeft < 0 ? 'critical' : 'warning',
        message: daysLeft < 0
          ? `${cert.certificate_name} expired ${Math.abs(daysLeft)} day(s) ago`
          : `${cert.certificate_name} expires in ${daysLeft} day(s)`,
      });
    }
  });

  const severityRank = { critical: 0, warning: 1, positive: 2, notice: 3 };
  flags.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
  return flags;
}

// Section 6 rollup: opening + received − sold = expected closing, vs the
// actual last dip. Moved here from Reports.jsx, where it was written
// twice with no backend version at all — see note above.
function summarizeStockMovement(tankStock) {
  const rollupTank = (tankId) => {
    const rows = tankStock.filter(t => t.tank_id === tankId);
    const opening = rows.length > 0 ? parseFloat(rows[0].opening_stock) : 0;
    const received = rows.reduce((s, t) => s + parseFloat(t.delivery_litres || 0), 0);
    const sold = rows.reduce((s, t) => s + parseFloat(t.litres_sold || 0), 0);
    const closing = rows.length > 0 ? parseFloat(rows[rows.length - 1].closing_stock_dip) : 0;
    const variance = closing - (opening + received - sold);
    return { opening, received, sold, closing, variance };
  };

  const sxp = rollupTank('TANK_A');
  const dxp = rollupTank('TANK_B');
  const combined = {
    opening: sxp.opening + dxp.opening,
    received: sxp.received + dxp.received,
    sold: sxp.sold + dxp.sold,
    closing: sxp.closing + dxp.closing,
    variance: sxp.variance + dxp.variance,
  };
  return { sxp, dxp, combined };
}

// Section 8 rollup: week-of-month litres buckets (days 1–7, 8–14, 15–21,
// 22–28, 29–end — the last bucket is short by design, not a bug, since
// months don't divide evenly by 7), each with a total and a daily average
// (total / days actually in that bucket), split by fuel type and combined.
// The monthly weekly average is SUM(week totals) / number of buckets —
// the short trailing bucket is included as-is, which is a deliberate
// choice (agreed 2026-09-17): it pulls the monthly average down rather
// than being excluded or padded out to a fake 7-day week.
//
// Takes the already-lag-corrected `meterReadings` array assembleReport()
// already fetched for Section 1/7 — reading_date here is the business
// date (see shiftDateBack above), so no separate date handling is needed;
// bucketing purely on day-of-month is correct as-is.
function computeVolumeAverages(meterReadings, month) {
  const daysInMonth = new Date(
    parseInt(month.slice(0, 4), 10),
    parseInt(month.slice(5, 7), 10),
    0
  ).getDate();

  // bucketCount adapts to month length — a non-leap February (28 days)
  // has exactly 4 buckets and no short 5th one at all.
  const bucketCount = Math.ceil(daysInMonth / 7);
  const buckets = Array.from({ length: bucketCount }, (_, i) => {
    const startDay = i * 7 + 1;
    const endDay = Math.min(startDay + 6, daysInMonth);
    return {
      week: i + 1, startDay, endDay, daysInBucket: endDay - startDay + 1,
      sxp: 0, dxp: 0, sxpRev: 0, dxpRev: 0, reportedDays: new Set(),
    };
  });

  meterReadings.forEach(r => {
    const day = parseInt(r.reading_date.slice(8, 10), 10);
    const bucket = buckets[Math.floor((day - 1) / 7)];
    if (!bucket) return;
    bucket.reportedDays.add(day);
    if (r.fuel_type === 'SXP') {
      bucket.sxp += parseFloat(r.litres_sold || 0);
      bucket.sxpRev += parseFloat(r.amount_ghs || 0);
    } else if (r.fuel_type === 'DXP') {
      bucket.dxp += parseFloat(r.litres_sold || 0);
      bucket.dxpRev += parseFloat(r.amount_ghs || 0);
    }
  });

  // Fields up to combined_daily_avg are the original Section 8 contract
  // (calendar-day basis) and are unchanged. Everything after is additive:
  // revenue totals/averages on the same basis, plus *_per_reported_day
  // figures that divide by days that actually have a meter entry — those
  // feed the weekly chart and the pace callout, where a short trailing
  // bucket or an in-progress month would otherwise read as a false slowdown.
  const weeks = buckets.map(b => {
    const reported = b.reportedDays.size;
    return {
      week: b.week,
      label: `Days ${b.startDay}–${b.endDay}`,
      days_in_bucket: b.daysInBucket,
      sxp_total: b.sxp,
      dxp_total: b.dxp,
      combined_total: b.sxp + b.dxp,
      sxp_daily_avg: b.sxp / b.daysInBucket,
      dxp_daily_avg: b.dxp / b.daysInBucket,
      combined_daily_avg: (b.sxp + b.dxp) / b.daysInBucket,
      sxp_rev_total: b.sxpRev,
      dxp_rev_total: b.dxpRev,
      combined_rev_total: b.sxpRev + b.dxpRev,
      sxp_rev_daily_avg: b.sxpRev / b.daysInBucket,
      dxp_rev_daily_avg: b.dxpRev / b.daysInBucket,
      combined_rev_daily_avg: (b.sxpRev + b.dxpRev) / b.daysInBucket,
      days_with_data: reported,
      sxp_litres_per_reported_day: reported ? b.sxp / reported : 0,
      dxp_litres_per_reported_day: reported ? b.dxp / reported : 0,
      combined_litres_per_reported_day: reported ? (b.sxp + b.dxp) / reported : 0,
    };
  });

  const monthSxpTotal = weeks.reduce((s, w) => s + w.sxp_total, 0);
  const monthDxpTotal = weeks.reduce((s, w) => s + w.dxp_total, 0);
  const monthSxpRev = weeks.reduce((s, w) => s + w.sxp_rev_total, 0);
  const monthDxpRev = weeks.reduce((s, w) => s + w.dxp_rev_total, 0);

  return {
    weeks,
    monthly: {
      number_of_weeks: weeks.length,
      sxp_weekly_avg: monthSxpTotal / weeks.length,
      dxp_weekly_avg: monthDxpTotal / weeks.length,
      combined_weekly_avg: (monthSxpTotal + monthDxpTotal) / weeks.length,
      sxp_rev_weekly_avg: monthSxpRev / weeks.length,
      dxp_rev_weekly_avg: monthDxpRev / weeks.length,
      combined_rev_weekly_avg: (monthSxpRev + monthDxpRev) / weeks.length,
    },
  };
}

// Fetches and computes everything needed to render one month's report.
// Called twice per request to GET /:month — once for the requested month,
// once for the previous month (month-over-month comparison). Both calls
// hit the same 6 tables live; nothing is read from generated_reports,
// because nothing in this codebase currently writes to it — see PRD open
// items / conversation history. Live re-computation is correct and cheap
// at this station's data volume (one station, a handful of report loads
// a month). Revisit if generated_reports.snapshot_json ever gets a write
// path and this becomes worth caching.
async function assembleReport(supabaseAdmin, month, frozen = null) {
  const { startDate, endDate } = monthDateRange(month);

  const { data: setup } = await supabaseAdmin
    .from('station_setup')
    .select('*')
    .single();

  const liveMargin = parseFloat(setup?.dealer_margin_per_litre || 0.30);
  // A closed month that was snapshotted keeps the margin rate it was first reported at, so a later
  // change to station_setup.dealer_margin_per_litre cannot silently rewrite old Dealer Earnings.
  const frozenMargin = frozen ? parseFloat(frozen.dealer_margin_per_litre) : NaN;
  const margin = Number.isFinite(frozenMargin) ? frozenMargin : liveMargin;

  // Lagged window for the tables affected by the one-day entry lag — see the
  // shiftDateBack/shiftDateForward comment above. Banking and expenses use the plain
  // calendar startDate/endDate, untouched.
  const laggedStart = shiftDateForward(startDate);
  const laggedEnd = shiftDateForward(endDate);

  const [
    meterRes, salesRes, bankingRes,
    creditRes, expensesRes, tankRes
  ] = await Promise.all([
    fetchAll(supabaseAdmin.from('pump_meter_readings').select('*').gte('reading_date', laggedStart).lte('reading_date', laggedEnd).order('reading_date', { ascending: true }).order('pump_id', { ascending: true }).order('fuel_type', { ascending: true })),
    fetchAll(supabaseAdmin.from('sales_book').select('*').gte('entry_date', laggedStart).lte('entry_date', laggedEnd).order('entry_date', { ascending: true })),
    // fetchBanking returns each day's row plus nib_deposits / umb_deposits arrays
    // (one entry per physical deposit slip) for Section 3. nib_ghs / umb_momo_ghs /
    // total_banked_ghs are unchanged, so Sections 5 and 12 read exactly as before.
    fetchBanking(supabaseAdmin, { start_date: startDate, end_date: endDate, ascending: true }),
    // .is('deleted_at', null) was missing here — the only one of these six
    // queries without it (compare expenses, one line below). credit_sales
    // is the one table among these with routine soft-delete traffic (see
    // reverse_credit_sale / edit_credit_sale in creditors.js, where an edit
    // is implemented as reverse-then-reinsert), so every deleted or edited
    // credit sale left a ghost row that still rendered here — the exact
    // duplicate/repeated-date rows seen in the August 2026 Section 4 report
    // (e.g. 08-02, 08-10, 08-16, 08-30 all show identical rows twice).
    // pump_meter_readings / sales_book / banking / tank_stock do NOT have a
    // deleted_at column at all (sales_book and banking hard-delete; meter
    // readings have no delete route) — do not add this filter to those,
    // it would throw a SQL error against a column that doesn't exist.
    fetchAll(supabaseAdmin.from('credit_sales').select('*, creditors(name)').gte('sale_date', laggedStart).lte('sale_date', laggedEnd).is('deleted_at', null).order('sale_date', { ascending: true })),
    fetchAll(supabaseAdmin.from('expenses').select('*').gte('expense_date', startDate).lte('expense_date', endDate).is('deleted_at', null).order('expense_date', { ascending: true })),
    // ORDER BY here is not cosmetic — summarizeStockMovement() below reads
    // rows[0] as "opening stock" and rows[length-1] as "closing stock".
    // Without a guaranteed date order, both are whatever the DB happened to
    // return first/last (insertion order), not actually day-1 and day-N.
    // This was already true before consolidation — moving it here just
    // means it's now wrong (or right) in exactly one place instead of two.
    fetchAll(supabaseAdmin.from('tank_stock').select('*').gte('stock_date', laggedStart).lte('stock_date', laggedEnd).order('stock_date', { ascending: true })),
  ]);

  // A failed read used to be treated as "no rows", so a dropped connection could
  // print a month with GHS 0 sales. A report is either complete or not produced.
  const reads = { 'meter book': meterRes, 'sales book': salesRes, banking: bankingRes, 'credit sales': creditRes, expenses: expensesRes, 'tank stock': tankRes };
  for (const [name, r] of Object.entries(reads)) {
    if (r.error) throw new Error(`Could not read ${name} for ${month}: ${r.error.message}`);
  }

  // Relabel the lagged tables' rows back onto business dates now that the
  // query window has done its job — everything downstream (totals, section
  // payloads, flags) reads these dates and must see Aug 1..Aug 31, not the
  // stored Aug 2..Sep 1. sort() after mapping because shifting can put a
  // trailing Sep-1-turned-Aug-31 row out of the date order the query
  // guaranteed on the original (stored) dates.
  const meterReadings = (meterRes.data || [])
    .map(r => ({ ...r, reading_date: shiftDateBack(r.reading_date) }))
    .sort((a, b) => a.reading_date.localeCompare(b.reading_date) || a.pump_id.localeCompare(b.pump_id) || a.fuel_type.localeCompare(b.fuel_type));
  const salesBook = (salesRes.data || [])
    .map(r => ({ ...r, entry_date: shiftDateBack(r.entry_date) }))
    .sort((a, b) => a.entry_date.localeCompare(b.entry_date));
  const banking = bankingRes.data || [];
  const creditSales = (creditRes.data || [])
    .map(r => ({ ...r, sale_date: shiftDateBack(r.sale_date) }))
    .sort((a, b) => a.sale_date.localeCompare(b.sale_date));
  const expenses = expensesRes.data || [];
  // Relabelled onto business dates like the meter rows, so every downstream date (e.g. the
  // worst-variance day in the flags) is the day the stock actually moved.
  const tankStock = (tankRes.data || [])
    .map(r => ({ ...r, stock_date: shiftDateBack(r.stock_date) }))
    .sort((a, b) => a.stock_date.localeCompare(b.stock_date) || String(a.tank_id).localeCompare(String(b.tank_id)));

  const totalSxpLitres = meterReadings.filter(r => r.fuel_type === 'SXP').reduce((s, r) => s + parseFloat(r.litres_sold || 0), 0);
  const totalDxpLitres = meterReadings.filter(r => r.fuel_type === 'DXP').reduce((s, r) => s + parseFloat(r.litres_sold || 0), 0);
  const totalLitres = totalSxpLitres + totalDxpLitres;
  const totalRevenue = salesBook.reduce((s, r) => s + parseFloat(r.total_sales_ghs || 0), 0);
  const dealerEarnings = totalLitres * margin;
  const totalExpenses = expenses.reduce((s, e) => s + parseFloat(e.amount_ghs || 0), 0);
  const netDealerProfit = dealerEarnings - totalExpenses;
  // Previously only computed client-side inside handleExportPDF — moved
  // here so Section 5 is the one place total_banked/total_credit live,
  // instead of being re-derived wherever a KPI needs them.
  const totalBanked = banking.reduce((s, b) => s + parseFloat(b.total_banked_ghs || 0), 0);
  const totalCredit = creditSales.reduce((s, c) => s + parseFloat(c.total_amount_ghs || 0), 0);

  const hasData = meterReadings.length > 0 || salesBook.length > 0 || banking.length > 0 ||
                  creditSales.length > 0 || expenses.length > 0 || tankStock.length > 0;

  return {
    month,
    has_data: hasData,
    setup: setup || null,
    station_name: setup?.station_name,
    dealer_margin_per_litre: margin,
    dealer_margin_live: liveMargin,
    margin_frozen: Number.isFinite(frozenMargin),
    section1_fuel_sales: meterReadings,
    section2_sales_book: salesBook,
    section3_banking: banking,
    section4_credit_sales: creditSales,
    section5_consolidated: {
      total_revenue: totalRevenue,
      total_sxp_litres: totalSxpLitres,
      total_dxp_litres: totalDxpLitres,
      total_litres: totalLitres,
      dealer_earnings: dealerEarnings,
      total_expenses: totalExpenses,
      net_dealer_profit: netDealerProfit,
      total_banked: totalBanked,
      total_credit: totalCredit,
    },
    section6_stock_movement: tankStock,
    section6_summary: summarizeStockMovement(tankStock),
    expenses_detail: expenses,
    section7_dealer_margin: {
      daily: meterReadings,
      total_litres: totalLitres,
      margin_per_litre: margin,
      total_earnings: dealerEarnings,
    },
    section8_volume_averages: computeVolumeAverages(meterReadings, month),
  };
}

// ══════════════════════════════════════════════════════════════════
// Report enhancements (Oct 2026) — revenue split, averages, headline
// callouts, variance reconciliation, creditor exposure, banking health,
// nozzle/meter checks, compliance pull-forward.
//
// Everything below is pure computation over rows already fetched (plus
// three small extra queries made in the route handler). Dates on meter /
// sales / credit rows are already BUSINESS dates (one-day lag corrected in
// assembleReport); banking, tank_stock, deliveries and creditor payments
// are on their raw dates, deliberately — see the lag note near the top.
// ══════════════════════════════════════════════════════════════════

// Guard rails. Defaults, same status as FLAG_THRESHOLDS: starting values to
// tune after real usage, not yet configuration.
const METER_LITRES_CEILING = 10000;   // litres on ONE nozzle row (a day, or a day-session) above this is implausible
const ZERO_LITRES_TOLERANCE = 0.5;     // net litres at or under this count as no sales
const METER_CONTINUITY_TOLERANCE = 0.05; // metres of drift allowed between a closing and the next opening
const BANKING_GAP_DAYS = 1;           // tolerated banking lag, in days of average sales
const BANKING_MIN_RUN_DAYS = 2;       // gap must persist MORE than this many consecutive days to be flagged
const VOLUME_TREND_BAND = 0.05;       // ±5% vs trailing average = growing/declining, else coasting
const WEEKLY_PACE_BAND = 0.03;        // ±3%/week slope (relative to the mean) = accelerating/slowing, else steady
const MIN_DAYS_FOR_WEEK_TREND = 3;    // a week bucket with fewer reported days is too thin to judge a trend by
const COMPLIANCE_HORIZON_DAYS = 60;

const nf = (n, d = 2) => num(n).toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
const signedNf = (n, d = 2) => {
  const v = Math.round(num(n) * 10 ** d) / 10 ** d;
  return `${v >= 0 ? '+' : '-'}${nf(Math.abs(v), d)}`;
};
const isImplausibleMeterRow = (r) => num(r.litres_sold) > METER_LITRES_CEILING || num(r.litres_sold) < 0;

function daysInMonthOf(month) {
  return new Date(Date.UTC(parseInt(month.slice(0, 4), 10), parseInt(month.slice(5, 7), 10), 0)).getUTCDate();
}

function daysBetween(fromStr, toStr) {
  const [fy, fm, fd] = fromStr.split('-').map(Number);
  const [ty, tm, td] = toStr.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
}

// ── A1/A2: fuel revenue split + averages ─────────────────────────
// Revenue here is meter-book revenue (litres x price, pump_meter_readings
// .amount_ghs) — NOT sales_book.total_sales_ghs, which also carries Merka
// Wood credit, genset, lubricant and till cash. The two are different
// numbers on purpose; the PDF labels them differently.
function computeRevenueSplit(meter, volumeAverages, month, rtt) {
  const sum = (fuel, field) => sumBy(meter.filter(r => r.fuel_type === fuel), field);
  const sxpL = sum('SXP', 'litres_sold'), dxpL = sum('DXP', 'litres_sold');
  const sxpR = sum('SXP', 'amount_ghs'), dxpR = sum('DXP', 'amount_ghs');
  const totL = sxpL + dxpL, totR = sxpR + dxpR;
  const daysReported = new Set(meter.map(r => r.reading_date)).size;
  const perDay = (v) => (daysReported > 0 ? v / daysReported : 0);
  const m = volumeAverages.monthly;
  return {
    days_reported: daysReported,
    days_in_month: daysInMonthOf(month),
    rtt_litres: rtt.litres,
    rtt_revenue_excluded: rtt.value,
    sxp: { litres: sxpL, revenue: sxpR, litres_pct: pct(sxpL, totL), revenue_pct: pct(sxpR, totR) },
    dxp: { litres: dxpL, revenue: dxpR, litres_pct: pct(dxpL, totL), revenue_pct: pct(dxpR, totR) },
    total: { litres: totL, revenue: totR },
    per_day: {
      sxp_litres: perDay(sxpL), sxp_revenue: perDay(sxpR),
      dxp_litres: perDay(dxpL), dxp_revenue: perDay(dxpR),
      combined_litres: perDay(totL), combined_revenue: perDay(totR),
    },
    per_week: {
      number_of_weeks: m.number_of_weeks,
      sxp_litres: m.sxp_weekly_avg, sxp_revenue: m.sxp_rev_weekly_avg,
      dxp_litres: m.dxp_weekly_avg, dxp_revenue: m.dxp_rev_weekly_avg,
      combined_litres: m.combined_weekly_avg, combined_revenue: m.combined_rev_weekly_avg,
    },
  };
}

// ── B3: headline callouts — plain sentences ──────────────────────
function computeHeadlines({ meter, volumeAverages, trend, month }) {
  const out = [];
  if (meter.length === 0) return out;

  // Best / worst day by revenue. Only days with revenue > 0 compete: a day
  // with rows but zero sales is a closed/unrecorded day, not "the worst day".
  const byDate = new Map();
  meter.forEach(r => {
    const d = byDate.get(r.reading_date) || { revenue: 0, litres: 0 };
    d.revenue += num(r.amount_ghs);
    d.litres += num(r.litres_sold);
    byDate.set(r.reading_date, d);
  });
  const days = Array.from(byDate, ([date, v]) => ({ date, ...v }));
  const live = days.filter(d => d.revenue > 0);
  const zeroDays = days.length - live.length;
  if (live.length > 2) { // with one or two days there is nothing to rank
    const best = live.reduce((a, b) => (b.revenue > a.revenue ? b : a));
    const worst = live.reduce((a, b) => (b.revenue < a.revenue ? b : a));
    out.push({ key: 'best_day', tone: 'positive', text: `Best day for sales: ${best.date}, GHS ${nf(best.revenue, 0)} from ${nf(best.litres, 0)} L.` });
    out.push({
      key: 'worst_day', tone: 'neutral',
      text: `Slowest day for sales: ${worst.date}, GHS ${nf(worst.revenue, 0)} from ${nf(worst.litres, 0)} L.` +
        (zeroDays > 0 ? ` ${zeroDays} day(s) with nothing sold are left out.` : ''),
    });
  }

  // Busiest / quietest pump by litres.
  const pumps = new Map();
  meter.forEach(r => {
    const p = pumps.get(r.pump_id) || { litres: 0, fuels: new Set() };
    p.litres += num(r.litres_sold);
    p.fuels.add(r.fuel_type);
    pumps.set(r.pump_id, p);
  });
  const pumpList = Array.from(pumps, ([pump_id, v]) => ({ pump_id, ...v })).sort((a, b) => b.litres - a.litres);
  const totalLitres = pumpList.reduce((s, p) => s + p.litres, 0);
  const pumpLabel = (p) => `${p.pump_id} sold ${nf(p.litres, 0)} L, ${nf(pct(p.litres, totalLitres) || 0, 0)}% of all fuel${p.fuels.size === 1 ? ` (${Array.from(p.fuels)[0] === 'SXP' ? 'Super' : 'Diesel'} only)` : ''}`;
  if (pumpList.length >= 2) {
    out.push({ key: 'busiest_pump', tone: 'neutral', text: `Busiest pump: ${pumpLabel(pumpList[0])}.` });
    out.push({ key: 'quietest_pump', tone: 'neutral', text: `Quietest pump: ${pumpLabel(pumpList[pumpList.length - 1])}.` });
  }

  // Volume vs trailing average — litres, not revenue (NPA price changes
  // distort revenue), and per reported day so an in-progress month compares
  // fairly with complete ones.
  const cur = (trend || []).find(t => t.month === month);
  // A handful of days says little about a month, on either side.
  const prior = (trend || []).filter(t => t.month !== month && t.days >= MIN_DAYS_TO_COMPARE);
  if (cur && cur.days >= MIN_DAYS_TO_COMPARE) {
    const perDay = (t) => (t.sxp_litres + t.dxp_litres) / t.days;
    if (prior.length === 0) {
      out.push({ key: 'volume_vs_trailing', tone: 'neutral', text: 'Volume trend: no earlier months on record to compare against.' });
    } else {
      const avgPrior = prior.reduce((s, t) => s + perDay(t), 0) / prior.length;
      const delta = avgPrior > 0 ? (perDay(cur) - avgPrior) / avgPrior : 0;
      const verdict = delta >= VOLUME_TREND_BAND ? 'growing' : delta <= -VOLUME_TREND_BAND ? 'declining' : 'about the same';
      out.push({
        key: 'volume_vs_trailing',
        tone: verdict === 'growing' ? 'positive' : verdict === 'declining' ? 'warning' : 'neutral',
        text: `Against earlier months: ${nf(perDay(cur), 0)} L a day, compared with ${nf(avgPrior, 0)} L a day ${prior.length === 1 ? 'the month before' : `over the ${prior.length} months before`}. ${verdict === 'about the same' ? 'About the same' : `${delta > 0 ? 'Up' : 'Down'} ${nf(Math.abs(delta) * 100, 1)}%`}.`,
      });
    }
  }

  // Week-over-week direction: least-squares slope over week buckets with
  // enough reported days, in litres per reported day (so the short trailing
  // bucket can't fake a slowdown).
  const usable = (volumeAverages.weeks || []).filter(w => w.days_with_data >= MIN_DAYS_FOR_WEEK_TREND);
  if (usable.length >= 3) {
    const ys = usable.map(w => w.combined_litres_per_reported_day);
    const n = ys.length;
    const meanY = ys.reduce((a, b) => a + b, 0) / n;
    const meanX = (n - 1) / 2;
    let sxy = 0, sxx = 0;
    ys.forEach((y, i) => { sxy += (i - meanX) * (y - meanY); sxx += (i - meanX) ** 2; });
    const slopePct = meanY > 0 ? (sxy / sxx) / meanY : 0;
    const verdict = slopePct >= WEEKLY_PACE_BAND ? 'accelerating' : slopePct <= -WEEKLY_PACE_BAND ? 'slowing' : 'steady';
    out.push({
      key: 'weekly_pace',
      tone: verdict === 'accelerating' ? 'positive' : verdict === 'slowing' ? 'warning' : 'neutral',
      text: `Through the month: ${nf(ys[0], 0)} L a day in week ${usable[0].week} and ${nf(ys[n - 1], 0)} L a day in week ${usable[n - 1].week}. Sales were ${verdict === 'accelerating' ? 'picking up' : verdict === 'slowing' ? 'slowing down' : 'steady'}.`,
    });
  } else {
    out.push({ key: 'weekly_pace', tone: 'neutral', text: `Weekly pace: fewer than 3 week buckets have ${MIN_DAYS_FOR_WEEK_TREND}+ reported days, too little to judge a direction.` });
  }
  return out;
}

// ── B4: variance reconciliation ──────────────────────────────────
// actual_variance is generated from delivery_litres, the MEASURED receipt,
// so a tanker shortage is already out of it — subtracting shortage again
// would double-count. Shortage only explains the gap between expected and
// actual variance. RTT is the real explainable component: tank_stock
// .litres_sold sums meter litres with no RTT netting, so fuel returned to
// the tank shows up as a positive variance of exactly that size.
//   unexplained = net tank variance - RTT litres
function computeVarianceReconciliation({ stockSummary, tankRowCount, meter, deliveries, deliveriesOk }) {
  if (tankRowCount === 0) return { available: false, reason: 'No tank stock readings recorded for this month.' };
  const rtt = (fuel) => sumBy(meter.filter(r => r.fuel_type === fuel), 'rtt_litres');
  const shortage = (fuel) => (deliveriesOk ? sumBy(deliveries.filter(d => d.fuel_type === fuel), 'shortage_litres') : null);
  const line = (fuel, s) => {
    const variance = s.variance;
    const r = rtt(fuel);
    return { variance, rtt: r, unexplained: variance - r, shortage: shortage(fuel), sold: s.sold };
  };
  const sxp = line('SXP', stockSummary.sxp);
  const dxp = line('DXP', stockSummary.dxp);
  const combined = {
    variance: sxp.variance + dxp.variance,
    rtt: sxp.rtt + dxp.rtt,
    unexplained: sxp.unexplained + dxp.unexplained,
    shortage: deliveriesOk ? sxp.shortage + dxp.shortage : null,
    sold: sxp.sold + dxp.sold,
  };
  const share = FLAG_THRESHOLDS.unexplainedVariancePct * combined.sold;
  const tolerance = Math.max(share, FLAG_THRESHOLDS.unexplainedVarianceLitres);
  const review = Math.abs(combined.unexplained) > tolerance;
  const text = `Of the ${signedNf(combined.variance)} L net tank variance, ${nf(combined.rtt)} L is explained by RTT, leaving ${signedNf(combined.unexplained)} L unexplained` +
    ` (${review ? 'above' : 'within'} the ${nf(tolerance, 0)} L tolerance${tolerance === share ? `, ${nf(FLAG_THRESHOLDS.unexplainedVariancePct * 100, 1)}% of litres sold` : ''}).`;
  return {
    available: true, sxp, dxp, combined, tolerance_litres: tolerance, needs_review: review,
    shortage_available: deliveriesOk, text,
  };
}

// ── B5: creditor exposure ────────────────────────────────────────
// Flow-based. creditors.current_balance_ghs holds only today's balance, so
// opening/closing balances are shown ONLY when the report month is the
// current one (opening is then closing - net change, an estimate: the
// payment RPC clamps at zero, so an overpayment makes it slightly off).
function computeCreditorExposure({ creditors, creditSales, payments, paymentsOk, postCredits, postPayments, postOk, salesBookMerka, salesBook = [], totalRevenue, isCurrentMonth, frozenBalances = null, daysBasis = 30 }) {
  const rows = [];
  const totalCreditAll = sumBy(creditSales, 'total_amount_ghs');
  (creditors || []).forEach(c => {
    const credits = sumBy(creditSales.filter(s => s.creditor_id === c.id), 'total_amount_ghs');
    const paid = paymentsOk ? sumBy(payments.filter(p => p.creditor_id === c.id), 'amount_ghs') : null;
    const balance = num(c.current_balance_ghs);
    const net = paymentsOk ? credits - paid : null;
    // Month-end balance, rebuilt from today's balance by undoing everything
    // recorded AFTER the month: closing = today - later credit + later payments.
    // This is what makes a just-closed month (the usual case: the report is
    // read in the first days of the next month) show real balances.
    let liveClosing = null;
    if (postOk) {
      const later = sumBy(postCredits.filter(s => s.creditor_id === c.id), 'total_amount_ghs');
      const laterPaid = sumBy(postPayments.filter(p => p.creditor_id === c.id), 'amount_ghs');
      liveClosing = Math.max(0, balance - later + laterPaid);
    } else if (isCurrentMonth) liveClosing = balance;
    // A closed month that was snapshotted shows the balance frozen at the time, so the report is
    // reproducible; liveClosing is kept alongside to show whether later records have moved it.
    const frozenClosing = frozenBalances && frozenBalances[c.id] !== undefined ? num(frozenBalances[c.id]) : null;
    const closing = frozenClosing !== null ? frozenClosing : liveClosing;
    if (credits === 0 && !(paid > 0) && !(closing > 0)) return;
    const limit = num(c.credit_limit_ghs);
    rows.push({
      creditor_id: c.id,
      name: c.name,
      credit_sales: credits,
      payments: paid,
      net_change: net,
      direction: net === null ? 'unknown' : net > 0.005 ? 'growing' : net < -0.005 ? 'shrinking' : 'flat',
      collection_rate_pct: paymentsOk ? pct(paid, credits) : null,
      closing_balance: closing,
      opening_balance_est: closing !== null && paymentsOk ? Math.max(0, closing - net) : null,
      credit_limit: limit,
      utilisation_pct: closing !== null ? pct(closing, limit) : null,
      // Credit risk views. Days outstanding = balance / average daily credit sales: roughly how many
      // days of this creditor's buying the unpaid balance represents.
      days_outstanding: closing !== null && credits > 0 ? closing / (credits / daysBasis) : null,
      share_of_credit_pct: pct(credits, totalCreditAll),
      // A balance with no limit means the limit warning can never fire for this creditor.
      limit_missing: closing !== null && closing > 0 && limit <= 0,
      balance_frozen: frozenClosing !== null,
      live_closing_balance: liveClosing,
      frozen_drift: frozenClosing !== null && liveClosing !== null ? liveClosing - frozenClosing : null,
    });
  });
  const totalCredit = totalCreditAll;
  // Per-day comparison of the Sales Book credit column with the credit_sales entries, so a gap is
  // reported with the date(s) it comes from rather than only as a monthly total.
  const gapByDate = {};
  (salesBook || []).forEach(sb => { gapByDate[sb.entry_date] = (gapByDate[sb.entry_date] || 0) + num(sb.merka_wood_ghs); });
  creditSales.forEach(cs => { gapByDate[cs.sale_date] = (gapByDate[cs.sale_date] || 0) - num(cs.total_amount_ghs); });
  const creditGapDays = Object.entries(gapByDate)
    .filter(([, v]) => Math.abs(v) > 1)
    .map(([date, v]) => ({ date, gap: v }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    payments_available: paymentsOk,
    balances_available: postOk || isCurrentMonth,
    is_current_month: isCurrentMonth,
    creditors: rows,
    total_credit_sales: totalCredit,
    sales_book_merka: salesBookMerka,
    // Sales Book credit column (stored as merka_wood_ghs, now the total of
    // ALL creditors) vs the credit_sales table. They should match;
    // a gap means one of the two was keyed wrong, and the creditor balance
    // follows credit_sales, not the Sales Book.
    credit_source_gap: salesBookMerka - totalCredit,
    credit_source_gap_days: creditGapDays,
    top_creditor_share_pct: rows.length > 0 ? Math.max(...rows.map(r => r.share_of_credit_pct || 0)) : null,
    days_basis: daysBasis,
    credit_share_of_revenue_pct: pct(totalCredit, totalRevenue),
    revenue_basis: 'Sales Book total (all channels)',
  };
}

// ── B6: banking health ───────────────────────────────────────────
// Deliberately NOT banking.variance_vs_sales: that column is computed once
// at write time against the same raw entry_date, so it goes stale when sales
// are entered or edited later and ignores the one-day lag on sales dates.
// Recomputed here on business dates. Merka Wood credit is removed from the
// sales side first — it is credit, never deposited.
//
// Method: a running gap, cumulative (sales - Merka) minus cumulative banked,
// day by day. A single late deposit self-corrects within a day or two and is
// not flagged; a gap above BANKING_GAP_DAYS of average daily sales that
// persists for more than BANKING_MIN_RUN_DAYS consecutive days is.
function computeBankingHealth({ salesBook, banking, month, payments, paymentsOk }) {
  if (salesBook.length === 0 && banking.length === 0) return { available: false, reason: 'No Sales Book or banking entries for this month.' };
  const grossSales = sumBy(salesBook, 'total_sales_ghs');
  const merka = sumBy(salesBook, 'merka_wood_ghs');
  // Creditors pay their credit through the same bank/MoMo accounts, so those
  // payments are deposits that no sale explains. On the real September data
  // banked exceeded (sales - Merka credit) by ~GHS 532k before this was added.
  const merkaPaid = paymentsOk ? sumBy(payments, 'amount_ghs') : 0;
  const expected = grossSales - merka + merkaPaid;
  const banked = sumBy(banking, 'total_banked_ghs');

  const salesByDate = {}; const bankedByDate = {};
  salesBook.forEach(s => { salesByDate[s.entry_date] = (salesByDate[s.entry_date] || 0) + num(s.total_sales_ghs) - num(s.merka_wood_ghs); });
  if (paymentsOk) payments.forEach(p => { salesByDate[p.payment_date] = (salesByDate[p.payment_date] || 0) + num(p.amount_ghs); });
  banking.forEach(b => { bankedByDate[b.entry_date] = (bankedByDate[b.entry_date] || 0) + num(b.total_banked_ghs); });

  const salesDays = new Set(salesBook.map(s => s.entry_date)).size;
  const avgDaily = salesDays > 0 ? (grossSales - merka) / salesDays : 0;
  const threshold = avgDaily * BANKING_GAP_DAYS;
  const lastDate = [...Object.keys(salesByDate), ...Object.keys(bankedByDate)].sort().pop();
  const lastDay = lastDate ? parseInt(lastDate.slice(8, 10), 10) : 0;

  const windows = [];
  let cumSales = 0, cumBanked = 0, run = null;
  const series = []; // running totals, for the chart
  const closeRun = () => {
    if (run && run.days > BANKING_MIN_RUN_DAYS) windows.push({ from: run.from, to: run.to, days: run.days, peak_gap_ghs: run.peak });
    run = null;
  };
  if (threshold > 0) {
    for (let d = 1; d <= lastDay; d++) {
      const date = `${month}-${String(d).padStart(2, '0')}`;
      cumSales += salesByDate[date] || 0;
      cumBanked += bankedByDate[date] || 0;
      series.push({ date, expected: cumSales, banked: cumBanked });
      const gap = cumSales - cumBanked;
      if (gap > threshold) {
        if (!run) run = { from: date, to: date, days: 0, peak: 0 };
        run.to = date; run.days += 1; run.peak = Math.max(run.peak, gap);
      } else closeRun();
    }
    closeRun();
  }

  return {
    available: true,
    payments_available: paymentsOk,
    gross_sales: grossSales,
    merka_credit: merka,
    merka_payments: merkaPaid,
    expected_banked: expected,
    total_banked: banked,
    gap: expected - banked,
    avg_daily_sales: avgDaily,
    threshold_ghs: threshold,
    flagged_windows: windows,
    series,
    note: 'Deposits made early next month for the last days of this month are not in this month, and early-month deposits may belong to last month. Every creditor payment is assumed to be deposited; a payment kept as cash would show as a shortfall.',
  };
}

// ── B7 + guardrails: nozzle checks and meter data quality ────────
function computeMeterChecks(meter) {
  // "No sales" means NET of RTT: on 3 Sep P3 DXP dispensed 10.22 L and returned
  // 10.22 L — a nozzle test, not a sale — so it counts as a no-sales day.
  const net = (r) => num(r.litres_sold) - num(r.rtt_litres);
  // <= not |x| <=: RTT recorded against a nozzle that sold nothing nets NEGATIVE, and that is still no sales.
  const isZero = (v) => v <= ZERO_LITRES_TOLERANCE;
  const stationDates = Array.from(new Set(meter.map(r => r.reading_date))).sort();
  const dayTotal = {};
  meter.forEach(r => { dayTotal[r.reading_date] = (dayTotal[r.reading_date] || 0) + net(r); });
  const closedDates = stationDates.filter(d => isZero(dayTotal[d]));
  const closed = new Set(closedDates);
  const live = stationDates.filter(d => !closed.has(d));

  const nozzles = new Map();
  meter.forEach(r => {
    const key = `${r.pump_id}|${r.fuel_type}`;
    if (!nozzles.has(key)) nozzles.set(key, { pump_id: r.pump_id, fuel_type: r.fuel_type, byDate: new Map(), rows: [] });
    const n = nozzles.get(key);
    n.byDate.set(r.reading_date, (n.byDate.get(r.reading_date) || 0) + net(r));
    n.rows.push(r);
  });
  const ordered = Array.from(nozzles.values()).sort((a, b) => a.pump_id.localeCompare(b.pump_id) || a.fuel_type.localeCompare(b.fuel_type));

  // Fuel-level: every nozzle of a fuel at zero/absent on a trading day is not
  // a nozzle problem, it is that fuel not being sold at all (e.g. 13-14 Sep:
  // SXP on both P1 and P2 while DXP traded) — most likely the tank ran dry.
  // Reported once per fuel and removed from the per-nozzle lists.
  const fuelZeroDays = [];
  const TANK_OF = { SXP: 'Tank A', DXP: 'Tank B' };
  ['SXP', 'DXP'].forEach(fuel => {
    const group = ordered.filter(n => n.fuel_type === fuel);
    if (group.length < 2) return;
    const dates = live.filter(d => group.every(n => !n.byDate.has(d) || isZero(n.byDate.get(d))) && group.some(n => n.byDate.has(d)));
    if (dates.length) fuelZeroDays.push({ fuel_type: fuel, tank: TANK_OF[fuel] || null, dates });
  });
  const coveredBy = (fuel) => new Set((fuelZeroDays.find(f => f.fuel_type === fuel) || { dates: [] }).dates);

  const zeroNozzles = []; const continuityBreaks = [];
  ordered.forEach(n => {
    const covered = coveredBy(n.fuel_type);
    const zero_dates = live.filter(d => !covered.has(d) && n.byDate.has(d) && isZero(n.byDate.get(d)));
    const missing_dates = live.filter(d => !n.byDate.has(d) && !covered.has(d));
    if (zero_dates.length || missing_dates.length) zeroNozzles.push({ pump_id: n.pump_id, fuel_type: n.fuel_type, zero_dates, missing_dates });

    // Meter continuity: each reading's opening must equal the previous
    // reading's closing on the same nozzle. A genuine replacement/reset
    // WILL show here — it is reported, not suppressed; the reader decides.
    const rowsSorted = [...n.rows].sort((a, b) => a.reading_date.localeCompare(b.reading_date) || num(a.session_number || 1) - num(b.session_number || 1));
    for (let i = 1; i < rowsSorted.length; i++) {
      const prevClose = num(rowsSorted[i - 1].closing_meter);
      const open = num(rowsSorted[i].opening_meter);
      if (Math.abs(open - prevClose) > METER_CONTINUITY_TOLERANCE) {
        continuityBreaks.push({ date: rowsSorted[i].reading_date, pump_id: n.pump_id, fuel_type: n.fuel_type, previous_closing: prevClose, opening: open, jump: open - prevClose });
      }
    }
  });

  // Implausible single-row litres. Flagged, NOT silently dropped and NOT
  // silently included: totals are left as recorded and the reader is told
  // exactly which rows to distrust.
  const implausible = meter
    .filter(isImplausibleMeterRow)
    .map(r => ({
      date: r.reading_date, pump_id: r.pump_id, fuel_type: r.fuel_type, litres: num(r.litres_sold),
      opening_meter: num(r.opening_meter), closing_meter: num(r.closing_meter),
      issue: num(r.litres_sold) < 0 ? 'negative' : 'above_ceiling',
    }));

  return {
    ceiling_litres: METER_LITRES_CEILING,
    fuel_zero_days: fuelZeroDays,
    zero_nozzles: zeroNozzles,
    closed_dates: closedDates,
    reported_days: stationDates.length,
    implausible_rows: implausible,
    continuity_breaks: continuityBreaks,
  };
}

// ── B8: compliance pull-forward ──────────────────────────────────
function computeComplianceExpiry({ compliance, today }) {
  const items = (compliance || [])
    .filter(c => c.status !== 'archived' && c.expiry_date)
    .map(c => {
      const days_left = daysBetween(today, c.expiry_date);
      return {
        certificate_name: c.certificate_name, issuing_authority: c.issuing_authority || null,
        expiry_date: c.expiry_date, days_left,
        severity: days_left < 0 ? 'critical' : days_left <= 30 ? 'warning' : 'notice',
      };
    })
    .filter(c => c.days_left <= COMPLIANCE_HORIZON_DAYS)
    .sort((a, b) => a.days_left - b.days_left);
  return { as_of: today, horizon_days: COMPLIANCE_HORIZON_DAYS, items };
}

// Extra cover-page flags from the new analyses. Same shape as computeFlags.
function buildExtraFlags({ variance, creditorExposure, banking, meterChecks, isCurrentMonth, expensesTotal = 0, hasMeterData = false, marginNote = null }) {
  const flags = [];
  const d = (n) => Math.abs(n) >= 1000 ? nf(n, 0) : nf(n);

  if (meterChecks.implausible_rows.length > 0) {
    const first = meterChecks.implausible_rows[0];
    flags.push({
      severity: 'critical',
      message: `${meterChecks.implausible_rows.length} meter reading(s) cannot be right, starting with ${first.pump_id} ${first.fuel_type} on ${first.date} (${nf(first.litres)} L). The totals still include them, see Checks.`,
    });
  }
  if (meterChecks.continuity_breaks.length > 0) {
    const first = meterChecks.continuity_breaks[0];
    flags.push({
      severity: 'warning',
      message: `${meterChecks.continuity_breaks.length} time(s) an opening reading did not match the closing before it, starting with ${first.pump_id} ${first.fuel_type} on ${first.date}. A replaced meter also shows here, see Checks.`,
    });
  }
  if (variance && variance.available && variance.needs_review) {
    flags.push({ severity: 'warning', message: `${nf(Math.abs(variance.combined.unexplained), 0)} L of fuel is ${variance.combined.unexplained < 0 ? 'missing' : 'extra'} with no explanation, more than is normal for a month like this, see Stock.` });
  }
  (creditorExposure.creditors || []).forEach(c => {
    if (c.direction === 'growing') {
      flags.push({ severity: 'warning', message: `${c.name} owes GHS ${d(c.net_change)} more than when the month began. ${c.payments > 0 ? `They took GHS ${d(c.credit_sales)} on credit and paid GHS ${d(c.payments)}` : 'They paid nothing this month'}.` });
    }
    // The current month's limit check already comes from computeFlags;
    // for a past month this is the only place it is raised.
    if (!isCurrentMonth && c.utilisation_pct !== null && c.utilisation_pct >= FLAG_THRESHOLDS.creditorExposurePct * 100) {
      flags.push({ severity: 'warning', message: `${c.name} had used about ${nf(c.utilisation_pct, 0)}% of the credit limit by the end of the month (about GHS ${d(c.closing_balance)}).` });
    }
  });
  if (Math.abs(creditorExposure.credit_source_gap) > 1) {
    const gd = creditorExposure.credit_source_gap_days || [];
    const where = gd.length > 0
      ? ` Check ${gd.length === 1 ? 'this date' : 'these dates'}: ${gd.slice(0, 4).map(g => `${g.date} (${signedNf(g.gap)})`).join(', ')}${gd.length > 4 ? ` (+${gd.length - 4} more)` : ''}.`
      : '';
    flags.push({ severity: 'warning', message: `The sales book has GHS ${d(creditorExposure.sales_book_merka)} on credit but the credit sales add up to GHS ${d(creditorExposure.total_credit_sales)}. One was typed wrong.${where} See Credit.` });
  }
  (creditorExposure.creditors || []).forEach(c => {
    if (c.limit_missing) {
      flags.push({ severity: 'warning', message: `${c.name} owes about GHS ${d(c.closing_balance)} and has no credit limit. Set one on the Creditors page so there is a warning in time.` });
    }
    if (c.balance_frozen && c.frozen_drift !== null && Math.abs(c.frozen_drift) > 1) {
      flags.push({ severity: 'notice', message: `${c.name} is shown owing GHS ${d(c.closing_balance)}, the balance saved when this month was first reported. Today's records make it GHS ${d(c.live_closing_balance)}, because of a later correction or overpayment.` });
    }
  });
  if (hasMeterData && expensesTotal === 0) {
    flags.push({ severity: 'warning', message: 'No expenses are entered for this month, so the margin shown is before expenses. Enter wages, power and other costs to see what is really left.' });
  }
  if (marginNote) flags.push({ severity: 'notice', message: marginNote });
  if (banking && banking.available && banking.flagged_windows.length > 0) {
    const w = banking.flagged_windows[0];
    flags.push({ severity: 'warning', message: `Banking ran behind sales from ${w.from} to ${w.to}, by GHS ${d(w.peak_gap_ghs)} at the most, see Money.` });
  }
  (meterChecks.fuel_zero_days || []).forEach(f => {
    flags.push({ severity: 'warning', message: `No ${f.fuel_type === 'SXP' ? 'Super' : 'Diesel'} was sold on ${f.dates.length} day(s) while the station was open. Check whether ${f.tank || 'the tank'} ran out, see Checks.` });
  });
  const zeros = meterChecks.zero_nozzles.filter(n => n.zero_dates.length > 0);
  if (zeros.length > 0) {
    flags.push({ severity: 'warning', message: `${zeros.length} nozzle(s) sold nothing on some days the station was open (${zeros.map(n => `${n.pump_id} ${n.fuel_type}`).join(', ')}), see Checks.` });
  }
  return flags;
}

// Assembles every new block for the current month's payload.
// Price rows dated inside the month whose price DIFFERS from the one in force just before them. A row that only
// restates the current price (or the very first price ever entered) is not a change.
function priceChangesInMonth(priceRows, month) {
  const { startDate, endDate } = monthDateRange(month);
  const sorted = (priceRows || []).slice().sort((a, b) =>
    String(a.effective_date).localeCompare(String(b.effective_date)) || String(a.effective_time || '').localeCompare(String(b.effective_time || '')));
  const last = {};
  const changes = [];
  sorted.forEach(r => {
    const price = num(r.price_per_litre);
    const prev = last[r.fuel_type];
    if (r.effective_date >= startDate && r.effective_date <= endDate && prev !== undefined && Math.abs(prev - price) > 1e-9) {
      changes.push({ date: r.effective_date, time: r.effective_time || null, fuel_type: r.fuel_type, price, previous_price: prev });
    }
    last[r.fuel_type] = price;
  });
  return changes;
}

function buildEnhancements({ month, current, trend, creditors, payments, paymentsOk, postCredits, postPayments, postOk, deliveries, deliveriesOk, compliance, today, frozen = null, priceRows = [] }) {
  const meter = current.section1_fuel_sales;
  const isCurrentMonth = month === today.slice(0, 7);

  // Every NEW revenue figure is net of RTT (see netOfRtt). The report's
  // existing sections are untouched.
  const netMeter = meter.map(r => ({ ...r, amount_ghs: netOfRtt(r) }));
  const rtt = { litres: sumBy(meter, 'rtt_litres'), value: sumBy(meter, 'amount_ghs') - sumBy(netMeter, 'amount_ghs') };
  const revenueSplit = computeRevenueSplit(netMeter, computeVolumeAverages(netMeter, month), month, rtt);

  const variance = computeVarianceReconciliation({
    stockSummary: current.section6_summary,
    tankRowCount: current.section6_stock_movement.length,
    meter, deliveries, deliveriesOk,
  });
  const creditorExposure = computeCreditorExposure({
    creditors, creditSales: current.section4_credit_sales, payments, paymentsOk,
    postCredits, postPayments, postOk,
    salesBookMerka: sumBy(current.section2_sales_book, 'merka_wood_ghs'),
    salesBook: current.section2_sales_book,
    totalRevenue: current.section5_consolidated.total_revenue, isCurrentMonth,
    frozenBalances: frozen && frozen.creditor_balances ? frozen.creditor_balances : null,
    daysBasis: isCurrentMonth ? Math.max(1, parseInt(today.slice(8, 10), 10)) : daysInMonthOf(month),
  });
  const banking = computeBankingHealth({ salesBook: current.section2_sales_book, banking: current.section3_banking, month, payments, paymentsOk });
  const meterChecks = computeMeterChecks(meter);

  // Headline callouts and the weekly chart are computed WITHOUT rows that
  // failed the plausibility check: a single corrupted reading would
  // otherwise become "best day of the month" and "busiest pump". Report
  // totals elsewhere stay as recorded (and are flagged) - only these
  // interpretive views drop the rows, and say so.
  const excluded = meter.filter(isImplausibleMeterRow).length;
  const cleanNet = excluded > 0 ? netMeter.filter(r => !isImplausibleMeterRow(r)) : netMeter;
  const cleanAverages = excluded > 0 ? computeVolumeAverages(cleanNet, month) : computeVolumeAverages(netMeter, month);
  const headlines = computeHeadlines({ meter: cleanNet, volumeAverages: cleanAverages, trend, month });
  if (excluded > 0) {
    headlines.unshift({ key: 'excluded_rows', tone: 'warning', text: `Left out of these highlights: ${excluded} meter reading(s) that cannot be right, see Checks. The totals still include them.` });
  }

  return {
    fuel_revenue_split: { ...revenueSplit, implausible_rows_included: excluded },
    weekly_chart: { weeks: cleanAverages.weeks, excluded_rows: excluded },
    section9_headlines: headlines,
    section10_variance_reconciliation: variance,
    section11_creditor_exposure: creditorExposure,
    section12_banking_health: banking,
    section13_meter_checks: meterChecks,
    section14_compliance_expiry: computeComplianceExpiry({ compliance, today }),
    generated_on: today,
    // Price changes effective inside the month (from fuel_prices, the approved history), used to mark
    // the daily chart. Not inferred from amount / litres.
    price_changes: priceChangesInMonth(priceRows, month),
    extra_flags: buildExtraFlags({
      variance, creditorExposure, banking, meterChecks, isCurrentMonth,
      expensesTotal: current.section5_consolidated.total_expenses,
      hasMeterData: meter.length > 0,
      marginNote: current.margin_frozen && Math.abs(current.dealer_margin_live - current.dealer_margin_per_litre) > 1e-9
        ? `Dealer margin for this month is frozen at GHS ${current.dealer_margin_per_litre}/L (the rate when it was first reported); the current setting is GHS ${current.dealer_margin_live}/L and does not change this month's figures.`
        : null,
    }),
  };
}

// ── Month-close snapshot ─────────────────────────────────────────
// generated_reports existed but nothing wrote to it. The first time a CLOSED month is generated, the
// few figures that are NOT safely re-derivable later are frozen: the dealer margin rate (a single
// current value in station_setup, no history), each creditor's month-end balance (rebuilt from today's
// balance and clamped at zero, so an overpayment can skew it) and the prices effective in the month.
// Everything else stays live on purpose: correcting a month's Sales Book or meter rows (e.g. backfilling
// a missing channel) must flow into that month's report, not be locked out by an old snapshot.
// To re-freeze a month, delete its row in generated_reports (is_preliminary = false) and regenerate.
async function loadFrozen(supabaseAdmin, month) {
  try {
    const { data, error } = await supabaseAdmin
      .from('generated_reports')
      .select('snapshot_json')
      .eq('report_month', `${month}-01`)
      .eq('is_preliminary', false)
      .order('generated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data || !data.snapshot_json) return null;
    return data.snapshot_json.frozen || null;
  } catch (e) {
    console.error('Report snapshot read failed:', e.message);
    return null;
  }
}

async function saveFrozen(supabaseAdmin, month, userId, frozen) {
  try {
    const { error } = await supabaseAdmin.from('generated_reports').insert({
      report_month: `${month}-01`,
      generated_by: userId || null,
      is_auto: false,
      is_preliminary: false,
      snapshot_json: { version: 1, captured_at: new Date().toISOString(), frozen },
      notes: 'Captured automatically the first time this closed month was generated: dealer margin rate, creditor month-end balances, prices in the month.',
    });
    // 23505 = another request froze the same month first (partial unique index) — nothing to do.
    if (error && error.code !== '23505') console.error('Report snapshot write failed:', error.message);
  } catch (e) {
    console.error('Report snapshot write failed:', e.message);
  }
}

// GET /api/reports
router.get('/', authenticate, adminOrManager, async (req, res) => {
  try {
    const { data, error } = await req.supabaseAdmin
      .from('generated_reports')
      .select('*')
      .order('report_month', { ascending: false });
    if (error) return dbError(res, error);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch reports' });
  }
});

// Everything the report says about one month. The annual report is made of these, one for each
// month, so the two can never disagree. `once` lets a caller that builds several months read
// each of them a single time; `trend: false` leaves out the four older months of the chart.
async function buildMonth(db, month, { userId = null, today, trend = true, once = (key, read) => read() }) {
  const prevMonth = previousMonthKey(month);
  // The month itself and the one before are already read in full below.
  const trendMonths = lastNMonths(month, 6);
  const olderMonths = trend ? trendMonths.filter(m => m !== month && m !== prevMonth) : [];
  const { startDate, endDate } = monthDateRange(month);

  // Snapshots (if any) are read first: a frozen margin changes what assembleReport computes.
  const [frozen, frozenPrev] = await Promise.all([
    once(`frozen ${month}`, () => loadFrozen(db, month)),
    once(`frozen ${prevMonth}`, () => loadFrozen(db, prevMonth)),
  ]);

  const [current, previous, creditorsRes, complianceRes, deliveriesRes, paymentsRes, postCreditsRes, postPaymentsRes, priceRes, attendantsRes, ...olderTrend] = await Promise.all([
    once(month, () => assembleReport(db, month, frozen)),
    once(prevMonth, () => assembleReport(db, prevMonth, frozenPrev)),
    // creditors / compliance_certificates / creditor_payments all carry deleted_at — filtered.
    db.from('creditors').select('id, name, current_balance_ghs, credit_limit_ghs, is_active').is('deleted_at', null),
    db.from('compliance_certificates').select('certificate_name, issuing_authority, expiry_date, alert_days_before, status').is('deleted_at', null),
    // tanker_deliveries has NO deleted_at column — do not add that filter.
    // A delivery is logged on its real arrival date D and counted by the tank stock entry
    // dated D+1 (see tankstock.js). The report's tank rows are the lagged window, i.e. business
    // days [startDate, endDate], so the deliveries that feed them are the plain calendar month
    // delivery_date in [startDate, endDate] — a truck arriving on the last day of the month
    // belongs to the same month as the tank row that counts it.
    db.from('tanker_deliveries').select('delivery_date, fuel_type, tank_id, bol_number, truck_registration, expected_litres, actual_litres, shortage_litres').gte('delivery_date', startDate).lte('delivery_date', endDate).order('delivery_date', { ascending: true }),
    // Payments are not part of the one-day entry lag (only meter / sales / credit_sales are).
    db.from('creditor_payments').select('creditor_id, payment_date, amount_ghs, payment_method, reference').gte('payment_date', startDate).lte('payment_date', endDate).is('deleted_at', null).order('payment_date', { ascending: true }),
    // Everything recorded AFTER the month, to rebuild the month-end creditor balance
    // from today's balance. credit_sales rides the one-day lag, payments do not.
    fetchAll(db.from('credit_sales').select('id, creditor_id, total_amount_ghs').gt('sale_date', shiftDateForward(endDate)).is('deleted_at', null)),
    fetchAll(db.from('creditor_payments').select('id, creditor_id, amount_ghs').gt('payment_date', endDate).is('deleted_at', null)),
    // fuel_prices is the approved price history (small table), read up to month-end so a row inside the month can be
    // compared with the price in force before it; select('*') so this still works if effective_time is absent.
    db.from('fuel_prices').select('*').lte('effective_date', endDate).order('effective_date', { ascending: true }),
    // Inactive attendants stay in: they may have worked this month.
    db.from('attendants').select('id, name'),
    ...olderMonths.map(m => getMonthlyFuelRevenue(db, m)),
  ]);
  const trendResults = [
    ...olderTrend,
    summariseMonth(prevMonth, previous.section1_fuel_sales),
    summariseMonth(month, current.section1_fuel_sales),
  ];
  if (creditorsRes.error) throw new Error(`Could not read creditors: ${creditorsRes.error.message}`);

  const isCurrentMonth = month === today.slice(0, 7);
  const enh = buildEnhancements({
    month, current, trend: trendResults,
    creditors: creditorsRes.data || [],
    payments: paymentsRes.data || [], paymentsOk: !paymentsRes.error,
    postCredits: postCreditsRes.data || [], postPayments: postPaymentsRes.data || [],
    postOk: !postCreditsRes.error && !postPaymentsRes.error,
    deliveries: deliveriesRes.data || [], deliveriesOk: !deliveriesRes.error,
    compliance: complianceRes.data || [],
    today, frozen,
    priceRows: priceRes.error ? [] : (priceRes.data || []),
  });
  const { extra_flags, ...enhSections } = enh;

  const severityRank = { critical: 0, warning: 1, positive: 2, notice: 3 };
  // Sales Book revenue is only comparable month to month when both months recorded the cash channel
  // the same way (see computeFlags).
  const hasCash = (rows) => sumBy(rows, 'physical_cash_ghs') > 0;
  const prevCash = hasCash(previous.section2_sales_book);
  const curCash = hasCash(current.section2_sales_book);
  const salesBookComparable = prevCash === curCash;
  const salesBookGap = prevCash === curCash ? null
    : (prevCash ? 'this month\'s Sales Book has no cash entries yet' : 'last month\'s Sales Book has no cash entries');
  const daysOf = (r) => new Set(r.section1_fuel_sales.filter(x => num(x.litres_sold) > 0).map(x => x.reading_date)).size;
  const comparison = compareMonths({
    current: current.section5_consolidated,
    previous: previous.has_data ? previous.section5_consolidated : null,
    currentDays: daysOf(current), previousDays: daysOf(previous),
    salesBookComparable, isCurrentMonth,
  });
  const creditorName = new Map((creditorsRes.data || []).map(c => [c.id, c.name]));
  const creditorPayments = (paymentsRes.data || []).map(p => ({ ...p, name: creditorName.get(p.creditor_id) || 'Unknown creditor' }));
  const insights = buildInsights({
    meter: current.section1_fuel_sales, sales: current.section2_sales_book, expenses: current.expenses_detail,
    tankStock: current.section6_stock_movement, deliveries: deliveriesRes.data || [],
    margin: current.dealer_margin_per_litre, isCurrentMonth, daysInMonth: daysInMonthOf(month),
    attendants: attendantsRes.data || [], month, today,
  });
  const behind = insights.days_behind;
  const lateFlags = behind ? [{ severity: 'critical', message: `No meter readings are entered for ${behind.from} to ${behind.to}, ${behind.count} days. Every total in this report is too low until they are.` }] : [];
  const flags = computeFlags({
    current, comparison,
    previousSection5: previous.has_data ? previous.section5_consolidated : null,
    salesBookComparable, salesBookGap,
    creditors: creditorsRes.data || [],
    compliance: complianceRes.data || [],
    today, isCurrentMonth,
  }).concat(extra_flags, lateFlags).sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

  // Freeze a closed month the first time it is generated (never the current month, never twice).
  // Wait a few days past month-end first: the last business day is entered the morning after (and
  // credit sales / payments for it later still), so freezing on the 1st would lock in a balance that
  // is still missing the final day's entries.
  const earliestFreeze = shiftDateForward(shiftDateForward(shiftDateForward(shiftDateForward(endDate))));
  if (!frozen && today >= earliestFreeze && current.has_data && enhSections.section11_creditor_exposure.balances_available) {
    const balances = {};
    enhSections.section11_creditor_exposure.creditors.forEach(c => { if (c.closing_balance !== null) balances[c.creditor_id] = c.closing_balance; });
    await saveFrozen(db, month, userId, {
      dealer_margin_per_litre: current.dealer_margin_per_litre,
      creditor_balances: balances,
      price_changes: enhSections.price_changes,
    });
  }

  return {
    ...current,
    ...enhSections,
    previous_month: {
      month: prevMonth,
      has_data: previous.has_data,
      section5_consolidated: previous.section5_consolidated,
      sales_book_comparable: salesBookComparable,
      ...monthOutline({ meter: previous.section1_fuel_sales, sales: previous.section2_sales_book, expenses: previous.expenses_detail }),
    },
    creditor_payments: creditorPayments,
    month_frozen: !!frozen,
    is_current_month: isCurrentMonth,
    comparison,
    insights,
    deliveries_detail: deliveriesRes.data || [],
    flags,
    revenue_trend: trendResults,
  };
}

// GET /api/reports/:month
// Serves both the in-app Reports screen and the PDF export (Reports.jsx
// no longer calls a separate /pdf/:month — that route re-ran identical
// queries and computed nothing; retired). Includes a trimmed
// previous_month block for month-over-month deltas — live re-query, not
// a stored snapshot (see assembleReport comment above for why) — plus a
// deterministic `flags` array and a 6-month `revenue_trend`, the data
// behind the PDF's Executive Summary section.
router.get('/:month', authenticate, adminOrManager, async (req, res) => {
  try {
    const { month } = req.params;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'month must be YYYY-MM' });
    res.json(await buildMonth(req.supabaseAdmin, month, { userId: req.user && req.user.id, today: new Date().toISOString().slice(0, 10) }));
  } catch (err) {
    console.error('Report error:', err);
    res.status(500).json({ error: 'The report could not be put together because some records could not be read. Try again in a moment.' });
  }
});

// GET /api/reports/year/:year
// The monthly reports of one year side by side, cut down to what the annual report needs, and
// the same months a year earlier when the books go back that far. A closed month that nobody
// has opened yet is frozen on the way, exactly as opening its monthly report would do.
const MONTHS_AT_ONCE = 3; // each month is about ten reads; all twelve together would crowd out the other screens
router.get('/year/:year', authenticate, adminOrManager, async (req, res) => {
  try {
    const { year } = req.params;
    const today = new Date().toISOString().slice(0, 10);
    if (!/^20\d{2}$/.test(year) || year > today.slice(0, 4)) return res.status(400).json({ error: 'year must be YYYY, and not in the future' });
    const db = req.supabaseAdmin, seen = new Map();
    const once = (key, read) => { if (!seen.has(key)) seen.set(key, read()); return seen.get(key); };
    const inTurn = async (list, make) => {
      const out = [];
      for (let i = 0; i < list.length; i += MONTHS_AT_ONCE) out.push(...await Promise.all(list.slice(i, i + MONTHS_AT_ONCE).map(make)));
      return out;
    };
    const all = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).filter(m => m <= today.slice(0, 7));
    const reports = await inTurn(all, m => buildMonth(db, m, { userId: req.user && req.user.id, today, trend: false, once }));
    const months = reports.map(yearMonth);

    const before = String(year - 1), used = months.filter(m => m.has_data).map(m => m.month);
    const { data: older, error } = await db.from('pump_meter_readings').select('id')
      .gte('reading_date', shiftDateForward(`${before}-01-01`)).lte('reading_date', shiftDateForward(`${before}-12-31`)).limit(1);
    if (error) throw new Error(`Could not read ${before}: ${error.message}`);
    const lastYear = !older.length ? [] : (await inTurn(used.map(m => `${before}${m.slice(4)}`), async (m) => {
      const r = await once(m, async () => assembleReport(db, m, await loadFrozen(db, m)));
      return r.has_data ? lastYearMonth(m, r) : null;
    })).filter(Boolean);

    res.json({
      year, generated_on: today, months, last_year: lastYear,
      // The books of a year are complete a few days into January, like any month (see buildMonth).
      closed: today > `${Number(year) + 1}-01-04`,
      certificates: reports.length ? reports[reports.length - 1].section14_compliance_expiry : null,
    });
  } catch (err) {
    console.error('Annual report error:', err);
    res.status(500).json({ error: 'The annual report could not be put together because some records could not be read. Try again in a moment.' });
  }
});

module.exports = router;