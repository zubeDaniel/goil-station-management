import { useState } from 'react'
import { PencilSimple, Trash } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { addDays, dayLong, dayShort, monthName, monthRange, today } from '../lib/dates'
import { downloadCsv, ghs, litres, money, num, sum } from '../lib/format'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/Confirm'
import { useData } from '../hooks/useData'
import { useMonth } from '../hooks/useEntry'
import { CsvButton, Empty, Load, MonthPicker, NumberField, Page, Sheet, TextField } from '../components/ui'
import { Bars } from '../components/charts'

const CATEGORIES = ['Salaries', 'Maintenance', 'Utilities', 'Supplies', 'Transport', 'Other']
const blank = () => ({ expense_date: today(), category: 'Salaries', amount_ghs: '', description: '', receipt_number: '' })

export default function Expenses() {
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [month, setMonth] = useMonth()
  const [form, setForm] = useState(blank)
  const [editing, setEditing] = useState(null)
  const [saving, setSaving] = useState(false)
  const range = monthRange(month)
  const data = useData(async () => {
    const [e, s, m] = await Promise.all([
      api.get('/expenses', { params: { start_date: range.start, end_date: range.end } }), api.get('/setup'),
      // Readings dated the 2nd cover the 1st, so a month of sales is stored one day
      // later. The monthly report counts it this way too; before, the two disagreed.
      api.get('/meter', { params: { start_date: addDays(range.start, 1), end_date: addDays(range.end, 1) } }),
    ])
    return { expenses: e.data, margin: num(s.data.dealer_margin_per_litre) || 0.3, litres: sum(m.data, 'litres_sold') }
  }, month)
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v }))
  const stop = () => { setEditing(null); setForm(blank()) }

  const save = async (e) => {
    e.preventDefault(); setSaving(true)
    try {
      if (editing) await api.put(`/expenses/${editing}`, form)
      else await api.post('/expenses', form)
      showToast('success', `Expense ${editing ? 'updated' : 'saved'}`, `${form.description}, ${ghs(form.amount_ghs)}`)
      const keep = { ...blank(), expense_date: form.expense_date, category: form.category }
      setEditing(null); setForm(editing ? blank() : keep)
      data.reload()
    } catch (err) { showToast('error', 'The expense was not saved', errorText(err)) }
    finally { setSaving(false) }
  }
  const edit = (r) => {
    setEditing(r.id); setForm({ expense_date: r.expense_date, category: r.category, amount_ghs: String(num(r.amount_ghs)), description: r.description || '', receipt_number: r.receipt_number || '' })
    document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const remove = async (r) => {
    if (!await confirm({ title: 'Delete this expense?', body: `${r.description}, ${ghs(r.amount_ghs)}, ${dayLong(r.expense_date)}.`, action: 'Delete expense' })) return
    try { await api.delete(`/expenses/${r.id}`); showToast('success', 'Expense deleted'); if (editing === r.id) stop(); data.reload() }
    catch (err) { showToast('error', 'Could not delete the expense', errorText(err)) }
  }
  return (
    <Page title="Expenses" lead="What it costs to run the station. The monthly report takes this off the dealer margin.">
      <Sheet title={editing ? 'Edit expense' : 'New expense'}>
        <form onSubmit={save}>
          <div className="form">
            <fieldset className="field full" style={{ border: 0 }}><legend style={{ fontWeight: 600, fontSize: '.93rem', marginBottom: 6 }}>Category</legend>
              <div className="choices">{CATEGORIES.map(c => <label key={c}><input type="radio" name="category" checked={form.category === c} onChange={() => set('category')(c)} />{c}</label>)}</div></fieldset>
            <TextField label="Date" type="date" max={today()} required value={form.expense_date} onChange={set('expense_date')} />
            <NumberField label="Amount" unit="GHS" required value={form.amount_ghs} onChange={set('amount_ghs')} placeholder="0.00" />
            <TextField label="What it was for" required maxLength={500} value={form.description} onChange={set('description')} />
            <TextField label="Receipt number" maxLength={80} placeholder="Optional" value={form.receipt_number} onChange={set('receipt_number')} />
          </div>
          <div className="row-actions" style={{ gap: 8, marginTop: 18 }}>{editing && <button type="button" className="btn" onClick={stop}>Cancel</button>}
            <button className="btn btn-primary" disabled={saving || !(num(form.amount_ghs) > 0) || !form.description.trim()}>{saving ? 'Saving' : editing ? 'Update expense' : 'Save expense'}</button></div>
        </form>
      </Sheet>
      <Sheet title={monthName(month)} aside={<><MonthPicker value={month} onChange={setMonth} /><CsvButton disabled={!data.data?.expenses.length} onClick={() => downloadCsv(`expenses-${month}.csv`, [['Date', 'expense_date'], ['Category', 'category'], ['What for', 'description'], ['Amount GHS', 'amount_ghs'], ['Receipt', 'receipt_number']], data.data.expenses)} /></>}>
        <Load from={data}>
          {({ expenses, margin, litres: sold }) => {
            const spent = sum(expenses, 'amount_ghs'), earned = sold * margin, left = earned - spent
            return (<>
              <dl className="figures" style={{ marginBottom: 22 }}>
                <div><dt>Dealer margin</dt><dd>{ghs(earned)}</dd><small>{litres(sold)} at {money(margin)} a litre</small></div>
                <div><dt>Expenses</dt><dd>{ghs(spent)}</dd><small>{expenses.length} entries</small></div>
                <div><dt>Left over</dt><dd className={left < 0 ? 'is-down' : ''}>{ghs(left)}</dd><small>{left < 0 ? 'Expenses are more than the margin' : expenses.length ? 'Margin after expenses' : 'No expenses entered, so this is not profit yet'}</small></div>
              </dl>
              {expenses.length === 0 ? <Empty title="No expenses this month" /> : (<>
                <h3>Where the money went</h3>
                <Bars rows={CATEGORIES.map(c => ({ label: c, value: sum(expenses.filter(e => e.category === c), 'amount_ghs') })).filter(c => c.value > 0).sort((a, b) => b.value - a.value)} />
                <div className="table-wrap" style={{ marginTop: 22 }}><table>
                  <thead><tr><th>Date</th><th>What for</th><th>Category</th><th>Receipt</th><th className="n">Amount (GHS)</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>{expenses.map(r => (
                    <tr key={r.id} className={editing === r.id ? 'is-editing' : ''}><td className="d">{dayShort(r.expense_date)}</td><td>{r.description}</td><td>{r.category}</td><td>{r.receipt_number}</td><td className="n"><strong>{money(r.amount_ghs)}</strong></td>
                      <td><div className="row-actions"><button className="icon-btn" aria-label={`Edit ${r.description}`} onClick={() => edit(r)}><PencilSimple size={18} /></button><button className="icon-btn is-danger" aria-label={`Delete ${r.description}`} onClick={() => remove(r)}><Trash size={18} /></button></div></td></tr>
                  ))}</tbody>
                </table></div>
              </>)}
            </>)
          }}
        </Load>
      </Sheet>
    </Page>
  )
}
