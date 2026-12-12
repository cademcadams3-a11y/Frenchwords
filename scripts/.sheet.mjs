import { webkit } from '@playwright/test';
import { readFileSync } from 'node:fs';
const [out, ...names] = process.argv.slice(2);
const b = await webkit.launch(); const p = await b.newPage({ viewport: { width: 215 * names.length + 10, height: 480 } });
await p.setContent(`<body style="margin:0;display:flex;gap:10px;background:#888;padding:10px">${names.map((n) => `<img style="width:205px" src="data:image/png;base64,${readFileSync(n).toString('base64')}">`).join('')}</body>`);
await p.screenshot({ path: out }); await b.close();
