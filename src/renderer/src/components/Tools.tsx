// Ventanas de las herramientas del editor.
import { Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cutLength, DEFAULT_CUTS } from '../../../shared/cuts'
import { alignScript } from '../../../shared/script'
import type { Clip, Cue, CutSettings, Project, PublishTexts, Resolution, Span } from '../../../shared/types'
import type { Export, Run } from '../App'
import { formatTime, parseTime } from '../time'
import { Actions, Dialog, plural } from '../ui'
import { Success } from './Success'

const seconds = (s: number) => (s < 90 ? `${s.toFixed(0)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`)

export function CutsDialog({ project, cuts, onChange, onClose }: { project: Project; cuts: Span[]; onChange: (s: CutSettings) => void; onClose: () => void }) {
  const settings = project.cuts ?? DEFAULT_CUTS
  const set = (change: Partial<CutSettings>) => onChange({ ...settings, ...change })
  const heard = project.cues.some((c) => c.words.length)
  return (
    <Dialog title="Recortar silencios y muletillas" onClose={onClose}>
      <p className="muted">El video original no se toca. La vista previa salta los recortes y la exportación los aplica.</p>
      <fieldset>
        <label>
          <input type="checkbox" checked={settings.silences} onChange={(e) => set({ silences: e.target.checked })} />
          <span>
            Quitar pausas largas
            <small>Solo donde no se oye nada.</small>
          </span>
        </label>
        {settings.silences && (
          <label className="row">
            <span>Desde {settings.minSilence.toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s</span>
            <input type="range" min={0.5} max={3} step={0.1} value={settings.minSilence} onChange={(e) => set({ minSilence: Number(e.target.value) })} />
          </label>
        )}
        <label>
          <input type="checkbox" checked={settings.fillers} disabled={!heard} onChange={(e) => set({ fillers: e.target.checked })} />
          <span>
            Quitar muletillas («eh», «em», «mmm»)
            <small>Solo las que el reconocedor escribió; a menudo las omite.</small>
          </span>
        </label>
      </fieldset>
      <p role="status">
        {cuts.length
          ? `${plural(cuts.length, 'recorte', 'recortes')}: el video queda ${seconds(cutLength(cuts))} más corto.`
          : 'No hay nada que recortar con estas opciones.'}
      </p>
      <Actions
        main={
          <button className="primary" autoFocus onClick={onClose}>
            Listo
          </button>
        }
      />
    </Dialog>
  )
}

export function ScriptDialog({ cues, onApply, onClose }: { cues: Cue[]; onApply: (cues: Cue[]) => void; onClose: () => void }) {
  const [script, setScript] = useState('')
  const [error, setError] = useState('')
  const apply = () => {
    const result = alignScript(cues, script)
    if (result.match < 0.4) return setError('El guion se parece muy poco a lo que se oye. Comprueba que sea el de este video.')
    onApply(result.cues)
    onClose()
  }
  return (
    <Dialog title="Aplicar un guion" onClose={onClose} className="wide">
      <p className="muted">Pega el texto exacto que se dijo. Los subtítulos toman su ortografía y conservan los tiempos. Puedes deshacerlo.</p>
      <textarea aria-label="Guion" rows={12} autoFocus value={script} onChange={(e) => setScript(e.target.value)} />
      {error && <p className="error">{error}</p>}
      <Actions
        main={
          <button className="primary" disabled={!script.trim()} onClick={apply}>
            Aplicar
          </button>
        }
        cancel={<button onClick={onClose}>Cancelar</button>}
      />
    </Dialog>
  )
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      className="copy"
      onClick={() => void navigator.clipboard.writeText(text).then(() => setDone(true))}
      onBlur={() => setDone(false)}
    >
      {done ? '¡Copiado!' : 'Copiar'}
    </button>
  )
}

interface PublishProps {
  project: Project
  run: Run
  /** Los textos ya pagados se guardan con el proyecto. */
  onTexts: (texts: PublishTexts) => void
  onClose: () => void
}

export function PublishDialog({ project, run, onTexts, onClose }: PublishProps) {
  const texts = project.publish
  const chapters = texts?.chapters.map((c) => `${c.time} ${c.title}`).join('\n') ?? ''
  const block = (title: string, content: string) => (
    <section className="result">
      <h3>
        {title} <Copy text={content} />
      </h3>
      <p>{content}</p>
    </section>
  )
  return (
    <Dialog title="Textos para publicar" onClose={onClose} className="wide">
      {texts ? (
        <>
          {texts.titles.map((t, i) => (
            <div key={t}>{block(`Título ${i + 1}`, t)}</div>
          ))}
          {block('Descripción', texts.description)}
          {block('Hashtags', texts.hashtags.join(' '))}
          {chapters && block('Capítulos (YouTube)', chapters)}
        </>
      ) : (
        <p className="muted">Claude escribe títulos, descripción, hashtags y capítulos a partir de lo que se dice. Se envía el texto y se cobra en tu cuenta de Anthropic.</p>
      )}
      <Actions
        main={
          <button className="primary" onClick={() => void run(() => window.api.publishTexts(project)).then((t) => t && onTexts(t))}>
            {texts ? 'Escribir otros' : 'Escribir los textos'}
          </button>
        }
        cancel={<button onClick={onClose}>Cerrar</button>}
      />
    </Dialog>
  )
}

interface ClipsProps {
  project: Project
  time: number
  /** Los clips propuestos se conservan mientras el video siga abierto. */
  clips: (Clip & { chosen: boolean })[]
  setClips: (clips: (Clip & { chosen: boolean })[]) => void
  hasKey: boolean
  cut: boolean
  run: Run
  onExport: Export
  exporting: boolean
  onPlay: (clip: Clip) => void
  onSettings: () => void
  onClose: () => void
}

export function ClipsDialog({ project, time, clips, setClips, hasKey, cut, run, onExport, exporting, onPlay, onSettings, onClose }: ClipsProps) {
  const [from, setFrom] = useState(formatTime(time))
  const [to, setTo] = useState(formatTime(Math.min(project.media.duration, time + 30)))
  const [resolution, setResolution] = useState<Resolution>('original')
  const [saved, setSaved] = useState('')
  const chosen = clips.filter((c) => c.chosen)

  const add = () => {
    const start = parseTime(from)
    const end = parseTime(to)
    if (start == null || end == null || end - start < 1 || start >= project.media.duration) return
    const clip = { start, end: Math.min(end, project.media.duration), title: `Clip ${clips.length + 1}`, chosen: true }
    setClips([...clips, clip])
  }

  const suggest = async () => {
    if (!hasKey) return onSettings()
    const found = await run(() => window.api.suggestClips(project))
    if (found) setClips([...clips, ...found.map((c) => ({ ...c, chosen: true }))])
  }

  const mine = useRef(false)
  // En cuanto empiezan a exportarse, la ventana se quita de en medio.
  useEffect(() => {
    if (exporting && mine.current) onClose()
  }, [exporting])

  const save = async () => {
    mine.current = true
    const result = await onExport(() => window.api.exportClips(project, chosen, resolution, cut), '¡Listo! Se guardaron los clips.')
    mine.current = false
    if (result && !result.background) setSaved(result.path)
  }

  return (
    <Dialog title="Sacar clips" onClose={onClose} className="wide">
      {saved && (
        <div className="done" role="status">
          <Success />
          <p className="ok">¡Listo! Se guardaron los clips.</p>
          <button className="link" onClick={() => void window.api.showInFolder(saved)}>
            Mostrar en la carpeta
          </button>
        </div>
      )}
      <button onClick={() => void suggest()}>{hasKey ? 'Que Claude proponga los mejores momentos (de pago)' : 'Para que Claude los proponga, agrega tu clave'}</button>
      <div className="range">
        <label>
          Desde <input className="time" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          Hasta <input className="time" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button onClick={add}>Agregar</button>
      </div>
      <ul className="clips">
        {clips.map((clip, i) => (
          <li key={i}>
            <input
              type="checkbox"
              aria-label={`Exportar ${clip.title}`}
              checked={clip.chosen}
              onChange={(e) => setClips(clips.map((c, j) => (j === i ? { ...c, chosen: e.target.checked } : c)))}
            />
            <div>
              <input aria-label="Título" value={clip.title} onChange={(e) => setClips(clips.map((c, j) => (j === i ? { ...c, title: e.target.value } : c)))} />
              <small>
                {formatTime(clip.start)} → {formatTime(clip.end)} · {seconds(clip.end - clip.start)}
                {clip.reason && ` · ${clip.reason}`}
              </small>
            </div>
            <button className="icon" title="Ver en la vista previa" aria-label={`Ver ${clip.title}`} onClick={() => onPlay(clip)}>
              <Play />
            </button>
          </li>
        ))}
      </ul>
      <label className="column">
        Resolución
        <select value={resolution} onChange={(e) => setResolution(e.target.value as Resolution)}>
          <option value="original">Original</option>
          <option value="1080">Hasta 1080p</option>
          <option value="720">Hasta 720p</option>
        </select>
      </label>
      <Actions
        main={
          <button className="primary" disabled={!chosen.length || exporting} onClick={() => void save()}>
            Exportar {chosen.length || ''} {chosen.length === 1 ? 'clip' : 'clips'}…
          </button>
        }
        cancel={<button onClick={onClose}>Cerrar</button>}
      />
    </Dialog>
  )
}
