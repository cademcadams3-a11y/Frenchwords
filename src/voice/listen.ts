/**
 * Voice-answer prototype: offline French speech recognition with Vosk (vosk-browser, Apache-2.0).
 *
 * The engine (~6 MB of code) is loaded only when voice answers are turned on. The French model
 * (~40 MB) is downloaded from this app's own site the first time, then kept in IndexedDB by the
 * engine itself, so after that no network is needed. Audio never leaves the device.
 */
import type { KaldiRecognizer, Model } from 'vosk-browser';

export const MODEL_FILE = 'voice/vosk-model-small-fr-0.22.tar.gz';
export const MODEL_MB = 40;

type Status = 'off' | 'loading' | 'ready' | 'error';
let status: Status = 'off';
let modelP: Promise<Model> | null = null;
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

/** True where the browser can capture audio at all (needs HTTPS or localhost). */
export function voiceSupported(): boolean {
  return !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== 'undefined' && typeof Worker !== 'undefined';
}

/** Load the engine and model (downloads the model the first time). Safe to call repeatedly. */
export function loadVoice(): Promise<Model> {
  if (!modelP) {
    setStatus('loading');
    const url = new URL(MODEL_FILE, document.baseURI).href;
    modelP = import('vosk-browser')
      .then((V) => V.createModel(url, -1))
      .then((m) => {
        setStatus('ready');
        return m;
      })
      .catch((e) => {
        modelP = null;
        setStatus('error');
        throw e;
      });
  }
  return modelP;
}

let ctx: AudioContext | null = null;
let rec: KaldiRecognizer | null = null;
let recGrammar = '';
let onResult: ((text: string, final: boolean) => void) | null = null;

/** One recogniser, reused between cards: building the 1,000-word grammar takes a moment. */
function recogniser(model: Model, grammar: string[]): KaldiRecognizer {
  const g = JSON.stringify([...grammar, '[unk]']);
  if (rec && recGrammar === g) return rec;
  rec?.remove();
  rec = new model.KaldiRecognizer(ctx!.sampleRate, g);
  recGrammar = g;
  rec.on('result', (m) => {
    const text = (m as { result?: { text?: string } }).result?.text ?? '';
    onResult?.(text, true);
  });
  rec.on('partialresult', (m) => {
    const text = (m as { result?: { partial?: string } }).result?.partial ?? '';
    onResult?.(text, false);
  });
  return rec;
}

export interface ListenOptions {
  grammar: string[];
  /** Give up after this long without a final result. */
  maxMs?: number;
  /** Live text while speaking. */
  onPartial?: (text: string) => void;
  /** Stop early: return true to accept this partial text as the answer (e.g. it already matches). */
  acceptPartial?: (text: string) => boolean;
}

let stopCurrent: (() => void) | null = null;

/** Stop listening now (card changed, screen left). The pending listen() resolves with ''. */
export function stopListening(): void {
  stopCurrent?.();
}

/**
 * Listen for one answer. Must be called from a tap (browsers only start audio after a user gesture).
 * Resolves with what was heard ('' for silence or nothing recognisable).
 */
export async function listen(opts: ListenOptions): Promise<string> {
  stopListening();
  // Start audio before any await, while the tap still counts as a user gesture (iOS needs this).
  ctx ??= new AudioContext();
  const resumed = ctx.state === 'suspended' ? ctx.resume() : Promise.resolve();
  const model = await loadVoice();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
  });
  await resumed;
  const r = recogniser(model, opts.grammar);
  const src = ctx.createMediaStreamSource(stream);
  // ScriptProcessor is deprecated but works everywhere, including iOS Safari, with no extra file.
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  let heardSomething = false;

  return new Promise<string>((resolve) => {
    let done = false;
    let last = '';
    const finish = (text: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(grace);
      onResult = null;
      stopCurrent = null;
      proc.onaudioprocess = null;
      try {
        src.disconnect();
        proc.disconnect();
      } catch {
        /* already disconnected */
      }
      for (const t of stream.getTracks()) t.stop();
      // Clear any half-heard words out of the recogniser before the next card.
      r.retrieveFinalResult();
      resolve(text.trim());
    };
    let grace: ReturnType<typeof setTimeout> | undefined;
    onResult = (text, final) => {
      const clean = text.replace(/\[unk\]/g, '').trim();
      if (!final) {
        if (clean) {
          heardSomething = true;
          last = clean;
          opts.onPartial?.(clean);
          if (opts.acceptPartial?.(clean)) finish(clean);
        }
        return;
      }
      if (clean) finish(clean);
      else if (heardSomething) finish(last); // said something the grammar couldn't place
    };
    proc.onaudioprocess = (e) => r.acceptWaveform(e.inputBuffer);
    src.connect(proc);
    proc.connect(ctx!.destination);
    stopCurrent = () => finish('');
    const timer = setTimeout(() => {
      // Time's up: ask for whatever was heard, and give it a moment to arrive.
      r.retrieveFinalResult();
      grace = setTimeout(() => finish(last), 600);
    }, opts.maxMs ?? 5000);
  });
}
