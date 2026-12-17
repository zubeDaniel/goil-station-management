import { useState } from 'react'
import { Copy, Trash } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { addDays, dayLong, dayShort, today } from '../lib/dates'
import { num, sum } from '../lib/format'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/Confirm'
import { useRole } from '../hooks/useRole'
import { useData } from '../hooks/useData'
import { Empty, Load, Page, SelectField, Sheet, TextField } from '../components/ui'

const PUMPS = ['P1', 'P2', 'P3']
const byDate = (rows) => {
  const map = {}
  rows.forEach(s => { (map[s.shift_date] = map[s.shift_date] || {})[s.pump_id] = s })
  return Object.entries(map).sort((a, b) => b[0].localeCompare(a[0]))
}

// One form for a whole day: it fills with what is saved, and saving works out which
// pumps to add, change or clear.
function Assign({ date, saved, previous, attendants, onSaved }) {
  const { showToast } = useToast()
  const [form, setForm] = useState(() => Object.fromEntries(PUMPS.map(p => [p, saved[p]?.attendant_id || ''])))
  const [busy, setBusy] = useState(false)
  const changed = PUMPS.filter(p => form[p] !== (saved[p]?.attendant_id || ''))
  const save = async () => {
    setBusy(true)
    try {
      for (const p of changed) {
        if (!form[p]) await api.delete(`/shifts/${saved[p].id}`)
        else if (saved[p]) await api.put(`/shifts/${saved[p].id}`, { shift_date: date, pump_id: p, attendant_id: form[p] })
        else await api.post('/shifts', { shift_date: date, pump_id: p, attendant_id: form[p] })
      }
      showToast('success', 'Shifts saved', dayShort(date))
    } catch (err) { showToast('error', 'Not every shift was saved', errorText(err)) }
    finally { setBusy(false); onSaved() }
  }
  return (<>
    <div className="form">
      {PUMPS.map(p => (
        <SelectField key={p} label={`Pump ${p.slice(1)}`} value={form[p]} onChange={v => setForm(f => ({ ...f, [p]: v }))}>
          <option value="">Nobody</option>{attendants.filter(a => a.is_active || a.id === form[p]).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </SelectField>
      ))}
    </div>
    <div className="row-actions" style={{ gap: 8, marginTop: 18 }}>
      {previous && <button className="btn" onClick={() => setForm(Object.fromEntries(PUMPS.map(p => [p, previous[1][p]?.attendant_id || ''])))}><Copy size={17} /> Same as {dayShort(previous[0])}</button>}
      <button className="btn btn-primary" onClick={save} disabled={busy || !changed.length}>{busy ? 'Saving' : 'Save shifts'}</button>
    </div>
  </>)
}

export default function Shifts() {
  const { showToast } = useToast()
  const confirm = useConfirm()
  const { isAdminOrManager } = useRole()
  const [date, setDate] = useState(today)
  const [version, setVersion] = useState(0)
  const data = useData(async () => {
    const from = addDays(today(), -60)
    const [s, a] = await Promise.all([api.get('/shifts', { params: { start_date: date < from ? date : from } }), isAdminOrManager ? api.get('/attendants') : { data: [] }])
    return { date, shifts: s.data, attendants: a.data }
  }, date < addDays(today(), -60) ? date : 'recent')
  const saved = async () => { await data.reload(); setVersion(v => v + 1) }
  const remove = async (day, shifts) => {
    if (!await confirm({ title: 'Clear this day’s shifts?', body: `${dayLong(day)}, ${Object.keys(shifts).length} pumps.`, action: 'Clear shifts' })) return
    try { for (const s of Object.values(shifts)) await api.delete(`/shifts/${s.id}`); showToast('success', 'Shifts cleared', dayShort(day)) }
    catch (err) { showToast('error', 'Could not clear every shift', errorText(err)) }
    saved()
  }
  return (
    <Page title="Shifts" lead="Who works each pump. The meter book fills in the attendant from here.">
      <Load from={data}>
        {({ shifts, attendants }) => {
          const days = byDate(shifts)
          const counts = {}
          shifts.filter(s => s.shift_date > addDays(today(), -30)).forEach(s => { const n = s.attendants?.name || 'Unknown'; counts[n] = num(counts[n]) + 1 })
          const tally = Object.entries(counts).sort((a, b) => b[1] - a[1])
          return (<>
            {isAdminOrManager && (
              <Sheet>
                <div className="toolbar"><TextField label="Date" type="date" value={date} onChange={v => v && setDate(v)} /><p className="covers">{dayLong(date)}</p></div>
                <Assign key={`${date}|${version}`} date={date} saved={Object.fromEntries(days)[date] || {}} previous={days.find(([d]) => d < date)} attendants={attendants} onSaved={saved} />
              </Sheet>
            )}
            <div className="cols cols-wide">
              <Sheet title="Past shifts">
                {days.length === 0 ? <Empty title="No shifts yet" /> : (
                  <div className="table-wrap"><table>
                    <thead><tr><th>Date</th>{PUMPS.map(p => <th key={p}>Pump {p.slice(1)}</th>)}{isAdminOrManager && <th><span className="sr-only">Actions</span></th>}</tr></thead>
                    <tbody>{days.slice(0, 31).map(([d, s]) => (
                      <tr key={d} className={d === date && isAdminOrManager ? 'is-editing' : ''}><td className="d">{isAdminOrManager ? <button style={{ textDecoration: 'underline', fontWeight: 600 }} onClick={() => { setDate(d); document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' }) }}>{dayShort(d)}</button> : dayShort(d)}</td>
                        {PUMPS.map(p => <td key={p}>{s[p]?.attendants?.name || ''}</td>)}
                        {isAdminOrManager && <td><div className="row-actions"><button className="icon-btn is-danger" aria-label={`Clear ${dayShort(d)}`} onClick={() => remove(d, s)}><Trash size={18} /></button></div></td>}</tr>
                    ))}</tbody>
                  </table></div>
                )}
              </Sheet>
              <Sheet title="Last 30 days" note="Pump shifts worked by each person">
                {tally.length === 0 ? <Empty title="Nothing to count yet" /> : (
                  <ul className="bars">{tally.map(([name, n]) => <li key={name} style={{ gridTemplateColumns: 'minmax(90px, 40%) 1fr auto' }}><span>{name}</span><span className="track"><i style={{ width: `${(n / tally[0][1]) * 100}%` }} /></span><span className="v">{n}</span></li>)}</ul>
                )}
                {tally.length > 0 && <p className="sub" style={{ marginTop: 12 }}>{sum(tally, t => t[1])} shifts in all</p>}
              </Sheet>
            </div>
          </>)
        }}
      </Load>
    </Page>
  )
}
