// Los servicios externos se prueban con respuestas simuladas: no hay claves ni red.
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Cue } from '../src/shared/types'

const fetch = vi.fn()
vi.mock('electron', () => ({ net: { fetch: (...args: unknown[]) => fetch(...args) } }))

const { Incomplete, publishTexts, reviewCues, suggestClips, translateCues } = await import('../src/main/llm')
const { transcribeElevenLabs } = await import('../src/main/transcribe/elevenlabs')

function claudeReply(text: string, stop = 'end_turn'): Response {
  const events = [
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } },
    { type: 'message_stop' }
  ]
  return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' }
  })
}

const cue = (id: string, text: string): Cue => ({ id, start: 0, end: 1, text, words: [], doubts: [] })
const context = { key: 'k', model: 'claude-opus-5-6' as const, glossary: 'SubSub' }

beforeEach(() => fetch.mockReset())

describe('Claude', () => {
  it('corrige solo las líneas devueltas y deja constancia del cambio', async () => {
    fetch.mockResolvedValueOnce(claudeReply(JSON.stringify({ changes: [{ id: 'b', text: 'por tú', note: '' }, { id: 'zz', text: 'x', note: '' }] })))
    const result = await reviewCues([cue('a', 'hola'), cue('b', 'por King')], context)
    expect(result.map((c) => c.text)).toEqual(['hola', 'por tú'])
    expect(result[1].doubts).toEqual(['Se corrigió. Antes decía: «por King»'])

    const [url, init] = fetch.mock.calls[0]
    const body = JSON.parse(init.body)
    expect(String(url)).toContain('/v1/messages')
    expect(body).toMatchObject({ model: 'claude-opus-5-6', stream: true, fallbacks: 'default', output_config: { format: { type: 'json_schema' } } })
    expect(body.system).toContain('SubSub')
  })

  it('traduce y no envía el respaldo con Haiku', async () => {
    fetch.mockResolvedValueOnce(claudeReply(JSON.stringify({ lines: [{ id: 'a', text: 'hello' }] })))
    const result = await translateCues([cue('a', 'hola')], 'en', { ...context, model: 'claude-haiku-5-5' })
    expect(result[0].translation).toBe('hello')
    expect(JSON.parse(fetch.mock.calls[0][1].body).fallbacks).toBeUndefined()
  })

  it('reintenta una vez y avisa si la respuesta sigue incompleta', async () => {
    fetch.mockImplementation(async () => claudeReply('{"lines":[', 'max_tokens'))
    await expect(translateCues([cue('a', 'hola')], 'en', context)).rejects.toThrow('max_tokens')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('conserva los lotes ya traducidos si falla uno posterior', async () => {
    const cues = Array.from({ length: 61 }, (_, i) => cue(`c${i}`, 'hola'))
    const first = JSON.stringify({ lines: cues.slice(0, 60).map((c) => ({ id: c.id, text: 'hello' })) })
    fetch.mockResolvedValueOnce(claudeReply(first)).mockImplementation(async () => claudeReply('{', 'max_tokens'))
    const error = await translateCues(cues, 'en', context).catch((e) => e)
    expect(error).toBeInstanceOf(Incomplete)
    expect([error.done, error.total]).toEqual([60, 61])
    expect([error.cues[0].translation, error.cues[60].translation]).toEqual(['hello', undefined])
  })
})

describe('Claude para publicar', () => {
  it('devuelve los textos con la forma pedida', async () => {
    const texts = { titles: ['Uno'], description: 'D', hashtags: ['#a'], chapters: [] }
    fetch.mockImplementation(async () => claudeReply(JSON.stringify(texts)))
    expect(await publishTexts([cue('a', 'hola')], context)).toEqual(texts)
  })

  it('convierte las líneas elegidas en clips con sus tiempos', async () => {
    const cues = [{ ...cue('a', 'uno'), start: 5, end: 8 }, { ...cue('b', 'dos'), start: 9, end: 30 }]
    const clips = [
      { first: 'a', last: 'b', title: 'T', reason: 'R' },
      { first: 'a', last: 'no-existe', title: 'X', reason: '' }
    ]
    fetch.mockImplementation(async () => claudeReply(JSON.stringify({ clips })))
    expect(await suggestClips(cues, context)).toEqual([{ start: 5, end: 30, title: 'T', reason: 'R' }])
  })
})

describe('ElevenLabs', () => {
  it('convierte las palabras e ignora los espacios', async () => {
    const audio = join(tmpdir(), 'subsub-prueba.flac')
    await writeFile(audio, 'x')
    fetch.mockResolvedValueOnce(
      Response.json({ words: [{ text: 'Hola', start: 0, end: 0.4, type: 'word', logprob: -0.1 }, { text: ' ', start: 0.4, end: 0.5, type: 'spacing' }] })
    )
    const words = await transcribeElevenLabs(audio, 'k', 'SubSub', new AbortController().signal)
    expect(words).toEqual([{ text: 'Hola', start: 0, end: 0.4, conf: Math.exp(-0.1) }])
    const form = fetch.mock.calls[0][1].body as FormData
    expect([form.get('model_id'), form.get('keyterms')]).toEqual(['scribe_v2', 'SubSub'])
  })

  it('explica una clave rechazada', async () => {
    fetch.mockResolvedValueOnce(new Response('', { status: 401 }))
    await expect(transcribeElevenLabs(join(tmpdir(), 'subsub-prueba.flac'), 'k', '', new AbortController().signal)).rejects.toThrow('rechazó la clave')
  })
})
