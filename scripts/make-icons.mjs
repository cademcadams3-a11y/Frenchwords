// Generates the app icons as SVG, then rasterises them to PNG with Playwright's WebKit.
// Run with: node scripts/make-icons.mjs   (output: public/icons/)
import { webkit } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const NAVY = '#1d3557';
const RED = '#e63946';
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/** rounded: transparent corners ("any" icon). full: edge-to-edge square (maskable, iOS). scale shrinks the text into the safe zone. */
function svg({ rounded, scale = 1 }) {
  const r = rounded ? 112 : 0;
  const t = (y) => 256 + (y - 256) * scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <rect width="512" height="512" rx="${r}" fill="${NAVY}"/>
  <text x="256" y="${t(262)}" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="${220 * scale}" fill="#fff" letter-spacing="${4 * scale}">FR</text>
  <text x="256" y="${t(390)}" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="${120 * scale}" fill="${RED}" letter-spacing="${2 * scale}">1000</text>
</svg>`;
}

const OUT = 'public/icons';
mkdirSync(OUT, { recursive: true });
const sources = {
  'icon.svg': svg({ rounded: true }),
  'maskable.svg': svg({ rounded: false, scale: 0.78 }),
  apple: svg({ rounded: false, scale: 0.9 }),
};
for (const [name, text] of Object.entries(sources)) if (name.endsWith('.svg')) writeFileSync(`${OUT}/${name}`, text);

const targets = [
  ['icon-192.png', 'icon.svg', 192],
  ['icon-512.png', 'icon.svg', 512],
  ['maskable-512.png', 'maskable.svg', 512],
  ['apple-touch-icon.png', 'apple', 180],
];
const browser = await webkit.launch();
for (const [png, src, size] of targets) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<body style="margin:0;background:transparent">${sources[src].replace('width="512" height="512"', `width="${size}" height="${size}"`)}</body>`);
  await page.screenshot({ path: `${OUT}/${png}`, omitBackground: true });
  await page.close();
}
await browser.close();
console.log('icons written to', OUT);
