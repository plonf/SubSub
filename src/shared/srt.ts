import type { Cue, Project } from './types'
import { maxCharsPerLine, wrapText } from './segment'

function stamp(seconds: number, separator: ',' | '.'): string {
  const ms = Math.max(0, Math.round(seconds * 1000))
  const pad = (n: number, size = 2) => String(n).padStart(size, '0')
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${separator}${pad(ms % 1000, 3)}`
}

function body(cue: Cue, project: Project): string {
  const { media, style, display } = project
  const max = maxCharsPerLine(media.width, media.height, style.fontSize)
  const wrap = (t: string) => wrapText(t, max).filter((l) => l.trim()).join('\n')
  if (display === 'bilingual' && cue.translation) return `${wrap(cue.text)}\n${wrap(cue.translation)}`
  return wrap(display === 'translation' ? cue.translation || cue.text : cue.text)
}

const usable = (project: Project) =>
  [...project.cues].filter((c) => c.end > c.start && c.text.trim()).sort((a, b) => a.start - b.start)

export function toSrt(project: Project): string {
  return usable(project)
    .map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${body(c, project)}\n`)
    .join('\n')
}

export function toVtt(project: Project): string {
  const escape = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const cues = usable(project)
    .map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${escape(body(c, project))}\n`)
    .join('\n')
  return `WEBVTT\n\n${cues}`
}

const clock = (seconds: number) => stamp(seconds, '.').slice(0, -2)
const oneLine = (cue: Cue, project: Project) => {
  const { display } = project
  const flat = (t: string) => t.replace(/\s*\n\s*/g, ' ').trim()
  if (display === 'bilingual' && cue.translation) return `${flat(cue.text)} / ${flat(cue.translation)}`
  return flat(display === 'translation' ? cue.translation || cue.text : cue.text)
}

/** Una línea por subtítulo, con el momento en que empieza y termina. */
export function toTimedText(project: Project): string {
  return usable(project)
    .map((c) => `[${clock(c.start)} - ${clock(c.end)}] ${oneLine(c, project)}\n`)
    .join('')
}

/** El texto corrido, con un párrafo nuevo en las pausas largas. */
export function toPlainText(project: Project): string {
  const cues = usable(project)
  return cues
    .map((c, i) => `${i ? (c.start - cues[i - 1].end > 1.5 ? '\n\n' : ' ') : ''}${oneLine(c, project)}`)
    .join('')
    .concat('\n')
}
