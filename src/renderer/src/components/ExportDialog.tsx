import { Captions, Clapperboard, FolderOpen } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { rememberExport, type ExportChoice } from '../prefs'
import type { Display, ExportKind, Project, Resolution, Span } from '../../../shared/types'
import type { Export } from '../App'
import { Actions, Dialog, plural } from '../ui'
import { Success } from './Success'

const KINDS: { value: ExportKind; short: string; name: string; help: string }[] = [
  { value: 'video', short: 'video MP4', name: 'Video subtitulado (MP4)', help: 'Los subtítulos quedan grabados en la imagen.' },
  { value: 'srt', short: 'SRT', name: 'Subtítulos SRT', help: 'Para YouTube y la mayoría de editores.' },
  { value: 'txt', short: 'texto con tiempos', name: 'Texto con tiempos (TXT)', help: 'Cada línea con su minuto y segundo.' },
  { value: 'plain', short: 'texto', name: 'Solo el texto (TXT)', help: 'La transcripción corrida, sin tiempos.' },
  { value: 'vtt', short: 'VTT', name: 'Subtítulos VTT', help: 'Para páginas web.' },
  { value: 'ass', short: 'ASS', name: 'Subtítulos ASS', help: 'Conserva la letra, los colores y la animación.' }
]

const VERSIONS: [Display, string][] = [
  ['original', 'Original'],
  ['translation', 'Traducción'],
  ['bilingual', 'Bilingüe']
]

interface Props {
  project: Project
  cuts: Span[]
  pending: number
  onExport: Export
  /** Ya hay una exportación avanzando. */
  exporting: boolean
  /** Lo elegido la última vez, o lo que pide el destino. */
  initial?: ExportChoice
  onReview: () => void
  onClose: () => void
}

/** «video MP4 + SRT», para saber qué hará el botón de un clic. */
export const exportSummary = (choice: ExportChoice) =>
  choice.kinds.map((k) => KINDS.find((x) => x.value === k)!.short).join(' + ')

const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value])

export function ExportDialog({ project, cuts, pending, onExport, exporting, initial, onReview, onClose }: Props) {
  const [kinds, setKinds] = useState<ExportKind[]>(initial?.kinds ?? ['video'])
  const [versions, setVersions] = useState<Display[]>(() => {
    const usable = initial?.versions.filter((v) => v === 'original' || project.translationLanguage)
    return usable?.length ? usable : [project.display]
  })
  const [resolution, setResolution] = useState<Resolution>(initial?.resolution ?? 'original')
  const [cut, setCut] = useState(initial?.cut ?? true)
  const [saved, setSaved] = useState('')
  const files = kinds.length * versions.length
  const [more, setMore] = useState(() => (initial?.kinds ?? []).some((k) => k !== 'video' && k !== 'srt'))

  const [saving, setSaving] = useState(false)
  const mine = useRef(false)
  // En cuanto el video empieza a exportarse, la ventana se quita de en medio.
  useEffect(() => {
    if (exporting && mine.current) onClose()
  }, [exporting])

  const save = async () => {
    mine.current = true
    setSaving(true)
    const request = { kinds, versions, resolution, cut: cut && cuts.length > 0, project }
    const result = await onExport(() => window.api.export(request), files > 1 ? `¡Listo! Se guardaron ${files} archivos.` : '¡Listo! Se guardó el video.')
    mine.current = false
    setSaving(false)
    if (!result) return
    rememberExport(project.destination, { kinds, versions, resolution, cut })
    if (!result.background) setSaved(result.path)
  }

  const check = (k: (typeof KINDS)[number]) => (
    <input type="checkbox" checked={kinds.includes(k.value)} onChange={() => setKinds(toggle(kinds, k.value))} />
  )
  const card = (value: ExportKind, icon: ReactNode, name: string) => {
    const kind = KINDS.find((k) => k.value === value)!
    return (
      <label className="card">
        {check(kind)}
        {icon}
        <strong>{name}</strong>
        <small>{kind.help}</small>
      </label>
    )
  }

  return (
    <Dialog title="Exportar" onClose={onClose}>
      {saved ? (
        <>
          <div className="done" role="status">
            <Success />
            <p className="ok">{files > 1 ? `¡Listo! Se guardaron ${files} archivos.` : '¡Listo! Se guardó el archivo.'}</p>
            <button className="link" onClick={() => setSaved('')}>
              Exportar otra cosa
            </button>
          </div>
          <Actions
            main={
              <button className="primary" autoFocus onClick={() => void window.api.showInFolder(saved)}>
                <FolderOpen />
                Mostrar en la carpeta
              </button>
            }
            cancel={<button onClick={onClose}>Cerrar</button>}
          />
        </>
      ) : (
        <>
          {pending > 0 && (
            <div className="notice">
              <span className="grow">
                Quedan {plural(pending, 'línea', 'líneas')} por revisar. Puedes exportar igualmente.
              </span>
              <button onClick={onReview}>Revisar ahora</button>
            </div>
          )}
          <div className="cards">
            {card('video', <Clapperboard />, 'Video con subtítulos')}
            {card('srt', <Captions />, 'Archivo SRT')}
          </div>
          <details className="more" open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
            <summary>Otros formatos</summary>
            <div className="choices">
              {KINDS.filter((k) => k.value !== 'video' && k.value !== 'srt').map((k) => (
                <label key={k.value}>
                  {check(k)}
                  <span>
                    {k.name}
                    <small>{k.help}</small>
                  </span>
                </label>
              ))}
            </div>
          </details>
          {project.translationLanguage && (
            <fieldset className="inline-options">
              <legend>En qué versiones</legend>
              {VERSIONS.map(([value, name]) => (
                <label key={value}>
                  <input type="checkbox" checked={versions.includes(value)} onChange={() => setVersions(toggle(versions, value))} />
                  <span>{name}</span>
                </label>
              ))}
            </fieldset>
          )}
          {kinds.includes('video') && (
            <label className="column">
              Resolución
              <select value={resolution} onChange={(e) => setResolution(e.target.value as Resolution)}>
                <option value="original">Original</option>
                <option value="1080">Hasta 1080p</option>
                <option value="720">Hasta 720p</option>
              </select>
            </label>
          )}
          {cuts.length > 0 && (
            <label className="inline">
              <input type="checkbox" checked={cut} onChange={(e) => setCut(e.target.checked)} />
              Aplicar {plural(cuts.length, 'recorte', 'recortes')}
            </label>
          )}
          {exporting && <p className="muted">Ya se está exportando. Espera a que termine o cancélalo abajo a la derecha.</p>}
          <Actions
            main={
              <button className="primary" disabled={!files || saving || exporting} onClick={() => void save()}>
                {files > 1 ? `Elegir carpeta (${files} archivos)…` : 'Guardar como…'}
              </button>
            }
            cancel={<button onClick={onClose}>Cancelar</button>}
          />
        </>
      )}
    </Dialog>
  )
}
