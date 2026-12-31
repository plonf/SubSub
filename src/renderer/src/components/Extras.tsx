// Logo del canal, color por persona, portada y vertical automático.
import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { canReframe } from '../../../shared/reframe'
import { assignSpeakers } from '../../../shared/speakers'
import { PRESETS } from '../../../shared/styles'
import type { CoverOptions, LogoPlace, Position, Project, PublicSettings } from '../../../shared/types'
import type { Run } from '../App'
import { defaultLogo, rememberLogo } from '../prefs'
import { formatTime } from '../time'
import { Actions, Dialog, plural } from '../ui'

const CORNERS: [LogoPlace['corner'], string][] = [
  ['tl', 'Arriba a la izquierda'],
  ['tr', 'Arriba a la derecha'],
  ['bl', 'Abajo a la izquierda'],
  ['br', 'Abajo a la derecha']
]

interface LogoProps {
  project: Project
  settings: PublicSettings
  run: Run
  onSettings: (settings: PublicSettings) => void
  onChange: (logo: LogoPlace | undefined, group: string) => void
  onClose: () => void
}

/** Los cambios se ven al instante sobre el video. */
export function LogoDialog({ project, settings, run, onSettings, onChange, onClose }: LogoProps) {
  const place = project.logo
  const [always, setAlways] = useState(() => !!defaultLogo())
  const initial: LogoPlace = { corner: 'tr', size: 18, opacity: 0.9 }

  const apply = (next: LogoPlace | undefined, group = 'logo') => {
    onChange(next, group)
    if (always) rememberLogo(next)
  }
  const choose = async () => {
    const saved = await run(() => window.api.chooseLogo())
    if (!saved) return
    onSettings(saved)
    apply(place ?? defaultLogo() ?? initial)
  }
  const remove = async () => {
    onSettings(await window.api.removeLogo())
    apply(undefined)
    rememberLogo(undefined)
    setAlways(false)
  }

  return (
    <Dialog title="Logo del canal" onClose={onClose}>
      {!settings.logo ? (
        <p>Elige una imagen PNG o JPG. Con fondo transparente queda mejor.</p>
      ) : (
        <>
          <span className="logo-box">
            <img src={settings.logo} alt="Tu logo" />
          </span>
          <label className="inline">
            <input type="checkbox" checked={!!place} onChange={(e) => apply(e.target.checked ? (defaultLogo() ?? initial) : undefined)} />
            Ponerlo en este video
          </label>
          {place && (
            <>
              <label className="column">
                Esquina
                <select value={place.corner} onChange={(e) => apply({ ...place, corner: e.target.value as LogoPlace['corner'] })}>
                  {CORNERS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="column">
                Tamaño
                <input type="range" min={6} max={45} value={place.size} onChange={(e) => apply({ ...place, size: Number(e.target.value) }, 'logo-size')} />
              </label>
              <label className="column">
                Opacidad
                <input
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.05}
                  value={place.opacity}
                  onChange={(e) => apply({ ...place, opacity: Number(e.target.value) }, 'logo-opacity')}
                />
              </label>
              <label className="inline">
                <input
                  type="checkbox"
                  checked={always}
                  onChange={(e) => {
                    setAlways(e.target.checked)
                    rememberLogo(e.target.checked ? place : undefined)
                  }}
                />
                Ponerlo así en los próximos videos
              </label>
            </>
          )}
        </>
      )}
      <Actions
        main={
          <button className="primary" onClick={settings.logo ? onClose : () => void choose()}>
            {settings.logo ? 'Listo' : 'Elegir imagen…'}
          </button>
        }
        extra={
          settings.logo ? (
            <>
              <button onClick={() => void choose()}>Cambiar imagen…</button>
              <button onClick={() => void remove()}>Quitar</button>
            </>
          ) : (
            <button onClick={onClose}>Cancelar</button>
          )
        }
      />
    </Dialog>
  )
}

interface SpeakersProps {
  project: Project
  run: Run
  onChange: (project: Project, group?: string) => void
  onClose: () => void
}

export function SpeakersDialog({ project, run, onChange, onClose }: SpeakersProps) {
  const [people, setPeople] = useState('')
  const speakers = project.speakers ?? []

  const find = async () => {
    const turns = await run(() => window.api.findSpeakers(project, people ? Number(people) : null))
    if (turns) onChange(assignSpeakers(project, turns))
  }
  const edit = (index: number, change: Partial<{ name: string; color: string }>) =>
    onChange({ ...project, speakers: speakers.map((s, i) => (i === index ? { ...s, ...change } : s)) }, `speaker-${index}`)
  const remove = () => onChange({ ...project, speakers: undefined, cues: project.cues.map((c) => ({ ...c, speaker: undefined })) })

  return (
    <Dialog title="Color por persona" onClose={onClose}>
      <p>SubSub escucha el video, distingue las voces y da un color a cada persona. Es una estimación: puedes corregir cualquier línea.</p>
      <label className="column">
        ¿Cuántas personas hablan?
        <select value={people} onChange={(e) => setPeople(e.target.value)}>
          <option value="">No sé, averígualo</option>
          {[2, 3, 4, 5, 6].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      {speakers.map((s, i) => (
        <div key={i} className="speaker">
          <input type="color" aria-label={`Color de ${s.name}`} value={s.color} onChange={(e) => edit(i, { color: e.target.value.toUpperCase() })} />
          <input aria-label={`Nombre de la persona ${i + 1}`} value={s.name} onChange={(e) => edit(i, { name: e.target.value })} />
          <span className="muted">{plural(project.cues.filter((c) => c.speaker === i).length, 'línea', 'líneas')}</span>
        </div>
      ))}
      <Actions
        main={
          <button className="primary" onClick={speakers.length ? onClose : () => void find()}>
            {speakers.length ? 'Listo' : 'Distinguir las voces'}
          </button>
        }
        extra={
          speakers.length ? (
            <>
              <button onClick={() => void find()}>Volver a escuchar</button>
              <button onClick={remove}>Quitar colores</button>
            </>
          ) : (
            <button onClick={onClose}>Cancelar</button>
          )
        }
      />
    </Dialog>
  )
}

interface CoverProps {
  project: Project
  time: number
  run: Run
  notify: (messages: string[], kind?: 'success' | 'info', path?: string) => void
  onClose: () => void
}

/** Un cuadro del video con el título encima, para la miniatura. */
export function CoverDialog({ project, time, run, notify, onClose }: CoverProps) {
  const [at, setAt] = useState(time)
  const [title, setTitle] = useState('')
  const [preset, setPreset] = useState('Impacto')
  const [size, setSize] = useState(130)
  const [position, setPosition] = useState<Position>('bottom')
  const [image, setImage] = useState('')
  const [error, setError] = useState('')

  const options = (): CoverOptions => {
    const style = PRESETS.find((p) => p.name === preset)!.style
    return { time: at, title, style: { ...style, fontSize: size, position, margin: 8, outlineWidth: Math.max(style.outlineWidth, 5) } }
  }

  // La vista se rehace cuando se deja de tocar los controles.
  useEffect(() => {
    let stale = false
    const timer = setTimeout(() => {
      window.api.previewCover(project, options()).then(
        (url) => !stale && (setImage(url), setError('')),
        (e: Error) => !stale && setError(e.message)
      )
    }, 350)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [at, title, preset, size, position])

  const save = async () => {
    const path = await run(() => window.api.saveCover(project, options()))
    if (!path) return
    // La ventana debe haberse cerrado para que el aviso salga en la esquina.
    flushSync(onClose)
    notify(['Portada guardada.'], 'success', path)
  }

  return (
    <Dialog title="Portada con título" onClose={onClose} className="cover">
      <div className="cover-view">{image ? <img src={image} alt="Vista de la portada" /> : <span className="muted">Preparando…</span>}</div>
      {error && <p className="warning">{error}</p>}
      <label className="column">
        Título
        <input autoFocus placeholder="Lo que dirá la portada" value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="column">
        Momento del video ({formatTime(at)})
        <input type="range" min={0} max={project.media.duration} step={0.1} value={at} onChange={(e) => setAt(Number(e.target.value))} />
      </label>
      <div className="row-fields">
        <label className="column">
          Estilo
          <select value={preset} onChange={(e) => setPreset(e.target.value)}>
            {PRESETS.map((p) => (
              <option key={p.name}>{p.name}</option>
            ))}
          </select>
        </label>
        <label className="column">
          Posición
          <select value={position} onChange={(e) => setPosition(e.target.value as Position)}>
            <option value="top">Arriba</option>
            <option value="middle">Centro</option>
            <option value="bottom">Abajo</option>
          </select>
        </label>
        <label className="column">
          Tamaño
          <input type="range" min={60} max={220} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        </label>
      </div>
      <Actions
        main={
          <button className="primary" onClick={() => void save()}>
            Guardar imagen…
          </button>
        }
        cancel={<button onClick={onClose}>Cancelar</button>}
      />
    </Dialog>
  )
}

interface VerticalProps {
  project: Project
  run: Run
  onChange: (reframe: Project['reframe']) => void
  onClose: () => void
}

/** De horizontal a vertical, recortando una franja que sigue a quien habla. */
export function VerticalDialog({ project, run, onChange, onClose }: VerticalProps) {
  const find = async () => {
    const reframe = await run(() => window.api.findFraming(project))
    if (!reframe) return
    onChange(reframe)
    onClose()
  }
  const fixed = () => {
    onChange({ keys: [[0, 0.5]], people: [] })
    onClose()
  }
  const usable = canReframe(project.media)

  return (
    <Dialog title="Vertical automático" onClose={onClose}>
      {!usable ? (
        <p>Este video ya es vertical: no hace falta recortarlo.</p>
      ) : (
        <p>
          Recorta una franja 9:16 para Reels, TikTok y Shorts. La cámara sigue a quien mueve la boca y, en la duda, a la cara más grande. Es una
          estimación: en cada línea puedes elegir izquierda, centro o derecha.
        </p>
      )}
      <Actions
        main={
          usable ? (
            <button className="primary" onClick={() => void find()}>
              {project.reframe ? 'Volver a analizar' : 'Seguir a quien habla'}
            </button>
          ) : (
            <button className="primary" onClick={onClose}>
              Entendido
            </button>
          )
        }
        cancel={usable ? <button onClick={onClose}>Cancelar</button> : undefined}
        extra={
          usable &&
          (project.reframe ? (
            <button
              onClick={() => {
                onChange(undefined)
                onClose()
              }}
            >
              Volver a horizontal
            </button>
          ) : (
            <button onClick={fixed}>Solo centrar</button>
          ))
        }
      />
    </Dialog>
  )
}
