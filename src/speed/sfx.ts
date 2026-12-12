/**
 * Speed Round sound and vibration. Sounds are synthesised with the Web Audio API: no audio files.
 * The AudioContext is created on the first user gesture (Start), as browsers require.
 * Every failure is silent.
 */
export type Sfx = 'correct' | 'wrong' | 'multiplier' | 'countdown' | 'go' | 'gameover';

let ctx: AudioContext | null = null;
let soundOn = true;
let hapticsOn = true;

export function setSoundOn(on: boolean): void {
  soundOn = on;
}

export function setHapticsOn(on: boolean): void {
  hapticsOn = on;
}

/** Call from a tap handler (e.g. Start) so audio is allowed. */
export function unlockAudio(): void {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!ctx && AC) ctx = new AC();
    if (ctx?.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null;
  }
}

/** One note: frequency (Hz), start offset and length (s), waveform, volume. */
type Note = [freq: number, at: number, len: number, type?: OscillatorType, vol?: number];

const SOUNDS: Record<Sfx, Note[]> = {
  correct: [
    [880, 0, 0.07, 'sine', 0.18],
    [1320, 0.06, 0.09, 'sine', 0.16],
  ],
  wrong: [
    [220, 0, 0.12, 'square', 0.08],
    [165, 0.1, 0.16, 'square', 0.08],
  ],
  multiplier: [
    [660, 0, 0.06, 'triangle', 0.18],
    [880, 0.06, 0.06, 'triangle', 0.18],
    [1175, 0.12, 0.1, 'triangle', 0.18],
  ],
  countdown: [[520, 0, 0.08, 'sine', 0.15]],
  go: [[1040, 0, 0.16, 'sine', 0.18]],
  gameover: [
    [523, 0, 0.14, 'triangle', 0.16],
    [392, 0.14, 0.14, 'triangle', 0.16],
    [262, 0.28, 0.3, 'triangle', 0.16],
  ],
};

export function play(name: Sfx): void {
  if (!soundOn || !ctx) return;
  try {
    const t0 = ctx.currentTime;
    for (const [freq, at, len, type = 'sine', vol = 0.15] of SOUNDS[name]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0 + at);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + at);
      osc.stop(t0 + at + len + 0.02);
    }
  } catch {
    /* ignore */
  }
}

/** Vibrate where supported (not on iOS Safari, where this does nothing). */
export function buzz(ms: number | number[]): void {
  if (!hapticsOn) return;
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* ignore */
  }
}
