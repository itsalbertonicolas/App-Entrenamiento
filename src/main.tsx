import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/dm-sans/400.css'
import '@fontsource/dm-sans/500.css'
import './index.css'
import App from './App'
import { startUpdater } from './lib/updater'

// iPhone: al abrir el teclado la pantalla visible se encoge y se desplaza. Ajustamos la app a esa
// zona visible para que los campos de texto no se descoloquen al escribir.
const vv = window.visualViewport
if (vv) {
  const fit = () => {
    const r = document.documentElement.style
    r.setProperty('--vv-h', `${vv.height}px`)
    r.setProperty('--vv-top', `${vv.offsetTop}px`)
    // Altura del teclado: con él abierto se esconden las pestañas de abajo y la caja de escribir queda justo encima
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
    r.setProperty('--kb', `${kb}px`)
    document.documentElement.classList.toggle('kb-open', kb > 120)
  }
  vv.addEventListener('resize', fit)
  vv.addEventListener('scroll', fit)
  fit()
}

startUpdater()

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
