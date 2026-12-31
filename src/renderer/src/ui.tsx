// Piezas comunes de la interfaz: ventanas, botones de diálogo, confirmaciones y menús.
import { ChevronDown } from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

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
  /** Empieza un grupo nuevo. */
  separator?: boolean
}

interface MenuProps {
  label: string
  icon?: ReactNode
  items: MenuItem[]
  /** Solo el icono; el nombre queda como descripción. */
  compact?: boolean
  className?: string
  /** Para abrirlo desde fuera, por ejemplo con el clic derecho. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

/** Botón que despliega acciones. Un desplegable normal cambiaría de valor con solo usar las flechas. */
export function MenuButton({ label, icon, items, compact, className = '', open: wanted, onOpenChange }: MenuProps) {
  const [own, setOwn] = useState(false)
  const open = wanted ?? own
  const setOpen = (next: boolean) => {
    setOwn(next)
    onOpenChange?.(next)
  }
  const root = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const options = () => [...root.current!.querySelectorAll<HTMLButtonElement>('[role=menuitem]')]

  // Se coloca sobre toda la ventana para que las listas con desplazamiento no lo corten.
  useLayoutEffect(() => {
    if (!open) return
    const button = root.current!.querySelector('button')!.getBoundingClientRect()
    const el = menu.current!
    const below = button.bottom + 4 + el.offsetHeight < innerHeight - 8
    el.style.left = `${Math.max(8, Math.min(button.right - el.offsetWidth, innerWidth - el.offsetWidth - 8))}px`
    el.style.top = `${Math.max(8, below ? button.bottom + 4 : button.top - el.offsetHeight - 4)}px`
    options()[0]?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const outside = (e: Event) => !root.current!.contains(e.target as Node) && setOpen(false)
    const away = () => setOpen(false)
    window.addEventListener('pointerdown', outside)
    window.addEventListener('wheel', outside)
    window.addEventListener('resize', away)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('wheel', outside)
      window.removeEventListener('resize', away)
    }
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
    <div className={`menu-root ${className}`} ref={root} onKeyDown={keys}>
      <button
        className={compact ? 'icon ghost' : ''}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={compact ? label : undefined}
        title={compact ? label : undefined}
        onClick={() => setOpen(!open)}
      >
        {icon}
        {!compact && (
          <>
            {label}
            <ChevronDown />
          </>
        )}
      </button>
      {open && (
        <div className="menu" role="menu" aria-label={label} ref={menu}>
          {items.map((item) => (
            <Fragment key={item.label}>
              {item.separator && <hr />}
              <button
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
            </Fragment>
          ))}
        </div>
      )}
    </div>
  )
}

interface TabsProps<T extends string> {
  label: string
  tabs: [T, string][]
  value: T
  onChange: (value: T) => void
}

/** Pestañas: se cambian con las flechas, como en el sistema. */
export function Tabs<T extends string>({ label, tabs, value, onChange }: TabsProps<T>) {
  return (
    <div
      className="tabs"
      role="tablist"
      aria-label={label}
      onKeyDown={(e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
        if (!step) return
        e.preventDefault()
        const at = tabs.findIndex(([key]) => key === value)
        const next = (at + step + tabs.length) % tabs.length
        onChange(tabs[next][0])
        ;(e.currentTarget.children[next] as HTMLElement).focus()
      }}
    >
      {tabs.map(([key, name]) => (
        <button key={key} role="tab" aria-selected={key === value} tabIndex={key === value ? 0 : -1} onClick={() => onChange(key)}>
          {name}
        </button>
      ))}
    </div>
  )
}
