import { useState } from 'react'
import { PencilSimple, Trash } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { dayLong, dayShort, dayYear, today } from '../lib/dates'
import { downloadCsv, litres, money, num, percent, sum, TANK } from '../lib/format'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/Confirm'
import { useData } from '../hooks/useData'
import { CsvButton, Derived, Empty, FuelTag, Load, NumberField, Page, SelectField, Sheet, TextField } from '../components/ui'

const TANK_FOR = { SXP: 'TANK_A', DXP: 'TANK_B' }
const blank = () => ({ delivery_date: today(), fuel_type: 'DXP', bol_number: '', truck_registration: '', driver_name: '', expected_litres: '', actual_litres: '' })

export default function Deliveries() {
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [form, setForm] = useState(blank)
  const [editing, setEditing] = useState(null)
  const [saving, setSaving] = useState(false)
  const [all, setAll] = useState(false)
  const list = useData(() => api.get('/deliveries').then(r => r.data))
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v }))
  const shortage = num(form.expected_litres) - num(form.actual_litres)
  const ready = form.delivery_date && form.bol_number.trim() && form.truck_registration.trim() && form.expected_litres !== '' && form.actual_litres !== ''

  const stop = () => { setEditing(null); setForm(blank()) }
  const save = async (e) => {
    e.preventDefault()
    setSaving(true)
    const body = { ...form, tank_id: TANK_FOR[form.fuel_type], bol_number: form.bol_number.trim(), truck_registration: form.truck_registration.trim().toUpperCase(), expected_litres: num(form.expected_litres), actual_litres: num(form.actual_litres) }
    try {
      if (editing) await api.put(`/deliveries/${editing}`, body)
      else await api.post('/deliveries', body)
      showToast('success', `Delivery ${editing ? 'updated' : 'saved'}`, `Waybill ${body.bol_number}`)
      stop()
      list.reload()
    } catch (err) { showToast('error', 'The delivery was not saved', errorText(err)) }
    finally { setSaving(false) }
  }
  const edit = (r) => {
    setEditing(r.id)
    setForm({ delivery_date: r.delivery_date, fuel_type: r.fuel_type, bol_number: r.bol_number, truck_registration: r.truck_registration, driver_name: r.driver_name || '', expected_litres: String(num(r.expected_litres)), actual_litres: String(num(r.actual_litres)) })
    document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const remove = async (r) => {
    if (!await confirm({ title: 'Delete this delivery?', body: `Waybill ${r.bol_number}, ${dayLong(r.delivery_date)}, ${litres(r.actual_litres)}. Tank dips already saved keep the litres they counted. This cannot be undone.`, action: 'Delete delivery' })) return
    try { await api.delete(`/deliveries/${r.id}`); showToast('success', 'Delivery deleted'); if (editing === r.id) stop(); list.reload() }
    catch (err) { showToast('error', 'Could not delete the delivery', errorText(err)) }
  }
  return (
    <Page title="Deliveries" lead="Log each tanker on the day it arrives. Tank stock picks it up from here.">
      <Sheet title={editing ? `Editing waybill ${form.bol_number}` : 'New delivery'}>
        <form onSubmit={save}>
          <div className="form">
            <TextField label="Date it arrived" type="date" max={today()} required value={form.delivery_date} onChange={set('delivery_date')} />
            <SelectField label="Fuel" value={form.fuel_type} onChange={set('fuel_type')}><option value="SXP">Super, into Tank A</option><option value="DXP">Diesel, into Tank B</option></SelectField>
            <TextField label="Waybill number" required maxLength={60} value={form.bol_number} onChange={set('bol_number')} />
            <TextField label="Truck registration" required maxLength={30} value={form.truck_registration} onChange={set('truck_registration')} />
            <TextField label="Driver" maxLength={80} placeholder="Optional" value={form.driver_name} onChange={set('driver_name')} />
            <NumberField label="Litres on the waybill" unit="L" required value={form.expected_litres} onChange={set('expected_litres')} />
            <NumberField label="Litres measured" unit="L" required value={form.actual_litres} onChange={set('actual_litres')} />
            <Derived label={shortage < 0 ? 'Over the waybill' : 'Short of the waybill'} tone={form.actual_litres === '' || form.expected_litres === '' ? 'is-plain' : shortage > 0.005 ? 'is-down' : 'is-up'} value={form.actual_litres === '' || form.expected_litres === '' ? 'Waiting for litres' : litres(Math.abs(shortage), 2)} />
          </div>
          <div className="row-actions" style={{ gap: 8, marginTop: 18 }}>
            {editing && <button type="button" className="btn" onClick={stop}>Cancel</button>}
            <button className="btn btn-primary" disabled={saving || !ready}>{saving ? 'Saving' : editing ? 'Update delivery' : 'Save delivery'}</button>
          </div>
        </form>
      </Sheet>
      <Sheet title="Past deliveries" aside={<CsvButton disabled={!list.data?.length} onClick={() => downloadCsv('deliveries.csv', [['Date', 'delivery_date'], ['Fuel', 'fuel_type'], ['Tank', r => TANK[r.tank_id]], ['Waybill', 'bol_number'], ['Truck', 'truck_registration'], ['Driver', 'driver_name'], ['Waybill litres', 'expected_litres'], ['Measured litres', 'actual_litres'], ['Short', 'shortage_litres']], list.data)} />}>
        <Load from={list}>
          {rows => rows.length === 0 ? <Empty title="No deliveries yet">Log the next tanker above when it arrives.</Empty> : (<>
            <dl className="figures" style={{ marginBottom: 20 }}>
              <div><dt>Received</dt><dd>{litres(sum(rows, 'actual_litres'))}</dd><small>{rows.length} deliveries</small></div>
              <div><dt>Short of waybills</dt><dd className={sum(rows, 'shortage_litres') > 0 ? 'is-down' : ''}>{litres(sum(rows, 'shortage_litres'))}</dd><small>{percent((sum(rows, 'shortage_litres') / (sum(rows, 'expected_litres') || 1)) * 100, 2)} of litres on waybills</small></div>
              <div><dt>Deliveries that came short</dt><dd>{rows.filter(r => num(r.shortage_litres) > 0.005).length}</dd><small>of {rows.length}</small></div>
            </dl>
            <div className="table-wrap"><table>
              <thead><tr><th>Arrived</th><th>Fuel</th><th>Waybill</th><th>Truck</th><th className="n">On the waybill</th><th className="n">Measured</th><th className="n">Short</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{(all ? rows : rows.slice(0, 20)).map(r => (
                <tr key={r.id} className={editing === r.id ? 'is-editing' : ''}><td className="d">{r.delivery_date.slice(0, 4) === today().slice(0, 4) ? dayShort(r.delivery_date) : dayYear(r.delivery_date)}</td><td><FuelTag fuel={r.fuel_type} /></td><td>{r.bol_number}</td><td>{r.truck_registration}{r.driver_name && <span className="sub">{r.driver_name}</span>}</td>
                  <td className="n">{money(r.expected_litres)}</td><td className="n"><strong>{money(r.actual_litres)}</strong></td><td className="n">{num(r.shortage_litres) ? <span className={`variance ${num(r.shortage_litres) > 0 ? 'is-down' : ''}`}>{money(r.shortage_litres)}</span> : ''}</td>
                  <td><div className="row-actions"><button className="icon-btn" aria-label={`Edit waybill ${r.bol_number}`} onClick={() => edit(r)}><PencilSimple size={18} /></button><button className="icon-btn is-danger" aria-label={`Delete waybill ${r.bol_number}`} onClick={() => remove(r)}><Trash size={18} /></button></div></td></tr>
              ))}</tbody>
            </table></div>
            {!all && rows.length > 20 && <button className="btn btn-sm" style={{ marginTop: 14 }} onClick={() => setAll(true)}>Show all {rows.length}</button>}
          </>)}
        </Load>
      </Sheet>
    </Page>
  )
}
