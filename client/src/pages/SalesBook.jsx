import { useState } from 'react'
import { Link } from 'react-router-dom'
import { PencilSimple, Trash, Warning } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { buildCreditLines } from '../lib/creditLines'
import { addDays, dayLong, dayShort, monthName, monthRange, today } from '../lib/dates'
import { downloadCsv, ghs, litres, money, num, SALES_TOLERANCE as TOLERANCE, signed, sum } from '../lib/format'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/Confirm'
import { useData } from '../hooks/useData'
import { useEntryDate, useMonth, useUnsaved } from '../hooks/useEntry'
import { CsvButton, Derived, Empty, Load, MonthPicker, NumberField, Page, Sheet, Tag, TextField, Variance } from '../components/ui'
import { Bars } from '../components/charts'

const CHANNELS = [
  { key: 'physical_cash_ghs', label: 'Cash', hint: 'Counted in the till' },
  { key: 'momo_ghs', label: 'MoMo' }, { key: 'gocard_ghs', label: 'GoCard' },
  { key: 'coupons_ghs', label: 'Coupons', hint: 'Coupons taken at the pump' },
  { key: 'genset_ghs', label: 'Genset' }, { key: 'lubricant_ghs', label: 'Lubricant' },
]
const ALL = [...CHANNELS.slice(0, 2), { key: 'merka_wood_ghs', label: 'Credit' }, ...CHANNELS.slice(2)]

async function loadDay(date) {
  const on = { params: { start_date: date, end_date: date } }
  const [saved, meter, creditors, credit] = await Promise.all([api.get('/sales', on), api.get('/meter', on), api.get('/creditors'), api.get('/creditors/credit-sales', on)])
  // Meter sales, less fuel returned to the tank. Each row carries its own price
  // (amount / litres), so this matches what the server works out when saving.
  const net = sum(meter.data, r => {
    const l = num(r.litres_sold), a = num(r.amount_ghs)
    return l > 0 ? a - Math.min(num(r.rtt_litres), l) * (a / l) : a
  })
  return { date, saved: saved.data[0] || null, meter: net, rtt: sum(meter.data, 'rtt_litres'), hasMeter: meter.data.length > 0, credit: buildCreditLines(creditors.data, credit.data) }
}

function DayEntry({ day, reload, onSaved }) {
  const { showToast } = useToast()
  const start = () => Object.fromEntries(CHANNELS.map(c => [c.key, day.saved && num(day.saved[c.key]) ? String(num(day.saved[c.key])) : '']))
  const [form, setForm] = useState(start)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  useUnsaved(dirty)
  const total = sum(CHANNELS, c => form[c.key]) + day.credit.total
  const gap = total - day.meter
  const ok = Math.abs(gap) < TOLERANCE + 0.005 // to the pesewa
  const waiting = !day.saved && CHANNELS.every(c => form[c.key] === '') // nobody has typed anything, so nothing is short yet
  const blank = !day.saved && total === 0 && (!day.hasMeter || day.meter > 0) // nothing to save yet; a day with no fuel sold can still be saved
  const stale = day.saved && (Math.abs(num(day.saved.merka_wood_ghs) - day.credit.total) >= 0.005 || Math.abs(num(day.saved.meter_amount_ghs) - day.meter) >= 0.02)

  const save = async () => {
    setSaving(true)
    try {
      const body = Object.fromEntries(CHANNELS.map(c => [c.key, num(form[c.key])]))
      if (day.saved) await api.put(`/sales/${day.saved.id}`, body)
      else await api.post('/sales', { ...body, entry_date: day.date })
      setDirty(false)
      showToast('success', `Sales ${day.saved ? 'updated' : 'saved'}`, dayShort(day.date))
      onSaved()
    } catch (err) { showToast('error', 'The sales were not saved', errorText(err)) }
    finally { await reload(); setSaving(false) }
  }
  return (<>
    {!day.hasMeter && <div className="notice warn"><Warning size={20} weight="fill" /><div><strong>No meter readings for this date yet</strong><p>There is nothing to check these sales against. <Link to={`/meter?date=${day.date}`}>Enter the meter readings</Link> first.</p></div></div>}
    {stale && <div className="notice warn"><Warning size={20} weight="fill" /><div><strong>The meters or credit sales changed after this day was saved</strong><p>Saved with meter sales of {ghs(day.saved.meter_amount_ghs)} and credit of {ghs(day.saved.merka_wood_ghs)}. They are now {ghs(day.meter)} and {ghs(day.credit.total)}. Update the sales to use the new figures.</p></div></div>}
    <div className="cols cols-wide" style={{ marginBottom: 0 }}>
      <div className="form">
        {CHANNELS.map(c => <NumberField key={c.key} label={c.label} hint={c.hint} unit="GHS" placeholder="0.00" value={form[c.key]} onChange={v => { setDirty(true); setForm(f => ({ ...f, [c.key]: v })) }} />)}
      </div>
      <div className="stack">
        <Derived label="Credit sales" value={ghs(day.credit.total)} hint={day.credit.lines.filter(l => l.amount > 0).map(l => `${l.name} ${money(l.amount)}`).join(', ') || 'None recorded under Creditors for this date'} />
        <Derived label="Sales by the meters" value={ghs(day.meter)} hint={day.rtt > 0 ? `After taking off ${litres(day.rtt, 2)} returned to the tank` : 'Fuel returned to the tank is never counted as a sale'} />
      </div>
    </div>
    <div className="savebar">
      {day.meter > 0 && <i className={`so-far ${ok && !waiting ? 'is-even' : ''}`} style={{ transform: `scaleX(${Math.min(Math.max(total / day.meter, 0), 1)})` }} aria-hidden="true" />}
      <dl>
        <div><dt>Sales book</dt><dd>{ghs(total)}</dd></div><div className="minor"><dt>Meters</dt><dd>{ghs(day.meter)}</dd></div>
        {waiting ? day.hasMeter && <div><dt>Still to enter</dt><dd>{ghs(Math.max(day.meter - day.credit.total, 0))}</dd></div> : !blank && <div><dt>{Math.abs(gap) < 0.005 ? 'They agree' : ok ? 'Close enough, apart by' : gap < 0 ? 'Short by' : 'Over by'}</dt><dd className={ok ? 'is-up' : 'is-down'}>{ghs(Math.abs(gap))}</dd></div>}
      </dl>
      <div className="end">{dirty && <button className="btn" onClick={() => { setForm(start()); setDirty(false) }}>Undo changes</button>}
        <button className={`btn btn-primary ${saving ? 'is-busy' : ''}`} onClick={save} disabled={saving || blank}>{saving ? 'Saving' : day.saved ? 'Update sales' : 'Save sales'}</button></div>
    </div>
  </>)
}

export default function SalesBook() {
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [date, setDate] = useEntryDate()
  const [month, setMonth] = useMonth()
  const day = useData(() => loadDay(date), date)
  const range = monthRange(month)
  const list = useData(() => api.get('/sales', { params: { start_date: range.start, end_date: range.end } }).then(r => r.data), month)
  const remove = async (r) => {
    if (!await confirm({ title: 'Delete this day’s sales?', body: `${dayLong(r.entry_date)}, ${ghs(r.total_sales_ghs)}. The meter readings and credit sales stay. This cannot be undone.`, action: 'Delete sales' })) return
    try { await api.delete(`/sales/${r.id}`); showToast('success', 'Sales deleted', dayShort(r.entry_date)); list.reload(); day.reload() }
    catch (err) { showToast('error', 'Could not delete the sales', errorText(err)) }
  }
  return (
    <Page title="Sales book" lead="What was taken in each way of paying, checked against the meters.">
      <Sheet>
        <div className="toolbar" style={{ marginBottom: 18 }}>
          <TextField label="Date entered" type="date" max={today()} value={date} onChange={setDate} />
          <p className="covers">Covers sales on {dayLong(addDays(date, -1))}</p>{day.data?.date === date && day.data.saved && <p className="covers"><Tag tone="good">Saved</Tag></p>}
        </div>
        <Load from={{ ...day, data: day.data?.date === date ? day.data : null }}>{d => <DayEntry key={date} day={d} reload={day.reload} onSaved={list.reload} />}</Load>
      </Sheet>
      <Sheet title={monthName(month)} aside={<><MonthPicker value={month} onChange={setMonth} />
        <CsvButton disabled={!list.data?.length} onClick={() => downloadCsv(`sales-book-${month}.csv`, [['Date entered', 'entry_date'], ...ALL.map(c => [c.label, c.key]), ['Total', 'total_sales_ghs'], ['Meters', 'meter_amount_ghs'], ['Difference', 'variance_ghs']], list.data)} /></>}>
        <Load from={list}>
          {rows => rows.length === 0 ? <Empty title="No sales entered this month" /> : (<>
            <div className="cols cols-wide"><div><h3>How customers paid</h3><Bars rows={ALL.map(c => ({ label: c.label, value: sum(rows, c.key) })).filter(c => c.value > 0).sort((a, b) => b.value - a.value)} /></div>
              <dl className="figures" style={{ gridTemplateColumns: '1fr' }}><div><dt>Total sales</dt><dd>{ghs(sum(rows, 'total_sales_ghs'))}</dd><small>{rows.length} days entered</small></div><div><dt>Against the meters</dt><dd className={sum(rows, 'variance_ghs') < -TOLERANCE ? 'is-down' : ''}>{signed(sum(rows, 'variance_ghs'))}</dd><small>{rows.filter(r => Math.abs(num(r.variance_ghs)) > TOLERANCE).length} days differ by more than {ghs(TOLERANCE, 0)}</small></div></dl></div>
            <div className="table-wrap"><table>
              <thead><tr><th>Date entered</th>{ALL.map(c => <th key={c.key} className="n">{c.label}</th>)}<th className="n">Total</th><th className="n">Meters</th><th className="n">Difference</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{rows.map(r => (
                <tr key={r.id} className={r.entry_date === date ? 'is-editing' : ''}><td className="d">{dayShort(r.entry_date)}</td>{ALL.map(c => <td key={c.key} className="n">{num(r[c.key]) ? money(r[c.key]) : ''}</td>)}
                  <td className="n"><strong>{money(r.total_sales_ghs)}</strong></td><td className="n">{money(r.meter_amount_ghs)}</td><td className="n"><Variance value={r.variance_ghs} tolerance={TOLERANCE} over="is-over" /></td>
                  <td><div className="row-actions"><button className="icon-btn" aria-label={`Edit ${dayShort(r.entry_date)}`} onClick={() => setDate(r.entry_date)}><PencilSimple size={18} /></button><button className="icon-btn is-danger" aria-label={`Delete ${dayShort(r.entry_date)}`} onClick={() => remove(r)}><Trash size={18} /></button></div></td></tr>
              ))}</tbody>
              <tfoot><tr><td>Total</td>{ALL.map(c => <td key={c.key} className="n">{money(sum(rows, c.key))}</td>)}<td className="n">{money(sum(rows, 'total_sales_ghs'))}</td><td className="n">{money(sum(rows, 'meter_amount_ghs'))}</td><td className="n">{signed(sum(rows, 'variance_ghs'))}</td><td /></tr></tfoot>
            </table></div>
          </>)}
        </Load>
      </Sheet>
    </Page>
  )
}
