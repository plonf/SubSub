// Dibujos de la guía. Usan los colores del tema, así que valen en claro y en oscuro.
import type { ReactNode } from 'react'

const Picture = ({ children }: { children: ReactNode }) => (
  <svg className="illustration" viewBox="0 0 240 130" role="presentation" aria-hidden>
    {children}
  </svg>
)

/** Una ventana de la app, para situar lo que se explica. */
const Window = () => (
  <>
    <rect className="panel" x="20" y="10" width="200" height="110" rx="10" />
    <circle className="faint" cx="32" cy="21" r="2.5" />
    <circle className="faint" cx="41" cy="21" r="2.5" />
    <circle className="faint" cx="50" cy="21" r="2.5" />
  </>
)

/** Un renglón de texto. */
const Line = ({ x, y, width, kind = 'faint' }: { x: number; y: number; width: number; kind?: string }) => (
  <rect className={kind} x={x} y={y} width={width} height="6" rx="3" />
)

export const ChooseVideo = () => (
  <Picture>
    <Window />
    <rect className="dashed" x="38" y="34" width="164" height="70" rx="8" />
    <g className="drop">
      <rect className="accent" x="94" y="44" width="52" height="36" rx="5" />
      <path className="on-accent" d="M114 54 l14 8 -14 8 z" />
    </g>
    <Line x={86} y={90} width={68} />
  </Picture>
)

export const ChooseLanguage = () => (
  <Picture>
    <Window />
    {[10, 22, 36, 18, 28, 44, 24, 12, 30, 40, 16, 26, 14].map((h, i) => (
      <rect key={i} className="faint" x={50 + i * 11} y={58 - h / 2} width="5" height={h} rx="2.5" />
    ))}
    <rect className="accent" x="42" y="90" width="48" height="18" rx="9" />
    <rect className="soft" x="96" y="90" width="48" height="18" rx="9" />
    <rect className="soft" x="150" y="90" width="48" height="18" rx="9" />
    <Line x={52} y={96} width={28} kind="on-accent" />
    <Line x={106} y={96} width={28} />
    <Line x={160} y={96} width={28} />
  </Picture>
)

export const ReviewLines = () => (
  <Picture>
    <Window />
    <Line x={38} y={38} width={130} />
    <rect className="warn-box" x="32" y="52" width="176" height="28" rx="6" />
    <Line x={42} y={63} width={54} />
    <Line x={102} y={63} width={34} kind="warn" />
    <Line x={142} y={63} width={28} />
    <path className="stroke" d="M181 66 l6 6 11 -12" />
    <Line x={38} y={92} width={150} />
    <Line x={38} y={104} width={96} />
  </Picture>
)

export const ChooseStyle = () => (
  <Picture>
    <Window />
    <rect className="video" x="32" y="32" width="124" height="76" rx="6" />
    <text className="sample" x="94" y="94">
      Así <tspan>se ve</tspan>
    </text>
    {['accent', 'warn', 'text', 'faint'].map((kind, i) => (
      <circle key={kind} className={kind} cx={178 + (i % 2) * 22} cy={46 + Math.floor(i / 2) * 22} r="8" />
    ))}
    <Line x={170} y={92} width={38} />
    <circle className="accent" cx="192" cy="95" r="6" />
  </Picture>
)

export const Export = () => (
  <Picture>
    <Window />
    <rect className="video" x="52" y="34" width="76" height="58" rx="6" />
    <Line x={66} y={78} width={48} kind="text" />
    <path className="stroke" d="M140 63 h30 m-10 -10 l10 10 -10 10" />
    <path className="soft" d="M180 40 h16 l10 10 v36 h-26 z" />
    <Line x={185} y={66} width={16} />
    <Line x={185} y={76} width={12} />
    <rect className="accent" x="86" y="100" width="68" height="12" rx="6" />
  </Picture>
)
