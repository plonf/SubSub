import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { PEAK_SECONDS, type Cue } from '../../../shared/types'
import { retime } from '../edit'
import { formatTime } from '../time'

interface Props {
  cues: Cue[]
  peaks: number[]
  duration: number
  time: number
  playing: boolean
  selected: string | null
  onSelect: (id: string) => void
  onSeek: (time: number) => void
  onChange: (cue: Cue) => void
}

const HEIGHT = 96

export function Timeline({ cues, peaks, duration, time, playing, selected, onSelect, onSeek, onChange }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [zoom, setZoom] = useState(80)
  const [view, setView] = useState({ left: 0, width: 800 })
  const [drag, setDrag] = useState<Cue | null>(null)

  useEffect(() => {
    const el = scroller.current!
    const update = () => setView({ left: el.scrollLeft, width: el.clientWidth })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    el.addEventListener('scroll', update)
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', update)
    }
  }, [])

  // Mantiene a la vista el punto de reproducción.
  useEffect(() => {
    const el = scroller.current!
    const x = time * zoom
    if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - 40) {
      el.scrollLeft = Math.max(0, x - el.clientWidth * (playing ? 0.1 : 0.4))
    }
  }, [time, zoom, playing])

  // Solo se dibuja la parte visible: un video largo no cabe en un único lienzo.
  useEffect(() => {
    const el = canvas.current!
    const ratio = window.devicePixelRatio || 1
    el.width = view.width * ratio
    el.height = HEIGHT * ratio
    const g = el.getContext('2d')!
    g.scale(ratio, ratio)
    g.fillStyle = '#4b5563'
    for (let x = 0; x < view.width; x++) {
      const from = Math.floor((view.left + x) / zoom / PEAK_SECONDS)
      const to = Math.max(from + 1, Math.floor((view.left + x + 1) / zoom / PEAK_SECONDS))
      let max = 0
      for (let i = from; i < to && i < peaks.length; i++) max = Math.max(max, peaks[i])
      const h = max * (HEIGHT - 24)
      if (h > 0) g.fillRect(x, (HEIGHT - h) / 2 + 8, 1, h)
    }
    g.fillStyle = '#9ca3af'
    g.font = '11px sans-serif'
    const step = [0.5, 1, 2, 5, 10, 30, 60].find((s) => s * zoom >= 70) ?? 120
    for (let t = Math.floor(view.left / zoom / step) * step; t * zoom < view.left + view.width; t += step) {
      const x = t * zoom - view.left
      g.fillRect(x, 0, 1, 5)
      g.fillText(formatTime(t), x + 3, 11)
    }
  }, [view, zoom, peaks])

  const startDrag = (event: ReactPointerEvent, cue: Cue, mode: 'move' | 'start' | 'end') => {
    event.stopPropagation()
    event.preventDefault()
    onSelect(cue.id)
    const origin = event.clientX
    const index = cues.findIndex((c) => c.id === cue.id)
    const min = cues[index - 1]?.end ?? 0
    const max = cues[index + 1]?.start ?? duration
    let next = cue
    const move = (e: PointerEvent) => {
      const delta = (e.clientX - origin) / zoom
      if (mode === 'start') next = retime(cue, Math.max(min, cue.start + delta), cue.end, duration)
      else if (mode === 'end') next = retime(cue, cue.start, Math.min(max, cue.end + delta), duration)
      else {
        const length = cue.end - cue.start
        const start = Math.max(min, Math.min(cue.start + delta, Math.max(min, max - length)))
        next = retime(cue, start, start + length, duration)
      }
      setDrag(next)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setDrag(null)
      if (next.start !== cue.start || next.end !== cue.end) onChange(next)
      else if (mode === 'move') onSeek(cue.start)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const visible = cues.filter((c) => c.end * zoom >= view.left - 200 && c.start * zoom <= view.left + view.width + 200)

  return (
    <div className="timeline">
      <label className="zoom">
        Zoom
        <input type="range" min={15} max={300} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
      </label>
      <div className="scroller" ref={scroller}>
        <div
          className="track"
          style={{ width: duration * zoom, height: HEIGHT }}
          onPointerDown={(e) => onSeek((e.clientX - e.currentTarget.getBoundingClientRect().left) / zoom)}
        >
          <canvas ref={canvas} style={{ left: view.left, width: view.width, height: HEIGHT }} />
          {visible.map((c) => {
            const cue = drag?.id === c.id ? drag : c
            return (
              <div
                key={cue.id}
                className={`block ${selected === cue.id ? 'selected' : ''}`}
                style={{ left: cue.start * zoom, width: Math.max(4, (cue.end - cue.start) * zoom) }}
                onPointerDown={(e) => startDrag(e, c, 'move')}
              >
                <i onPointerDown={(e) => startDrag(e, c, 'start')} />
                <span>{cue.text}</span>
                <i className="right" onPointerDown={(e) => startDrag(e, c, 'end')} />
              </div>
            )
          })}
          <div className="playhead" style={{ left: time * zoom }} />
        </div>
      </div>
    </div>
  )
}
