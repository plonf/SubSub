import { net } from 'electron'
import { readFile } from 'node:fs/promises'
import type { SpokenLanguage, Word } from '../../shared/types'

export const glossaryTerms = (glossary: string) => glossary.split(/[,\n]/).map((t) => t.trim()).filter(Boolean)

/** Transcripción con ElevenLabs Scribe. Envía el audio (no el video) al servicio. */
export async function transcribeElevenLabs(
  flac: string,
  key: string,
  glossary: string,
  signal: AbortSignal,
  language: SpokenLanguage = 'mixed'
): Promise<Word[]> {
  const form = new FormData()
  form.append('model_id', 'scribe_v2')
  form.append('timestamps_granularity', 'word')
  form.append('tag_audio_events', 'false')
  if (language !== 'mixed') form.append('language_code', language)
  form.append('file', new Blob([await readFile(flac)], { type: 'audio/flac' }), 'audio.flac')
  for (const term of glossaryTerms(glossary).filter((t) => t.length < 50).slice(0, 100)) {
    form.append('keyterms', term)
  }

  const response = await net.fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST',
    headers: { 'xi-api-key': key },
    body: form,
    signal
  })
  if (response.status === 401) throw new Error('ElevenLabs rechazó la clave. Revísala en Ajustes.')
  if (!response.ok) {
    throw new Error(`ElevenLabs respondió ${response.status}: ${(await response.text()).slice(0, 300)}`)
  }
  const result = (await response.json()) as {
    words?: { text: string; start?: number; end?: number; type: string; logprob?: number }[]
  }
  return (result.words ?? [])
    .filter((w) => w.type === 'word' && w.start != null && w.end != null && w.text.trim())
    .map((w) => ({ text: w.text.trim(), start: w.start!, end: w.end!, conf: w.logprob == null ? 1 : Math.exp(w.logprob) }))
}
