import { useEffect, useRef } from 'react'

/** Esc cierra la ventana abierta. */
export function useEscape(close: () => void): void {
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && latest.current()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
}
