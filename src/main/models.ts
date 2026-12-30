import { net } from 'electron'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { once } from 'node:events'
import { modelsDir } from './paths'

const BASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models'
const PARAKEET = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8'
const ARCHIVE = {
  url: `${BASE}/${PARAKEET}.tar.bz2`,
  sha256: '45894326b0394a80b928be7f80dad937e94275acd0ebbd8de356c95f4d539f9d',
  size: 488140948
}
const VAD = {
  url: `${BASE}/silero_vad.onnx`,
  sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6',
  size: 643854
}

export function modelFiles() {
  const dir = join(modelsDir(), PARAKEET)
  return {
    vad: join(modelsDir(), 'silero_vad.onnx'),
    encoder: join(dir, 'encoder.int8.onnx'),
    weights: join(dir, 'encoder.int8.weights'),
    decoder: join(dir, 'decoder.int8.onnx'),
    joiner: join(dir, 'joiner.int8.onnx'),
    tokens: join(dir, 'tokens.txt')
  }
}

const exists = (path: string) => stat(path).then(() => true, () => false)

export async function modelReady(): Promise<boolean> {
  const files = await Promise.all(Object.values(modelFiles()).map(exists))
  return files.every(Boolean)
}

async function download(
  item: { url: string; sha256: string; size: number },
  to: string,
  signal: AbortSignal | undefined,
  onProgress: (value: number) => void
): Promise<void> {
  const response = await net.fetch(item.url, { signal })
  if (!response.ok || !response.body) throw new Error(`No se pudo descargar el modelo (HTTP ${response.status}).`)
  const hash = createHash('sha256')
  const file = createWriteStream(to)
  let received = 0
  try {
    for await (const chunk of response.body as any as AsyncIterable<Uint8Array>) {
      hash.update(chunk)
      received += chunk.length
      onProgress(Math.min(1, received / item.size))
      if (!file.write(chunk)) await once(file, 'drain')
    }
  } finally {
    file.end()
    await once(file, 'close')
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

/** Descarga el modelo de voz la primera vez (unos 490 MB). */
export async function ensureModel(
  signal: AbortSignal | undefined,
  onProgress: (stage: string, value: number | null) => void
): Promise<void> {
  if (await modelReady()) return
  const root = modelsDir()
  await mkdir(root, { recursive: true })
  const files = modelFiles()

  if (!(await exists(files.vad))) {
    await download(VAD, `${files.vad}.parcial`, signal, () => {})
    await rename(`${files.vad}.parcial`, files.vad)
  }

  const archive = join(root, 'modelo.tar.bz2')
  const staging = join(root, 'descomprimiendo')
  try {
    await download(ARCHIVE, archive, signal, (v) => onProgress('Descargando el modelo de voz (solo la primera vez)', v))
    onProgress('Descomprimiendo el modelo de voz', null)
    await rm(staging, { recursive: true, force: true })
    await mkdir(staging)
    await untar(archive, staging, signal)
    await rm(join(root, PARAKEET), { recursive: true, force: true })
    await rename(join(staging, PARAKEET), join(root, PARAKEET))
  } finally {
    await rm(archive, { force: true })
    await rm(staging, { recursive: true, force: true })
  }
}
