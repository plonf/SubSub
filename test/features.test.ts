import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { redistribute } from '../src/renderer/src/edit'
import { applyProfile, PROFILES } from '../src/renderer/src/profiles'
import { subtitleBox, toAss } from '../src/shared/ass'
import { cameraAt, cropCommands, cropFraction, follow, pathAt, sliceKeys, view } from '../src/shared/reframe'
import { EMOJIS, emojiFor } from '../src/shared/emoji'
import { assignSpeakers } from '../src/shared/speakers'
import { findCuts, retimed, shift, slice, stripFillers } from '../src/shared/cuts'
import { findMatches, learnable, replaceAll, replaceOne } from '../src/shared/replace'
import { alignScript } from '../src/shared/script'
import { parseSubtitles, toSrt } from '../src/shared/srt'
import { DEFAULT_STYLE } from '../src/shared/styles'
import type { Cue, Project, SubtitleStyle, Word } from '../src/shared/types'
import { timedWords } from '../src/shared/timing'

const word = (text: string, start: number, end = start + 0.4): Word => ({ text, start, end, conf: 1 })
const cue = (id: string, words: Word[], extra: Partial<Cue> = {}): Cue => ({
  id,
  start: words[0].start,
  end: words[words.length - 1].end,
  text: words.map((w) => w.text).join(' '),
  words,
  doubts: [],
  ...extra
})
const project = (cues: Cue[], style: Partial<SubtitleStyle> = {}, extra: Partial<Project> = {}): Project => ({
  version: 1,
  id: 'a'.repeat(16),
  videoPath: '/v.mp4',
  name: 'v.mp4',
  updatedAt: 0,
  media: { duration: 20, width: 1080, height: 1920, videoCodec: 'h264', audioCodec: 'aac' },
  cues,
  style: { ...DEFAULT_STYLE, ...style },
  display: 'original',
  translationLanguage: null,
  ...extra
})

const hello = cue('a', [word('Hola', 1), word('mundo', 1.5), word('cruel', 2)])

describe('tiempos por palabra', () => {
  it('usa los oídos y reparte los de las palabras escritas a mano', () => {
    const edited = { ...hello, text: 'Hola querido mundo cruel' }
    const times = timedWords(edited)
    expect(times.map((w) => w.text)).toEqual(['Hola', 'querido', 'mundo', 'cruel'])
    expect([times[0].start, times[2].start, times[3].start]).toEqual([1, 1.5, 2])
    expect(times[1].start).toBeGreaterThanOrEqual(1.4)
    expect(times[1].end).toBeLessThanOrEqual(1.5)
  })

  it('reparte una traducción en toda la línea, sin salirse', () => {
    const times = timedWords(hello, 'Hello cruel world')
    expect(times[0].start).toBe(1)
    expect(times[2].end).toBeCloseTo(2.4)
  })
})

describe('animación', () => {
  const events = (p: Project) => toAss(p).split('\n').filter((l) => l.startsWith('Dialogue'))

  it('crea un tramo por palabra, seguidos y con la que suena en color', () => {
    const lines = events(project([hello], { animation: 'highlight' }))
    expect(lines).toHaveLength(3)
    expect(lines.map((l) => l.split(',').slice(1, 3).join('-'))).toEqual([
      '0:00:01.00-0:00:01.50',
      '0:00:01.50-0:00:02.00',
      '0:00:02.00-0:00:02.40'
    ])
    expect(lines[1]).toContain('Hola {\\1c&H00D4FF&}mundo{\\1c&HFFFFFF&} cruel')
  })

  it('oculta lo que aún no se dice y resalta las palabras clave', () => {
    const lines = events(project([hello], { animation: 'reveal' }, { keywords: 'cruel, otra' }))
    expect(lines[0]).toContain('{\\1a&HFF&')
    expect(lines[2]).toContain('{\\1c&H00D4FF&}cruel')
  })

  it('sin animación sigue siendo un solo evento', () => {
    expect(events(project([hello]))).toHaveLength(1)
  })

  it('la transición de entrada va solo en el primer tramo', () => {
    const lines = events(project([hello], { animation: 'highlight', transition: 'fade' }))
    expect(lines[0]).toContain('\\fad(180,0)')
    expect(lines[1]).not.toContain('\\fad')
    expect(lines[2]).toContain('\\fad(0,140)')
  })
})

describe('repartir líneas', () => {
  const long = cue(
    'a',
    'uno dos tres cuatro cinco seis siete'.split(' ').map((t, i) => word(t, i))
  )

  it('parte en grupos de tres palabras con sus tiempos', () => {
    const parts = redistribute([long], 3, () => false)
    expect(parts.map((c) => c.text)).toEqual(['uno dos tres', 'cuatro cinco seis', 'siete'])
    expect(parts.map((c) => c.start)).toEqual([0, 3, 6])
  })

  it('vuelve a unir en frases lo que estaba partido', () => {
    const parts = redistribute(redistribute([long], 1, () => false), null, (c) => c.text.length > 80)
    expect(parts.map((c) => c.text)).toEqual([long.text])
  })
})

describe('buscar y reemplazar', () => {
  const cues = [cue('a', [word('Cloud', 0), word('y', 1), word('cloudy', 2)], { translation: 'cloud' })]

  it('solo palabras completas, respetando la mayúscula inicial', () => {
    expect(findMatches(cues, 'cloud')).toHaveLength(2)
    const second = findMatches(cues, 'cloud')[1]
    const once = replaceOne(cues, second, 'cloud', 'claude')
    expect(findMatches(once, 'cloud')).toHaveLength(1)
    const [done] = replaceAll(cues, 'cloud', 'claude')
    expect([done.text, done.translation]).toEqual(['Claude y cloudy', 'claude'])
  })

  it('reconoce una corrección que vale la pena recordar', () => {
    expect(learnable('Hablamos con Cloud hoy.', 'Hablamos con Claude hoy.')).toEqual({ from: 'Cloud', to: 'Claude' })
    expect(learnable('hola mundo', 'Hola mundo')).toBeNull()
    expect(learnable('uno dos', 'uno dos tres')).toBeNull()
  })
})

describe('recortes', () => {
  // Voz de 1 a 2,4 s, una muletilla a los 3 s y voz de 8 a 8,4 s; el resto en silencio.
  const cues = [hello, cue('b', [word('eh', 3), word('adiós', 8)])]
  const peaks = Array.from({ length: 1000 }, (_, i) => {
    const t = i * 0.02
    return (t >= 1 && t < 2.4) || (t >= 3 && t < 3.4) || (t >= 8 && t < 8.4) ? 0.6 : 0.001
  })
  const cutting = project(cues, {}, { cuts: { silences: true, fillers: true, minSilence: 1 } })

  it('quita las pausas largas y las muletillas sin tocar la voz', () => {
    const cuts = findCuts(cutting, peaks)
    for (const [start, end] of [[1, 2.4], [8, 8.4]]) {
      expect(cuts.every((c) => c.end <= start || c.start >= end)).toBe(true)
    }
    expect(cuts.some((c) => c.start <= 3 && c.end >= 3.4)).toBe(true)
    expect(cuts[0].start).toBe(0)
  })

  it('mueve los subtítulos al video recortado', () => {
    const cuts = [{ start: 0, end: 1 }, { start: 4, end: 7 }]
    expect([shift(0.5, cuts), shift(2, cuts), shift(8, cuts)]).toEqual([0, 1, 4])
    const out = retimed(stripFillers(cutting), cuts)
    expect(out.cues.map((c) => [c.text, c.start])).toEqual([['Hola mundo cruel', 0], ['adiós', 2]])
  })

  it('recorta un tramo para un clip', () => {
    const clip = slice(cutting, { start: 2, end: 9 })
    expect(clip.media.duration).toBe(7)
    expect(clip.cues.map((c) => [c.id, c.start])).toEqual([['a', 0], ['b', 1]])
  })
})

describe('importar y guion', () => {
  it('lee el SRT que exporta y un VTT', () => {
    expect(parseSubtitles(toSrt(project([hello])))[0]).toMatchObject({ start: 1, end: 2.4, text: 'Hola mundo cruel' })
    expect(parseSubtitles('WEBVTT\n\n00:01.500 --> 00:03.000\n<i>a &amp; b</i>\n')[0]).toMatchObject({ start: 1.5, end: 3, text: 'a & b' })
  })

  it('pone en mayúsculas los archivos cuando el estilo lo pide, sin cambiar las líneas', () => {
    const plain = project([hello])
    const upper = { ...plain, style: { ...plain.style, uppercase: true } }
    expect(toSrt(upper)).toContain('HOLA MUNDO CRUEL')
    expect(toAss(upper)).toContain('HOLA MUNDO CRUEL')
    expect(upper.cues[0].text).toBe('Hola mundo cruel')
  })

  it('pone el texto del guion en los tiempos del audio', () => {
    const heard = [cue('a', [word('ola', 0), word('mundo', 1)]), cue('b', [word('como', 2), word('estas', 3)])]
    const { cues, match } = alignScript(heard, '¡Hola, mundo! ¿Cómo estás?')
    expect(cues.map((c) => c.text)).toEqual(['¡Hola, mundo!', '¿Cómo estás?'])
    expect(match).toBe(0.75)
  })
})

describe('sitio del subtítulo', () => {
  const media = { duration: 10, width: 1080, height: 1920, videoCodec: 'h264', audioCodec: 'aac' }
  const cue = { id: 'a', start: 0, end: 2, text: 'hola mundo', words: [], doubts: [] }
  const project = (style: object, extra: object = {}) =>
    ({ version: 1, id: 'x', videoPath: '', name: '', updatedAt: 0, media, display: 'original', translationLanguage: null, style: { ...DEFAULT_STYLE, ...style }, cues: [{ ...cue, ...extra }] }) as Project

  it('coloca el texto donde se arrastró, y la línea manda sobre el estilo', () => {
    expect(toAss(project({ pos: { x: 0.5, y: 0.25 } }))).toContain('{\\an5\\pos(540,480)}')
    expect(toAss(project({ pos: { x: 0.5, y: 0.25 } }, { pos: { x: 0.2, y: 0.9 } }))).toContain('\\pos(216,1728)')
    expect(toAss(project({}))).not.toContain('\\pos')
  })

  it('al deslizar, termina en el sitio elegido', () => {
    expect(toAss(project({ transition: 'slide', pos: { x: 0.5, y: 0.5 } }))).toContain('\\an5\\move(540,1018,540,960,0,180)')
  })

  it('estima el recuadro para poder agarrarlo', () => {
    const below = subtitleBox(cue, project({}))
    expect(below.x).toBe(0.5)
    expect(below.y + below.height / 2).toBeCloseTo(1 - DEFAULT_STYLE.margin / 100)
    expect(subtitleBox(cue, project({ pos: { x: 0.3, y: 0.4 } }))).toMatchObject({ x: 0.3, y: 0.4 })
  })
})

describe('perfiles por destino', () => {
  it('reparte las palabras y aparta el texto de los botones de la red', () => {
    const words = 'uno dos tres cuatro cinco seis siete'.split(' ').map((text, i) => ({ text, start: i, end: i + 1, conf: 1 }))
    const project = {
      media: { duration: 8, width: 1080, height: 1920, videoCodec: 'h264', audioCodec: 'aac' },
      display: 'original',
      style: DEFAULT_STYLE,
      cues: [{ id: 'a', start: 0, end: 7, text: words.map((w) => w.text).join(' '), words, doubts: [] }]
    } as unknown as Project
    const result = applyProfile(project, PROFILES[0])
    expect(result.destination).toBe('redes')
    expect(result.cues.every((c) => c.text.split(' ').length <= 3)).toBe(true)
    expect(result.style.margin).toBeGreaterThan(25)
  })
})

describe('personas y emojis', () => {
  const media = { duration: 10, width: 1080, height: 1920, videoCodec: 'h264', audioCodec: 'aac' }
  const cue = (id: string, start: number, text: string) => ({ id, start, end: start + 2, text, words: [], doubts: [] })
  const project = { media, display: 'original', style: DEFAULT_STYLE, cues: [cue('a', 0, 'mi país'), cue('b', 2, 'ganar dinero'), cue('c', 8, 'nada')] } as unknown as Project

  it('da a cada línea quien más habla y numera por orden de aparición', () => {
    const turns = [
      { start: 0, end: 1.9, speaker: 5 },
      { start: 1.9, end: 4, speaker: 2 }
    ]
    const result = assignSpeakers(project, turns)
    expect(result.cues.map((c) => c.speaker)).toEqual([0, 1, undefined])
    expect(result.speakers!.map((s) => s.name)).toEqual(['Persona 1', 'Persona 2'])
    expect(toAss(result)).toContain('{\\1c&H00D4FF&}')
  })

  it('pone el emoji de la primera palabra conocida y respeta lo elegido a mano', () => {
    expect(project.cues.map((c) => emojiFor(c, { ...project, emojis: true }))).toEqual(['1f30d', '1f4b0', null])
    expect(emojiFor(project.cues[0], project)).toBeNull()
    expect(emojiFor({ ...project.cues[0], emoji: '' }, { ...project, emojis: true })).toBeNull()
    expect(emojiFor({ ...project.cues[2], emoji: '1f525' }, project)).toBe('1f525')
  })

  it('tiene la imagen de cada emoji', () => {
    for (const { code } of EMOJIS) expect(existsSync(`resources/emoji/${code}.png`), code).toBe(true)
  })

  it('no junta en una línea lo que dicen dos personas', () => {
    const lines = [{ ...cue('a', 0, 'hola que'), speaker: 0 }, { ...cue('b', 2, 'tal estás'), speaker: 1 }]
    expect(redistribute(lines, null, () => false)).toHaveLength(2)
  })
})

describe('vertical automático', () => {
  const media = { duration: 10, width: 1920, height: 1080, videoCodec: 'h264', audioCodec: 'aac' }
  const crop = cropFraction(media)
  const project = (keys: [number, number][], cues: object[] = []) =>
    ({ media, display: 'original', style: DEFAULT_STYLE, cues, reframe: { keys, people: [] } }) as unknown as Project
  /** Dos personas; en cada segundo habla la que diga `who`. */
  const scene = (who: (second: number) => number) =>
    Array.from({ length: 60 }, (_, i) =>
      [
        { id: 1, x: 0.25, size: 0.12, motion: who(i / 6) === 1 ? 12 : 1 },
        { id: 2, x: 0.75, size: 0.1, motion: who(i / 6) === 2 ? 12 : 1 }
      ]
    )

  it('toma una franja 9:16 y sale a 1080 × 1920', () => {
    expect(crop).toBeCloseTo(608 / 1920)
    expect(view(project([])).media).toMatchObject({ width: 1080, height: 1920 })
  })

  it('corta a quien empieza a hablar', () => {
    const { keys, people } = follow(scene((t) => (t < 5 ? 1 : 2)), { fps: 6, crop })
    expect(pathAt(keys, 2)).toBeCloseTo(0.25)
    expect(pathAt(keys, 7)).toBeCloseTo(0.75)
    // El cambio es un corte: no hay posiciones intermedias.
    for (let t = 0; t < 10; t += 0.05) expect([0.25, 0.75]).toContain(Math.round(pathAt(keys, t) * 100) / 100)
    expect(people).toEqual([0.25, 0.75])
  })

  it('sin voz no cambia de persona, y al principio elige la cara más grande', () => {
    const { keys } = follow(scene(() => 2), { fps: 6, crop, speech: [] })
    expect(pathAt(keys, 8)).toBeCloseTo(0.25)
  })

  it('el encuadre de la línea manda y no se sale del video', () => {
    const own = project([[0, 0.5]], [{ start: 2, end: 4, focus: 0.99 }])
    expect(cameraAt(own, 1)).toBeCloseTo(0.5)
    expect(cameraAt(own, 3)).toBeCloseTo(1 - crop / 2)
  })

  it('escribe órdenes solo cuando la franja se mueve', () => {
    const { first, commands } = cropCommands(project([[0, 0.25], [2, 0.25], [2, 0.75]]), 1920, 608)
    expect(first).toBe(176)
    expect(commands.split('\n')).toEqual(['1.9833 crop x 1136;'])
  })

  it('un clip conserva su recorrido', () => {
    const keys = sliceKeys([[0, 0.25], [5, 0.25], [5, 0.75]], { start: 4, end: 8 })
    expect(pathAt(keys, 0)).toBe(0.25)
    expect(pathAt(keys, 2)).toBe(0.75)
  })
})
