import type { Cue, Display } from './types'
import { wrapText } from './segment'

const MAX_CPS = 21

export function shownText(cue: Cue, display: Display): string {
  if (display === 'translation') return cue.translation || cue.text
  return cue.text
}

/** Problemas que se detectan solos, además de las dudas guardadas en la línea. */
export function timingIssues(cue: Cue, next: Cue | undefined, maxChars: number, display: Display): string[] {
  const issues: string[] = []
  const text = shownText(cue, display).trim()
  const duration = cue.end - cue.start
  if (!text) issues.push('Línea vacía')
  if (duration <= 0) issues.push('Termina antes de empezar')
  else {
    if (duration < 0.6) issues.push('Dura muy poco para leerse')
    if (text.length / duration > MAX_CPS && text.length > 12) issues.push('Demasiado texto para su duración')
  }
  if (next && cue.end > next.start + 0.001) issues.push('Se solapa con la siguiente')
  if (wrapText(text, maxChars).length > 2) issues.push('Ocupa más de dos líneas')
  if (display !== 'original' && !cue.translation) issues.push('Falta la traducción')
  return issues
}

export function allIssues(cue: Cue, next: Cue | undefined, maxChars: number, display: Display): string[] {
  if (cue.confirmed) return []
  return [...cue.doubts, ...timingIssues(cue, next, maxChars, display)]
}

const bare = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

/** Verdadero si cambiaron las palabras, no solo acentos, mayúsculas o puntuación. */
export const wordsChanged = (before: string, after: string) => bare(before) !== bare(after)
