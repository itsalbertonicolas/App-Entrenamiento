import { registerSW } from 'virtual:pwa-register'

declare const __BUILD__: string
export const BUILD = __BUILD__

/**
 * Actualización automática: al abrir o volver a la app se comprueba si hay versión nueva.
 * Si la hay, se instala y se recarga sola (sin tener que cerrar la app varias veces).
 */
export function startUpdater() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return
  let reg: ServiceWorkerRegistration | undefined
  const update = registerSW({
    immediate: true,
    onRegisteredSW(_url, r) { reg = r },
    onNeedRefresh() { void update(true) },
  })
  let checking = false
  const check = async () => {
    if (checking || document.visibilityState !== 'visible') return
    checking = true
    try {
      const r = await fetch('/version.json?t=' + Date.now(), { cache: 'no-store' })
      if (!r.ok) return
      const { build } = await r.json() as { build: string }
      if (build && build !== BUILD) {
        await reg?.update()
        // Si el service worker no toma el control en unos segundos, recargamos igualmente (una sola vez por versión)
        if (sessionStorage.getItem('reload-for') !== build) {
          sessionStorage.setItem('reload-for', build)
          setTimeout(() => location.reload(), 4000)
        }
      }
    } catch { /* sin conexión */ } finally { checking = false }
  }
  document.addEventListener('visibilitychange', check)
  setInterval(check, 5 * 60 * 1000)
  void check()
}
