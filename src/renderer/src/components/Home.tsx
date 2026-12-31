import { CircleHelp, Film, Settings, Trash2, Upload } from 'lucide-react'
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
import { ask, plural } from '../ui'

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

export function Home({ settings, run, open, onSettings, onHelp, notify, incoming, onIncoming }: Props) {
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

  const start = async () => {
    if (!video) return
    if (!(await replaceExisting())) return
    const result = await run(() => window.api.process(video, options()))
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
        label(`Video ${i + 1} de ${pending.length}: ${next.name}`)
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

  return (
    <main
      className="home"
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDragging(false)}
      onDrop={drop}
    >
      <header>
        <h1>
          <img src={logo} alt="" width={32} height={32} />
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

      {!video ? (
        <>
          <button className={`dropzone ${dragging ? 'dragging' : ''}`} onClick={() => void choose(() => window.api.chooseVideos())}>
            <Upload className="big" />
            <strong>Arrastra un video aquí</strong>
            <span>o haz clic para elegirlo. Puedes elegir varios.</span>
          </button>
          {projects.length > 0 && (
            <section className="recent">
              <h2>Recientes</h2>
              {projects.map((p) => (
                <div key={p.id}>
                  <button className="open" onClick={() => void open(p.id)} title={p.videoPath}>
                    {p.thumbnail ? <img src={p.thumbnail} alt="" /> : <span className="no-thumb">
                      <Film />
                    </span>}
                    <span className="info">
                      <span>{p.name}</span>
                      <small>
                        {formatTime(p.duration).replace(/\.\d+$/, '')} · {plural(p.lines, 'línea', 'líneas')}
                        {p.pending > 0 && <em> · {p.pending} por revisar</em>}
                        {p.missing && <em> · el video se movió</em>}
                      </small>
                    </span>
                    <time>{formatDate(p.updatedAt)}</time>
                  </button>
                  <button className="icon ghost" aria-label={`Eliminar ${p.name}`} title="Eliminar sus subtítulos" onClick={() => void remove(p)}>
                    <Trash2 />
                  </button>
                </div>
              ))}
            </section>
          )}
        </>
      ) : (
        <section className="setup">
          {queued ? (
            <>
              <h2>{videos.length} videos</h2>
              <ul className="queue">
                {videos.map((v) => (
                  <li key={v.videoPath}>
                    {v.name}
                    <small>
                      {formatTime(v.media.duration)}
                      {v.existingProjectId && ' · ya tiene subtítulos: se omite'}
                      {!v.media.audioCodec && ' · no tiene audio: se omite'}
                    </small>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <h2>{video.name}</h2>
              <p className="muted">
                {formatTime(video.media.duration)} · {video.media.width}×{video.media.height}
              </p>
            </>
          )}

          <fieldset>
            <legend>Idioma que se habla en el video</legend>
            {LANGUAGES.map((l) => (
              <label key={l.value}>
                <input type="radio" name="language" checked={language === l.value} onChange={() => setLanguage(l.value)} />
                <span>
                  {l.name}
                  <small>{l.help}</small>
                </span>
              </label>
            ))}
          </fieldset>

          <fieldset>
            <legend>Transcripción</legend>
            <label>
              <input type="radio" checked={engine === 'local'} onChange={() => setEngine('local')} />
              <span>
                En mi computadora
                <small>
                  Gratis y privado.
                  {downloadSize(language, settings.readyLanguages) &&
                    ` La primera vez descarga el modelo de voz (unos ${downloadSize(language, settings.readyLanguages)}).`}
                </small>
              </span>
            </label>
            <label>
              <input type="radio" checked={engine === 'elevenlabs'} disabled={!settings.hasElevenLabsKey} onChange={() => setEngine('elevenlabs')} />
              <span>
                ElevenLabs
                <small>
                  {settings.hasElevenLabsKey ? 'De pago. Envía el audio al servicio.' : 'Requiere una clave en Ajustes.'}
                </small>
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

          <div className="words-per-line">
            <span>Para dónde es</span>
            <div>
              {[...PROFILES, { id: '' as const, name: 'Personalizado' }].map((p) => (
                <button key={p.id} aria-pressed={destination === p.id} onClick={() => setDestination(p.id)}>
                  {p.name}
                </button>
              ))}
            </div>
            <small>{profile ? profile.help : 'Eliges el estilo tú.'}</small>
          </div>

          {!profile && (
            <label className="column">
              Estilo inicial
              <select value={style} onChange={(e) => setStyle(e.target.value)}>
                {styles.map((p) => (
                  <option key={p.name}>{p.name}</option>
                ))}
              </select>
              <small>Define también el largo de las líneas. Puedes cambiar el estilo después.</small>
            </label>
          )}

          <label className="column">
            Nombres y términos especiales (opcional)
            <textarea rows={2} value={glossary} onChange={(e) => setGlossary(e.target.value)} placeholder="Marcas, apellidos, tecnicismos…" />
            <small>Claude y ElevenLabs los usan para escribirlos bien. En tu computadora solo evita que se cambien.</small>
          </label>

          <div className="actions">
            <button onClick={() => setVideos([])}>Volver</button>
            {!queued && video.existingProjectId && <button onClick={() => void open(video.existingProjectId!)}>Abrir los anteriores</button>}
            {queued ? (
              <button className="primary" onClick={() => void startQueue()} disabled={videos.every((v) => v.existingProjectId || !v.media.audioCodec)}>
                Subtitular todos
              </button>
            ) : (
              <button className="primary" onClick={() => void start()} disabled={!video.media.audioCodec}>
                Subtitular
              </button>
            )}
          </div>
          {!queued && (
            <button className="link" onClick={() => void importFile()}>
              Ya tengo los subtítulos: importar un SRT o VTT
            </button>
          )}
          {!queued && !video.media.audioCodec && <p className="muted">Este video no tiene audio.</p>}
        </section>
      )}
    </main>
  )
}
