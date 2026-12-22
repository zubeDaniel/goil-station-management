import { useEffect, useId } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle, Warning, WarningOctagon, Info } from '@phosphor-icons/react'
import api from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useData } from '../hooks/useData'
import { Load, Page, Sheet, Variance } from '../components/ui'
import { DayBars } from '../components/charts'
import Rolling from '../components/Rolling'
import { addDays, dayLong, dayMonth, dayShort, dayYear, monthName, today } from '../lib/dates'
import { ghs, litres, money, num, percent, SALES_TOLERANCE } from '../lib/format'

const BOOKS = [
  { key: 'meter', label: 'Meter book', path: '/meter' },
  { key: 'tank', label: 'Tank dip', path: '/tank-stock' },
  { key: 'sales', label: 'Sales book', path: '/sales' },
  { key: 'banking', label: 'Banking', path: '/banking' },
]

const ACTIVITY = {
  pump_meter_readings: 'a meter reading', tank_stock: 'a tank dip', credit_sales: 'a credit sale', creditor_payments: 'a creditor payment', creditors: 'a creditor',
  sales_book: 'a sales book day', banking: 'a banking day', expenses: 'an expense', compliance_certificates: 'a certificate', shifts: 'a shift',
  tanker_deliveries: 'a delivery', fuel_prices: 'a fuel price', station_setup: 'the station settings', attendants: 'an attendant', price_update_suggestions: 'a price suggestion',
}
const DID = { INSERT: 'added', UPDATE: 'changed', DELETE: 'removed' }

// The readout on the pump itself: amount on top, litres under it, grades below.
function PumpReadout({ data }) {
  const { latest, prices } = data
  return (
    <section className="pump" aria-label="Latest trading day">
      <h2>{latest ? dayLong(latest.date) : 'No trading days yet'}</h2>
      <p>{latest ? `The latest day in the books, entered on ${dayShort(latest.entry_date)}` : 'Figures appear here once the first meter readings are saved.'}</p>
      <div className="window lead"><span>Sales</span><output><Rolling value={money(latest?.revenue ?? 0)} /><small>GHS</small></output></div>
      <div className="window"><span>Volume</span><output><Rolling value={money(latest?.litres ?? 0)} /><small>litres</small></output></div>
      <div className="window"><span>Dealer margin</span><output><Rolling value={money(latest?.earnings ?? 0)} /><small>GHS</small></output></div>
      <div className="grades">
        {[['SXP', 'Super', 'var(--sxp)', latest?.sxp], ['DXP', 'Diesel', '#4C8DDB', latest?.dxp]].map(([f, name, c, l]) => (
          <div key={f} style={{ '--c': c }}>
            <span>{name}</span><b>{litres(l ?? 0)}</b>
            <span>{prices[f] ? `${money(prices[f].price)} per litre today` : 'No price set'}</span>
          </div>
        ))}
      </div>
    </section>
  )
}

// Two weeks of entries. A dashed square is a day nobody has filled in yet.
function TodaysBooks({ data }) {
  const log = data.entry_log
  const last = log[log.length - 1]
  const cutoff = log.length - 7
  return (
    <Sheet title="Today’s books" note={`Filled squares are done. Entries made today cover ${dayShort(addDays(data.today, -1))}.`}>
      <table className="books">
        <thead><tr><td /><>{log.map((d, i) => <th key={d.date} className={i < cutoff ? 'old' : ''} scope="col"><span className="sr-only">{dayShort(d.date)}</span><span aria-hidden="true">{d.date.slice(8).replace(/^0/, '')}</span></th>)}</><td /></tr></thead>
        <tbody>
          {BOOKS.map(b => (
            <tr key={b.key}>
              <th scope="row">{b.label}</th>
              {log.map((d, i) => (
                <td key={d.date} className={i < cutoff ? 'old' : ''}>
                  {d[b.key]
                    ? <span className="cell done" style={{ '--i': i }} title={`${b.label}, ${dayShort(d.date)}: done`}><span className="sr-only">done</span></span>
                    : <Link className="cell todo" to={`${b.path}?date=${d.date}`} title={`${b.label}, ${dayShort(d.date)}: not entered`}><span className="sr-only">not entered, open</span></Link>}
                </td>
              ))}
              <td>{last?.[b.key]
                ? <span className="done-note"><CheckCircle size={18} weight="fill" />Done</span>
                : <Link className="btn btn-sm" to={b.path}>Enter</Link>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Sheet>
  )
}

// The surface while the tank settles: three swells, wider than the tank so they can travel.
const WAVE = (y) => `M0,${y}${'q32.5,-9 65,0t65,0'.repeat(3)}V${y + 1}H0Z`

// An underground tank seen from the side, filled to the last dip.
function Tank({ tank }) {
  const id = useId()
  const color = tank.fuel_type === 'SXP' ? 'var(--sxp)' : 'var(--dxp)'
  const share = tank.level === null ? 0 : Math.min(tank.level / tank.capacity, 1)
  const H = 92, top = 4 + (H - 8) * (1 - share)
  const low = tank.days_left !== null && tank.days_left < 3
  return (
    <div className="tank">
      <h3>{tank.label}, {tank.fuel_type === 'SXP' ? 'Super' : 'Diesel'}<span>{tank.level === null ? '' : percent(share * 100, 0)}</span></h3>
      <svg viewBox="0 0 260 96" role="img" aria-label={tank.level === null ? 'No dip recorded' : `${money(tank.level, 0)} of ${money(tank.capacity, 0)} litres`}>
        <defs><clipPath id={id}><rect x="4" y="4" width="252" height={H - 8} rx="40" /></clipPath></defs>
        <rect x="4" y="4" width="252" height={H - 8} rx="40" fill="#DDE2E7" />
        <g clipPath={`url(#${id})`}>{share > 0 && (
            <g className="rise" style={{ '--up': `${H - top + 8}px`, '--top': `${top}px` }} fill={color}>
              <rect className="fill" x="0" y={top} width="260" height={H - top + 8} />
              {share < 0.97 && <path className="wave" d={WAVE(top)} />}
            </g>
          )}
          {[0.25, 0.5, 0.75].map(t => <line key={t} x1="244" x2="256" y1={4 + (H - 8) * t} y2={4 + (H - 8) * t} stroke="#fff" strokeWidth="2" />)}</g>
        <rect x="4" y="4" width="252" height={H - 8} rx="40" fill="none" stroke="var(--charcoal)" strokeWidth="4" />
        <text x="130" y="56" textAnchor="middle" fontSize="25" fontWeight="680" fill="#fff" stroke="var(--charcoal)" strokeWidth="5" paintOrder="stroke" strokeLinejoin="round">{tank.level === null ? 'No dip' : `${money(tank.level, 0)} L`}</text>
      </svg>
      {tank.level !== null && (
        <dl>
          <dt>Days of fuel left</dt><dd style={low ? { color: 'var(--red)' } : undefined}>{tank.days_left === null ? 'n/a' : `about ${tank.days_left < 10 ? tank.days_left.toFixed(1) : Math.round(tank.days_left)}`}</dd>
          <dt>Runs out near</dt><dd>{tank.runs_out_on ? dayShort(tank.runs_out_on) : 'n/a'}</dd>
          <dt>Sells per day</dt><dd>{litres(tank.avg_daily_litres)}</dd>
          <dt>Last dip difference</dt><dd><Variance value={tank.variance} unit=" L" /></dd>
          <dt>Last delivery</dt><dd>{tank.last_delivery ? `${litres(tank.last_delivery.litres)}, ${dayMonth(tank.last_delivery.date)}` : 'none in 60 days'}</dd>
        </dl>
      )}
    </div>
  )
}

function buildAttention(d) {
  const out = []
  d.certificates.forEach(c => out.push({ tone: c.days_left < 0 ? 'bad' : 'warn', to: '/compliance', title: c.name,
    text: c.days_left < 0 ? `Expired ${dayYear(c.expiry_date)}. Renew it now.` : `Expires ${dayYear(c.expiry_date)}, in ${c.days_left} day${c.days_left === 1 ? '' : 's'}.` }))
  d.tanks.forEach(t => {
    if (t.days_left !== null && t.days_left < 3) out.push({ tone: t.days_left < 1.5 ? 'bad' : 'warn', to: '/deliveries', title: `${t.label} needs a delivery`, text: `${litres(t.level)} left, about ${t.days_left.toFixed(1)} days at the current pace.` })
    if (t.variance !== null && Math.abs(t.variance) > 50) out.push({ tone: 'warn', to: '/tank-stock', title: `${t.label} dip is ${t.variance < 0 ? 'short' : 'over'}`, text: `${money(Math.abs(t.variance))} L ${t.variance < 0 ? 'less' : 'more'} than the meters explain, on ${dayShort(t.dip_date)}.` })
  })
  d.creditors.forEach(c => {
    if (c.limit <= 0) out.push({ tone: 'warn', to: '/creditors', title: `${c.name} has no credit limit`, text: `Owes ${ghs(c.balance)}. Set a limit so you are warned in time.` })
    else if (c.balance / c.limit >= 0.8) out.push({ tone: c.balance >= c.limit ? 'bad' : 'warn', to: '/creditors', title: `${c.name} is ${c.balance >= c.limit ? 'over' : 'near'} the credit limit`, text: `Owes ${ghs(c.balance)} of ${ghs(c.limit, 0)}.` })
  })
  const gap = d.latest_sales_check
  if (gap && Math.abs(gap.variance) > SALES_TOLERANCE) out.push({ tone: 'warn', to: `/sales?date=${gap.entry_date}`, title: `Sales book is ${gap.variance < 0 ? 'short' : 'over'}`, text: `${ghs(Math.abs(gap.variance))} ${gap.variance < 0 ? 'less' : 'more'} than the meters on the entry for ${dayShort(gap.entry_date)}.` })
  if (d.unavailable.length) out.push({ tone: 'info', title: 'Some figures are missing', text: `Could not load: ${d.unavailable.join(', ')}. Reload to try again.` })
  const rank = { bad: 0, warn: 1, info: 2 }
  return out.sort((a, b) => rank[a.tone] - rank[b.tone])
}
const TONE_ICON = { bad: WarningOctagon, warn: Warning, info: Info, good: CheckCircle }

function Change({ now, before }) {
  if (!(before > 0)) return null
  const p = ((now - before) / before) * 100
  return <span className={`change ${p >= 0 ? 'is-up' : 'is-down'}`}>{p >= 0 ? 'Up' : 'Down'} {percent(Math.abs(p))}</span>
}

export default function Dashboard() {
  const { user } = useAuth()
  const overview = useData(() => api.get('/overview').then(r => r.data), 'overview')
  const { reload } = overview

  // Left open on the office computer: refresh when someone comes back to it, and after midnight.
  useEffect(() => {
    let last = Date.now(), day = today()
    const check = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - last > 5 * 60000 || today() !== day) { last = Date.now(); day = today(); reload() }
    }
    const id = setInterval(check, 60000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', check) }
  }, [reload])

  const hour = new Date().getHours()
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  return (
    <Page title={`${hello}, ${user.name.split(' ')[0]}`} lead={dayLong(today())}>
      <Load from={overview} rows={6}>
        {d => {
          const attention = buildAttention(d)
          const m = d.month, p = m.previous
          const slots = d.daily.length ? Array.from({ length: 30 }, (_, i) => addDays(d.today, i - 30)).filter(x => x >= d.daily[0].date) : []
          return (<>
            <div className="home-top">
              <div className="stack">
                <PumpReadout data={d} />
                <Sheet title="Fuel in the ground" note="Level at the last dip, and how long it lasts at the pace of the last 14 trading days.">
                  <div className="tanks">{d.tanks.map(t => <Tank key={t.tank_id} tank={t} />)}</div>
                </Sheet>
              </div>
              <div className="stack home-todo">
                <TodaysBooks data={d} />
                <Sheet title="Needs attention">
                  <ul className="attention">
                    {attention.slice(0, 6).map((a, i) => {
                      const Icon = TONE_ICON[a.tone]
                      return <li key={i}><Icon size={21} weight="fill" className={a.tone} aria-hidden="true" /><div>{a.to ? <Link to={a.to}>{a.title}</Link> : <strong>{a.title}</strong>}<p>{a.text}</p></div></li>
                    })}
                    {attention.length === 0 && <li><CheckCircle size={21} weight="fill" className="good" /><div><strong>Nothing needs attention</strong><p>Tanks, credit, certificates and the sales check are all in order.</p></div></li>}
                  </ul>
                </Sheet>
              </div>
            </div>

            <Sheet title={`${monthName(m.month)} so far`} note={p ? `${m.days} trading days, against the first ${p.days} trading days of ${monthName(p.month)}.` : `${m.days} trading days.`}
              aside={<Link className="btn btn-sm" to="/reports">Open the monthly report</Link>}>
              <dl className="figures is-row">
                <div><dt>Volume</dt><dd>{litres(m.litres)}</dd><small>{p ? <Change now={m.litres} before={p.litres} /> : 'No earlier month yet'}</small></div>
                <div><dt>Fuel sales</dt><dd>{ghs(m.revenue, 0)}</dd><small>{p ? <Change now={m.revenue} before={p.revenue} /> : ''}</small></div>
                <div><dt>Dealer margin</dt><dd>{ghs(m.earnings, 0)}</dd><small>{money(d.station.margin)} per litre</small></div>
                <div><dt>Margin after expenses</dt><dd className={m.earnings - m.expenses < 0 ? 'is-down' : ''}>{ghs(m.earnings - m.expenses, 0)}</dd><small>{num(m.expenses) > 0 ? `${ghs(m.expenses, 0)} of expenses` : 'No expenses entered yet'}</small></div>
                <div><dt>Banked</dt><dd>{ghs(m.banked, 0)}</dd><small>All channels</small></div>
              </dl>
            </Sheet>

            {d.daily.length > 1 && (
              <Sheet title="Litres per day, last 30 days">
                <DayBars days={d.daily} slots={slots} average={d.daily.reduce((s, x) => s + x.sxp + x.dxp, 0) / d.daily.length} />
              </Sheet>
            )}

            {d.activity.length > 0 && (
              <Sheet title="Latest changes" aside={<Link className="btn btn-sm" to="/audit">See all changes</Link>}>
                <ul className="activity">
                  {d.activity.map(a => (
                    <li key={a.id}><div><strong>{a.users?.name || 'The system'}</strong> {DID[a.action]} {ACTIVITY[a.table_name] || a.table_name}</div>
                      <span>{new Date(a.changed_at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span></li>
                  ))}
                </ul>
              </Sheet>
            )}
          </>)
        }}
      </Load>
    </Page>
  )
}
