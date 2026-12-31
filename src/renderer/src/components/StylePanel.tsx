import { FONTS, PRESETS } from '../../../shared/styles'
import type { Display, Position, SubtitleStyle, Transition } from '../../../shared/types'

interface Props {
  style: SubtitleStyle
  display: Display
  /** `group` junta en un solo paso de deshacer los movimientos de un mismo control. */
  onChange: (style: SubtitleStyle, group?: string) => void
  longLines: number
  onSplitLong: () => void
}

export function StylePanel({ style, display, onChange, longLines, onSplitLong }: Props) {
  const set = <K extends keyof SubtitleStyle>(key: K, value: SubtitleStyle[K]) => onChange({ ...style, [key]: value }, `style-${key}`)

  const slider = (label: string, key: 'fontSize' | 'outlineWidth' | 'shadow' | 'margin' | 'boxOpacity' | 'secondaryScale', min: number, max: number, step = 1) => (
    <label>
      <span>
        {label} <output>{style[key]}</output>
      </span>
      <input type="range" min={min} max={max} step={step} value={style[key]} onChange={(e) => set(key, Number(e.target.value))} />
    </label>
  )

  const color = (label: string, key: 'color' | 'outlineColor' | 'boxColor' | 'secondaryColor') => (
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
      <h2>Estilo</h2>
      <div className="presets">
        {PRESETS.map((p) => (
          <button key={p.name} onClick={() => onChange({ ...p.style })}>
            {p.name}
          </button>
        ))}
      </div>

      {longLines > 0 && (
        <div className="long-lines">
          <span>{longLines === 1 ? 'Una línea ocupa' : `${longLines} líneas ocupan`} más de dos renglones.</span>
          <button onClick={onSplitLong}>Partirlas</button>
        </div>
      )}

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
      {check('Mayúsculas', 'uppercase')}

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
        <select value={style.position} onChange={(e) => set('position', e.target.value as Position)}>
          <option value="bottom">Abajo</option>
          <option value="middle">Centro</option>
          <option value="top">Arriba</option>
        </select>
      </label>
      {style.position !== 'middle' && slider('Distancia al borde (%)', 'margin', 0, 45)}

      <label>
        <span>Transición</span>
        <select value={style.transition} onChange={(e) => set('transition', e.target.value as Transition)}>
          <option value="none">Ninguna</option>
          <option value="fade">Fundido</option>
          <option value="pop">Rebote</option>
          <option value="slide">Deslizar</option>
        </select>
      </label>

      {display === 'bilingual' && (
        <>
          <h3>Segunda línea</h3>
          {color('Color', 'secondaryColor')}
          {slider('Tamaño relativo', 'secondaryScale', 0.5, 1, 0.05)}
        </>
      )}
    </aside>
  )
}
