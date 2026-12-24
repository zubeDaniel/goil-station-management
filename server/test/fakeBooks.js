// Made-up station books and just enough of the database's query language to run the report
// routes on them. Nothing here reads or writes the real database.
const iso = (d) => d.toISOString().slice(0, 10);
const add = (day, n) => iso(new Date(Date.parse(day) + n * 864e5));
const cents = (v) => Math.round(v * 100) / 100;

const PEOPLE = [{ id: 1, name: 'Kofi Mensah' }, { id: 2, name: 'Ama Boadu' }, { id: 3, name: 'Yaw Asare' }];
const NOZZLES = [['P1', 'SXP', 0.55], ['P2', 'SXP', 0.45], ['P1', 'DXP', 0.22], ['P2', 'DXP', 0.26], ['P3', 'DXP', 0.52]];
const PRICES = [['2025-01-01', 12.6, 13.2], ['2026-02-01', 12.9, 13.5], ['2026-05-16', 13.1, 13.9], ['2026-09-01', 13.4, 14.2]];
const MONTHLY = [1, 0.96, 1.02, 1.05, 0.98, 0.93, 0.91, 0.95, 0.99, 1.03, 1.08, 1.17]; // Easter and Christmas are busy
const BILLS = [[4, 'Utilities', 'ECG prepaid', 1080], [9, 'Supplies', 'Cleaning supplies', 640], [16, 'Maintenance', 'Pump servicing', 900], [21, 'Transport', 'Bank runs', 320], [26, 'Salaries', 'Staff salaries', 5200]];

function makeBooks({ from = '2025-07-01', to = '2026-12-31' } = {}) {
  const T = { pump_meter_readings: [], sales_book: [], banking: [], credit_sales: [], creditor_payments: [], expenses: [], tank_stock: [], tanker_deliveries: [], generated_reports: [], daily_shifts: [], audit_log: [] };
  let id = 1;
  const put = (table, row) => T[table].push({ id: id++, deleted_at: null, ...row });
  const creditors = [['Adom Transport', 20000], ['Sunrise School', 15000], ['Boateng Farms', 10000]].map(([name, limit], i) => ({ id: i + 1, name, credit_limit_ghs: limit, current_balance_ghs: [6200, 2400, 900][i], is_active: true, deleted_at: null, contact_person: '', phone: '' }));
  const meters = Object.fromEntries(NOZZLES.map(([p, f], i) => [p + f, 200000 + i * 70000]));
  const tanks = [{ tank_id: 'TANK_A', fuel_type: 'SXP', level: 5240, load: 7600 }, { tank_id: 'TANK_B', fuel_type: 'DXP', level: 4380, load: 6800 }];
  let waiting = 0, truck = 0;
  for (let day = from, n = 0; day <= to; day = add(day, 1), n++) {
    const date = new Date(`${day}T00:00:00Z`), dow = date.getUTCDay(), dom = date.getUTCDate(), m = date.getUTCMonth();
    const [, sxpPrice, dxpPrice] = PRICES.filter(p => p[0] <= day).at(-1), price = { SXP: sxpPrice, DXP: dxpPrice };
    const pace = MONTHLY[m] * (dow === 0 ? 0.74 : dow === 6 ? 1.2 : dow === 5 ? 1.14 : 1) * (1 + n * 0.0004);
    const sold = { SXP: Math.round((1000 + 90 * Math.sin(n * 1.7)) * pace), DXP: Math.round((700 + 70 * Math.cos(n * 1.1)) * pace) };
    // Entered the next morning, so the books carry the next day's date.
    const entered = add(day, 1);
    let money = 0;
    NOZZLES.forEach(([pump, fuel, share], i) => {
      const last = i === 1 || i === 4, before = NOZZLES.filter((x, k) => x[1] === fuel && k < i).reduce((s, x) => s + Math.round(sold[fuel] * x[2]), 0);
      const litres = last ? sold[fuel] - before : Math.round(sold[fuel] * share), key = pump + fuel, amount = cents(litres * price[fuel]);
      put('pump_meter_readings', { reading_date: entered, pump_id: pump, fuel_type: fuel, opening_meter: meters[key], closing_meter: meters[key] + litres, litres_sold: litres, rtt_litres: 0, amount_ghs: amount, attendant_id: PEOPLE[(n + i) % 3].id, session_number: 1 });
      meters[key] += litres; money += amount;
    });
    let onCredit = 0;
    [[3, 0, 'DXP', 3200], [8, 1, 'DXP', 1450], [12, 2, 'SXP', 1050], [17, 0, 'DXP', 3900], [23, 2, 'SXP', 1200]].forEach(([d, who, fuel, amount]) => {
      if (d !== dom) return;
      onCredit += amount; creditors[who].current_balance_ghs += amount;
      put('credit_sales', { creditor_id: who + 1, sale_date: entered, sxp_litres: fuel === 'SXP' ? cents(amount / price.SXP) : 0, dxp_litres: fuel === 'DXP' ? cents(amount / price.DXP) : 0, sxp_amount_ghs: fuel === 'SXP' ? amount : 0, dxp_amount_ghs: fuel === 'DXP' ? amount : 0, total_amount_ghs: amount, creditors: { name: creditors[who].name } });
    });
    [[6, 1, 1400], [10, 0, 6600], [19, 2, 2100]].forEach(([d, who, amount]) => {
      if (d !== dom) return;
      waiting += amount; creditors[who].current_balance_ghs -= amount;
      put('creditor_payments', { creditor_id: who + 1, payment_date: day, amount_ghs: amount, payment_method: 'Bank transfer', reference: `TRF ${20000 + n}` });
    });
    const off = n % 41 === 7 ? -138 : n % 57 === 12 ? 96 : Math.round(20 * Math.sin(n * 2.3)), total = cents(money + off), rest = total - onCredit;
    const momo = Math.round(rest * (0.34 + n * 0.0001)), gocard = Math.round(rest * 0.07), coupons = Math.round(rest * 0.045 / 50) * 50;
    put('sales_book', { entry_date: entered, physical_cash_ghs: cents(rest - momo - gocard - coupons), momo_ghs: momo, merka_wood_ghs: onCredit, gocard_ghs: gocard, coupons_ghs: coupons, genset_ghs: 0, lubricant_ghs: 0, total_sales_ghs: total, variance_ghs: off, notes: '' });
    // Sunday's money waits for Monday.
    if (dow !== 0 && waiting > 0) {
      const t = Math.round(waiting * 0.998), go = Math.round(t * 0.07), c50 = Math.round(t * 0.02 / 50) * 50, c100 = Math.round(t * 0.025 / 100) * 100, umb = Math.round(t * 0.37), nib = t - go - c50 - c100 - umb;
      put('banking', { entry_date: day, nib_ghs: nib, umb_momo_ghs: umb, gocard_ghs: go, coupons_50_ghs: c50, coupons_100_ghs: c100, total_banked_ghs: t, bank_deposits: [{ bank: 'NIB', seq: 1, amount_ghs: nib, slip_ref: null }, { bank: 'UMB', seq: 1, amount_ghs: umb, slip_ref: null }] });
      waiting -= t;
    }
    waiting += rest;
    BILLS.forEach(([d, category, description, amount]) => { if (d === dom) put('expenses', { expense_date: day, category, description, amount_ghs: Math.round(amount * (1 + 0.12 * Math.sin(m * 1.9 + d)) * (category === 'Salaries' ? 1 : MONTHLY[m])), receipt_number: `R ${1000 + n}` }); });
    tanks.forEach((t, i) => {
      let got = 0;
      if (t.level < sold[t.fuel_type] + 1500) {
        truck++; const short = truck % 9 === 4 ? 45 : 0; got = t.load - short;
        put('tanker_deliveries', { delivery_date: day, fuel_type: t.fuel_type, tank_id: t.tank_id, bol_number: `WB ${5000 + truck}`, truck_registration: truck % 2 ? 'GT 4821-22' : 'GW 1907-23', driver_name: 'Sample driver', expected_litres: t.load, actual_litres: got, shortage_litres: short });
      }
      const drift = n % 53 === 20 + i ? -64 : Math.round(9 * Math.sin(n * 1.3 + i) - 2), close = t.level + got - sold[t.fuel_type] + drift;
      put('tank_stock', { stock_date: entered, tank_id: t.tank_id, fuel_type: t.fuel_type, opening_stock: t.level, delivery_litres: got, litres_sold: sold[t.fuel_type], closing_stock_dip: close, actual_variance: drift });
      t.level = close;
    });
  }
  T.creditors = creditors; T.attendants = PEOPLE.map(p => ({ ...p, is_active: true, deleted_at: null }));
  T.station_setup = [{ id: 1, station_name: 'Kuntunso GOIL', dealer_margin_per_litre: 0.3, system_start_date: from }];
  T.fuel_prices = PRICES.flatMap(([d, s, x], i) => [{ id: i * 2 + 1, fuel_type: 'SXP', price_per_litre: s, effective_date: d, status: 'approved' }, { id: i * 2 + 2, fuel_type: 'DXP', price_per_litre: x, effective_date: d, status: 'approved' }]);
  T.compliance_certificates = [{ id: 1, certificate_name: 'Fire certificate', issuing_authority: 'Ghana National Fire Service', expiry_date: '2027-02-12', alert_days_before: 30, status: 'active', deleted_at: null }];
  return T;
}

class Query {
  constructor(table, T) { this.table = table; this.T = T; this.keep = []; this.sorts = []; }
  where(test) { this.keep.push(test); return this; }
  select() { return this; }
  gte(k, v) { return this.where(x => x[k] >= v); }
  lte(k, v) { return this.where(x => x[k] <= v); }
  gt(k, v) { return this.where(x => x[k] > v); }
  lt(k, v) { return this.where(x => x[k] < v); }
  // The real database reads '1' from a web address as the number 1, so this does too.
  eq(k, v) { return this.where(x => x[k] === v || (typeof x[k] === 'number' && String(x[k]) === v)); }
  neq(k, v) { return this.where(x => x[k] !== v); }
  in(k, list) { return this.where(x => list.includes(x[k])); }
  is(k, v) { return this.where(x => (x[k] ?? null) === v); }
  order(k, o = {}) { this.sorts.push([k, o.ascending === false ? -1 : 1]); return this; }
  limit(n) { this.most = n; return this; }
  rows() {
    const rows = (this.T[this.table] || []).filter(x => this.keep.every(test => test(x)));
    rows.sort((a, b) => { for (const [k, d] of this.sorts) { if (a[k] < b[k]) return -d; if (a[k] > b[k]) return d; } return 0; });
    return this.most ? rows.slice(0, this.most) : rows;
  }
  range(a, b) { return Promise.resolve({ data: this.rows().slice(a, b + 1), error: null }); }
  maybeSingle() { return Promise.resolve({ data: this.rows()[0] || null, error: null }); }
  single() { return this.maybeSingle(); }
  insert(row) { (this.T[this.table] = this.T[this.table] || []).push({ id: `new-${this.T[this.table].length}`, ...row }); return Promise.resolve({ data: null, error: null }); }
  then(done, failed) { return Promise.resolve({ data: this.rows(), error: null, count: this.rows().length }).then(done, failed); }
}
const fakeDb = (T) => ({ from: (table) => new Query(table, T) });

module.exports = { makeBooks, fakeDb };
