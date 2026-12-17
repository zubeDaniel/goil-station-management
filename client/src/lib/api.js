import axios from 'axios'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'

// ── Session storage ─────────────────────────────────────────
// Storage can be blocked (private windows), so every touch is guarded.
const KEYS = { token: 'goil_token', refresh: 'goil_refresh', user: 'goil_user', seen: 'goil_seen' }
const read = (k) => { try { return localStorage.getItem(k) } catch { return null } }
const write = (k, v) => {
  try {
    if (v === null) localStorage.removeItem(k)
    else localStorage.setItem(k, v)
  } catch { /* storage is blocked; the session lasts until the page closes */ }
}

export const session = {
  token: () => read(KEYS.token),
  user: () => { try { return JSON.parse(read(KEYS.user)) } catch { return null } },
  save({ token, refresh_token, user }) {
    write(KEYS.token, token)
    if (refresh_token) write(KEYS.refresh, refresh_token)
    write(KEYS.user, JSON.stringify(user))
  },
  clear() { Object.values(KEYS).forEach(k => write(k, null)) },
  touch: () => write(KEYS.seen, String(Date.now())),
  lastSeen: () => parseInt(read(KEYS.seen), 10) || 0,
}

export const SIGNED_OUT = 'goil:signed-out'

const api = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
  // axios waits forever by default; on a half-dead connection a request would
  // hang with no error and no feedback.
  timeout: 20000,
})

api.interceptors.request.use((config) => {
  const token = session.token()
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

// ── Renewing an expired session ─────────────────────────────
// Access tokens last an hour. A 401 is answered by swapping the refresh token
// for a new session and repeating the request, so an entry someone has spent ten
// minutes typing is not thrown away by a redirect. One renewal at a time, across
// tabs too: a refresh token can only be used once.
let renewing = null
const renew = (failedToken) => {
  if (renewing) return renewing
  const work = async () => {
    const now = session.token()
    if (now && now !== failedToken) return now // another tab already renewed it
    const refresh_token = read(KEYS.refresh)
    if (!refresh_token) throw new Error('no refresh token')
    const { data } = await axios.post(`${API_URL}/auth/refresh`, { refresh_token }, { timeout: 15000 })
    session.save(data)
    return data.token
  }
  const job = navigator.locks ? navigator.locks.request('goil-renew', work) : work()
  renewing = Promise.resolve(job).finally(() => { renewing = null })
  return renewing
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { config, response } = error
    // A wrong password is also a 401. It belongs to the login form, not here.
    if (response?.status !== 401 || !config || config.url?.startsWith('/auth/login')) return Promise.reject(error)
    if (!config._retried) {
      const failed = String(config.headers?.Authorization || '').replace('Bearer ', '')
      let token = null
      try {
        token = await renew(failed)
      } catch (e) {
        // The server being unreachable doesn't mean the session is over.
        if (e.isAxiosError && (!e.response || e.response.status >= 500)) return Promise.reject(e)
      }
      if (token) {
        config._retried = true
        return api(config)
      }
    }
    session.clear()
    window.dispatchEvent(new Event(SIGNED_OUT))
    return Promise.reject(error)
  }
)

export const errorText = (err, fallback = 'Something went wrong. Try again.') => {
  if (err?.response?.data?.error) return err.response.data.error
  if (err?.code === 'ECONNABORTED') return 'The server took too long to answer. Check your connection and try again.'
  if (err?.isAxiosError && !err.response) return 'The server could not be reached. Check your connection and try again.'
  return err?.message || fallback
}

export default api
