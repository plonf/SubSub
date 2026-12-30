import type { Cue, Project, SubtitleStyle } from './types'
import { maxCharsPerLine, wrapText } from './segment'

export function assColor(hex: string, opacity = 1): string {
  const [r, g, b] = [1, 3, 5].map((i) => hex.slice(i, i + 2).toUpperCase())
  const alpha = Math.round((1 - opacity) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase()
  return `&H${alpha}${b}${g}${r}`
}

export function assTime(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100))
  const h = Math.floor(cs / 360000)
  const m = Math.floor(cs / 6000) % 60
  const s = Math.floor(cs / 100) % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${h}:${pad(m)}:${pad(s)}.${pad(cs % 100)}`
}

// ASS no tiene escapes: las llaves abren etiquetas y la barra invertida inicia saltos.
const clean = (text: string) => text.replace(/\{/g, '(').replace(/\}/g, ')').replace(/\\/g, '/')

function lines(text: string, maxChars: number, style: SubtitleStyle): string {
  const shown = style.uppercase ? text.toLocaleUpperCase('es') : text
  return wrapText(shown, maxChars).map(clean).join('\\N')
}

function transitionTags(style: SubtitleStyle, width: number, height: number, marginV: number): string {
  switch (style.transition) {
    case 'fade':
      return '{\\fad(180,140)}'
    case 'pop':
      return '{\\fad(60,60)\\fscx75\\fscy75\\t(0,110,\\fscx108\\fscy108)\\t(110,180,\\fscx100\\fscy100)}'
    case 'slide': {
      const x = Math.round(width / 2)
      const y = style.position === 'bottom' ? height - marginV : style.position === 'top' ? marginV : Math.round(height / 2)
      const offset = Math.round(height * 0.03)
      return `{\\fad(120,100)\\move(${x},${y + offset},${x},${y},0,180)}`
    }
    default:
      return ''
  }
}

function dialogue(cue: Cue, project: Project, maxChars: number): string {
  const { style, display, media } = project
  const k = Math.min(media.width, media.height) / 1080
  const marginV = Math.round((style.margin / 100) * media.height)
  let body: string
  if (display === 'bilingual' && cue.translation) {
    const size = Math.round(style.fontSize * k * style.secondaryScale)
    const color = assColor(style.secondaryColor).slice(4)
    const secondMax = Math.round(maxChars / style.secondaryScale)
    body = `${lines(cue.text, maxChars, style)}\\N{\\fs${size}\\1c&H${color}&}${lines(cue.translation, secondMax, style)}`
  } else {
    body = lines(display === 'translation' ? cue.translation || cue.text : cue.text, maxChars, style)
  }
  const tags = transitionTags(style, media.width, media.height, marginV)
  return `Dialogue: 0,${assTime(cue.start)},${assTime(cue.end)},Default,,0,0,0,,${tags}${body}`
}

/** El mismo archivo alimenta la vista previa y el render final. */
export function toAss(project: Project): string {
  const { style, media } = project
  const k = Math.min(media.width, media.height) / 1080
  const size = Math.round(style.fontSize * k)
  const alignment = { bottom: 2, middle: 5, top: 8 }[style.position]
  const marginH = Math.round(media.width * 0.05)
  const marginV = Math.round((style.margin / 100) * media.height)
  // Con fondo se usa BorderStyle 4 de libass: una sola caja por bloque, con BackColour
  // como color y la sombra como margen interior.
  const outlineColor = style.box ? assColor('#000000', 0) : assColor(style.outlineColor)
  const backColor = style.box ? assColor(style.boxColor, style.boxOpacity) : assColor('#000000', 0.5)
  const outline = style.box ? 0 : +(style.outlineWidth * k).toFixed(2)
  const shadow = +((style.box ? style.outlineWidth : style.shadow) * k).toFixed(2)
  const maxChars = maxCharsPerLine(media.width, media.height, style.fontSize)
  const styleLine = [
    'Default',
    style.fontFamily,
    size,
    assColor(style.color),
    assColor(style.color),
    outlineColor,
    backColor,
    style.bold ? -1 : 0,
    0,
    0,
    0,
    100,
    100,
    0,
    0,
    style.box ? 4 : 1,
    outline,
    shadow,
    alignment,
    marginH,
    marginH,
    marginV,
    1
  ].join(',')
  const events = [...project.cues]
    .filter((c) => c.end > c.start && c.text.trim())
    .sort((a, b) => a.start - b.start)
    .map((c) => dialogue(c, project, maxChars))
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${media.width}
PlayResY: ${media.height}
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: None

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: ${styleLine}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`
}
