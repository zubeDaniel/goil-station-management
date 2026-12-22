// Facts about the station that several routes need to agree on.
const TANKS = [
  { tank_id: 'TANK_A', fuel_type: 'SXP', label: 'Tank A', capacity: 10000 },
  { tank_id: 'TANK_B', fuel_type: 'DXP', label: 'Tank B', capacity: 10000 },
];

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const sumBy = (rows, field) => (rows || []).reduce((s, r) => s + num(r[field]), 0);
const pct = (a, b) => (b > 0 ? (a / b) * 100 : null);

// The meter counts litres that were then returned to the tank (RTT), so its
// amount includes fuel nobody bought. Revenue is always shown net of that.
// (Litres stay "dispensed", as everywhere else.)
const netOfRtt = (r) => {
  const litres = num(r.litres_sold);
  const amount = num(r.amount_ghs);
  const rtt = Math.min(Math.max(num(r.rtt_litres), 0), Math.max(litres, 0));
  return litres > 0 ? amount - rtt * (amount / litres) : amount;
};

// The sales book and the meters may differ by this many GHS in a day before the report
// says so. client/src/lib/format.js has the same figure.
const SALES_TOLERANCE = 50;

module.exports = { SALES_TOLERANCE, TANKS, num, sumBy, pct, netOfRtt };
