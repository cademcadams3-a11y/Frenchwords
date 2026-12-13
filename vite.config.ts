import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the build works from any host path and inside a future Capacitor shell.
  base: './',
  build: {
    target: 'es2020',
    // Keep words.json and everything else as local files: no CDNs, no external assets.
    assetsInlineLimit: 0,
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script',
      manifest: {
        name: 'French 1000',
        short_name: 'French 1000',
        description: 'Flashcards for the 1,000 most useful French words. Works offline.',
        lang: 'en',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#1d3557',
        background_color: '#f6f3ee',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache everything the app needs, words.json included. No runtime caching:
        // after install the app makes no network requests at all.
        globPatterns: ['**/*.{html,js,css,json,png,svg,webmanifest}'],
        navigateFallback: 'index.html',
        // voice-test/ is a separate trial copy with its own service worker: never answer it with this app.
        navigateFallbackDenylist: [/\/voice-test\//],
        cleanupOutdatedCaches: true,
        // Take control on the first visit, so the app is offline-ready without a second load.
        clientsClaim: true,
        skipWaiting: true,
      },
    }),
  ],
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/unit/setup.ts'],
  },
});
