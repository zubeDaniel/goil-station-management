const express = require('express');
const router = express.Router();
// Uses req.supabaseAdmin (per-request, actor-attributed) attached by the auth middleware — see middleware/auth.js
const { authenticate, adminOrManager } = require('../middleware/auth');
const { dbError, fetchAll, today, isRealDate, text } = require('../lib/db');

// Derive meter_amount_ghs from actual pump_meter_readings for the given
// date, rather than trusting whatever the client sends. This field is the
// entire point of the Sales Book's "cross-check vs meter" reconciliation —
// it exists to catch a mismatch between reported sales and what the pumps
// actually recorded. Previously the frontend auto-filled it from a GET
// /meter call but left the field editable, and the server just inserted
// whatever arrived — meaning the one number meant to catch a shortfall
// could be silently overwritten, by a bug or otherwise, with no backstop.
// RTT (Return to Tank) litres were metered out at the nozzle — amount_ghs
// on pump_meter_readings is closing_meter minus opening_meter times price,
// and that subtraction has no idea some of those litres went back in the
// tank rather than home with a customer — so amount_ghs already includes
// RTT's value. No cash was ever collected for it. Left unadjusted, every
// RTT day makes this cross-check baseline look higher than the physical
// cash actually taken, producing a variance that looks like a shortfall
// but is really just an unadjusted formula (confirmed against the Aug
// 2026 report: 08-21, 08-27, 08-29 — the station's worst-variance days —
// are exactly the days with the largest RTT figures).
//
// This intentionally does NOT touch litres_sold or amount_ghs themselves
// on pump_meter_readings — those stay as pure meter-flow figures, which is
// what Tank Stock needs for its own reconciliation (fuel physically left
// the nozzle and, via RTT, physically came back into the tank — the dip
// reading captures that on its own). The adjustment belongs here, in the
// money cross-check, not at the meter.
async function deriveMeterAmount(supabaseAdmin, entryDate) {
  const { data: readings, error } = await supabaseAdmin
    .from('pump_meter_readings')
    .select('amount_ghs, rtt_litres, fuel_type')
    .eq('reading_date', entryDate);
  if (error) throw new Error(`Failed to derive meter amount: ${error.message}`);

  const rows = readings || [];
  const grossAmount = rows.reduce((sum, r) => sum + (parseFloat(r.amount_ghs) || 0), 0);

  const rttRows = rows.filter(r => parseFloat(r.rtt_litres) > 0);
  if (rttRows.length === 0) return grossAmount;

  // One price lookup per fuel type actually present with RTT that day
  // (at most 2 — SXP, DXP) rather than one per row.
  const priceCache = {};
  const getEffectivePrice = async (fuelType) => {
    if (fuelType in priceCache) return priceCache[fuelType];
    // effective_time secondary sort: previously effective_date alone was
    // an unambiguous ordering, because (fuel_type, effective_date) was
    // unique. Since 20260918120000_intraday_price_sessions.sql widened
    // that constraint to allow a genuine same-day second price (a
    // mid-shift change), two rows can now share one effective_date, and
    // PostgREST gives no ordering guarantee between ties on a single sort
    // key — which of the two came back was previously impossible, now
    // silently arbitrary. RTT is deliberately day-level, not
    // session-split (see the migration's column comments), so "latest
    // price in effect that day" — i.e. the new price once one exists —
    // is the correct, deterministic choice here.
    const { data: priceRow } = await supabaseAdmin
      .from('fuel_prices')
      .select('price_per_litre')
      .eq('fuel_type', fuelType)
      .lte('effective_date', entryDate)
      .order('effective_date', { ascending: false })
      .order('effective_time', { ascending: false })
      .limit(1)
      .maybeSingle();
    const price = parseFloat(priceRow?.price_per_litre) || 0;
    priceCache[fuelType] = price;
    return price;
  };

  let rttValue = 0;
  for (const r of rttRows) {
    const price = await getEffectivePrice(r.fuel_type);
    rttValue += parseFloat(r.rtt_litres) * price;
  }

  return grossAmount - rttValue;
}

// Derive the day's credit total from credit_sales itself, for the same
// reason meter_amount_ghs is derived above: the Sales Book must not be able
// to disagree with the Creditors module about how much was sold on credit.
// The stored column is still called merka_wood_ghs (it feeds the generated
// total_sales_ghs / variance_ghs columns, and renaming it would mean
// rewriting those), but it now holds ALL creditors' credit sales for the
// date, summed. The per-creditor split is read live from credit_sales by the
// UI and the reports, so there is exactly one place each creditor's figure
// is stored.
async function deriveCreditTotal(supabaseAdmin, entryDate) {
  const { data, error } = await supabaseAdmin
    .from('credit_sales')
    .select('total_amount_ghs')
    .eq('sale_date', entryDate)
    .is('deleted_at', null);
  if (error) throw new Error(`Failed to derive credit total: ${error.message}`);
  const total = (data || []).reduce((sum, r) => sum + (parseFloat(r.total_amount_ghs) || 0), 0);
  return Math.round(total * 100) / 100;
}

// GET /api/sales
router.get('/', authenticate, adminOrManager, async (req, res) => {
  try {
    const { start_date, end_date } = req.query;
    let query = req.supabaseAdmin
      .from('sales_book')
      .select('*')
      .order('entry_date', { ascending: false });

    if (start_date) query = query.gte('entry_date', start_date);
    if (end_date) query = query.lte('entry_date', end_date);

    const { data, error } = await fetchAll(query);
    if (error) return dbError(res, error);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch sales book' });
  }
});

// POST /api/sales
router.post('/', authenticate, adminOrManager, async (req, res) => {
  try {
    const {
      entry_date, coupons_ghs, gocard_ghs,
      momo_ghs, genset_ghs,
      lubricant_ghs, physical_cash_ghs
    } = req.body;

    if (!entry_date) {
      return res.status(400).json({ error: 'entry_date is required' });
    }
    // This table is cross-checked against meter_amount_ghs specifically to
    // catch reporting mismatches — a negative channel value would defeat
    // that check silently instead of surfacing a real variance.
    for (const [field, value] of Object.entries({ coupons_ghs, gocard_ghs, momo_ghs, genset_ghs, lubricant_ghs, physical_cash_ghs })) {
      if (value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
        return res.status(400).json({ error: `${field} must be a non-negative number` });
      }
    }
    if (!isRealDate(entry_date)) return res.status(400).json({ error: 'entry_date must be a valid date (YYYY-MM-DD)' });
    if (entry_date > today()) {
      return res.status(400).json({ error: 'entry_date cannot be in the future' });
    }

    const meterAmountGhs = await deriveMeterAmount(req.supabaseAdmin, entry_date);
    // merka_wood_ghs from the request body is ignored on purpose — see
    // deriveCreditTotal().
    const creditTotalGhs = await deriveCreditTotal(req.supabaseAdmin, entry_date);

    // RTT is NEVER accepted as input here. meter_amount_ghs is never
    // accepted from the client either — see deriveMeterAmount() above.
    // physical_cash_ghs is the till-counted cash channel — previously
    // absent from this table entirely, so cash sales (the station's
    // largest single channel per the physical ledger) never appeared in
    // total_sales_ghs, and every day's variance was short by roughly the
    // day's cash total regardless of whether anything was actually wrong.
    const { data, error } = await req.supabaseAdmin
      .from('sales_book')
      .insert({
        entry_date,
        coupons_ghs: coupons_ghs || 0,
        gocard_ghs: gocard_ghs || 0,
        momo_ghs: momo_ghs || 0,
        merka_wood_ghs: creditTotalGhs,
        genset_ghs: genset_ghs || 0,
        lubricant_ghs: lubricant_ghs || 0,
        physical_cash_ghs: physical_cash_ghs || 0,
        meter_amount_ghs: meterAmountGhs,
        created_by: req.user.id
      })
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: `A sales entry for ${entry_date} already exists — edit that entry instead of creating a new one.` });
      }
      return dbError(res, error);
    }
    res.status(201).json(data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to save sales entry' });
  }
});

// PUT /api/sales/:id
router.put('/:id', authenticate, adminOrManager, async (req, res) => {
  try {
    const {
      coupons_ghs, gocard_ghs,
      momo_ghs, genset_ghs,
      lubricant_ghs, physical_cash_ghs
    } = req.body;

    // entry_date isn't editable here (matches the frontend, which locks
    // the date field once editing an existing entry), so look up the
    // row's own date to know which day's meter readings to derive from.
    const { data: existing, error: fetchError } = await req.supabaseAdmin
      .from('sales_book')
      .select('entry_date')
      .eq('id', req.params.id)
      .single();

    if (fetchError || !existing) {
      return res.status(404).json({ error: 'Sales entry not found' });
    }

    for (const [field, value] of Object.entries({ coupons_ghs, gocard_ghs, momo_ghs, genset_ghs, lubricant_ghs, physical_cash_ghs })) {
      if (value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
        return res.status(400).json({ error: `${field} must be a non-negative number` });
      }
    }

    const meterAmountGhs = await deriveMeterAmount(req.supabaseAdmin, existing.entry_date);
    const creditTotalGhs = await deriveCreditTotal(req.supabaseAdmin, existing.entry_date);

    const { data, error } = await req.supabaseAdmin
      .from('sales_book')
      .update({
        coupons_ghs: coupons_ghs || 0,
        gocard_ghs: gocard_ghs || 0,
        momo_ghs: momo_ghs || 0,
        merka_wood_ghs: creditTotalGhs,
        genset_ghs: genset_ghs || 0,
        lubricant_ghs: lubricant_ghs || 0,
        physical_cash_ghs: physical_cash_ghs || 0,
        meter_amount_ghs: meterAmountGhs,
      })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error) return dbError(res, error);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update sales entry' });
  }
});

// DELETE /api/sales/:id
router.delete('/:id', authenticate, adminOrManager, async (req, res) => {
  try {
    const { error } = await req.supabaseAdmin
      .from('sales_book')
      .delete()
      .eq('id', req.params.id);

    if (error) return dbError(res, error);
    res.json({ message: 'Sales entry deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete sales entry' });
  }
});

module.exports = router;