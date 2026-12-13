/**
 * The Whisper recogniser's core, free of the page: it runs in a Web Worker (whisper.worker.ts),
 * and can be run from Node to measure it.
 *
 * Whisper's own first guess is unreliable for short single words ("chaise" → "Shaz"). But the app
 * knows which word it is waiting for, so it also asks Whisper: how likely is *that* word for this
 * audio, compared with your first guess and with a few similar-sounding words from the list? In
 * tests the right word scored within ~4 of the first guess and every wrong word fell 8+ behind.
 *
 * Speed: the decoder is driven directly, so the expensive part (attending to the 30 s audio
 * window) is computed once per answer and reused for the first guess and for every word scored.
 */

/* Minimal shapes of the transformers.js / ONNX runtime objects used here. */
type Features = { ort_tensor?: unknown; data: Float32Array; dims: number[] };
export interface OrtTensor {
  dims: readonly number[];
  data: ArrayLike<number>;
}
type Feeds = Record<string, unknown>;
interface Session {
  inputNames: string[];
  run(feeds: Feeds): Promise<Record<string, OrtTensor>>;
}
export interface WhisperLib {
  Tensor: new (type: string, data: Float32Array | BigInt64Array | Uint8Array, dims: number[]) => { ort_tensor: unknown };
}
export interface WhisperPipe {
  tokenizer: {
    convert_tokens_to_ids(t: string[]): number[];
    encode(text: string, o: { add_special_tokens: boolean }): number[];
    decode(ids: number[], o: { skip_special_tokens: boolean }): string;
  };
  processor: ((audio: Float32Array) => Promise<{ input_features: Features }>) & {
    feature_extractor: (audio: Float32Array, o: { max_length?: number }) => Promise<{ input_features: Features }>;
  };
  model: {
    sessions: Record<string, Session>;
    config: { decoder_attention_heads: number; d_model: number };
    generation_config?: { suppress_tokens?: number[]; begin_suppress_tokens?: number[] };
  };
}

/** How far (in log-probability) the expected word may trail Whisper's first guess. */
export const MAX_GAP = 5.5;
/** With the short window, right answers stay closer to the first guess. */
export const MAX_GAP_SHORT = 5.2;
/** How far it may trail the most likely rival (a near-tie gives the learner the benefit of the doubt). */
export const RIVAL_MARGIN = 3;
/** With the short window, scores separate more cleanly, so the margin can be tighter. */
export const RIVAL_MARGIN_SHORT = 1;
/** …and how unlikely it may be overall. */
export const MIN_SCORE = -12;
const MAX_TOKENS = 16;
/** Short window: at least 3 s, and 0.5 s of silence after the clip. */
const MIN_FRAMES = 300;
const PAD_FRAMES = 50;

export interface CheckResult {
  /** Whisper's own transcript. */
  text: string;
  /** The expected form that was accepted by scoring, or null. */
  accepted: string | null;
  /** For tuning: scores of the first guess, the best expected form and the best rival; timings. */
  free: number;
  best: number;
  rival?: string;
  rivalScore?: number;
  ms?: Record<string, number>;
}

/**
 * Whisper sometimes "hears" stock phrases in silence or noise (it learned from subtitled videos).
 * These are never a vocabulary answer, so treat them as nothing heard.
 */
export function cleanTranscript(text: string): string {
  const t = text.replace(/\[[^\]]*\]|\([^)]*\)|♪/g, ' ').replace(/\s+/g, ' ').trim();
  if (/sous-titr|amara|merci d'avoir regard|abonnez|radio-canada/i.test(t)) return '';
  return t.replace(/^[-–—\s]+/, '').replace(/[.!?…,;:\s]+$/, '');
}

/** "la chaise" → " la chaise", " La chaise" (how Whisper tends to write a word, after a space). */
export function spellings(forms: readonly string[]): string[] {
  const out = new Set<string>();
  for (const f of forms) {
    out.add(' ' + f);
    out.add(' ' + f.charAt(0).toUpperCase() + f.slice(1));
  }
  return [...out];
}

/** If the tokens end with a block repeated twice ("a b a b"), the block's length; else 0. */
export function repeatAt(t: readonly number[]): number {
  for (let k = 1; 2 * k <= t.length; k++) {
    let same = true;
    for (let i = 0; i < k && same; i++) same = t[t.length - 1 - i] === t[t.length - 1 - k - i];
    if (same) return k;
  }
  return 0;
}

/** log-softmax of one row of logits, at one token. */
function logProb(d: ArrayLike<number>, row: number, V: number, tok: number): number {
  let m = -Infinity;
  for (let v = 0; v < V; v++) if (d[row + v] > m) m = d[row + v];
  let s = 0;
  for (let v = 0; v < V; v++) s += Math.exp(d[row + v] - m);
  return d[row + tok] - m - Math.log(s);
}

export function createChecker(T: WhisperLib, pipe: WhisperPipe, opts: { shortWindow?: boolean } = {}) {
  const tok = pipe.tokenizer;
  const id = (t: string) => tok.convert_tokens_to_ids([t])[0];
  const init = [id('<|startoftranscript|>'), id('<|fr|>'), id('<|transcribe|>'), id('<|notimestamps|>')];
  const EOT = id('<|endoftext|>');
  const encoder = pipe.model.sessions['model'];
  const dec = pipe.model.sessions['decoder_model_merged'];
  const layers = dec.inputNames.filter((n) => /^past_key_values\.\d+\.decoder\.key$/.test(n)).length;
  const heads = pipe.model.config.decoder_attention_heads;
  const headDim = pipe.model.config.d_model / heads;
  const suppress = new Set(pipe.model.generation_config?.suppress_tokens ?? []);
  const beginSuppress = new Set(pipe.model.generation_config?.begin_suppress_tokens ?? []);

  const ort = (type: string, data: Float32Array | BigInt64Array | Uint8Array, dims: number[]) =>
    new T.Tensor(type, data, dims).ort_tensor;
  const ids = (t: number[]) => ort('int64', BigInt64Array.from(t.map(BigInt)), [1, t.length]);
  type Past = Record<string, unknown>;
  const emptyPast = (): Past => {
    const p: Past = {};
    for (let i = 0; i < layers; i++)
      for (const a of ['decoder', 'encoder'])
        for (const kv of ['key', 'value'])
          p[`past_key_values.${i}.${a}.${kv}`] = ort('float32', new Float32Array(0), [1, heads, 0, headDim]);
    return p;
  };
  /** The presents of a run, as the next run's past (the audio part is fixed after the first run). */
  const toPast = (out: Record<string, OrtTensor>, start?: Past): Past => {
    const p: Past = {};
    for (let i = 0; i < layers; i++)
      for (const kv of ['key', 'value']) {
        p[`past_key_values.${i}.decoder.${kv}`] = out[`present.${i}.decoder.${kv}`];
        p[`past_key_values.${i}.encoder.${kv}`] = start?.[`past_key_values.${i}.encoder.${kv}`] ?? out[`present.${i}.encoder.${kv}`];
      }
    return p;
  };
  /**
   * Whisper always looks at a 30 s window, which is most of the work for a 1 s answer. With a
   * model whose encoder accepts shorter input (scripts/whisper-short-window.py), analyse only the
   * clip plus a little silence: about 10× faster. Frames are 10 ms (160 samples).
   */
  const features = async (audio: Float32Array) => {
    if (!opts.shortWindow) return (await pipe.processor(audio)).input_features;
    const n = Math.min(3000, Math.max(MIN_FRAMES, 2 * Math.ceil((audio.length / 160 + PAD_FRAMES) / 2)));
    return (await pipe.processor.feature_extractor(audio, { max_length: n * 160 })).input_features;
  };
  /** Repeat a batch-1 tensor n times along the batch axis. */
  const tile = (t: OrtTensor, n: number) => {
    const one = t.data as Float32Array;
    const out = new Float32Array(one.length * n);
    for (let b = 0; b < n; b++) out.set(one, b * one.length);
    return ort('float32', out, [n, ...t.dims.slice(1)]);
  };
  const maxGap = opts.shortWindow ? MAX_GAP_SHORT : MAX_GAP;
  const step = (input: number[], enc: unknown, past: Past, cached: boolean) =>
    dec.run({ input_ids: ids(input), encoder_hidden_states: enc, ...past, use_cache_branch: ort('bool', new Uint8Array([cached ? 1 : 0]), [1]) });

  /**
   * Transcribe 16 kHz audio. With expected forms, also check them by scoring: accepted when the
   * expected word is nearly as likely as Whisper's first guess, about as likely as every
   * similar-sounding rival, and not unlikely overall. isExpected: the first guess already counts,
   * so skip scoring.
   */
  return async function check(
    audio: Float32Array,
    expected: readonly string[] = [],
    rivals: readonly string[] = [],
    isExpected?: (text: string) => boolean,
  ): Promise<CheckResult> {
    const ms: Record<string, number> = {};
    let t = performance.now();
    const lap = (k: string) => {
      const n = performance.now();
      ms[k] = Math.round(n - t);
      t = n;
    };
    const input_features = await features(audio);
    lap('features');
    const enc = (await encoder.run({ input_features: input_features.ort_tensor ?? input_features })).last_hidden_state;
    lap('encoder');

    // The start: attends to the audio once; its cache is shared by everything below.
    const first = await step(init, enc, emptyPast(), false);
    const V = first.logits.dims[2];
    const firstRow = (init.length - 1) * V;
    const start = toPast(first);

    // Score a token sequence (ending in EOT) from the shared start.
    const scoreToks = async (seq: number[]): Promise<number> => {
      let lp = logProb(first.logits.data, firstRow, V, seq[0]);
      if (seq.length < 2) return lp;
      const out = await step(seq.slice(0, -1), enc, start, true);
      for (let k = 1; k < seq.length; k++) lp += logProb(out.logits.data, (k - 1) * V, V, seq[k]);
      return lp;
    };

    // Whisper's first guess: greedy decoding.
    let freeToks: number[] = [];
    let free = 0;
    let logits = first.logits;
    let row = firstRow;
    let past = start;
    for (let k = 0; k < MAX_TOKENS; k++) {
      let best = -1;
      for (let v = 0; v <= EOT; v++) {
        if (suppress.has(v) || (k === 0 && beginSuppress.has(v))) continue;
        if (best < 0 || logits.data[row + v] > logits.data[row + best]) best = v;
      }
      free += logProb(logits.data, row, V, best);
      freeToks.push(best);
      if (best === EOT) break;
      // With a short window Whisper tends to loop ("maison maison maison…"): stop at the first
      // repeat, and score the guess as if it had ended there.
      const rep = repeatAt(freeToks);
      if (rep) {
        freeToks = [...freeToks.slice(0, freeToks.length - rep), EOT];
        free = await scoreToks(freeToks);
        break;
      }
      const out = await step([best], enc, past, true);
      past = toPast(out, start);
      logits = out.logits;
      row = 0;
    }
    const text = tok.decode(freeToks, { skip_special_tokens: true }).trim();
    lap('guess');
    if (!expected.length || isExpected?.(text)) return { text, accepted: null, free, best: -Infinity, ms };

    // Score each spelling of the answer, then the rivals, from the shared start.
    /** Scores of several texts in one batched decoder run (each continues from the shared start). */
    const scoreAll = async (texts: string[]): Promise<number[]> => {
      const seqs = texts.map((x) => [...tok.encode(x, { add_special_tokens: false }), EOT]);
      const n = seqs.length;
      const len = Math.max(...seqs.map((q) => q.length)) - 1; // the last token is only predicted
      if (!n) return [];
      const input = new BigInt64Array(n * Math.max(len, 1)).fill(BigInt(EOT));
      seqs.forEach((q, b) => q.slice(0, -1).forEach((t, k) => (input[b * Math.max(len, 1) + k] = BigInt(t))));
      const past: Past = {};
      for (const [k, v] of Object.entries(start)) past[k] = tile(v as OrtTensor, n);
      const out = await dec.run({
        input_ids: ort('int64', input, [n, Math.max(len, 1)]),
        encoder_hidden_states: tile(enc, n),
        ...past,
        use_cache_branch: ort('bool', new Uint8Array([1]), [1]),
      });
      const L = out.logits;
      return seqs.map((q, b) => {
        let lp = logProb(first.logits.data, firstRow, V, q[0]);
        for (let k = 1; k < q.length; k++) lp += logProb(L.data, (b * Math.max(len, 1) + k - 1) * V, V, q[k]);
        return lp;
      });
    };
    const cands = spellings(expected);
    const scores = await scoreAll(cands);
    const bi = scores.indexOf(Math.max(...scores));
    const best = scores[bi];
    let rival = -Infinity;
    let rivalWord: string | undefined;
    // Rivals only matter if the answer could pass otherwise.
    if (best >= MIN_SCORE && best >= free - maxGap)
      (await scoreAll(rivals.map((r) => ' ' + r.charAt(0).toUpperCase() + r.slice(1)))).forEach((x, i) => {
        if (x > rival) [rival, rivalWord] = [x, rivals[i]];
      });
    lap('score');
    const ok = best >= MIN_SCORE && best >= free - maxGap && best >= rival - (opts.shortWindow ? RIVAL_MARGIN_SHORT : RIVAL_MARGIN);
    return { text, accepted: ok ? cands[bi].trim() : null, free, best, rival: rivalWord, rivalScore: rival, ms };
  };
}
