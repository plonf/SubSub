// Proceso aparte: el reconocimiento bloquea el hilo y no debe congelar la ventana.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import { fixSpanish } from '../../shared/language'
import { tokensToWords } from '../../shared/words'
import type { Word } from '../../shared/types'
import type { ModelPaths } from '../models'

const require = createRequire(import.meta.url)
const RATE = 16000
const WINDOW = 512
const MAX_CHUNK = 20
const JOIN_GAP = 0.6
const PAD = 0.15

export interface WorkerRequest {
  audio: string
  model: ModelPaths
  /** Términos que la persona pidió escribir así. */
  keep: string[]
}

export type WorkerReply =
  | { type: 'progress'; value: number }
  | { type: 'done'; words: Word[] }
  | { type: 'error'; message: string }

const send = (reply: WorkerReply) => process.parentPort.postMessage(reply)

function speechRanges(sherpa: any, samples: Float32Array, vadModel: string): [number, number][] {
  const vad = new sherpa.Vad(
    {
      sileroVad: { model: vadModel, threshold: 0.4, minSilenceDuration: 0.25, minSpeechDuration: 0.2, maxSpeechDuration: MAX_CHUNK - 2, windowSize: WINDOW },
      sampleRate: RATE,
      numThreads: 1
    },
    60
  )
  const ranges: [number, number][] = []
  const drain = () => {
    while (!vad.isEmpty()) {
      // false: Electron no admite memoria externa creada por el complemento.
      const segment = vad.front(false)
      vad.pop()
      ranges.push([segment.start / RATE, (segment.start + segment.samples.length) / RATE])
    }
  }
  for (let i = 0; i + WINDOW <= samples.length; i += WINDOW) {
    vad.acceptWaveform(samples.subarray(i, i + WINDOW))
    drain()
  }
  vad.flush()
  drain()
  return ranges
}

/** Junta tramos cercanos: con más contexto el reconocimiento mejora. */
function mergeRanges(ranges: [number, number][]): [number, number][] {
  const merged: [number, number][] = []
  for (const [start, end] of ranges) {
    const last = merged[merged.length - 1]
    if (last && start - last[1] < JOIN_GAP && end - last[0] <= MAX_CHUNK) last[1] = end
    else merged.push([start, end])
  }
  return merged
}

function createRecognizer(sherpa: any, config: object) {
  return new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: { ...config, numThreads: Math.max(1, Math.min(8, availableParallelism() - 1)), provider: 'cpu' }
  })
}

function recognize(recognizer: any, samples: Float32Array, offset: number): Word[] {
  const stream = recognizer.createStream()
  stream.acceptWaveform({ sampleRate: RATE, samples })
  recognizer.decode(stream)
  const result = recognizer.getResult(stream)
  const tokens = (result.tokens as string[]).map((text, t) => ({
    text,
    start: result.timestamps[t],
    duration: result.durations?.[t] ?? 0.08,
    logprob: result.ys_log_probs?.[t] ?? null
  }))
  return tokensToWords(tokens, offset)
}

function transcribe({ audio, model, keep }: WorkerRequest): Word[] {
  const sherpa = require('sherpa-onnx-node')
  const data = readFileSync(audio)
  const samples = new Float32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength - (data.byteLength % 4)))

  const main = (model.general ?? model.english)!
  const recognizer = createRecognizer(sherpa, {
    transducer: { encoder: main.encoder, decoder: main.decoder, joiner: main.joiner },
    tokens: main.tokens,
    modelType: 'nemo_transducer'
  })
  const spanish = model.spanish
    ? createRecognizer(sherpa, { nemoCtc: { model: model.spanish.model }, tokens: model.spanish.tokens })
    : null

  const ranges = mergeRanges(speechRanges(sherpa, samples, model.vad))
  const words: Word[] = []
  ranges.forEach(([start, end], i) => {
    // El margen no debe invadir el tramo vecino, o se repetirían palabras.
    const before = i > 0 ? (ranges[i - 1][1] + start) / 2 : 0
    const after = i + 1 < ranges.length ? (end + ranges[i + 1][0]) / 2 : samples.length / RATE
    const from = Math.max(before, start - PAD)
    const to = Math.min(after, end + PAD)
    const chunk = samples.slice(Math.floor(from * RATE), Math.ceil(to * RATE))
    const heard = recognize(recognizer, chunk, from)
    words.push(...(spanish ? fixSpanish(heard, recognize(spanish, chunk, from), keep) : heard))
    send({ type: 'progress', value: (i + 1) / ranges.length })
  })
  return words
}

process.parentPort.once('message', (event) => {
  try {
    send({ type: 'done', words: transcribe(event.data as WorkerRequest) })
  } catch (error) {
    send({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
})
