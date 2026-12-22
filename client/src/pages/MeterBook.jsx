import { Fragment, useMemo, useState } from 'react'
import { Truck, Warning } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { addDays, dayLong, dayShort, today } from '../lib/dates'
import { downloadCsv, ghs, litres, money, num, sum } from '../lib/format'
import { priceOn } from '../lib/prices'
import { useToast } from '../components/Toast'
import { useRole } from '../hooks/useRole'
import { useData } from '../hooks/useData'
import { useEntryDate, useUnsaved } from '../hooks/useEntry'
import { CsvButton, Derived, Empty, FuelTag, Load, NumberField, Page, SelectField, Sheet, Tag, TextField, Toggle } from '../components/ui'

const NOZZLES = [
  { key: 'P1_SXP', pump: 'P1', fuel: 'SXP' }, { key: 'P1_DXP', pump: 'P1', fuel: 'DXP' },
  { key: 'P2_SXP', pump: 'P2', fuel: 'SXP' }, { key: 'P2_DXP', pump: 'P2', fuel: 'DXP' },
  { key: 'P3_DXP', pump: 'P3', fuel: 'DXP' },
]
const WINDOW = 45            // days of readings fetched to find each nozzle's last closing
const UNLIKELY_LITRES = 10000 // the same ceiling the monthly report checks against

// Everything needed to fill in one day, fetched together.
async function loadDay(date) {
  const from = addDays(date, -WINDOW)
  const [meter, shifts, prices, attendants, setup, deliveries] = await Promise.all([
    api.get('/meter', { params: { start_date: from, end_date: date } }),
    api.get('/shifts', { params: { start_date: date, end_date: date } }),
    api.get('/prices'), api.get('/attendants'), api.get('/setup'),
    // Readings are entered the morning after the day they cover, so the tanker
    // that matters is the one that arrived the day before.
    api.get('/deliveries', { params: { date: addDays(date, -1) } }),
  ])
  let rows = meter.data
  const hasPrior = (n) => rows.some(r => r.pump_id === n.pump && r.fuel_type === n.fuel && r.reading_date < date)
  if (!NOZZLES.every(hasPrior)) {
    const older = await api.get('/meter', { params: { end_date: addDays(from, -1) } })
    rows = rows.concat(older.data)
  }
  const nozzles = {}
  NOZZLES.forEach(n => {
    const mine = rows.filter(r => r.pump_id === n.pump && r.fuel_type === n.fuel)
    const on = mine.filter(r => r.reading_date === date)
    // A day split by a price change has two rows; its true closing is the second.
    const prior = mine.filter(r => r.reading_date < date)
      .sort((a, b) => b.reading_date.localeCompare(a.reading_date) || (b.session_number || 1) - (a.session_number || 1))[0]
    nozzles[n.key] = {
      first: on.find(r => (r.session_number || 1) === 1) || null,
      second: on.find(r => r.session_number === 2) || null,
      prior: prior ? num(prior.closing_meter) : null,
      attendant: shifts.data.find(s => s.pump_id === n.pump)?.attendant_id || '',
    }
  })
  return { date, nozzles, prices: prices.data, attendants: attendants.data, margin: num(setup.data?.dealer_margin_per_litre) || 0.3, deliveries: deliveries.data }
}

const startForm = (day) => Object.fromEntries(NOZZLES.map(n => {
  const z = day.nozzles[n.key]
  return [n.key, {
    opening: z.first ? String(num(z.first.opening_meter)) : z.prior !== null ? String(z.prior) : '',
    closing: z.first ? String(num(z.first.closing_meter)) : '',
    closing2: z.second ? String(num(z.second.closing_meter)) : '',
    attendant: z.first ? z.first.attendant_id || '' : z.attendant,
    rtt: z.first && num(z.first.rtt_litres) ? String(num(z.first.rtt_litres)) : '',
  }]
}))

const diff = (open, close) => (close === '' ? 0 : Math.max(0, num(close) - num(open)))

function DayEntry({ day, reload, onSaved }) {
  const { showToast } = useToast()
  const rows = Object.values(day.nozzles)
  const savedSplit = rows.map(z => z.second || z.first).find(r => r?.session_time)?.session_time?.slice(0, 5) || ''
  const anySaved = rows.some(z => z.first)
  const [form, setForm] = useState(() => startForm(day))
  const [split, setSplit] = useState(!!savedSplit)
  const [time, setTime] = useState(savedSplit)
  const [newPrice, setNewPrice] = useState({ SXP: '', DXP: '' })
  const [reference, setReference] = useState('')
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  useUnsaved(dirty)

  const set = (key, field) => (v) => { setDirty(true); setForm(f => ({ ...f, [key]: { ...f[key], [field]: v } })) }
  const price1 = (fuel) => priceOn(day.prices, fuel, day.date, split && time ? time : undefined)
  const price2 = (fuel) => num(newPrice[fuel]) || priceOn(day.prices, fuel, day.date)

  const lines = NOZZLES.map(n => {
    const f = form[n.key]
    const l1 = diff(f.opening, f.closing), l2 = split ? diff(f.closing, f.closing2) : 0
    const errors = {}
    if (f.closing !== '' && num(f.closing) < num(f.opening)) errors.closing = 'Lower than the opening reading'
    if (split && f.closing2 !== '' && num(f.closing2) < num(f.closing)) errors.closing2 = 'Lower than the first closing'
    if (num(f.rtt) > l1 + 0.005) errors.rtt = 'More than the litres metered'
    return { ...n, f, l1, l2, a1: l1 * price1(n.fuel), a2: l2 * price2(n.fuel), errors, unlikely: l1 + l2 > UNLIKELY_LITRES }
  })
  const total = (fuel) => sum(lines.filter(l => !fuel || l.fuel === fuel), l => l.l1 + l.l2)
  // Fuel returned to the tank was never sold, so it comes off here as it does in the sales book.
  const sales = sum(lines, l => l.a1 + l.a2 - Math.min(num(l.f.rtt), l.l1) * price1(l.fuel))
  const bad = lines.some(l => Object.keys(l.errors).length)
  const filled = lines.filter(l => l.f.closing !== '').length
  const noPrice = ['SXP', 'DXP'].filter(f => !price1(f))

  const toggleSplit = (on) => {
    // session_time can't be added to a reading that was saved as a whole day, so its
    // first half would stay priced as if nothing had changed.
    if (on && anySaved && !savedSplit) {
      showToast('error', 'This day is already saved as one price', 'A saved day can’t be split afterwards. Choose a day that is not saved yet, or correct the price on the Prices screen.')
      return
    }
    setSplit(on); setDirty(true)
    if (!on) { setTime(''); setNewPrice({ SXP: '', DXP: '' }); setReference('') }
  }

  const save = async () => {
    if (split && !time) { showToast('error', 'Enter the time the price changed'); return }
    setSaving(true)
    try {
      // The new price has to exist before the second readings: the server prices
      // each one from the price list at the moment it is saved.
      if (split) {
        for (const fuel of ['SXP', 'DXP']) {
          if (newPrice[fuel]) await api.post('/prices', { fuel_type: fuel, price_per_litre: num(newPrice[fuel]), effective_date: day.date, effective_time: time, npa_reference: reference || undefined })
        }
      }
      let count = 0
      for (const { key, pump, fuel, f } of lines) {
        if (f.closing === '') continue
        const z = day.nozzles[key]
        const common = { attendant_id: f.attendant || null }
        if (z.first) await api.put(`/meter/${z.first.id}`, { ...common, closing_meter: num(f.closing), rtt_litres: num(f.rtt) })
        else {
          await api.post('/meter', { ...common, reading_date: day.date, pump_id: pump, fuel_type: fuel, opening_meter: num(f.opening), closing_meter: num(f.closing), rtt_litres: num(f.rtt),
            // Stamped on every pump, used after the change or not, so the first half keeps the old price.
            ...(split ? { session_number: 1, session_time: time } : {}) })
        }
        count++
        if (split && f.closing2 !== '') {
          // RTT is recorded once, on the first half; repeating it here would count it twice.
          if (z.second) await api.put(`/meter/${z.second.id}`, { ...common, closing_meter: num(f.closing2), rtt_litres: 0 })
          else await api.post('/meter', { ...common, reading_date: day.date, pump_id: pump, fuel_type: fuel, opening_meter: num(f.closing), closing_meter: num(f.closing2), rtt_litres: 0, session_number: 2, session_time: time })
        }
      }
      setDirty(false)
      showToast('success', `Meter readings ${anySaved ? 'updated' : 'saved'}`, `${count} nozzle${count === 1 ? '' : 's'}, ${dayShort(day.date)}`)
      onSaved()
    } catch (err) {
      showToast('error', 'Not everything was saved', errorText(err))
    } finally {
      // After a failure too: whatever did get saved must be updated next time, not entered twice.
      await reload()
      setSaving(false)
    }
  }

  return (<>
    {day.deliveries.length > 0 && (
      <div className="notice"><Truck size={20} weight="fill" /><div><strong>A tanker arrived on {dayShort(addDays(day.date, -1))}</strong>
        <p>{day.deliveries.map(d => `${d.fuel_type} ${litres(d.actual_litres)}${num(d.shortage_litres) > 0 ? ` (${litres(d.shortage_litres)} short)` : ''}, waybill ${d.bol_number}`).join('; ')}. It is counted in Tank stock.</p></div></div>
    )}
    {noPrice.length > 0 && (
      <div className="notice bad"><Warning size={20} weight="fill" /><div><strong>No {noPrice.join(' or ')} price for this day</strong><p>Add the price on the Prices screen before saving, or the sales can’t be valued.</p></div></div>
    )}
    <Toggle checked={split} onChange={toggleSplit}>The price changed part-way through this day</Toggle>
    {split && (
      <div className="pump-entry" style={{ marginTop: 14 }}>
        <div className="form">
          <TextField label="Time of the change" type="time" value={time} onChange={setTime} disabled={!!savedSplit} hint={savedSplit ? 'Fixed once the day is saved' : undefined} />
          <NumberField label="New Super price" unit="GHS" step="0.0001" value={newPrice.SXP} onChange={v => setNewPrice(p => ({ ...p, SXP: v }))} placeholder={String(priceOn(day.prices, 'SXP', day.date) || '')} />
          <NumberField label="New Diesel price" unit="GHS" step="0.0001" value={newPrice.DXP} onChange={v => setNewPrice(p => ({ ...p, DXP: v }))} placeholder={String(priceOn(day.prices, 'DXP', day.date) || '')} />
          <TextField label="NPA reference" value={reference} onChange={setReference} placeholder="Optional" />
        </div>
      </div>
    )}
    <div style={{ marginTop: 16 }}>
      {lines.map(({ key, pump, fuel, f, l1, l2, a1, a2, errors, unlikely }) => {
        const z = day.nozzles[key]
        const typed = z.prior === null && !z.first // the very first reading for this nozzle
        const people = day.attendants.filter(a => a.is_active || a.id === f.attendant)
        return (
          <section className="pump-entry" key={key} aria-label={`Pump ${pump.slice(1)} ${fuel}`}>
            <header><h3>Pump {pump.slice(1)}</h3><FuelTag fuel={fuel} />{z.first && <Tag tone="good">Saved</Tag>}</header>
            <div className="form">
              <NumberField label="Opening" value={f.opening} readOnly={!typed} onChange={set(key, 'opening')} hint={typed ? 'First reading for this nozzle: type what the meter showed' : undefined} />
              <NumberField label={split ? `Closing at ${time || 'the change'}` : 'Closing'} value={f.closing} onChange={set(key, 'closing')} error={errors.closing} placeholder="Meter reading" />
              <Derived label="Litres" value={money(l1)} hint={unlikely ? 'Unusually high. Check the reading.' : undefined} tone={unlikely ? 'is-down' : ''} />
              <Derived label="Amount" value={ghs(a1)} />
              <SelectField label="Attendant" value={f.attendant} onChange={set(key, 'attendant')}>
                <option value="">Not set</option>{people.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </SelectField>
              <NumberField label="Returned to tank" unit="L" value={f.rtt} onChange={set(key, 'rtt')} error={errors.rtt} placeholder="0" />
            </div>
            {split && (
              <div className="session"><div className="form">
                <Derived label="Opening after the change" tone="is-plain" value={f.closing === '' ? 'Waiting for closing' : money(f.closing)} />
                <NumberField label="Closing at end of day" value={f.closing2} onChange={set(key, 'closing2')} error={errors.closing2} placeholder="Blank if not used again" />
                <Derived label="Litres" value={money(l2)} /><Derived label="Amount" value={ghs(a2)} />
              </div></div>
            )}
          </section>
        )
      })}
    </div>
    <div className="savebar">
      <dl>
        <div className="minor"><dt>Super</dt><dd>{litres(total('SXP'), 2)}</dd></div><div className="minor"><dt>Diesel</dt><dd>{litres(total('DXP'), 2)}</dd></div>
        {split && <div><dt>Before the change</dt><dd>{ghs(sum(lines, 'a1'))}</dd></div>}{split && <div><dt>After</dt><dd>{ghs(sum(lines, 'a2'))}</dd></div>}
        <div><dt>Sales</dt><dd>{ghs(sales)}</dd></div><div className="minor"><dt>Dealer margin</dt><dd>{ghs(total() * day.margin)}</dd></div>
      </dl>
      <div className="end">
        {dirty && <button className="btn" onClick={() => { setForm(startForm(day)); setSplit(!!savedSplit); setTime(savedSplit); setNewPrice({ SXP: '', DXP: '' }); setDirty(false) }}>Undo changes</button>}
        <button className={`btn btn-primary ${saving ? 'is-busy' : ''}`} onClick={save} disabled={saving || bad || !filled}>{saving ? 'Saving' : anySaved ? 'Update readings' : 'Save readings'}</button>
      </div>
    </div>
  </>)
}

function History({ version, onOpen }) {
  const { isAdminOrManager } = useRole()
  const [filter, setFilter] = useState({ from: addDays(today(), -13), to: today(), pump: '', attendant: '' })
  const set = (k) => (v) => setFilter(f => ({ ...f, [k]: v }))
  const list = useData(() => api.get('/meter', { params: { start_date: filter.from || undefined, end_date: filter.to || undefined, pump_id: filter.pump || undefined } }).then(r => r.data), `${filter.from}|${filter.to}|${filter.pump}|${version}`)
  // Names come from the readings themselves: attendants can't open the staff list.
  const people = useMemo(() => [...new Map((list.data || []).filter(r => r.attendants?.name).map(r => [r.attendant_id, r.attendants.name]))].sort((a, b) => a[1].localeCompare(b[1])), [list.data])
  const rows = (list.data || []).filter(r => !filter.attendant || r.attendant_id === filter.attendant)
  const days = [...Map.groupBy ? Map.groupBy(rows, r => r.reading_date) : rows.reduce((m, r) => m.set(r.reading_date, [...(m.get(r.reading_date) || []), r]), new Map())]
  return (
    <Sheet title="Past readings" aside={<CsvButton disabled={!rows.length} onClick={() => downloadCsv(`meter-readings-${filter.from}-to-${filter.to}.csv`, [['Date entered', 'reading_date'], ['Pump', 'pump_id'], ['Fuel', 'fuel_type'], ['Part of day', r => r.session_number || 1], ['Attendant', r => r.attendants?.name], ['Opening', 'opening_meter'], ['Closing', 'closing_meter'], ['Litres', 'litres_sold'], ['Amount GHS', 'amount_ghs'], ['Returned to tank', 'rtt_litres']], rows)} />}>
      <div className="toolbar">
        <TextField label="From" type="date" max={today()} value={filter.from} onChange={set('from')} />
        <TextField label="To" type="date" max={today()} value={filter.to} onChange={set('to')} />
        <SelectField label="Pump" value={filter.pump} onChange={set('pump')}><option value="">All pumps</option>{['P1', 'P2', 'P3'].map(p => <option key={p} value={p}>Pump {p.slice(1)}</option>)}</SelectField>
        <SelectField label="Attendant" value={filter.attendant} onChange={set('attendant')}><option value="">Everyone</option>{people.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</SelectField>
      </div>
      <Load from={list}>
        {() => rows.length === 0 ? <Empty title="No readings match">Widen the dates or clear a filter.</Empty> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Pump</th><th>Fuel</th><th>Attendant</th><th className="n">Opening</th><th className="n">Closing</th><th className="n">Litres</th><th className="n">Amount (GHS)</th><th className="n">Returned</th></tr></thead>
            <tbody>
              {days.map(([date, dayRows]) => (
                <Fragment key={date}>
                  <tr className="day"><td colSpan={5}>{isAdminOrManager ? <button className="btn-text" style={{ textDecoration: 'underline', fontWeight: 650 }} onClick={() => onOpen(date)}>{dayShort(date)}</button> : dayShort(date)}</td>
                    <td className="n">{money(sum(dayRows, 'litres_sold'))}</td><td className="n">{money(sum(dayRows, 'amount_ghs'))}</td><td className="n">{money(sum(dayRows, 'rtt_litres'))}</td></tr>
                  {dayRows.map(r => (
                    <tr key={r.id}><td>Pump {r.pump_id.slice(1)}</td><td className="d"><FuelTag fuel={r.fuel_type} />{r.session_time && <span className="sub">{r.session_number === 2 ? 'from' : 'until'} {String(r.session_time).slice(0, 5)}</span>}</td><td>{r.attendants?.name || 'Not set'}</td>
                      <td className="n">{money(r.opening_meter)}</td><td className="n">{money(r.closing_meter)}</td><td className="n">{money(r.litres_sold)}</td><td className="n">{money(r.amount_ghs)}</td><td className="n">{num(r.rtt_litres) ? money(r.rtt_litres) : ''}</td></tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table></div>
        )}
      </Load>
    </Sheet>
  )
}

export default function MeterBook() {
  const { isAdminOrManager } = useRole()
  const [date, setDate] = useEntryDate()
  const [version, setVersion] = useState(0)
  const day = useData(() => (isAdminOrManager ? loadDay(date) : Promise.resolve(null)), isAdminOrManager ? date : 'viewer')
  return (
    <Page title="Meter book" lead="Closing readings for every nozzle. Opening readings carry over from the day before.">
      {isAdminOrManager && (
        <Sheet>
          <div className="toolbar" style={{ marginBottom: 14 }}>
            <TextField label="Date entered" type="date" max={today()} value={date} onChange={setDate} />
            <p className="covers">Covers sales on {dayLong(addDays(date, -1))}</p>
          </div>
          <Load from={{ ...day, data: day.data?.date === date ? day.data : null }} rows={6}>
            {d => <DayEntry key={date} day={d} reload={day.reload} onSaved={() => setVersion(v => v + 1)} />}
          </Load>
        </Sheet>
      )}
      <History version={version} onOpen={setDate} />
    </Page>
  )
}
