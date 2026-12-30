import { describe, expect, it } from 'vitest'
import { mergeCues, retime, splitCue } from '../src/renderer/src/edit'
import { formatTime, parseTime } from '../src/renderer/src/time'
import type { Cue } from '../src/shared/types'

const cue: Cue = {
  id: 'a',
  start: 1,
  end: 3,
  text: 'uno dos tres cuatro',
  translation: 'one two three four',
  words: ['uno', 'dos', 'tres', 'cuatro'].map((text, i) => ({ text, start: 1 + i * 0.5, end: 1.4 + i * 0.5, conf: 1 })),
  doubts: ['x']
}

describe('edición', () => {
  it('parte en el cursor usando el tiempo de la palabra y vuelve a unir', () => {
    const [a, b] = splitCue(cue, 'uno dos '.length)!
    expect([a.text, a.end, b.text, b.start]).toEqual(['uno dos', 2, 'tres cuatro', 2])
    expect([a.translation, b.translation]).toEqual(['one two', 'three four'])
    const merged = mergeCues(a, b)
    expect(merged.text).toBe(cue.text)
    expect(merged.words).toHaveLength(4)
  })

  it('no permite tiempos fuera del video', () => {
    expect(retime(cue, -1, 99, 10)).toMatchObject({ start: 0, end: 10 })
    expect(retime(cue, 5, 4, 10)).toMatchObject({ start: 5, end: 5.1 })
  })

  it('lee y escribe tiempos', () => {
    expect(formatTime(75.5)).toBe('1:15.50')
    expect(parseTime('1:15,5')).toBe(75.5)
    expect(parseTime('abc')).toBeNull()
  })
})
