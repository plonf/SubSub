import { createRoot } from 'react-dom/client'
import { FONTS } from '../../shared/styles'
import type { Api } from '../../shared/types'
import { App } from './App'
import './styles.css'
import { MAC } from './ui'

declare global {
  interface Window {
    api: Api
  }
}

// La letra y las medidas siguen a cada sistema.
document.documentElement.dataset.platform = MAC ? 'mac' : 'windows'

createRoot(document.getElementById('root')!).render(<App />)

for (const font of FONTS) {
  for (const file of font.files) {
    const url = new URL(`/fonts/${file}`, 'app://subsub').href
    document.fonts.add(new FontFace(font.family, `url(${url})`, { weight: file.includes('Bold') ? '700' : '400' }))
  }
}
