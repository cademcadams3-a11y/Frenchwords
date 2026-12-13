import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

// Voice-answer test copies, published beside the live app:
//   VITE_VARIANT=voicetest   → Vosk engine,    under voice-test/
//   VITE_VARIANT=whispertest → Whisper engine, under voice-test/whisper/
const WHISPER = process.env.VITE_VARIANT === 'whispertest';
const VOICE_TEST = process.env.VITE_VARIANT === 'voicetest' || WHISPER;

/** Whisper copy only: build in the model and runtime from voice-assets/whisper/ (see scripts/fetch-whisper-model.sh). */
function whisperAssets(): Plugin {
  const root = 'voice-assets/whisper';
  const walk = (d: string): string[] =>
    readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
  return {
    name: 'whisper-assets',
    apply: 'build',
    generateBundle(_, bundle) {
      // transformers.js points at its own copy of the runtime; we load ort/ instead, so drop it.
      for (const k of Object.keys(bundle)) if (/^assets\/ort-wasm.*\.wasm$/.test(k)) delete bundle[k];
      if (!existsSync(join(root, 'ort'))) this.error('Run scripts/fetch-whisper-model.sh first.');
      for (const f of walk(root))
        this.emitFile({ type: 'asset', fileName: relative(root, f), source: readFileSync(f) });
    },
  };
}

export default defineConfig({
  // Relative base so the build works from any host path and inside a future Capacitor shell.
  base: './',
  build: {
    target: 'es2020',
    // Keep words.json and everything else as local files: no CDNs, no external assets.
    assetsInlineLimit: 0,
    // The voice prototype's speech engine is one ~6 MB file (code + WebAssembly), loaded on demand.
    chunkSizeWarningLimit: 6500,
  },
  // Workers as ES modules, so the Whisper worker can load its runtime on demand.
  worker: { format: 'es' },
  plugins: [
    ...(WHISPER ? [whisperAssets()] : []),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script',
      manifest: {
        name: WHISPER ? 'French 1000 Whisper Test' : VOICE_TEST ? 'French 1000 Voice Test' : 'French 1000',
        short_name: WHISPER ? 'FR Whisper' : VOICE_TEST ? 'FR Voice Test' : 'French 1000',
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
        globPatterns: ['**/*.{html,js,css,json,png,svg,webmanifest}', ...(WHISPER ? ['ort/*.{wasm,mjs}'] : [])],
        navigateFallback: 'index.html',
        // Voice prototype: precache the speech engine too (~6 MB) so voice answers work offline.
        // The French model itself (voice/*.tar.gz) is not precached: the engine downloads it once
        // when voice answers are turned on and keeps it in IndexedDB.
        // Whisper copy: the ONNX runtime (~14 MB) is precached too; its model (models/**/*.onnx,
        // ~77 MB) is downloaded on first use and kept by transformers.js in the browser cache.
        maximumFileSizeToCacheInBytes: (WHISPER ? 16 : 8) * 1024 * 1024,
        // The test copies have their own service workers: never answer their pages with this one's.
        navigateFallbackDenylist: WHISPER ? [] : VOICE_TEST ? [/\/voice-test\/whisper\//] : [/\/voice-test\//],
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
