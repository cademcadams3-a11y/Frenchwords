import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the build works from any host path and inside a future Capacitor shell.
  base: './',
  build: {
    target: 'es2020',
    // Keep words.json and everything else as local files: no CDNs, no external assets.
    assetsInlineLimit: 0,
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
