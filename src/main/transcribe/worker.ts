// Proceso aparte: el reconocimiento bloquea el hilo y no debe congelar la ventana.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import { tokensToWords } from '../../shared/words'
import type { Word } from '../../shared/types'

const require = createRequire(import.meta.url)
const RATE = 16000
const WINDOW = 512
const MAX_CHUNK = 20
const JOIN_GAP = 0.6
const PAD = 0.15

export interface WorkerRequest {
  audio: string
  model: { vad: string; encoder: string; decoder: string; joiner: string; tokens: string }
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

function transcribe({ audio, model }: WorkerRequest): Word[] {
  const sherpa = require('sherpa-onnx-node')
  const data = readFileSync(audio)
  const samples = new Float32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength - (data.byteLength % 4)))
  const recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: model.encoder, decoder: model.decoder, joiner: model.joiner },
      tokens: model.tokens,
      numThreads: Math.max(1, Math.min(8, availableParallelism() - 1)),
      provider: 'cpu',
      modelType: 'nemo_transducer'
    }
  })

  const ranges = mergeRanges(speechRanges(sherpa, samples, model.vad))
  const words: Word[] = []
  ranges.forEach(([start, end], i) => {
    // El margen no debe invadir el tramo vecino, o se repetirían palabras.
    const before = i > 0 ? (ranges[i - 1][1] + start) / 2 : 0
    const after = i + 1 < ranges.length ? (end + ranges[i + 1][0]) / 2 : samples.length / RATE
    const from = Math.max(before, start - PAD)
    const to = Math.min(after, end + PAD)
    const stream = recognizer.createStream()
    stream.acceptWaveform({ sampleRate: RATE, samples: samples.slice(Math.floor(from * RATE), Math.ceil(to * RATE)) })
    recognizer.decode(stream)
    const result = recognizer.getResult(stream)
    const tokens = (result.tokens as string[]).map((text, t) => ({
      text,
      start: result.timestamps[t],
      duration: result.durations?.[t] ?? 0.08,
      logprob: result.ys_log_probs?.[t] ?? null
    }))
    words.push(...tokensToWords(tokens, from))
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
