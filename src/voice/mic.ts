/**
 * An always-on microphone for the Speed game: one stream stays open for the whole game, and each
 * thing you say (from the first sound to about 0.6 s of quiet) is handed over as a 16 kHz clip.
 * Nothing is recorded outside a game, and audio never leaves the device.
 */
import { resample } from './whisper';

export interface Utterance {
  /** 16 kHz mono audio. */
  audio: Float32Array;
  /** performance.now() when speech started. */
  startedAt: number;
}

export interface MicHandlers {
  /** Called when you start speaking. */
  onSpeechStart?: () => void;
  /** Called with each finished utterance. */
  onUtterance: (u: Utterance) => void;
  /** Input level 0–1, about 20 times a second, for the level meter. */
  onLevel?: (level: number) => void;
}

const QUIET_END_MS = 600;
const MAX_CLIP_MS = 4000;
const PRE_ROLL_MS = 300;
const MIN_SPEECH_MS = 120;

export class Mic {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private src: MediaStreamAudioSourceNode | null = null;
  private proc: ScriptProcessorNode | null = null;
  private h: MicHandlers;
  /** While paused, sound is measured (for the meter) but no clips are made. */
  paused = false;

  constructor(h: MicHandlers) {
    this.h = h;
  }

  get open(): boolean {
    return !!this.stream;
  }

  /** Start listening. Call from a tap: it asks for the microphone and starts audio. */
  async start(): Promise<void> {
    if (this.stream) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext!;
    this.ctx ??= new AC();
    const resumed = this.ctx.state === 'suspended' ? this.ctx.resume() : Promise.resolve();
    this.stream = await navigator.mediaDevices.getUserMedia({
      // The phone's noise suppression clips the edges of short words; Whisper copes with noise itself.
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true, channelCount: 1 },
    });
    await resumed;
    const ac = this.ctx;
    const rate = ac.sampleRate;
    const size = 2048;
    const chunkMs = (size / rate) * 1000;
    this.src = ac.createMediaStreamSource(this.stream);
    this.proc = ac.createScriptProcessor(size, 1, 1);

    let pre: Float32Array[] = [];
    let rec: Float32Array[] = [];
    let noise = 0;
    let calib = 0;
    let speaking = false;
    let quietMs = 0;
    let spokeMs = 0;
    let startedAt = 0;
    let lastLevel = 0;

    const finish = (keep: boolean) => {
      const all = [...pre, ...rec];
      speaking = false;
      pre = [];
      rec = [];
      const spoke = spokeMs;
      quietMs = 0;
      spokeMs = 0;
      if (!keep || spoke < MIN_SPEECH_MS || this.paused) return;
      const out = new Float32Array(all.reduce((n, c) => n + c.length, 0));
      let o = 0;
      for (const c of all) {
        out.set(c, o);
        o += c.length;
      }
      this.h.onUtterance({ audio: resample(out, rate), startedAt });
    };

    this.proc.onaudioprocess = (e) => {
      const buf = new Float32Array(e.inputBuffer.getChannelData(0));
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      const now = performance.now();
      if (now - lastLevel > 45) {
        lastLevel = now;
        this.h.onLevel?.(Math.min(1, rms / Math.max(0.05, noise * 8)));
      }
      if (calib < 4) {
        // The first ~0.2 s sets the room's noise level.
        noise = calib ? Math.min(noise, rms) : rms;
        calib++;
        return;
      }
      const loud = rms > Math.max(0.012, noise * 3);
      if (!speaking) {
        // Follow the room's noise slowly, so a fan or traffic doesn't count as speech.
        if (!loud) noise = noise * 0.98 + rms * 0.02;
        pre.push(buf);
        if (pre.length * chunkMs > PRE_ROLL_MS) pre.shift();
        if (loud && !this.paused) {
          speaking = true;
          startedAt = now - chunkMs;
          this.h.onSpeechStart?.();
        }
        return;
      }
      rec.push(buf);
      if (loud) {
        quietMs = 0;
        spokeMs += chunkMs;
      } else quietMs += chunkMs;
      if (quietMs > QUIET_END_MS || (rec.length + pre.length) * chunkMs > MAX_CLIP_MS) finish(true);
    };
    this.src.connect(this.proc);
    this.proc.connect(ac.destination);
  }

  /** Release the microphone (the phone's mic indicator goes off). */
  stop(): void {
    if (this.proc) this.proc.onaudioprocess = null;
    try {
      this.src?.disconnect();
      this.proc?.disconnect();
    } catch {
      /* already disconnected */
    }
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = this.src = this.proc = null;
  }
}
