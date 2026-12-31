import { useEscape } from '../useEscape'
import { useState } from 'react'
import type { ExportKind, Project, Resolution } from '../../../shared/types'
import type { Run } from '../App'
import { Success } from './Success'

const KINDS: { value: ExportKind; name: string; help: string }[] = [
  { value: 'video', name: 'Video subtitulado (MP4)', help: 'Los subtítulos quedan grabados en la imagen.' },
  { value: 'srt', name: 'Subtítulos SRT', help: 'Para YouTube y la mayoría de editores.' },
  { value: 'txt', name: 'Texto con tiempos (TXT)', help: 'Cada línea con su minuto y segundo.' },
  { value: 'plain', name: 'Solo el texto (TXT)', help: 'La transcripción corrida, sin tiempos.' },
  { value: 'vtt', name: 'Subtítulos VTT', help: 'Para páginas web.' },
  { value: 'ass', name: 'Subtítulos ASS', help: 'Conserva la letra y los colores.' }
]

interface Props {
  project: Project
  pending: number
  run: Run
  onClose: () => void
}

export function ExportDialog({ project, pending, run, onClose }: Props) {
  const [kind, setKind] = useState<ExportKind>('video')
  const [resolution, setResolution] = useState<Resolution>('original')
  const [saved, setSaved] = useState('')
  useEscape(onClose)

  const save = async () => {
    setSaved('')
    const path = await run(() => window.api.export({ kind, resolution, project }))
    if (path) setSaved(path)
  }

  return (
    <div className="overlay">
      <div className="dialog">
        <h2>Exportar</h2>
        {saved ? (
          <>
            <div className="done" role="status">
              <Success />
              <p className="ok">¡Listo! Se guardó el archivo.</p>
              <button className="link" onClick={() => void window.api.showInFolder(saved)}>
                Mostrar en la carpeta
              </button>
            </div>
            <div className="actions">
              <button onClick={() => setSaved('')}>Exportar otra cosa</button>
              <button className="primary" autoFocus onClick={onClose}>
                Cerrar
              </button>
            </div>
          </>
        ) : (
          <>
            {pending > 0 && <p className="warning">Quedan {pending} líneas por revisar. Puedes exportar igualmente.</p>}
            <fieldset>
              <legend>Qué exportar</legend>
              {KINDS.map((k) => (
                <label key={k.value}>
                  <input type="radio" name="kind" checked={kind === k.value} onChange={() => setKind(k.value)} />
                  <span>
                    {k.name}
                    <small>{k.help}</small>
                  </span>
                </label>
              ))}
            </fieldset>
            {kind === 'video' && (
              <label className="column">
                Resolución
                <select value={resolution} onChange={(e) => setResolution(e.target.value as Resolution)}>
                  <option value="original">Original</option>
                  <option value="1080">Hasta 1080p</option>
                  <option value="720">Hasta 720p</option>
                </select>
              </label>
            )}
            <div className="actions">
              <button onClick={onClose}>Cerrar</button>
              <button className="primary" onClick={() => void save()}>
                Guardar como…
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
