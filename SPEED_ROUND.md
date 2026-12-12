# Phase 5: Speed Round (gamified mode)

Read `CLAUDE.md` first. Everything there still applies: same design tokens and components, fully offline, no backend, no analytics, no network calls. Start this phase only after Phases 1–3 pass.

## Concept
A race against the clock. Words appear one at a time and the player taps the correct translation from 4 choices as fast as they can. Speed Round is a game layer. It never replaces the normal study flow and barely touches the spaced-repetition schedule (see "Interaction with study progress").

Why multiple choice instead of flip-and-rate: self-rating is the honest-system and can't be timed or scored fairly. Tapping an answer gives a real right/wrong signal.

## Entry point
Home gets a prominent **"⚡ Speed Round"** card, placed between the stats panel and the Session options. It shows the player's best score for the currently selected mode. Tapping it opens the Speed Round setup screen.

## Setup screen
Reuse the segmented-control and chip components from Home.
- **Mode** (segmented):
  - **Beat the Clock**: 60 seconds, answer as many as you can.
  - **Sudden Death**: 3 lives, and the time per card shrinks as you go.
- **Direction**: French → English / English → French / Mixed.
- **Word pool** (segmented): *Learning + Mastered* (default) / *Everything not Known* / *Missed words*. If the chosen pool has fewer than 20 eligible words, fall back to "Everything not Known" and show a one-line note. "Missed words" is the list of words answered wrong in earlier Speed Rounds (see below).
- **Topics**: the same topic chips as Home, shared selection state.
- Known words are **always excluded**. No toggle.
- A big **Start** button, plus a small 🔊 / 🔇 sound toggle and a 📳 haptics toggle, both persisted.

## Game rules

### Beat the Clock
- Global clock starts at **60.0s** after a 3-2-1 countdown.
- Correct: **+100 points × streak multiplier**, and **+1.0s** added to the clock (cap the clock at 90s).
- Wrong: **−3.0s**, the streak resets, no points. Show the correct answer for 700ms, then move on.
- Streak multiplier: ×1 (0–2 in a row), ×2 (3–5), ×3 (6–9), ×4 (10+). Show it live.
- Speed bonus: answering within 2s of the card appearing adds **+50 × multiplier**.
- The round ends when the clock hits 0.

### Sudden Death
- **3 lives** (❤️❤️❤️). Each card has its own timer starting at **6.0s**. The limit shrinks by 0.1s per correct answer, to a floor of 2.5s.
- Timing out or answering wrong costs 1 life, resets the streak and reveals the correct answer for 700ms.
- Same scoring and streak multiplier as Beat the Clock, with no clock bonus.
- The round ends at 0 lives.

### Both modes
- No skipping. There is no "I don't know" button, since a guess is the penalty.
- The pool is shuffled, and no word repeats until the pool is exhausted. If the player exhausts the pool, reshuffle and continue.
- The game **auto-pauses** on `visibilitychange` (tab hidden or app backgrounded) and when the ✕ is tapped. Show a Resume / Quit overlay. Time spent paused must never count. Use `performance.now()` deltas, not `Date.now()`.

## Question and answer generation (`src/speed/questions.ts`, pure and unit-tested)
- The prompt is the word in the chosen direction, with gender colouring when French is shown.
- 1 correct option plus 3 distractors, shuffled.
- Distractors come from the **same topic first**, then the same part of speech or gender where known, then anywhere else in the pool.
- Distractors must never: duplicate another option's text, equal the correct answer's text, or share a leading translation with it. For example, if the answer is "to leave / to depart", no distractor may contain "to leave" or "to depart". Compare after splitting glosses on " / ".
- For EN→FR, distractors should preferably match the correct word's article type (le/la/l'/verb/adjective) so the answer can't be guessed from the form alone.
- Option text is shown in full, including " / " alternatives. Long options wrap to two lines. Never truncate.
- Pass a seedable RNG into the generator so tests are deterministic.

## Screen layout (reuse existing tokens and components)
- **Top bar:** ✕ (quit/pause), score (large, tabular numbers), multiplier chip (e.g. "×3").
- **Timer:** a full-width bar under the top bar. Teal above 20s (or 50% of the card limit), amber below that, red under 10s (or 25%), pulsing gently under 5s unless `prefers-reduced-motion`. Show the numeric time at the right of the bar.
- **Card:** the same white rounded card as the study screen, showing the prompt word centred, with the topic tag top-left. No flip. Height can be shorter than the study card to leave room for the answers.
- **Answers:** a 2×2 grid of large buttons, each at least 56px tall, same radius as `.answers button`, neutral card background with a `--line` border.
  - Correct tap: the button flashes `--good` with a ✓.
  - Wrong tap: the tapped button flashes `--accent2` with a ✗ and the correct one is highlighted `--good`.
- **Feedback:** the score increment floats up ("+150") and fades. The streak counter pops when the multiplier increases.
- Keyboard: keys 1–4 select options. Space is not used.
- Lives (Sudden Death) are shown in the top bar in place of the clock-bonus text.

## Effects
- **Sound:** synthesised with the Web Audio API (short blips for correct, wrong, multiplier-up, countdown and game-over). **No audio files.** Silent mode can't be detected, so default sound to ON with an easy toggle. Create the AudioContext only after the first user gesture.
- **Haptics:** `navigator.vibrate` where supported (short pulse on wrong, longer on game over). Silently no-op where it isn't (iOS Safari).
- **Speech:** optionally speak the French word on correct answers if the Phase 4 "auto-play audio" setting is on. Never speak during the countdown.
- `prefers-reduced-motion`: disable pulses, floating scores and shake. Colour and text feedback remain.

## Results screen
- Large final score, plus **"🏆 New best!"** if it beats the stored best for that mode + direction.
- Stats row: Correct / Accuracy % / Best streak / Average answer time.
- **Missed words** list: each shows the French word, its translation, and the answer the player gave. Tapping a row plays the audio.
- Buttons: **Play again** (same settings), **Study missed words** (starts a normal study session containing just those words), **Back to Speed Round setup**, **Home**.

## Interaction with study progress (keep it light)
- **Known words** are never shown.
- A word answered **wrong** is added to the "Missed words" pool, and if it is currently Mastered (box ≥ 4) it drops to box 2 and is due today. If it is New it is unchanged.
- A word answered **correctly** changes nothing in the schedule. Speed Round is not proof of mastery.
- Words leave the "Missed words" pool when answered correctly in a later Speed Round or when rated Easy in a normal study session.
- Rationale: speed gameplay must not quietly inflate or distort the spaced-repetition schedule.

## Data model additions (IndexedDB)
```ts
speed: {
  best: Record<`${'clock'|'death'}:${'fr'|'en'|'mix'}`, { score: number; date: number }>;
  missed: number[];            // word ids
  history: Array<{ date: number; mode: string; dir: string; score: number; correct: number; total: number }>; // keep last 50
  prefs: { sound: boolean; haptics: boolean; mode: string; dir: string; pool: string };
}
```
Include `speed` in Export/Import (validate on import) and in "Reset everything". "Reset study progress" leaves `speed` alone.

## Home screen additions
- Speed Round card showing: "Best: 2,450 (Beat the Clock)" or "Not played yet".
- Optional small line under it: "12 missed words ready to practise" when the Missed pool is non-empty, tapping it opens setup with the "Missed words" pool preselected.

## Tests
**Unit (vitest)**
1. Distractor generation: always 4 unique options, one correct, no shared gloss with the correct answer, topic-first preference, and a deterministic result with a seeded RNG, including pools with small topics.
2. Scoring: multiplier thresholds, speed bonus window, and the wrong-answer penalty.
3. Beat the Clock clock maths: +1s bonus, 90s cap, −3s penalty, and ending at ≤ 0.
4. Sudden Death: the per-card limit shrinks 0.1s per correct answer and floors at 2.5s; 3 lives end the game.
5. Pause: paused time never reduces the clock.
6. Known words are never produced, and a Missed-pool word that is later marked Known is excluded.

**E2E (Playwright, iPhone 13 viewport, offline context)**
1. Play a full Beat the Clock round with the network offline. The round finishes, the score saves, and the best-score card on Home updates after reload.
2. Wrong answers show the correct option highlighted and appear in the Missed list on the results screen.
3. Backgrounding the page pauses the game (simulate with `visibilitychange`).
4. Export → Reset everything → Import restores best scores and the Missed pool.
5. Screenshots of the setup, in-game, and results screens in light and dark at 390×844.

## Build order
1. `questions.ts` and `scoring.ts` with unit tests (no UI).
2. The game engine as a small state machine (idle → countdown → playing → paused → finished) with an injectable clock for tests.
3. The setup and in-game UI.
4. The results screen and the Missed pool.
5. Sound and haptics, then polish.

Commit after each step.

## STOP and ask the owner before
- Any online leaderboard, friends, multiplayer or daily-challenge server (needs a backend).
- Streak reminders, push notifications, or anything that sends data off the device.
- Adding XP, levels, achievements, coins or an in-app store. This is a design decision for the owner.
- Changing the rules, scoring numbers or time limits above, other than to fix a bug.

## Ideas for later (do NOT build now)
Daily streak calendar, badges ("10 in a row"), a "Boss round" with the hardest words, a head-to-head mode with a friend on one phone, and category-specific high scores.
