import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CaretLeft, CaretRight, DownloadSimple } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { monthName } from '../lib/dates'
import { SECTIONS } from '../lib/report'
import { PART_COLOR } from '../lib/reportDetail'
import { saveReport } from '../lib/saveReport'
import { yearFigures } from '../lib/yearStory'
import { useToast } from '../components/Toast'
import { useData } from '../hooks/useData'
import { useMonth, useYear } from '../hooks/useEntry'
import { Empty, Load, MonthPicker, Page, Sheet } from '../components/ui'
import ReportPart from '../components/ReportParts'
import YearReport from '../components/YearReport'
import '../report.css'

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
  return [SECTIONS.some(s => s.key === asked) ? asked : 'summary', linkTo]
}

// Saves one PDF at a time and says which one is being made.
function useSaving(data) {
  const { showToast } = useToast()
  const [saving, setSaving] = useState('')
  const save = async (kind) => {
    setSaving(kind)
    try { showToast('success', 'PDF saved', await saveReport(kind, data)) }
    catch (err) { showToast('error', 'The PDF could not be made', errorText(err)) }
    finally { setSaving('') }
  }
  return ({ kind, label, main }) => (
    <button className={`btn ${main ? 'btn-primary' : ''}`} onClick={() => save(kind)} disabled={!data || !!saving}><DownloadSimple size={18} /> {saving === kind ? 'Making the PDF' : label}</button>
  )
}

const Which = ({ annual }) => (
  <nav className="seg" aria-label="Kind of report">
    <Link to="?" aria-current={annual ? undefined : 'page'}>Monthly</Link>
    <Link to="?view=annual" aria-current={annual ? 'page' : undefined}>Annual</Link>
  </nav>
)

function Monthly() {
  const [month, setMonth] = useMonth()
  const [part, linkTo] = usePart()
  const report = useData(() => api.get(`/reports/${month}`).then(r => r.data), month)
  const ready = report.data?.month === month ? report.data : null
  const save = useSaving(ready?.has_data ? ready : null)

  // On a phone the row of parts scrolls sideways: keep the open one in view.
  const parts = useRef(null)
  useEffect(() => {
    const open = parts.current?.querySelector('[aria-current]')
    if (open) parts.current.scrollLeft = open.offsetLeft - parts.current.offsetLeft - 60
  }, [part, ready])

  return (
    <Page title="Monthly report" lead="One month of the station’s books, added up and checked."
      actions={<><Which /><MonthPicker value={month} onChange={setMonth} />{save({ kind: 'summary', label: '2-page summary' })}{save({ kind: 'detailed', label: 'Detailed report', main: true })}</>}>
      <Load from={{ ...report, data: ready }} rows={6}>
        {r => (r.has_data ? (<div className={`report is-${part}`} style={{ '--part': PART_COLOR[part][0], '--part-wash': PART_COLOR[part][1] }}>
          <nav className="report-tabs" ref={parts} aria-label="Parts of the report">
            {SECTIONS.map(s => <Link key={s.key} to={linkTo(s.key)} aria-current={s.key === part ? 'page' : undefined}>{s.title}</Link>)}
          </nav>
          <ReportPart part={part} r={r} linkTo={linkTo} />
        </div>) : <Sheet><Empty title={`Nothing was entered for ${monthName(month)}`}>Pick another month, or start with the meter book.</Empty></Sheet>)}
      </Load>
    </Page>
  )
}

function Annual() {
  const [year, setYear, now] = useYear()
  // Twelve monthly reports are worked out for this, so it may take longer than other pages.
  const report = useData(() => api.get(`/reports/year/${year}`, { timeout: 90000 }).then(r => r.data), `year-${year}`)
  const ready = String(report.data?.year) === year ? report.data : null
  const f = ready && yearFigures(ready)
  const save = useSaving(f && !f.empty ? ready : null)
  return (
    <Page title="Annual report" lead="The year’s monthly reports, added together and set against the year before."
      actions={<><Which annual />
        <div className="month-picker is-year">
          <button className="icon-btn" aria-label="Previous year" disabled={year <= '2000'} onClick={() => setYear(String(year - 1))}><CaretLeft size={18} /></button>
          <span aria-live="polite">{year}</span>
          <button className="icon-btn" aria-label="Next year" disabled={year >= now} onClick={() => setYear(String(Number(year) + 1))}><CaretRight size={18} /></button>
        </div>
        {save({ kind: 'annual', label: 'Annual report', main: true })}</>}>
      <Load from={{ ...report, data: f }} rows={6}>
        {x => (x.empty ? <Sheet><Empty title={`Nothing was entered for ${year}`}>Pick another year, or start with the meter book.</Empty></Sheet> : <YearReport f={x} />)}
      </Load>
    </Page>
  )
}

export default function Reports() {
  const [params] = useSearchParams()
  return params.get('view') === 'annual' ? <Annual /> : <Monthly />
}
