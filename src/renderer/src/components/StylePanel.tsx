import { Check, X } from 'lucide-react'
import { memo, useState } from 'react'
import { FONTS, PRESETS } from '../../../shared/styles'
import type { Animation, Destination, Display, Position, SubtitleStyle, Transition } from '../../../shared/types'
import { myStyles, saveMyStyles } from '../prefs'
import { PROFILES, type Profile } from '../profiles'
import { StyleSample } from './StyleSample'
import { Tabs } from '../ui'
import { Splitter } from '../panels'

interface Props {
  /** Se arrastró el borde del panel. */
  onResize: (width?: number) => void
  style: SubtitleStyle
  display: Display
  keywords: string
  /** `group` junta en un solo paso de deshacer los movimientos de un mismo control. */
  onChange: (style: SubtitleStyle, group?: string) => void
  onKeywords: (keywords: string) => void
  longLines: number
  onSplitLong: () => void
  onRedistribute: (maxWords: number | null) => void
  destination?: Destination
  onProfile: (profile: Profile) => void
  emojis: boolean
  onEmojis: (on: boolean) => void
  /** Va para redes y sigue siendo horizontal. */
  suggestVertical: boolean
  onVertical: () => void
}

type Tab = 'styles' | 'text' | 'motion'

const TABS: [Tab, string][] = [
  ['styles', 'Estilos'],
  ['text', 'Texto'],
  ['motion', 'Animación']
]

const WORDS: [string, number | null][] = [
  ['1', 1],
  ['3', 3],
  ['5', 5],
  ['Frase', null]
]

export const StylePanel = memo(function StylePanel(props: Props) {
  const { style, display, keywords, onChange, longLines } = props
  const set = <K extends keyof SubtitleStyle>(key: K, value: SubtitleStyle[K]) => onChange({ ...style, [key]: value }, `style-${key}`)
  const [mine, setMine] = useState(myStyles)
  const [name, setName] = useState('')
  const [tab, setTab] = useState<Tab>('styles')

  const keep = (next: typeof mine) => {
    setMine(next)
    saveMyStyles(next)
  }

  const current = JSON.stringify(style)
  /** El estilo en uso se marca, para saber de cuál se parte. */
  const sample = (p: { name: string; style: SubtitleStyle }) => {
    const on = JSON.stringify(p.style) === current
    return (
      <button aria-pressed={on} onClick={() => onChange({ ...p.style })}>
        <span className="sample-box">
          <StyleSample style={p.style} />
        </span>
        <small>
          {on && <Check />}
          {p.name}
        </small>
      </button>
    )
  }

  const save = () => {
    const title = name.trim()
    if (!title || PRESETS.some((p) => p.name === title)) return
    keep([...mine.filter((s) => s.name !== title), { name: title, style }])
    setName('')
  }

  const slider = (label: string, key: 'fontSize' | 'outlineWidth' | 'shadow' | 'margin' | 'boxOpacity' | 'secondaryScale', min: number, max: number, step = 1) => (
    <label>
      <span>
        {label} <output>{style[key]}</output>
      </span>
      <input type="range" min={min} max={max} step={step} value={style[key]} onChange={(e) => set(key, Number(e.target.value))} />
    </label>
  )

  const color = (label: string, key: 'color' | 'outlineColor' | 'boxColor' | 'secondaryColor' | 'highlightColor') => (
    <label className="row">
      <span>{label}</span>
      <input type="color" value={style[key]} onChange={(e) => set(key, e.target.value)} />
    </label>
  )

  const check = (label: string, key: 'bold' | 'uppercase' | 'box') => (
    <label className="row">
      <span>{label}</span>
      <input type="checkbox" checked={style[key]} onChange={(e) => set(key, e.target.checked)} />
    </label>
  )

  return (
    <aside className="style-panel">
      <Splitter side="style" onResize={props.onResize} />
      <Tabs label="Apariencia" tabs={TABS} value={tab} onChange={setTab} />
      <div className="tab-body" role="tabpanel">
        {longLines > 0 && (
          <div className="long-lines">
            <span>{longLines === 1 ? 'Una línea ocupa' : `${longLines} líneas ocupan`} más de dos renglones.</span>
            <button onClick={props.onSplitLong}>Partirlas</button>
          </div>
        )}

        {tab === 'styles' && (
          <>
            <div className="words-per-line">
              <span>Destino</span>
              <div>
                {PROFILES.map((p) => (
                  <button key={p.id} aria-pressed={props.destination === p.id} title={p.help} onClick={() => props.onProfile(p)}>
                    {p.name}
                  </button>
                ))}
              </div>
              <small>Cambia estilo, líneas, zonas y formatos de una vez.</small>
            </div>
            {props.suggestVertical && (
              <div className="long-lines">
                <span>El video es horizontal.</span>
                <button onClick={props.onVertical}>Hacerlo vertical</button>
              </div>
            )}
            <h2>Estilo</h2>
            <div className="presets">
              {PRESETS.map((p) => (
                <div key={p.name}>{sample(p)}</div>
              ))}
              {mine.map((p) => (
                <div key={p.name} className="mine">
                  {sample(p)}
                  <button className="remove" aria-label={`Borrar ${p.name}`} title="Borrar este estilo" onClick={() => keep(mine.filter((s) => s !== p))}>
                    <X />
                  </button>
                </div>
              ))}
            </div>
            {check('Todo en mayúsculas', 'uppercase')}
            <div className="save-style">
              <input placeholder="Nombre de mi estilo" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
              <button onClick={save} disabled={!name.trim()}>
                Guardar
              </button>
            </div>

            <div className="words-per-line">
              <span>Repartir en palabras por subtítulo</span>
              <div>
                {WORDS.map(([label, max]) => (
                  <button key={label} onClick={() => props.onRedistribute(max)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === 'text' && (
          <>
            <label>
              <span>Fuente</span>
              <select value={style.fontFamily} onChange={(e) => set('fontFamily', e.target.value)}>
                {FONTS.map((f) => (
                  <option key={f.family}>{f.family}</option>
                ))}
              </select>
            </label>
            {slider('Tamaño', 'fontSize', 24, 140)}
            {color('Color del texto', 'color')}
            {check('Negrita', 'bold')}

            {check('Fondo detrás del texto', 'box')}
            {style.box ? (
              <>
                {color('Color del fondo', 'boxColor')}
                {slider('Opacidad del fondo', 'boxOpacity', 0.1, 1, 0.05)}
                {slider('Margen del fondo', 'outlineWidth', 0, 20)}
              </>
            ) : (
              <>
                {color('Color del borde', 'outlineColor')}
                {slider('Grosor del borde', 'outlineWidth', 0, 12)}
                {slider('Sombra', 'shadow', 0, 8)}
              </>
            )}

            <label>
              <span>Posición</span>
              <select
                value={style.pos ? 'free' : style.position}
                onChange={(e) => onChange({ ...style, pos: undefined, position: e.target.value as Position }, 'style-position')}
              >
                {style.pos && (
                  <option value="free" disabled>
                    Libre (arrastrada)
                  </option>
                )}
                <option value="bottom">Abajo</option>
                <option value="middle">Centro</option>
                <option value="top">Arriba</option>
              </select>
            </label>
            {!style.pos && style.position !== 'middle' && slider('Distancia al borde (%)', 'margin', 0, 45)}

            {display === 'bilingual' && (
              <>
                <h3>Segunda línea</h3>
                {color('Color', 'secondaryColor')}
                {slider('Tamaño relativo', 'secondaryScale', 0.5, 1, 0.05)}
              </>
            )}
          </>
        )}

        {tab === 'motion' && (
          <>
            <label>
              <span>Por palabra</span>
              <select value={style.animation} onChange={(e) => set('animation', e.target.value as Animation)}>
                <option value="none">Ninguna</option>
                <option value="highlight">Resaltar la que suena</option>
                <option value="karaoke">Karaoke (se va pintando)</option>
                <option value="reveal">Aparecen de una en una</option>
                <option value="bounce">La palabra crece</option>
              </select>
            </label>
            <label>
              <span>Al entrar cada línea</span>
              <select value={style.transition} onChange={(e) => set('transition', e.target.value as Transition)}>
                <option value="none">Ninguna</option>
                <option value="fade">Fundido</option>
                <option value="pop">Rebote</option>
                <option value="slide">Deslizar</option>
              </select>
            </label>
            {(style.animation !== 'none' && style.animation !== 'reveal') || keywords.trim() ? color('Color de resaltado', 'highlightColor') : null}
            <label>
              <span>Palabras clave</span>
              <input placeholder="gratis, secreto, hoy" value={keywords} onChange={(e) => props.onKeywords(e.target.value)} />
              <small>Se resaltan siempre. Sepáralas con comas.</small>
            </label>
            <label className="row">
              <span>Emojis según las palabras</span>
              <input type="checkbox" checked={props.emojis} onChange={(e) => props.onEmojis(e.target.checked)} />
            </label>
          </>
        )}
      </div>
    </aside>
  )
})
