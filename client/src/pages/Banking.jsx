import { useState } from 'react'
import { PencilSimple, Plus, Trash, X } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { dayLong, dayShort, monthName, monthRange, today } from '../lib/dates'
import { downloadCsv, ghs, money, num, sum } from '../lib/format'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/Confirm'
import { useData } from '../hooks/useData'
import { useEntryDate, useMonth, useUnsaved } from '../hooks/useEntry'
import { CsvButton, Empty, Load, MonthPicker, NumberField, Page, Sheet, Tag, TextField } from '../components/ui'
import { Bars } from '../components/charts'

// NIB and UMB can be banked in several separate deposits on one day, one per slip.
const BANKS = [{ key: 'nib_deposits', label: 'NIB' }, { key: 'umb_deposits', label: 'UMB / MoMo' }]
const SINGLE = [{ key: 'gocard_ghs', label: 'GoCard' }, { key: 'coupons_50_ghs', label: 'Coupons at 50' }, { key: 'coupons_100_ghs', label: 'Coupons at 100' }]
const CHANNELS = [{ key: 'nib_ghs', label: 'NIB' }, { key: 'umb_momo_ghs', label: 'UMB / MoMo' }, ...SINGLE]
const MAX_DEPOSITS = 20
const blank = () => ({ amount: '', slip: '' })
// Rounded before adding, exactly as the server does, so the total never differs by a pesewa.
const r2 = (n) => Math.round(num(n) * 100) / 100

function DayEntry({ date, saved, reload, onSaved }) {
  const { showToast } = useToast()
  const start = () => ({
    ...Object.fromEntries(BANKS.map(b => [b.key, saved?.[b.key]?.length ? saved[b.key].map(d => ({ amount: String(d.amount_ghs), slip: d.slip_ref || '' })) : [blank()]])),
    ...Object.fromEntries(SINGLE.map(c => [c.key, saved && num(saved[c.key]) ? String(num(saved[c.key])) : ''])),
  })
  const [form, setForm] = useState(start)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  useUnsaved(dirty)
  const change = (fn) => { setDirty(true); setForm(fn) }
  const setDeposit = (bank, i, k) => (v) => change(f => ({ ...f, [bank]: f[bank].map((d, j) => (j === i ? { ...d, [k]: v } : d)) }))
  const total = sum(BANKS, b => sum(form[b.key], d => r2(d.amount))) + sum(SINGLE, c => form[c.key])

  const save = async () => {
    setSaving(true)
    try {
      const body = { entry_date: date, ...Object.fromEntries(SINGLE.map(c => [c.key, num(form[c.key])])),
        ...Object.fromEntries(BANKS.map(b => [b.key, form[b.key].filter(d => r2(d.amount) > 0).map(d => ({ amount_ghs: r2(d.amount), slip_ref: d.slip.trim() }))])) }
      if (saved) await api.put(`/banking/${saved.id}`, body)
      else await api.post('/banking', body)
      setDirty(false)
      showToast('success', `Banking ${saved ? 'updated' : 'saved'}`, dayShort(date))
      onSaved()
    } catch (err) { showToast('error', 'The banking was not saved', errorText(err)) }
    finally { await reload(); setSaving(false) }
  }
  return (<>
    <div className="cols" style={{ marginBottom: 0 }}>
      {BANKS.map(b => (
        <section key={b.key} className="deposits" aria-label={b.label}>
          <h3>{b.label}<span className="num">{ghs(sum(form[b.key], d => r2(d.amount)))}</span></h3>
          {form[b.key].map((d, i) => (
            <div className="deposit" key={i}>
              <NumberField label={form[b.key].length > 1 ? `Deposit ${i + 1}` : 'Amount'} unit="GHS" placeholder="0.00" value={d.amount} onChange={setDeposit(b.key, i, 'amount')} />
              <TextField label="Slip number" maxLength={60} placeholder="Optional" value={d.slip} onChange={setDeposit(b.key, i, 'slip')} />
              <button className="icon-btn is-danger" aria-label={`Remove ${b.label} deposit ${i + 1}`} disabled={form[b.key].length === 1} onClick={() => change(f => ({ ...f, [b.key]: f[b.key].filter((_, j) => j !== i) }))}><X size={18} /></button>
            </div>
          ))}
          <button className="btn btn-sm" disabled={form[b.key].length >= MAX_DEPOSITS} onClick={() => change(f => ({ ...f, [b.key]: [...f[b.key], blank()] }))}><Plus size={16} /> Add another slip</button>
        </section>
      ))}
    </div>
    <section className="deposits"><h3>Other channels</h3><div className="form">{SINGLE.map(c => <NumberField key={c.key} label={c.label} unit="GHS" placeholder="0.00" value={form[c.key]} onChange={v => change(f => ({ ...f, [c.key]: v }))} />)}</div></section>
    <div className="savebar">
      <dl><div><dt>Total banked</dt><dd>{ghs(total)}</dd></div></dl>
      <div className="end">{dirty && <button className="btn" onClick={() => { setForm(start()); setDirty(false) }}>Undo changes</button>}
        <button className={`btn btn-primary ${saving ? 'is-busy' : ''}`} onClick={save} disabled={saving || (!saved && !(total > 0))}>{saving ? 'Saving' : saved ? 'Update banking' : 'Save banking'}</button></div>
    </div>
  </>)
}

// Several slips: each on its own line, the day's total underneath.
const Deposits = ({ list, total }) => {
  const slip = (d) => d.slip_ref && <span className="sub">slip {d.slip_ref}</span>
  if (!list || list.length < 2) return <>{num(total) ? money(total) : ''}{list?.[0] && slip(list[0])}</>
  return <div className="split-cell">{list.map((d, i) => <div key={i}>{money(d.amount_ghs)}{slip(d)}</div>)}<div>{money(total)}</div></div>
}

export default function Banking() {
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [date, setDate] = useEntryDate()
  const [month, setMonth] = useMonth()
  const day = useData(() => api.get('/banking', { params: { start_date: date, end_date: date } }).then(r => ({ date, saved: r.data[0] || null })), date)
  const range = monthRange(month)
  const list = useData(() => api.get('/banking', { params: { start_date: range.start, end_date: range.end } }).then(r => r.data), month)
  const remove = async (r) => {
    if (!await confirm({ title: 'Delete this day’s banking?', body: `${dayLong(r.entry_date)}, ${ghs(r.total_banked_ghs)}, with every slip. This cannot be undone.`, action: 'Delete banking' })) return
    try { await api.delete(`/banking/${r.id}`); showToast('success', 'Banking deleted', dayShort(r.entry_date)); list.reload(); day.reload() }
    catch (err) { showToast('error', 'Could not delete the banking', errorText(err)) }
  }
  return (
    <Page title="Banking" lead="Deposits by the date on the slip, one line for each slip.">
      <Sheet>
        <div className="toolbar"><TextField label="Date on the slips" type="date" max={today()} value={date} onChange={setDate} />{day.data?.date === date && day.data.saved && <p className="covers"><Tag tone="good">Saved</Tag></p>}</div>
        <Load from={{ ...day, data: day.data?.date === date ? day.data : null }}>{d => <DayEntry key={date} date={date} saved={d.saved} reload={day.reload} onSaved={list.reload} />}</Load>
      </Sheet>
      <Sheet title={monthName(month)} aside={<><MonthPicker value={month} onChange={setMonth} />
        <CsvButton disabled={!list.data?.length} onClick={() => downloadCsv(`banking-${month}.csv`, [['Date', 'entry_date'], ...CHANNELS.map(c => [c.label, c.key]), ['Total', 'total_banked_ghs'], ['Slips', r => [...r.nib_deposits, ...r.umb_deposits].map(d => d.slip_ref).filter(Boolean).join(' ')]], list.data)} /></>}>
        <Load from={list}>
          {rows => rows.length === 0 ? <Empty title="No banking entered this month" /> : (<>
            <div className="cols cols-wide"><div><h3>Where it was banked</h3><Bars rows={CHANNELS.map(c => ({ label: c.label, value: sum(rows, c.key) })).filter(c => c.value > 0)} /></div>
              <dl className="figures" style={{ gridTemplateColumns: '1fr' }}><div><dt>Total banked</dt><dd>{ghs(sum(rows, 'total_banked_ghs'))}</dd><small>{rows.length} banking days. The monthly report compares this with sales.</small></div></dl></div>
            <div className="table-wrap"><table>
              <thead><tr><th>Date</th>{CHANNELS.map(c => <th key={c.key} className="n">{c.label}</th>)}<th className="n">Total</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{rows.map(r => (
                <tr key={r.id} className={r.entry_date === date ? 'is-editing' : ''}><td className="d">{dayShort(r.entry_date)}</td><td className="n"><Deposits list={r.nib_deposits} total={r.nib_ghs} /></td><td className="n"><Deposits list={r.umb_deposits} total={r.umb_momo_ghs} /></td>
                  {SINGLE.map(c => <td key={c.key} className="n">{num(r[c.key]) ? money(r[c.key]) : ''}</td>)}<td className="n"><strong>{money(r.total_banked_ghs)}</strong></td>
                  <td><div className="row-actions"><button className="icon-btn" aria-label={`Edit ${dayShort(r.entry_date)}`} onClick={() => setDate(r.entry_date)}><PencilSimple size={18} /></button><button className="icon-btn is-danger" aria-label={`Delete ${dayShort(r.entry_date)}`} onClick={() => remove(r)}><Trash size={18} /></button></div></td></tr>
              ))}</tbody>
              <tfoot><tr><td>Total</td>{CHANNELS.map(c => <td key={c.key} className="n">{money(sum(rows, c.key))}</td>)}<td className="n">{money(sum(rows, 'total_banked_ghs'))}</td><td /></tr></tfoot>
            </table></div>
          </>)}
        </Load>
      </Sheet>
    </Page>
  )
}
