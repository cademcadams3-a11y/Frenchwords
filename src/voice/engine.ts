/**
 * The speech engine for this build: Whisper in the Whisper test copy, Vosk otherwise.
 * WHISPER is fixed at build time, so the bundler drops the engine that isn't used.
 */
import { WHISPER } from '../variant';
import * as vosk from './listen';
import * as whisper from './whisper';
import { matches, matchesLoose } from './match';
import type { Word } from '../types';

const E = WHISPER ? whisper : vosk;
export const MODEL_MB = E.MODEL_MB;
export const voiceSupported = E.voiceSupported;
export const loadVoice = (): Promise<unknown> => E.loadVoice();
export const voiceStatus = E.voiceStatus;
export const onVoiceStatus = E.onVoiceStatus;
export const stopListening = E.stopListening;
export const listen = E.listen as typeof whisper.listen;
export const voiceLoadPct = (): number | null => (WHISPER ? whisper.voiceLoadPct() : null);
/** Vosk picks from the word list, so it must hear the exact answer. Whisper writes what it hears,
 *  so it gets the same allowance a French ear would: words that sound the same count. */
export const voiceMatches = (heard: string, w: Pick<Word, 'fr'>): boolean =>
  WHISPER ? matchesLoose(heard, w) : matches(heard, w);
export const VOICE_ENGINE = WHISPER ? 'Whisper' : 'Vosk';
