/** Speed Round scoring and timing rules (SPEED_ROUND.md). Pure functions; times in milliseconds. */

export const BASE_POINTS = 100;
export const SPEED_BONUS = 50;
/** Answering within this long of the card appearing earns the speed bonus. */
export const SPEED_WINDOW_MS = 2000;

export const CLOCK_START_MS = 60_000;
export const CLOCK_CAP_MS = 90_000;
export const CLOCK_BONUS_MS = 1_000;
export const CLOCK_PENALTY_MS = 3_000;

export const LIVES = 3;
export const CARD_START_MS = 6_000;
export const CARD_STEP_MS = 100;
export const CARD_FLOOR_MS = 2_500;

/** How long the correct answer stays highlighted after a wrong answer or a timeout. */
export const REVEAL_MS = 700;
/** How long a correct answer flashes before the next card. */
export const CORRECT_FLASH_MS = 250;
export const COUNTDOWN_MS = 3_000;

/** ×1 for 0–2 in a row, ×2 for 3–5, ×3 for 6–9, ×4 for 10+. */
export function multiplier(streak: number): number {
  if (streak >= 10) return 4;
  if (streak >= 6) return 3;
  if (streak >= 3) return 2;
  return 1;
}

/**
 * Points for a correct answer. `streak` is the run of correct answers before this one,
 * so the multiplier shown on screen is the one the next correct answer earns.
 */
export function pointsFor(streak: number, answerMs: number): number {
  const m = multiplier(streak);
  return BASE_POINTS * m + (answerMs <= SPEED_WINDOW_MS ? SPEED_BONUS * m : 0);
}

/** Beat the Clock: time left after a correct answer (+1s, capped at 90s). */
export function clockAfterCorrect(leftMs: number): number {
  return Math.min(CLOCK_CAP_MS, leftMs + CLOCK_BONUS_MS);
}

/** Beat the Clock: time left after a wrong answer (−3s). The round ends at 0 or below. */
export function clockAfterWrong(leftMs: number): number {
  return leftMs - CLOCK_PENALTY_MS;
}

/** Sudden Death: each card's time limit, 6.0s shrinking 0.1s per correct answer, never below 2.5s. */
export function cardLimitMs(correctSoFar: number): number {
  return Math.max(CARD_FLOOR_MS, CARD_START_MS - CARD_STEP_MS * correctSoFar);
}
