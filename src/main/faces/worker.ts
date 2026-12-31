// Proceso aparte: busca caras cuadro a cuadro y mide cuánto mueve la boca cada una.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import { sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Face } from '../../shared/reframe'

const require = createRequire(import.meta.url)

export interface FacesRequest {
  ffmpeg: string
  video: string
  /** Modelo del detector y carpeta del motor que lo ejecuta. */
  model: string
  runtime: string
  width: number
  height: number
  duration: number
}

export type FacesReply =
  | { type: 'progress'; value: number }
  | { type: 'done'; fps: number; samples: Face[][] }
  | { type: 'error'; message: string }

const FPS = 6
// Los cuadros se leen al doble de lo que usa el detector, para ver mejor la boca.
const W = 640
const H = 480
const FRAME = W * H * 3
const INPUT_W = 320
const INPUT_H = 240

const send = (reply: FacesReply) => process.parentPort.postMessage(reply)

interface Box {
  x1: number
  y1: number
  x2: number
  y2: number
  score: number
}

const overlap = (a: Box, b: Box) => {
  const w = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)
  const h = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1)
  if (w <= 0 || h <= 0) return 0
  const both = w * h
  return both / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - both)
}

/** El cuadro a la mitad, en el formato que espera el detector. */
function input(frame: Buffer): Float32Array {
  const data = new Float32Array(3 * INPUT_W * INPUT_H)
  for (let y = 0; y < INPUT_H; y++) {
    for (let x = 0; x < INPUT_W; x++) {
      const at = (y * 2 * W + x * 2) * 3
      for (let c = 0; c < 3; c++) {
        const sum = frame[at + c] + frame[at + 3 + c] + frame[at + W * 3 + c] + frame[at + W * 3 + 3 + c]
        data[c * INPUT_W * INPUT_H + y * INPUT_W + x] = (sum / 4 - 127) / 128
      }
    }
  }
  return data
}

/** Recorte en grises de tamaño fijo y sin su brillo medio, para comparar entre cuadros. */
function patch(frame: Buffer, x1: number, y1: number, x2: number, y2: number): Float32Array {
  const out = new Float32Array(24 * 12)
  let mean = 0
  for (let j = 0; j < 12; j++) {
    for (let i = 0; i < 24; i++) {
      const x = Math.max(0, Math.min(W - 1, Math.round(x1 + ((i + 0.5) / 24) * (x2 - x1))))
      const y = Math.max(0, Math.min(H - 1, Math.round(y1 + ((j + 0.5) / 12) * (y2 - y1))))
      const at = (y * W + x) * 3
      const gray = (frame[at] + frame[at + 1] + frame[at + 2]) / 3
      out[j * 24 + i] = gray
      mean += gray / out.length
    }
  }
  return out.map((v) => v - mean)
}

const difference = (a: Float32Array, b: Float32Array) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length

interface Track {
  id: number
  box: Box
  mouth: Float32Array
  eyes: Float32Array
  seen: number
}

async function analyze(request: FacesRequest): Promise<Face[][]> {
  const ort = require('onnxruntime-web')
  ort.env.wasm.wasmPaths = pathToFileURL(request.runtime + sep).href
  ort.env.wasm.numThreads = Math.max(1, Math.min(4, availableParallelism() - 1))
  // Sin avisos del motor: no sirven aquí.
  ort.env.logLevel = 'error'
  const session = await ort.InferenceSession.create(readFileSync(request.model), { logSeverityLevel: 3 })

  // Todo el video cabe en 640×480 sin deformarse; el resto se rellena de negro.
  const scale = Math.min(W / request.width, H / request.height)
  const width = Math.round((request.width * scale) / 2) * 2
  const height = Math.round((request.height * scale) / 2) * 2
  const left = (W - width) / 2
  const filters = `fps=${FPS},scale=${width}:${height},pad=${W}:${H}:${left}:${(H - height) / 2}`
  const child = spawn(request.ffmpeg, ['-v', 'error', '-i', request.video, '-an', '-vf', filters, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  })
  let errors = ''
  child.stderr.on('data', (d: Buffer) => (errors = (errors + d.toString()).slice(-2000)))
  const closed = new Promise<number | null>((resolve, reject) => {
    child.on('error', reject)
    child.on('close', resolve)
  })

  const samples: Face[][] = []
  let tracks: Track[] = []
  let nextId = 0
  let pending: Buffer = Buffer.alloc(0)

  const look = async (frame: Buffer) => {
    const output = await session.run({ input: new ort.Tensor('float32', input(frame), [1, 3, INPUT_H, INPUT_W]) })
    const scores = output.scores.data as Float32Array
    const boxes = output.boxes.data as Float32Array
    const found: Box[] = []
    for (let i = 0; i < scores.length / 2; i++) {
      const score = scores[i * 2 + 1]
      if (score > 0.75) found.push({ x1: boxes[i * 4] * W, y1: boxes[i * 4 + 1] * H, x2: boxes[i * 4 + 2] * W, y2: boxes[i * 4 + 3] * H, score })
    }
    const faces: Box[] = []
    for (const box of found.sort((a, b) => b.score - a.score)) {
      if (faces.every((f) => overlap(f, box) < 0.3)) faces.push(box)
    }

    const at = samples.length
    const free = new Set(tracks)
    samples.push(
      faces.map((box) => {
        const w = box.x2 - box.x1
        const h = box.y2 - box.y1
        // La misma persona que antes: la que más se le solapa o está al lado.
        const near = (t: Track) => overlap(t.box, box) + (Math.abs((t.box.x1 + t.box.x2) / 2 - (box.x1 + box.x2) / 2) < w * 0.6 ? 0.1 : 0)
        const known = [...free].filter((t) => near(t) > 0.05).sort((a, b) => near(b) - near(a))[0]
        const mouth = patch(frame, box.x1 + w * 0.22, box.y1 + h * 0.62, box.x2 - w * 0.22, box.y1 + h * 0.95)
        const eyes = patch(frame, box.x1 + w * 0.15, box.y1 + h * 0.2, box.x2 - w * 0.15, box.y1 + h * 0.5)
        // Lo que se mueve toda la cabeza no cuenta como hablar.
        const motion = known ? Math.max(0, difference(mouth, known.mouth) - 0.7 * difference(eyes, known.eyes)) : 0
        const track: Track = { id: known?.id ?? nextId++, box, mouth, eyes, seen: at }
        if (known) {
          free.delete(known)
          tracks = tracks.filter((t) => t !== known)
        }
        tracks.push(track)
        const x = ((box.x1 + box.x2) / 2 - left) / width
        return { id: track.id, x: Math.max(0, Math.min(1, x)), size: w / width, motion }
      })
    )
    // Quien lleva más de dos segundos sin verse se olvida.
    tracks = tracks.filter((t) => at - t.seen < FPS * 2)
  }

  const expected = Math.max(1, request.duration * FPS)
  for await (const chunk of child.stdout) {
    pending = pending.length ? Buffer.concat([pending, chunk as Buffer]) : (chunk as Buffer)
    while (pending.length >= FRAME) {
      await look(pending.subarray(0, FRAME))
      pending = pending.subarray(FRAME)
      if (samples.length % FPS === 0) send({ type: 'progress', value: Math.min(1, samples.length / expected) })
    }
  }
  if ((await closed) !== 0) throw new Error(`No se pudo leer el video: ${errors}`)
  return samples
}

process.parentPort.once('message', async (event) => {
  try {
    send({ type: 'done', fps: FPS, samples: await analyze(event.data as FacesRequest) })
  } catch (error) {
    send({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
})
