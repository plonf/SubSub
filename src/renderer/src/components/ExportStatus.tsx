import { FolderOpen, X } from 'lucide-react'
import type { Progress } from '../../../shared/types'
import { Success } from './Success'

export type ExportState = { progress: Progress; remaining: string } | { path: string; done: string }

/** El avance de la exportación en una esquina, para seguir trabajando mientras tanto. */
export function ExportStatus({ state, onClose }: { state: ExportState; onClose: () => void }) {
  if ('progress' in state) {
    const { stage, value } = state.progress
    return (
      <div className="export-status" role="status">
        <strong>{stage}</strong>
        <progress value={value ?? undefined} max={1} />
        <div className="actions">
          <span className="muted grow">
            {value != null && `${Math.round(value * 100)} %`}
            {state.remaining && ` · ${state.remaining}`}
          </span>
          <button onClick={() => void window.api.cancelExport()}>Cancelar</button>
        </div>
      </div>
    )
  }
  return (
    <div className="export-status done" role="status">
      <button className="icon ghost close" aria-label="Cerrar" onClick={onClose}>
        <X />
      </button>
      <Success />
      <strong>{state.done}</strong>
      <small>{state.path.split(/[\\/]/).pop()}</small>
      <button className="primary" onClick={() => void window.api.showInFolder(state.path)}>
        <FolderOpen />
        Mostrar en la carpeta
      </button>
    </div>
  )
}
