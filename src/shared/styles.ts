import type { SubtitleStyle } from './types'

export const FONTS = [
  { family: 'Poppins', files: ['Poppins-Regular.ttf', 'Poppins-Bold.ttf'] },
  { family: 'Montserrat', files: ['Montserrat-Regular.ttf', 'Montserrat-Bold.ttf'] },
  { family: 'Lato', files: ['Lato-Regular.ttf', 'Lato-Bold.ttf'] },
  { family: 'Anton', files: ['Anton-Regular.ttf'] },
  { family: 'Bebas Neue', files: ['BebasNeue-Regular.ttf'] }
]

const base: SubtitleStyle = {
  animation: 'none',
  highlightColor: '#FFD400',
  fontFamily: 'Poppins',
  fontSize: 58,
  color: '#FFFFFF',
  outlineColor: '#000000',
  outlineWidth: 3,
  shadow: 1,
  bold: true,
  uppercase: false,
  box: false,
  boxColor: '#000000',
  boxOpacity: 0.7,
  position: 'bottom',
  margin: 6,
  transition: 'none',
  secondaryColor: '#FFE066',
  secondaryScale: 0.75
}

export const PRESETS: { name: string; style: SubtitleStyle }[] = [
  { name: 'Clásico', style: base },
  {
    name: 'Cine',
    style: { ...base, fontFamily: 'Lato', fontSize: 52, bold: false, outlineWidth: 2, shadow: 2, transition: 'fade' }
  },
  {
    name: 'Con fondo',
    style: { ...base, fontFamily: 'Montserrat', fontSize: 52, box: true, outlineWidth: 8, shadow: 0 }
  },
  {
    name: 'Redes',
    style: {
      ...base,
      fontFamily: 'Anton',
      fontSize: 84,
      bold: false,
      uppercase: true,
      outlineWidth: 6,
      position: 'bottom',
      margin: 22,
      transition: 'pop'
    }
  },
  {
    name: 'Amarillo',
    style: { ...base, fontFamily: 'Bebas Neue', fontSize: 80, bold: false, color: '#FFD400', outlineWidth: 4, transition: 'slide' }
  },
  {
    name: 'Karaoke',
    style: { ...base, fontFamily: 'Montserrat', fontSize: 68, outlineWidth: 5, margin: 22, animation: 'highlight' }
  },
  {
    name: 'Impacto',
    style: {
      ...base,
      fontFamily: 'Anton',
      fontSize: 92,
      bold: false,
      uppercase: true,
      outlineWidth: 7,
      margin: 26,
      animation: 'bounce',
      highlightColor: '#4ADE80'
    }
  }
]

export const DEFAULT_STYLE = base
