// Recortes de silencios y muletillas: qué tramos se quitan y cómo quedan los tiempos.
import { sliceKeys } from './reframe'
import { PEAK_SECONDS, type Cue, type CutSettings, type Project, type Span } from './types'
import { bare, tokens } from './timing'

/** Solo sonidos de relleno: "este" o "ah" tienen usos normales; "esteee" no. */
const FILLER = /^(e+h*m+|e+h+|m{2,}|h*m+h+|u+h+m*|u+m+|estee+|esteee*)$/
export const isFiller = (word: string) => FILLER.test(bare(word))

export const DEFAULT_CUTS: CutSettings = { silences: false, fillers: false, minSilence: 1 }

/** Margen que se deja antes y después de la voz. */
const PAD = 0.15

function merge(spans: Span[]): Span[] {
  const out: Span[] = []
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1]
    if (last && span.start <= last.end + 0.05) last.end = Math.max(last.end, span.end)
    else out.push({ ...span })
  }
  return out
}

/** Tramos sin voz: entre palabras y, además, con el audio en silencio. */
function silences(cues: Cue[], peaks: number[], duration: number, min: number): Span[] {
  const spoken = merge(
    cues.flatMap((c): Span[] => (c.words.length ? c.words : [c])).map((w) => ({ start: w.start - PAD, end: w.end + PAD }))
  )
  const loud = [...peaks].sort((a, b) => a - b)[Math.floor(peaks.length * 0.95)] ?? 0
  const quiet = Math.max(0.02, loud * 0.1)
  const found: Span[] = []
  let from = 0
  for (const span of [...spoken, { start: duration, end: duration }]) {
    let start: number | null = null
    for (let t = from; t < span.start; t += PEAK_SECONDS) {
      const silent = (peaks[Math.floor(t / PEAK_SECONDS)] ?? 0) <= quiet
      if (silent && start === null) start = t
      if (!silent && start !== null) {
        found.push({ start, end: t })
        start = null
      }
    }
    if (start !== null) found.push({ start, end: span.start })
    from = Math.max(from, span.end)
  }
  return found.filter((s) => s.end - s.start >= Math.max(0.2, min - 2 * PAD))
}

export function findCuts(project: Project, peaks: number[]): Span[] {
  const { cues, media } = project
  const settings = project.cuts
  if (!settings) return []
  const found: Span[] = []
  if (settings.silences) found.push(...silences(cues, peaks, media.duration, settings.minSilence))
  if (settings.fillers) {
    for (const word of cues.flatMap((c) => c.words)) {
      if (isFiller(word.text)) found.push({ start: word.start, end: word.end })
    }
  }
  return merge(found.map((s) => ({ start: Math.max(0, s.start), end: Math.min(media.duration, s.end) }))).filter(
    (s) => s.end > s.start
  )
}

export const cutLength = (cuts: Span[]) => cuts.reduce((n, c) => n + c.end - c.start, 0)

/** Momento equivalente en el video ya recortado. */
export function shift(time: number, cuts: Span[]): number {
  let removed = 0
  for (const cut of cuts) {
    if (time <= cut.start) break
    removed += Math.min(time, cut.end) - cut.start
  }
  return time - removed
}

const withoutFillers = (text: string) =>
  text
    .split('\n')
    .map((line) => tokens(line).filter((w) => !isFiller(w)).join(' '))
    .filter(Boolean)
    .join('\n')

/** Quita las muletillas del texto, para que no se lea lo que ya no se oye. */
export function stripFillers(project: Project): Project {
  if (!project.cuts?.fillers) return project
  return {
    ...project,
    cues: project.cues.map((c) => {
      const text = withoutFillers(c.text)
      return text === c.text ? c : { ...c, text, words: c.words.filter((w) => !isFiller(w.text)) }
    })
  }
}

/** El proyecto con los tiempos del video recortado, para exportar subtítulos sueltos. */
export function retimed(project: Project, cuts: Span[]): Project {
  const move = (t: number) => shift(t, cuts)
  return {
    ...project,
    media: { ...project.media, duration: move(project.media.duration) },
    cues: project.cues
      .map((c) => ({
        ...c,
        start: move(c.start),
        end: move(c.end),
        words: c.words.map((w) => ({ ...w, start: move(w.start), end: move(w.end) }))
      }))
      .filter((c) => c.end - c.start > 0.05)
  }
}

/** Solo un tramo del video, con los tiempos contados desde su comienzo. */
export function slice(project: Project, { start, end }: Span): Project {
  const inside = (t: number) => Math.max(0, Math.min(end, t) - start)
  return {
    ...project,
    media: { ...project.media, duration: end - start },
    reframe: project.reframe && { ...project.reframe, keys: sliceKeys(project.reframe.keys, { start, end }) },
    cues: project.cues
      .filter((c) => c.end > start && c.start < end)
      .map((c) => ({
        ...c,
        start: inside(c.start),
        end: inside(c.end),
        words: c.words.filter((w) => w.end > start && w.start < end).map((w) => ({ ...w, start: inside(w.start), end: inside(w.end) }))
      }))
  }
}
