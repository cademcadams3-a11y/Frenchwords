# Changelog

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
