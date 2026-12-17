import { useEffect, useRef, useState } from 'react'
import { Eye, EyeSlash, Info, XCircle } from '@phosphor-icons/react'
import { useAuth } from '../context/AuthContext'
import { errorText } from '../lib/api'
import { TextField, Field } from '../components/ui'
import station from '../assets/station.webp'
import stationSmall from '../assets/station-sm.webp'

// The sky was cut out of the station photo, so these drift behind the real canopy.
const CLOUDS = [
  { '--w': '46%', '--t': '3%', '--o': .75, '--s': '150s', '--d': '-70s', '--rest': '90%' },
  { '--w': '30%', '--t': '20%', '--o': .55, '--s': '210s', '--d': '-150s', '--rest': '190%' },
  { '--w': '58%', '--t': '32%', '--o': .5, '--s': '260s', '--d': '-30s', '--rest': '20%' },
  { '--w': '24%', '--t': '9%', '--o': .6, '--s': '180s', '--d': '-130s', '--rest': '260%' },
]

export default function Login() {
  const { login, notice } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await login(email.trim(), password) // App sends each role to its own first page
    } catch (err) {
      if (alive.current) setError(errorText(err, 'Sign-in failed. Try again.'))
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  return (
    <div className="login">
      <div className="scene" aria-hidden="true" style={{ '--photo': `url(${station})` }}>
        {CLOUDS.map((c, i) => <i key={i} className="cloud" style={c} />)}
        <img className="station" src={station} srcSet={`${stationSmall} 760w, ${station} 1280w`} sizes="(max-width: 820px) 100vw, 62vw" alt="" fetchPriority="high" />
        <div className="glint" />
      </div>
      <main className="gate">
        <form onSubmit={submit}>
          <h1>Kuntunso GOIL</h1>
          <p>Sign in to the station books.</p>
          {notice && !error && <div className="notice" style={{ margin: 0 }}><Info size={20} weight="fill" /><p>{notice}</p></div>}
          <TextField label="Email" type="email" autoComplete="username" value={email} onChange={setEmail} required autoFocus />
          <Field label="Password">
            {p => (
              <span className="reveal">
                <input {...p} type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />
                <button type="button" className="icon-btn" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(s => !s)}>
                  {show ? <EyeSlash size={20} /> : <Eye size={20} />}
                </button>
              </span>
            )}
          </Field>
          {error && <div className="notice bad" role="alert" style={{ margin: 0 }}><XCircle size={20} weight="fill" /><p>{error}</p></div>}
          <button className={`btn btn-primary ${busy ? 'is-busy' : ''}`} disabled={busy}><span>{busy ? 'Signing in' : 'Sign in'}</span></button>
        </form>
      </main>
    </div>
  )
}
