import { Check, PartyPopper, Play, SkipForward, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { suggestions } from '../../../shared/suggestions'
import type { Cue, Display } from '../../../shared/types'

interface Props {
  /** La línea que toca, o nada si ya no queda ninguna. */
  cue: Cue | null
  pending: number
  issues: string[]
  display: Display
  onChange: (cue: Cue) => void
  onConfirm: () => void
  onListen: () => void
  onSkip: () => void
  onExit: () => void
}

/** Recorre solo lo dudoso: se oye cada línea y con dos teclas se avanza. */
export function ReviewPanel({ cue, pending, issues, display, onChange, onConfirm, onListen, onSkip, onExit }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  // El foco vuelve al panel en cada línea para que Intro y espacio actúen sobre ella.
  useEffect(() => panel.current?.focus(), [cue?.id])
  const field = display === 'translation' ? 'translation' : 'text'

  return (
    <div className="review" ref={panel} tabIndex={-1} aria-label="Modo revisión">
      <div className="review-top">
        <strong>Revisión</strong>
        <span className="muted grow">{pending ? `quedan ${pending}` : ''}</span>
        <button className="icon ghost" onClick={onExit} aria-label="Salir de la revisión" title="Salir (Esc)">
          <X />
        </button>
      </div>
      {cue ? (
        <>
          <textarea
            aria-label="Texto"
            rows={3}
            value={(field === 'text' ? cue.text : cue.translation) ?? ''}
            onChange={(e) => onChange({ ...cue, [field]: e.target.value })}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey) return
              e.preventDefault()
              onConfirm()
            }}
          />
          {issues.length > 0 && (
            <ul className="issues">
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          )}
          {suggestions(cue).map((s) => (
            <button key={s.label} className="suggestion" onClick={() => onChange(s.cue)}>
              {s.label}
            </button>
          ))}
          <button className="primary big" onClick={onConfirm}>
            <Check /> Está bien <kbd>Intro</kbd>
          </button>
          <button className="big" onClick={onListen}>
            <Play /> Oír otra vez <kbd>Espacio</kbd>
          </button>
          <button className="ghost" onClick={onSkip} disabled={pending < 2}>
            <SkipForward /> Saltar esta
          </button>
          <p className="muted">Si hay un error, haz clic en el texto, corrígelo y pulsa Intro.</p>
        </>
      ) : (
        <div className="review-done">
          <PartyPopper />
          <p>¡Todo revisado!</p>
          <button className="primary" autoFocus onClick={onExit}>
            Terminar
          </button>
        </div>
      )}
    </div>
  )
}
