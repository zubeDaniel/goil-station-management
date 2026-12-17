const express = require('express');
const router = express.Router();
const { authenticate, adminOnly } = require('../middleware/auth');
const { dbError, isRealDate, addDays } = require('../lib/db');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/audit (admin only)
// Filters: table_name, action, changed_by, start_date, end_date (inclusive days),
// exclude_tables (comma separated), limit (1-200), before (changed_at cursor for "load older").
router.get('/', authenticate, adminOnly, async (req, res) => {
  try {
    const { table_name, action, changed_by, start_date, end_date, exclude_tables, before } = req.query;
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 200);
    let query = req.supabaseAdmin
      .from('audit_log')
      .select('*, users(name, email)')
      .order('changed_at', { ascending: false })
      .limit(limit);

    if (table_name) query = query.eq('table_name', String(table_name));
    if (['INSERT', 'UPDATE', 'DELETE'].includes(action)) query = query.eq('action', action);
    // Names are restricted to [a-z_] so nothing is interpolated into the filter unchecked.
    if (exclude_tables) {
      const names = String(exclude_tables).split(',').map(s => s.trim()).filter(s => /^[a-z_]+$/.test(s));
      if (names.length) query = query.not('table_name', 'in', `(${names.join(',')})`);
    }
    if (changed_by && UUID_RE.test(changed_by)) query = query.eq('changed_by', changed_by);
    if (isRealDate(start_date)) query = query.gte('changed_at', start_date);
    if (isRealDate(end_date)) query = query.lt('changed_at', addDays(end_date, 1)); // include the whole end day
    if (before && !Number.isNaN(Date.parse(before))) query = query.lt('changed_at', String(before));

    const { data, error } = await query;
    if (error) return dbError(res, error);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch audit log' });
  }
});

module.exports = router;
