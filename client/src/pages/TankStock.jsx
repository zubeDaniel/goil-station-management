import { useState } from 'react'
import { PencilSimple, Trash, Warning } from '@phosphor-icons/react'
import { Link } from 'react-router-dom'
import api, { errorText } from '../lib/api'
import { addDays, dayLong, dayShort, monthName, monthRange, today } from '../lib/dates'
import { downloadCsv, litres, money, num, signed, sum, TANK } from '../lib/format'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/Confirm'
import { useRole } from '../hooks/useRole'
import { useData } from '../hooks/useData'
import { useEntryDate, useMonth, useUnsaved } from '../hooks/useEntry'
import { CsvButton, Derived, Empty, FuelTag, Load, MonthPicker, NumberField, Page, Sheet, Tag, TextField, Variance } from '../components/ui'
import { Lines } from '../components/charts'

const TANKS = [{ id: 'TANK_A', fuel: 'SXP' }, { id: 'TANK_B', fuel: 'DXP' }]
const CAPACITY = 10000

async function loadDay(date) {
  const from = addDays(date, -45)
  const [stock, meter, deliveries] = await Promise.all([
    api.get('/tank-stock', { params: { start_date: from, end_date: date } }),
    api.get('/meter', { params: { start_date: date, end_date: date } }),
    // This dip closes the day before, so the delivery that belongs to it is the one
    // logged on that day. The server applies the same rule.
    api.get('/deliveries', { params: { date: addDays(date, -1) } }),
  ])
  let rows = stock.data
  if (!TANKS.every(t => rows.some(r => r.tank_id === t.id && r.stock_date < date))) {
    rows = rows.concat((await api.get('/tank-stock', { params: { end_date: addDays(from, -1) } })).data)
  }
  const tanks = {}
  TANKS.forEach(t => {
    const saved = rows.find(r => r.tank_id === t.id && r.stock_date === date) || null
    const prior = rows.filter(r => r.tank_id === t.id && r.stock_date < date).sort((a, b) => b.stock_date.localeCompare(a.stock_date))[0]
    const trucks = deliveries.data.filter(d => d.tank_id === t.id)
    const kept = !trucks.length && saved ? num(saved.delivery_litres) : 0 // e.g. the opening fill from the setup wizard
    tanks[t.id] = {
      saved, trucks, kept,
      opening: saved ? num(saved.opening_stock) : prior ? num(prior.closing_stock_dip) : null,
      sold: sum(meter.data.filter(r => r.fuel_type === t.fuel), 'litres_sold'),
      received: trucks.length ? sum(trucks, 'actual_litres') : kept,
      waybill: trucks.length ? sum(trucks, 'expected_litres') : 0,
    }
  })
  return { date, tanks, hasMeter: meter.data.length > 0 }
}

function DayEntry({ day, reload, onSaved }) {
  const { showToast } = useToast()
  const start = () => Object.fromEntries(TANKS.map(t => [t.id, { dip: day.tanks[t.id].saved ? String(num(day.tanks[t.id].saved.closing_stock_dip)) : '', opening: '' }]))
  const [form, setForm] = useState(start)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  useUnsaved(dirty)
  const set = (id, k) => (v) => { setDirty(true); setForm(f => ({ ...f, [id]: { ...f[id], [k]: v } })) }
  const anySaved = TANKS.some(t => day.tanks[t.id].saved)

  const save = async () => {
    setSaving(true)
    try {
      for (const t of TANKS) {
        const { dip, opening } = form[t.id], z = day.tanks[t.id]
        if (dip === '') continue
        const body = { closing_stock_dip: num(dip), delivery_litres: z.received }
        if (z.saved) await api.put(`/tank-stock/${z.saved.id}`, body)
        else await api.post('/tank-stock', { ...body, stock_date: day.date, tank_id: t.id, fuel_type: t.fuel, opening_stock: z.opening ?? num(opening) })
      }
      setDirty(false)
      showToast('success', `Tank dips ${anySaved ? 'updated' : 'saved'}`, dayShort(day.date))
      onSaved()
    } catch (err) { showToast('error', 'Not everything was saved', errorText(err)) }
    finally { await reload(); setSaving(false) }
  }

  const view = TANKS.map(t => {
    const z = day.tanks[t.id], f = form[t.id], opening = z.opening ?? num(f.opening)
    const expected = opening + z.received - z.sold
    return { ...t, z, f, expected, variance: f.dip === '' ? null : num(f.dip) - expected, waybill: f.dip === '' ? null : num(f.dip) - (opening + z.waybill - z.sold), over: num(f.dip) > CAPACITY }
  })
  return (<>
    {!day.hasMeter && <div className="notice warn"><Warning size={20} weight="fill" /><div><strong>No meter readings for this date yet</strong><p>Litres sold will count as zero. <Link to={`/meter?date=${day.date}`}>Enter the meter readings</Link> first, then the dips.</p></div></div>}
    <div className="cols" style={{ marginBottom: 0 }}>
      {view.map(({ id, fuel, z, f, expected, variance, waybill, over }) => (
        <section key={id} className="stack" aria-label={TANK[id]}>
          <header style={{ display: 'flex', gap: 14, alignItems: 'center' }}><h3 style={{ margin: 0, fontSize: '1.08rem' }}>{TANK[id]}</h3><FuelTag fuel={fuel} />{z.saved && <Tag tone="good">Saved</Tag>}</header>
          <div className="form">
            {z.opening === null
              ? <NumberField label="Opening" unit="L" value={f.opening} onChange={set(id, 'opening')} hint="First dip for this tank: type the measured level" />
              : <Derived label="Opening" tone="is-plain" value={litres(z.opening, 2)} hint="Last dip" />}
            <Derived label="Received" tone="is-plain" value={litres(z.received, 2)} hint={z.trucks.length ? `From Deliveries, ${dayShort(addDays(day.date, -1))}` : z.kept ? 'Kept from the saved entry' : 'No delivery logged'} />
            <Derived label="Sold" tone="is-plain" value={litres(z.sold, 2)} hint="From the meters" />
            <Derived label="Should be in the tank" value={litres(expected, 2)} />
          </div>
          <div className="form">
            <NumberField label="Closing dip" unit="L" value={f.dip} onChange={set(id, 'dip')} placeholder="Measured level" error={over ? `More than the tank holds (${litres(CAPACITY)})` : undefined} />
            <Derived label="Difference" tone={variance === null || Math.abs(variance) < 0.005 ? 'is-plain' : variance > 0 ? 'is-up' : 'is-down'} value={variance === null ? 'Waiting for the dip' : `${signed(variance)} L`} hint={variance === null ? undefined : variance < 0 ? 'Less fuel than expected' : 'More fuel than expected'} />
          </div>
          {z.trucks.length > 0 && z.waybill - z.received > 0.005 && (
            <div className="notice warn" style={{ margin: 0 }}><Warning size={20} weight="fill" /><p>The tanker was {litres(z.waybill - z.received, 2)} short of its waybill. Against the waybill the difference is {waybill === null ? 'shown after the dip' : `${signed(waybill)} L`}.</p></div>
          )}
        </section>
      ))}
    </div>
    <div className="savebar">
      <dl>{view.map(v => <div key={v.id}><dt>{TANK[v.id]}</dt><dd className={v.variance === null ? '' : v.variance < -0.005 ? 'is-down' : 'is-up'}>{v.variance === null ? 'No dip yet' : `${signed(v.variance)} L`}</dd></div>)}</dl>
      <div className="end">{dirty && <button className="btn" onClick={() => { setForm(start()); setDirty(false) }}>Undo changes</button>}
        <button className={`btn btn-primary ${saving ? 'is-busy' : ''}`} onClick={save} disabled={saving || view.every(v => v.f.dip === '') || view.some(v => v.over)}>{saving ? 'Saving' : anySaved ? 'Update dips' : 'Save dips'}</button></div>
    </div>
  </>)
}

export default function TankStock() {
  const { showToast } = useToast()
  const confirm = useConfirm()
  const { isAdmin } = useRole()
  const [date, setDate] = useEntryDate()
  const [month, setMonth] = useMonth()
  const day = useData(() => loadDay(date), date)
  const range = monthRange(month)
  const list = useData(() => api.get('/tank-stock', { params: { start_date: range.start, end_date: range.end } }).then(r => r.data), month)

  const remove = async (r) => {
    if (!await confirm({ title: 'Delete this dip?', body: `${TANK[r.tank_id]}, ${dayLong(r.stock_date)}, ${litres(r.closing_stock_dip, 2)}. The next day keeps the opening it was saved with. This cannot be undone.`, action: 'Delete dip' })) return
    try { await api.delete(`/tank-stock/${r.id}`); showToast('success', 'Dip deleted'); list.reload(); day.reload() }
    catch (err) { showToast('error', 'Could not delete the dip', errorText(err)) }
  }
  const charts = (rows) => TANKS.map(t => ({ ...t, points: rows.filter(r => r.tank_id === t.id).sort((a, b) => a.stock_date.localeCompare(b.stock_date)).map(r => ({ date: r.stock_date, level: num(r.closing_stock_dip), received: num(r.delivery_litres) })) })).filter(t => t.points.length > 1)

  return (
    <Page title="Tank stock" lead="The morning dip for each tank, checked against what the meters say was sold.">
      <Sheet>
        <div className="toolbar" style={{ marginBottom: 18 }}>
          <TextField label="Date entered" type="date" max={today()} value={date} onChange={setDate} />
          <p className="covers">Closes {dayLong(addDays(date, -1))}</p>
        </div>
        <Load from={{ ...day, data: day.data?.date === date ? day.data : null }}>{d => <DayEntry key={date} day={d} reload={day.reload} onSaved={list.reload} />}</Load>
      </Sheet>
      <Sheet title={`Dips in ${monthName(month)}`} aside={<><MonthPicker value={month} onChange={setMonth} />
        <CsvButton disabled={!list.data?.length} onClick={() => downloadCsv(`tank-dips-${month}.csv`, [['Date entered', 'stock_date'], ['Tank', r => TANK[r.tank_id]], ['Fuel', 'fuel_type'], ['Opening', 'opening_stock'], ['Received', 'delivery_litres'], ['Sold', 'litres_sold'], ['Closing dip', 'closing_stock_dip'], ['Difference', 'actual_variance'], ['Difference against waybill', 'expected_variance']], list.data)} /></>}>
        <Load from={list}>
          {rows => rows.length === 0 ? <Empty title="No dips this month" /> : (<>
            <div className="cols">{charts(rows).map(t => <div key={t.id}><h3>{TANK[t.id]} level, dots are deliveries</h3><Lines points={t.points} height={170} label={`${TANK[t.id]} level through the month`} series={[{ key: 'level', label: 'Level', color: t.fuel === 'SXP' ? 'var(--sxp)' : 'var(--dxp)' }]} tipFormat={v => litres(v)} /></div>)}</div>
            <div className="table-wrap"><table>
              <thead><tr><th>Date entered</th><th>Tank</th><th className="n">Opening</th><th className="n">Received</th><th className="n">Sold</th><th className="n">Closing dip</th><th className="n">Difference</th><th className="n">Against waybill</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{rows.map(r => (
                <tr key={r.id} className={r.stock_date === date ? 'is-editing' : ''}><td className="d">{dayShort(r.stock_date)}</td><td className="d">{TANK[r.tank_id]}</td>
                  <td className="n">{money(r.opening_stock)}</td><td className="n">{num(r.delivery_litres) ? money(r.delivery_litres) : ''}</td><td className="n">{money(r.litres_sold)}</td><td className="n"><strong>{money(r.closing_stock_dip)}</strong></td>
                  <td className="n"><Variance value={r.actual_variance} /></td><td className="n"><Variance value={r.expected_variance} /></td>
                  <td><div className="row-actions"><button className="icon-btn" aria-label={`Edit ${dayShort(r.stock_date)}`} onClick={() => setDate(r.stock_date)}><PencilSimple size={18} /></button>
                    {isAdmin && <button className="icon-btn is-danger" aria-label={`Delete ${TANK[r.tank_id]} ${dayShort(r.stock_date)}`} onClick={() => remove(r)}><Trash size={18} /></button>}</div></td></tr>
              ))}</tbody>
            </table></div>
          </>)}
        </Load>
      </Sheet>
    </Page>
  )
}
