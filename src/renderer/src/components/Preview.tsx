import JASSUB from 'jassub'
import { Pause, Play } from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject
} from 'react'
import { FONTS } from '../../../shared/styles'
import type { LogoPlace, MediaInfo, Point, SubtitleStyle } from '../../../shared/types'
import { formatTime } from '../time'
import { ZONES, type Zone } from '../zones'

interface Props {
  videoRef: RefObject<HTMLVideoElement | null>
  videoUrl: string
  ass: string
  time: number
  duration: number
  playing: boolean
  onToggle: () => void
  onSeek: (time: number) => void
  onPlaying: (playing: boolean) => void
  onError: () => void
  /** Medidas de salida: las verticales si hay reencuadre. */
  media: MediaInfo
  /** Franja que se ve del video original: centro y ancho, en fracciones. */
  crop: { x: number; width: number } | null
  style: SubtitleStyle
  onMargin: (margin: number) => void
  /** El emoji de la línea en pantalla: centro y tamaño en fracciones del video. */
  emoji: { code: string; x: number; y: number; width: number; height: number } | null
  logo: (LogoPlace & { url: string }) | null
  zone: Zone | ''
  onZone: (zone: Zone | '') => void
  /** La línea en pantalla: centro y tamaño en fracciones del video. */
  box: { x: number; y: number; width: number; height: number } | null
  onMove: (pos: Point) => void
  onMoveEnd: (before: Point | undefined) => void
  /** La línea en pantalla tiene sitio propio. */
  own: boolean
  /** Lo que movió el último arrastre, mientras se puede cambiar de idea. */
  dragged: 'all' | 'one' | null
  onOnlyThis: () => void
  onGeneral: () => void
  onKeep: () => void
}

const fontUrl = (file: string) => new URL(`/fonts/${file}`, 'app://subsub').href

/** En pausa el visor no se redibuja solo: hay que pedírselo. */
async function repaint(instance: JASSUB, video: HTMLVideoElement, size: { width: number; height: number } | null) {
  await instance.ready
  if (!video.videoWidth) return
  const { width, height } = size ?? { width: video.videoWidth, height: video.videoHeight }
  await instance.manualRender({ expectedDisplayTime: performance.now(), mediaTime: video.currentTime, width, height }, true)
}

/** El mismo sitio que ocupará al exportar: margen del 4 % del lado menor. */
function logoStyle(logo: LogoPlace, frame: { left: number; top: number; width: number; height: number }): CSSProperties {
  const margin = Math.min(frame.width, frame.height) * 0.04
  const width = (frame.width * logo.size) / 100
  const bottom = logo.corner.startsWith('b')
  return {
    width,
    opacity: logo.opacity,
    left: logo.corner.endsWith('l') ? frame.left + margin : frame.left + frame.width - width - margin,
    // Desde arriba del recuadro o, abajo, subiendo su propia altura.
    top: bottom ? frame.top + frame.height - margin : frame.top + margin,
    transform: bottom ? 'translateY(-100%)' : undefined
  }
}

/** Video con los subtítulos dibujados por libass, el mismo motor que usa la exportación. */
export function Preview(props: Props) {
  const { videoRef, videoUrl, ass, time, duration, playing, onToggle, onSeek, onPlaying, onError, media, style } = props
  const { zone, onZone, box, onMove, emoji, logo, crop } = props
  const stage = useRef<HTMLDivElement>(null)
  /** Dónde queda el video dentro del recuadro negro. */
  const [frame, setFrame] = useState({ left: 0, top: 0, width: 0, height: 0 })
  useEffect(() => {
    const el = stage.current!
    const update = () => {
      const scale = Math.min(el.clientWidth / media.width, el.clientHeight / media.height)
      const width = media.width * scale
      const height = media.height * scale
      setFrame({ left: (el.clientWidth - width) / 2, top: (el.clientHeight - height) / 2, width, height })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [media])
  const area = zone ? ZONES[zone] : null
  // Sin sitio propio basta con el margen; arrastrado, se compara su recuadro.
  const placed = box && (props.own || style.pos)
  const covered =
    area &&
    (placed
      ? box.y + box.height / 2 > 1 - area.bottom / 100 || box.y - box.height / 2 < area.top / 100
      : style.position !== 'middle' && style.margin < area[style.position])
  const uncover = () => {
    if (!area) return
    if (!placed) return props.onMargin(area[style.position as 'top' | 'bottom'] + 1)
    const y = Math.max(area.top / 100 + box.height / 2, Math.min(box.y, 1 - area.bottom / 100 - box.height / 2))
    onMove({ x: box.x, y })
  }

  const clamp = (n: number) => Math.round(Math.max(0.02, Math.min(0.98, n)) * 1000) / 1000
  /** Arrastrar el subtítulo; un clic sin mover sigue pausando el video. */
  const grab = (event: ReactPointerEvent) => {
    if (!box || event.button !== 0) return
    event.preventDefault()
    const from = { x: event.clientX, y: event.clientY }
    const origin = { x: box.x, y: box.y }
    const before = style.pos
    let moving = false
    const move = (e: PointerEvent) => {
      if (!moving && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 4) return
      if (!moving && playing) onToggle()
      moving = true
      let x = origin.x + (e.clientX - from.x) / frame.width
      // Se pega al centro.
      if (Math.abs(x - 0.5) * frame.width < 8) x = 0.5
      onMove({ x: clamp(x), y: clamp(origin.y + (e.clientY - from.y) / frame.height) })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (moving) props.onMoveEnd(before)
      else onToggle()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const nudge = (event: ReactKeyboardEvent) => {
    const step = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[event.key]
    if (!step || !box) return
    event.preventDefault()
    onMove({ x: clamp(box.x + step[0]), y: clamp(box.y + step[1]) })
  }
  const renderer = useRef<JASSUB | null>(null)
  const track = useRef(ass)
  track.current = ass
  /** Con reencuadre los subtítulos van en su propio lienzo, con la forma de salida. */
  const sheet = useRef<HTMLDivElement>(null)
  const vertical = !!crop

  useEffect(() => {
    const video = videoRef.current!
    let canvas: HTMLCanvasElement | null = null
    if (vertical) {
      canvas = document.createElement('canvas')
      sheet.current!.appendChild(canvas)
    }
    const instance = new JASSUB({
      ...(canvas ? { canvas } : { video }),
      subContent: track.current,
      fonts: FONTS.flatMap((f) => f.files.map(fontUrl)),
      defaultFont: 'poppins',
      availableFonts: { poppins: fontUrl('Poppins-Regular.ttf') },
      queryFonts: false
    })
    renderer.current = instance
    const size = canvas ? { width: media.width, height: media.height } : null
    if (size) {
      instance._videoWidth = size.width
      instance._videoHeight = size.height
    }
    const redraw = () => void repaint(instance, video, size)
    video.addEventListener('seeked', redraw)
    video.addEventListener('loadeddata', redraw)
    // Sin estar atado al video, hay que avisarle de cada cuadro.
    let frameId = 0
    const each = (_now: number, data: VideoFrameCallbackMetadata) => {
      void instance.manualRender({ ...data, ...size! })
      frameId = video.requestVideoFrameCallback(each)
    }
    if (size) {
      void instance.ready.then(() => {
        redraw()
        if (renderer.current === instance) frameId = video.requestVideoFrameCallback(each)
      })
    }
    return () => {
      video.removeEventListener('seeked', redraw)
      video.removeEventListener('loadeddata', redraw)
      video.cancelVideoFrameCallback(frameId)
      renderer.current = null
      void instance.destroy()
    }
  }, [videoRef, videoUrl, vertical])

  useEffect(() => {
    const instance = renderer.current
    if (!instance) return
    let stale = false
    void instance.ready.then(async () => {
      if (stale) return
      await instance.renderer.setTrack(ass)
      await repaint(instance, videoRef.current!, vertical ? media : null)
    })
    return () => {
      stale = true
    }
  }, [ass, videoRef])

  /** El video completo, desplazado detrás de la ventana vertical. */
  const cropped: CSSProperties | undefined = crop
    ? {
        width: frame.width / crop.width,
        height: frame.height,
        left: -(crop.x - crop.width / 2) * (frame.width / crop.width),
        objectFit: 'fill'
      }
    : undefined

  return (
    <div className="preview">
      <div className="stage" ref={stage}>
        <div className="screen" style={crop ? frame : undefined}>
          <video
            ref={videoRef}
            src={videoUrl}
            style={cropped}
            crossOrigin="anonymous"
            onClick={onToggle}
            onPlay={() => onPlaying(true)}
            onPause={() => onPlaying(false)}
            onError={onError}
          />
          <div className="sheet" ref={sheet} />
        </div>
        {area && (
          <div className="zones" style={frame} aria-hidden>
            <i style={{ top: 0, left: 0, right: 0, height: `${area.top}%` }} />
            <i style={{ bottom: 0, left: 0, right: 0, height: `${area.bottom}%` }} />
            <i style={{ top: `${area.top}%`, bottom: `${area.bottom}%`, left: 0, width: `${area.left}%` }} />
            <i style={{ top: `${area.top}%`, bottom: `${area.bottom}%`, right: 0, width: `${area.right}%` }} />
          </div>
        )}
        {emoji && frame.width > 0 && (
          <img
            className="sticker"
            alt=""
            src={`app://subsub/emoji/${emoji.code}.png`}
            style={{
              left: frame.left + (emoji.x - emoji.width / 2) * frame.width,
              top: frame.top + (emoji.y - emoji.height / 2) * frame.height,
              width: emoji.width * frame.width
            }}
          />
        )}
        {logo && frame.width > 0 && <img className="sticker" alt="" src={logo.url} style={logoStyle(logo, frame)} />}
        {box && frame.width > 0 && (
          <div
            className="grab"
            role="button"
            tabIndex={0}
            aria-label="Subtítulo: arrástralo o usa las flechas para moverlo"
            title="Arrastra para mover el subtítulo"
            style={{
              left: frame.left + (box.x - box.width / 2) * frame.width - 6,
              top: frame.top + (box.y - box.height / 2) * frame.height - 4,
              width: box.width * frame.width + 12,
              height: box.height * frame.height + 8
            }}
            onPointerDown={grab}
            onKeyDown={nudge}
          />
        )}
        {props.dragged && (
          <div className="moved" role="status">
            {props.dragged === 'all' ? (
              <>
                Se movieron todas las líneas.
                <button onClick={props.onOnlyThis}>Solo esta</button>
              </>
            ) : (
              <>
                Se movió solo esta línea.
                <button onClick={props.onGeneral}>Volver a su sitio</button>
              </>
            )}
            <button className="primary" onClick={props.onKeep}>
              Listo
            </button>
          </div>
        )}
        {covered && (
          <div className="covered">
            {zone} taparía el subtítulo.
            <button onClick={uncover}>Moverlo</button>
          </div>
        )}
      </div>
      <div className="transport">
        <button className="icon" onClick={onToggle} aria-label={playing ? 'Pausar' : 'Reproducir'} title={`${playing ? 'Pausar' : 'Reproducir'} (espacio)`}>
          {playing ? <Pause /> : <Play />}
        </button>
        <input type="range" min={0} max={duration} step={0.01} value={time} onChange={(e) => onSeek(Number(e.target.value))} aria-label="Posición" />
        <span>
          {formatTime(time)} / {formatTime(duration)}
        </span>
        <select
          aria-label="Zonas seguras"
          title="Muestra lo que tapan los botones de cada red (aproximado)"
          value={zone}
          onChange={(e) => onZone(e.target.value as Zone | '')}
        >
          <option value="">Sin zonas</option>
          {Object.keys(ZONES).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <select
          aria-label="Velocidad"
          title="Velocidad de reproducción"
          defaultValue="1"
          onChange={(e) => {
            const video = videoRef.current!
            video.defaultPlaybackRate = video.playbackRate = Number(e.target.value)
          }}
        >
          <option value="0.5">0,5×</option>
          <option value="0.75">0,75×</option>
          <option value="1">1×</option>
          <option value="1.5">1,5×</option>
          <option value="2">2×</option>
        </select>
      </div>
    </div>
  )
}
