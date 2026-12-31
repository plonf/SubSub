import type { Cue, Word } from './types'

const PAUSE = 0.7
const MAX_DURATION = 6.5
const MIN_DURATION = 1
const LINGER = 0.2
const GAP = 0.04
export const LOW_CONFIDENCE = 0.75

/** Caracteres que caben en una línea según la forma del video y el tamaño de letra. */
export function maxCharsPerLine(width: number, height: number, fontSize: number): number {
  const px = (fontSize * Math.min(width, height)) / 1080
  const fit = Math.floor((width * 0.9) / (px * 0.55))
  return Math.max(12, Math.min(42, fit))
}

const endsSentence = (w: Word) => /[.!?…]["»”)]?$/.test(w.text)
const endsClause = (w: Word) => /[,;:]["»”)]?$/.test(w.text)
const textOf = (words: Word[]) => words.map((w) => w.text).join(' ')

/** Elige dónde cortar un bloque demasiado largo: puntuación o pausa cerca del final. */
function bestCut(words: Word[]): number {
  let best = words.length
  let bestScore = 0
  for (let i = Math.max(1, Math.floor(words.length * 0.5)); i < words.length; i++) {
    const prev = words[i - 1]
    let score = words[i].start - prev.end
    if (endsSentence(prev)) score += 2
    else if (endsClause(prev)) score += 1
    if (score > bestScore) {
      best = i
      bestScore = score
    }
  }
  return bestScore > 0.15 ? best : words.length
}

export function groupWords(words: Word[], maxChars: number): Word[][] {
  const groups: Word[][] = []
  let current: Word[] = []
  for (const word of words) {
    const last = current[current.length - 1]
    if (last) {
      const paused = word.start - last.end > PAUSE
      const sentence = endsSentence(last) && textOf(current).length >= maxChars * 0.4
      if (paused || sentence) {
        groups.push(current)
        current = []
      }
    }
    current.push(word)
    while (
      current.length > 1 &&
      (textOf(current).length > maxChars * 2 || word.end - current[0].start > MAX_DURATION)
    ) {
      const cut = Math.min(bestCut(current.slice(0, -1)), current.length - 1)
      groups.push(current.slice(0, cut))
      current = current.slice(cut)
    }
  }
  if (current.length) groups.push(current)
  return groups
}

const clean = (text: string) => text.replace(/^[¿¡"«“(]+|[.,;:!?"»”)…]+$/g, '')

export function confidenceDoubts(words: Word[]): string[] {
  const doubts = words
    .filter((w) => w.replaced)
    .map((w) => `Sonaba a inglés: se cambió «${w.replaced}» por «${clean(w.text)}»`)
  // Las palabras cambiadas ya quedan explicadas arriba.
  const unsure = words
    .filter((w) => w.conf < LOW_CONFIDENCE && w.replaced === undefined && !w.alternative)
    .map((w) => clean(w.text))
    .filter(Boolean)
  if (unsure.length) doubts.push(`No se entendió con seguridad: «${unsure.join('», «')}»`)
  for (const w of words) {
    if (w.alternative) doubts.push(`«${clean(w.text)}» también se pudo entender como «${w.alternative}»`)
  }
  return doubts
}

export function buildCues(words: Word[], maxChars: number): Cue[] {
  const groups = groupWords(words, maxChars)
  return groups.map((group, i) => {
    const start = group[0].start
    const spoken = group[group.length - 1].end
    const nextStart = groups[i + 1]?.[0].start ?? Infinity
    const wanted = Math.max(spoken + LINGER, start + MIN_DURATION)
    const end = Math.max(start + 0.1, Math.min(wanted, nextStart - GAP))
    return {
      id: `c${i + 1}`,
      start: round(start),
      end: round(end),
      text: textOf(group),
      words: group,
      doubts: confidenceDoubts(group)
    }
  })
}

/** Reparte un texto en líneas equilibradas. Respeta los saltos puestos a mano. */
export function wrapText(text: string, maxChars: number): string[] {
  if (text.includes('\n')) return text.split('\n')
  if (text.length <= maxChars) return [text]
  const words = text.split(/\s+/)
  let best: string[] | null = null
  let bestScore = Infinity
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ')
    const b = words.slice(i).join(' ')
    if (a.length > maxChars || b.length > maxChars) continue
    const score = Math.abs(a.length - b.length) - (/[.,;:!?…]$/.test(a) ? 8 : 0)
    if (score < bestScore) {
      best = [a, b]
      bestScore = score
    }
  }
  if (best) return best
  const lines = ['']
  for (const word of words) {
    const line = lines[lines.length - 1]
    if (line && line.length + 1 + word.length > maxChars) lines.push(word)
    else lines[lines.length - 1] = line ? `${line} ${word}` : word
  }
  return lines
}

export const round = (seconds: number) => Math.round(seconds * 1000) / 1000
