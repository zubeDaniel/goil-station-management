import { useState } from 'react'
import { PencilSimple, Plus, Trash } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { dayYear, today } from '../lib/dates'
import { num } from '../lib/format'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/Confirm'
import { useRole } from '../hooks/useRole'
import { useData } from '../hooks/useData'
import { Empty, Load, Modal, NumberField, Page, Sheet, Tag, TextField, Toggle } from '../components/ui'

const blank = { certificate_name: '', issuing_authority: '', reference_number: '', issue_date: '', expiry_date: '', alert_days_before: '30' }
const daysLeft = (d) => Math.round((Date.parse(d) - Date.parse(today())) / 864e5)
const when = (n) => (n < 0 ? `${-n} day${n === -1 ? '' : 's'} ago` : n === 0 ? 'today' : n < 60 ? `in ${n} day${n === 1 ? '' : 's'}` : `in ${Math.round(n / 30.4)} months`)
const STATUS = { expired: ['bad', 'Expired'], warning: ['warn', 'Renew soon'], valid: ['good', 'Valid'], archived: ['', 'Put away'] }

// New certificates and renewals share this. A renewal keeps the record and moves the dates.
function Editor({ cert, onClose, onSaved }) {
  const { showToast } = useToast()
  const { isAdmin } = useRole()
  const [form, setForm] = useState(() => (cert ? { ...blank, ...Object.fromEntries(Object.keys(blank).map(k => [k, cert[k] === null || cert[k] === undefined ? '' : String(cert[k])])) } : blank))
  const [away, setAway] = useState(cert?.status === 'archived')
  const [busy, setBusy] = useState(false)
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v }))
  const backwards = form.issue_date && form.expiry_date && form.expiry_date < form.issue_date
  const save = async (e) => {
    e.preventDefault(); setBusy(true)
    const body = { ...form, alert_days_before: Math.max(1, Math.round(num(form.alert_days_before)) || 30), status: away ? 'archived' : 'valid' }
    try {
      if (cert) await api.put(`/compliance/${cert.id}`, body)
      else await api.post('/compliance', body)
      showToast('success', `Certificate ${cert ? 'updated' : 'added'}`, form.certificate_name); onSaved(); onClose()
    } catch (err) { showToast('error', 'The certificate was not saved', errorText(err)); setBusy(false) }
  }
  return (
    <Modal title={cert ? 'Renew or edit certificate' : 'Add a certificate'} onClose={onClose}>
      <form onSubmit={save}><div className="form">
        <TextField className="full" label="Certificate" required maxLength={160} value={form.certificate_name} onChange={set('certificate_name')} />
        <TextField label="Issued by" required maxLength={160} value={form.issuing_authority} onChange={set('issuing_authority')} /><TextField label="Reference number" maxLength={80} value={form.reference_number} onChange={set('reference_number')} />
        <TextField label="Issued on" type="date" required value={form.issue_date} onChange={set('issue_date')} /><TextField label="Expires on" type="date" required value={form.expiry_date} onChange={set('expiry_date')} error={backwards ? 'Before the issue date' : undefined} />
        <NumberField label="Warn me" unit="days before" step="1" value={form.alert_days_before} onChange={set('alert_days_before')} />
        {cert && isAdmin && <div className="field" style={{ alignSelf: 'end' }}><Toggle checked={away} onChange={setAway}>Put away, no longer needed</Toggle></div>}
      </div><button className="btn btn-primary" style={{ marginTop: 18 }} disabled={busy || backwards}>{busy ? 'Saving' : cert ? 'Save changes' : 'Add certificate'}</button></form>
    </Modal>
  )
}

export default function Compliance() {
  const { showToast } = useToast()
  const confirm = useConfirm()
  const { isAdmin } = useRole()
  const [open, setOpen] = useState(null)
  const list = useData(() => api.get('/compliance').then(r => r.data))
  const remove = async (c) => {
    if (!await confirm({ title: 'Delete this certificate?', body: `${c.certificate_name}, expires ${dayYear(c.expiry_date)}. You will get no more reminders about it.`, action: 'Delete certificate' })) return
    try { await api.delete(`/compliance/${c.id}`); showToast('success', 'Certificate deleted'); list.reload() }
    catch (err) { showToast('error', 'Could not delete the certificate', errorText(err)) }
  }
  return (
    <Page title="Certificates" lead="Licences and permits, soonest to expire first. The home page warns you ahead of time." actions={<button className="btn btn-primary" onClick={() => setOpen({})}><Plus size={18} /> Add a certificate</button>}>
      <Sheet>
        <Load from={list}>
          {rows => rows.length === 0 ? <Empty title="No certificates yet">Add each licence and permit with its expiry date to get reminders.</Empty> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Certificate</th><th>Expires</th><th>Status</th><th>Issued by</th><th>Reference</th><th>Issued</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{[...rows].sort((a, b) => (a.status === 'archived') - (b.status === 'archived') || a.expiry_date.localeCompare(b.expiry_date)).map(c => {
                const [tone, label] = STATUS[c.status] || ['', c.status]
                return (
                  <tr key={c.id}><td><strong>{c.certificate_name}</strong></td><td className="d">{dayYear(c.expiry_date)}{c.status !== 'archived' && <span className="sub">{when(daysLeft(c.expiry_date))}</span>}</td><td><Tag tone={tone}>{label}</Tag></td><td>{c.issuing_authority}</td><td>{c.reference_number}</td><td className="d">{dayYear(c.issue_date)}</td>
                    <td><div className="row-actions"><button className="icon-btn" aria-label={`Renew or edit ${c.certificate_name}`} onClick={() => setOpen({ cert: c })}><PencilSimple size={18} /></button>{isAdmin && <button className="icon-btn is-danger" aria-label={`Delete ${c.certificate_name}`} onClick={() => remove(c)}><Trash size={18} /></button>}</div></td></tr>
                )
              })}</tbody>
            </table></div>
          )}
        </Load>
      </Sheet>
      {open && <Editor cert={open.cert} onClose={() => setOpen(null)} onSaved={list.reload} />}
    </Page>
  )
}
