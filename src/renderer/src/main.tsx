import { createRoot } from 'react-dom/client'
import { FONTS } from '../../shared/styles'
import type { Api } from '../../shared/types'
import { App } from './App'
import './styles.css'

declare global {
  interface Window {
    api: Api
  }
}

createRoot(document.getElementById('root')!).render(<App />)

for (const font of FONTS) {
  for (const file of font.files) {
    const url = new URL(`/fonts/${file}`, 'app://subsub').href
    document.fonts.add(new FontFace(font.family, `url(${url})`, { weight: file.includes('Bold') ? '700' : '400' }))
  }
}
