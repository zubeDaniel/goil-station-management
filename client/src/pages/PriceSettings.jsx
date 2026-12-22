import { useState } from 'react'
import { Warning } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { dayYear, today } from '../lib/dates'
import { litres, money, num, signed } from '../lib/format'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/Confirm'
import { useRole } from '../hooks/useRole'
import { useData } from '../hooks/useData'
import { Empty, FuelTag, Load, NumberField, Page, SelectField, Sheet, TextField } from '../components/ui'
import Rolling from '../components/Rolling'

const NAME = { SXP: 'Super', DXP: 'Diesel' }

export default function PriceSettings() {
  const { showToast } = useToast()
  const confirm = useConfirm()
  const { isAdmin } = useRole()
  const [form, setForm] = useState({ fuel_type: 'SXP', price_per_litre: '', effective_date: today(), npa_reference: '' })
  const [margin, setMargin] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v }))
  const data = useData(async () => {
    const [p, c, s, g] = await Promise.all([api.get('/prices'), api.get('/prices/current'), api.get('/setup'), api.get('/suggestions')])
    return { prices: p.data, current: c.data, setup: s.data, suggestions: g.data.filter(x => x.status === 'pending') }
  })
  const run = async (fn, done, failed, detail) => {
    setBusy(true)
    try { await fn(); showToast('success', done, detail); await data.reload(); return true }
    catch (err) { showToast('error', failed, errorText(err)); return false }
    finally { setBusy(false) }
  }
  const savePrice = async (e, current) => {
    e.preventDefault()
    const now = num(current[form.fuel_type]?.price_per_litre), next = num(form.price_per_litre)
    // A slipped decimal here reprices every sale that follows.
    if (now && Math.abs(next - now) / now > 0.15 && !await confirm({ title: 'Is this price right?', body: `${NAME[form.fuel_type]} would go from ${money(now)} to ${money(next)} a litre, a change of ${Math.round(Math.abs(next - now) / now * 100)}%.`, action: 'Yes, save this price', safe: true })) return
    if (await run(() => api.post('/prices', { ...form, price_per_litre: next }), 'Price saved', 'The price was not saved', `${NAME[form.fuel_type]}, ${money(next)} from ${dayYear(form.effective_date)}`)) setForm(f => ({ ...f, price_per_litre: '' }))
  }
  return (
    <Page title="Prices" lead="Pump prices set by the NPA, and the margin you earn on each litre.">
      <Load from={data}>
        {({ prices, current, setup, suggestions }) => (<>
          <div className="price-board">{['SXP', 'DXP'].map(f => <div key={f} style={{ '--c': f === 'SXP' ? 'var(--sxp)' : '#4C8DDB' }}><span>{NAME[f]}, per litre</span><b>{current[f] ? <Rolling value={money(current[f].price_per_litre, Math.round(num(current[f].price_per_litre) * 1e4) % 100 ? 4 : 2)} /> : 'Not set'}</b><span>{current[f] ? `GHS, since ${dayYear(current[f].effective_date)}` : 'Add a price below'}</span></div>)}</div>
          {isAdmin && suggestions.length > 0 && (
            <Sheet title="Suggested prices" note="Check each one against the NPA bulletin before approving it.">
              <div className="table-wrap"><table><thead><tr><th>Fuel</th><th className="n">Suggested</th><th className="n">Now</th><th>Source</th><th /></tr></thead><tbody>{suggestions.map(s => (
                <tr key={s.id}><td><FuelTag fuel={s.fuel_type} /></td><td className="n"><strong>{money(s.suggested_price_per_litre)}</strong></td><td className="n">{current[s.fuel_type] ? money(current[s.fuel_type].price_per_litre) : ''}</td><td>{s.npa_reference}</td>
                  <td><div className="row-actions" style={{ gap: 8 }}><button className="btn btn-sm" disabled={busy} onClick={() => run(() => api.post(`/suggestions/${s.id}/reject`), 'Suggestion rejected', 'Could not reject it')}>Reject</button><button className="btn btn-sm btn-primary" disabled={busy} onClick={() => run(() => api.post(`/suggestions/${s.id}/approve`), 'Price approved', 'Could not approve it', 'In force from today')}>Approve</button></div></td></tr>
              ))}</tbody></table></div>
            </Sheet>
          )}
          <div className="cols cols-wide">
            <Sheet title="New price" note="For a price that starts with a new day. If it changed during the day, use the switch in the Meter book instead.">
              <form onSubmit={e => savePrice(e, current)}><div className="form">
                <SelectField label="Fuel" value={form.fuel_type} onChange={set('fuel_type')}><option value="SXP">Super</option><option value="DXP">Diesel</option></SelectField>
                <NumberField label="Price per litre" unit="GHS" step="0.0001" required value={form.price_per_litre} onChange={set('price_per_litre')} placeholder={current[form.fuel_type] ? money(current[form.fuel_type].price_per_litre) : '0.00'} />
                <TextField label="In force from" type="date" required value={form.effective_date} onChange={set('effective_date')} hint={form.effective_date > today() ? 'Starts by itself on that day' : undefined} />
                <TextField label="NPA reference" maxLength={200} placeholder="Bulletin number" value={form.npa_reference} onChange={set('npa_reference')} />
              </div>
              {form.effective_date < today() && <div className="notice warn" style={{ margin: '14px 0 0' }}><Warning size={20} weight="fill" /><p>Readings already saved keep the price they were saved with. Open and update each one in the Meter book to reprice it.</p></div>}
              <button className="btn btn-primary" style={{ marginTop: 18 }} disabled={busy || !(num(form.price_per_litre) > 0)}>Save price</button></form>
            </Sheet>
            <Sheet title="Dealer margin">
              <dl className="figures" style={{ gridTemplateColumns: '1fr', marginBottom: 16 }}><div><dt>Earned on every litre</dt><dd>GHS {money(setup?.dealer_margin_per_litre, 4)}</dd><small>{litres(1000)} sold earns GHS {money(num(setup?.dealer_margin_per_litre) * 1000)}</small></div></dl>
              <form onSubmit={async e => { e.preventDefault(); if (await run(() => api.put('/setup', { dealer_margin_per_litre: num(margin) }), 'Margin changed', 'The margin was not changed', `GHS ${money(margin, 4)} a litre`)) setMargin('') }}>
                <NumberField label="New margin" unit="GHS" step="0.0001" value={margin} onChange={setMargin} hint="Past monthly reports keep the margin they were first made with" />
                <button className="btn" style={{ marginTop: 14 }} disabled={busy || !(num(margin) > 0)}>Change margin</button>
              </form>
            </Sheet>
          </div>
          <Sheet title="Price history">
            {prices.length === 0 ? <Empty title="No prices yet" /> : (
              <div className="table-wrap"><table><thead><tr><th>In force from</th><th>Fuel</th><th className="n">Price (GHS)</th><th className="n">Change</th><th>NPA reference</th></tr></thead><tbody>{prices.slice(0, 40).map((p, i) => {
                const before = prices.slice(i + 1).find(x => x.fuel_type === p.fuel_type)
                return <tr key={p.id}><td className="d">{dayYear(p.effective_date)}{p.effective_time && p.effective_time !== '00:00:00' && `, ${p.effective_time.slice(0, 5)}`}</td><td><FuelTag fuel={p.fuel_type} /></td><td className="n"><strong>{money(p.price_per_litre, 4)}</strong></td><td className="n">{before ? signed(num(p.price_per_litre) - num(before.price_per_litre)) : ''}</td><td>{p.npa_reference}</td></tr>
              })}</tbody></table></div>
            )}
          </Sheet>
        </>)}
      </Load>
    </Page>
  )
}
