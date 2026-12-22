import { useState } from 'react'
import { ArrowCounterClockwise, PencilSimple, Plus, Printer } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { dayLong, dayShort, dayYear, today } from '../lib/dates'
import { downloadCsv, ghs, litres, money, num, percent, sum } from '../lib/format'
import { priceOn } from '../lib/prices'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/Confirm'
import { useData } from '../hooks/useData'
import { CsvButton, Derived, Empty, Load, Modal, NumberField, Page, SelectField, Sheet, Tag, TextField } from '../components/ui'

const blankSale = (creditor_id = '') => ({ sale_date: today(), creditor_id, sxp_litres: '', dxp_litres: '' })
const blankPayment = () => ({ payment_date: today(), amount_ghs: '', payment_method: '', reference: '' })
const METHODS = ['Cash', 'Bank transfer', 'Cheque', 'MoMo']

function AddCreditor({ onClose, onSaved }) {
  const { showToast } = useToast()
  const [form, setForm] = useState({ name: '', contact_name: '', contact_phone: '', credit_limit_ghs: '' })
  const [busy, setBusy] = useState(false)
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v }))
  const save = async (e) => {
    e.preventDefault(); setBusy(true)
    try { await api.post('/creditors', form); showToast('success', 'Creditor added', form.name); onSaved(); onClose() }
    catch (err) { showToast('error', 'The creditor was not added', errorText(err)); setBusy(false) }
  }
  return (
    <Modal title="Add a creditor" onClose={onClose}>
      <form onSubmit={save}><div className="form">
        <TextField className="full" label="Company name" required maxLength={120} value={form.name} onChange={set('name')} />
        <TextField label="Contact person" value={form.contact_name} onChange={set('contact_name')} /><TextField label="Phone" type="tel" value={form.contact_phone} onChange={set('contact_phone')} />
        <NumberField className="full" label="Credit limit" unit="GHS" value={form.credit_limit_ghs} onChange={set('credit_limit_ghs')} hint="You are warned when the balance reaches 80% of this" />
      </div><button className="btn btn-primary" style={{ marginTop: 18 }} disabled={busy}>{busy ? 'Adding' : 'Add creditor'}</button></form>
    </Modal>
  )
}

function EditLimit({ creditor, onClose, onSaved }) {
  const { showToast } = useToast()
  const [limit, setLimit] = useState(String(num(creditor.credit_limit_ghs) || ''))
  const [busy, setBusy] = useState(false)
  const save = async (e) => {
    e.preventDefault(); setBusy(true)
    try { await api.put(`/creditors/${creditor.id}/credit-limit`, { credit_limit_ghs: num(limit) }); showToast('success', 'Credit limit changed', `${creditor.name}, ${ghs(limit, 0)}`); onSaved(); onClose() }
    catch (err) { showToast('error', 'The limit was not changed', errorText(err)); setBusy(false) }
  }
  return (
    <Modal title="Change credit limit" note={creditor.name} size="sm" onClose={onClose}>
      <form className="stack" onSubmit={save}><NumberField label="Credit limit" unit="GHS" autoFocus value={limit} onChange={setLimit} hint="0 means no limit is set" /><button className="btn btn-primary" disabled={busy}>Save limit</button></form>
    </Modal>
  )
}

function Payment({ creditor, payment, onClose, onSaved }) {
  const { showToast } = useToast()
  const [form, setForm] = useState(() => (payment ? { payment_date: payment.payment_date, amount_ghs: String(num(payment.amount_ghs)), payment_method: payment.payment_method || '', reference: payment.reference || '' } : blankPayment()))
  const [busy, setBusy] = useState(false)
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v }))
  const owed = num(creditor.current_balance_ghs) + (payment ? num(payment.amount_ghs) : 0)
  const save = async (e) => {
    e.preventDefault(); setBusy(true)
    try {
      if (payment) await api.put(`/creditors/payments/${payment.id}`, form)
      else await api.post('/creditors/payments', { ...form, creditor_id: creditor.id })
      showToast('success', `Payment ${payment ? 'updated' : 'recorded'}`, `${ghs(form.amount_ghs)} from ${creditor.name}`)
      onSaved(); onClose()
    } catch (err) { showToast('error', 'The payment was not saved', errorText(err)); setBusy(false) }
  }
  return (
    <Modal title={payment ? 'Edit payment' : 'Record a payment'} note={`${creditor.name} owes ${ghs(owed)}`} onClose={onClose}>
      <form onSubmit={save}><div className="form">
        <TextField label="Date received" type="date" max={today()} required value={form.payment_date} onChange={set('payment_date')} />
        <NumberField label="Amount" unit="GHS" required value={form.amount_ghs} onChange={set('amount_ghs')} hint={num(form.amount_ghs) > owed + 0.005 ? `${ghs(num(form.amount_ghs) - owed)} more than is owed. The balance will stop at zero.` : undefined} />
        <SelectField label="How it was paid" value={form.payment_method} onChange={set('payment_method')}><option value="">Not set</option>{METHODS.map(m => <option key={m}>{m}</option>)}</SelectField>
        <TextField label="Reference" placeholder="Optional" maxLength={80} value={form.reference} onChange={set('reference')} />
      </div><button className="btn btn-primary" style={{ marginTop: 18 }} disabled={busy || !(num(form.amount_ghs) > 0)}>{busy ? 'Saving' : payment ? 'Update payment' : 'Record payment'}</button></form>
    </Modal>
  )
}

// Sales and payments in the order they were recorded, with a running balance.
function Statement({ creditor, sales, version, onClose, onEdit, onReverse }) {
  const payments = useData(() => api.get('/creditors/payments', { params: { creditor_id: creditor.id } }).then(r => r.data), `${creditor.id}|${version}`)
  // Only the printed heading needs this, so a failure leaves the station's usual name.
  const station = useData(() => api.get('/setup').then(r => r.data)).data
  return (
    <Modal title={creditor.name} letterhead={<><strong>{station?.station_name || 'Kuntunso GOIL Station'}</strong>{station?.location && <span>{station.location}</span>}</>} note={[creditor.contact_name, creditor.contact_phone, `Statement on ${dayYear(today())}`].filter(Boolean).join(', ')} size="lg" onClose={onClose}
      footer={<><button className="btn" onClick={() => window.print()}><Printer size={18} /> Print</button><button className="btn btn-primary" onClick={onClose}>Close</button></>}>
      <Load from={payments}>
        {paid => {
          const lines = [
            ...sales.map(s => ({ id: s.id, date: s.sale_date, at: s.created_at, text: [num(s.sxp_litres) && `${litres(s.sxp_litres, 2)} Super`, num(s.dxp_litres) && `${litres(s.dxp_litres, 2)} Diesel`].filter(Boolean).join(', '), sale: num(s.total_amount_ghs) })),
            ...paid.map(p => ({ id: p.id, date: p.payment_date, at: p.created_at, text: ['Payment', p.payment_method, p.reference].filter(Boolean).join(', '), payment: num(p.amount_ghs), raw: p })),
          ].sort((a, b) => a.date.localeCompare(b.date) || String(a.at).localeCompare(String(b.at)))
          const latest = lines.reduce((m, l) => (String(l.at) > String(m?.at || '') ? l : m), null)
          let balance = 0
          const rows = lines.map(l => { balance = Math.max(0, balance + (l.sale || 0) - (l.payment || 0)); return { ...l, balance } }).reverse()
          return (<>
            <dl className="figures" style={{ marginBottom: 18 }}><div><dt>Fuel taken</dt><dd>{ghs(sum(lines, 'sale'))}</dd></div><div><dt>Paid</dt><dd>{ghs(sum(lines, 'payment'))}</dd></div><div><dt>Owed now</dt><dd>{ghs(creditor.current_balance_ghs)}</dd></div></dl>
            {rows.length === 0 ? <Empty title="Nothing recorded yet" /> : (
              <div className="table-wrap"><table>
                <thead><tr><th>Date</th><th>Details</th><th className="n">Sale</th><th className="n">Payment</th><th className="n">Balance</th><th className="no-print"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>{rows.map(l => (
                  <tr key={l.id}><td className="d">{dayYear(l.date)}</td><td>{l.text}</td><td className="n">{l.sale ? money(l.sale) : ''}</td><td className="n">{l.payment ? money(l.payment) : ''}</td><td className="n"><strong>{money(l.balance)}</strong></td>
                    {/* Only the newest entry can be changed: an older one would leave every later balance wrong. */}
                    <td className="no-print">{l.raw && l.id === latest?.id && <div className="row-actions"><button className="icon-btn" aria-label="Edit payment" onClick={() => onEdit(l.raw)}><PencilSimple size={18} /></button><button className="icon-btn is-danger" aria-label="Reverse payment" onClick={() => onReverse(l.raw)}><ArrowCounterClockwise size={18} /></button></div>}</td></tr>
                ))}</tbody>
              </table></div>
            )}
          </>)
        }}
      </Load>
    </Modal>
  )
}

export default function Creditors() {
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [open, setOpen] = useState(null) // { kind: 'add' | 'limit' | 'payment' | 'statement', creditor, payment }
  const [version, setVersion] = useState(0)
  const [sale, setSale] = useState(blankSale)
  const [editing, setEditing] = useState(null)
  const [saving, setSaving] = useState(false)
  const [shown, setShown] = useState('')
  const data = useData(async () => {
    const [c, s, p] = await Promise.all([api.get('/creditors'), api.get('/creditors/credit-sales'), api.get('/prices')])
    return { creditors: c.data, sales: s.data, prices: p.data }
  })
  const refresh = () => { data.reload(); setVersion(v => v + 1) }

  const saveSale = async (e, creditorId) => {
    e.preventDefault(); setSaving(true)
    const body = { sale_date: sale.sale_date, creditor_id: creditorId, sxp_litres: num(sale.sxp_litres), dxp_litres: num(sale.dxp_litres) }
    try {
      if (editing) await api.put(`/creditors/credit-sales/${editing}`, body)
      else await api.post('/creditors/credit-sales', body)
      showToast('success', `Credit sale ${editing ? 'updated' : 'saved'}`, dayShort(body.sale_date))
      setEditing(null); setSale({ ...blankSale(creditorId), sale_date: sale.sale_date }); refresh()
    } catch (err) { showToast('error', 'The credit sale was not saved', errorText(err)) }
    finally { setSaving(false) }
  }
  const editSale = (s) => {
    setEditing(s.id); setSale({ sale_date: s.sale_date, creditor_id: s.creditor_id, sxp_litres: num(s.sxp_litres) ? String(num(s.sxp_litres)) : '', dxp_litres: num(s.dxp_litres) ? String(num(s.dxp_litres)) : '' })
    document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const act = async (ask, run, done, failed) => {
    if (ask && !await confirm(ask)) return
    try { await run(); showToast('success', done); refresh() } catch (err) { showToast('error', failed, errorText(err)) }
  }
  const reverseSale = (s) => act({ title: 'Reverse this credit sale?', body: `${dayLong(s.sale_date)}, ${ghs(s.total_amount_ghs)}. The amount comes off what ${s.creditors?.name || 'the creditor'} owes. This cannot be undone.`, action: 'Reverse sale' }, () => api.delete(`/creditors/credit-sales/${s.id}`), 'Credit sale reversed', 'Could not reverse the sale')
  const reversePayment = (p) => act({ title: 'Reverse this payment?', body: `${dayLong(p.payment_date)}, ${ghs(p.amount_ghs)}. The balance goes back to what it was before. This cannot be undone.`, action: 'Reverse payment' }, () => api.delete(`/creditors/payments/${p.id}`), 'Payment reversed', 'Could not reverse the payment')
  const deactivate = (c) => act({ title: `Close ${c.name}’s account?`, body: 'They no longer appear when you record credit sales. Their history stays and you can reopen the account later.', action: 'Close account' }, () => api.put(`/creditors/${c.id}/deactivate`), 'Account closed', 'Could not close the account')
  const reactivate = (c) => act(null, () => api.put(`/creditors/${c.id}/reactivate`), 'Account reopened', 'Could not reopen the account')

  return (
    <Page title="Creditors" lead="Who buys fuel on credit, what they owe and what they have paid."
      actions={<button className="btn btn-primary" onClick={() => setOpen({ kind: 'add' })}><Plus size={18} /> Add a creditor</button>}>
      <Load from={data}>
        {({ creditors, sales, prices }) => {
          const active = creditors.filter(c => c.is_active !== false), closed = creditors.filter(c => c.is_active === false)
          const chosen = sale.creditor_id || active[0]?.id || ''
          const options = [...active, ...closed.filter(c => c.id === chosen)]
          const p = { SXP: priceOn(prices, 'SXP', sale.sale_date), DXP: priceOn(prices, 'DXP', sale.sale_date) }
          const amount = num(sale.sxp_litres) * p.SXP + num(sale.dxp_litres) * p.DXP
          const c = creditors.find(x => x.id === chosen)
          const after = num(c?.current_balance_ghs) + amount, limit = num(c?.credit_limit_ghs)
          const history = sales.filter(s => !shown || s.creditor_id === shown)
          const current = open?.creditor && creditors.find(x => x.id === open.creditor.id)
          // Each creditor's newest record is the only one the database lets you change.
          const newest = {}
          sales.forEach(s => { if (!newest[s.creditor_id] || s.created_at > newest[s.creditor_id].created_at) newest[s.creditor_id] = s })
          return (<>
            <div className="cols">
              <Sheet title="Accounts" note={`${ghs(sum(creditors, 'current_balance_ghs'))} owed in total`}>
                {active.length === 0 && <Empty title="No creditors yet">Add the first company that buys on credit.</Empty>}
                {active.map(c => {
                  const owed = num(c.current_balance_ghs), lim = num(c.credit_limit_ghs), used = lim > 0 ? (owed / lim) * 100 : null
                  return (
                    <section className="creditor" key={c.id}>
                      <header><div><h3>{c.name}</h3><span className="sub">{[c.contact_name, c.contact_phone].filter(Boolean).join(', ')}</span></div>
                        {used !== null && used >= 80 ? <Tag tone={used >= 100 ? 'bad' : 'warn'}>{used >= 100 ? 'Over the limit' : 'Near the limit'}</Tag> : owed <= 0.005 ? <Tag tone="good">Nothing owed</Tag> : null}</header>
                      <div className="figures" style={{ gridTemplateColumns: '1fr' }}><div style={{ border: 0, padding: 0 }}><dd>{ghs(owed)}</dd></div></div>
                      {used !== null ? (<><div className={`meter ${used >= 100 ? 'bad' : used >= 80 ? 'warn' : ''}`} role="img" aria-label={`${percent(used, 0)} of the limit used`}><i style={{ width: `${Math.min(used, 100)}%` }} /></div>
                        <span className="sub">{percent(used, 0)} of the {ghs(lim, 0)} limit, {owed > lim ? `${ghs(owed - lim, 0)} over` : `${ghs(lim - owed, 0)} left`}</span></>) : <span className="sub" style={{ color: 'var(--amber)' }}>No credit limit set</span>}
                      <footer><button className="btn btn-sm btn-primary" onClick={() => setOpen({ kind: 'payment', creditor: c })}>Record payment</button><button className="btn btn-sm" onClick={() => setOpen({ kind: 'statement', creditor: c })}>Statement</button>
                        <button className="btn btn-sm" onClick={() => setOpen({ kind: 'limit', creditor: c })}>{lim > 0 ? 'Change limit' : 'Set a limit'}</button>
                        {owed <= 0.005 && <button className="btn btn-sm btn-text" onClick={() => deactivate(c)}>Close account</button>}</footer>
                    </section>
                  )
                })}
                {closed.length > 0 && (<><h3 style={{ marginTop: 22 }}>Closed accounts</h3><ul className="people" style={{ gridTemplateColumns: '1fr' }}>{closed.map(c => (
                  <li key={c.id}>{c.name}{num(c.current_balance_ghs) > 0 && <Tag tone="bad">Owes {ghs(c.current_balance_ghs)}</Tag>}<div className="row-actions">{num(c.current_balance_ghs) > 0 && <button className="btn btn-sm" onClick={() => setOpen({ kind: 'payment', creditor: c })}>Record payment</button>}<button className="btn btn-sm btn-text" onClick={() => setOpen({ kind: 'statement', creditor: c })}>Statement</button><button className="btn btn-sm btn-text" onClick={() => reactivate(c)}>Reopen</button></div></li>
                ))}</ul></>)}
              </Sheet>
              <Sheet title={editing ? 'Edit credit sale' : 'New credit sale'} note={editing ? 'To move a sale to another company, reverse it and enter it again.' : undefined}>
                <form onSubmit={e => saveSale(e, chosen)}>
                  <div className="form">
                    <TextField label="Date entered" type="date" max={today()} required value={sale.sale_date} onChange={v => setSale(s => ({ ...s, sale_date: v }))} />
                    <SelectField label="Creditor" value={chosen} disabled={!!editing} onChange={v => setSale(s => ({ ...s, creditor_id: v }))}>{options.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</SelectField>
                    <NumberField label="Super" unit="L" placeholder="0.00" value={sale.sxp_litres} onChange={v => setSale(s => ({ ...s, sxp_litres: v }))} hint={p.SXP ? `${money(p.SXP)} per litre that day` : 'No Super price for that day'} />
                    <NumberField label="Diesel" unit="L" placeholder="0.00" value={sale.dxp_litres} onChange={v => setSale(s => ({ ...s, dxp_litres: v }))} hint={p.DXP ? `${money(p.DXP)} per litre that day` : 'No Diesel price for that day'} />
                    <Derived label="Amount" value={ghs(amount)} />
                    {c && !editing && <Derived label="They will owe" tone={limit > 0 && after > limit ? 'is-down' : 'is-plain'} value={ghs(after)} hint={limit > 0 && after > limit ? `${ghs(after - limit, 0)} over the limit` : undefined} />}
                  </div>
                  <div className="row-actions" style={{ gap: 8, marginTop: 18 }}>{editing && <button type="button" className="btn" onClick={() => { setEditing(null); setSale(blankSale(chosen)) }}>Cancel</button>}
                    <button className="btn btn-primary" disabled={saving || !chosen || !(amount > 0)}>{saving ? 'Saving' : editing ? 'Update sale' : 'Save sale'}</button></div>
                </form>
              </Sheet>
            </div>
            <Sheet title="Credit sales" aside={<><select aria-label="Creditor" style={{ width: 210 }} value={shown} onChange={e => setShown(e.target.value)}><option value="">All creditors</option>{creditors.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              <CsvButton disabled={!history.length} onClick={() => downloadCsv('credit-sales.csv', [['Date entered', 'sale_date'], ['Creditor', s => s.creditors?.name], ['Super litres', 'sxp_litres'], ['Diesel litres', 'dxp_litres'], ['Super GHS', 'sxp_amount_ghs'], ['Diesel GHS', 'dxp_amount_ghs'], ['Total GHS', 'total_amount_ghs']], history)} /></>}>
              {history.length === 0 ? <Empty title="No credit sales yet" /> : (
                <div className="table-wrap"><table>
                  <thead><tr><th>Date entered</th><th>Creditor</th><th className="n">Super (L)</th><th className="n">Diesel (L)</th><th className="n">Amount (GHS)</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>{history.slice(0, 40).map(s => (
                    <tr key={s.id} className={editing === s.id ? 'is-editing' : ''}><td className="d">{dayShort(s.sale_date)}</td><td>{s.creditors?.name}</td><td className="n">{num(s.sxp_litres) ? money(s.sxp_litres) : ''}</td><td className="n">{num(s.dxp_litres) ? money(s.dxp_litres) : ''}</td><td className="n"><strong>{money(s.total_amount_ghs)}</strong></td>
                      <td>{newest[s.creditor_id]?.id === s.id && <div className="row-actions"><button className="icon-btn" aria-label="Edit sale" onClick={() => editSale(s)}><PencilSimple size={18} /></button><button className="icon-btn is-danger" aria-label="Reverse sale" onClick={() => reverseSale(s)}><ArrowCounterClockwise size={18} /></button></div>}</td></tr>
                  ))}</tbody>
                </table></div>
              )}
              {history.length > 0 && <p className="sub" style={{ marginTop: 12 }}>{history.length > 40 ? `The latest 40 of ${history.length}. Download the CSV for the rest. ` : ''}Only a creditor’s latest entry can be edited or reversed, so later balances stay right.</p>}
            </Sheet>
            {open?.kind === 'add' && <AddCreditor onClose={() => setOpen(null)} onSaved={refresh} />}
            {open?.kind === 'limit' && current && <EditLimit creditor={current} onClose={() => setOpen(null)} onSaved={refresh} />}
            {open?.kind === 'payment' && current && <Payment creditor={current} payment={open.payment} onClose={() => setOpen(null)} onSaved={refresh} />}
            {open?.kind === 'statement' && current && <Statement creditor={current} version={version} sales={sales.filter(s => s.creditor_id === current.id)} onClose={() => setOpen(null)} onEdit={p => setOpen({ kind: 'payment', creditor: current, payment: p })} onReverse={reversePayment} />}
          </>)
        }}
      </Load>
    </Page>
  )
}
