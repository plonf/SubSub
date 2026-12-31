import { net } from 'electron'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { SpokenLanguage } from '../shared/types'
import { modelsDir } from './paths'

const BASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models'

interface Download {
  url: string
  sha256: string
  size: number
}

interface Model extends Download {
  name: string
  files: string[]
}

const archive = (name: string, sha256: string, size: number, files: string[]): Model => ({
  name,
  url: `${BASE}/${name}.tar.bz2`,
  sha256,
  size,
  files
})

const TRANSDUCER = ['encoder.int8.onnx', 'encoder.int8.weights', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt']

/** general: varios idiomas; spanish e english: solo entienden ese idioma. */
const MODELS = {
  general: archive(
    'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
    '45894326b0394a80b928be7f80dad937e94275acd0ebbd8de356c95f4d539f9d',
    488140948,
    TRANSDUCER
  ),
  spanish: archive('sherpa-onnx-nemo-fast-conformer-ctc-es-1424', '33e5aeb6387684e6484b889e8f165ab86094c78a159d4719e2e48109ebc4fbc9', 430895387, ['model.onnx', 'tokens.txt']),
  english: archive('sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8', '32138e576b4f074155bb3c51f3a7c242c741948b5fce2c6e670cfbf43ccd4775', 482423982, TRANSDUCER)
}

const NEEDED: Record<SpokenLanguage, (keyof typeof MODELS)[]> = {
  es: ['general', 'spanish'],
  en: ['english'],
  mixed: ['general']
}

const VAD: Download = {
  url: `${BASE}/silero_vad.onnx`,
  sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6',
  size: 643854
}

export interface ModelPaths {
  vad: string
  general?: { encoder: string; decoder: string; joiner: string; tokens: string }
  spanish?: { model: string; tokens: string }
  english?: { encoder: string; decoder: string; joiner: string; tokens: string }
}

const vadPath = () => join(modelsDir(), 'silero_vad.onnx')
const filesOf = (model: Model) => model.files.map((file) => join(modelsDir(), model.name, file))

export function modelPaths(language: SpokenLanguage): ModelPaths {
  const at = (key: keyof typeof MODELS, file: string) => join(modelsDir(), MODELS[key].name, file)
  const transducer = (key: 'general' | 'english') => ({
    encoder: at(key, 'encoder.int8.onnx'),
    decoder: at(key, 'decoder.int8.onnx'),
    joiner: at(key, 'joiner.int8.onnx'),
    tokens: at(key, 'tokens.txt')
  })
  const needs = NEEDED[language]
  return {
    vad: vadPath(),
    general: needs.includes('general') ? transducer('general') : undefined,
    spanish: needs.includes('spanish') ? { model: at('spanish', 'model.onnx'), tokens: at('spanish', 'tokens.txt') } : undefined,
    english: needs.includes('english') ? transducer('english') : undefined
  }
}

const exists = (path: string) => stat(path).then(() => true, () => false)

const allExist = async (paths: string[]) => (await Promise.all(paths.map(exists))).every(Boolean)

export async function readyLanguages(): Promise<SpokenLanguage[]> {
  const ready: SpokenLanguage[] = []
  for (const language of ['es', 'en', 'mixed'] as const) {
    if (await allExist([vadPath(), ...NEEDED[language].flatMap((key) => filesOf(MODELS[key]))])) ready.push(language)
  }
  return ready
}

async function download(
  item: Download,
  to: string,
  signal: AbortSignal | undefined,
  onProgress: (value: number) => void
): Promise<void> {
  const response = await net.fetch(item.url, { signal })
  if (!response.ok || !response.body) throw new Error(`No se pudo descargar el modelo (HTTP ${response.status}).`)
  const hash = createHash('sha256')
  let received = 0
  async function* chunks() {
    for await (const chunk of response.body as any as AsyncIterable<Uint8Array>) {
      hash.update(chunk)
      received += chunk.length
      onProgress(Math.min(1, received / item.size))
      yield chunk
    }
  }
  try {
    await pipeline(Readable.from(chunks(), { objectMode: false }), createWriteStream(to), { signal })
  } catch (error) {
    await rm(to, { force: true })
    signal?.throwIfAborted()
    if ((error as NodeJS.ErrnoException).code === 'ENOSPC') throw new Error('No queda espacio en el disco para el modelo de voz.')
    throw error
  }
  if (hash.digest('hex') !== item.sha256) {
    await rm(to, { force: true })
    throw new Error('La descarga del modelo llegó dañada. Inténtalo de nuevo.')
  }
}

function untar(archive: string, into: string, signal?: AbortSignal): Promise<void> {
  // Windows 10 y macOS traen un tar que entiende bzip2. En Windows se usa la ruta
  // completa para no tomar otro tar que esté antes en el PATH.
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
  return new Promise((resolve, reject) => {
    const child = spawn(tar, ['-xjf', archive, '-C', into], { signal, windowsHide: true })
    let errors = ''
    child.stderr.on('data', (d: Buffer) => (errors += d.toString()))
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`No se pudo descomprimir el modelo: ${errors}`))))
  })
}

async function install(model: Model, signal: AbortSignal | undefined, onProgress: (stage: string, value: number | null) => void) {
  const root = modelsDir()
  // Hacen falta el archivo comprimido y, además, su contenido.
  const disk = await statfs(root).catch(() => null)
  const needed = model.size * 2.8
  if (disk && disk.bavail * disk.bsize < needed) {
    throw new Error(`Para el modelo de voz hacen falta unos ${(needed / 1e9).toFixed(1)} GB libres en el disco.`)
  }
  const packed = join(root, 'modelo.tar.bz2')
  const staging = join(root, 'descomprimiendo')
  try {
    await download(model, packed, signal, (v) => onProgress('Descargando el modelo de voz (solo la primera vez)', v))
    onProgress('Descomprimiendo el modelo de voz', null)
    await rm(staging, { recursive: true, force: true })
    await mkdir(staging)
    await untar(packed, staging, signal)
    await rm(join(root, model.name), { recursive: true, force: true })
    await rename(join(staging, model.name), join(root, model.name))
  } finally {
    await rm(packed, { force: true })
    await rm(staging, { recursive: true, force: true })
  }
}

/** Descarga, la primera vez, los modelos de voz que pide el idioma (unos 430 a 920 MB). */
export async function ensureModels(
  language: SpokenLanguage,
  signal: AbortSignal | undefined,
  onProgress: (stage: string, value: number | null) => void
): Promise<void> {
  await mkdir(modelsDir(), { recursive: true })
  if (!(await exists(vadPath()))) {
    await download(VAD, `${vadPath()}.parcial`, signal, () => {})
    await rename(`${vadPath()}.parcial`, vadPath())
  }
  for (const key of NEEDED[language]) {
    if (!(await allExist(filesOf(MODELS[key])))) await install(MODELS[key], signal, onProgress)
  }
}

const RELEASES = 'https://github.com/k2-fsa/sherpa-onnx/releases/download'

const SEGMENTATION: Model = {
  name: 'sherpa-onnx-pyannote-segmentation-3-0',
  url: `${RELEASES}/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2`,
  sha256: '24615ee884c897d9d2ba09bb4d30da6bb1b15e685065962db5b02e76e4996488',
  size: 6958444,
  files: ['model.onnx']
}

const EMBEDDING: Download = {
  url: `${RELEASES}/speaker-recongition-models/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx`,
  sha256: '98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5',
  size: 29596979
}

export const speakerModels = () => ({
  segmentation: join(modelsDir(), SEGMENTATION.name, 'model.onnx'),
  embedding: join(modelsDir(), 'voces.onnx')
})

/** Descarga, la primera vez, lo necesario para separar voces (unos 37 MB). */
export async function ensureSpeakerModels(signal: AbortSignal | undefined, onProgress: (stage: string, value: number | null) => void) {
  await mkdir(modelsDir(), { recursive: true })
  const { segmentation, embedding } = speakerModels()
  if (!(await exists(segmentation))) await install(SEGMENTATION, signal, onProgress)
  if (!(await exists(embedding))) {
    await download(EMBEDDING, `${embedding}.parcial`, signal, (v) => onProgress('Descargando el modelo de voces (solo la primera vez)', v))
    await rename(`${embedding}.parcial`, embedding)
  }
}
