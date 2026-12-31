import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildCues, maxCharsPerLine } from '../shared/segment'
import { DEFAULT_STYLE, PRESETS } from '../shared/styles'
import type { Cue, Language, OpenedVideo, ProcessResult, Progress, Project, TranscribeOptions, Word } from '../shared/types'
import * as ffmpeg from './ffmpeg'
import { Incomplete, reviewCues, translateCues, type LlmContext } from './llm'
import { ensureModels } from './models'
import { secrets } from './settings'
import { idFor, savePeaks, saveProject } from './store'
import { glossaryTerms, transcribeElevenLabs } from './transcribe/elevenlabs'
import { transcribeLocal } from './transcribe/local'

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
      words = await transcribeElevenLabs(flac, settings.elevenLabsKey!, options.glossary, signal, options.language)
    }
  } finally {
    await rm(work, { recursive: true, force: true })
  }
  if (!words.length) throw new Error('No se detectó ninguna voz en el video.')

  const style = { ...(PRESETS.find((p) => p.name === options.style)?.style ?? DEFAULT_STYLE) }
  const project: Project = {
    version: 1,
    id,
    videoPath,
    name: video.name,
    updatedAt: Date.now(),
    media,
    cues: buildCues(words, maxCharsPerLine(media.width, media.height, style.fontSize)),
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
      glossary: options.glossary,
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
