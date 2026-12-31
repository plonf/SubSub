import JASSUB from 'jassub'
import { Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { FONTS } from '../../../shared/styles'
import type { MediaInfo, SubtitleStyle } from '../../../shared/types'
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
  media: MediaInfo
  style: SubtitleStyle
  onMargin: (margin: number) => void
}

const fontUrl = (file: string) => new URL(`/fonts/${file}`, 'app://subsub').href

/** En pausa el visor no se redibuja solo: hay que pedírselo. */
async function repaint(instance: JASSUB, video: HTMLVideoElement) {
  await instance.ready
  if (!video.videoWidth) return
  await instance.manualRender(
    { expectedDisplayTime: performance.now(), mediaTime: video.currentTime, width: video.videoWidth, height: video.videoHeight },
    true
  )
}

/** Video con los subtítulos dibujados por libass, el mismo motor que usa la exportación. */
export function Preview(props: Props) {
  const { videoRef, videoUrl, ass, time, duration, playing, onToggle, onSeek, onPlaying, onError, media, style, onMargin } = props
  const [zone, setZone] = useState<Zone | ''>(() => (localStorage.getItem('zone') as Zone | null) ?? '')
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
  const covered = area && style.position !== 'middle' && style.margin < area[style.position]
  const renderer = useRef<JASSUB | null>(null)
  const track = useRef(ass)
  track.current = ass

  useEffect(() => {
    const instance = new JASSUB({
      video: videoRef.current!,
      subContent: track.current,
      fonts: FONTS.flatMap((f) => f.files.map(fontUrl)),
      defaultFont: 'poppins',
      availableFonts: { poppins: fontUrl('Poppins-Regular.ttf') },
      queryFonts: false
    })
    renderer.current = instance
    const video = videoRef.current!
    const redraw = () => void repaint(instance, video)
    video.addEventListener('seeked', redraw)
    video.addEventListener('loadeddata', redraw)
    return () => {
      video.removeEventListener('seeked', redraw)
      video.removeEventListener('loadeddata', redraw)
      renderer.current = null
      void instance.destroy()
    }
  }, [videoRef, videoUrl])

  useEffect(() => {
    const instance = renderer.current
    if (!instance) return
    let stale = false
    void instance.ready.then(async () => {
      if (stale) return
      await instance.renderer.setTrack(ass)
      await repaint(instance, videoRef.current!)
    })
    return () => {
      stale = true
    }
  }, [ass, videoRef])

  return (
    <div className="preview">
      <div className="stage" ref={stage}>
        <video
          ref={videoRef}
          src={videoUrl}
          crossOrigin="anonymous"
          onClick={onToggle}
          onPlay={() => onPlaying(true)}
          onPause={() => onPlaying(false)}
          onError={onError}
        />
        {area && (
          <div className="zones" style={frame} aria-hidden>
            <i style={{ top: 0, left: 0, right: 0, height: `${area.top}%` }} />
            <i style={{ bottom: 0, left: 0, right: 0, height: `${area.bottom}%` }} />
            <i style={{ top: `${area.top}%`, bottom: `${area.bottom}%`, left: 0, width: `${area.left}%` }} />
            <i style={{ top: `${area.top}%`, bottom: `${area.bottom}%`, right: 0, width: `${area.right}%` }} />
          </div>
        )}
        {covered && (
          <div className="covered">
            {zone} taparía el subtítulo.
            <button onClick={() => onMargin(area[style.position as 'top' | 'bottom'] + 1)}>Moverlo</button>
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
          onChange={(e) => {
            setZone(e.target.value as Zone | '')
            localStorage.setItem('zone', e.target.value)
          }}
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
