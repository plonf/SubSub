// Quién dice cada línea.
import type { Cue, Project } from './types'

export const SPEAKER_COLORS = ['#FFFFFF', '#FFD400', '#4ADE80', '#38BDF8', '#F472B6', '#FB923C']

/** Tramo en que habla una persona, según el separador de voces. */
export interface Turn {
  start: number
  end: number
  speaker: number
}

/** A cada línea, quien más habla mientras dura. Se numeran por orden de aparición. */
export function assignSpeakers(project: Project, turns: Turn[]): Project {
  const order = new Map<number, number>()
  const cues = project.cues.map((cue): Cue => {
    const heard = new Map<number, number>()
    for (const t of turns) {
      const shared = Math.min(cue.end, t.end) - Math.max(cue.start, t.start)
      if (shared > 0) heard.set(t.speaker, (heard.get(t.speaker) ?? 0) + shared)
    }
    const best = [...heard].sort((a, b) => b[1] - a[1])[0]?.[0]
    if (best === undefined) return { ...cue, speaker: undefined }
    if (!order.has(best)) order.set(best, order.size)
    return { ...cue, speaker: order.get(best) }
  })
  const speakers = Array.from({ length: order.size }, (_, i) => ({
    name: project.speakers?.[i]?.name ?? `Persona ${i + 1}`,
    color: project.speakers?.[i]?.color ?? SPEAKER_COLORS[i % SPEAKER_COLORS.length]
  }))
  return { ...project, cues, speakers }
}
