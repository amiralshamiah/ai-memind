/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Memind',
        short_name: 'Memind',
        description:
          'Memind unterstützt Menschen und ihre Familien im Alltag beim Erinnern und Dokumentieren der Lebensgeschichte.',
        lang: 'de',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#F6F7F5',
        theme_color: '#0F6B4F',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Only the app shell is cached. Personal data (Supabase API) is never cached by the service worker.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // German UI: only Latin font subsets are precached; others load on demand if ever needed.
        globIgnores: ['**/*-cyrillic*', '**/*-vietnamese*', '**/*-greek*'],
        navigateFallbackDenylist: [/^\/auth\//],
        runtimeCaching: [],
      },
    }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    rolldownOptions: {
      output: {
        // Separate vendor chunks so app updates do not invalidate cached libraries.
        codeSplitting: {
          groups: [
            { name: 'supabase', test: /node_modules[\\/]@supabase/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/ },
            { name: 'i18n', test: /node_modules[\\/](i18next|react-i18next)[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    // npm run dev:phone:https (scripts/dev-https.mjs): HTTPS with a local certificate, the backend proxied on
    // the same origin, so phones allow microphone and camera in development
    ...(process.env.MEMIND_HTTPS === '1'
      ? {
          https: { key: readFileSync('.cert/key.pem'), cert: readFileSync('.cert/cert.pem') },
          proxy: Object.fromEntries(['/auth/v1', '/rest/v1', '/storage/v1', '/functions/v1'].map((p) => [p, { target: 'http://127.0.0.1:54321', changeOrigin: true }])),
        }
      : {}),
  },
  preview: { port: 4173, strictPort: true },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'supabase/functions/_shared/**/*.test.ts'],
    css: false,
  },
})
