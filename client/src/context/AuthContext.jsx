import { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react'
import api, { session, SIGNED_OUT } from '../lib/api'

const AuthContext = createContext(null)

// Accounts are used on shared phones. An hour with nobody touching the app ends
// the session: the same length a session used to last whether in use or not.
const IDLE_MS = 60 * 60 * 1000

const restore = () => {
  if (!session.token()) return null
  const seen = session.lastSeen()
  if (seen && Date.now() - seen > IDLE_MS) { session.clear(); return null }
  return session.user()
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(restore)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const ended = () => { setNotice('Your session ended. Sign in to carry on.'); setUser(null) }
    // Signing out in one tab signs out the others.
    const other = (e) => { if (e.key === 'goil_token' && !e.newValue) setUser(null) }
    window.addEventListener(SIGNED_OUT, ended)
    window.addEventListener('storage', other)
    return () => { window.removeEventListener(SIGNED_OUT, ended); window.removeEventListener('storage', other) }
  }, [])

  const login = useCallback(async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password })
    session.save(data)
    session.touch()
    setNotice('')
    setUser(data.user)
    return data.user
  }, [])

  const logout = useCallback(async (message = '') => {
    // Sign-out should feel instant even on a bad connection, so the server gets
    // four seconds to revoke the session before this device forgets it anyway.
    try { await api.post('/auth/logout', {}, { timeout: 4000 }) } catch { /* signed out here regardless */ }
    session.clear()
    setNotice(message)
    setUser(null)
  }, [])

  useEffect(() => {
    if (!user) return undefined
    let last = 0
    const active = () => { if (Date.now() - last > 15000) { last = Date.now(); session.touch() } }
    active()
    const check = () => {
      const seen = session.lastSeen()
      if (seen && Date.now() - seen > IDLE_MS) logout('You were signed out after an hour without activity.')
    }
    const events = ['pointerdown', 'keydown', 'scroll']
    events.forEach(e => window.addEventListener(e, active, { passive: true, capture: true }))
    const onShow = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onShow)
    const id = setInterval(check, 30000)
    return () => {
      events.forEach(e => window.removeEventListener(e, active, { capture: true }))
      document.removeEventListener('visibilitychange', onShow)
      clearInterval(id)
    }
  }, [user, logout])

  const value = useMemo(() => ({ user, login, logout, notice }), [user, login, logout, notice])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext)
}
