import { useCallback, useEffect, useRef, useState } from 'react'
import { errorText } from '../lib/api'

// Loads something and keeps hold of the failure too. Pages used to log a failed
// request and then say "No entries yet", which reads as lost data.
// `key` decides when to load again; results that arrive late are dropped.
export function useData(load, key = '') {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const loadRef = useRef(load)
  const run = useRef(0)
  useEffect(() => { loadRef.current = load })

  const reload = useCallback(async () => {
    const id = ++run.current
    setState(s => ({ ...s, loading: true, error: null }))
    try {
      const data = await loadRef.current(key)
      if (id === run.current) setState({ data, error: null, loading: false })
      return data
    } catch (err) {
      if (id === run.current) setState(s => ({ ...s, error: errorText(err), loading: false }))
      return null
    }
  }, [key])

  useEffect(() => {
    reload()
    const counter = run
    return () => { counter.current++ }
  }, [reload])

  return { ...state, reload }
}
