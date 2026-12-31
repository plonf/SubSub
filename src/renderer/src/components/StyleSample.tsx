import type { CSSProperties } from 'react'
import type { SubtitleStyle } from '../../../shared/types'

/** Muestra aproximada de un estilo, para elegirlo sin probarlo. */
export function StyleSample({ style }: { style: SubtitleStyle }) {
  const lit = style.animation !== 'none'
  const outline = style.box ? 'none' : style.outlineColor
  const text: CSSProperties = {
    fontFamily: `'${style.fontFamily}'`,
    fontWeight: style.bold ? 700 : 400,
    textTransform: style.uppercase ? 'uppercase' : 'none',
    color: style.color,
    background: style.box ? style.boxColor : 'transparent',
    textShadow:
      outline === 'none' ? 'none' : [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 2]].map(([x, y]) => `${x}px ${y}px 0 ${outline}`).join(',')
  }
  return (
    <span className="sample" style={text}>
      Así <span style={lit ? { color: style.highlightColor } : undefined}>se ve</span>
    </span>
  )
}
