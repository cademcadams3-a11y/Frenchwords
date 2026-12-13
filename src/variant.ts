/**
 * The voice-answer test copy (built with VITE_VARIANT=voicetest, published under voice-test/).
 * It lives on the same site as the real app, so it keeps its progress in a separate database.
 */
export const VOICE_TEST = import.meta.env.VITE_VARIANT === 'voicetest';
