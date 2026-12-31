import { useEffect, useRef, useState } from 'react'
import { shownText } from '../../../shared/checks'
import type { Cue, Display } from '../../../shared/types'
import { formatTime, parseTime } from '../time'

interface Props {
  cues: Cue[]
  issues: Map<string, string[]>
  display: Display
  selected: string | null
  active: string | null
  onSelect: (cue: Cue) => void
  onChange: (cue: Cue) => void
  onStart: (cue: Cue) => void
  onEnd: (cue: Cue) => void
  onSplit: (cue: Cue, cursor: number | null) => void
  onMerge: (cue: Cue) => void
  onDelete: (cue: Cue) => void
  onTimes: (cue: Cue, start: number, end: number) => void
  /** Hay traducción en el proyecto: se muestra su campo aunque la línea esté vacía. */
  translated: boolean
  onEditing: () => void
  onConfirm: (cue: Cue) => void
  onListen: (cue: Cue) => void
}

interface TimeProps {
  value: number
  label: string
  onFocus: () => void
  onCommit: (value: number) => void
}

function TimeField({ value, onCommit, onFocus, label }: TimeProps) {
  const [text, setText] = useState(formatTime(value))
  useEffect(() => setText(formatTime(value)), [value])
  const commit = () => {
    const parsed = parseTime(text)
    if (parsed != null && formatTime(parsed) !== formatTime(value)) onCommit(parsed)
    else setText(formatTime(value))
  }
  return (
    <input
      className="time"
      aria-label={label}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onFocus={onFocus}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}

export function CueList(props: Props) {
  const { cues, issues, display, selected, active, translated } = props
  const list = useRef<HTMLOListElement>(null)
  const cursor = useRef<number | null>(null)

  useEffect(() => {
    // El cursor es de la línea en la que se puso, no de la siguiente que se abra.
    cursor.current = null
    list.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  return (
    <ol className="cues" ref={list}>
      {cues.map((cue, i) => {
        const open = selected === cue.id
        const found = issues.get(cue.id) ?? []
        return (
          <li
            key={cue.id}
            data-selected={open}
            className={`${open ? 'selected' : ''} ${active === cue.id ? 'active' : ''} ${found.length ? 'doubt' : ''}`}
            onClick={() => !open && props.onSelect(cue)}
          >
            <div className="meta">
              <span>{i + 1}</span>
              {open ? (
                <>
                  <TimeField label="Inicio" onFocus={props.onEditing} value={cue.start} onCommit={(v) => props.onTimes(cue, v, cue.end)} />
                  <span>→</span>
                  <TimeField label="Fin" onFocus={props.onEditing} value={cue.end} onCommit={(v) => props.onTimes(cue, cue.start, v)} />
                </>
              ) : (
                <span>
                  {formatTime(cue.start)} → {formatTime(cue.end)}
                </span>
              )}
              {found.length > 0 && <span className="badge">Revisar</span>}
              {cue.confirmed && <span className="ok">✓</span>}
            </div>

            {open ? (
              <>
                {/* Primero el texto que se está viendo en el video. */}
                {(display === 'translation' ? ['translation', 'text'] : ['text', 'translation']).map((field) =>
                  field === 'text' ? (
                    <label key={field}>
                      {translated && <small>Original</small>}
                      <textarea
                        aria-label="Texto"
                        rows={2}
                        value={cue.text}
                        onFocus={props.onEditing}
                        onChange={(e) => props.onChange({ ...cue, text: e.target.value })}
                        onSelect={(e) => (cursor.current = e.currentTarget.selectionStart)}
                      />
                    </label>
                  ) : (
                    translated && (
                      <label key={field}>
                        <small>Traducción</small>
                        <textarea
                          aria-label="Traducción"
                          className="translation"
                          rows={2}
                          value={cue.translation ?? ''}
                          onFocus={props.onEditing}
                          onChange={(e) => props.onChange({ ...cue, translation: e.target.value })}
                        />
                      </label>
                    )
                  )
                )}
                {found.length > 0 && (
                  <ul className="issues">
                    {found.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                )}
                <div className="tools">
                  {found.length > 0 && (
                    <button className="primary" onClick={() => props.onConfirm(cue)}>
                      Está bien
                    </button>
                  )}
                  <button onClick={() => props.onListen(cue)} title="Reproduce solo esta línea">
                    ▶ Oír
                  </button>
                  <button onClick={() => props.onStart(cue)} title="Empieza en el punto actual del video">
                    Inicio aquí
                  </button>
                  <button onClick={() => props.onEnd(cue)} title="Termina en el punto actual del video">
                    Fin aquí
                  </button>
                  <button onClick={() => props.onSplit(cue, cursor.current)} title="Divide donde está el cursor del texto">
                    Dividir
                  </button>
                  {i < cues.length - 1 && <button onClick={() => props.onMerge(cue)}>Unir con la siguiente</button>}
                  <button onClick={() => props.onDelete(cue)}>Eliminar</button>
                </div>
              </>
            ) : (
              <p>
                {shownText(cue, display)}
                {display === 'bilingual' && cue.translation && <em>{cue.translation}</em>}
              </p>
            )}
          </li>
        )
      })}
    </ol>
  )
}
