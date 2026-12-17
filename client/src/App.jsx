import { Component, lazy, Suspense } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import Login from './pages/Login'
import Layout from './components/Layout'
import { Loading } from './components/ui'

// Each screen is fetched when it is first opened, so a phone on mobile data
// doesn't download the report and import screens just to enter a meter reading.
const pages = {
  Dashboard: lazy(() => import('./pages/Dashboard')),
  MeterBook: lazy(() => import('./pages/MeterBook')),
  TankStock: lazy(() => import('./pages/TankStock')),
  Deliveries: lazy(() => import('./pages/Deliveries')),
  Creditors: lazy(() => import('./pages/Creditors')),
  SalesBook: lazy(() => import('./pages/SalesBook')),
  Banking: lazy(() => import('./pages/Banking')),
  Expenses: lazy(() => import('./pages/Expenses')),
  Compliance: lazy(() => import('./pages/Compliance')),
  Shifts: lazy(() => import('./pages/Shifts')),
  Reports: lazy(() => import('./pages/Reports')),
  PriceSettings: lazy(() => import('./pages/PriceSettings')),
  Users: lazy(() => import('./pages/Users')),
  ImportData: lazy(() => import('./pages/ImportData')),
  StationSetup: lazy(() => import('./pages/StationSetup')),
  AuditLog: lazy(() => import('./pages/AuditLog')),
}

const STAFF = ['admin', 'manager']
const EVERYONE = ['admin', 'manager', 'viewer']
const ROUTES = [
  ['', 'Dashboard', STAFF], ['meter', 'MeterBook', EVERYONE], ['tank-stock', 'TankStock', STAFF], ['deliveries', 'Deliveries', STAFF],
  ['creditors', 'Creditors', STAFF], ['sales', 'SalesBook', STAFF], ['banking', 'Banking', STAFF], ['expenses', 'Expenses', STAFF],
  ['compliance', 'Compliance', STAFF], ['shifts', 'Shifts', EVERYONE], ['reports', 'Reports', STAFF], ['prices', 'PriceSettings', STAFF],
  ['users', 'Users', STAFF], ['import', 'ImportData', STAFF], ['setup', 'StationSetup', STAFF], ['audit', 'AuditLog', ['admin']],
]
const homeFor = (user) => (user?.role === 'viewer' ? '/meter' : '/')

// One broken screen used to blank the whole app.
class Boundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error) { console.error(error) }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="state" role="alert">
        <h2>This screen stopped working</h2>
        <p>Nothing you saved is affected. Reload the page to carry on.</p>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload the page</button>
      </div>
    )
  }
}

function Screen({ name, roles }) {
  const { user } = useAuth()
  const { pathname } = useLocation()
  if (!roles.includes(user?.role)) return <Navigate to={homeFor(user)} replace />
  const Page = pages[name]
  return <Boundary key={pathname}><Suspense fallback={<Loading />}><Page /></Suspense></Boundary>
}

export default function App() {
  const { user } = useAuth()
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to={homeFor(user)} replace /> : <Login />} />
      <Route path="/" element={user ? <Layout /> : <Navigate to="/login" replace />}>
        {ROUTES.map(([path, name, roles]) => (
          <Route key={name} {...(path ? { path } : { index: true })} element={<Screen name={name} roles={roles} />} />
        ))}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
