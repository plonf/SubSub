import { createRoot } from 'react-dom/client'
import { FONTS } from '../../shared/styles'
import type { Api } from '../../shared/types'
import { App } from './App'
import { SettingsWindow } from './components/SettingsDialog'
import './styles.css'
import { MAC } from './ui'

declare global {
  interface Window {
    api: Api
  }
}

// La letra y las medidas siguen a cada sistema.
document.documentElement.dataset.platform = MAC ? 'mac' : 'windows'

// La misma página sirve para la ventana de Ajustes de Mac.
createRoot(document.getElementById('root')!).render(location.search === '?ajustes' ? <SettingsWindow /> : <App />)

for (const font of FONTS) {
  for (const file of font.files) {
    const url = new URL(`/fonts/${file}`, 'app://subsub').href
    document.fonts.add(new FontFace(font.family, `url(${url})`, { weight: file.includes('Bold') ? '700' : '400' }))
  }
}
