import { useState } from 'react'
import type { ExportKind, Project, Resolution } from '../../../shared/types'
import type { Run } from '../App'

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

  const save = async () => {
    setSaved('')
    const path = await run(() => window.api.export({ kind, resolution, project }))
    if (path) setSaved(path)
  }

  return (
    <div className="overlay">
      <div className="dialog">
        <h2>Exportar</h2>
        {pending > 0 && <p className="warning">Quedan {pending} líneas por revisar. Puedes exportar igualmente.</p>}
        <label className="column">
          Qué exportar
          <select value={kind} onChange={(e) => setKind(e.target.value as ExportKind)}>
            <option value="video">Video MP4 con subtítulos grabados</option>
            <option value="srt">Archivo SRT</option>
            <option value="vtt">Archivo VTT</option>
            <option value="ass">Archivo ASS (conserva el estilo)</option>
          </select>
        </label>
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
        {saved && (
          <p className="ok">
            Listo.{' '}
            <button className="link" onClick={() => void window.api.showInFolder(saved)}>
              Mostrar en la carpeta
            </button>
          </p>
        )}
        <div className="actions">
          <button onClick={onClose}>Cerrar</button>
          <button className="primary" onClick={() => void save()}>
            Guardar como…
          </button>
        </div>
      </div>
    </div>
  )
}
