/**
 * Web Speech wrapper. Uses the device's built-in French voice, which works offline if installed.
 * Every failure is silent: no voice simply means no sound.
 */
let frVoice: SpeechSynthesisVoice | null = null;

/** Auto-play on reveal. Off for now, as in the reference; becomes a setting in Phase 4. */
let autoSpeak = false;

export function setAutoSpeak(on: boolean): void {
  autoSpeak = on;
}

function pickVoice(): void {
  try {
    const v = speechSynthesis.getVoices();
    frVoice = v.find((x) => /^fr[-_]FR/i.test(x.lang)) || v.find((x) => /^fr/i.test(x.lang)) || null;
  } catch {
    /* ignore */
  }
}

export function initSpeech(): void {
  if (!('speechSynthesis' in window)) return;
  pickVoice();
  speechSynthesis.onvoiceschanged = pickVoice;
}

/** Text as it should be spoken: no gender markers, no ellipses, slashes read as a pause. */
export function speakable(text: string): string {
  return text
    .replace(/\((m|f|m\/f)\)/g, '')
    .replace(/\.\.\./g, '')
    .replace(/ \/ /g, ', ');
}

/** Speak French text. Pass auto=true for automatic playback, which respects the auto-speak option. */
export function speak(text: string, auto = false): void {
  if (auto && !autoSpeak) return;
  if (!('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(speakable(text));
    u.lang = 'fr-FR';
    if (frVoice) u.voice = frVoice;
    u.rate = 0.9;
    speechSynthesis.speak(u);
  } catch {
    /* ignore */
  }
}
