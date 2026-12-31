import { Check, CircleHelp, Ellipsis, Film, FolderInput, Settings, Trash2, Upload } from 'lucide-react'
import { useEffect, useState, type DragEvent } from 'react'
import type {
  Destination,
  Engine,
  Language,
  OpenedVideo,
  ProcessResult,
  ProjectSummary,
  PublicSettings,
  SpokenLanguage,
  TranscribeOptions
} from '../../../shared/types'
import type { Run } from '../App'
import logo from '../assets/logo.png'
import { allStyles, corrections, defaultLogo } from '../prefs'
import { applyProfile, PROFILES, profileOf, profileStyle } from '../profiles'
import { formatDate, formatTime } from '../time'
import { ask, MenuButton, plural } from '../ui'
import type { Step } from './Preparing'
import { StyleSample } from './StyleSample'

interface Props {
  settings: PublicSettings
  run: Run
  open: (id: string, warnings?: string[], fresh?: boolean) => Promise<void>
  onSettings: () => void
  onHelp: () => void
  notify: (messages: string[], kind?: 'success' | 'info') => void
  /** Videos soltados sobre el editor, que hay que abrir aquí. */
  incoming: File[]
  onIncoming: () => void
  /** Abrir el selector de videos apenas se pueda. */
  wantsOpen: boolean
  onOpened: () => void
}

const LANGUAGES: { value: SpokenLanguage; name: string; help: string }[] = [
  { value: 'es', name: 'Español', help: 'Corrige las palabras en inglés que se cuelen.' },
  { value: 'en', name: 'Inglés', help: 'Usa un modelo que solo entiende inglés.' },
  { value: 'mixed', name: 'Los dos mezclados', help: 'Para quien alterna entre español e inglés.' }
]

/** Cuánto falta por descargar para transcribir en ese idioma. */
function downloadSize(language: SpokenLanguage, ready: SpokenLanguage[]): string {
  if (ready.includes(language)) return ''
  if (language === 'es') return ready.includes('mixed') ? '430 MB' : '920 MB'
  return language === 'en' ? '480 MB' : '490 MB'
}

export function Home({ settings, run, open, onSettings, onHelp, notify, incoming, onIncoming, wantsOpen, onOpened }: Props) {
  const [videos, setVideos] = useState<OpenedVideo[]>([])
  const video = videos[0]
  const queued = videos.length > 1
  const styles = allStyles()
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [dragging, setDragging] = useState(false)
  const [engine, setEngine] = useState<Engine>('local')
  const [language, setLanguage] = useState<SpokenLanguage>(() => (localStorage.getItem('language') as SpokenLanguage | null) ?? 'es')
  const [review, setReview] = useState(settings.hasAnthropicKey)
  const [translateTo, setTranslateTo] = useState<Language | ''>('')
  const [style, setStyle] = useState(() => localStorage.getItem('style') ?? styles[0].name)
  const [destination, setDestination] = useState<Destination | ''>(() => (localStorage.getItem('destination') as Destination | null) ?? '')
  const profile = profileOf(destination || undefined)
  const [glossary, setGlossary] = useState(() => localStorage.getItem('glossary') ?? '')
  const [more, setMore] = useState(() => localStorage.getItem('moreOptions') === '1')
  /** Proyecto cuyo menú está abierto. */
  const [menu, setMenu] = useState<string | null>(null)

  useEffect(() => {
    void window.api.listProjects().then(setProjects)
  }, [])

  // Al agregar la clave en Ajustes, corregir queda marcado como si ya la hubiera tenido.
  useEffect(() => setReview(settings.hasAnthropicKey), [settings.hasAnthropicKey])

  const remove = async (project: ProjectSummary) => {
    const yes = await ask({ title: `¿Eliminar los subtítulos de «${project.name}»?`, detail: 'El video no se borra.', ok: 'Eliminar' })
    if (!yes) return
    await window.api.deleteProject(project.id)
    setProjects(await window.api.listProjects())
  }

  const choose = async (get: () => Promise<OpenedVideo[]>) => {
    const chosen = await run(get)
    if (chosen?.length) setVideos(chosen)
  }

  const openFiles = (files: File[]) =>
    choose(async () => {
      const opened: OpenedVideo[] = []
      for (const file of files) opened.push(await window.api.openVideo(window.api.pathForFile(file)))
      return opened
    })

  useEffect(() => {
    if (!incoming.length) return
    onIncoming()
    void openFiles(incoming)
  }, [incoming])

  useEffect(() => {
    if (!wantsOpen) return
    onOpened()
    void choose(() => window.api.chooseVideos())
  }, [wantsOpen])

  const drop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    if (event.dataTransfer.files.length) void openFiles([...event.dataTransfer.files])
  }

  const options = (): TranscribeOptions => {
    localStorage.setItem('glossary', glossary)
    localStorage.setItem('style', style)
    localStorage.setItem('language', language)
    localStorage.setItem('destination', destination)
    return { engine, language, review, translateTo: translateTo || null, style: chosenStyle(), glossary, corrections: corrections() }
  }

  const chosenStyle = () => (profile ? profileStyle(profile) : (styles.find((s) => s.name === style) ?? styles[0]).style)

  /** Con un destino elegido, las líneas se reparten como él pide. */
  const adapt = async (result: ProcessResult) => {
    const logo = settings.logo ? defaultLogo() : null
    if (!profile && !logo) return
    let project = result.project
    if (profile) {
      localStorage.setItem('zone', profile.zone)
      project = applyProfile(project, profile)
    }
    await window.api.saveProject(logo ? { ...project, logo } : project)
  }

  const replaceExisting = async () =>
    !video!.existingProjectId ||
    (await ask({ title: 'Este video ya tiene subtítulos', detail: 'Se reemplazan por los nuevos.', ok: 'Reemplazar' }))

  /** Lo que se va a hacer con cada video, para mostrar por dónde va. */
  const steps = (): Step[] => {
    const claude = settings.hasAnthropicKey
    return [
      ...(engine === 'local' && downloadSize(language, settings.readyLanguages)
        ? [{ name: 'Descargar el modelo de voz (solo la primera vez)', match: /modelo/ }]
        : []),
      { name: 'Extraer el audio', match: /Extrayendo/ },
      { name: 'Transcribir', match: /Transcribiendo/ },
      ...(review && claude ? [{ name: 'Revisar el texto', match: /Revisando/ }] : []),
      ...(translateTo && claude ? [{ name: 'Traducir', match: /Traduciendo/ }] : [])
    ]
  }

  const start = async () => {
    if (!video) return
    if (!(await replaceExisting())) return
    const result = await run((label) => {
      label(video.name, video.thumbnail, steps())
      return window.api.process(video, options())
    })
    if (!result) return
    await adapt(result)
    await open(result.project.id, result.warnings, true)
  }

  /** Varios videos, uno tras otro. Los que ya tenían subtítulos no se tocan. */
  const startQueue = async () => {
    const pending = videos.filter((v) => !v.existingProjectId && v.media.audioCodec)
    const chosen = options()
    const report = await run(async (label) => {
      const notes: string[] = []
      let done = 0
      for (const [i, next] of pending.entries()) {
        label(`Video ${i + 1} de ${pending.length}: ${next.name}`, next.thumbnail, steps())
        try {
          const result = await window.api.process(next, chosen)
          await adapt(result)
          const { warnings } = result
          done++
          notes.push(...warnings.map((w) => `${next.name}: ${w}`))
          if (warnings.some((w) => w.startsWith('Se canceló'))) break
        } catch (error) {
          if ((error as Error).message === 'CANCELADO') break
          notes.push(`${next.name}: ${(error as Error).message}`)
        }
      }
      return [`Se subtitularon ${done} de ${pending.length} videos. Están en Recientes.`, ...notes]
    })
    setVideos([])
    setProjects(await window.api.listProjects())
    if (report) notify(report, report.length > 1 ? 'info' : 'success')
  }

  const importFile = async () => {
    if (!video) return
    if (!(await replaceExisting())) return
    const result = await run(() => window.api.importSubtitles(video, chosenStyle()))
    if (!result) return
    // Las líneas de un archivo ya hecho se respetan: solo se marca el destino.
    if (profile) await window.api.saveProject({ ...result.project, destination: profile.id })
    await open(result.project.id, result.warnings)
  }

  const length = (seconds: number) => formatTime(seconds).replace(/\.\d+$/, '')

  /** Lo que se hará con las opciones plegadas, para que nada de pago quede escondido. */
  const summary = [
    engine === 'local' ? 'En tu computadora' : 'ElevenLabs (de pago)',
    review && settings.hasAnthropicKey ? 'corrige Claude (de pago)' : '',
    translateTo && settings.hasAnthropicKey ? `traduce al ${translateTo === 'en' ? 'inglés' : 'español'} (de pago)` : ''
  ]
    .filter(Boolean)
    .join(' · ')

  const size = downloadSize(language, settings.readyLanguages)

  return (
    <main
      className={`home ${dragging ? 'dragging' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDragging(false)}
      onDrop={drop}
    >
      <header className="titlebar">
        <h1>
          <img src={logo} alt="" width={20} height={20} />
          SubSub
        </h1>
        <span className="grow" />
        <button className="ghost" onClick={onHelp}>
          <CircleHelp />
          Ayuda
        </button>
        <button className="ghost" onClick={onSettings}>
          <Settings />
          Ajustes
        </button>
      </header>

      <div className="home-body">
        {!video ? (
          <>
            <button className={`dropzone ${projects.length ? 'small' : ''}`} onClick={() => void choose(() => window.api.chooseVideos())}>
              <Upload className="big" />
              <strong>Arrastra un video aquí</strong>
              <span>o haz clic para elegirlo. Puedes elegir varios.</span>
            </button>
            {projects.length > 0 && (
              <section className="recent">
                <h2>Recientes</h2>
                <ul>
                  {projects.map((p) => (
                    <li
                      key={p.id}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        setMenu(p.id)
                      }}
                    >
                      <button className="open" onClick={() => void open(p.id)} title={p.videoPath}>
                        <span className="thumb">
                          {p.thumbnail ? <img src={p.thumbnail} alt="" /> : <Film />}
                        </span>
                        <span className="name">{p.name}</span>
                        <small>
                          {formatDate(p.updatedAt)} · {length(p.duration)} · {plural(p.lines, 'línea', 'líneas')}
                        </small>
                        <small className={p.pending || p.missing ? 'warning' : 'ok'}>
                          {p.missing ? (
                            'El video se movió'
                          ) : p.pending ? (
                            `${p.pending} por revisar`
                          ) : (
                            <>
                              <Check /> Revisado
                            </>
                          )}
                        </small>
                      </button>
                      <MenuButton
                        compact
                        label={`Más acciones de ${p.name}`}
                        icon={<Ellipsis />}
                        open={menu === p.id}
                        onOpenChange={(on) => setMenu(on ? p.id : null)}
                        items={[
                          { label: 'Abrir', icon: <FolderInput />, onSelect: () => void open(p.id) },
                          { label: 'Eliminar sus subtítulos…', icon: <Trash2 />, onSelect: () => void remove(p), separator: true }
                        ]}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        ) : (
          <section className="setup">
            {queued ? (
              <div>
                <h2>{videos.length} videos</h2>
                <ul className="queue">
                  {videos.map((v) => (
                    <li key={v.videoPath}>
                      {v.name}
                      <small>
                        {length(v.media.duration)}
                        {v.existingProjectId && ' · ya tiene subtítulos: se omite'}
                        {!v.media.audioCodec && ' · no tiene audio: se omite'}
                      </small>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="chosen">
                <span className="thumb">{video.thumbnail ? <img src={video.thumbnail} alt="" /> : <Film />}</span>
                <div>
                  <h2>{video.name}</h2>
                  <p className="muted">
                    {length(video.media.duration)} · {video.media.width}×{video.media.height}
                  </p>
                  <button onClick={() => void importFile()} title="Si ya tienes los subtítulos en un SRT o VTT">
                    <FolderInput />
                    Importar subtítulos…
                  </button>
                </div>
              </div>
            )}

            <div className="field">
              <span id="language">Idioma que se habla</span>
              <div className="segmented" role="radiogroup" aria-labelledby="language">
                {LANGUAGES.map((l) => (
                  <label key={l.value}>
                    <input type="radio" name="language" checked={language === l.value} onChange={() => setLanguage(l.value)} />
                    <span>{l.name}</span>
                  </label>
                ))}
              </div>
              <small>
                {LANGUAGES.find((l) => l.value === language)!.help}
                {engine === 'local' && size && ` La primera vez descarga el modelo de voz (unos ${size}).`}
              </small>
            </div>

            <div className="words-per-line">
              <span>Para dónde es</span>
              <div>
                {[...PROFILES, { id: '' as const, name: 'Personalizado' }].map((p) => (
                  <button key={p.id} aria-pressed={destination === p.id} onClick={() => setDestination(p.id)}>
                    {p.name}
                  </button>
                ))}
              </div>
              <small>{profile ? profile.help : 'Eliges el estilo tú. También define el largo de las líneas.'}</small>
            </div>

            {!profile && (
              <div className="field">
                <span>Estilo</span>
                <div className="presets four">
                  {styles.map((p) => (
                    <button key={p.name} aria-pressed={style === p.name} onClick={() => setStyle(p.name)}>
                      <span className="sample-box">
                        <StyleSample style={p.style} />
                      </span>
                      <small>
                        {style === p.name && <Check />}
                        {p.name}
                      </small>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <details
              className="more"
              open={more}
              onToggle={(e) => {
                setMore(e.currentTarget.open)
                localStorage.setItem('moreOptions', e.currentTarget.open ? '1' : '')
              }}
            >
              <summary>
                Más opciones <small>{summary}</small>
              </summary>
              <div className="choices">
                <fieldset>
                  <legend>Transcripción</legend>
                  <label>
                    <input type="radio" checked={engine === 'local'} onChange={() => setEngine('local')} />
                    <span>
                      En mi computadora
                      <small>Gratis y privado.</small>
                    </span>
                  </label>
                  <label>
                    <input type="radio" checked={engine === 'elevenlabs'} disabled={!settings.hasElevenLabsKey} onChange={() => setEngine('elevenlabs')} />
                    <span>
                      ElevenLabs
                      <small>{settings.hasElevenLabsKey ? 'De pago. Envía el audio al servicio.' : 'Requiere una clave en Ajustes.'}</small>
                    </span>
                  </label>
                </fieldset>

                <fieldset>
                  <legend>Con Claude (de pago, envía el texto)</legend>
                  {!settings.hasAnthropicKey && <p className="muted">Agrega tu clave de Anthropic en Ajustes para corregir y traducir.</p>}
                  <label>
                    <input type="checkbox" checked={review} disabled={!settings.hasAnthropicKey} onChange={(e) => setReview(e.target.checked)} />
                    <span>Corregir ortografía, puntuación y errores de reconocimiento</span>
                  </label>
                  <label className="row">
                    <span>Traducir</span>
                    <select value={translateTo} disabled={!settings.hasAnthropicKey} onChange={(e) => setTranslateTo(e.target.value as Language | '')}>
                      <option value="">No traducir</option>
                      <option value="en">Al inglés</option>
                      <option value="es">Al español</option>
                    </select>
                  </label>
                </fieldset>

                <label className="column">
                  Nombres y términos especiales
                  <textarea rows={2} value={glossary} onChange={(e) => setGlossary(e.target.value)} placeholder="Marcas, apellidos, tecnicismos…" />
                  <small>Claude y ElevenLabs los usan para escribirlos bien. En tu computadora solo evita que se cambien.</small>
                </label>
              </div>
            </details>

            {!queued && !video.media.audioCodec && <p className="warning">Este video no tiene audio.</p>}
            <div className="actions bottom">
              <button onClick={() => setVideos([])}>Volver</button>
              <span className="grow" />
              {!queued && video.existingProjectId && <button onClick={() => void open(video.existingProjectId!)}>Abrir los anteriores</button>}
              {queued ? (
                <button className="primary" autoFocus onClick={() => void startQueue()} disabled={videos.every((v) => v.existingProjectId || !v.media.audioCodec)}>
                  Subtitular todos
                </button>
              ) : (
                <button className="primary" autoFocus onClick={() => void start()} disabled={!video.media.audioCodec}>
                  Subtitular
                </button>
              )}
            </div>
          </section>
        )}
      </div>
    </main>
  )
}
