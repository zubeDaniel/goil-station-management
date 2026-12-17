import { num } from './format'

// The price in force for a fuel on a date, for previews only: the server works the
// amount out again when the entry is saved, with the same rule.
//   rows: GET /prices, newest first (date, then time)
//   before: 'HH:MM' -> the price just before a change at that time (first half of a split day)
export function priceOn(rows, fuel, date, before) {
  const limit = before ? `${before}:00` : null
  const row = (rows || []).find(p => p.fuel_type === fuel && (
    p.effective_date < date || (p.effective_date === date && (!limit || (p.effective_time || '00:00:00') < limit))
  ))
  return row ? num(row.price_per_litre) : 0
}
