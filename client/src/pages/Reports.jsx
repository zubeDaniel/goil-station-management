import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle, DownloadSimple, Info, Warning, WarningOctagon } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { dayShort, dayYear, monthName, monthShort } from '../lib/dates'
import { downloadCsv, ghs, litres, money, num, percent, signed, sum } from '../lib/format'
import * as R from '../lib/report'
import { useToast } from '../components/Toast'
import { useData } from '../hooks/useData'
import { useMonth } from '../hooks/useEntry'
import { CsvButton, Empty, FuelTag, Load, MonthPicker, Page, Sheet, Tag, Variance } from '../components/ui'
import { Bars, Columns, DayBars, Lines, OverUnder } from '../components/charts'

const ICON = { bad: WarningOctagon, warn: Warning, info: Info, good: CheckCircle }
const fuelColor = (fuel) => (fuel === 'SXP' ? 'var(--sxp)' : 'var(--dxp)')

// The open part lives in the address next to the month, so a link to Checks works.
function usePart() {
  const [params] = useSearchParams()
  const asked = params.get('part')
  const linkTo = (key) => {
    const next = new URLSearchParams(params)
    if (key === 'summary') next.delete('part')
    else next.set('part', key)
    return { search: `?${next}` }
  }
  return [R.SECTIONS.some(s => s.key === asked) ? asked : 'summary', linkTo]
}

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

function Summary({ r, linkTo }) {
  const pace = R.projectionText(r), trend = R.trendRows(r), net = num(r.section5_consolidated.net_dealer_profit)
  return (<>
    <Sheet title={`${monthName(r.month)}${r.is_current_month ? ' so far' : ''}`} note={R.comparisonNote(r)}>
      <dl className="figures is-four">
        {R.keyFigures(r).map(f => (
          <div key={f.label}><dt>{f.label}</dt><dd className={f.tone}>{f.value}</dd>
            <small>{f.change && <><span className={`change ${f.change.tone}`}>{f.change.text}</span>, </>}{f.note}</small></div>
        ))}
      </dl>
      {pace && <div className="notice" style={{ margin: '20px 0 0' }}><Info size={20} weight="fill" aria-hidden="true" /><p>{pace}</p></div>}
    </Sheet>
    <div className="cols">
      <Sheet title="Needs attention"><Notes items={R.attention(r)} empty="Nothing needs attention" linkTo={linkTo} /></Sheet>
      <Sheet title="What stood out"><Notes items={R.headlines(r)} empty="No meter readings yet" /></Sheet>
    </div>
    <div className="cols">
      {trend.length > 1 && (
        <Sheet title="Litres per trading day, month by month" note="Per day, so short months compare fairly.">
          <Columns stacked label="Litres per trading day by month" rows={trend.map(t => ({
            label: monthShort(t.month), title: monthName(t.month), sxp: t.sxp, dxp: t.dxp, note: [['Trading days', t.days], ['Dealer margin', ghs(t.margin, 0)]],
          }))} />
        </Sheet>
      )}
      <Sheet title="From litres to margin" note="The dealer earns a fixed amount on each litre, whatever the pump price.">
        <div className="table-wrap"><table>
          <tbody>{R.marginSteps(r).map(([label, value, note]) => <tr key={label}><td>{label}<span className="sub">{note}</span></td><td className="n">{value}</td></tr>)}</tbody>
          <tfoot><tr><td>{R.netLabel(r)}</td><td className="n" style={{ color: net < 0 ? 'var(--red)' : 'var(--green)' }}>{ghs(net)}</td></tr></tfoot>
        </table></div>
      </Sheet>
    </div>
  </>)
}

function Fuel({ r }) {
  const i = r.insights, f = r.fuel_revenue_split, marks = R.priceMarks(r)
  if (!i.daily.length) return <Sheet><Empty title="No meter readings this month" /></Sheet>
  const fuels = [['SXP', f.sxp, f.per_day.sxp_litres, f.per_day.sxp_revenue], ['DXP', f.dxp, f.per_day.dxp_litres, f.per_day.dxp_revenue]]
  return (<>
    <Sheet title="Litres per day" note={marks.length ? 'An upright line marks a day the pump price changed.' : undefined}>
      <DayBars days={i.daily} slots={R.daySlots(r)} average={i.avg_daily_litres} marks={marks} />
    </Sheet>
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
        <Sheet title="An average week" note="Average litres on each day of the week, busiest in orange.">
          <Columns label="Average litres by weekday" rows={i.weekday.rows.map(w => ({ label: w.weekday, value: w.avg_litres, note: [['Days counted', w.days]] }))} />
        </Sheet>
      )}
      <Sheet title="By pump" note="P1 and P2 sell both fuels, P3 only Diesel."><Bars rows={i.pumps.map(p => ({ label: p.pump_id, value: p.litres }))} format={v => litres(v)} /></Sheet>
    </div>
    <Sheet title="Week by week" note="Counted from the 1st, so the last one is short.">
      <div className="table-wrap"><table>
        <thead><tr><th>Days</th><th className="n">Days recorded</th><th className="n">Super</th><th className="n">Diesel</th><th className="n">Total litres</th><th className="n">Litres a day</th></tr></thead>
        <tbody>{R.weeks(r).map(w => <tr key={w.label}><td className="d">{w.label}</td><td className="n">{w.days}</td><td className="n">{money(w.sxp)}</td><td className="n">{money(w.dxp)}</td><td className="n">{money(w.total)}</td><td className="n"><strong>{money(w.perDay)}</strong></td></tr>)}</tbody>
      </table></div>
    </Sheet>
  </>)
}

function Stock({ r }) {
  const tanks = r.insights.tanks.filter(t => t.levels.length > 0)
  if (!tanks.length) return <Sheet><Empty title="No tank dips this month" /></Sheet>
  const { rows, variance } = R.stockRows(r), fix = R.reconciliation(r)
  return (<>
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
    {tanks.map(t => (
      <Sheet key={t.tank_id} title={`${R.FUEL[t.fuel_type]}, ${t.label}`} note={R.tankNote(t)}>
        <div className="cols" style={{ marginBottom: 0 }}>
          <div><h3>Level at closing, dots are deliveries</h3><Lines points={t.levels} height={180} label={`${t.label} level through the month`} series={[{ key: 'level', label: 'Level', color: fuelColor(t.fuel_type) }]} tipFormat={v => litres(v)} /></div>
          <div><h3>Dip against the meters, grey is within {R.DIP_TOLERANCE} L</h3><OverUnder points={t.levels.map(l => ({ date: l.date, value: l.variance }))} tolerance={R.DIP_TOLERANCE} height={180} label={`${t.label}, difference each day`} /></div>
        </div>
      </Sheet>
    ))}
  </>)
}

const orNone = (v, show = money) => (v === null || v === undefined ? 'n/a' : show(v))

function Credit({ r }) {
  const e = r.section11_creditor_exposure
  if (!e?.creditors.length) return <Sheet><Empty title="No credit sales this month" /></Sheet>
  return (<>
    <Sheet title="Who owes what" note={R.creditLead(r)}>
      <div className="table-wrap"><table>
        <thead><tr><th>Creditor</th><th className="n">On credit</th><th className="n">Paid</th><th className="n">Change</th><th className="n">Balance</th><th className="n">Limit</th><th className="n">Limit used</th><th className="n">Days unpaid</th></tr></thead>
        <tbody>{e.creditors.map(c => (
          <tr key={c.creditor_id}>
            <td><strong>{c.name}</strong><span className="sub">{percent(c.share_of_credit_pct, 0)} of all credit</span></td>
            <td className="n">{money(c.credit_sales)}</td><td className="n">{orNone(c.payments)}</td>
            {/* A growing balance is the bad direction here, so the usual colours swap. */}
            <td className="n" style={{ color: c.net_change > 0.005 ? 'var(--red)' : c.net_change < -0.005 ? 'var(--green)' : undefined }}>{orNone(c.net_change, signed)}</td>
            <td className="n"><strong>{orNone(c.closing_balance)}</strong></td>
            <td className="n">{c.credit_limit > 0 ? money(c.credit_limit, 0) : <Tag tone="warn">None set</Tag>}</td>
            <td className="n">{!(c.credit_limit > 0) ? 'n/a' : c.utilisation_pct >= 80 ? <Tag tone={c.utilisation_pct >= 100 ? 'bad' : 'warn'}>{percent(c.utilisation_pct, 0)}</Tag> : percent(c.utilisation_pct, 0)}</td>
            <td className="n">{orNone(c.days_outstanding, v => `about ${money(v, 0)}`)}</td>
          </tr>
        ))}</tbody>
        {e.creditors.length > 1 && (
          <tfoot><tr><td>All</td><td className="n">{money(e.total_credit_sales)}</td><td className="n">{e.payments_available ? money(sum(e.creditors, 'payments')) : 'n/a'}</td><td className="n">{e.payments_available ? signed(sum(e.creditors, 'net_change')) : 'n/a'}</td><td className="n">{e.balances_available ? money(sum(e.creditors, 'closing_balance')) : 'n/a'}</td><td /><td /><td /></tr></tfoot>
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
  </>)
}

function Money({ r }) {
  const b = R.bankingSteps(r), i = r.insights
  return (<>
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
    <div className="cols">
      <Sheet title="How customers paid" note="GHS, from the sales book.">{i.channels.length ? <Bars rows={i.channels.map(c => ({ label: c.label, value: c.amount }))} /> : <Empty title="No sales book entries" />}</Sheet>
      <Sheet title="Where the expenses went" note="GHS, by category.">{i.expenses.length ? <Bars rows={i.expenses.map(e => ({ label: e.category, value: e.amount }))} /> : <Empty title="No expenses entered" />}</Sheet>
    </div>
  </>)
}

function Checks({ r }) {
  const certs = R.certificates(r), diff = R.salesDifference(r), expiry = r.section14_compliance_expiry
  return (<>
    <Sheet title="What the checks found" note="Every meter reading and sales book entry in the month is checked."><Notes items={R.checks(r)} empty="There is nothing to check yet" /></Sheet>
    {diff.length > 1 && (
      <Sheet title="Sales book against the meters" note={`GHS over or short each day. Grey is within ${ghs(R.SALES_TOLERANCE, 0)}.`}>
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
  return (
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
  )
}

const PARTS = { summary: Summary, fuel: Fuel, stock: Stock, credit: Credit, money: Money, checks: Checks, daily: Daily }

export default function Reports() {
  const { showToast } = useToast()
  const [month, setMonth] = useMonth()
  const [part, linkTo] = usePart()
  const [saving, setSaving] = useState(false)
  const report = useData(() => api.get(`/reports/${month}`).then(r => r.data), month)
  const ready = report.data?.month === month ? report.data : null
  const Part = PARTS[part]

  // On a phone the row of parts scrolls sideways: keep the open one in view.
  const parts = useRef(null)
  useEffect(() => {
    const open = parts.current?.querySelector('[aria-current]')
    if (open) parts.current.scrollLeft = open.offsetLeft - parts.current.offsetLeft - 60
  }, [part, ready])

  const savePdf = async () => {
    setSaving(true)
    try {
      const [{ jsPDF }, { buildReportPdf }] = await Promise.all([import('jspdf'), import('../lib/reportPdf')])
      const file = `GOIL-Kuntunso-${month}.pdf`
      buildReportPdf(jsPDF, ready).save(file)
      showToast('success', 'PDF saved', file)
    } catch (err) { showToast('error', 'The PDF could not be made', errorText(err)) }
    finally { setSaving(false) }
  }

  return (
    <Page title="Monthly report" lead="One month of the station’s books, added up and checked."
      actions={<><MonthPicker value={month} onChange={setMonth} />
        <button className="btn btn-primary" onClick={savePdf} disabled={!ready?.has_data || saving}><DownloadSimple size={18} /> {saving ? 'Making the PDF' : 'Download PDF'}</button></>}>
      <Load from={{ ...report, data: ready }} rows={6}>
        {r => (r.has_data ? (<>
          <nav className="seg parts" ref={parts} aria-label="Parts of the report">
            {R.SECTIONS.map(s => <Link key={s.key} to={linkTo(s.key)} aria-current={s.key === part ? 'page' : undefined}>{s.title}</Link>)}
          </nav>
          <Part r={r} linkTo={linkTo} />
        </>) : <Sheet><Empty title={`Nothing was entered for ${monthName(month)}`}>Pick another month, or start with the meter book.</Empty></Sheet>)}
      </Load>
    </Page>
  )
}
