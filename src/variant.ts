/**
 * Voice-answer test copies, published beside the real app with their own progress database:
 *  - voicetest:   Vosk engine, under voice-test/          (VITE_VARIANT=voicetest)
 *  - whispertest: Whisper engine, under voice-test/whisper/ (VITE_VARIANT=whispertest)
 */
const VARIANT = import.meta.env.VITE_VARIANT;
export const WHISPER = VARIANT === 'whispertest';
export const VOICE_TEST = VARIANT === 'voicetest' || WHISPER;
