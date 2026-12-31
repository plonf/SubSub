import { useCallback, useRef } from 'react'

/** Una función que no cambia de identidad y siempre ejecuta la versión más reciente. */
export function useStable<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn)
  latest.current = fn
  return useCallback((...args: A) => latest.current(...args), [])
}
