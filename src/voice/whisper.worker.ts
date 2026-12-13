/**
 * Voice answers: the Whisper model runs here, off the main thread, so the screen stays responsive
 * while an answer is checked. Messages:
 *   in:  { type: 'load', base }                       → out: { type: 'progress', pct } … { type: 'ready' }
 *   in:  { type: 'check', id, audio, fr, expected, rivals } → out: { type: 'result', id, result }
 *   out: { type: 'error', id?, message } when loading or a check fails.
 */
import * as T from '@huggingface/transformers';
import { cleanTranscript, createChecker, type WhisperLib, type WhisperPipe } from './whisper-check';
import { matchesLoose } from './match';

// onnx-community/whisper-base with the short-window encoder (see scripts/fetch-whisper-model.sh).
const MODEL = 'local/whisper-base-short';
let check: ReturnType<typeof createChecker> | null = null;

const post = (m: unknown) => (self as unknown as Worker).postMessage(m);

async function load(base: string): Promise<void> {
  T.env.allowRemoteModels = false; // never Hugging Face: only this site
  T.env.allowLocalModels = true;
  // A path, not a URL: transformers.js only looks for local files at a non-URL path.
  T.env.localModelPath = new URL('models/', base).pathname;
  const wasm = T.env.backends.onnx.wasm!;
  wasm.wasmPaths = {
    mjs: new URL('ort/ort-wasm-simd-threaded.mjs', base).href,
    wasm: new URL('ort/ort-wasm-simd-threaded.wasm', base).href,
  };
  // Threads need cross-origin isolation, which a static host like GitHub Pages can't turn on.
  wasm.numThreads = 1;
  const bytes = new Map<string, [number, number]>();
  let last = -1;
  const pipe = await T.pipeline('automatic-speech-recognition', MODEL, {
    device: 'wasm',
    dtype: 'q8',
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status !== 'progress' || !p.file || !p.total) return;
      bytes.set(p.file, [p.loaded ?? 0, p.total]);
      let done = 0;
      let all = 0;
      for (const [l, t] of bytes.values()) {
        done += l;
        all += t;
      }
      const pct = Math.floor((done / all) * 100);
      if (pct !== last) post({ type: 'progress', pct: (last = pct) });
    },
  });
  // The model's encoder was edited to take a short window (scripts/whisper-short-window.py).
  check = createChecker(T as unknown as WhisperLib, pipe as unknown as WhisperPipe, { shortWindow: true });
  // Warm up (compiles the model's code paths) so the first real answer isn't slow.
  await check(new Float32Array(16000), ['bonjour'], ['bonsoir']);
}

self.onmessage = async (e: MessageEvent) => {
  const m = e.data;
  try {
    if (m.type === 'load') {
      await load(m.base);
      post({ type: 'ready' });
    } else if (m.type === 'check') {
      if (!check) throw new Error('not loaded');
      const isExpected = m.fr ? (t: string) => matchesLoose(cleanTranscript(t), { fr: m.fr }) : undefined;
      const result = await check(m.audio, m.expected, m.rivals, isExpected);
      post({ type: 'result', id: m.id, result });
    }
  } catch (err) {
    post({ type: 'error', id: m.id, message: String((err as Error)?.stack ?? err) });
  }
};
