import { utilityProcess } from 'electron'
import { createRequire } from 'node:module'
import { dirname, delimiter } from 'node:path'
import type { Turn } from '../../shared/speakers'
import type { SpokenLanguage, Word } from '../../shared/types'
import { modelPaths, speakerModels } from '../models'
import workerPath from './worker?modulePath'
import type { WorkerReply, WorkerRequest } from './worker'

const require = createRequire(import.meta.url)

/** En macOS y Linux las bibliotecas del reconocedor se buscan por variable de entorno. */
function libraryEnv(): Record<string, string> {
  const platform = process.platform === 'win32' ? 'win' : process.platform
  const manifest = require.resolve(`sherpa-onnx-${platform}-${process.arch}/package.json`)
  const dir = dirname(manifest).replace('app.asar', 'app.asar.unpacked')
  const name = process.platform === 'darwin' ? 'DYLD_LIBRARY_PATH' : process.platform === 'win32' ? 'PATH' : 'LD_LIBRARY_PATH'
  return { [name]: [dir, process.env[name]].filter(Boolean).join(delimiter) }
}

/** El reconocedor corre en un proceso aparte que se descarta al terminar. */
function runWorker<T>(request: WorkerRequest, signal: AbortSignal, onProgress: (value: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const worker = utilityProcess.fork(workerPath, [], { env: { ...process.env, ...libraryEnv() } as Record<string, string>, stdio: 'inherit' })
    let settled = false
    const finish = (done: () => void) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', abort)
      worker.kill()
      done()
    }
    const abort = () => finish(() => reject(signal.reason))
    signal.addEventListener('abort', abort)
    worker.on('message', (reply: WorkerReply) => {
      if (reply.type === 'progress') onProgress(reply.value)
      else if (reply.type === 'done') finish(() => resolve(reply.result as T))
      else finish(() => reject(new Error(reply.message)))
    })
    worker.on('exit', (code) => finish(() => reject(new Error(`El reconocedor se cerró de forma inesperada (${code}).`))))
    worker.postMessage(request)
  })
}

export const transcribeLocal = (
  audio: string,
  language: SpokenLanguage,
  keep: string[],
  signal: AbortSignal,
  onProgress: (value: number) => void
) => runWorker<Word[]>({ audio, model: modelPaths(language), keep }, signal, onProgress)

export const separateSpeakers = (audio: string, people: number | null, signal: AbortSignal) =>
  runWorker<Turn[]>({ audio, speakers: speakerModels(), people }, signal, () => {})
