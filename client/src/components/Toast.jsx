import { useState, createContext, useContext, useCallback, useRef, useMemo } from 'react'
import { CheckCircle, Info, WarningCircle, X, XCircle } from '@phosphor-icons/react'

const ToastContext = createContext(null)
const ICONS = { success: CheckCircle, error: XCircle, warning: WarningCircle, info: Info }

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const nextId = useRef(0)
  // Marked first so it can be seen to leave, then taken away.
  const drop = useCallback((id) => {
    setToasts(prev => prev.map(t => (t.id === id ? { ...t, leaving: true } : t)))
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 190)
  }, [])

  const showToast = useCallback((type, title, message) => {
    const id = ++nextId.current
    setToasts(prev => [...prev.slice(-2), { id, type, title, message }])
    // Errors explain what to fix, so they stay long enough to read twice.
    setTimeout(() => drop(id), type === 'error' ? 9000 : 4500)
  }, [drop])

  const value = useMemo(() => ({ showToast }), [showToast])
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map(t => {
          const Icon = ICONS[t.type] || Info
          return (
            <div key={t.id} className={`toast is-${t.type} ${t.leaving ? 'is-leaving' : ''}`}>
              <Icon size={20} weight="fill" aria-hidden="true" />
              <div><strong>{t.title}</strong>{t.message && <p>{t.message}</p>}</div>
              <button className="icon-btn" onClick={() => drop(t.id)} aria-label="Dismiss"><X size={16} /></button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast() {
  return useContext(ToastContext)
}
