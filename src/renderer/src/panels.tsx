// Paneles laterales del editor: su ancho y si se ven. Se recuerdan entre videos.
import { useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'

export type Side = 'lines' | 'style'

const LIMITS = { lines: { min: 260, max: 560 }, style: { min: 230, max: 400 } }
/** Lo que se le deja siempre al video. */
const VIDEO = 380
const NAMES = { lines: 'Ancho del panel de líneas', style: 'Ancho del panel de estilo' }

interface Panel {
  /** Sin ancho elegido manda la hoja de estilos, que se adapta a la ventana. */
  width?: number
  hidden?: boolean
}
type Panels = Record<Side, Panel>

const load = (): Panels => {
  try {
    const stored = JSON.parse(localStorage.getItem('panels') ?? '{}')
    return { lines: { ...stored.lines }, style: { ...stored.style } }
  } catch {
    return { lines: {}, style: {} }
  }
}

export function usePanels() {
  const [panels, setPanels] = useState(load)
  const change = (side: Side, next: Panel) =>
    setPanels((current) => {
      const all = { ...current, [side]: { ...current[side], ...next } }
      localStorage.setItem('panels', JSON.stringify(all))
      return all
    })

  const value = (side: Side) => (panels[side].hidden ? '0px' : panels[side].width ? `${panels[side].width}px` : undefined)

  return {
    shown: (side: Side) => !panels[side].hidden,
    show: (side: Side, on = true) => change(side, { hidden: !on }),
    toggle: (side: Side) => change(side, { hidden: !panels[side].hidden }),
    /** undefined vuelve al ancho de siempre. */
    resize: (side: Side, width?: number) => change(side, { width }),
    className: `${panels.lines.hidden ? 'no-lines' : ''} ${panels.style.hidden ? 'no-style' : ''}`,
    style: { '--lines': value('lines'), '--style': value('style') } as CSSProperties
  }
}

/** El borde que se arrastra. También se mueve con las flechas; doble clic lo devuelve a su sitio. */
export function Splitter({ side, onResize }: { side: Side; onResize: (width?: number) => void }) {
  const towards = side === 'lines' ? 1 : -1
  const limit = (panel: HTMLElement, width: number) => {
    const other = panel.parentElement!.querySelector<HTMLElement>(side === 'lines' ? '.style-panel' : '.left')
    const room = window.innerWidth - (other?.offsetWidth ?? 0) - VIDEO
    return Math.round(Math.max(LIMITS[side].min, Math.min(width, LIMITS[side].max, room)))
  }
  const drag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const handle = event.currentTarget
    const panel = handle.parentElement!
    const from = event.clientX
    const width = panel.offsetWidth
    const move = (e: PointerEvent) => onResize(limit(panel, width + (e.clientX - from) * towards))
    const up = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('lostpointercapture', up)
    }
    handle.setPointerCapture(event.pointerId)
    handle.addEventListener('pointermove', move)
    handle.addEventListener('lostpointercapture', up)
  }
  return (
    <div
      className={`splitter ${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={NAMES[side]}
      tabIndex={0}
      title="Arrastra para cambiar el ancho (doble clic: como estaba)"
      onPointerDown={drag}
      onDoubleClick={() => onResize(undefined)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' ? 16 : e.key === 'ArrowLeft' ? -16 : 0
        if (!step) return
        e.preventDefault()
        const panel = e.currentTarget.parentElement!
        onResize(limit(panel, panel.offsetWidth + step * towards))
      }}
    />
  )
}
