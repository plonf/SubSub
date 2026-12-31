import type { Correction, Cue } from './types'

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Busca palabras o frases completas, sin distinguir mayúsculas. */
export function pattern(find: string): RegExp | null {
  const words = find.trim().split(/\s+/).filter(Boolean)
  if (!words.length) return null
  return new RegExp(`(?<![\\p{L}\\p{N}])${words.map(escape).join('\\s+')}(?![\\p{L}\\p{N}])`, 'giu')
}

/** Si lo encontrado empezaba en mayúscula y el reemplazo no, se conserva la mayúscula. */
const keepCase = (found: string, to: string) =>
  found[0] !== found[0].toLowerCase() && to === to.toLowerCase() ? to[0].toUpperCase() + to.slice(1) : to

export interface Match {
  cueId: string
  field: 'text' | 'translation'
  /** Cuál es dentro de ese texto, contando desde cero. */
  nth: number
}

export function findMatches(cues: Cue[], find: string): Match[] {
  const re = pattern(find)
  if (!re) return []
  return cues.flatMap((c) =>
    (['text', 'translation'] as const).flatMap((field) =>
      Array.from(c[field]?.match(re) ?? [], (_, nth) => ({ cueId: c.id, field, nth }))
    )
  )
}

/** Cambia solo una de las coincidencias. */
export function replaceOne(cues: Cue[], match: Match, find: string, to: string): Cue[] {
  const re = pattern(find)
  if (!re) return cues
  return cues.map((cue) => {
    const text = cue[match.field]
    if (cue.id !== match.cueId || text === undefined) return cue
    let n = 0
    return { ...cue, [match.field]: text.replace(re, (found) => (n++ === match.nth ? keepCase(found, to) : found)) }
  })
}

export function replaceAll(cues: Cue[], find: string, to: string): Cue[] {
  const re = pattern(find)
  if (!re) return cues
  const swap = (text: string) => text.replace(re, (found) => keepCase(found, to))
  return cues.map((cue) => {
    const text = swap(cue.text)
    const translation = cue.translation === undefined ? undefined : swap(cue.translation)
    return text === cue.text && translation === cue.translation ? cue : { ...cue, text, translation }
  })
}

export const applyCorrections = (cues: Cue[], corrections: Correction[]) =>
  corrections.reduce((done, c) => replaceAll(done, c.from, c.to), cues)

const trim = (word: string) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

/**
 * Si entre dos versiones de un texto solo cambió un nombre o una palabra, la
 * devuelve como corrección que vale la pena recordar.
 */
export function learnable(before: string, after: string): Correction | null {
  const a = before.split(/\s+/).filter(Boolean).map(trim)
  const b = after.split(/\s+/).filter(Boolean).map(trim)
  let from = 0
  while (from < a.length && from < b.length && a[from] === b[from]) from++
  let to = 0
  while (to < a.length - from && to < b.length - from && a[a.length - 1 - to] === b[b.length - 1 - to]) to++
  const old = a.slice(from, a.length - to)
  const fresh = b.slice(from, b.length - to)
  if (!old.length || !fresh.length || old.length > 3 || fresh.length > 3) return null
  const correction = { from: old.join(' '), to: fresh.join(' ') }
  // Cambios de mayúsculas sueltas o de una letra muy corta no sirven como regla.
  if (correction.from.length < 3 || correction.from.toLowerCase() === correction.to.toLowerCase()) return null
  return correction
}
