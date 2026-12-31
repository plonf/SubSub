// Arreglos de un clic para lo que quedó dudoso en una línea.
import { pattern } from './replace'
import type { Cue, Word } from './types'

export interface Suggestion {
  label: string
  cue: Cue
}

const trim = (word: string) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
const REVIEWED = /^Se corrigió\. Antes decía: «([\s\S]*)»$/

function swap(cue: Cue, find: string, to: string, words: Word[]): Cue | null {
  const re = pattern(find)
  if (!re || !re.test(cue.text)) return null
  re.lastIndex = 0
  let done = false
  const text = cue.text.replace(re, (found) => (done ? found : ((done = true), to)))
  return { ...cue, text, words, doubts: cue.doubts.filter((d) => !d.includes(`«${find}»`)) }
}

export function suggestions(cue: Cue): Suggestion[] {
  const found: Suggestion[] = []
  cue.words.forEach((word, i) => {
    const heard = trim(word.text)
    // Una alternativa muy larga es la lectura de todo un tramo: no se puede cambiar palabra por palabra.
    if (word.alternative && word.alternative.split(' ').length <= 4) {
      const words = cue.words.map((w, j) => (j === i ? { ...w, text: word.alternative!, alternative: undefined, conf: 1 } : w))
      const next = swap(cue, heard, word.alternative, words)
      if (next) found.push({ label: `Cambiar «${heard}» por «${word.alternative}»`, cue: next })
    }
    if (word.replaced) {
      let end = i + 1
      while (cue.words[end]?.replaced === '') end++
      const phrase = cue.words.slice(i, end).map((w) => trim(w.text)).join(' ')
      const words = cue.words.map((w, j) => (j >= i && j < end ? { ...w, replaced: undefined, conf: 1 } : w))
      const next = swap(cue, phrase, word.replaced, words)
      if (next) {
        next.doubts = cue.doubts.filter((d) => !d.startsWith(`Sonaba a inglés: se cambió «${word.replaced}»`))
        found.push({ label: `Volver a «${word.replaced}»`, cue: next })
      }
    }
  })
  for (const doubt of cue.doubts) {
    const before = REVIEWED.exec(doubt)?.[1]
    if (before && before !== cue.text) {
      found.push({ label: 'Recuperar el texto anterior', cue: { ...cue, text: before, doubts: cue.doubts.filter((d) => d !== doubt) } })
    }
  }
  return found
}
