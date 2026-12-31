import type { Cue, Project } from './types'
import { maxCharsPerLine, wrapText } from './segment'

function stamp(seconds: number, separator: ',' | '.'): string {
  const ms = Math.max(0, Math.round(seconds * 1000))
  const pad = (n: number, size = 2) => String(n).padStart(size, '0')
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${separator}${pad(ms % 1000, 3)}`
}

/** Los archivos de subtítulos llevan las mayúsculas igual que el video. */
const cased = (text: string, project: Project) => (project.style.uppercase ? text.toLocaleUpperCase('es') : text)

function body(cue: Cue, project: Project): string {
  const { media, style, display } = project
  const max = maxCharsPerLine(media.width, media.height, style.fontSize)
  const wrap = (t: string) => wrapText(cased(t, project), max).filter((l) => l.trim()).join('\n')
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
    .map((c) => `[${clock(c.start)} - ${clock(c.end)}] ${cased(oneLine(c, project), project)}\n`)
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

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/

const seconds = (h = '0', m: string, s: string, ms: string) => Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000

/** Lee un archivo SRT o VTT. */
export function parseSubtitles(content: string): Cue[] {
  const cues: Cue[] = []
  for (const block of content.replace(/^\uFEFF/, '').split(/\r?\n\s*\r?\n/)) {
    const rows = block.split(/\r?\n/)
    const at = rows.findIndex((r) => TIME.test(r))
    if (at < 0) continue
    const t = TIME.exec(rows[at])!
    const text = rows
      .slice(at + 1)
      .join('\n')
      .replace(/<[^>]+>|\{\\[^}]*\}/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .trim()
    const start = seconds(t[1], t[2], t[3], t[4])
    const end = seconds(t[5], t[6], t[7], t[8])
    if (text && end > start) cues.push({ id: `s${cues.length + 1}`, start, end, text, words: [], doubts: [] })
  }
  return cues.sort((a, b) => a.start - b.start)
}
