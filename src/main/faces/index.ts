import { utilityProcess } from 'electron'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { cropFraction, follow } from '../../shared/reframe'
import type { Project, Reframe, Span } from '../../shared/types'
import { binary, resourcesDir } from '../paths'
import workerPath from './worker?modulePath'
import type { FacesReply, FacesRequest } from './worker'

const require = createRequire(import.meta.url)

/** Busca las caras del video y decide el recorrido de la cámara. */
export async function findFraming(project: Project, signal: AbortSignal, onProgress: (value: number) => void): Promise<Reframe> {
  const { media, videoPath, cues } = project
  const request: FacesRequest = {
    ffmpeg: binary('ffmpeg'),
    video: videoPath,
    model: join(resourcesDir(), 'face', 'ultraface-rfb-320.onnx'),
    // El motor carga sus archivos del disco: fuera del paquete comprimido.
    runtime: dirname(require.resolve('onnxruntime-web')).replace('app.asar', 'app.asar.unpacked'),
    width: media.width,
    height: media.height,
    duration: media.duration
  }
  const reply = await new Promise<Extract<FacesReply, { type: 'done' }>>((resolve, reject) => {
    signal.throwIfAborted()
    // Sin salida de texto: en Mac, escribir en una heredada puede fallar y romper el análisis.
    const worker = utilityProcess.fork(workerPath, [], { stdio: 'ignore' })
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
    worker.on('message', (message: FacesReply) => {
      if (message.type === 'progress') onProgress(message.value)
      else if (message.type === 'done') finish(() => resolve(message))
      else finish(() => reject(new Error(message.message)))
    })
    worker.on('exit', (code) => finish(() => reject(new Error(`El detector de caras se cerró de forma inesperada (${code}).`))))
    worker.postMessage(request)
  })
  if (!reply.samples.some((faces) => faces.length)) {
    throw new Error('No encontré ninguna cara. Puedes dejar el encuadre en el centro y ajustarlo línea por línea.')
  }
  // Con las palabras se sabe cuándo hay alguien hablando.
  const speech = cues.flatMap((c): Span[] => (c.words.length ? c.words : [c]))
  return follow(reply.samples, { fps: reply.fps, crop: cropFraction(media), speech })
}
