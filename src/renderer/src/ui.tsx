// Piezas comunes de la interfaz: ventanas, botones de diálogo, confirmaciones y menús.
import { ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

export const MAC = navigator.userAgent.includes('Mac OS')
/** Tecla de los atajos, como se escribe en cada sistema. */
export const MOD = MAC ? '⌘' : 'Ctrl+'

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

interface DialogProps {
  title: string
  onClose: () => void
  children: ReactNode
  className?: string
  /** Hay algo en curso: Esc no la cierra. */
  locked?: boolean
  hideTitle?: boolean
}

/** Ventana modal del sistema: el foco no se escapa y Esc solo cierra la de encima. */
export function Dialog({ title, onClose, children, className = '', locked, hideTitle }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    if (!el.open) el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        if (e.target === ref.current && !locked) onClose()
      }}
      onClose={(e) => {
        // Chromium cierra sin preguntar si se insiste con Esc.
        if (e.target !== ref.current || ref.current.open) return
        if (locked) ref.current.showModal()
        else onClose()
      }}
    >
      {!hideTitle && <h2>{title}</h2>}
      {children}
    </dialog>
  )
}

/** En Mac la acción principal va a la derecha; en Windows, antes de Cancelar. */
export function Actions({ main, cancel, extra }: { main?: ReactNode; cancel?: ReactNode; extra?: ReactNode }) {
  return (
    <div className="actions">
      {extra}
      <span className="grow" />
      {MAC ? (
        <>
          {cancel}
          {main}
        </>
      ) : (
        <>
          {main}
          {cancel}
        </>
      )}
    </div>
  )
}

export interface Question {
  title: string
  detail?: string
  /** Verbo de lo que se va a hacer. */
  ok: string
  cancel?: string
}

let pending: ((question: Question, answer: (yes: boolean) => void) => void) | null = null

export const ask = (question: Question): Promise<boolean> => new Promise((answer) => pending!(question, answer))

/** Muestra las preguntas de `ask`. Va una sola vez, en la raíz. */
export function Asker() {
  const [current, setCurrent] = useState<{ question: Question; answer: (yes: boolean) => void } | null>(null)
  useEffect(() => {
    pending = (question, answer) => setCurrent({ question, answer })
    return () => {
      pending = null
    }
  }, [])
  if (!current) return null
  const reply = (yes: boolean) => {
    current.answer(yes)
    setCurrent(null)
  }
  const { title, detail, ok, cancel = 'Cancelar' } = current.question
  return (
    <Dialog title={title} onClose={() => reply(false)} className="ask">
      {detail && <p>{detail}</p>}
      <Actions
        main={
          <button className="primary" autoFocus onClick={() => reply(true)}>
            {ok}
          </button>
        }
        cancel={<button onClick={() => reply(false)}>{cancel}</button>}
      />
    </Dialog>
  )
}

export interface MenuItem {
  label: string
  icon?: ReactNode
  hint?: string
  onSelect: () => void
}

/** Botón que despliega acciones. Un desplegable normal cambiaría de valor con solo usar las flechas. */
export function MenuButton({ label, icon, items }: { label: string; icon?: ReactNode; items: MenuItem[] }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const options = () => [...root.current!.querySelectorAll<HTMLButtonElement>('[role=menuitem]')]

  useEffect(() => {
    if (!open) return
    options()[0]?.focus()
    const outside = (e: PointerEvent) => !root.current!.contains(e.target as Node) && setOpen(false)
    window.addEventListener('pointerdown', outside)
    return () => window.removeEventListener('pointerdown', outside)
  }, [open])

  const close = () => {
    setOpen(false)
    root.current!.querySelector('button')!.focus()
  }

  const keys = (e: KeyboardEvent) => {
    if (!open) return
    const list = options()
    const at = list.indexOf(document.activeElement as HTMLButtonElement)
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (step) list[(at + step + list.length) % list.length]?.focus()
    else if (e.key === 'Escape') close()
    else if (e.key === 'Tab') return setOpen(false)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div className="menu-root" ref={root} onKeyDown={keys}>
      <button aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {icon}
        {label}
        <ChevronDown />
      </button>
      {open && (
        <div className="menu" role="menu" aria-label={label}>
          {items.map((item) => (
            <button
              key={item.label}
              role="menuitem"
              onClick={() => {
                close()
                item.onSelect()
              }}
            >
              {item.icon}
              <span className="grow">{item.label}</span>
              {item.hint && <small>{item.hint}</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
