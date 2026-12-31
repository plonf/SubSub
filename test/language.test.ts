import { describe, expect, it } from 'vitest'
import { fixSpanish, looksForeign } from '../src/shared/language'
import { confidenceDoubts } from '../src/shared/segment'
import type { Word } from '../src/shared/types'

const words = (text: string, conf: Record<string, number> = {}): Word[] =>
  text.split(' ').map((t, i) => ({ text: t, start: i, end: i + 0.8, conf: conf[t] ?? 0.95 }))
const text = (list: Word[]) => list.map((w) => w.text).join(' ')

describe('fixSpanish', () => {
  it('cambia el inglés colado y conserva puntuación y mayúscula', () => {
    const general = words("al pastor. It's algo más o menos así.")
    const fixed = fixSpanish(general, words('al pastor es algo más o menos así'))
    expect(text(fixed)).toBe('al pastor. Es algo más o menos así.')
    expect(fixed[2]).toMatchObject({ start: 2, end: 2.8, replaced: "It's" })
    expect(confidenceDoubts(fixed)).toEqual(["Sonaba a inglés: se cambió «It's» por «Es»"])
  })

  it('cambia una palabra dudosa con grafía extraña', () => {
    const general = words('qué puedes hacer King por tu país.', { King: 0.6 })
    const fixed = fixSpanish(general, words('qué puedes hacerte por tu país'))
    expect(text(fixed)).toBe('qué puedes hacerte por tu país.')
    expect(fixed[2].start).toBe(2)
    expect(fixed[2].end).toBeCloseTo(3.8)
  })

  it('respeta los tildes y la puntuación del motor general si no hay inglés', () => {
    const general = words('No preguntes qué puede hacer tu país por ti, pregunta.')
    expect(fixSpanish(general, words('no preguntes que puede hacer tu pais por ti pregunta'))).toEqual(general)
  })

  it('no decide por su cuenta si la duda no es de idioma: ofrece la otra lectura', () => {
    const general = words('puedes hacer tu parte', { tu: 0.4 })
    const fixed = fixSpanish(general, words('puedes hacer su parte'))
    expect(text(fixed)).toBe('puedes hacer tu parte')
    expect(confidenceDoubts(fixed)).toEqual(['«tu» también se pudo entender como «su»'])
  })

  it('no toca una frase dicha en inglés, pero la marca', () => {
    const general = words('Ask not what your country can do for you.')
    const fixed = fixSpanish(general, words('ascnot guat yor contri quendu'))
    expect(text(fixed)).toBe(text(general))
    expect(confidenceDoubts(fixed)[0]).toContain('ascnot')
  })

  it('respeta los términos que pidió la persona', () => {
    const general = words('uso The Office hoy')
    expect(fixSpanish(general, words('uso di ofis hoy'), ['The Office'])).toEqual(general)
  })

  it('reconoce contracciones y no confunde palabras comunes del español', () => {
    expect(looksForeign(words('don’t')[0])).toBe(true)
    for (const spanish of ['no', 'me', 'he', 'has', 'a', 'son', 'as']) expect(looksForeign(words(spanish)[0])).toBe(false)
  })
})
