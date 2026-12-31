import type { CSSProperties } from 'react'

const COLORS = ['#00d2c4', '#ff5a36', '#fbbf24', '#a5b4fc', '#ffffff']
const PIECES = Array.from({ length: 28 }, (_, i) => {
  const angle = (i / 28) * Math.PI * 2
  const reach = 70 + (i % 4) * 22
  return {
    '--x': `${Math.round(Math.cos(angle) * reach)}px`,
    '--y': `${Math.round(Math.sin(angle) * reach)}px`,
    '--turn': `${(i % 2 ? 1 : -1) * (180 + i * 11)}deg`,
    background: COLORS[i % COLORS.length]
  } as CSSProperties
})

/** Marca de verificación que se dibuja, con confeti. */
export function Success() {
  return (
    <div className="success" aria-hidden>
      {PIECES.map((style, i) => (
        <i key={i} style={style} />
      ))}
      <svg viewBox="0 0 52 52" width="64" height="64">
        <circle cx="26" cy="26" r="23" />
        <path d="M15 27l8 8 15-17" />
      </svg>
    </div>
  )
}
