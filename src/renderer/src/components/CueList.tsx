import { ArrowRightFromLine, ArrowRightToLine, Check, Combine, Ellipsis, Play, Smile, SquareSplitHorizontal, Trash2 } from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import { shownText } from '../../../shared/checks'
import { learnable, pattern, type Match } from '../../../shared/replace'
import { LOW_CONFIDENCE } from '../../../shared/segment'
import { suggestions } from '../../../shared/suggestions'
import { EMOJIS } from '../../../shared/emoji'
import type { Correction, Cue, Display, Speaker } from '../../../shared/types'
import { bare } from '../../../shared/timing'
import { formatTime, parseTime } from '../time'
import { MenuButton, type MenuItem } from '../ui'

interface Props {
  /** Si está, solo se ven estas líneas. */
  only?: Set<string>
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
  onLearn: (correction: Correction) => void
  emojis: boolean
  speakers?: Speaker[]
  /** Centros del encuadre vertical, si el video se está recortando. */
  sides?: { left: number; center: number; right: number }
  /** Lo que se está buscando, para marcarlo, y en qué coincidencia se está. */
  find?: string
  match?: Match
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

/** El texto de una línea cerrada, con las palabras dudosas subrayadas. */
function Marked({ cue }: { cue: Cue }) {
  const weak = new Set(cue.words.filter((w) => w.conf < LOW_CONFIDENCE || w.alternative).map((w) => bare(w.text)))
  if (cue.confirmed || !cue.doubts.length || !weak.size) return <>{cue.text}</>
  return (
    <>
      {cue.text.split(/(\s+)/).map((part, i) => (weak.has(bare(part)) && bare(part) ? <u key={i}>{part}</u> : part))}
    </>
  )
}

/** Marca lo buscado; `current` es la posición de la coincidencia en la que se está. */
function Found({ text, find, current }: { text: string; find: string; current: number | null }) {
  const re = pattern(find)
  if (!re) return <>{text}</>
  const parts: React.ReactNode[] = []
  let from = 0
  let n = 0
  for (const found of text.matchAll(re)) {
    parts.push(text.slice(from, found.index))
    parts.push(
      <mark key={n} className={n === current ? 'current' : ''}>
        {found[0]}
      </mark>
    )
    from = found.index + found[0].length
    n++
  }
  parts.push(text.slice(from))
  return <>{parts}</>
}

/** Se redibuja solo cuando cambia algo de la lista, no en cada cuadro del video. */
export const CueList = memo(function CueList(props: Props) {
  const { cues, issues, display, selected, active, translated } = props
  const first = props.only ? cues.find((c) => props.only!.has(c.id))?.id : cues[0]?.id
  const list = useRef<HTMLOListElement>(null)
  const cursor = useRef<number | null>(null)
  /** Texto que había al empezar a escribir, para aprender de la corrección. */
  const before = useRef('')
  /** Línea cuyo menú de más acciones está abierto. */
  const [menu, setMenu] = useState<string | null>(null)
  /** Al avanzar con Enter, la línea siguiente queda lista para escribir. */
  const advancing = useRef(false)

  useEffect(() => {
    // El cursor es de la línea en la que se puso, no de la siguiente que se abra.
    cursor.current = null
    list.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const actions = (cue: Cue, i: number): MenuItem[] => [
    ...(i < cues.length - 1 ? [{ label: 'Unir con la siguiente', icon: <Combine />, onSelect: () => props.onMerge(cue) }] : []),
    ...(!props.emojis && cue.emoji === undefined
      ? [{ label: 'Poner un emoji', icon: <Smile />, onSelect: () => props.onChange({ ...cue, emoji: EMOJIS[0].code }) }]
      : []),
    { label: 'Eliminar la línea', icon: <Trash2 />, onSelect: () => props.onDelete(cue), separator: true }
  ]

  return (
    <ol className="cues" ref={list}>
      {cues.map((cue, i) => {
        // Con el filtro puesto se saltan líneas, pero cada una conserva su número.
        if (props.only && !props.only.has(cue.id)) return null
        const open = selected === cue.id
        const found = issues.get(cue.id) ?? []
        return (
          <li
            key={cue.id}
            data-selected={open}
            // Con Tab se llega a la línea elegida y con las flechas se recorre la lista.
            tabIndex={open || (!selected && cue.id === first) ? 0 : -1}
            aria-current={open || undefined}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.target !== e.currentTarget) return
              e.preventDefault()
              e.currentTarget.querySelector('textarea')?.focus()
            }}
            className={`${open ? 'selected' : ''} ${active === cue.id ? 'active' : ''} ${found.length ? 'doubt' : ''}`}
            onClick={() => !open && props.onSelect(cue)}
            onContextMenu={(e) => {
              // En los campos de texto queda el menú de copiar y pegar.
              if ((e.target as HTMLElement).matches('textarea, input')) return
              e.preventDefault()
              if (!open) props.onSelect(cue)
              setMenu(cue.id)
            }}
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
              {cue.speaker !== undefined && props.speakers?.[cue.speaker] && (
                <span className="who">
                  <i style={{ background: props.speakers[cue.speaker].color }} />
                  {props.speakers[cue.speaker].name}
                </span>
              )}
              {found.length > 0 && <span className="badge">Revisar</span>}
              {cue.confirmed && <Check className="ok" aria-label="Confirmada" />}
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
                        ref={(el) => {
                          if (el && advancing.current) {
                            advancing.current = false
                            el.focus()
                          }
                        }}
                        onFocus={() => {
                          before.current = cue.text
                          props.onEditing()
                        }}
                        onBlur={(e) => {
                          const correction = learnable(before.current, e.currentTarget.value)
                          if (correction) props.onLearn(correction)
                        }}
                        onKeyDown={(e) => {
                          // Enter pasa a la siguiente; con Mayús escribe un salto de línea.
                          if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey) return
                          e.preventDefault()
                          e.currentTarget.blur()
                          const next = cues[i + 1]
                          if (next) {
                            advancing.current = true
                            props.onSelect(next)
                          }
                        }}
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
                {props.find?.trim() && (
                  // El campo de texto no se puede marcar por dentro: se repite debajo.
                  <p className="found">
                    <Found text={cue.text} find={props.find} current={props.match?.cueId === cue.id && props.match.field === 'text' ? props.match.nth : null} />
                    {cue.translation && (
                      <em>
                        <Found
                          text={cue.translation}
                          find={props.find}
                          current={props.match?.cueId === cue.id && props.match.field === 'translation' ? props.match.nth : null}
                        />
                      </em>
                    )}
                  </p>
                )}
                {found.length > 0 && (
                  <ul className="issues">
                    {found.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                )}
                {suggestions(cue).map((s) => (
                  <button key={s.label} className="suggestion" onClick={() => props.onChange(s.cue)}>
                    {s.label}
                  </button>
                ))}
                <div className="tools">
                  {found.length > 0 && (
                    <button className="primary" onClick={() => props.onConfirm(cue)}>
                      Está bien
                    </button>
                  )}
                  <button onClick={() => props.onListen(cue)} title="Reproduce solo esta línea">
                    <Play /> Oír
                  </button>
                  <button
                    className="icon"
                    onClick={() => props.onStart(cue)}
                    aria-label="Inicio aquí"
                    title="Inicio aquí: empieza en el punto actual del video (I)"
                  >
                    <ArrowRightFromLine />
                  </button>
                  <button
                    className="icon"
                    onClick={() => props.onEnd(cue)}
                    aria-label="Fin aquí"
                    title="Fin aquí: termina en el punto actual del video (O)"
                  >
                    <ArrowRightToLine />
                  </button>
                  <button
                    className="icon"
                    onClick={() => props.onSplit(cue, cursor.current)}
                    aria-label="Dividir"
                    title="Dividir donde está el cursor del texto"
                  >
                    <SquareSplitHorizontal />
                  </button>
                  <span className="grow" />
                  <MenuButton
                    compact
                    label="Más acciones"
                    icon={<Ellipsis />}
                    open={menu === cue.id}
                    onOpenChange={(on) => setMenu(on ? cue.id : null)}
                    items={actions(cue, i)}
                  />
                </div>
                {(props.emojis || cue.emoji !== undefined || props.sides || props.speakers) && (
                  <div className="extras">
                    {(props.emojis || cue.emoji !== undefined) && (
                      <select
                        aria-label="Emoji"
                        title="Emoji de esta línea"
                        value={cue.emoji === undefined ? 'auto' : cue.emoji || 'none'}
                        onChange={(e) =>
                          props.onChange({ ...cue, emoji: e.target.value === 'auto' ? undefined : e.target.value === 'none' ? '' : e.target.value })
                        }
                      >
                        <option value="auto">{props.emojis ? 'Emoji automático' : 'Sin emoji'}</option>
                        {props.emojis && <option value="none">Sin emoji aquí</option>}
                        {EMOJIS.map((item) => (
                          <option key={item.code} value={item.code}>
                            {item.char}
                          </option>
                        ))}
                      </select>
                    )}
                    {props.sides && (
                      <select
                        aria-label="Encuadre"
                        title="Qué parte del video se ve mientras dura esta línea"
                        value={cue.focus === undefined ? '' : (Object.entries(props.sides).find(([, x]) => x === cue.focus)?.[0] ?? 'center')}
                        onChange={(e) =>
                          props.onChange({ ...cue, focus: e.target.value ? props.sides![e.target.value as 'left' | 'center' | 'right'] : undefined })
                        }
                      >
                        <option value="">Encuadre automático</option>
                        <option value="left">Encuadre: izquierda</option>
                        <option value="center">Encuadre: centro</option>
                        <option value="right">Encuadre: derecha</option>
                      </select>
                    )}
                    {props.speakers && (
                      <select
                        aria-label="Persona"
                        title="Quién dice esta línea"
                        value={cue.speaker ?? ''}
                        onChange={(e) => props.onChange({ ...cue, speaker: e.target.value ? Number(e.target.value) : undefined })}
                      >
                        <option value="">Sin persona</option>
                        {props.speakers.map((s, i) => (
                          <option key={i} value={i}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </>
            ) : (
              <p>
                {props.find?.trim() ? (
                  <Found
                    text={shownText(cue, display === 'translation' ? display : 'original')}
                    find={props.find}
                    current={props.match?.cueId === cue.id && (props.match.field === 'translation') === (display === 'translation') ? props.match.nth : null}
                  />
                ) : display === 'translation' ? (
                  shownText(cue, display)
                ) : (
                  <Marked cue={cue} />
                )}
                {display === 'bilingual' && cue.translation && <em>{cue.translation}</em>}
              </p>
            )}
          </li>
        )
      })}
    </ol>
  )
})
