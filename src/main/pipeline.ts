import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildCues, maxCharsPerLine } from '../shared/segment'
import { DEFAULT_STYLE, PRESETS } from '../shared/styles'
import type { Language, OpenedVideo, ProcessResult, Progress, Project, TranscribeOptions, Word } from '../shared/types'
import * as ffmpeg from './ffmpeg'
import { reviewCues, translateCues, type LlmContext } from './llm'
import { ensureModels } from './models'
import { secrets } from './settings'
import { projectId, savePeaks, saveProject } from './store'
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

  const id = projectId(videoPath)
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
  const optional = async (what: string, step: () => Promise<void>) => {
    if (!settings.anthropicKey) {
      warnings.push(`No se pudo ${what}: falta la clave de Anthropic en Ajustes.`)
      return
    }
    try {
      await step()
    } catch (error) {
      signal.throwIfAborted()
      warnings.push(`No se pudo ${what}. ${error instanceof Error ? error.message : error}`)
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
      await translate(project, options.translateTo!, context('Traduciendo'))
    })
  }
  await saveProject(project)
  return { project, warnings }
}

export async function translate(project: Project, to: Language, context: LlmContext): Promise<void> {
  project.cues = await translateCues(project.cues, to, context)
  project.translationLanguage = to
  project.display = 'translation'
}
