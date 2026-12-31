import { describe, expect, it } from 'vitest'
import { assColor, assTime, toAss } from '../src/shared/ass'
import { allIssues, wordsChanged } from '../src/shared/checks'
import { buildCues, maxCharsPerLine, wrapText } from '../src/shared/segment'
import { toPlainText, toTimedText, toSrt, toVtt } from '../src/shared/srt'
import { DEFAULT_STYLE } from '../src/shared/styles'
import type { Project, Word } from '../src/shared/types'
import { tokensToWords } from '../src/shared/words'

const say = (text: string, start = 0, step = 0.3): Word[] =>
  text.split(' ').map((t, i) => ({ text: t, start: start + i * step, end: start + i * step + 0.25, conf: 0.99 }))

const project = (patch: Partial<Project> = {}): Project => ({
  version: 1,
  id: 'p',
  videoPath: '/v.mp4',
  name: 'v.mp4',
  updatedAt: 0,
  media: { duration: 10, width: 1920, height: 1080, videoCodec: 'h264', audioCodec: 'aac' },
  cues: [{ id: 'c1', start: 1, end: 3.5, text: 'Hola a todos.', translation: 'Hello everyone.', words: [], doubts: [] }],
  style: DEFAULT_STYLE,
  display: 'original',
  translationLanguage: 'en',
  ...patch
})

describe('segmentación', () => {
  it('corta en las pausas y al final de las oraciones', () => {
    const words = [...say('Este es el primer bloque de texto.'), ...say('Y aquí viene otro', 2.2), ...say('después de callar', 6)]
    expect(buildCues(words, 42).map((c) => c.text)).toEqual([
      'Este es el primer bloque de texto.',
      'Y aquí viene otro',
      'después de callar'
    ])
  })

  it('no supera dos líneas ni solapa', () => {
    const cues = buildCues(say('palabra '.repeat(80).trim()), 20)
    expect(cues.length).toBeGreaterThan(1)
    for (const [i, cue] of cues.entries()) {
      expect(cue.text.length).toBeLessThanOrEqual(40)
      expect(cue.end - cue.start).toBeLessThanOrEqual(7)
      if (cues[i + 1]) expect(cue.end).toBeLessThanOrEqual(cues[i + 1].start)
    }
    expect(cues.flatMap((c) => c.words)).toHaveLength(80)
  })

  it('marca las palabras con poca confianza', () => {
    const words = say('pregunta qué puedes hacer King')
    words[4].conf = 0.2
    expect(buildCues(words, 42)[0].doubts[0]).toContain('«King»')
  })

  it('equilibra las líneas', () => {
    expect(wrapText('No preguntes qué puede hacer tu país por ti', 30)).toEqual(['No preguntes qué puede', 'hacer tu país por ti'])
    expect(wrapText('uno\ndos', 30)).toEqual(['uno', 'dos'])
  })

  it('admite menos caracteres en vertical', () => {
    expect(maxCharsPerLine(1080, 1920, 58)).toBeLessThan(maxCharsPerLine(1920, 1080, 58))
  })
})

describe('palabras', () => {
  it('une fragmentos y pega la puntuación sin alargar la palabra', () => {
    const t = (text: string, start: number, logprob = 0) => ({ text, start, duration: 0.1, logprob })
    const words = tokensToWords([t(' preg', 0), t('unta', 0.1, -1), t(',', 1), t(' ya', 1.2)], 10)
    expect(words.map((w) => w.text)).toEqual(['pregunta,', 'ya'])
    expect(words[0].end).toBeCloseTo(10.2)
    expect(words[0].conf).toBeCloseTo(Math.exp(-1))
  })
})

describe('archivos de subtítulos', () => {
  it('convierte colores y tiempos a ASS', () => {
    expect(assColor('#FF8000')).toBe('&H000080FF')
    expect(assColor('#000000', 0)).toBe('&HFF000000')
    expect(assTime(3661.239)).toBe('1:01:01.24')
  })

  it('genera ASS bilingüe sin permitir etiquetas inyectadas', () => {
    const p = project({ display: 'bilingual' })
    p.cues[0].text = 'Hola {\\b1} mundo'
    const ass = toAss(p)
    expect(ass).toContain('PlayResX: 1920')
    expect(ass).toContain('Hola (/b1) mundo\\N{\\fs')
    expect(ass).toContain('Hello everyone.')
  })

  it('genera SRT y VTT de la traducción', () => {
    const p = project({ display: 'translation' })
    expect(toSrt(p)).toBe('1\n00:00:01,000 --> 00:00:03,500\nHello everyone.\n')
    expect(toVtt(p)).toContain('00:00:01.000 --> 00:00:03.500')
  })
})

describe('revisiones', () => {
  it('detecta solapes y exceso de texto, y calla lo confirmado', () => {
    const cue = { id: 'a', start: 0, end: 1, text: 'x'.repeat(60), words: [], doubts: ['duda'] }
    const next = { id: 'b', start: 0.5, end: 2, text: 'y', words: [], doubts: [] }
    expect(allIssues(cue, next, 42, 'original')).toEqual(
      expect.arrayContaining(['duda', 'Demasiado texto para su duración', 'Se solapa con la siguiente'])
    )
    expect(allIssues({ ...cue, confirmed: true }, next, 42, 'original')).toEqual([])
  })

  it('distingue cambios de palabras de cambios de acentos', () => {
    expect(wordsChanged('tu puedes', 'Tú puedes.')).toBe(false)
    expect(wordsChanged('hacer King', 'hacer tú')).toBe(true)
  })
})

describe('fondo', () => {
  it('dibuja una sola caja con el color y la opacidad elegidos', () => {
    const style = { ...DEFAULT_STYLE, box: true, boxColor: '#102030', boxOpacity: 1, outlineWidth: 8 }
    const line = toAss(project({ style })).split('\n').find((l) => l.startsWith('Style:'))!.split(',')
    expect([line[6], line[15], line[16], line[17]]).toEqual(['&H00302010', '4', '0', '8'])
  })
})

describe('texto', () => {
  const cues = [
    { id: 'a', start: 1.25, end: 2.5, text: 'Hola.', words: [], doubts: [] },
    { id: 'b', start: 5, end: 6, text: 'Otra\nvez.', words: [], doubts: [] }
  ]
  it('exporta con tiempos, una línea por subtítulo', () => {
    expect(toTimedText(project({ cues }))).toBe('[00:00:01.2 - 00:00:02.5] Hola.\n[00:00:05.0 - 00:00:06.0] Otra vez.\n')
  })
  it('exporta solo el texto, con párrafos en las pausas', () => {
    expect(toPlainText(project({ cues }))).toBe('Hola.\n\nOtra vez.\n')
  })
})
