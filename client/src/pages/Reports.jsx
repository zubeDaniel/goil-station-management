import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { DownloadSimple } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { monthName } from '../lib/dates'
import { SECTIONS } from '../lib/report'
import { PART_COLOR } from '../lib/reportDetail'
import { useToast } from '../components/Toast'
import { useData } from '../hooks/useData'
import { useMonth } from '../hooks/useEntry'
import { Empty, Load, MonthPicker, Page, Sheet } from '../components/ui'
import ReportPart from '../components/ReportParts'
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

export default function Reports() {
  const { showToast } = useToast()
  const [month, setMonth] = useMonth()
  const [part, linkTo] = usePart()
  const [saving, setSaving] = useState(false)
  const report = useData(() => api.get(`/reports/${month}`).then(r => r.data), month)
  const ready = report.data?.month === month ? report.data : null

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
        {r => (r.has_data ? (<div className={`report is-${part}`} style={{ '--part': PART_COLOR[part][0], '--part-wash': PART_COLOR[part][1] }}>
          <nav className="report-tabs" ref={parts} aria-label="Parts of the report">
            {SECTIONS.map(s => <Link key={s.key} to={linkTo(s.key)} style={{ '--tab': PART_COLOR[s.key][0] }} aria-current={s.key === part ? 'page' : undefined}>{s.title}</Link>)}
          </nav>
          <ReportPart part={part} r={r} linkTo={linkTo} />
        </div>) : <Sheet><Empty title={`Nothing was entered for ${monthName(month)}`}>Pick another month, or start with the meter book.</Empty></Sheet>)}
      </Load>
    </Page>
  )
}
