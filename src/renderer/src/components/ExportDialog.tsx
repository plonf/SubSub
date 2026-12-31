import { useState } from 'react'
import type { Display, ExportKind, Project, Resolution, Span } from '../../../shared/types'
import type { Run } from '../App'
import { Actions, Dialog, plural } from '../ui'
import { Success } from './Success'

const KINDS: { value: ExportKind; name: string; help: string }[] = [
  { value: 'video', name: 'Video subtitulado (MP4)', help: 'Los subtítulos quedan grabados en la imagen.' },
  { value: 'srt', name: 'Subtítulos SRT', help: 'Para YouTube y la mayoría de editores.' },
  { value: 'txt', name: 'Texto con tiempos (TXT)', help: 'Cada línea con su minuto y segundo.' },
  { value: 'plain', name: 'Solo el texto (TXT)', help: 'La transcripción corrida, sin tiempos.' },
  { value: 'vtt', name: 'Subtítulos VTT', help: 'Para páginas web.' },
  { value: 'ass', name: 'Subtítulos ASS', help: 'Conserva la letra, los colores y la animación.' }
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
  run: Run
  onClose: () => void
}

const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value])

export function ExportDialog({ project, cuts, pending, run, onClose }: Props) {
  const [kinds, setKinds] = useState<ExportKind[]>(['video'])
  const [versions, setVersions] = useState<Display[]>([project.display])
  const [resolution, setResolution] = useState<Resolution>('original')
  const [cut, setCut] = useState(true)
  const [saved, setSaved] = useState('')
  const files = kinds.length * versions.length

  const save = async () => {
    const path = await run(() => window.api.export({ kinds, versions, resolution, cut: cut && cuts.length > 0, project }))
    if (path) setSaved(path)
  }

  return (
    <Dialog title="Exportar" onClose={onClose}>
        {saved ? (
          <>
            <div className="done" role="status">
              <Success />
              <p className="ok">{files > 1 ? `¡Listo! Se guardaron ${files} archivos.` : '¡Listo! Se guardó el archivo.'}</p>
              <button className="link" onClick={() => void window.api.showInFolder(saved)}>
                Mostrar en la carpeta
              </button>
            </div>
            <Actions
              main={
                <button className="primary" autoFocus onClick={onClose}>
                  Cerrar
                </button>
              }
              cancel={<button onClick={() => setSaved('')}>Exportar otra cosa</button>}
            />
          </>
        ) : (
          <>
            {pending > 0 && <p className="warning">Quedan {plural(pending, 'línea', 'líneas')} por revisar. Puedes exportar igualmente.</p>}
            <fieldset>
              <legend>Qué exportar (puedes marcar varios)</legend>
              {KINDS.map((k) => (
                <label key={k.value}>
                  <input type="checkbox" checked={kinds.includes(k.value)} onChange={() => setKinds(toggle(kinds, k.value))} />
                  <span>
                    {k.name}
                    <small>{k.help}</small>
                  </span>
                </label>
              ))}
            </fieldset>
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
            <Actions
              main={
                <button className="primary" disabled={!files} onClick={() => void save()}>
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
