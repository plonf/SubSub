// Pantalla de avance al subtitular: qué pasos faltan y en cuál va.
import { Check, Circle, LoaderCircle } from 'lucide-react'
import { useRef } from 'react'
import type { Progress } from '../../../shared/types'

export interface Step {
  name: string
  /** Reconoce las etapas que informa el trabajo y que pertenecen a este paso. */
  match: RegExp
}

interface Props {
  name: string
  picture?: string
  steps: Step[]
  progress: Progress | null
  remaining: string
  onCancel: () => void
}

export function Preparing({ name, picture, steps, progress, remaining, onCancel }: Props) {
  // Una etapa que no se reconoce no hace retroceder la lista.
  const reached = useRef(-1)
  const found = progress ? steps.findIndex((s) => s.match.test(progress.stage)) : -1
  if (found >= 0) reached.current = found
  const at = reached.current
  return (
    <div className="preparing">
      {picture && <img src={picture} alt="" />}
      <h2>{name}</h2>
      <ol>
        {steps.map((step, i) => (
          <li key={step.name} className={i < at ? 'past' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>
            {i < at ? <Check /> : i === at ? <LoaderCircle className="spin" /> : <Circle />}
            {step.name}
          </li>
        ))}
      </ol>
      <p role="status">{progress?.stage ?? 'Un momento…'}</p>
      <progress value={progress?.value ?? undefined} max={1} />
      <span className="muted">{progress?.value != null ? `${Math.round(progress.value * 100)} %${remaining && ` · ${remaining}`}` : '\u00a0'}</span>
      <button onClick={onCancel}>Cancelar</button>
    </div>
  )
}
