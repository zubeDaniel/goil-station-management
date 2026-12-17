// Small helpers shared by every route.

const PAGE = 1000; // PostgREST's default max-rows: a larger result is silently cut off there.
const MAX_PAGES = 50;

// Awaiting a supabase-js query returns at most 1,000 rows with no error and no
// hint that anything is missing. The meter book alone passes that after about
// 200 days, so any list read goes through here, page by page.
async function fetchAll(query) {
  // A unique last sort key keeps rows from being repeated or skipped between pages.
  query.order('id', { ascending: true });
  const rows = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await query.range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) return { data: null, error };
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return { data: rows, error: null };
}

// Turns a database error into a response that is useful to the person and does
// not describe the schema to a stranger. The full error always goes to the log.
//   P0001 is RAISE EXCEPTION from our own functions (e.g. "Only the most recent
//   transaction can be reversed") and is written for the user, so it passes through.
const CODES = {
  23505: [409, 'That record already exists.'],
  23503: [409, 'This record is linked to other records, so it cannot be changed or removed.'],
  23502: [400, 'A required value is missing.'],
  23514: [400, 'One of the values is outside the allowed range.'],
  '22P02': [400, 'One of the values is not in the right format.'],
  22003: [400, 'One of the numbers is too large.'],
  22007: [400, 'One of the dates is not valid.'],
  22008: [400, 'One of the dates is not valid.'],
  PGRST116: [404, 'Record not found.'],
  P0002: [404, 'Record not found.'],
};

function dbError(res, error, fallback = 'The database could not complete this request. Try again in a moment.') {
  const code = error && error.code;
  if (code === 'P0001') return res.status(400).json({ error: error.message });
  const known = CODES[code];
  if (known) return res.status(known[0]).json({ error: known[1] });
  console.error('Database error:', code || '', error && error.message);
  return res.status(500).json({ error: fallback });
}

const today = () => new Date().toISOString().slice(0, 10); // Ghana is UTC all year

// 'YYYY-MM-DD' and a real calendar day (2026-02-31 is rejected).
function isRealDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const dt = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === value;
}

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

const text = (v, max = 200) => (v === undefined || v === null ? v : String(v).trim().slice(0, max));

module.exports = { fetchAll, dbError, today, isRealDate, addDays, text };
