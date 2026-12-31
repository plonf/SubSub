import type { Cue, Point, Project, SubtitleStyle } from './types'
import { maxCharsPerLine, wrapText } from './segment'
import { bare, timedWords, tokens } from './timing'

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

const color = (hex: string) => assColor(hex).slice(4)

export const keywordSet = (keywords = '') => new Set(keywords.split(/[,\n]+/).flatMap(tokens).map(bare).filter(Boolean))

/** Texto repartido en renglones; `decorate` puede envolver cada palabra en etiquetas. */
function lines(text: string, maxChars: number, style: SubtitleStyle, decorate?: (word: string, index: number) => string): string {
  const shown = style.uppercase ? text.toLocaleUpperCase('es') : text
  let index = 0
  return wrapText(shown, maxChars)
    .map((line) => {
      if (!decorate) return clean(line)
      return tokens(line)
        .map((word) => decorate(clean(word), index++))
        .join(' ')
    })
    .join('\\N')
}

/** Etiquetas de cada palabra según la animación; `now` es la palabra que está sonando. */
function decorator(style: SubtitleStyle, keywords: Set<string>, now: number) {
  if (style.animation === 'none' && !keywords.size) return undefined
  const base = `\\1c&H${color(style.color)}&`
  const marked = `\\1c&H${color(style.highlightColor)}&`
  return (word: string, index: number) => {
    const key = keywords.has(bare(word))
    const current = index === now
    if (style.animation === 'reveal' && index > now) {
      // Se oculta sin quitarla, para que el texto no se mueva al aparecer.
      const shadow = style.box ? ['', ''] : ['\\4a&HFF&', '\\4a&H7F&']
      return `{\\1a&HFF&\\3a&HFF&${shadow[0]}}${word}{\\1a&H00&\\3a&H00&${shadow[1]}}`
    }
    const spoken = style.animation === 'karaoke' && index <= now
    const lit = key || spoken || (current && (style.animation === 'highlight' || style.animation === 'bounce'))
    const grow = current && style.animation === 'bounce'
    if (!lit && !grow) return word
    return `{${marked}${grow ? '\\fscx110\\fscy110' : ''}}${word}{${base}${grow ? '\\fscx100\\fscy100' : ''}}`
  }
}

/** Transición de entrada y salida; en una línea animada se reparte entre su primer y último tramo. */
function transitionTags(
  style: SubtitleStyle,
  pos: Point | undefined,
  width: number,
  height: number,
  marginV: number,
  first: boolean,
  last: boolean
): string {
  const fade = (into: number, out: number) => (first || last ? `\\fad(${first ? into : 0},${last ? out : 0})` : '')
  let tags = ''
  switch (style.transition) {
    case 'fade':
      tags = fade(180, 140)
      break
    case 'pop':
      tags = fade(60, 60)
      // El rebote choca con la animación que ya agranda palabras.
      if (first && style.animation !== 'bounce') {
        tags += '\\fscx75\\fscy75\\t(0,110,\\fscx108\\fscy108)\\t(110,180,\\fscx100\\fscy100)'
      }
      break
    case 'slide': {
      tags = fade(120, 100)
      break
    }
  }
  const slides = first && style.transition === 'slide'
  if (pos || slides) {
    const x = Math.round(pos ? pos.x * width : width / 2)
    const rest = style.position === 'bottom' ? height - marginV : style.position === 'top' ? marginV : Math.round(height / 2)
    const y = Math.round(pos ? pos.y * height : rest)
    // Con sitio propio, el punto es el centro del texto.
    if (pos) tags += '\\an5'
    tags += slides ? `\\move(${x},${y + Math.round(height * 0.03)},${x},${y},0,180)` : `\\pos(${x},${y})`
  }
  return tags && `{${tags}}`
}

function dialogues(cue: Cue, project: Project, maxChars: number, keywords: Set<string>): string[] {
  const { display, media } = project
  // Con colores por persona, el de la línea es el suyo.
  const voice = cue.speaker === undefined ? undefined : project.speakers?.[cue.speaker]?.color
  const style = voice ? { ...project.style, color: voice } : project.style
  const k = Math.min(media.width, media.height) / 1080
  const marginV = Math.round((style.margin / 100) * media.height)
  const bilingual = display === 'bilingual' && !!cue.translation
  const main = display === 'translation' ? cue.translation || cue.text : cue.text
  let second = ''
  if (bilingual) {
    const size = Math.round(style.fontSize * k * style.secondaryScale)
    const secondMax = Math.round(maxChars / style.secondaryScale)
    second = `\\N{\\fs${size}\\1c&H${color(style.secondaryColor)}&}${lines(cue.translation!, secondMax, style)}`
  }

  // Sin animación basta un evento; con ella, uno por cada palabra que suena.
  const starts =
    style.animation === 'none' ? [cue.start] : timedWords(cue, main).map((w, i) => (i ? w.start : cue.start))
  if (!starts.length) starts.push(cue.start)
  const events = starts
    .map((start, word) => ({ start, end: starts[word + 1] ?? cue.end, word }))
    // Dos palabras en el mismo instante no dan para un evento propio.
    .filter((e) => Math.round(e.end * 100) > Math.round(e.start * 100))

  return events.map((event, i) => {
    const now = style.animation === 'none' ? -1 : event.word
    const tags = transitionTags(style, cue.pos ?? style.pos, media.width, media.height, marginV, i === 0, i === events.length - 1)
    const own = voice ? `{\\1c&H${color(voice)}&}` : ''
    const body = own + lines(main, maxChars, style, decorator(style, keywords, now)) + second
    return `Dialogue: 0,${assTime(event.start)},${assTime(event.end)},Default,,0,0,0,,${tags}${body}`
  })
}

/** Dónde cae aproximadamente una línea, en fracciones del video: para arrastrarla y avisar de lo que la tapa. */
export function subtitleBox(cue: Cue, project: Project): { x: number; y: number; width: number; height: number } {
  const { style, display, media } = project
  const k = Math.min(media.width, media.height) / 1080
  const size = style.fontSize * k
  const maxChars = maxCharsPerLine(media.width, media.height, style.fontSize)
  const main = wrapText(display === 'translation' ? cue.translation || cue.text : cue.text, maxChars)
  const second = display === 'bilingual' && cue.translation ? wrapText(cue.translation, Math.round(maxChars / style.secondaryScale)) : []
  const widest = Math.max(1, ...main.map((l) => l.length), ...second.map((l) => l.length * style.secondaryScale))
  const height = Math.min(1, ((main.length + second.length * style.secondaryScale) * size * 1.25) / media.height)
  const width = Math.min(0.9, (widest * size * 0.55) / media.width)
  const at = cue.pos ?? style.pos
  const margin = style.margin / 100
  const y = at ? at.y : style.position === 'bottom' ? 1 - margin - height / 2 : style.position === 'top' ? margin + height / 2 : 0.5
  return { x: at?.x ?? 0.5, y, width, height }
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
  const keywords = keywordSet(project.keywords)
  const events = [...project.cues]
    .filter((c) => c.end > c.start && c.text.trim())
    .sort((a, b) => a.start - b.start)
    .flatMap((c) => dialogues(c, project, maxChars, keywords))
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
