import { useRef, useState } from 'react'
import { FileXls, Info } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { importSheet, loadXlsx, typeOf, TYPES } from '../lib/importSheets'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/Confirm'
import { useData } from '../hooks/useData'
import { Empty, Load, Page, SelectField, Sheet, Tag } from '../components/ui'

const MAX_MB = 15
const STATUS = { success: ['good', 'All saved'], partial: ['warn', 'Some skipped'], failed: ['bad', 'Nothing saved'] }

export default function ImportData() {
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [book, setBook] = useState(null) // { file, workbook, XLSX }
  const [plan, setPlan] = useState({})   // sheet name -> type, '' to leave it out
  const [peek, setPeek] = useState('')
  const [creditor, setCreditor] = useState('')
  const [progress, setProgress] = useState(null)
  const [results, setResults] = useState(null)
  const [over, setOver] = useState(false)
  const stop = useRef(false)
  const log = useData(() => api.get('/import/log').then(r => r.data))
  const people = useData(() => api.get('/creditors').then(r => r.data.filter(c => c.is_active !== false)))
  const creditors = people.data || []
  const owner = creditor || creditors[0]?.id || ''

  const open = async (file) => {
    if (!file) return
    if (!/\.(xlsx|xls)$/i.test(file.name)) { showToast('error', 'That is not an Excel file', 'Choose a file ending in .xlsx or .xls.'); return }
    if (file.size > MAX_MB * 1048576) { showToast('error', 'That file is too large', `The limit is ${MAX_MB} MB.`); return }
    setResults(null)
    try {
      const XLSX = await loadXlsx()
      const workbook = XLSX.read(await file.arrayBuffer())
      setBook({ file, workbook, XLSX })
      setPlan(Object.fromEntries(workbook.SheetNames.map(s => [s, typeOf(s)])))
      setPeek(workbook.SheetNames[0])
    } catch (err) { showToast('error', 'The file could not be opened', err.message) }
  }

  const jobs = book ? TYPES.flatMap(t => book.workbook.SheetNames.filter(s => plan[s] === t.key).map(s => ({ sheet: s, type: t }))) : []
  const run = async () => {
    if (!await confirm({ title: `Import ${jobs.length} sheet${jobs.length === 1 ? '' : 's'}?`, body: 'Each row is saved as if you had typed it in. Days that are already in the books are left as they are and listed afterwards.', action: 'Start import', safe: true })) return
    stop.current = false
    setResults(null)
    const done = []
    for (const { sheet, type } of jobs) {
      const res = await importSheet(book.XLSX, book.workbook, sheet, type.key, { creditors, defaultCreditor: owner, cancelled: () => stop.current, onProgress: (at, of) => setProgress({ label: type.label, at, of }) })
      done.push({ sheet, label: type.label, ...res })
      if (stop.current) break
    }
    setProgress(null)
    setResults(done)
    const imported = done.reduce((s, r) => s + r.imported, 0), skipped = done.reduce((s, r) => s + r.skipped, 0)
    showToast(imported ? 'success' : 'warning', imported ? 'Import finished' : 'Nothing was imported', `${imported} saved, ${skipped} skipped`)
    try { await api.post('/import/execute', { filename: book.file.name, import_type: 'historical', rows_imported: imported, rows_skipped: skipped, warnings: done.flatMap(r => r.warnings).slice(0, 50) }); log.reload() }
    catch (err) { showToast('warning', 'The rows were saved, but this import is not in the list below', errorText(err)) }
  }
  const sample = book && peek ? book.XLSX.utils.sheet_to_json(book.workbook.Sheets[peek], { header: 1, defval: '', raw: false }).slice(0, 6) : []

  return (
    <Page title="Import" lead="Bring older records in from an Excel workbook, one sheet for each book.">
      <Sheet>
        <label className={`drop ${over ? 'over' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); if (!progress) open(e.dataTransfer.files[0]) }}>
          <FileXls size={40} color="var(--green)" aria-hidden="true" />
          <strong>{book ? book.file.name : 'Choose an Excel workbook or drop it here'}</strong>
          <p>{book ? `${book.workbook.SheetNames.length} sheets. Choose another file to replace it.` : `.xlsx or .xls, up to ${MAX_MB} MB`}</p>
          <input type="file" accept=".xlsx,.xls" disabled={!!progress} onChange={e => { open(e.target.files[0]); e.target.value = '' }} />
        </label>
        {!book && <div className="notice" style={{ margin: '16px 0 0' }}><Info size={20} weight="fill" /><p>Every sheet needs a Date column, with the day first (31/12/2026). Fuel prices for those dates must be on the Prices screen already, or the sales can’t be valued.</p></div>}
      </Sheet>
      {book && (<>
        <div className="cols">
          <Sheet title="What each sheet holds" note="Recognised sheets are matched for you. They go in the right order by themselves.">
            <div className="stack">
              {book.workbook.SheetNames.map(s => (
                <SelectField key={s} label={s} value={plan[s]} disabled={!!progress} onChange={v => setPlan(p => ({ ...p, [s]: v }))}><option value="">Leave out</option>{TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}</SelectField>
              ))}
              {jobs.some(j => j.type.key === 'creditors') && (creditors.length
                ? <SelectField label="Credit sales belong to" value={owner} onChange={setCreditor} hint="Used for rows with no Creditor column">{creditors.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</SelectField>
                : <div className="notice warn" style={{ margin: 0 }}><Info size={20} weight="fill" /><p>Add the company under Creditors before importing credit sales.</p></div>)}
              {progress ? (
                <div><strong>{progress.label}, row {progress.at + 1} of {progress.of}</strong><div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={progress.of} aria-valuenow={progress.at}><i style={{ width: `${(progress.at / (progress.of || 1)) * 100}%`, background: 'var(--orange)' }} /></div><button className="btn btn-sm" onClick={() => { stop.current = true }}>Stop here</button></div>
              ) : <button className="btn btn-primary" disabled={!jobs.length} onClick={run}>Import {jobs.length} sheet{jobs.length === 1 ? '' : 's'}</button>}
            </div>
          </Sheet>
          <Sheet title="First rows" aside={<select aria-label="Sheet to look at" style={{ width: 180 }} value={peek} onChange={e => setPeek(e.target.value)}>{book.workbook.SheetNames.map(s => <option key={s}>{s}</option>)}</select>}>
            {sample.length < 2 ? <Empty title="This sheet is empty" /> : (
              <div className="table-wrap"><table><thead><tr>{sample[0].map((h, i) => <th key={i}>{String(h)}</th>)}</tr></thead><tbody>{sample.slice(1).map((r, i) => <tr key={i}>{sample[0].map((_, j) => <td key={j} className="d">{String(r[j] ?? '')}</td>)}</tr>)}</tbody></table></div>
            )}
          </Sheet>
        </div>
        {results && (
          <Sheet title="Result">
            {results.map(r => (
              <div key={r.sheet} className="pump-entry"><h3>{r.label}: {r.imported} saved, {r.skipped} skipped</h3>
                {r.warnings.length > 0 && <details><summary>Why rows were skipped</summary><ul className="stack" style={{ marginTop: 8 }}>{r.warnings.slice(0, 100).map((w, i) => <li key={i} className="sub" style={{ margin: '4px 0 0' }}>{w}</li>)}</ul></details>}</div>
            ))}
          </Sheet>
        )}
      </>)}
      <Sheet title="Past imports">
        <Load from={log} rows={2}>
          {rows => rows.length === 0 ? <Empty title="No imports yet" /> : (
            <div className="table-wrap"><table><thead><tr><th>When</th><th>File</th><th>By</th><th>Result</th><th className="n">Saved</th><th className="n">Skipped</th></tr></thead><tbody>{rows.slice(0, 20).map(r => (
              <tr key={r.id}><td className="d">{new Date(r.imported_at || r.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td><td>{r.filename}</td><td>{r.users?.name}</td><td><Tag tone={STATUS[r.status]?.[0]}>{STATUS[r.status]?.[1] || r.status}</Tag></td><td className="n">{r.rows_imported}</td><td className="n">{r.rows_skipped}</td></tr>
            ))}</tbody></table></div>
          )}
        </Load>
      </Sheet>
    </Page>
  )
}
