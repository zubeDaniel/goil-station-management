import { useState } from 'react'
import api, { errorText } from '../lib/api'
import { dayYear, today } from '../lib/dates'
import { useToast } from '../components/Toast'
import { useData } from '../hooks/useData'
import { Empty, Load, Page, SelectField, Sheet, Tag, TextField } from '../components/ui'

const TABLES = {
  pump_meter_readings: 'Meter reading', tank_stock: 'Tank dip', sales_book: 'Sales book', banking: 'Banking', bank_deposits: 'Bank slip', credit_sales: 'Credit sale', creditor_payments: 'Creditor payment',
  creditors: 'Creditor', tanker_deliveries: 'Delivery', expenses: 'Expense', shifts: 'Shift', compliance_certificates: 'Certificate', fuel_prices: 'Fuel price', price_update_suggestions: 'Price suggestion',
  station_setup: 'Station settings', attendants: 'Attendant', users: 'Account',
}
const ACTION = { INSERT: ['good', 'Added'], UPDATE: ['info', 'Changed'], DELETE: ['bad', 'Removed'] }
const HIDDEN = new Set(['id', 'created_at', 'updated_at', 'created_by', 'updated_by', 'balance_before_ghs', 'reviewed_by', 'deleted_by', 'deleted_at'])
const WHERE = ['reading_date', 'stock_date', 'entry_date', 'sale_date', 'payment_date', 'delivery_date', 'expense_date', 'shift_date', 'effective_date', 'pump_id', 'tank_id', 'fuel_type', 'name', 'certificate_name', 'bol_number', 'description', 'category', 'email']
const words = (k) => k.replace(/_ghs$/, '').replace(/_/g, ' ')
const clock = (v) => new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const show = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? dayYear(v) : /^\d{4}-\d{2}-\d{2}T\d/.test(v) ? clock(v) : v === null || v === undefined || v === '' ? 'empty' : typeof v === 'object' ? JSON.stringify(v) : String(v))

// Some books mark a row as deleted instead of removing it.
const kind = (l) => (l.action === 'UPDATE' && !l.old_values?.deleted_at && l.new_values?.deleted_at ? 'DELETE' : l.action)

// What was actually different, instead of only "UPDATE on sales_book".
function Details({ log }) {
  const before = log.old_values || {}, after = log.new_values || {}
  const row = log.new_values || log.old_values || {}
  const about = WHERE.filter(k => row[k] !== undefined && row[k] !== null && typeof row[k] !== 'object').slice(0, 3).map(k => show(row[k]).replace('TANK_', 'Tank ')).join(', ')
  const changed = kind(log) === 'UPDATE' ? Object.keys(after).filter(k => !HIDDEN.has(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k])) : []
  return (<>
    {about}
    {changed.length > 0 && <div className="changes sub">{changed.slice(0, 8).map(k => <div key={k}><b>{words(k)}</b><s>{show(before[k])}</s><span>{show(after[k])}</span></div>)}{changed.length > 8 && <div>and {changed.length - 8} more</div>}</div>}
  </>)
}

const PAGE = 60
export default function AuditLog() {
  const { showToast } = useToast()
  const [f, setF] = useState({ table_name: '', action: '', changed_by: '', start_date: '', end_date: '' })
  const [more, setMore] = useState({ key: '', rows: [], done: false, busy: false })
  const key = JSON.stringify(f)
  const params = Object.fromEntries(Object.entries(f).filter(([, v]) => v))
  const list = useData(() => api.get('/audit', { params: { ...params, limit: PAGE } }).then(r => r.data), key)
  const people = useData(() => api.get('/users').then(r => r.data))
  const set = (k) => (v) => setF(p => ({ ...p, [k]: v }))
  const extra = more.key === key ? more : { rows: [], done: false, busy: false }
  const older = async (rows) => {
    setMore({ ...extra, key, busy: true })
    try {
      const { data } = await api.get('/audit', { params: { ...params, limit: PAGE, before: rows[rows.length - 1].changed_at } })
      setMore({ key, rows: [...extra.rows, ...data], done: data.length < PAGE, busy: false })
    } catch (err) { setMore({ ...extra, key, busy: false }); showToast('error', 'Could not load older changes', errorText(err)) }
  }
  return (
    <Page title="Change history" lead="Every entry added, changed or removed, and who did it. Nobody can edit this list, and resets do not clear it.">
      <Sheet>
        <div className="toolbar is-filters">
          <SelectField label="Book" value={f.table_name} onChange={set('table_name')}><option value="">Everything</option>{Object.entries(TABLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
          <SelectField label="What happened" value={f.action} onChange={set('action')}><option value="">Any change</option>{Object.entries(ACTION).map(([k, [, v]]) => <option key={k} value={k}>{v}</option>)}</SelectField>
          <SelectField label="Who" value={f.changed_by} onChange={set('changed_by')}><option value="">Anyone</option>{(people.data || []).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</SelectField>
          <TextField label="From" type="date" max={today()} value={f.start_date} onChange={set('start_date')} /><TextField label="To" type="date" max={today()} value={f.end_date} onChange={set('end_date')} />
        </div>
        <Load from={list} rows={6}>
          {first => {
            const rows = [...first, ...extra.rows]
            return rows.length === 0 ? <Empty title="No changes match">Clear a filter or widen the dates.</Empty> : (<>
              <div className="table-wrap"><table>
                <thead><tr><th>When</th><th>Who</th><th>Change</th><th>Book</th><th>Details</th></tr></thead>
                <tbody>{rows.map(l => (
                  <tr key={l.id}><td className="d num">{clock(l.changed_at)}</td><td>{l.users?.name || 'The system'}</td><td><Tag tone={ACTION[kind(l)]?.[0]}>{ACTION[kind(l)]?.[1] || l.action}</Tag></td><td className="d">{TABLES[l.table_name] || l.table_name}</td><td><Details log={l} /></td></tr>
                ))}</tbody>
              </table></div>
              {!extra.done && first.length === PAGE && <button className="btn" style={{ marginTop: 16 }} disabled={extra.busy} onClick={() => older(rows)}>{extra.busy ? 'Loading' : 'Load older changes'}</button>}
            </>)
          }}
        </Load>
      </Sheet>
    </Page>
  )
}
