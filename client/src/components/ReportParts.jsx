import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle, Info, Warning, WarningOctagon } from '@phosphor-icons/react'
import { dayMonth, dayShort, dayYear, monthName, monthShort } from '../lib/dates'
import { downloadCsv, ghs, litres, money, num, percent, signed, sum } from '../lib/format'
import * as R from '../lib/report'
import * as D from '../lib/reportDetail'
import { CsvButton, Empty, FuelTag, Sheet, Tag, Variance } from './ui'
import { Bars, Columns, DayBars, Fall, FuelBars, Lines, MonthCalendar, OverUnder, RecordGrid, Skyline, TankGauge } from './charts'
import Rolling from './Rolling'
import { useDirection } from '../lib/motion'

// The parts of the monthly report. Every figure and sentence comes from lib/report.js and
// lib/reportDetail.js, which the PDF reads too.
const ICON = { bad: WarningOctagon, warn: Warning, info: Info, good: CheckCircle }
const fuelColor = (fuel) => (fuel === 'SXP' ? 'var(--sxp)' : 'var(--dxp)')

const Notes = ({ items, empty, linkTo }) => (
  <ul className="attention">
    {items.map((n, i) => {
      const Icon = ICON[n.tone]
      return (
        <li key={i}><Icon size={21} weight="fill" className={n.tone} aria-hidden="true" />
          <div>
            {n.title && <strong>{n.title}</strong>}
            {n.text && <p>{n.text}{n.section && linkTo && <> <Link to={linkTo(n.section)}>Open {R.SECTIONS.find(s => s.key === n.section).title}</Link></>}</p>}
          </div>
        </li>
      )
    })}
    {items.length === 0 && <li><CheckCircle size={21} weight="fill" className="good" aria-hidden="true" /><div><strong>{empty}</strong></div></li>}
  </ul>
)

const N = ({ children, ...rest }) => <td className="n" {...rest}>{children}</td>
const Lean = ({ value, tone, most }) => (value === null ? null : <span className="lean" aria-hidden="true"><i className={tone} style={{ [value >= 0 ? 'left' : 'right']: '50%', width: `${Math.max((Math.abs(value) / most) * 50, 1.5)}%` }} /></span>)
// `down` marks figures where less is better; without it a change is neither good nor bad.
const Change = ({ change: c, down }) => <td className="n"><span className={`change ${!down || !c.by ? '' : c.by > 0 ? 'is-down' : 'is-up'}`}>{c.text}</span></td>

// The sign over each part: its point in one sentence, then its four figures.
function Sign({ r, part, children }) {
  return (
    <section className="sign">
      <h2>{D.takeaway(r, part)}</h2>
      {children}
      <dl className="dials">{D.dials(r, part).map(([label, value, note]) => <div key={label}><dt>{label}</dt><dd><Rolling value={value} /></dd><small>{note}</small></div>)}</dl>
    </section>
  )
}

function Summary({ r, linkTo }) {
  const pace = R.projectionText(r), trend = R.trendRows(r), net = num(r.section5_consolidated.net_dealer_profit), figures = R.keyFigures(r)
  const at = (label) => figures.find(f => f.label === label), compare = D.compareRows(r), race = D.race(r), weeks = D.weekRows(r)
  const most = Math.max(...compare.map(c => Math.abs(c.change || 0)), 5)
  const note = (f) => <small>{f.change && <><span className={`change ${f.change.tone}`}>{f.change.text}</span>, </>}{f.note}</small>
  return (<>
    <section className="sign">
      <h2>{D.takeaway(r, 'summary')}</h2>
      <p className="sub"><span className="left">{ghs(net, 0)}</span> {net < 0 ? 'lost' : num(r.section5_consolidated.total_expenses) > 0 ? 'left after expenses' : 'earned, before any expenses are entered'}. {R.comparisonNote(r)}</p>
      <dl className="dials">
        {[at('Sold a day'), at('Total sales'), at('Dealer margin'), at(R.netLabel(r))].map(f => <div key={f.label}><dt>{f.label}</dt><dd className={f.tone}><Rolling value={f.value} /></dd>{note(f)}</div>)}
      </dl>
      {r.insights.daily.length > 0 && <Skyline days={r.insights.daily} slots={R.daySlots(r)} marks={R.priceMarks(r)} />}
    </section>
    <dl className="strip">
      {[['Super', 'var(--canopy)'], ['Diesel', 'var(--dxp)'], ['Banked', 'var(--green)'], ['Credit sales', 'var(--amber)']].map(([label, c]) => <div key={label} style={{ '--c': c }}><dt>{label}</dt><dd>{at(label).value}</dd>{note(at(label))}</div>)}
    </dl>
    {pace && <div className="notice"><Info size={20} weight="fill" aria-hidden="true" /><p>{pace}</p></div>}
    <div className="cols">
      <Sheet title="Needs attention"><Notes items={R.attention(r)} empty="Nothing needs attention" linkTo={linkTo} /></Sheet>
      <Sheet title="What stood out"><Notes items={R.headlines(r)} empty="No meter readings yet" /></Sheet>
    </div>
    <div className="cols">
      <Sheet title="The month at a glance" note="Litres sold each day. Point at a day for its sales and margin.">
        <MonthCalendar weeks={D.calendar(r)} headings={D.WEEK} />
        <p className="cal-key"><span>Quietest</span>{['#FDE9DC', '#F9C9A8', '#F2A270', '#E97D3A', '#A9400C'].map(c => <i key={c} style={{ background: c }} />)}<span>Busiest</span></p>
      </Sheet>
      <Sheet title="Where the margin went" note="In GHS. The dealer earns a fixed amount on each litre, then pays the expenses.">
        <Fall steps={D.marginFall(r)} />
        <div className="table-wrap"><table>
          <tbody>{R.marginSteps(r).map(([label, value, why]) => <tr key={label}><td>{label}<span className="sub">{why}</span></td><N>{value}</N></tr>)}</tbody>
          <tfoot><tr><td>{R.netLabel(r)}</td><N style={{ color: net < 0 ? 'var(--red)' : 'var(--green)' }}>{ghs(net)}</N></tr></tfoot>
        </table></div>
      </Sheet>
    </div>
    {compare.length > 0 && (
      <Sheet title={`Against ${monthName(r.previous_month.month)}`} note={r.comparison.basis === 'per_day' ? 'Both months as an average trading day, because one of them is missing days.' : 'Full month against full month.'}>
        <div className="table-wrap"><table>
          <thead><tr><th />{D.compareNames(r).map(n => <th key={n} className="n">{n}</th>)}<th className="n">Difference</th><th className="n">Change</th><th className="n" aria-hidden="true" /></tr></thead>
          <tbody>{compare.map(c => <tr key={c.key}><td><strong>{c.label}</strong></td><N><strong>{c.now}</strong></N><N>{c.before}</N><N>{c.difference}</N><td className="n"><span className={`change ${c.tone}`}>{c.change === null ? 'n/a' : `${signed(c.change, 1)}%`}</span></td><td><Lean value={c.change} tone={c.tone} most={most} /></td></tr>)}</tbody>
        </table></div>
      </Sheet>
    )}
    <div className="cols">
      {race && (
        <Sheet title="Ahead of last month, or behind?" note={`${race.text} Litres counted from the 1st: green is ahead, red is behind.`}>
          <OverUnder points={race.points} height={240} label="Litres ahead of or behind last month on each day, counted from the 1st" />
        </Sheet>
      )}
      {trend.length > 1 && (
        <Sheet title="Litres per trading day, month by month" note="Per day, so short months compare fairly.">
          <Columns stacked height={240} label="Litres per trading day by month" rows={trend.map(t => ({
            label: monthShort(t.month), title: monthName(t.month), sxp: t.sxp, dxp: t.dxp, note: [['Trading days', t.days], ['Dealer margin', ghs(t.margin, 0)]],
          }))} />
        </Sheet>
      )}
    </div>
    {weeks.length > 0 && (
      <Sheet title="Week by week, every book" note="Counted from the 1st, so the last week is short. Everything but litres is in GHS.">
        <div className="table-wrap"><table>
          <thead><tr><th>Days</th>{['Litres', 'Litres a day', 'Dealer margin', 'Total sales', 'On credit', 'Banked', 'Expenses'].map(h => <th key={h} className="n">{h}</th>)}</tr></thead>
          <tbody>{weeks.map(w => <tr key={w.label}><td className="d"><strong>{w.label}</strong></td>{[w.litres, w.perDay, w.margin, w.sales, w.credit, w.banked, w.expenses].map((v, i) => <N key={i}>{money(v, 0)}</N>)}</tr>)}</tbody>
          <tfoot><tr><td>Month</td>{[sum(weeks, 'litres'), r.insights.avg_daily_litres, sum(weeks, 'margin'), sum(weeks, 'sales'), sum(weeks, 'credit'), sum(weeks, 'banked'), sum(weeks, 'expenses')].map((v, i) => <N key={i}>{money(v, 0)}</N>)}</tr></tfoot>
        </table></div>
      </Sheet>
    )}
  </>)
}

const Board = ({ title, note, rows, best }) => (
  <Sheet title={title} note={note} className={`board ${best ? 'is-best' : ''}`}>
    <ol>{rows.map(d => <li key={d.date}><b>{d.label}</b><span>{litres(d.litres)}<small>{ghs(d.revenue, 0)}</small></span><span>{signed(d.against, 0)}%</span></li>)}</ol>
  </Sheet>
)

function Fuel({ r }) {
  const ranked = D.rankedDays(r), people = D.attendantRows(r), prices = D.priceRows(r), money6 = D.salesTrend(r)
  const i = r.insights, f = r.fuel_revenue_split, marks = R.priceMarks(r)
  if (!i.daily.length) return <Sheet><Empty title="No meter readings this month" /></Sheet>
  const fuels = [['SXP', f.sxp, f.per_day.sxp_litres, f.per_day.sxp_revenue], ['DXP', f.dxp, f.per_day.dxp_litres, f.per_day.dxp_revenue]]
  return (<>
    <Sign r={r} part="fuel" />
    <Sheet title="Litres per day" note={marks.length ? 'An upright line marks a day the pump price changed.' : undefined}>
      <DayBars days={i.daily} slots={R.daySlots(r)} average={i.avg_daily_litres} marks={marks} />
    </Sheet>
    {ranked && (
      <div className="cols">
        <Board best title="Best days" note="Against the average day" rows={ranked.best} />
        <Board title="Slowest days" note="Against the average day" rows={ranked.slow} />
      </div>
    )}
    <Sheet title="Super and Diesel" note={`Sales are litres times the pump price${f.rtt_litres > 0 ? `, less ${litres(f.rtt_litres, 2)} returned to the tank (${ghs(f.rtt_revenue_excluded)})` : ''}.`}>
      <div className="table-wrap"><table>
        <thead><tr><th>Fuel</th><th className="n">Litres</th><th className="n">Share</th><th className="n">Sales GHS</th><th className="n">Share</th><th className="n">Litres a day</th><th className="n">GHS a day</th></tr></thead>
        <tbody>{fuels.map(([code, t, l, g]) => (
          <tr key={code}><td className="d"><FuelTag fuel={code} /> {R.FUEL[code]}</td><td className="n">{money(t.litres)}</td><td className="n">{percent(t.litres_pct)}</td><td className="n">{money(t.revenue)}</td><td className="n">{percent(t.revenue_pct)}</td><td className="n">{money(l)}</td><td className="n">{money(g)}</td></tr>
        ))}</tbody>
        <tfoot><tr><td>Both</td><td className="n">{money(f.total.litres)}</td><td /><td className="n">{money(f.total.revenue)}</td><td /><td className="n">{money(f.per_day.combined_litres)}</td><td className="n">{money(f.per_day.combined_revenue)}</td></tr></tfoot>
      </table></div>
    </Sheet>
    <div className="cols">
      {i.weekday.enough && (
        <Sheet title="An average week" note={D.weekendSplit(r) || 'Average litres on each day of the week, busiest in orange.'}>
          <Columns label="Average litres by weekday" rows={i.weekday.rows.map(w => ({ label: w.weekday, value: w.avg_litres, note: [['Days counted', w.days]] }))} />
        </Sheet>
      )}
      {money6.length > 1 && (
        <Sheet title="Pump sales, month by month" note="In GHS, so price changes show here as well as litres.">
          <Columns stacked unit="GHS" label="Pump sales by month in GHS" rows={money6.map(t => ({ label: monthShort(t.month), title: monthName(t.month), sxp: t.sxp, dxp: t.dxp, note: [['Trading days', t.days]] }))} />
        </Sheet>
      )}
    </div>
    <Sheet title="Pumps and nozzles" note="P1 and P2 sell both fuels, P3 only Diesel. A nozzle far behind its twin may need servicing.">
      <FuelBars rows={i.pumps.map(p => ({ label: p.pump_id, sxp: p.sxp, dxp: p.dxp, value: p.litres }))} />
      <div className="table-wrap" style={{ marginTop: 18 }}><table>
        <thead><tr><th>Nozzle</th><th>Fuel</th><th className="n">Litres</th><th className="n">Share of all litres</th><th className="n">Share of its fuel</th><th className="n">Days sold</th><th className="n">Litres a day</th><th className="n">Best day</th></tr></thead>
        <tbody>{D.nozzleRows(r).map(n => <tr key={n.key}><td><strong>{n.pump}</strong></td><td className="d"><FuelTag fuel={n.fuel} /> {R.FUEL[n.fuel]}</td><N>{money(n.litres)}</N><N>{percent(n.share)}</N><N>{percent(n.ofFuel)}</N><N>{n.days}</N><N>{money(n.perDay)}</N><td className="n">{litres(n.best)}<span className="sub">{dayMonth(n.bestDate)}</span></td></tr>)}</tbody>
      </table></div>
    </Sheet>
    {people.length > 0 && (
      <Sheet title="Who sold the fuel" note="Attendants as named in the meter book. Litres depend on the pump and the day as well as the person, so read them beside the days worked.">
        <FuelBars rows={people.map(a => ({ label: a.name, sxp: a.sxp, dxp: a.dxp, value: a.litres }))} />
        <div className="table-wrap" style={{ marginTop: 18 }}><table>
          <thead><tr><th>Attendant</th><th className="n">Days worked</th><th className="n">Super L</th><th className="n">Diesel L</th><th className="n">Total litres</th><th className="n">Litres a day</th><th className="n">Sales GHS</th><th className="n">Returned to tank L</th></tr></thead>
          <tbody>{people.map(a => <tr key={a.name}><td><strong>{a.name}</strong></td><N>{a.days}</N><N>{money(a.sxp)}</N><N>{money(a.dxp)}</N><N><strong>{money(a.litres)}</strong></N><N>{money(a.perDay)}</N><N>{money(a.revenue)}</N><N>{money(a.rtt)}</N></tr>)}</tbody>
        </table></div>
      </Sheet>
    )}
    <Sheet title="Pump prices" note={prices.length ? 'Litres a day before and after each change. Other things move sales too, so treat it as a hint.' : 'No price changed this month.'}>
      <div className="table-wrap"><table>
        <thead><tr><th>Fuel</th><th>From</th><th className="n">Old price</th><th className="n">New price</th><th className="n">Change</th><th className="n">Litres a day before</th><th className="n">Litres a day after</th></tr></thead>
        <tbody>
          {prices.map(p => <tr key={p.date + p.fuel}><td className="d"><FuelTag fuel={p.fuel} /> {R.FUEL[p.fuel]}</td><td className="d">{dayMonth(p.date)}</td><N>{money(p.before)}</N><N><strong>{money(p.price)}</strong></N><N>{signed(p.change)}</N><N>{p.litresBefore === null ? 'n/a' : money(p.litresBefore, 0)}</N><N>{p.litresAfter === null ? 'n/a' : money(p.litresAfter, 0)}</N></tr>)}
          {['SXP', 'DXP'].map(f => <tr key={f}><td className="d"><FuelTag fuel={f} /> {R.FUEL[f]}</td><td>Average paid</td><td /><N><strong>{money(D.averagePrice(r, f))}</strong></N><td /><td /><td /></tr>)}
        </tbody>
      </table></div>
    </Sheet>
    <Sheet title="Week by week" note="Counted from the 1st, so the last one is short.">
      <div className="table-wrap"><table>
        <thead><tr><th>Days</th><th className="n">Days recorded</th><th className="n">Super</th><th className="n">Diesel</th><th className="n">Total litres</th><th className="n">Litres a day</th><th className="n">Pump sales GHS</th></tr></thead>
        <tbody>{D.weekRows(r).map(w => <tr key={w.label}><td className="d">{w.label}</td><N>{w.days}</N><N>{money(w.sxp)}</N><N>{money(w.dxp)}</N><N>{money(w.litres)}</N><N><strong>{money(w.perDay)}</strong></N><N>{money(w.pump)}</N></tr>)}</tbody>
      </table></div>
    </Sheet>
  </>)
}

function Stock({ r }) {
  const tanks = r.insights.tanks.filter(t => t.levels.length > 0)
  if (!tanks.length) return <Sheet><Empty title="No tank dips this month" /></Sheet>
  const { rows, variance } = R.stockRows(r), fix = R.reconciliation(r), got = D.deliveryStats(r)
  return (<>
    <Sign r={r} part="stock" />
    <Sheet title="Where the fuel went" note="In litres, from the first opening to the last dip of the month.">
      <div className="table-wrap"><table>
        <thead><tr><th /><th className="n">Super, Tank A</th><th className="n">Diesel, Tank B</th><th className="n">Both</th></tr></thead>
        <tbody>
          {rows.map(([label, cells]) => <tr key={label}><td>{label}</td>{cells.map((v, i) => <td key={i} className="n">{money(v)}</td>)}</tr>)}
          <tr><td><strong>Difference</strong></td>{variance.map((v, i) => <td key={i} className="n"><Variance value={v} /></td>)}</tr>
          {fix && <tr><td>Less fuel returned to the tank</td>{fix.rtt.map((v, i) => <td key={i} className="n">{money(v)}</td>)}</tr>}
        </tbody>
        {fix && <tfoot><tr><td>Not explained</td>{fix.unexplained.map((v, i) => <td key={i} className="n"><Variance value={v} /></td>)}</tr></tfoot>}
      </table></div>
      <div className={`notice ${fix && !fix.review ? 'good' : 'warn'}`} style={{ margin: '16px 0 0' }}>
        {fix && !fix.review ? <CheckCircle size={20} weight="fill" aria-hidden="true" /> : <Warning size={20} weight="fill" aria-hidden="true" />}
        <p>{fix ? fix.text : r.section10_variance_reconciliation?.reason || 'The difference could not be checked for this month.'}</p>
      </div>
    </Sheet>
    {D.tankFacts(r).map(t => (
      <Sheet key={t.tank_id} title={`${t.name}, ${t.label}`} note={R.tankNote(t)}>
        <div className="tank-view">
          <TankGauge fill={t.fill} low={t.low} fuel={t.fuel_type} label={`${t.label} ${percent(t.fill * 100, 0)} full at the last dip, lowest ${percent(t.low * 100, 0)}`}><b>{percent(t.fill * 100, 0)}</b>full</TankGauge>
          <dl className="facts">{t.rows.map(([label, value, note]) => <div key={label}><dt>{label}</dt><dd>{value}</dd><small>{note}</small></div>)}</dl>
        </div>
        <div className="cols" style={{ marginBottom: 0 }}>
          <div><h3>Level at closing, dots are deliveries</h3><Lines points={t.levels} height={180} label={`${t.label} level through the month`} series={[{ key: 'level', label: 'Level', color: fuelColor(t.fuel_type), width: 3 }]} tipFormat={v => litres(v)} /></div>
          <div><h3>Dip against the meters, grey is within {R.DIP_TOLERANCE} L</h3><OverUnder points={t.levels.map(l => ({ date: l.date, value: l.variance }))} tolerance={R.DIP_TOLERANCE} height={180} label={`${t.label}, difference each day`} /></div>
        </div>
      </Sheet>
    ))}
    {got.count > 0 && (
      <Sheet title="Deliveries against their waybills" note={got.list.length ? `${got.list.length} of ${got.count} deliveries were short, ${litres(got.short, 2)} in all. That fuel would have sold for about ${ghs(got.worth, 0)}.` : `All ${got.count} deliveries matched their waybills.`}>
        {got.list.length === 0 ? <Empty title="Nothing was short" /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Date</th><th>Tank</th><th>Waybill no.</th><th>Truck</th><th>Driver</th><th className="n">On waybill</th><th className="n">Received</th><th className="n">Short by</th><th className="n">Worth GHS</th></tr></thead>
            <tbody>{got.list.map((d, i) => <tr key={d.id || i}><td className="d">{dayShort(d.delivery_date)}</td><td>{d.tank}</td><td>{d.bol_number}</td><td>{d.truck_registration}</td><td>{d.driver_name || 'Not entered'}</td><N>{money(d.expected_litres)}</N><N>{money(d.actual_litres)}</N><N style={{ color: 'var(--red)', fontWeight: 700 }}>{money(d.short)}</N><N>{money(d.worth, 0)}</N></tr>)}</tbody>
          </table></div>
        )}
      </Sheet>
    )}
  </>)
}

const orNone = (v, show = money) => (v === null || v === undefined ? 'n/a' : show(v))

function Credit({ r }) {
  const e = r.section11_creditor_exposure
  if (!e?.creditors.length) return <Sheet><Empty title="No credit sales this month" /></Sheet>
  const paid = D.paymentRows(r)
  return (<>
    <Sign r={r} part="credit" />
    <Sheet title="Who owes what" note={R.creditLead(r)}>
      <div className="table-wrap"><table>
        <thead><tr><th>Creditor</th><th className="n">Owed before</th><th className="n">On credit</th><th className="n">Paid</th><th className="n">Change</th><th className="n">Balance</th><th className="n">Limit</th><th className="n">Limit used</th><th className="n">Days unpaid</th></tr></thead>
        <tbody>{e.creditors.map(c => (
          <tr key={c.creditor_id}>
            <td><strong>{c.name}</strong><span className="sub">{percent(c.share_of_credit_pct, 0)} of all credit</span></td>
            <N>{orNone(c.opening_balance_est)}</N><td className="n">{money(c.credit_sales)}</td><td className="n">{orNone(c.payments)}</td>
            {/* A growing balance is the bad direction here, so the usual colours swap. */}
            <td className="n" style={{ color: c.net_change > 0.005 ? 'var(--red)' : c.net_change < -0.005 ? 'var(--green)' : undefined }}>{orNone(c.net_change, signed)}</td>
            <td className="n"><strong>{orNone(c.closing_balance)}</strong></td>
            <td className="n">{c.credit_limit > 0 ? money(c.credit_limit, 0) : <Tag tone="warn">None set</Tag>}</td>
            <td className="n">{!(c.credit_limit > 0) ? 'n/a' : c.utilisation_pct >= 80 ? <Tag tone={c.utilisation_pct >= 100 ? 'bad' : 'warn'}>{percent(c.utilisation_pct, 0)}</Tag> : percent(c.utilisation_pct, 0)}{c.credit_limit > 0 && c.utilisation_pct !== null && <span className="limit" aria-hidden="true"><i className={c.utilisation_pct >= 100 ? 'bad' : c.utilisation_pct >= 80 ? 'warn' : ''} style={{ width: `${Math.min(c.utilisation_pct, 100)}%` }} /></span>}</td>
            <td className="n">{orNone(c.days_outstanding, v => `about ${money(v, 0)}`)}</td>
          </tr>
        ))}</tbody>
        {e.creditors.length > 1 && (
          <tfoot><tr><td>All</td><N>{e.balances_available && e.payments_available ? money(sum(e.creditors, 'opening_balance_est')) : 'n/a'}</N><td className="n">{money(e.total_credit_sales)}</td><td className="n">{e.payments_available ? money(sum(e.creditors, 'payments')) : 'n/a'}</td><td className="n">{e.payments_available ? signed(sum(e.creditors, 'net_change')) : 'n/a'}</td><td className="n">{e.balances_available ? money(sum(e.creditors, 'closing_balance')) : 'n/a'}</td><td /><td /><td /></tr></tfoot>
        )}
      </table></div>
      <p className="sub" style={{ marginTop: 12 }}>Days unpaid is the balance divided by an average day of credit to that creditor.</p>
    </Sheet>
    <div className="cols">
      <Sheet title="What to follow up"><Notes items={R.creditNotes(r)} empty="Nothing to follow up" /></Sheet>
      <Sheet title="Fuel taken on credit">
        <div className="table-wrap"><table>
          <thead><tr><th>Creditor</th><th className="n">Super L</th><th className="n">Diesel L</th><th className="n">GHS</th></tr></thead>
          <tbody>{R.creditTotals(r).map(c => <tr key={c.name}><td>{c.name}</td><td className="n">{money(c.sxp)}</td><td className="n">{money(c.dxp)}</td><td className="n">{money(c.total)}</td></tr>)}</tbody>
        </table></div>
      </Sheet>
    </div>
    {paid.length > 0 && (
      <Sheet title="Payments received" note="What creditors paid back this month.">
        <div className="table-wrap"><table>
          <thead><tr><th>Date</th><th>Creditor</th><th>How</th><th>Reference</th><th className="n">GHS</th></tr></thead>
          <tbody>{paid.map((p, i) => <tr key={i}><td className="d">{dayShort(p.date)}</td><td><strong>{p.name}</strong></td><td>{p.method || 'Not entered'}</td><td>{p.reference}</td><N>{money(p.amount)}</N></tr>)}</tbody>
          <tfoot><tr><td>Total</td><td /><td /><td /><N>{money(sum(paid, 'amount'))}</N></tr></tfoot>
        </table></div>
      </Sheet>
    )}
  </>)
}

function Money({ r }) {
  const b = R.bankingSteps(r), i = r.insights, ways = D.channelRows(r), bank = D.bankingStats(r), spent = D.expenseRows(r)
  return (<>
    <Sign r={r} part="money" />
    <Sheet title="Did the money reach the bank?" note="Running totals through the month. The shaded gap is money not banked yet.">
      {!b ? <Empty title="Not enough records to tell">{r.section12_banking_health?.reason}</Empty> : (<>
        <Lines points={r.section12_banking_health.series} height={240} label="Money that should be banked and money banked, running totals" band={['expected', 'banked']} tipFormat={v => ghs(v, 0)}
          series={[{ key: 'expected', label: 'Should be banked', color: 'var(--charcoal)' }, { key: 'banked', label: 'Banked', color: 'var(--orange)' }]} />
        <div className="cols" style={{ margin: '20px 0 0' }}>
          <div className="table-wrap"><table>
            <tbody>{b.rows.map(([label, value, note, strong]) => <tr key={label}><td>{strong ? <strong>{label}</strong> : label}{note && <span className="sub">{note}</span>}</td><td className="n">{strong ? <strong>{money(value)}</strong> : value < 0 ? signed(value) : money(value)}</td></tr>)}</tbody>
            <tfoot><tr><td>{b.gap > 0.005 ? 'Banked less than expected by' : 'Banked more than expected by'}</td><td className="n" style={{ color: b.gap > 0.005 ? 'var(--red)' : 'var(--green)' }}>{ghs(Math.abs(b.gap))}</td></tr></tfoot>
          </table></div>
          <div className="stack"><Notes items={b.notes} /><p className="sub">{b.note}</p></div>
        </div>
      </>)}
    </Sheet>
    <Sheet title="How customers paid" note="From the sales book, in GHS, beside last month.">
      {!ways.length ? <Empty title="No sales book entries" /> : (<>
        <Bars rows={ways.map(c => ({ label: c.label, value: c.amount }))} />
        <div className="table-wrap" style={{ marginTop: 18 }}><table>
          <thead><tr><th>Paid by</th><th className="n">GHS</th><th className="n">Share</th><th className="n">Days used</th><th className="n">On those days</th><th className="n">Biggest day</th><th className="n">Last month</th><th className="n">{D.changeHeading(r)}</th></tr></thead>
          <tbody>{ways.map(c => <tr key={c.label}><td><strong>{c.label}</strong></td><N>{money(c.amount)}</N><N>{percent(c.share)}</N><N>{c.days}</N><N>{money(c.perDay, 0)}</N><td className="n">{money(c.best, 0)}<span className="sub">{dayMonth(c.bestDate)}</span></td><N>{c.before === null ? 'n/a' : money(c.before, 0)}</N><Change change={c.change} /></tr>)}</tbody>
        </table></div>
      </>)}
    </Sheet>
    <div className="cols">
      <Sheet title="Where the money was banked" note={bank.text}>{bank.where.length > 0 && <Bars rows={bank.where.map(w => ({ label: w.count ? `${w.label}, ${w.count} deposits` : w.label, value: w.amount }))} />}</Sheet>
      <Sheet title="Where the expenses went" note={D.expenseNote(r) || 'GHS, by category.'}>
        {!i.expenses.length ? <Empty title="No expenses entered" /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Category</th><th className="n">GHS</th><th className="n">Of the margin</th><th className="n">Last month</th><th className="n">Change</th></tr></thead>
            <tbody>{spent.map(e => <tr key={e.label}><td><strong>{e.label}</strong><span className="sub">{e.count === 1 ? '1 entry' : `${e.count} entries`}</span></td><N>{money(e.amount)}</N><N>{percent(e.ofMargin, 0)}</N><N>{e.before === null ? 'n/a' : money(e.before, 0)}</N><Change change={e.change} down /></tr>)}</tbody>
            <tfoot><tr><td>All</td><N>{money(sum(spent, 'amount'))}</N><N>{percent(sum(spent, 'ofMargin'), 0)}</N><td /><td /></tr></tfoot>
          </table></div>
        )}
      </Sheet>
    </div>
  </>)
}

function Checks({ r }) {
  const certs = R.certificates(r), diff = R.salesDifference(r), expiry = r.section14_compliance_expiry
  return (<>
    <Sign r={r} part="checks" />
    <Sheet title="What the checks found" note="Every meter reading and sales book entry in the month is checked."><Notes items={R.checks(r)} empty="There is nothing to check yet" /></Sheet>
    <Sheet title="Which books were filled in" note={D.recordNote(r)}><RecordGrid {...D.recordGrid(r)} /></Sheet>
    {diff.length > 1 && (
      <Sheet title="Sales book against the meters" note={`GHS over or short each day. Grey is within ${ghs(R.SALES_TOLERANCE, 0)}. ${D.salesNet(r)}`}>
        <OverUnder points={diff} unit="GHS" tolerance={R.SALES_TOLERANCE} label="Difference between the sales book and the meters each day" />
      </Sheet>
    )}
    <Sheet title="Certificates" note={expiry && `Expired, or expiring within ${expiry.horizon_days} days of ${dayYear(expiry.as_of)}.`}>
      {certs.length === 0 ? <Empty title="Every certificate is in date" /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Certificate</th><th>Issued by</th><th>Expires</th><th>Status</th></tr></thead>
          <tbody>{certs.map(c => <tr key={c.certificate_name}><td><strong>{c.certificate_name}</strong></td><td>{c.issuing_authority}</td><td className="d">{dayYear(c.expiry_date)}</td><td><Tag tone={c.tone}>{c.status}</Tag></td></tr>)}</tbody>
        </table></div>
      )}
    </Sheet>
  </>)
}

function Cell({ row, column: [, get, kind, parts] }) {
  const value = R.cellOf(row, get), list = parts?.(row)
  if (list) return <td className="n split-cell">{list.map((v, i) => <div key={i}>{money(v)}</div>)}<div>{money(value)}</div></td>
  if (kind === 'date') return <td className="d">{dayShort(value)}</td>
  return <td className={R.isNumber(kind) ? 'n' : ''}>{R.isNumber(kind) ? money(value) : value}</td>
}

function Daily({ r }) {
  const [open, setOpen] = useState('meters')
  const tables = R.dailyTables(r)
  const t = tables.find(x => x.key === open)
  return (<>
    <section className="sign"><h2>{D.takeaway(r, 'daily')}</h2></section>
    <Sheet title="Daily records" note="Sales, meters, dips and credit are dated by the day the fuel was sold, one day before they were entered."
      aside={<CsvButton disabled={!t.rows.length} onClick={() => downloadCsv(`${t.key}-${r.month}.csv`, t.csv.columns, t.csv.rows)} />}>
      <div className="seg" role="group" aria-label="Kind of record">
        {tables.map(x => <button key={x.key} aria-pressed={x.key === open} onClick={() => setOpen(x.key)}>{x.title}</button>)}
      </div>
      {t.rows.length === 0 ? <Empty title="Nothing recorded this month" /> : (<>
        <p className="sub" style={{ margin: '12px 0' }}>{t.note}</p>
        <div className="table-wrap"><table>
          <thead><tr>{t.columns.map(([h, , kind]) => <th key={h} className={R.isNumber(kind) ? 'n' : ''}>{h}</th>)}</tr></thead>
          <tbody>{t.rows.map((row, i) => <tr key={row.id || i}>{t.columns.map(c => <Cell key={c[0]} row={row} column={c} />)}</tr>)}</tbody>
          <tfoot><tr>{t.totals.map((v, i) => <td key={i} className={v === null ? '' : 'n'}>{i === 0 ? 'Total' : v === null ? '' : money(v)}</td>)}</tr></tfoot>
        </table></div>
      </>)}
    </Sheet>
  </>)
}

const PARTS = { summary: Summary, fuel: Fuel, stock: Stock, credit: Credit, money: Money, checks: Checks, daily: Daily }
export default function ReportPart({ part, ...rest }) {
  const Part = PARTS[part], way = useDirection(Object.keys(PARTS).indexOf(part))
  return <div key={part} className="report-part" style={{ '--way': way }}><Part {...rest} /></div>
}
