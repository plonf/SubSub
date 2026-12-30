import { useEffect, useState, type DragEvent } from 'react'
import { PRESETS } from '../../../shared/styles'
import type { Engine, Language, OpenedVideo, ProjectSummary, PublicSettings } from '../../../shared/types'
import type { Run } from '../App'
import logo from '../assets/logo.png'
import { formatTime } from '../time'

interface Props {
  settings: PublicSettings
  run: Run
  open: (id: string, warnings?: string[]) => Promise<void>
  onSettings: () => void
}

export function Home({ settings, run, open, onSettings }: Props) {
  const [video, setVideo] = useState<OpenedVideo | null>(null)
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [dragging, setDragging] = useState(false)
  const [engine, setEngine] = useState<Engine>('local')
  const [review, setReview] = useState(settings.hasAnthropicKey)
  const [translateTo, setTranslateTo] = useState<Language | ''>('')
  const [style, setStyle] = useState(() => localStorage.getItem('style') ?? PRESETS[0].name)
  const [glossary, setGlossary] = useState(() => localStorage.getItem('glossary') ?? '')

  useEffect(() => {
    void window.api.listProjects().then(setProjects)
  }, [])

  const choose = async (get: () => Promise<OpenedVideo | null>) => {
    const chosen = await run(get)
    if (chosen) setVideo(chosen)
  }

  const drop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files[0]
    if (file) void choose(() => window.api.openVideo(window.api.pathForFile(file)))
  }

  const start = async () => {
    if (!video) return
    if (video.existingProjectId && !confirm('Este video ya tiene subtítulos. ¿Reemplazarlos?')) return
    localStorage.setItem('glossary', glossary)
    localStorage.setItem('style', style)
    const result = await run(() =>
      window.api.process(video, { engine, review, translateTo: translateTo || null, style, glossary })
    )
    if (result) await open(result.project.id, result.warnings)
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
          <img src={logo} alt="" width={44} height={44} />
          SubSub
        </h1>
        <button onClick={onSettings}>Ajustes</button>
      </header>

      {!video ? (
        <>
          <button className={`dropzone ${dragging ? 'dragging' : ''}`} onClick={() => void choose(() => window.api.chooseVideo())}>
            <strong>Arrastra un video aquí</strong>
            <span>o haz clic para elegirlo</span>
          </button>
          {projects.length > 0 && (
            <section className="recent">
              <h2>Recientes</h2>
              {projects.slice(0, 8).map((p) => (
                <button key={p.id} onClick={() => void open(p.id)} title={p.videoPath}>
                  <span>{p.name}</span>
                  <time>{new Date(p.updatedAt).toLocaleDateString('es')}</time>
                </button>
              ))}
            </section>
          )}
        </>
      ) : (
        <section className="setup">
          <h2>{video.name}</h2>
          <p className="muted">
            {formatTime(video.media.duration)} · {video.media.width}×{video.media.height}
          </p>

          <fieldset>
            <legend>Transcripción</legend>
            <label>
              <input type="radio" checked={engine === 'local'} onChange={() => setEngine('local')} />
              <span>
                En mi computadora
                <small>
                  Gratis y privado.{!settings.modelDownloaded && ' La primera vez descarga el modelo de voz (unos 490 MB).'}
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

          <label className="column">
            Estilo inicial
            <select value={style} onChange={(e) => setStyle(e.target.value)}>
              {PRESETS.map((p) => (
                <option key={p.name}>{p.name}</option>
              ))}
            </select>
            <small>Define también el largo de las líneas. Puedes cambiar el estilo después.</small>
          </label>

          <label className="column">
            Nombres y términos especiales (opcional)
            <textarea rows={2} value={glossary} onChange={(e) => setGlossary(e.target.value)} placeholder="Marcas, apellidos, tecnicismos…" />
          </label>

          <div className="actions">
            <button onClick={() => setVideo(null)}>Volver</button>
            {video.existingProjectId && <button onClick={() => void open(video.existingProjectId!)}>Abrir los anteriores</button>}
            <button className="primary" onClick={() => void start()} disabled={!video.media.audioCodec}>
              Subtitular
            </button>
          </div>
          {!video.media.audioCodec && <p className="muted">Este video no tiene audio.</p>}
        </section>
      )}
    </main>
  )
}
