const test = require('node:test');
const assert = require('node:assert');
const { makeBooks, fakeDb } = require('./fakeBooks');

// The routes need keys to load their login check; these are never used to connect.
process.env.SUPABASE_URL ||= 'http://localhost:1'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test'; process.env.SUPABASE_ANON_KEY ||= 'test';
const router = require('../routes/reports');
const last = (path) => router.stack.find(l => l.route && l.route.path === path).route.stack.at(-1).handle;

function call(path, params, T) {
  return new Promise((done) => {
    let status = 200;
    const res = { status(s) { status = s; return res; }, json(body) { done({ status, body }); } };
    last(path)({ params, supabaseAdmin: fakeDb(T), user: { id: 1 } }, res);
  });
}
const year = (y, T) => call('/year/:year', { year: y }, T);
const month = (m, T) => call('/:month', { month: m }, T);
const total = (rows, key) => rows.reduce((s, r) => s + Number(r[key]), 0);
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.01, `${what}: ${a} is not ${b}`);
const at = (t, now) => t.mock.timers.enable({ apis: ['Date'], now: new Date(now) });

test('a closed year is exactly its twelve monthly reports', async (t) => {
  at(t, '2027-01-10T09:00:00Z');
  const T = makeBooks(), { status, body } = await year('2026', T);
  assert.equal(status, 200); assert.equal(body.months.length, 12); assert.equal(body.closed, true);
  for (const m of body.months) assert.deepEqual(m.totals, (await month(m.month, T)).body.section5_consolidated, m.month);
});

test('the year agrees with the raw books', async (t) => {
  at(t, '2027-01-10T09:00:00Z');
  const T = makeBooks(), { body } = await year('2026', T), sum = (key) => body.months.reduce((s, m) => s + m.totals[key], 0);
  const lagged = (rows, key) => rows.filter(r => r[key] >= '2026-01-02' && r[key] <= '2027-01-01'), plain = (rows, key) => rows.filter(r => r[key] >= '2026-01-01' && r[key] <= '2026-12-31');
  near(sum('total_litres'), total(lagged(T.pump_meter_readings, 'reading_date'), 'litres_sold'), 'litres');
  near(sum('total_revenue'), total(lagged(T.sales_book, 'entry_date'), 'total_sales_ghs'), 'sales');
  near(sum('total_credit'), total(lagged(T.credit_sales, 'sale_date'), 'total_amount_ghs'), 'credit');
  near(sum('total_banked'), total(plain(T.banking, 'entry_date'), 'total_banked_ghs'), 'banked');
  near(sum('total_expenses'), total(plain(T.expenses, 'expense_date'), 'amount_ghs'), 'expenses');
  near(body.months.reduce((s, m) => s + m.deliveries.received, 0), total(plain(T.tanker_deliveries, 'delivery_date'), 'actual_litres'), 'delivered');
  // What each creditor owed in January, plus credit, less payments, is what they owe at the end.
  T.creditors.forEach(c => {
    const own = body.months.map(m => m.creditors.find(x => x.id === c.id));
    near(own[0].opening + total(own, 'credit') - total(own, 'payments'), own.at(-1).closing, c.name);
    near(own.at(-1).closing, c.current_balance_ghs, `${c.name} now`);
  });
});

test('closed months are frozen once, and a new margin rate does not change them', async (t) => {
  at(t, '2027-01-10T09:00:00Z');
  const T = makeBooks(), first = (await year('2026', T)).body;
  assert.equal(T.generated_reports.length, 12);
  T.station_setup[0].dealer_margin_per_litre = 0.5;
  const again = (await year('2026', T)).body;
  assert.equal(T.generated_reports.length, 12);
  assert.deepEqual(again.months.map(m => m.totals), first.months.map(m => m.totals));
});

test('a year still running stops at this month and freezes only closed months', async (t) => {
  at(t, '2026-10-02T09:00:00Z');
  const T = makeBooks({ to: '2026-10-01' }), { body } = await year('2026', T);
  assert.equal(body.closed, false); assert.equal(body.months.length, 10); assert.equal(body.months.at(-1).is_current_month, true);
  assert.equal(T.generated_reports.length, 8); // September waits until 4 October
});

test('last year is only compared for months both years have', async (t) => {
  at(t, '2027-01-10T09:00:00Z');
  const { body } = await year('2026', makeBooks());
  assert.deepEqual(body.last_year.map(m => m.month), ['2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12']);
  assert.deepEqual((await year('2025', makeBooks())).body.last_year, []);
});

test('empty books and wrong years are answered plainly', async (t) => {
  at(t, '2026-03-10T09:00:00Z');
  const T = makeBooks({ from: '2026-04-01', to: '2026-03-31' }), empty = await year('2026', T);
  assert.equal(empty.status, 200); assert.ok(empty.body.months.every(m => !m.has_data)); assert.equal(T.generated_reports.length, 0);
  assert.equal((await year('2027', T)).status, 400); assert.equal((await year('abcd', T)).status, 400);
});

test('days nobody has entered are counted, but not the one still being written up', async (t) => {
  at(t, '2026-12-24T09:00:00Z');
  const { body } = await month('2026-12', makeBooks({ to: '2026-12-01' }));
  assert.deepEqual(body.insights.days_behind, { from: '2026-12-02', to: '2026-12-23', count: 22 });
  assert.ok(body.flags.some(f => /2026-12-02 to 2026-12-23/.test(f.message)));
  assert.equal((await month('2026-12', makeBooks({ to: '2026-12-22' }))).body.insights.days_behind, null);
  assert.equal((await month('2026-11', makeBooks({ to: '2026-12-01' }))).body.insights.days_behind, null);
});

test('the first days of a month are not judged against a full one', async (t) => {
  at(t, '2026-12-05T09:00:00Z');
  const { body } = await month('2026-12', makeBooks({ to: '2026-12-04' }));
  assert.equal(body.comparison.available, false); assert.equal(body.comparison.too_early, true);
  assert.ok(!body.flags.some(f => /on last month/.test(f.message)));
  t.mock.timers.setTime(Date.parse('2026-12-06T09:00:00Z'));
  assert.equal((await month('2026-12', makeBooks({ to: '2026-12-05' }))).body.comparison.available, true);
});

test('a short month is allowed at least one dip limit for each tank', async (t) => {
  at(t, '2026-12-24T09:00:00Z');
  const few = (await month('2026-12', makeBooks({ to: '2026-12-01' }))).body.section10_variance_reconciliation;
  assert.equal(few.tolerance_litres, 100);
  const full = (await month('2026-11', makeBooks({ to: '2026-12-01' }))).body;
  near(full.section10_variance_reconciliation.tolerance_litres, full.section5_consolidated.total_litres * 0.005, 'full month');
});
