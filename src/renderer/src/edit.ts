import { round } from '../../shared/segment'
import type { Cue, Word } from '../../shared/types'
import { timedWords, tokens } from '../../shared/timing'

let counter = 0
export const newId = () => `n${Date.now().toString(36)}${(counter++).toString(36)}`

/** Cambia los tiempos sin permitir duraciones negativas ni salir del video. */
export function retime(cue: Cue, start: number, end: number, duration: number): Cue {
  const s = Math.max(0, Math.min(start, duration - 0.1))
  const e = Math.max(s + 0.1, Math.min(end, duration))
  return { ...cue, start: round(s), end: round(e) }
}

const splitText = (text: string, ratio: number): [string, string] => {
  const words = text.trim().split(/\s+/)
  const at = Math.max(1, Math.min(words.length - 1, Math.round(words.length * ratio)))
  return [words.slice(0, at).join(' '), words.slice(at).join(' ')]
}

function nearestSpace(text: string, at: number): number | null {
  const spaces = [...text.matchAll(/\s+/g)].map((m) => m.index)
  return spaces.length ? spaces.reduce((best, i) => (Math.abs(i - at) < Math.abs(best - at) ? i : best)) : null
}

const SENTENCE = /[.!?…]["»”)]?$/

/** Parte una línea en trozos de `max` palabras como mucho, prefiriendo cortar en la puntuación. */
function chunk(cue: Cue, max: number): Cue[] {
  const words = tokens(cue.text)
  if (words.length <= max) return [cue]
  let take = max
  for (let i = max; i > Math.ceil(max / 2); i--) {
    if (/[.,;:!?…]$/.test(words[i - 1])) {
      take = i
      break
    }
  }
  const at = words.slice(0, take).join(' ').length
  const parts = splitCue({ ...cue, text: words.join(' ') }, at)
  return parts ? [parts[0], ...chunk(parts[1], max)] : [cue]
}

/**
 * Vuelve a repartir las líneas: primero une las que son parte de la misma frase
 * y luego las parte según las palabras por línea o lo que quepa en pantalla.
 */
export function redistribute(cues: Cue[], maxWords: number | null, tooLong: (cue: Cue) => boolean): Cue[] {
  const joined: Cue[] = []
  for (const cue of cues) {
    const last = joined[joined.length - 1]
    const same = last && last.speaker === cue.speaker
    if (same && cue.start - last.end < 0.3 && !SENTENCE.test(last.text) && cue.end - last.start <= 6.5) {
      const both = mergeCues(last, cue)
      if (!tooLong(both)) {
        joined[joined.length - 1] = both
        continue
      }
    }
    joined.push(cue)
  }
  return maxWords ? joined.flatMap((c) => chunk(c, maxWords)) : splitLong(joined, tooLong)
}

/** Parte en dos, las veces que haga falta, las líneas que no caben en dos renglones. */
export function splitLong(cues: Cue[], tooLong: (cue: Cue) => boolean): Cue[] {
  return cues.flatMap((cue) => {
    const parts = tooLong(cue) ? splitCue(cue, null) : null
    return parts ? splitLong(parts, tooLong) : [cue]
  })
}

/** Parte una línea en dos. "at" es la posición del cursor dentro del texto. */
export function splitCue(cue: Cue, at: number | null): [Cue, Cue] | null {
  const total = cue.text.trim().split(/\s+/).length
  if (total < 2) return null
  // Con el cursor al principio o al final se corta por la mitad; en mitad de una
  // palabra, en el espacio más cercano.
  const inside = (i: number) => !!cue.text.slice(0, i).trim() && !!cue.text.slice(i).trim()
  if (at != null) at = inside(at) ? nearestSpace(cue.text, at) : null
  const usable = at != null && inside(at)
  const [a, b] = usable ? [cue.text.slice(0, at!).trim(), cue.text.slice(at!).trim()] : splitText(cue.text, 0.5)
  const ratio = a.length / (a.length + b.length)

  // Se corta justo cuando empieza a oírse la primera palabra de la segunda parte.
  const cut = timedWords(cue)[tokens(a).length]?.start ?? cue.start + (cue.end - cue.start) * ratio
  const middle = round(Math.max(cue.start + 0.1, Math.min(cue.end - 0.1, cut)))
  const words: [Word[], Word[]] = [
    cue.words.filter((w) => w.start < middle),
    cue.words.filter((w) => w.start >= middle)
  ]
  const translated = cue.translation ? splitText(cue.translation, ratio) : [undefined, undefined]
  return [
    { ...cue, text: a, translation: translated[0], end: middle, words: words[0] },
    { ...cue, id: newId(), text: b, translation: translated[1], start: middle, words: words[1], doubts: [], emoji: undefined }
  ]
}

export function mergeCues(a: Cue, b: Cue): Cue {
  return {
    ...a,
    end: Math.max(a.end, b.end),
    text: `${a.text} ${b.text}`.replace(/\n/g, ' '),
    translation: a.translation || b.translation ? [a.translation, b.translation].filter(Boolean).join(' ') : undefined,
    words: [...a.words, ...b.words],
    doubts: [...a.doubts, ...b.doubts],
    confirmed: a.confirmed && b.confirmed,
    speaker: a.speaker ?? b.speaker,
    emoji: a.emoji ?? b.emoji
  }
}
