// Ajusta los subtítulos a un guion escrito: el texto sale del guion y los tiempos, del audio.
import type { Cue } from './types'
import { bare, commonPairs, tokens } from './timing'

export interface Aligned {
  cues: Cue[]
  /** Parte de las palabras oídas que aparecen en el guion, de 0 a 1. */
  match: number
}

export function alignScript(cues: Cue[], script: string): Aligned {
  const heard = cues.flatMap((c, cue) => tokens(c.text).map((word) => ({ word: bare(word), cue })))
  const written = tokens(script)
  const pairs = commonPairs(heard.map((h) => h.word), written.map(bare))
  const owner = new Array<number>(written.length).fill(-1)
  for (const [i, j] of pairs) owner[j] = heard[i].cue
  // Lo que no coincide se queda con la línea anterior, salvo al empezar.
  let last = owner.find((o) => o >= 0) ?? 0
  const lines = cues.map(() => [] as string[])
  written.forEach((word, j) => {
    if (owner[j] >= 0) last = owner[j]
    lines[last]?.push(word)
  })
  return {
    match: heard.length ? pairs.length / heard.length : 0,
    cues: cues.map((c, i) => {
      if (!lines[i].length) return { ...c, doubts: ['No aparece en el guion'], confirmed: false }
      const text = lines[i].join(' ')
      return text === c.text ? c : { ...c, text, translation: undefined, doubts: [], confirmed: false }
    })
  }
}
