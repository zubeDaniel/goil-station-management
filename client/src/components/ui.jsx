import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { CaretLeft, CaretRight, DownloadSimple, X } from '@phosphor-icons/react'
import { addMonths, monthName, thisMonth } from '../lib/dates'
import { num, signed } from '../lib/format'
import { useParting } from '../lib/motion'

export const Page = ({ title, lead, actions, children }) => (
  <>
    <header className="page-head">
      <div><h1>{title}</h1>{lead && <p>{lead}</p>}</div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
    {children}
  </>
)

export const Sheet = ({ title, note, aside, children, className = '', ...rest }) => (
  <section className={`sheet ${className}`} {...rest}>
    {(title || aside) && (
      <div className="sheet-head">
        <div>{title && <h2>{title}</h2>}{note && <p>{note}</p>}</div>
        {aside && <div className="sheet-aside">{aside}</div>}
      </div>
    )}
    {children}
  </section>
)

// Label, control, hint and error tied together for screen readers.
// children is a function that receives the props the control needs.
export function Field({ label, hint, error, className = '', children }) {
  const id = useId()
  const props = { id, 'aria-describedby': hint || error ? `${id}-d` : undefined, 'aria-invalid': error ? true : undefined }
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      {children(props)}
      {(error || hint) && <small id={`${id}-d`} className={error ? 'is-error' : ''}>{error || hint}</small>}
    </div>
  )
}

export const TextField = ({ label, hint, error, className, value, onChange, ...rest }) => (
  <Field label={label} hint={hint} error={error} className={className}>
    {p => <input {...p} {...rest} value={value} onChange={e => onChange(e.target.value)} />}
  </Field>
)

// inputMode opens the number pad. Scrolling the page with the cursor over a
// focused number box would otherwise change the figure, so it lets go first.
export const NumberField = ({ label, hint, error, className, value, onChange, unit, step = '0.01', ...rest }) => (
  <Field label={label} hint={hint} error={error} className={className}>
    {p => (
      <span className="with-unit">
        <input {...p} type="number" inputMode="decimal" min="0" step={step} {...rest} value={value}
          onChange={e => onChange(e.target.value)} onWheel={e => e.currentTarget.blur()} />
        {unit && <i>{unit}</i>}
      </span>
    )}
  </Field>
)

export const SelectField = ({ label, hint, className, value, onChange, children, ...rest }) => (
  <Field label={label} hint={hint} className={className}>
    {p => <select {...p} {...rest} value={value} onChange={e => onChange(e.target.value)}>{children}</select>}
  </Field>
)

// A figure the system works out. It looks different from a box you type in.
export const Derived = ({ label, value, hint, tone = '' }) => (
  <div className={`derived ${tone}`}><span>{label}</span><output>{value}</output>{hint && <small>{hint}</small>}</div>
)

export const Toggle = ({ checked, onChange, disabled, children }) => (
  <label className="toggle">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
    <span>{children}</span>
  </label>
)

// Drawn at the end of the page, outside the screen it was opened from, so that printing can hide
// the screen and keep the dialog. `letterhead` shows on paper only.
export function Modal({ title, note, onClose, children, footer, letterhead, size = 'md' }) {
  const ref = useRef(null)
  const id = useId()
  useParting(ref)
  useEffect(() => {
    const el = ref.current
    if (!el.open) el.showModal()
    return () => el.close()
  }, [])
  return createPortal(
    <dialog ref={ref} className={`modal modal-${size}`} aria-labelledby={id}
      onCancel={e => { e.preventDefault(); onClose() }}
      onMouseDown={e => { if (e.target === ref.current) onClose() }}>
      <div className="modal-box">
        {letterhead && <div className="letterhead">{letterhead}</div>}
        <header>
          <div><h2 id={id}>{title}</h2>{note && <p>{note}</p>}</div>
          <button type="button" className="icon-btn no-print" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="no-print">{footer}</footer>}
      </div>
    </dialog>,
    document.body,
  )
}

export const Loading = ({ rows = 4 }) => (
  <div className="loading" role="status" aria-label="Loading">
    {Array.from({ length: rows }, (_, i) => <span key={i} style={{ width: `${92 - i * 14}%` }} />)}
  </div>
)

export const Failed = ({ message, onRetry }) => (
  <div className="state" role="alert">
    <h2>This could not be loaded</h2><p>{message}</p>
    {onRetry && <button className="btn" onClick={onRetry}>Try again</button>}
  </div>
)

export const Empty = ({ title, children }) => <div className="state is-quiet"><h2>{title}</h2>{children && <p>{children}</p>}</div>

// The three states every list has.
export const Load = ({ from, children, rows }) => {
  if (from.error && !from.data) return <Failed message={from.error} onRetry={from.reload} />
  if (!from.data) return <Loading rows={rows} />
  return children(from.data)
}

export const FuelTag = ({ fuel }) => <span className={`fuel fuel-${(fuel || '').toLowerCase()}`}>{fuel}</span>
export const Tag = ({ tone = '', children }) => <span className={`tag ${tone}`}>{children}</span>

export const Variance = ({ value, unit = '', tolerance = 0.005, over = 'is-up' }) => {
  const v = num(value)
  return <span className={`variance ${Math.abs(v) <= tolerance ? '' : v < 0 ? 'is-down' : over}`}>{signed(v)}{unit}</span>
}

// Any month, not just the last six.
export function MonthPicker({ value, onChange }) {
  const max = thisMonth()
  return (
    <div className="month-picker">
      <button className="icon-btn" aria-label="Previous month" onClick={() => onChange(addMonths(value, -1))}><CaretLeft size={18} /></button>
      <label>
        <span>{monthName(value)}</span>
        <input type="month" value={value} max={max} aria-label="Month"
          onClick={e => e.currentTarget.showPicker?.()}
          onChange={e => e.target.value && e.target.value <= max && onChange(e.target.value)} />
      </label>
      <button className="icon-btn" aria-label="Next month" disabled={value >= max} onClick={() => onChange(addMonths(value, 1))}><CaretRight size={18} /></button>
    </div>
  )
}

export const CsvButton = ({ onClick, disabled }) => (
  <button className="btn btn-sm" onClick={onClick} disabled={disabled}><DownloadSimple size={16} /> Download CSV</button>
)
