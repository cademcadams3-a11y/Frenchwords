import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

/** Voice answers: build in the Whisper model and runtime from voice-assets/whisper/ (see scripts/fetch-whisper-model.sh). */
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

/**
 * The PWA plugin adds the main app's manifest and service-worker script to every page. The game
 * (speed/) has its own manifest and registers the site's one service worker itself, so take them out.
 */
function speedPage(): Plugin {
  return {
    name: 'speed-page',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const page = bundle['speed/index.html'];
      if (!page || page.type !== 'asset') return;
      page.source = String(page.source)
        .replace('<link rel="manifest" href="./manifest.webmanifest">', '')
        .replace('<script id="vite-plugin-pwa:register-sw" src="./registerSW.js"></script>', '');
    },
  };
}

function appVersion(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}

export default defineConfig({
  // The build's version (git commit), for crash reports.
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
  // Relative base so the build works from any host path and inside a future Capacitor shell.
  base: './',
  build: {
    target: 'es2020',
    // Keep words.json and everything else as local files: no CDNs, no external assets.
    assetsInlineLimit: 0,
    // Source maps for readable crash reports: made without a link in the code, uploaded to Sentry
    // by scripts/deploy.sh, then deleted so they aren't published.
    sourcemap: 'hidden',
    // The voice-answer worker bundles transformers.js (~600 kB), loaded only when it starts.
    chunkSizeWarningLimit: 700,
    // Two pages: the flashcard app, and French 1000 Speed (the voice game) in speed/.
    rollupOptions: { input: { index: 'index.html', speed: 'speed/index.html' } },
  },
  // Workers as ES modules, so the Whisper worker can load its runtime on demand.
  worker: { format: 'es' },
  plugins: [
    whisperAssets(),
    speedPage(),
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
        globPatterns: ['**/*.{html,js,css,json,png,svg,webmanifest}', 'ort/*.{wasm,mjs}'],
        navigateFallback: 'index.html',
        // Voice answers: the ONNX runtime (~14 MB) is precached too. The Whisper model
        // (models/**/*.onnx, ~77 MB) is downloaded once and kept by transformers.js in the browser cache.
        maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
        // voice-test/ held retired test copies; it now only serves their clean-up (see scripts/retired-sw.js).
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
