import { useState } from 'react'
import { LockSimple, PencilSimple, Plus } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { addDays, dayYear, today } from '../lib/dates'
import { initials, num } from '../lib/format'
import { useToast } from '../components/Toast'
import { useRole } from '../hooks/useRole'
import { useData } from '../hooks/useData'
import { Empty, Load, Modal, NumberField, Page, Sheet, Tag, TextField } from '../components/ui'

const NOZZLES = [['P1', 'SXP'], ['P1', 'DXP'], ['P2', 'SXP'], ['P2', 'DXP'], ['P3', 'DXP']]
const STEPS = ['Station', 'Prices', 'Meters', 'Tanks', 'Attendants']

function Attendants({ people, reload }) {
  const { showToast } = useToast()
  const [name, setName] = useState('')
  const [edit, setEdit] = useState(null)
  const run = async (fn, done, failed) => { try { await fn(); showToast('success', done); await reload(); return true } catch (err) { showToast('error', failed, errorText(err)); return false } }
  return (<>
    {people.length === 0 ? <Empty title="No attendants yet" /> : (
      <ul className="people">{[...people].sort((a, b) => b.is_active - a.is_active || a.name.localeCompare(b.name)).map(a => (
        <li key={a.id}><span className="avatar" aria-hidden="true" style={a.is_active ? undefined : { background: 'var(--line-strong)' }}>{initials(a.name)}</span>{a.name}{!a.is_active && <Tag>Left</Tag>}
          <div className="row-actions"><button className="icon-btn" aria-label={`Edit ${a.name}`} onClick={() => setEdit({ ...a })}><PencilSimple size={18} /></button></div></li>
      ))}</ul>
    )}
    <form style={{ display: 'flex', gap: 10, alignItems: 'end', marginTop: 16, maxWidth: 460 }} onSubmit={async e => { e.preventDefault(); if (await run(() => api.post('/attendants', { name }), 'Attendant added', 'The attendant was not added')) setName('') }}>
      <TextField className="grow" label="New attendant" placeholder="Full name" maxLength={120} value={name} onChange={setName} /><button className="btn" disabled={!name.trim()}><Plus size={17} /> Add</button>
    </form>
    {edit && (
      <Modal title="Edit attendant" size="sm" onClose={() => setEdit(null)}>
        <form className="stack" onSubmit={async e => { e.preventDefault(); if (await run(() => api.put(`/attendants/${edit.id}`, { name: edit.name }), 'Name changed', 'The name was not changed')) setEdit(null) }}>
          <TextField label="Full name" required maxLength={120} value={edit.name} onChange={v => setEdit(x => ({ ...x, name: v }))} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button className="btn btn-primary">Save name</button>
            <button type="button" className="btn" onClick={async () => { if (await run(() => api.put(`/attendants/${edit.id}`, { is_active: !edit.is_active }), edit.is_active ? 'Marked as left' : 'Back on the list', 'That was not changed')) setEdit(null) }}>{edit.is_active ? 'They have left' : 'They are back'}</button></div>
          <p className="sub">Someone who has left stays on their old readings but no longer appears in lists.</p>
        </form>
      </Modal>
    )}
  </>)
}

const Locked = ({ children }) => <div className="notice"><LockSimple size={20} weight="fill" /><div><strong>Already set</strong><p>{children}</p></div></div>

// First-time setup. Steps 3 and 4 write the starting point every later figure is
// measured from, so they lock once the station is live: running them again would put
// a zero-litre reading on top of a real trading day.
function Wizard({ setup, people, reload, onClose }) {
  const { showToast } = useToast()
  const live = !!setup.setup_completed
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState(false)
  const [f, setF] = useState(() => ({
    station_name: setup.station_name || '', dealer_code: setup.dealer_code || '', location: setup.location || '', system_start_date: setup.system_start_date || today(),
    sxp: '', dxp: '', price_date: setup.system_start_date || today(), reference: '', margin: String(num(setup.dealer_margin_per_litre) || 0.3), TANK_A: '', TANK_B: '', tank_date: setup.system_start_date || today(),
  }))
  const set = (k) => (v) => setF(x => ({ ...x, [k]: v }))
  const save = [
    () => api.put('/setup', { station_name: f.station_name, dealer_code: f.dealer_code, location: f.location, ...(live ? {} : { system_start_date: f.system_start_date }) }),
    async () => {
      for (const [fuel, price] of [['SXP', f.sxp], ['DXP', f.dxp]]) if (num(price) > 0) await api.post('/prices', { fuel_type: fuel, price_per_litre: num(price), effective_date: f.price_date, npa_reference: f.reference })
      await api.put('/setup', { dealer_margin_per_litre: num(f.margin) })
    },
    // Stored the day before the start date with nothing sold, so day one opens from here.
    async () => { if (!live) for (const [p, fuel] of NOZZLES) { const v = f[`${p}_${fuel}`]; if (v) await api.post('/meter', { reading_date: addDays(f.system_start_date, -1), pump_id: p, fuel_type: fuel, attendant_id: null, opening_meter: num(v), closing_meter: num(v), rtt_litres: 0 }) } },
    async () => { if (!live) for (const [t, fuel] of [['TANK_A', 'SXP'], ['TANK_B', 'DXP']]) if (f[t]) await api.post('/tank-stock', { stock_date: f.tank_date, tank_id: t, fuel_type: fuel, opening_stock: 0, delivery_litres: num(f[t]), closing_stock_dip: num(f[t]) }) },
    () => api.put('/setup', { setup_completed: true }),
  ]
  const next = async (e) => {
    e.preventDefault(); setBusy(true)
    try {
      await save[step](); await reload()
      if (step === STEPS.length - 1) { showToast('success', 'The station is ready', 'Enter the first readings in the Meter book.'); onClose() } else setStep(step + 1)
    } catch (err) { showToast('error', 'This step was not saved', errorText(err)) }
    finally { setBusy(false) }
  }
  return (
    <Modal title="Set up the station" size="lg" onClose={onClose}>
      <ol className="steps">{STEPS.map((s, i) => <li key={s} className={i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}>{s}</li>)}</ol>
      <form onSubmit={next}>
        {step === 0 && <div className="form"><TextField label="Station name" required value={f.station_name} onChange={set('station_name')} /><TextField label="GOIL dealer code" value={f.dealer_code} onChange={set('dealer_code')} /><TextField label="Town" value={f.location} onChange={set('location')} />
          <TextField label="First day in this system" type="date" max={today()} required disabled={live} value={f.system_start_date} onChange={set('system_start_date')} hint={live ? 'Fixed here once the station is live' : undefined} /></div>}
        {step === 1 && <div className="form"><NumberField label="Super, per litre" unit="GHS" step="0.0001" value={f.sxp} onChange={set('sxp')} /><NumberField label="Diesel, per litre" unit="GHS" step="0.0001" value={f.dxp} onChange={set('dxp')} /><TextField label="In force from" type="date" required value={f.price_date} onChange={set('price_date')} /><TextField label="NPA reference" placeholder="Bulletin number" value={f.reference} onChange={set('reference')} />
          <NumberField label="Dealer margin, per litre" unit="GHS" step="0.0001" required value={f.margin} onChange={set('margin')} /></div>}
        {step === 2 && (live ? <Locked>The opening meters were recorded when the station went live. To fix a reading, open that day in the Meter book.</Locked> : (<><p style={{ marginBottom: 14 }}>Type exactly what each pump shows now. These are running totals, not one day’s sales.</p>
          <div className="form">{NOZZLES.map(([p, fuel]) => <NumberField key={p + fuel} label={`Pump ${p.slice(1)} ${fuel === 'SXP' ? 'Super' : 'Diesel'}`} value={f[`${p}_${fuel}`] || ''} onChange={set(`${p}_${fuel}`)} />)}</div></>))}
        {step === 3 && (live ? <Locked>The opening tank levels were recorded when the station went live. To fix a dip, open that day in Tank stock.</Locked> : (<><p style={{ marginBottom: 14 }}>Dip both tanks and turn the readings into litres with the calibration chart.</p>
          <div className="form"><NumberField label="Tank A, Super" unit="L" max="10000" value={f.TANK_A} onChange={set('TANK_A')} /><NumberField label="Tank B, Diesel" unit="L" max="10000" value={f.TANK_B} onChange={set('TANK_B')} /><TextField label="Dipped on" type="date" max={today()} value={f.tank_date} onChange={set('tank_date')} /></div></>))}
        {step === 4 && <p>{people.filter(a => a.is_active).length} attendants are on the list. You can add more on this screen after closing the setup. Finish to open the books.</p>}
        <div className="row-actions" style={{ gap: 8, marginTop: 24 }}>{step > 0 && <button type="button" className="btn" onClick={() => setStep(step - 1)}>Back</button>}
          {step < 4 && <button type="button" className="btn btn-text" onClick={() => setStep(step + 1)}>Skip</button>}<button className="btn btn-primary" disabled={busy}>{busy ? 'Saving' : step === 4 ? 'Finish setup' : 'Save and continue'}</button></div>
      </form>
    </Modal>
  )
}

const RESETS = {
  soft: { title: 'Clear prices and attendants', action: 'Clear prices and attendants', body: 'Deletes every fuel price and takes attendants off the lists. Readings, sales, banking and credit stay. New readings can’t be saved until prices are entered again.' },
  full: { title: 'Erase all station records', action: 'Erase everything', body: 'Deletes every reading, dip, delivery, sale, deposit, credit account, expense, certificate, price and report. It cannot be undone. Download the CSV files you need first.' },
}
function Reset({ kind, onClose, reload }) {
  const { showToast } = useToast()
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const r = RESETS[kind]
  const go = async (e) => {
    e.preventDefault(); setBusy(true)
    try { await api.post(`/setup/reset/${kind}`, { confirmation: typed }); showToast('success', kind === 'full' ? 'All records erased' : 'Prices and attendants cleared', 'The change history was kept.'); reload(); onClose() }
    catch (err) { showToast('error', 'The reset did not finish', errorText(err)); setBusy(false) }
  }
  return <Modal title={r.title} size="sm" onClose={onClose}><form className="stack" onSubmit={go}><p>{r.body}</p><TextField label="Type RESET to confirm" autoComplete="off" value={typed} onChange={setTyped} /><button className="btn btn-danger" disabled={busy || typed !== 'RESET'}>{busy ? 'Working' : r.action}</button></form></Modal>
}

function Details({ setup, reload }) {
  const { showToast } = useToast()
  const [f, setF] = useState({ station_name: setup.station_name || '', dealer_code: setup.dealer_code || '', location: setup.location || '', system_start_date: setup.system_start_date || '' })
  const [busy, setBusy] = useState(false)
  const set = (k) => (v) => setF(x => ({ ...x, [k]: v }))
  const save = async (e) => {
    e.preventDefault(); setBusy(true)
    try { await api.put('/setup', { ...f, system_start_date: f.system_start_date || undefined }); showToast('success', 'Station details saved'); reload() }
    catch (err) { showToast('error', 'The details were not saved', errorText(err)) }
    finally { setBusy(false) }
  }
  return <form onSubmit={save}><div className="form"><TextField label="Station name" required value={f.station_name} onChange={set('station_name')} hint="Printed on every report" /><TextField label="GOIL dealer code" value={f.dealer_code} onChange={set('dealer_code')} /><TextField label="Town" value={f.location} onChange={set('location')} /><TextField label="First day in this system" type="date" max={today()} value={f.system_start_date} onChange={set('system_start_date')} /></div><button className="btn btn-primary" style={{ marginTop: 18 }} disabled={busy}>{busy ? 'Saving' : 'Save details'}</button></form>
}

export default function StationSetup() {
  const { isAdmin } = useRole()
  const [open, setOpen] = useState(null)
  const data = useData(async () => { const [s, a] = await Promise.all([api.get('/setup'), api.get('/attendants')]); return { setup: s.data, people: a.data } })
  return (
    <Page title="Station" lead="Station details and the people who work the pumps." actions={data.data && <button className={`btn ${data.data.setup.setup_completed ? '' : 'btn-primary'}`} onClick={() => setOpen('wizard')}>{data.data.setup.setup_completed ? 'Open the setup steps' : 'Set up the station'}</button>}>
      <Load from={data}>
        {({ setup, people }) => (<>
          <Sheet title="Details" note={setup.setup_completed ? `Live since ${dayYear(setup.system_start_date)}. ${setup.pump_count} pumps, ${setup.tank_count} tanks.` : 'Setup is not finished yet.'}><Details key={setup.updated_at} setup={setup} reload={data.reload} /></Sheet>
          <Sheet title="Attendants"><Attendants people={people} reload={data.reload} /></Sheet>
          {isAdmin && (
            <Sheet className="danger" title="Start again" note="Only admins see this. The change history is never cleared.">
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}><button className="btn" onClick={() => setOpen('soft')}>Clear prices and attendants</button><button className="btn btn-danger" onClick={() => setOpen('full')}>Erase all station records</button></div>
            </Sheet>
          )}
          {open === 'wizard' && <Wizard setup={setup} people={people} reload={data.reload} onClose={() => setOpen(null)} />}
          {RESETS[open] && <Reset kind={open} reload={data.reload} onClose={() => setOpen(null)} />}
        </>)}
      </Load>
    </Page>
  )
}
