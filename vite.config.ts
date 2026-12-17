import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { writeFileSync } from 'node:fs'

const BUILD = new Date().toISOString()

export default defineConfig({
  define: { __BUILD__: JSON.stringify(BUILD) },
  plugins: [
    react(),
    // version.json (fuera de la caché) para que la app sepa si hay una versión nueva
    { name: 'version-json', apply: 'build', closeBundle() { writeFileSync('dist/version.json', JSON.stringify({ build: BUILD })) } },
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['favicon.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Doryoku 努力',
        short_name: 'Doryoku 努力',
        description: 'Doryoku 努力 · Esfuerzo y trabajo constante. Tu entrenamiento y tu entrenador en una app',
        lang: 'es',
        theme_color: '#2563EB',
        background_color: '#F4F6FA',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        importScripts: ['push-sw.js'], navigateFallback: '/index.html', navigateFallbackDenylist: [/^\/api\//], globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Modo sin conexión: las consultas a Supabase se guardan y se usan si no hay cobertura (siempre se intenta la red primero)
        runtimeCaching: [{
          urlPattern: ({ url, request }) => request.method === 'GET' && url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/rest/v1/'),
          handler: 'NetworkFirst',
          options: { cacheName: 'supabase-api', networkTimeoutSeconds: 6, expiration: { maxEntries: 400, maxAgeSeconds: 14 * 86400 }, cacheableResponse: { statuses: [200] } },
        }],
      },
    }),
  ],
})
