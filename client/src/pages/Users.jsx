import { useState } from 'react'
import { PencilSimple, Plus } from '@phosphor-icons/react'
import api, { errorText } from '../lib/api'
import { initials } from '../lib/format'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/Confirm'
import { useRole } from '../hooks/useRole'
import { useAuth } from '../context/AuthContext'
import { useData } from '../hooks/useData'
import { Load, Modal, Page, SelectField, Sheet, Tag, TextField } from '../components/ui'

const ROLE = { admin: 'Admin', manager: 'Manager', viewer: 'Attendant' }
const CAN = { admin: 'Everything, including resets, change history and blocking people', manager: 'All the books, reports and prices', viewer: 'Sees meter readings and shifts, changes nothing' }
const PASSWORD_HINT = 'At least 8 characters, with letters and numbers'

const Roles = ({ isAdmin, ...rest }) => (
  <SelectField label="Role" {...rest} hint={CAN[rest.value]}>{isAdmin && <option value="admin">Admin</option>}<option value="manager">Manager</option><option value="viewer">Attendant</option></SelectField>
)

function AddPerson({ isAdmin, onClose, onSaved }) {
  const { showToast } = useToast()
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'viewer' })
  const [busy, setBusy] = useState(false)
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v }))
  const save = async (e) => {
    e.preventDefault(); setBusy(true)
    try { await api.post('/users', form); showToast('success', 'Account created', `${form.name} can sign in now`); onSaved(); onClose() }
    catch (err) { showToast('error', 'The account was not created', errorText(err)); setBusy(false) }
  }
  return (
    <Modal title="Add a person" onClose={onClose}><form onSubmit={save}><div className="form">
      <TextField label="Full name" required maxLength={120} autoComplete="off" value={form.name} onChange={set('name')} /><TextField label="Email" type="email" required autoComplete="off" value={form.email} onChange={set('email')} />
      <TextField label="Password" type="password" required minLength={8} autoComplete="new-password" hint={PASSWORD_HINT} value={form.password} onChange={set('password')} /><Roles isAdmin={isAdmin} value={form.role} onChange={set('role')} />
    </div><button className="btn btn-primary" style={{ marginTop: 18 }} disabled={busy}>{busy ? 'Creating' : 'Create account'}</button></form></Modal>
  )
}

function EditPerson({ person, isAdmin, isSelf, onClose, onSaved }) {
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [form, setForm] = useState({ name: person.name, role: person.role })
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async (fn, done, failed) => {
    setBusy(true)
    try { await fn(); showToast('success', done, person.name); onSaved(); onClose() }
    catch (err) { showToast('error', failed, errorText(err)); setBusy(false) }
  }
  const block = async () => {
    const blocked = !person.blocked
    if (blocked && !await confirm({ title: `Block ${person.name}?`, body: 'They are signed out now and cannot sign in again until you allow it. Everything they recorded stays.', action: 'Block access' })) return
    run(() => api.put(`/users/${person.id}/access`, { blocked }), blocked ? 'Access blocked' : 'Access restored', 'Access was not changed')
  }
  const remove = async () => {
    if (!await confirm({ title: `Delete ${person.name}’s account?`, body: 'Only possible for someone who has never recorded anything. For anyone else, block their access. This cannot be undone.', action: 'Delete account' })) return
    run(() => api.delete(`/users/${person.id}`), 'Account deleted', 'The account was not deleted')
  }
  return (
    <Modal title={person.name} note={person.email} onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); run(() => api.put(`/users/${person.id}`, form), 'Details saved', 'The details were not saved') }}>
        <div className="form"><TextField label="Full name" required maxLength={120} value={form.name} onChange={v => setForm(f => ({ ...f, name: v }))} />
          <Roles isAdmin={isAdmin} disabled={isSelf} value={form.role} onChange={v => setForm(f => ({ ...f, role: v }))} /></div>
        <button className="btn btn-primary" style={{ marginTop: 16 }} disabled={busy}>Save details</button>
      </form>
      {isAdmin && !isSelf && (<>
        <form style={{ borderTop: '1px solid var(--line)', marginTop: 22, paddingTop: 18 }} onSubmit={e => { e.preventDefault(); run(() => api.put(`/users/${person.id}/password`, { password }), 'New password set', 'The password was not set') }}>
          <TextField label="Set a new password for them" type="password" minLength={8} autoComplete="new-password" hint={PASSWORD_HINT} value={password} onChange={setPassword} />
          <button className="btn" style={{ marginTop: 12 }} disabled={busy || password.length < 8}>Set password</button>
        </form>
        <div style={{ borderTop: '1px solid var(--line)', marginTop: 22, paddingTop: 18, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className={`btn ${person.blocked ? 'btn-primary' : ''}`} disabled={busy} onClick={block}>{person.blocked ? 'Allow access again' : 'Block access'}</button>
          <button className="btn btn-text is-danger" disabled={busy} onClick={remove}>Delete account</button>
        </div>
      </>)}
    </Modal>
  )
}

export default function Users() {
  const { isAdmin } = useRole()
  const { user: me } = useAuth()
  const [open, setOpen] = useState(null)
  const list = useData(() => api.get('/users').then(r => r.data))
  return (
    <Page title="People" lead="Everyone who can sign in, and what each of them can do." actions={<button className="btn btn-primary" onClick={() => setOpen({ add: true })}><Plus size={18} /> Add a person</button>}>
      <Sheet>
        <Load from={list}>
          {rows => (
            <div className="table-wrap"><table>
              <thead><tr><th>Name</th><th>Role</th><th>Last signed in</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{rows.map(u => (
                <tr key={u.id}><td><div style={{ display: 'flex', gap: 12, alignItems: 'center' }}><span className="avatar" aria-hidden="true" style={u.blocked ? { background: 'var(--line-strong)' } : undefined}>{initials(u.name)}</span><div><strong>{u.name}</strong>{u.id === me.id && ' (you)'} {u.blocked && <Tag tone="bad">Blocked</Tag>}<span className="sub">{u.email}</span></div></div></td>
                  <td>{ROLE[u.role]}</td><td className="d">{u.last_login ? new Date(u.last_login).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never'}</td>
                  <td>{(isAdmin || u.role !== 'admin') && <div className="row-actions"><button className="icon-btn" aria-label={`Edit ${u.name}`} onClick={() => setOpen({ person: u })}><PencilSimple size={18} /></button></div>}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Load>
      </Sheet>
      {open?.add && <AddPerson isAdmin={isAdmin} onClose={() => setOpen(null)} onSaved={list.reload} />}
      {open?.person && <EditPerson person={open.person} isAdmin={isAdmin} isSelf={open.person.id === me.id} onClose={() => setOpen(null)} onSaved={list.reload} />}
    </Page>
  )
}
