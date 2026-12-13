/**
 * Voice answers: offline French speech recognition with OpenAI's Whisper "base" model
 * (MIT licence), run in the page by transformers.js (Apache-2.0) on the ONNX runtime's WebAssembly.
 *
 * Whisper doesn't stream: we record until you stop talking, then check the clip. The model runs in
 * whisper.worker.ts, off the main thread; the scoring that decides right or wrong is in
 * whisper-check.ts.
 *
 * Everything is served from this app's own site (built in from voice-assets/whisper/). The code
 * and runtime are precached by the service worker; the model (~77 MB) is downloaded the first
 * time and kept by transformers.js in the browser's cache, so after that no network is needed.
 * Audio never leaves the device.
 */
import { cleanTranscript, type CheckResult } from './whisper-check';

export { cleanTranscript } from './whisper-check';

export interface ListenOptions {
  /** Stop listening after this long (ms). */
  maxMs?: number;
  /** Called once speaking has stopped and the answer is being checked. */
  onThinking?: () => void;
  /** The answer's spoken forms: checked by scoring, not only by Whisper's first guess. */
  expected?: readonly string[];
  /** Similar-sounding other words the answer must beat. */
  rivals?: readonly string[];
  /** The word itself (its list spelling), for the worker's quick match. */
  fr?: string;
}
export const MODEL_MB = 77;

type Status = 'off' | 'loading' | 'ready' | 'error';
/** Check a 16 kHz clip; fr (the word's list spelling) lets the worker skip scoring when its first guess already matches. */
export type Checker = (audio: Float32Array, expected?: readonly string[], rivals?: readonly string[], fr?: string) => Promise<CheckResult>;

let status: Status = 'off';
let modelP: Promise<Checker> | null = null;
let loadPct = 0;
const listeners = new Set<(s: Status) => void>();

function setStatus(s: Status): void {
  status = s;
  for (const f of listeners) f(s);
}
export function voiceStatus(): Status {
  return status;
}
export function onVoiceStatus(f: (s: Status) => void): void {
  listeners.add(f);
}
/** Download progress of the model, 0–100, while loading. */
export function voiceLoadPct(): number {
  return loadPct;
}

export function voiceSupported(): boolean {
  return (
    !!navigator.mediaDevices?.getUserMedia &&
    typeof AudioContext !== 'undefined' &&
    typeof WebAssembly !== 'undefined'
  );
}

/** The app's root URL, where models/ and ort/ live. A page in a subfolder sets it (setVoiceBase). */
let base: string | null = null;
export function setVoiceBase(url: string): void {
  base = url;
}
const voiceBase = (): string => base ?? document.baseURI;

/** Where the worker loads the model's largest file from (see whisper.worker.ts). */
const MODEL_PROBE = 'models/local/whisper-base-short/onnx/decoder_model_merged_quantized.onnx';

/**
 * Get voice answers ready in the background, when that needs no failing network request:
 * online, or offline with the model already downloaded. Returns at once.
 */
export function warmVoice(): void {
  if (modelP || !voiceSupported()) return;
  void (async () => {
    if (!navigator.onLine) {
      const url = new URL(MODEL_PROBE, voiceBase()).href;
      const cached = typeof caches !== 'undefined' && !!(await caches.match(url).catch(() => undefined));
      if (!cached) return; // offline and never downloaded: the mic offers a retry
    }
    loadVoice().catch(() => {});
  })();
}

/** The model runs in a worker; checks are matched to replies by id. */
let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { ok: (r: CheckResult) => void; fail: (e: Error) => void }>();

/** Load the runtime and model (downloads the model the first time). Safe to call repeatedly. */
export function loadVoice(): Promise<Checker> {
  if (!modelP) {
    loadPct = 0;
    setStatus('loading');
    modelP = new Promise<Checker>((resolve, reject) => {
      worker?.terminate();
      const w = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
      worker = w;
      const check: Checker = (audio, expected = [], rivals = [], fr) =>
        new Promise<CheckResult>((ok, fail) => {
          const id = nextId++;
          pending.set(id, { ok, fail });
          w.postMessage({ type: 'check', id, audio, expected, rivals, fr }, [audio.buffer]);
        });
      w.onmessage = (e: MessageEvent) => {
        const m = e.data;
        if (m.type === 'progress') {
          loadPct = m.pct;
          setStatus('loading');
        } else if (m.type === 'ready') {
          setStatus('ready');
          resolve(check);
        } else if (m.type === 'result') {
          pending.get(m.id)?.ok(m.result);
          pending.delete(m.id);
        } else if (m.type === 'error') {
          console.error('[voice]', m.message);
          if (m.id && pending.has(m.id)) {
            pending.get(m.id)!.fail(new Error(m.message));
            pending.delete(m.id);
          } else fail(new Error(m.message));
        }
      };
      w.onerror = (e) => fail(new Error(e.message));
      const fail = (e: Error) => {
        modelP = null;
        w.terminate();
        if (worker === w) worker = null;
        setStatus('error');
        reject(e);
      };
      w.postMessage({ type: 'load', base: voiceBase() });
    });
  }
  return modelP;
}

/** Linear resample to 16 kHz mono, which Whisper expects. */
export function resample(input: Float32Array, rate: number): Float32Array {
  if (rate === 16000) return input;
  const ratio = rate / 16000;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const x = i * ratio;
    const j = Math.floor(x);
    const f = x - j;
    out[i] = (input[j] ?? 0) * (1 - f) + (input[j + 1] ?? input[j] ?? 0) * f;
  }
  return out;
}

let ctx: AudioContext | null = null;
let lastCheck: CheckResult | null = null;
/** The last check's details (also logged to the console as [voice], for tuning). */
export function lastVoiceCheck(): CheckResult | null {
  return lastCheck;
}
let stopCurrent: (() => void) | null = null;

export function stopListening(): void {
  stopCurrent?.();
}

/**
 * Listen for one answer: record from the first sound until about 0.7 s of quiet (or maxMs),
 * then transcribe. Must be called from a tap. Resolves with what was heard ('' for nothing).
 */
export async function listen(opts: ListenOptions): Promise<string> {
  stopListening();
  ctx ??= new AudioContext();
  const resumed = ctx.state === 'suspended' ? ctx.resume() : Promise.resolve();
  const check = await loadVoice();
  const stream = await navigator.mediaDevices.getUserMedia({
    // The phone's noise suppression clips the edges of short words; Whisper copes with noise itself.
    audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true, channelCount: 1 },
  });
  await resumed;
  const ac = ctx;
  const rate = ac.sampleRate;
  const src = ac.createMediaStreamSource(stream);
  const proc = ac.createScriptProcessor(2048, 1, 1);
  const chunkMs = (2048 / rate) * 1000;

  const clip = await new Promise<Float32Array | null>((resolve) => {
    const pre: Float32Array[] = []; // ~0.3 s before speech starts, so the first sound isn't cut
    const rec: Float32Array[] = [];
    let noise = 0;
    let calib = 0;
    let speaking = false;
    let quietMs = 0;
    let spokeMs = 0;
    let done = false;
    const end = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stopCurrent = null;
      proc.onaudioprocess = null;
      try {
        src.disconnect();
        proc.disconnect();
      } catch {
        /* already disconnected */
      }
      for (const t of stream.getTracks()) t.stop();
      if (!ok || !speaking || spokeMs < 120) return resolve(null);
      const all = [...pre, ...rec];
      const out = new Float32Array(all.reduce((n, c) => n + c.length, 0));
      let o = 0;
      for (const c of all) {
        out.set(c, o);
        o += c.length;
      }
      resolve(out);
    };
    proc.onaudioprocess = (e) => {
      const buf = new Float32Array(e.inputBuffer.getChannelData(0));
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      if (calib < 4) {
        // The first ~0.2 s sets the room's noise level.
        noise = calib ? Math.min(noise, rms) : rms;
        calib++;
      }
      const loud = rms > Math.max(0.012, noise * 3);
      if (!speaking) {
        pre.push(buf);
        if (pre.length * chunkMs > 300) pre.shift();
        if (loud && calib >= 4) speaking = true;
        return;
      }
      rec.push(buf);
      if (loud) {
        quietMs = 0;
        spokeMs += chunkMs;
      } else {
        quietMs += chunkMs;
        if (quietMs > 700) end(true);
      }
    };
    src.connect(proc);
    proc.connect(ac.destination);
    stopCurrent = () => end(false);
    const timer = setTimeout(() => end(true), opts.maxMs ?? 5000);
  });
  if (!clip) return '';
  opts.onThinking?.();
  let thinking = true;
  stopCurrent = () => (thinking = false); // can't cancel the model mid-run; just drop its answer
  const t0 = performance.now();
  const r = await check(resample(clip, rate), opts.expected, opts.rivals, opts.fr);
  stopCurrent = null;
  if (!thinking) return '';
  lastCheck = r;
  console.info('[voice]', JSON.stringify({ ...r, totalMs: Math.round(performance.now() - t0), clipMs: Math.round((clip.length / rate) * 1000), expected: opts.expected, rivals: opts.rivals }));
  // Scoring says it was the expected word: report that form, which the matcher then accepts.
  return r.accepted ?? cleanTranscript(r.text);
}
