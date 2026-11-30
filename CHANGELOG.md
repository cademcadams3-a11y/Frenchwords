# Changelog

## Phase 2: "I already know this"

- New per-word **Known** state, stored separately from study progress (`state.k`). Known words are left out of every session, in both Smart and Shuffle mode. If every word in the chosen topics is Known, Start says so instead of opening an empty session.
- **Study:** a "✓ I know this — don't show again" text button sits under the answer row and works on both sides of the card (the K key works too). A 5-second **Undo** toast brings the card straight back, even from the completion screen. The summary line adds "N marked known".
- **Quick Sort** (Home → "Sort words I already know"): pick a topic, then go through its new words one at a time, French side only. Swipe right or tap "Know it" to mark a word Known; swipe left or tap "Learn it" to leave it New. Arrow keys work too. It has a progress bar and an undo button, and tapping the card plays the word. Topic chips show how many words are left. "Learn it" isn't saved, so those words come back the next time you sort that topic.
- **Word list:** each row has a Known toggle (an outline chip), and there's a filter for All / New / Learning / Mastered / Known.
- **Home:** Known is a 4th stat and has its own grey (`--muted`) segment in the progress bar. Topic chips count mastered + known.
- **Reset** opens a dialog with "Reset study progress" (keeps Known) and "Reset everything". Cancel has focus when it opens.
- **Fix (also in the reference):** after the first flip, WebKit/Safari stopped hiding the card face pointing away, so every later card showed its back face mirrored. Each card now also hides its turned-away face with `visibility`, swapping faces at the midpoint of the flip. The screenshot test applies the same fix to the reference, so it compares the design rather than the bug.
- Tests: 50 unit tests (Known exclusion in every mode, counts, validating stored data). 22 Playwright tests, including acceptance check 3: mark 5 words Known in Quick Sort, then run sessions in all 6 order × direction combinations and confirm none of them appears. The card front and back still match the reference pixel for pixel. Home differs by design, and screenshots of the new screens are written for review.

## Phase 1: port with parity

- Vite + TypeScript project, no UI framework. The markup and CSS are lifted verbatim from `reference-design.html`.
- `src/data/words.json` is copied unchanged from the handoff.
- `src/srs.ts` holds the scheduling logic as pure functions (rate, session building, "Again" re-queue, counts). It is ported rule for rule and unit-tested.
- Screens: Home, Study and Word list, with the same behaviour as the reference (keys, Again re-queue, completion summary, accent-insensitive search, tap to hear).
- Progress and session options are stored in IndexedDB through `idb-keyval`, not localStorage. If storage is blocked, the app runs from memory and shows a warning. Migrating from the old `fr1000.v1` key is planned for Phase 3.
- Topic selections are stored as `topicId`s instead of topic names.
- Wording change: the storage warning no longer tells you to "open the file in Chrome or Safari", because the app isn't a file any more.
- Added `@types/node` (dev only) so the Playwright test files typecheck.
- `@playwright/test` is pinned to 1.58.2. Newer releases don't support the WebKit build available on macOS 14 (they fail with "Unknown setting: PushAPIEnabled"). Unpin it once this Mac is on macOS 15 or later.
- Tests: Vitest for `srs.ts`. Playwright on an iPhone 13 profile for the study flow, plus screenshot comparison against the reference at 390×844 in light and dark mode. The comparison sheets are written to `screenshots/`.
