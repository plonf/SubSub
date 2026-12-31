// Relaciona el texto de una línea (quizá ya corregido) con los momentos en que se oyó cada palabra.
import type { Cue } from './types'

export interface Timed {
  text: string
  start: number
  end: number
}

export const tokens = (text: string) => text.split(/\s+/).filter(Boolean)

/** La palabra sin tildes, signos ni mayúsculas, para compararla. */
export const bare = (word: string) =>
  word
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase()

/** Parejas de posiciones de la subsecuencia común más larga. */
export function commonPairs(a: string[], b: string[]): [number, number][] {
  const pairs: [number, number][] = []
  let from = 0
  let to = 0
  // Las puntas iguales se emparejan directo: la tabla solo cubre lo que cambió.
  while (from < a.length && from < b.length && a[from] === b[from]) pairs.push([from, from++])
  while (to < a.length - from && to < b.length - from && a[a.length - 1 - to] === b[b.length - 1 - to]) to++
  const x = a.slice(from, a.length - to)
  const y = b.slice(from, b.length - to)
  const width = y.length + 1
  const table = new Uint32Array((x.length + 1) * width)
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      table[i * width + j] =
        x[i] === y[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1])
    }
  }
  for (let i = 0, j = 0; i < x.length && j < y.length; ) {
    if (x[i] === y[j]) pairs.push([from + i++, from + j++])
    else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i++
    else j++
  }
  for (let k = to; k > 0; k--) pairs.push([a.length - k, b.length - k])
  return pairs
}

/**
 * Momento de cada palabra de `text` dentro de la línea. Las que coinciden con lo
 * oído usan su tiempo; las demás se reparten en el hueco según su largo.
 */
export function timedWords(cue: Cue, text = cue.text): Timed[] {
  const list = tokens(text)
  const heard = cue.words
  const anchors = new Map<number, Timed>()
  if (text === cue.text) {
    for (const [i, j] of commonPairs(list.map(bare), heard.map((w) => bare(w.text)))) {
      const word = heard[j]
      if (word.start >= cue.start - 0.05 && word.start < cue.end) anchors.set(i, word)
    }
  }
  const out: Timed[] = []
  let at = cue.start
  for (let i = 0; i < list.length; ) {
    const anchor = anchors.get(i)
    if (anchor) {
      const start = Math.min(cue.end, Math.max(at, anchor.start))
      const end = Math.min(cue.end, Math.max(start, anchor.end))
      out.push({ text: list[i++], start, end })
      at = end
      continue
    }
    let next = i
    while (next < list.length && !anchors.has(next)) next++
    const until = Math.max(at, Math.min(cue.end, anchors.get(next)?.start ?? cue.end))
    let rest = list.slice(i, next).reduce((n, w) => n + w.length + 1, 0)
    for (; i < next; i++) {
      const end = at + ((until - at) * (list[i].length + 1)) / rest
      rest -= list[i].length + 1
      out.push({ text: list[i], start: at, end })
      at = end
    }
  }
  return out
}
