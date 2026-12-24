import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Bank, CalendarCheck, Certificate, ChartBar, ClockCounterClockwise, Cylinder, DotsThree, FileXls, GasPump, Gauge, House, Key,
  MagnifyingGlass, Receipt, SignOut, Sparkle, SlidersHorizontal, Tag, Truck, UserGear, UsersThree, Wallet,
} from '@phosphor-icons/react'
import { useAuth } from '../context/AuthContext'
import api, { errorText } from '../lib/api'
import { initials } from '../lib/format'
import { motionOK, setMotion, useDirection, useMarker } from '../lib/motion'
import { Modal, TextField } from './ui'
import { useToast } from './Toast'

const STAFF = ['admin', 'manager']
const ALL = ['admin', 'manager', 'viewer']
// Grouped by when the work happens, in the order it is done each morning.
const NAV = [
  { title: 'Every morning', items: [
    { path: '/', label: 'Home', icon: House, roles: STAFF, words: 'dashboard overview' },
    { path: '/meter', label: 'Meter book', icon: Gauge, roles: ALL, words: 'pump readings litres rtt' },
    { path: '/tank-stock', label: 'Tank stock', icon: Cylinder, roles: STAFF, words: 'dip closing variance' },
    { path: '/creditors', label: 'Creditors', icon: UsersThree, roles: STAFF, words: 'credit sales payments statement merka' },
    { path: '/sales', label: 'Sales book', icon: Receipt, roles: STAFF, words: 'cash momo coupons gocard lubricant' },
    { path: '/banking', label: 'Banking', icon: Bank, roles: STAFF, words: 'deposits nib umb slips' },
  ] },
  { title: 'As it happens', items: [
    { path: '/deliveries', label: 'Deliveries', icon: Truck, roles: STAFF, words: 'tanker waybill bol shortage' },
    { path: '/expenses', label: 'Expenses', icon: Wallet, roles: STAFF, words: 'costs salaries receipts' },
    { path: '/shifts', label: 'Shifts', icon: CalendarCheck, roles: ALL, words: 'attendants rota' },
  ] },
  { title: 'Looking back', items: [
    { path: '/reports', label: 'Reports', icon: ChartBar, roles: STAFF, words: 'monthly annual year pdf profit' },
    { path: '/compliance', label: 'Certificates', icon: Certificate, roles: STAFF, words: 'compliance licence expiry' },
    { path: '/audit', label: 'Change history', icon: ClockCounterClockwise, roles: ['admin'], words: 'audit log who changed' },
  ] },
  { title: 'Set up', items: [
    { path: '/prices', label: 'Prices', icon: Tag, roles: STAFF, words: 'fuel price npa margin' },
    { path: '/users', label: 'People', icon: UserGear, roles: STAFF, words: 'users accounts access password' },
    { path: '/import', label: 'Import', icon: FileXls, roles: STAFF, words: 'excel spreadsheet' },
    { path: '/setup', label: 'Station', icon: SlidersHorizontal, roles: STAFF, words: 'setup wizard attendants reset' },
  ] },
]
const TABS = ['/', '/meter', '/tank-stock', '/sales']
const ROLE = { admin: 'Admin', manager: 'Manager', viewer: 'Attendant' }

function GoTo({ items, onClose }) {
  const [text, setText] = useState('')
  const [at, setAt] = useState(0)
  const navigate = useNavigate()
  const found = useMemo(() => {
    const q = text.trim().toLowerCase()
    return items.filter(i => !q || `${i.label} ${i.words}`.toLowerCase().includes(q))
  }, [items, text])
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt(a => Math.min(a + 1, found.length - 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setAt(a => Math.max(a - 1, 0)) }
    if (e.key === 'Enter' && found[at]) { navigate(found[at].path); onClose() }
  }
  return (
    <Modal title="Go to" onClose={onClose}>
      <div className="goto">
        <input autoFocus role="combobox" aria-expanded="true" aria-controls="goto-list" aria-label="Find a screen" aria-activedescendant={found[at] ? `goto-${at}` : undefined}
          placeholder="Type a screen or a task, such as dip or slips" value={text} onChange={e => { setText(e.target.value); setAt(0) }} onKeyDown={onKey} />
        <ul id="goto-list" role="listbox">
          {found.map(({ path, label, icon: Icon }, i) => (
            <li key={path} id={`goto-${i}`} role="option" aria-selected={i === at} onMouseMove={() => setAt(i)}>
              <Link to={path} onClick={onClose} tabIndex={-1}><Icon size={20} />{label}</Link>
            </li>
          ))}
        </ul>
        {found.length === 0 && <p style={{ padding: 10 }}>No screen matches “{text}”.</p>}
      </div>
    </Modal>
  )
}

function ChangePassword({ onClose }) {
  const { showToast } = useToast()
  const [form, setForm] = useState({ current: '', next: '', again: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (v) => setForm(f => ({ ...f, [k]: v }))
  const save = async (e) => {
    e.preventDefault()
    if (form.next !== form.again) { setError('The two new passwords are not the same.'); return }
    setBusy(true); setError('')
    try {
      await api.post('/auth/password', { current_password: form.current, new_password: form.next })
      showToast('success', 'Password changed')
      onClose()
    } catch (err) { setError(errorText(err)); setBusy(false) }
  }
  return (
    <Modal title="Change password" size="sm" onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <TextField label="Current password" type="password" autoComplete="current-password" required value={form.current} onChange={set('current')} />
        <TextField label="New password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters, with letters and numbers" value={form.next} onChange={set('next')} />
        <TextField label="New password again" type="password" autoComplete="new-password" required value={form.again} onChange={set('again')} error={error} />
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Changing' : 'Change password'}</button>
      </form>
    </Modal>
  )
}

export default function Layout() {
  const { user, logout } = useAuth()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(null) // 'goto' | 'menu' | 'password'
  const main = useRef(null)
  const menuRef = useRef(null)
  const groups = NAV.map(g => ({ ...g, items: g.items.filter(i => i.roles.includes(user.role)) })).filter(g => g.items.length)
  const items = groups.flatMap(g => g.items)
  const here = items.find(i => i.path === pathname)
  const close = useCallback(() => setOpen(null), [])
  const [moving, setMoving] = useState(motionOK)
  const way = useDirection(items.findIndex(i => i.path === pathname))
  const navMark = useMarker(pathname), tabMark = useMarker(pathname)

  useEffect(() => {
    main.current?.scrollTo(0, 0)
    document.title = here ? `${here.label}, Kuntunso GOIL` : 'Kuntunso GOIL station'
  }, [pathname, here])

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(o => (o === 'goto' ? null : 'goto')) }
      if (e.key === 'Escape') setOpen(o => (o === 'menu' ? null : o))
    }
    const onDown = (e) => { if (!menuRef.current?.contains(e.target)) setOpen(o => (o === 'menu' ? null : o)) }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown) }
  }, [])

  const tabs = TABS.map(p => items.find(i => i.path === p)).filter(Boolean)
  const short = items.length <= 3
  return (
    <div className="shell">
      <header className="canopy">
        <GasPump size={24} weight="fill" aria-hidden="true" />
        <Link className="brand" to={user.role === 'viewer' ? '/meter' : '/'}>Kuntunso GOIL</Link>
        <div className="canopy-right">
          <button className="canopy-btn" onClick={() => setOpen('goto')} aria-label="Go to a screen">
            <MagnifyingGlass size={18} weight="bold" /><span className="wide">Go to</span><kbd className="wide">Ctrl K</kbd>
          </button>
          <div ref={menuRef}>
            <button className="canopy-btn who" aria-expanded={open === 'menu'} aria-haspopup="true" aria-label={`Account: ${user.name}`} onClick={() => setOpen(o => (o === 'menu' ? null : 'menu'))}>
              <span className="wide">{user.name}</span><span className="avatar" aria-hidden="true">{initials(user.name)}</span>
            </button>
            {open === 'menu' && (
              <div className="menu">
                <div><strong>{user.name}</strong><p>{ROLE[user.role]}</p></div>
                <button onClick={() => setOpen('password')}><Key size={18} /> Change password</button>
                <button role="switch" aria-checked={moving} onClick={() => { setMotion(!moving); setMoving(!moving) }}><Sparkle size={18} /> Motion <b>{moving ? 'On' : 'Off'}</b></button>
                <button onClick={() => logout()}><SignOut size={18} /> Sign out</button>
              </div>
            )}
          </div>
        </div>
      </header>

      <nav className="nav" aria-label="Screens">
        <span className="marker" ref={navMark} aria-hidden="true" />
        {groups.map(g => (
          <div key={g.title}>
            <h2>{g.title}</h2>
            {g.items.map(({ path, label, icon: Icon }) => (
              <NavLink key={path} to={path} end>{({ isActive }) => <><Icon size={19} weight={isActive ? 'fill' : 'regular'} aria-hidden="true" />{label}</>}</NavLink>
            ))}
          </div>
        ))}
      </nav>

      <main className="main" ref={main} id="main" style={{ '--way': way }}><Outlet /></main>

      <nav className={`tabbar ${short ? 'is-short' : ''}`} aria-label="Main screens">
        <span className="marker" ref={tabMark} aria-hidden="true" />
        {(short ? items : tabs).map(({ path, label, icon: Icon }) => (
          <NavLink key={path} to={path} end>{({ isActive }) => <><Icon size={22} weight={isActive ? 'fill' : 'regular'} aria-hidden="true" />{label}</>}</NavLink>
        ))}
        {!short && <button onClick={() => setOpen('goto')}><DotsThree size={22} weight="bold" aria-hidden="true" />More</button>}
      </nav>

      {open === 'goto' && <GoTo items={items} onClose={close} />}
      {open === 'password' && <ChangePassword onClose={close} />}
    </div>
  )
}
