// Las órdenes llegan por el teclado, los botones o el menú del sistema, y las atiende quien esté en pantalla.
import { useEffect, useRef } from 'react'
import type { Command } from '../../shared/types'

/** Devuelve verdadero si la orden era suya. */
type Handler = (command: Command) => boolean | void

const handlers: Handler[] = []
let last = { command: '', from: '', at: 0 }

export function dispatch(command: Command, from: 'key' | 'menu'): void {
  // Con una ventana abierta, nada debe actuar por detrás.
  if (document.querySelector('dialog[open]')) return
  // Un atajo puede llegar dos veces, por el teclado y por el menú del sistema.
  const now = performance.now()
  if (command === last.command && from !== last.from && now - last.at < 300) return
  last = { command, from, at: now }
  for (let i = handlers.length - 1; i >= 0; i--) if (handlers[i](command)) return
}

export function useCommands(handler: Handler): void {
  const current = useRef(handler)
  current.current = handler
  useEffect(() => {
    const listener: Handler = (command) => current.current(command)
    handlers.push(listener)
    return () => void handlers.splice(handlers.indexOf(listener), 1)
  }, [])
}
