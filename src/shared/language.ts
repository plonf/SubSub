// El motor general entiende varios idiomas y a veces cuela palabras en inglés en un video
// en español. Un segundo motor, que solo sabe español, sirve para detectarlas y cambiarlas.
import { LOW_CONFIDENCE } from './segment'
import type { Word } from './types'

// Palabras muy comunes en inglés que no existen en español.
const ENGLISH = new Set(
  (
    'the and is are was were am be been being you your yours they them their this that these those ' +
    'what with of for from have had does did will would could should we our my she his her it its ' +
    'not but or in if so to an as at by do about just like know think because when where why how ' +
    'who which there here then than also really thing things something people going gonna wanna ' +
    'get got right well very some more yeah gotta kind'
  ).split(' ')
)
// En español también se dicen o se escriben así.
for (const shared of ['as', 'more']) ENGLISH.delete(shared)

const MAX_RUN = 6

const bare = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase()

/** Parece inglés: una palabra muy común, una contracción o una grafía rara que además sonó dudosa. */
export function looksForeign(word: Word): boolean {
  const text = bare(word.text)
  if (ENGLISH.has(text)) return true
  if (/\p{L}['’](s|t|re|ll|ve|m|d)\b/iu.test(word.text)) return true
  return word.conf < LOW_CONFIDENCE && /k|w|th|sh|ing$/.test(text)
}

interface Run {
  a: [number, number]
  b: [number, number]
}

/** Tramos en que las dos transcripciones no coinciden (distancia de edición por palabras). */
function differences(a: string[], b: string[]): Run[] {
  const cost = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  )
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      cost[i][j] = Math.min(cost[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), cost[i - 1][j] + 1, cost[i][j - 1] + 1)
    }
  }
  const runs: Run[] = []
  let open: Run | null = null
  let i = a.length
  let j = b.length
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1] && cost[i][j] === cost[i - 1][j - 1]) {
      open = null
      i--
      j--
      continue
    }
    if (!open) {
      open = { a: [i, i], b: [j, j] }
      runs.push(open)
    }
    if (i > 0 && j > 0 && cost[i][j] === cost[i - 1][j - 1] + 1) {
      i--
      j--
    } else if (i > 0 && cost[i][j] === cost[i - 1][j] + 1) i--
    else j--
    open.a[0] = i
    open.b[0] = j
  }
  return runs.reverse()
}

const lead = (text: string) => /^[¿¡"«“(]*/.exec(text)![0]
const tail = (text: string) => /[.,;:!?"»”)…]*$/.exec(text)![0]
const core = (text: string) => text.slice(lead(text).length, text.length - tail(text).length)
const capitalized = (text: string) => /^\p{Lu}/u.test(core(text))

/** Pone las palabras del otro motor en el hueco de tiempo de las originales. */
function substitute(original: Word[], other: Word[], sentenceStart: boolean): Word[] {
  const start = original[0].start
  const span = original[original.length - 1].end - start
  const total = other.reduce((sum, w) => sum + core(w.text).length + 1, 0)
  let used = 0
  return other.map((word, i) => {
    let text = core(word.text) || word.text
    if (i === 0) {
      if (sentenceStart) {
        const upper = capitalized(original[0].text)
        text = (upper ? text[0].toUpperCase() : text[0]) + text.slice(1)
      } else text = text.toLowerCase()
      text = lead(original[0].text) + text
    }
    if (i === other.length - 1) text += tail(original[original.length - 1].text)
    const from = start + (span * used) / total
    used += core(word.text).length + 1
    return {
      text,
      start: from,
      end: start + (span * used) / total,
      conf: 0.5,
      // Marca de palabra sustituida; la primera guarda lo que había antes.
      replaced: i === 0 ? original.map((w) => core(w.text)).join(' ') : ''
    }
  })
}

/**
 * Corrige un tramo de audio de un video en español con ayuda del motor que solo sabe español.
 * `keep` son los términos que la persona pidió escribir así.
 */
export function fixSpanish(general: Word[], spanish: Word[], keep: string[] = []): Word[] {
  if (!general.length || !spanish.length) return general
  const protectedWords = new Set(keep.flatMap((term) => term.split(/\s+/)).map(bare).filter(Boolean))

  // Si casi todo el tramo es inglés, alguien habló en inglés: no se toca, pero se avisa.
  if (general.length > 1 && general.filter(looksForeign).length > general.length / 2) {
    const [first, ...rest] = general
    return [{ ...first, alternative: spanish.map((w) => w.text).join(' ') }, ...rest]
  }

  const runs = differences(
    general.map((w) => bare(w.text)),
    spanish.map((w) => bare(w.text))
  )
  const result = [...general]
  // De atrás hacia delante, para que los índices pendientes sigan valiendo.
  for (const { a, b } of runs.reverse()) {
    const mine = general.slice(...a)
    const theirs = spanish.slice(...b)
    if (!mine.length || !theirs.length || mine.length > MAX_RUN || theirs.length > MAX_RUN) continue
    if (mine.some((w) => protectedWords.has(bare(w.text)))) continue
    if (mine.some(looksForeign)) {
      const previous = general[a[0] - 1]
      result.splice(a[0], mine.length, ...substitute(mine, theirs, !previous || /[.!?…]$/.test(previous.text)))
    } else {
      const weak = mine.findIndex((w) => w.conf < LOW_CONFIDENCE)
      if (weak >= 0) result[a[0] + weak] = { ...mine[weak], alternative: theirs.map((w) => core(w.text)).join(' ') }
    }
  }
  return result
}
