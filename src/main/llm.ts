import Anthropic from '@anthropic-ai/sdk'
import { net } from 'electron'
import { wordsChanged } from '../shared/checks'
import { LOW_CONFIDENCE } from '../shared/segment'
import type { Clip, Cue, Language, LlmModel, PublishTexts, SpokenLanguage } from '../shared/types'

const BATCH = 60
const LANGUAGE_NAME: Record<Language, string> = { es: 'español', en: 'inglés' }

export interface LlmContext {
  key: string
  model: LlmModel
  glossary: string
  language?: SpokenLanguage
  signal?: AbortSignal
  onProgress?: (value: number) => void
}

const listSchema = (key: string, fields: string[]) => ({
  type: 'object' as const,
  additionalProperties: false,
  required: [key],
  properties: {
    [key]: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: fields,
        properties: Object.fromEntries(fields.map((f) => [f, { type: 'string' }]))
      }
    }
  }
})

/** Se hizo una parte del trabajo antes de fallar: `cues` la conserva. */
export class Incomplete extends Error {
  constructor(
    cause: Error,
    readonly cues: Cue[],
    readonly done: number,
    readonly total: number
  ) {
    super(cause.message)
  }
}

async function ask<T>(context: LlmContext, system: string, input: unknown, schema: object): Promise<T> {
  const client = new Anthropic({ apiKey: context.key, fetch: net.fetch as unknown as typeof fetch })
  // Si el modelo declina una petición, la API la reintenta con otro. Haiku no lo admite.
  const fallback = context.model === 'claude-haiku-5-5' ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }
  try {
    const stream = client.beta.messages.stream(
      {
        model: context.model,
        max_tokens: 32000,
        system,
        output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
        messages: [{ role: 'user', content: JSON.stringify(input) }],
        ...fallback
      } as any,
      { signal: context.signal }
    )
    const message = await stream.finalMessage()
    if (message.stop_reason !== 'end_turn') throw new Error(`Claude no completó la respuesta (${message.stop_reason}).`)
    const text = message.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
    return JSON.parse(text) as T
  } catch (error) {
    context.signal?.throwIfAborted()
    if (error instanceof Anthropic.AuthenticationError) throw new Error('Anthropic rechazó la clave. Revísala en Ajustes.')
    if (error instanceof Anthropic.RateLimitError) throw new Error('Anthropic limitó las peticiones. Espera un momento y reintenta.')
    if (error instanceof Anthropic.APIError) throw new Error(`Anthropic respondió ${error.status ?? 'con un error'}: ${error.message.slice(0, 300)}`)
    throw error
  }
}

function batches<T>(items: T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += BATCH) out.push(items.slice(i, i + BATCH))
  return out
}

const spokenNote = (language?: SpokenLanguage) =>
  language === 'es' || language === 'en'
    ? `\nEl video está en ${LANGUAGE_NAME[language]}: una palabra suelta en otro idioma suele ser un error del reconocedor, salvo que sea un nombre o un término que se use así.`
    : ''

const glossaryNote = (glossary: string) =>
  glossary.trim() ? `\nNombres y términos que deben escribirse así:\n${glossary.trim()}` : ''

/** Un lote que falla se intenta una vez más, salvo que la clave no sirva o se cancele. */
async function askTwice<T>(context: LlmContext, system: string, input: unknown, schema: object): Promise<T> {
  try {
    return await ask<T>(context, system, input, schema)
  } catch (error) {
    context.signal?.throwIfAborted()
    if (error instanceof Error && error.message.startsWith('Anthropic rechazó')) throw error
    return ask<T>(context, system, input, schema)
  }
}

/** Corrige errores de reconocimiento sin mover tiempos ni texto entre líneas. */
export async function reviewCues(cues: Cue[], context: LlmContext): Promise<Cue[]> {
  const system = `Corriges la transcripción automática de un video en español o inglés, dividida en líneas de subtítulo.
Corrige solo errores de reconocimiento, ortografía, tildes, puntuación y mayúsculas, respetando lo que la persona dijo: sin reformular, resumir, traducir ni quitar muletillas.
Cada línea conserva su "id" y su contenido; no pases palabras de una línea a otra.
"weak" lista las palabras que el reconocedor entendió con poca seguridad. Decide con el contexto. Si no puedes decidir, deja el texto como está y explica la duda en "note".
Devuelve en "changes" únicamente las líneas que corrijas o sobre las que tengas dudas. "note" va vacío si no hay duda.${spokenNote(context.language)}${glossaryNote(context.glossary)}`

  const result = new Map(cues.map((c) => [c.id, c]))
  const groups = batches(cues)
  for (const [i, group] of groups.entries()) {
    const input = group.map((c) => ({
      id: c.id,
      text: c.text,
      weak: c.words.filter((w) => w.conf < LOW_CONFIDENCE).map((w) => w.text)
    }))
    let answer: { changes: { id: string; text: string; note: string }[] }
    try {
      answer = await askTwice(context, system, input, listSchema('changes', ['id', 'text', 'note']))
    } catch (error) {
      context.signal?.throwIfAborted()
      if (i === 0) throw error
      throw new Incomplete(error as Error, cues.map((c) => result.get(c.id)!), i * BATCH, cues.length)
    }
    for (const change of answer.changes) {
      const cue = result.get(change.id)
      if (!cue || !change.text.trim()) continue
      const doubts = [...cue.doubts]
      if (wordsChanged(cue.text, change.text)) doubts.push(`Se corrigió. Antes decía: «${cue.text}»`)
      if (change.note.trim()) doubts.push(change.note.trim())
      result.set(cue.id, { ...cue, text: change.text.trim(), doubts })
    }
    context.onProgress?.((i + 1) / groups.length)
  }
  return cues.map((c) => result.get(c.id)!)
}

export async function translateCues(cues: Cue[], to: Language, context: LlmContext): Promise<Cue[]> {
  const system = `Traduces subtítulos al ${LANGUAGE_NAME[to]}.
Recibes las líneas en orden; una oración puede continuar en la línea siguiente. Tradúcelas de forma natural y breve, para que se lean a tiempo, repartiendo el sentido de modo que cada línea corresponda a lo que se oye en ella.
Devuelve en "lines" una traducción por cada "id". Si una línea ya está en ${LANGUAGE_NAME[to]}, cópiala.${glossaryNote(context.glossary)}`

  const translations = new Map<string, string>()
  const applied = () => cues.map((c) => ({ ...c, translation: translations.get(c.id) ?? c.translation }))
  const groups = batches(cues)
  for (const [i, group] of groups.entries()) {
    let answer: { lines: { id: string; text: string }[] }
    try {
      answer = await askTwice(context, system, group.map((c) => ({ id: c.id, text: c.text })), listSchema('lines', ['id', 'text']))
    } catch (error) {
      context.signal?.throwIfAborted()
      if (i === 0) throw error
      throw new Incomplete(error as Error, applied(), i * BATCH, cues.length)
    }
    for (const line of answer.lines) if (line.text.trim()) translations.set(line.id, line.text.trim())
    context.onProgress?.((i + 1) / groups.length)
  }
  return applied()
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

const object = (properties: Record<string, object>) => ({
  type: 'object' as const,
  additionalProperties: false,
  required: Object.keys(properties),
  properties
})
const text = { type: 'string' }
const list = (items: object) => ({ type: 'array', items })

/** Título, descripción, hashtags y capítulos a partir de lo que se dice. */
export async function publishTexts(cues: Cue[], context: LlmContext): Promise<PublishTexts> {
  const language = context.language === 'en' ? 'inglés' : 'español'
  const system = `Preparas los textos para publicar un video a partir de su transcripción, escritos en ${language}.
"titles": tres opciones de título, concretas y sin prometer lo que el video no da.
"description": dos a cuatro frases que cuenten de qué trata.
"hashtags": entre cinco y diez, con #.
"chapters": capítulos para YouTube con el momento (m:ss) tomado de las líneas; el primero en 0:00, separados al menos diez segundos. Si el video dura menos de dos minutos, devuelve la lista vacía.
Usa solo lo que dice la transcripción.${glossaryNote(context.glossary)}`
  const schema = object({
    titles: list(text),
    description: text,
    hashtags: list(text),
    chapters: list(object({ time: text, title: text }))
  })
  return askTwice(context, system, cues.map((c) => `[${clock(c.start)}] ${c.text}`), schema)
}

/** Momentos de un video largo que funcionan como clips cortos. */
export async function suggestClips(cues: Cue[], context: LlmContext): Promise<Clip[]> {
  const system = `Eliges de un video largo los momentos que funcionan solos como clips cortos para redes: una idea completa, que se entienda sin lo anterior y empiece con fuerza.
Cada clip dura entre 20 y 90 segundos y va de la línea "first" a la línea "last", ambas incluidas. Propón como mucho ocho, sin que se solapen, del mejor al peor.
"title" es un título corto y "reason", en una frase, por qué vale la pena. Si nada da para un clip, devuelve la lista vacía.`
  const schema = object({ clips: list(object({ first: text, last: text, title: text, reason: text })) })
  const input = cues.map((c) => ({ id: c.id, start: Math.round(c.start), end: Math.round(c.end), text: c.text }))
  const answer = await askTwice<{ clips: { first: string; last: string; title: string; reason: string }[] }>(context, system, input, schema)
  const byId = new Map(cues.map((c) => [c.id, c]))
  return answer.clips.flatMap(({ first, last, title, reason }) => {
    const from = byId.get(first)
    const to = byId.get(last)
    return from && to && to.end > from.start ? [{ start: from.start, end: to.end, title, reason }] : []
  })
}
