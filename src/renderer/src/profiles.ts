// Perfiles por destino: estilo, palabras por línea, zonas seguras y formatos de una vez.
import { shownText } from '../../shared/checks'
import { view } from '../../shared/reframe'
import { maxCharsPerLine, wrapText } from '../../shared/segment'
import { PRESETS } from '../../shared/styles'
import type { Cue, Destination, ExportKind, Project, Resolution, SubtitleStyle } from '../../shared/types'
import { redistribute } from './edit'
import { ZONES, type Zone } from './zones'

export interface Profile {
  id: Destination
  name: string
  help: string
  /** Nombre del estilo ya hecho que se usa. */
  preset: string
  maxWords: number | null
  zone: Zone | ''
  kinds: ExportKind[]
  resolution: Resolution
}

export const PROFILES: Profile[] = [
  {
    id: 'redes',
    name: 'Redes',
    help: 'Reels, TikTok y Shorts: pocas palabras animadas, lejos de los botones.',
    preset: 'Karaoke',
    maxWords: 3,
    zone: 'TikTok',
    kinds: ['video'],
    resolution: '1080'
  },
  {
    id: 'youtube',
    name: 'YouTube',
    help: 'Frases completas. Exporta el video y el SRT.',
    preset: 'Clásico',
    maxWords: null,
    zone: '',
    kinds: ['video', 'srt'],
    resolution: 'original'
  },
  {
    id: 'curso',
    name: 'Curso',
    help: 'Cursos y entrevistas: con fondo para leer bien. Video, SRT y texto con tiempos.',
    preset: 'Con fondo',
    maxWords: null,
    zone: '',
    kinds: ['video', 'srt', 'txt'],
    resolution: 'original'
  }
]

export const profileOf = (id: Destination | undefined) => PROFILES.find((p) => p.id === id)

export function profileStyle(profile: Profile): SubtitleStyle {
  const style = PRESETS.find((p) => p.name === profile.preset)!.style
  // Por encima de lo que tapa la red.
  const margin = profile.zone ? Math.max(style.margin, ZONES[profile.zone].bottom + 1) : style.margin
  return { ...style, margin }
}

/** Reparte las líneas y marca el destino; el estilo se sustituye entero. */
export function applyProfile(project: Project, profile: Profile): Project {
  const style = profileStyle(profile)
  const { width, height } = view(project).media
  const maxChars = maxCharsPerLine(width, height, style.fontSize)
  const tooLong = (cue: Cue) => wrapText(shownText(cue, project.display), maxChars).length > 2
  const cues = redistribute(project.cues, profile.maxWords, tooLong)
  return { ...project, style, cues, destination: profile.id }
}
