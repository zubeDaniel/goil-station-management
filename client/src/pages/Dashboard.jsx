import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, CheckCircle, Coins, Drop, Info, Money } from '@phosphor-icons/react'
import api from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useData } from '../hooks/useData'
import { Load, Page, Sheet } from '../components/ui'
import { Lines } from '../components/charts'
import Rolling from '../components/Rolling'
import { TONE_ICON } from '../lib/tones'
import { addDays, dayLong, dayMonth, dayShort, dayYear, monthName, today } from '../lib/dates'
import { ghs, litres, money, num, percent, SALES_TOLERANCE, sum } from '../lib/format'
import { spanOf } from '../lib/report'
import { BIG_DEBT } from '../lib/reportStory'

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

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay()
const total = (d) => d.sxp + d.dxp

// One figure of the latest day, set against the usual day of the same name.
function Kpi({ icon: Icon, tone, title, value, unit, usual, day }) {
  const p = usual > 0 ? ((value - usual) / usual) * 100 : null, up = p >= 0, Arrow = up ? ArrowUp : ArrowDown
  return (
    <section className="kpi">
      <h2><span className={`badge ${tone}`}><Icon size={21} weight="fill" aria-hidden="true" /></span>{title}</h2>
      <output><Rolling value={money(value, 0)} /><small>{unit}</small></output>
      <p>{!day ? 'No readings yet' : p === null ? 'Too few weeks yet to compare' : <><span className={`change ${up ? 'is-up' : 'is-down'}`}><Arrow size={14} weight="bold" aria-hidden="true" />{percent(Math.abs(p))}</span> {up ? 'above' : 'below'} a usual {day}</>}</p>
    </section>
  )
}

function Top({ data: d }) {
  const { latest, month: m, daily, station } = d, p = m.previous
  const peers = latest ? daily.filter(x => x.date < latest.date && weekday(x.date) === weekday(latest.date)) : []
  const usual = (of) => (peers.length > 1 ? sum(peers, of) / peers.length : null)
  const day = latest && WEEKDAYS[weekday(latest.date)], ahead = m.days >= 5 && p?.revenue > 0 ? ((m.revenue - p.revenue) / p.revenue) * 100 : null
  return (
    <div className="kpis">
      <Kpi icon={Money} tone="" title="Sales" value={latest?.revenue ?? 0} unit="GHS" usual={usual(x => x.revenue)} day={day} />
      <Kpi icon={Drop} tone="is-blue" title="Litres" value={latest?.litres ?? 0} unit="L" usual={usual(total)} day={day} />
      <Kpi icon={Coins} tone="is-green" title="Dealer margin" value={latest?.earnings ?? 0} unit="GHS" usual={usual(x => total(x) * station.margin)} day={day} />
      <section className="kpi is-month">
        <h2>{monthName(m.month).split(' ')[0]} so far<Link to="/reports">Report</Link></h2>
        <output><Rolling value={money(m.revenue, 0)} /><small>GHS</small></output>
        <p>{ahead === null ? `${litres(m.litres)} in ${m.days} trading day${m.days === 1 ? '' : 's'}` : `${percent(Math.abs(ahead))} ${ahead >= 0 ? 'ahead of' : 'behind'} the same days in ${monthName(p.month).split(' ')[0]}`}</p>
      </section>
    </div>
  )
}

function LitresEachDay({ data: d }) {
  const [range, setRange] = useState(30)
  if (d.daily.length < 2) return null
  const by = Object.fromEntries(d.daily.map(x => [x.date, x])), last = d.daily.at(-1).date
  const points = Array.from({ length: range }, (_, i) => addDays(last, i - range + 1)).filter(x => x >= d.daily[0].date).map(date => ({ date, sxp: by[date]?.sxp ?? null, dxp: by[date]?.dxp ?? null }))
  return (
    <Sheet title="Litres sold each day" note="Point at a day for its figures. A gap is a day with no readings."
      aside={<div className="seg" role="group" aria-label="Days shown">{[7, 14, 30].map(n => <button key={n} aria-pressed={range === n} onClick={() => setRange(n)}>{n} days</button>)}</div>}>
      <Lines key={range} points={points} height={286} series={[{ key: 'sxp', label: 'Super', color: 'var(--sxp)', width: 2.5 }, { key: 'dxp', label: 'Diesel', color: 'var(--dxp)', width: 2.5 }]} tipFormat={v => litres(v)} label={`Litres of Super and Diesel sold each day, last ${points.length} days`} />
    </Sheet>
  )
}

// The surface while the tank settles: three swells, wider than the tank so they can travel.
const WAVE = (y) => `M0,${y}${'q32.5,-9 65,0t65,0'.repeat(3)}V${y + 1}H0Z`

// A dip is written up the next morning. Two days without one and nobody knows the level.
const isOld = (tank) => !!tank.dip_date && addDays(tank.dip_date, 2) < today()

// A tank filled to the last dip, and how long that lasts.
function Tank({ tank, price }) {
  const id = useId(), H = 140, fuel = tank.fuel_type === 'SXP' ? 'Super' : 'Diesel'
  const share = tank.level === null ? 0 : Math.min(tank.level / tank.capacity, 1), top = H * (1 - share)
  const old = isOld(tank), low = !old && tank.days_left !== null && tank.days_left < 3, days = tank.days_left === null ? null : tank.days_left < 10 ? tank.days_left.toFixed(1) : Math.round(tank.days_left)
  const off = Math.abs(num(tank.variance)) >= 0.5
  return (
    <div className="tank">
      <div className="vessel">
        <svg viewBox={`0 0 76 ${H}`} role="img" aria-labelledby={id}>
          <title id={id}>{tank.level === null ? `${fuel}: no dip recorded` : `${fuel}: ${money(tank.level, 0)} of ${money(tank.capacity, 0)} litres`}</title>
          {share > 0 && (
            <g className="rise" style={{ '--up': `${H - top + 8}px`, '--top': `${top}px` }} fill={tank.fuel_type === 'SXP' ? '#F0A366' : '#7FA9D6'}>
              <rect className="fill" x="0" y={top} width="76" height={H - top + 8} />
              {share < 0.97 && <path className="wave" d={WAVE(top)} />}
            </g>
          )}
        </svg>
        {tank.level !== null && <b style={{ bottom: share > 0.3 ? 11 : `calc(${share * 100}% + 7px)` }}>{percent(share * 100, 0)}</b>}
      </div>
      <div>
        <h3>{fuel}{price ? `, ${money(price.price)} a litre` : ''}</h3>
        {tank.level === null ? <p>No dip recorded yet</p> : (<>
          <strong>{old ? 'Dip again' : days === null ? 'No sales yet' : `${days} days`}</strong>
          {!old && tank.runs_out_on && <p className={low ? 'is-low' : ''}>{low ? 'Order now, runs out' : 'Lasts until'} {dayLong(tank.runs_out_on)}</p>}
          <p>{litres(tank.level)} at the last dip{old ? `, ${dayMonth(tank.dip_date)}` : ''}{off ? <>, <Link to="/tank-stock">{litres(Math.abs(tank.variance))} {tank.variance < 0 ? 'short' : 'over'}</Link></> : ''}</p>
          <p>{tank.last_delivery ? `Last delivery ${litres(tank.last_delivery.litres)}, ${dayMonth(tank.last_delivery.date)}` : 'No delivery in 60 days'}</p>
        </>)}
      </div>
    </div>
  )
}

// The last seven days of entries. A dashed square is a day nobody has filled in yet.
function TodaysBooks({ data }) {
  const log = data.entry_log.slice(-7), last = log.at(-1)
  const missed = data.entry_log.slice(0, -7).flatMap(d => BOOKS.filter(b => !d[b.key]).map(b => ({ ...b, date: d.date })))
  return (
    <Sheet title="Today’s books" note={`Entries made today cover ${dayShort(addDays(data.today, -1))}.`}>
      <table className="books">
        <thead><tr><td />{log.map(d => <th key={d.date} scope="col"><span className="sr-only">{dayShort(d.date)}</span><span aria-hidden="true">{d.date.slice(8).replace(/^0/, '')}</span></th>)}<td /></tr></thead>
        <tbody>
          {BOOKS.map(b => (
            <tr key={b.key}>
              <th scope="row">{b.label}</th>
              {log.map((d, i) => (
                <td key={d.date}>
                  {d[b.key]
                    ? <span className="cell done" style={{ '--i': i }} title={`${b.label}, ${dayShort(d.date)}: done`}><span className="sr-only">done</span></span>
                    : <Link className="cell todo" to={`${b.path}?date=${d.date}`} title={`${b.label}, ${dayShort(d.date)}: not entered`}><span className="sr-only">not entered, open</span></Link>}
                </td>
              ))}
              <td>{last?.[b.key]
                ? <span className="done-note"><CheckCircle size={18} weight="fill" />Done</span>
                : <Link className="btn btn-sm btn-primary" to={b.path} aria-label={`Enter ${b.label.toLowerCase()}`}>Enter</Link>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {missed.length > 0 && <p className="missed">Also not entered: {missed.slice(0, 3).map((m, i) => <span key={m.key + m.date}>{i > 0 && ', '}<Link to={`${m.path}?date=${m.date}`}>{m.label}, {dayMonth(m.date)}</Link></span>)}{missed.length > 3 && ` and ${missed.length - 3} more from the week before`}.</p>}
    </Sheet>
  )
}

// Four weeks and a bit, Monday first: the darker the day, the more it sold.
function BusyDays({ data: d }) {
  if (d.daily.length < 7) return null
  const by = Object.fromEntries(d.daily.map(x => [x.date, total(x)])), first = d.daily[0].date, last = d.daily.at(-1).date
  const start = addDays(first, -((weekday(first) + 6) % 7)), count = Math.ceil(((Date.parse(last) - Date.parse(start)) / 864e5 + 1) / 7) * 7
  const all = Object.values(by), lo = Math.min(...all), hi = Math.max(...all)
  const means = WEEKDAYS.map((name, w) => { const own = d.daily.filter(x => weekday(x.date) === w); return { name, value: own.length ? sum(own, total) / own.length : 0 } }).filter(x => x.value > 0).sort((a, b) => b.value - a.value)
  return (
    <Sheet title="Busy days, last 30 days">
      <div className="busy">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(w => <span key={w}>{w}</span>)}
        {Array.from({ length: count }, (_, i) => addDays(start, i)).map(date => (by[date] === undefined
          ? <i key={date} className="l0" title={date > last || date < first ? undefined : `${dayShort(date)}: no readings`}>{date > last || date < first ? '' : Number(date.slice(8))}</i>
          : <i key={date} className={`l${Math.min(4, Math.floor(((by[date] - lo) / (hi - lo || 1)) * 5)) + 1}`} title={`${dayShort(date)}: ${litres(by[date])}`}>{Number(date.slice(8))}</i>))}
      </div>
      <p>{means[0].name} is the busiest day, about {litres(means[0].value)}. {means.at(-1).name} is the quietest, about {litres(means.at(-1).value)}.</p>
    </Sheet>
  )
}

function Owing({ data: d }) {
  const few = d.creditors.slice(0, 5)
  return (
    <Sheet title="Who owes the station" note={few.length ? `${ghs(sum(d.creditors, 'balance'), 0)} in all` : undefined} aside={<Link className="btn btn-sm" to="/creditors">{d.creditors.length > few.length ? `All ${d.creditors.length}` : 'Creditors'}</Link>}>
      {few.length === 0 ? <p>Nobody owes anything.</p> : (
        <ul className="owing">{few.map(c => {
          const used = c.limit > 0 ? (c.balance / c.limit) * 100 : null
          return <li key={c.id}><div><span>{c.name}</span><span className="num"><b>{money(c.balance, 0)}</b> <small>{used === null ? 'no limit' : `of ${money(c.limit, 0)}`}</small></span></div>
            {used !== null && <div className={`meter ${used >= 100 ? 'bad' : used >= 80 ? 'warn' : ''}`}><i style={{ width: `${Math.min(used, 100)}%` }} /></div>}</li>
        })}</ul>
      )}
    </Sheet>
  )
}

function buildAttention(d) {
  const out = []
  d.certificates.forEach(c => out.push({ tone: c.days_left < 0 ? 'bad' : 'warn', to: '/compliance', title: c.name,
    text: c.days_left < 0 ? `Expired ${dayYear(c.expiry_date)}. Renew it now.` : `Expires ${dayYear(c.expiry_date)}, in ${c.days_left} day${c.days_left === 1 ? '' : 's'}.` }))
  d.tanks.forEach(t => {
    if (!isOld(t) && t.days_left !== null && t.days_left < 3) out.push({ tone: t.days_left < 1.5 ? 'bad' : 'warn', to: '/deliveries', title: `${t.label} needs a delivery`, text: `${litres(t.level)} left, about ${t.days_left.toFixed(1)} days at the current pace.` })
    if (t.variance !== null && Math.abs(t.variance) > 50) out.push({ tone: 'warn', to: '/tank-stock', title: `${t.label} dip is ${t.variance < 0 ? 'short' : 'over'}`, text: `${money(Math.abs(t.variance))} L ${t.variance < 0 ? 'less' : 'more'} than the meters explain, on ${dayShort(t.dip_date)}.` })
  })
  // Three or more of a kind share one line, so a long list never hides a tank that is running low.
  const few = (list, tone, one, many) => (list.length > 2
    ? out.push({ tone, to: '/creditors', title: `${list.length} creditors ${many}`, text: `${list.slice(0, 2).map(c => c.name).join(', ')} and ${list.length - 2} more.` })
    : list.forEach(c => out.push({ tone, to: '/creditors', title: `${c.name} ${one}`, text: c.limit > 0 ? `Owes ${ghs(c.balance)} of ${ghs(c.limit, 0)}.` : `Owes ${ghs(c.balance)}. Set a limit so you are warned in time.` })))
  const lateFrom = d.latest && addDays(d.latest.date, 1), lateTo = addDays(d.today, -1), late = d.latest ? (Date.parse(lateTo) - Date.parse(lateFrom)) / 864e5 + 1 : 0
  if (late > 1) out.push({ tone: 'bad', to: `/meter?date=${addDays(lateFrom, 1)}`, title: `The books are ${late} days behind`, text: `Nothing is entered for ${spanOf(lateFrom, lateTo)}. Start with the meter book.` })
  const perDay = d.daily.length ? sum(d.daily, 'revenue') / d.daily.length : 0, big = d.creditors.filter(c => c.limit <= 0 && perDay > 0 && c.balance >= BIG_DEBT * perDay)
  if (big.length > 2) few(big, 'bad', '', 'owe a lot with no credit limit')
  else big.forEach(c => out.push({ tone: 'bad', to: '/creditors', title: `${c.name} owes ${ghs(c.balance, 0)}`, text: `That is about ${Math.round(c.balance / perDay)} days of sales, with no credit limit.` }))
  const limited = d.creditors.filter(c => c.limit > 0).sort((x, y) => y.balance / y.limit - x.balance / x.limit)
  few(limited.filter(c => c.balance >= c.limit), 'bad', 'is over the credit limit', 'are over the credit limit')
  few(limited.filter(c => c.balance < c.limit && c.balance / c.limit >= 0.8), 'warn', 'is near the credit limit', 'are near the credit limit')
  few(d.creditors.filter(c => c.limit <= 0 && !big.includes(c)), 'warn', 'has no credit limit', 'have no credit limit')
  const gap = d.latest_sales_check
  if (gap && Math.abs(gap.variance) > SALES_TOLERANCE) out.push({ tone: 'warn', to: `/sales?date=${gap.entry_date}`, title: `Sales book is ${gap.variance < 0 ? 'short' : 'over'}`, text: `${ghs(Math.abs(gap.variance))} ${gap.variance < 0 ? 'less' : 'more'} than the meters on the entry for ${dayShort(gap.entry_date)}.` })
  if (!d.latest) out.push({ tone: 'info', to: '/meter', title: 'Start with the meter book', text: 'The first readings fill in this page.' })
  if (d.unavailable.length) out.push({ tone: 'info', title: 'Some figures are missing', text: `Could not load: ${d.unavailable.join(', ')}. Reload to try again.` })
  const rank = { bad: 0, warn: 1, info: 2 }
  return out.sort((a, b) => rank[a.tone] - rank[b.tone])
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
  const lead = (latest) => {
    if (!latest) return `${dayLong(today())}. Figures appear here once the first meter readings are saved.`
    return `${dayLong(today())}. ${latest.date === addDays(today(), -1) ? `These are ${WEEKDAYS[weekday(latest.date)]}’s figures.` : `The latest figures are for ${dayLong(latest.date)}.`}`
  }
  return (
    <Page title={`${hello}, ${user.name.split(' ')[0]}`} lead={overview.data ? lead(overview.data.latest) : dayLong(today())}>
      <Load from={overview} rows={6}>
        {d => {
          const attention = buildAttention(d), m = d.month, net = m.earnings - m.expenses, chart = d.daily.length > 1
          return (<div className="home">
            <Top data={d} />
            <div className={`home-row ${chart ? 'is-chart' : ''}`}>
              <LitresEachDay data={d} />
              <Sheet title="Fuel in the ground"><div className="tanks">{d.tanks.map(t => <Tank key={t.tank_id} tank={t} price={d.prices[t.fuel_type]} />)}</div></Sheet>
            </div>
            <div className={`home-row ${d.daily.length < 7 ? 'is-chart' : 'is-three'}`}>
              <TodaysBooks data={d} />
              <Sheet title="Needs attention">
                <ul className="attention">
                  {attention.slice(0, 5).map((a, i) => {
                    const Icon = TONE_ICON[a.tone]
                    return <li key={i}><Icon size={21} weight="fill" className={a.tone} aria-hidden="true" /><div>{a.to ? <Link to={a.to}>{a.title}</Link> : <strong>{a.title}</strong>}<p>{a.text}</p></div></li>
                  })}
                  {attention.length > 5 && <li><Info size={21} weight="fill" className="info" aria-hidden="true" /><div><Link to="/reports?part=checks">{attention.length - 5} more</Link><p>The monthly report lists every check.</p></div></li>}
                  {attention.length === 0 && <li><CheckCircle size={21} weight="fill" className="good" aria-hidden="true" /><div><strong>Nothing needs attention</strong><p>Tanks, credit, certificates and the sales check are all in order.</p></div></li>}
                </ul>
              </Sheet>
              <BusyDays data={d} />
            </div>
            <div className="home-row is-money">
              <Owing data={d} />
              <Sheet title={`${monthName(m.month).split(' ')[0]}’s money`} note={`${m.days} trading day${m.days === 1 ? '' : 's'} so far`}>
                <dl className="figures">
                  <div><dt>Dealer margin</dt><dd>{ghs(m.earnings, 0)}</dd><small>{money(d.station.margin)} per litre</small></div>
                  <div><dt>{num(m.expenses) > 0 ? 'After expenses' : 'Before expenses'}</dt><dd className={net < 0 ? 'is-down' : ''}>{ghs(net, 0)}</dd><small>{num(m.expenses) > 0 ? `${ghs(m.expenses, 0)} spent` : 'No expenses entered yet'}</small></div>
                  <div><dt>Banked</dt><dd>{ghs(m.banked, 0)}</dd><small>{m.revenue > 0 ? `${percent((m.banked / m.revenue) * 100, 0)} of fuel sales` : 'All channels'}</small></div>
                </dl>
              </Sheet>
            </div>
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
          </div>)
        }}
      </Load>
    </Page>
  )
}
