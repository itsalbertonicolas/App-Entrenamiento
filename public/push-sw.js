// Notificaciones push con la app cerrada (lo carga el service worker generado por vite-plugin-pwa).
self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch { d = { title: 'Doryoku', body: e.data ? e.data.text() : '' } }
  e.waitUntil(self.registration.showNotification(d.title || 'Doryoku', {
    body: d.body || '', icon: '/icon-192.png', badge: '/favicon.png', data: d.link || '/', tag: d.link || undefined, renotify: !!d.link,
  }))
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL(e.notification.data || '/', self.location.origin).href
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) { await w.focus(); return w.navigate(url).catch(() => {}) }
    }
    return self.clients.openWindow(url)
  })())
})
