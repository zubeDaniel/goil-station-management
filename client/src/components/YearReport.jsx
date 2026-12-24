import { Link } from 'react-router-dom'
import { Info } from '@phosphor-icons/react'
import { dayYear, monthName } from '../lib/dates'
import { ghs, litres, money, percent, signed } from '../lib/format'
import { TONE_ICON } from '../lib/tones'
import * as Y from '../lib/yearStory'
import { Sheet, Tag, Variance } from './ui'
import { Bars, Columns, Fall } from './charts'
import { Lean, N } from './ReportParts'
import Rolling from './Rolling'

// The year on screen: the five questions of the annual PDF, then the months behind them.
// Every figure comes from lib/yearStory.js, which the PDF reads too.
const G = (v) => money(v, 0)
const TONES = { good: 'Fine', warn: 'Look into', info: 'Note' }
const LEVEL = { 1: ['bad', 'High'], 2: ['warn', 'Medium'], 3: ['info', 'Low'] }

const Table = ({ heads, children, foot }) => (
  <div className="table-wrap"><table>
    <thead><tr>{heads.map((h, i) => <th key={i} className={h[1] ? 'n' : ''}>{h[0]}</th>)}</tr></thead>
    <tbody>{children}</tbody>
    {foot && <tfoot><tr>{foot.map((v, i) => (i ? <N key={i}>{v}</N> : <td key={i}>{v}</td>))}</tr></tfoot>}
  </table></div>
)

export default function YearReport({ f }) {
  const { t, months, versus } = f, net = t.net_dealer_profit, actions = Y.yearActions(f)
  const change = (key) => { const c = versus?.rows.find(x => x.key === key); return c && c.change !== null ? <><span className={`change ${c.tone}`}>{signed(c.change, 1)}%</span> on {versus.was}{versus.months.length < months.length ? `, ${versus.span}` : ''}</> : null }
  const most = versus ? Math.max(...versus.rows.map(c => Math.abs(c.change || 0)), 5) : 5
  const month = (m) => <td className="d"><Link to={`?month=${m.month}`}><strong>{Y.word(m.month)}</strong></Link>{m.is_current_month && <span className="sub">so far</span>}</td>
  const paid = f.channels.filter(c => c.amount > 0)
  return (<div className="report is-summary is-year" style={{ '--part': 'var(--ink)', '--part-wash': 'var(--ground)' }}>
    <section className="sign">
      <h2>{litres(t.total_litres)} sold in {f.whole ? f.year : f.span}.</h2>
      <p className="sub"><span className="left">{ghs(net, 0)}</span> {net < 0 ? 'lost after expenses' : t.total_expenses > 0 ? 'left after expenses' : 'earned, before any expenses are entered'}. {f.days} trading days in {months.length} month{months.length === 1 ? '' : 's'}.</p>
      <dl className="dials">
        {[['Sold a day', litres(f.perDay), change('total_litres')], ['Total sales', ghs(t.total_revenue, 0), change('total_revenue')], ['Dealer margin', ghs(t.dealer_earnings, 0), change('dealer_earnings')], [t.total_expenses > 0 ? 'Left after expenses' : 'Margin before expenses', ghs(net, 0), change('net_dealer_profit') || (t.total_expenses > 0 ? `${ghs(t.total_expenses, 0)} of expenses` : 'no expenses entered')]]
          .map(([label, value, note]) => <div key={label}><dt>{label}</dt><dd className={label.startsWith('Left') && net < 0 ? 'is-down' : ''}><Rolling value={value} /></dd><small>{note}</small></div>)}
      </dl>
    </section>
    {f.partly && <div className="notice"><Info size={20} weight="fill" aria-hidden="true" /><p>{f.partly}</p></div>}

    <Sheet title="The year in five answers">
      <ol className="answers">
        {Y.yearAnswers(f).map(a => {
          const Icon = TONE_ICON[a.tone]
          return <li key={a.ask}><Icon size={22} weight="fill" className={a.tone} aria-hidden="true" /><div><h3>{a.ask}</h3><p>{a.say}</p></div><Tag tone={a.tone}>{TONES[a.tone]}</Tag></li>
        })}
      </ol>
    </Sheet>

    {months.length > 1 && (
      <Sheet title="Litres sold each month" note={f.slow ? `By the average day, ${Y.word(f.best.month)} was the best${f.among || ' month'} and ${Y.word(f.slow.month)} the slowest.` : undefined}>
        <Columns stacked height={260} label="Litres sold each month" rows={months.map(m => ({ label: m.label, title: monthName(m.month), sxp: Number(m.totals.total_sxp_litres), dxp: Number(m.totals.total_dxp_litres), note: [['Trading days', m.days], ['A day', litres(m.perDay)], ['Dealer margin', ghs(m.margin, 0)]] }))} />
      </Sheet>
    )}

    <Sheet title="Month by month" note="Open a month for its own report. Everything but litres is in GHS.">
      <Table heads={[['Month'], ['Trading days', 1], ['Litres', 1], ['Litres a day', 1], ['Total sales', 1], ['Dealer margin', 1], ['Expenses', 1], ['Left', 1], ['Banked', 1], ['On credit', 1]]}
        foot={['Total', f.days, G(t.total_litres), G(f.perDay), G(t.total_revenue), G(t.dealer_earnings), G(t.total_expenses), G(net), G(t.total_banked), G(t.total_credit)]}>
        {months.map(m => <tr key={m.month}>{month(m)}<N>{m.days}</N><N>{G(m.litres)}</N><N>{G(m.perDay)}</N><N>{G(m.totals.total_revenue)}</N><N>{G(m.margin)}</N><N>{G(m.spent)}</N><N><strong className={m.left < 0 ? 'is-loss' : ''}>{signed(m.left, 0).replace('+', '')}</strong></N><N>{G(m.totals.total_banked)}</N><N>{G(m.totals.total_credit)}</N></tr>)}
      </Table>
    </Sheet>

    <div className="cols">
      <Sheet title="Where the margin went" note="In GHS, over the whole period."><Fall steps={Y.yearFall(f)} /></Sheet>
      <Sheet title="How customers paid" note="In GHS, with each one’s share of sales.">{paid.length ? <Bars rows={paid.map(c => ({ label: c.label, value: c.amount }))} /> : <p>Nothing is entered in the sales book.</p>}</Sheet>
    </div>

    {versus && (
      <Sheet title={`Against ${versus.was}`} note={`${versus.span}, the ${versus.months.length === 1 ? 'only month' : `${versus.months.length} months`} both years have.`}>
        <Table heads={[[''], [f.year, 1], [versus.was, 1], ['Difference', 1], ['Change', 1], ['', 1]]}>
          {versus.rows.map(c => <tr key={c.key}><td><strong>{c.label}</strong></td><N><strong>{c.now}</strong></N><N>{c.before}</N><N>{c.difference}</N><td className="n"><span className={`change ${c.tone}`}>{c.change === null ? 'n/a' : `${signed(c.change, 1)}%`}</span></td><td><Lean value={c.change} tone={c.tone} most={most} /></td></tr>)}
        </Table>
      </Sheet>
    )}

    <div className="cols">
      <Sheet title="Fuel that is not explained" note="What the dips show against the meters and deliveries. Up to 0.5% of the litres sold is normal, and never less than 50 L a tank.">
        {f.checked.length ? (
          <Table heads={[['Month'], ['Difference', 1], ['Limit', 1], ['', 1]]} foot={['Total', `${signed(f.unexplained, 0)} L`, litres(f.allowed), '']}>
            {f.checked.map(m => <tr key={m.month}>{month(m)}<N><Variance value={m.stock_check.unexplained} unit=" L" /></N><N>{litres(m.stock_check.tolerance)}</N><td className="n"><Tag tone={m.stock_check.needs_review ? 'warn' : 'good'}>{m.stock_check.needs_review ? 'Look into' : 'Fine'}</Tag></td></tr>)}
          </Table>
        ) : <p>No tank dips are entered.</p>}
      </Sheet>
      <Sheet title="Who owes the station" note={`At the end of ${Y.word(f.last.month)}, in GHS.`}>
        {f.creditors.length ? (
          <Table heads={[['Creditor'], ['Bought', 1], ['Paid', 1], ['Owes', 1], ['Of limit', 1]]}>
            {f.creditors.map(c => <tr key={c.id}><td><strong>{c.name}</strong></td><N>{G(c.credit)}</N><N>{G(c.payments)}</N><N><strong>{c.closing === null ? 'n/a' : G(c.closing)}</strong></N><td className="n"><span className={c.used >= 80 ? 'is-loss' : ''}>{c.used === null ? 'no limit' : percent(c.used, 0)}</span></td></tr>)}
          </Table>
        ) : <p>Nobody bought on credit.</p>}
      </Sheet>
    </div>

    <Sheet title="Points to settle" note="Most urgent first.">
      {actions.length ? <ul className="answers">{actions.map((a, i) => <li key={i}><div><h3>{a.what}</h3><p>{a.why}</p></div><Tag tone={LEVEL[a.level][0]}>{LEVEL[a.level][1]}</Tag></li>)}</ul> : <p>Nothing is left open.</p>}
    </Sheet>
    <p className="made">Worked out from the monthly reports on {dayYear(f.prepared)}.</p>
  </div>)
}
