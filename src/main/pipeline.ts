import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildCues, maxCharsPerLine } from '../shared/segment'
import { applyCorrections } from '../shared/replace'
import type { Turn } from '../shared/speakers'
import type { Cue, Language, OpenedVideo, ProcessResult, Progress, Project, SubtitleStyle, TranscribeOptions, Word } from '../shared/types'
import * as ffmpeg from './ffmpeg'
import { Incomplete, reviewCues, translateCues, type LlmContext } from './llm'
import { ensureModels, ensureSpeakerModels } from './models'
import { secrets } from './settings'
import { idFor, savePeaks, saveProject, thumbnailFile } from './store'
import { glossaryTerms, transcribeElevenLabs } from './transcribe/elevenlabs'
import { separateSpeakers, transcribeLocal } from './transcribe/local'

export type Report = (progress: Progress) => void

export async function processVideo(
  video: OpenedVideo,
  options: TranscribeOptions,
  signal: AbortSignal,
  report: Report
): Promise<ProcessResult> {
  const { media, videoPath } = video
  if (!media.audioCodec) throw new Error('El video no tiene pista de audio.')
  const settings = await secrets()
  if (options.engine === 'elevenlabs' && !settings.elevenLabsKey) {
    throw new Error('Falta la clave de ElevenLabs. Agrégala en Ajustes.')
  }

  const id = await idFor(videoPath)
  const work = await mkdtemp(join(tmpdir(), 'subsub-'))
  let words: Word[]
  try {
    if (options.engine === 'local') await ensureModels(options.language, signal, (stage, value) => report({ stage, value }))

    report({ stage: 'Extrayendo el audio', value: null })
    const raw = join(work, 'audio.f32')
    await ffmpeg.extractAudio(videoPath, raw, signal)
    await mkdir(work, { recursive: true })
    await savePeaks(id, await ffmpeg.peaks(raw))

    if (options.engine === 'local') {
      report({ stage: 'Transcribiendo en tu computadora', value: 0 })
      words = await transcribeLocal(raw, options.language, glossaryTerms(options.glossary), signal, (value) =>
        report({ stage: 'Transcribiendo en tu computadora', value })
      )
    } else {
      report({ stage: 'Transcribiendo con ElevenLabs', value: null })
      const flac = join(work, 'audio.flac')
      await ffmpeg.encodeFlac(videoPath, flac, signal)
      const terms = [options.glossary, ...(options.corrections ?? []).map((c) => c.to)].join('\n')
      words = await transcribeElevenLabs(flac, settings.elevenLabsKey!, terms, signal, options.language)
    }
  } finally {
    await rm(work, { recursive: true, force: true })
  }
  if (!words.length) throw new Error('No se detectó ninguna voz en el video.')

  const { style, corrections = [] } = options
  // Lo que la persona pidió recordar también orienta a Claude y ElevenLabs.
  const glossary = [options.glossary, ...corrections.map((c) => c.to)].filter(Boolean).join('\n')
  const project: Project = {
    version: 1,
    id,
    videoPath,
    name: video.name,
    updatedAt: Date.now(),
    media,
    cues: applyCorrections(buildCues(words, maxCharsPerLine(media.width, media.height, style.fontSize)), corrections),
    style,
    display: 'original',
    translationLanguage: null,
    language: options.language
  }

  // La transcripción ya está hecha: un fallo de aquí en adelante avisa pero no la descarta.
  const warnings: string[] = []
  const context = (stage: string): LlmContext => {
    report({ stage, value: null })
    return {
      key: settings.anthropicKey!,
      model: settings.llmModel,
      glossary,
      language: options.language,
      signal,
      onProgress: (value) => report({ stage, value })
    }
  }
  // La transcripción ya está guardada: cancelar o fallar aquí no debe esconderla.
  const optional = async (what: string, step: () => Promise<void>) => {
    if (signal.aborted) return
    if (!settings.anthropicKey) {
      warnings.push(`No se pudo ${what}: falta la clave de Anthropic en Ajustes.`)
      return
    }
    try {
      await step()
    } catch (error) {
      if (signal.aborted) warnings.push(`Se canceló antes de ${what}. La transcripción se conserva.`)
      else if (error instanceof Incomplete) {
        project.cues = error.cues
        if (what === 'traducir') markTranslated(project, options.translateTo!)
        warnings.push(`Solo se pudo ${what} ${error.done} de ${error.total} líneas. ${error.message}`)
      } else warnings.push(`No se pudo ${what}. ${error instanceof Error ? error.message : error}`)
    }
  }

  await saveProject(project)
  await addThumbnail(project)
  if (options.review) {
    await optional('corregir el texto', async () => {
      project.cues = await reviewCues(project.cues, context('Revisando el texto'))
    })
  }
  if (options.translateTo) {
    await optional('traducir', async () => {
      project.cues = await translateCues(project.cues, options.translateTo!, context('Traduciendo'))
      markTranslated(project, options.translateTo!)
    })
  }
  await saveProject(project)
  return { project, warnings }
}

function markTranslated(project: Project, to: Language): void {
  project.translationLanguage = to
  project.display = 'translation'
}

/** Traduce desde el editor. Si ya había una parte en ese idioma, completa solo lo que falta. */
export async function translate(project: Project, to: Language, context: LlmContext): Promise<string | null> {
  const missing = project.translationLanguage === to ? project.cues.filter((c) => !c.translation) : []
  const todo = missing.length ? missing : project.cues
  const apply = (done: Cue[]) => {
    const translated = new Map(done.map((c) => [c.id, c.translation]))
    // Al cambiar de idioma no deben quedar restos de la traducción anterior.
    const keep = project.translationLanguage === to
    project.cues = project.cues.map((c) => ({ ...c, translation: translated.get(c.id) ?? (keep ? c.translation : undefined) }))
    markTranslated(project, to)
  }
  try {
    apply(await translateCues(todo.map((c) => ({ ...c, translation: undefined })), to, context))
    return null
  } catch (error) {
    if (!(error instanceof Incomplete)) throw error
    apply(error.cues)
    return `Se tradujeron ${error.done} de ${error.total} líneas. ${error.message} Vuelve a elegir el idioma para completar.`
  }
}

/** La miniatura es un adorno: si falla, no se detiene nada. */
export async function addThumbnail(project: Project): Promise<void> {
  await ffmpeg.thumbnail(project.videoPath, thumbnailFile(project.id), project.media.duration).catch(() => {})
}

/** Un proyecto a partir de subtítulos ya hechos, sin transcribir. */
export async function importProject(
  video: OpenedVideo,
  cues: Cue[],
  style: SubtitleStyle,
  signal: AbortSignal,
  report: Report
): Promise<ProcessResult> {
  if (!cues.length) throw new Error('El archivo no tiene subtítulos que se puedan leer.')
  const id = await idFor(video.videoPath)
  const work = await mkdtemp(join(tmpdir(), 'subsub-'))
  try {
    let peaks: number[] = []
    if (video.media.audioCodec) {
      report({ stage: 'Extrayendo el audio', value: null })
      const raw = join(work, 'audio.f32')
      await ffmpeg.extractAudio(video.videoPath, raw, signal)
      peaks = await ffmpeg.peaks(raw)
    }
    await savePeaks(id, peaks)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
  const project: Project = {
    version: 1,
    id,
    videoPath: video.videoPath,
    name: video.name,
    updatedAt: Date.now(),
    media: video.media,
    cues: cues.filter((c) => c.start < video.media.duration),
    style,
    display: 'original',
    translationLanguage: null
  }
  await saveProject(project)
  await addThumbnail(project)
  const outside = cues.length - project.cues.length
  return { project, warnings: outside ? [`${outside} líneas quedaban después del final del video y se omitieron.`] : [] }
}

/** Averigua quién habla en cada momento, escuchando el audio. */
export async function findSpeakers(project: Project, people: number | null, signal: AbortSignal, report: Report): Promise<Turn[]> {
  if (!project.media.audioCodec) throw new Error('El video no tiene pista de audio.')
  await ensureSpeakerModels(signal, (stage, value) => report({ stage, value }))
  const work = await mkdtemp(join(tmpdir(), 'subsub-'))
  try {
    report({ stage: 'Extrayendo el audio', value: null })
    const raw = join(work, 'audio.f32')
    await ffmpeg.extractAudio(project.videoPath, raw, signal)
    report({ stage: 'Distinguiendo las voces', value: null })
    const turns = await separateSpeakers(raw, people, signal)
    if (!turns.length) throw new Error('No se distinguió ninguna voz.')
    return turns
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}
