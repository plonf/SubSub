import JASSUB from 'jassub'
import { useEffect, useRef, type RefObject } from 'react'
import { FONTS } from '../../../shared/styles'
import { formatTime } from '../time'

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
export function Preview({ videoRef, videoUrl, ass, time, duration, playing, onToggle, onSeek, onPlaying, onError }: Props) {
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
      <div className="stage">
        <video
          ref={videoRef}
          src={videoUrl}
          crossOrigin="anonymous"
          onClick={onToggle}
          onPlay={() => onPlaying(true)}
          onPause={() => onPlaying(false)}
          onError={onError}
        />
      </div>
      <div className="transport">
        <button onClick={onToggle} aria-label={playing ? 'Pausar' : 'Reproducir'}>
          {playing ? '❚❚' : '▶'}
        </button>
        <input type="range" min={0} max={duration} step={0.01} value={time} onChange={(e) => onSeek(Number(e.target.value))} aria-label="Posición" />
        <span>
          {formatTime(time)} / {formatTime(duration)}
        </span>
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
