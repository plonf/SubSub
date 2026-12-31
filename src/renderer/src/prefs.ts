// Lo que la app recuerda de la persona entre videos.
import { PRESETS } from '../../shared/styles'
import type { Correction, SubtitleStyle } from '../../shared/types'

export interface NamedStyle {
  name: string
  style: SubtitleStyle
}

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key)!) as T) ?? fallback
  } catch {
    return fallback
  }
}

const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value))

export const myStyles = () => read<NamedStyle[]>('myStyles', [])
export const saveMyStyles = (styles: NamedStyle[]) => write('myStyles', styles)

export const allStyles = (): NamedStyle[] => [...PRESETS, ...myStyles()]

export const corrections = () => read<Correction[]>('corrections', [])
export const saveCorrections = (list: Correction[]) => write('corrections', list)

export function remember(correction: Correction): void {
  const others = corrections().filter((c) => c.from.toLowerCase() !== correction.from.toLowerCase())
  saveCorrections([...others, correction])
}
