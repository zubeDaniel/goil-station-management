import { createContext, useCallback, useContext, useState } from 'react'
import { Modal } from './ui'

const ConfirmContext = createContext(null)

// Replaces window.confirm, which phones can suppress after the first one, making
// every later delete button silently do nothing.
//   if (!await confirm({ title, body, action: 'Delete entry' })) return
export function ConfirmProvider({ children }) {
  const [ask, setAsk] = useState(null)
  const confirm = useCallback((options) => new Promise(resolve => setAsk({ ...options, resolve })), [])
  const answer = (yes) => { ask.resolve(yes); setAsk(null) }
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {ask && (
        <Modal title={ask.title} onClose={() => answer(false)} size="sm"
          footer={<>
            <button className="btn" onClick={() => answer(false)}>Cancel</button>
            <button className={`btn ${ask.safe ? 'btn-primary' : 'btn-danger'}`} onClick={() => answer(true)}>{ask.action}</button>
          </>}>
          <p>{ask.body}</p>
        </Modal>
      )}
    </ConfirmContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export const useConfirm = () => useContext(ConfirmContext)
