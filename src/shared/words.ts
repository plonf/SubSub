import type { Word } from './types'

export interface Token {
  text: string
  start: number
  duration: number
  logprob: number | null
}

/**
 * Une los fragmentos del reconocedor en palabras. Un espacio inicial marca palabra nueva.
 * La puntuación se pega a la palabra anterior y no cuenta para la confianza.
 */
export function tokensToWords(tokens: Token[], offset = 0): Word[] {
  const words: Word[] = []
  let fresh = true
  for (const token of tokens) {
    const startsWord = /^[\s▁]/.test(token.text)
    const text = token.text.replace(/^[\s▁]+/, '')
    if (!text) {
      fresh = true
      continue
    }
    const punctuation = /^[.,;:!?…"»”)\]-]+$/.test(text)
    const start = offset + token.start
    const end = start + token.duration
    const conf = token.logprob == null || punctuation ? 1 : Math.exp(token.logprob)
    const last = words[words.length - 1]
    if (last && (punctuation || (!startsWord && !fresh))) {
      last.text += text
      // La puntuación puede llegar tras una pausa: no alarga la palabra.
      if (!punctuation) last.end = end
      last.conf = Math.min(last.conf, conf)
    } else {
      words.push({ text, start, end, conf })
    }
    fresh = false
  }
  return words
}
