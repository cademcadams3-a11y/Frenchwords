# Changelog

## Phase 3: offline and installable

- **Hosting:** GitHub Pages from the public repo `cademcadams3-a11y/Frenchwords`, at https://cademcadams3-a11y.github.io/Frenchwords/. `npm run deploy` runs the unit tests, builds, and pushes `dist/` to the `gh-pages` branch.
- **PWA** via `vite-plugin-pwa` (Workbox, `generateSW`). Manifest: "French 1000", standalone, portrait, theme `#1d3557`, background `#f6f3ee`, icons at 192, 512 and 512 maskable, plus a 180px Apple touch icon.
- **Icons:** a navy rounded square with "FR" and a red "1000". `scripts/make-icons.mjs` writes the SVGs and rasterises them with Playwright's WebKit, so no image library was added. The PNGs are committed.
- **Precache everything:** HTML, JS, CSS, `words.json`, icons and the manifest. There is no runtime caching and no network fallback. The service worker takes control on the first visit (`clientsClaim`), so the app is offline-ready straight away. New versions install in the background and take over on the next launch.
- `words.json` now ships as its own file and is loaded once at boot, instead of being bundled into the JS. That way the service worker precaches the word list itself. The content is unchanged.
- **Install help** (Home → "Install app", also in Settings): on iPhone/iPad it shows the Share → Add to Home Screen steps. On Android/Chrome it uses the browser's install prompt. Elsewhere it gives a short hint. All install links are hidden when the app is already running from the Home Screen.
- **Settings & backup** (new screen, from Home): "Export progress" downloads `french-1000-progress-YYYY-MM-DD.json`. On phones it opens the share sheet instead, so you can "Save to Files". "Import progress" checks the file first, rejecting anything that isn't a French 1000 backup, is from a newer version, or has malformed or unknown entries. It then shows what the backup holds next to what's on the device, and asks before replacing anything.
- `navigator.storage.persist()` is requested on launch, so the browser is less likely to clear progress when storage runs low.
- **Migration:** if there's no saved progress yet but the prototype's localStorage `fr1000.v1` exists, it is imported once. The prototype's 0-based word index becomes the `words.json` id (index + 1; checked against all 1,000 words), and topic names become topic ids. The old key is only read, never changed.
- Tests: 63 unit tests (backup round trip and every rejection case, migration). 31 Playwright tests, including:
  - Acceptance check 1: load once, shut the server down, reload, finish a 10-card session. Every response must come from the service worker, with no failures. I confirmed the test fails when service workers are blocked. Playwright's `setOffline()` isn't used, because in WebKit it also blocks the service worker's cache reads, which a real phone doesn't do.
  - Acceptance check 4: Export, Reset everything, Import. The stored state is compared byte for byte before and after.
  - Acceptance check 5: Lighthouse 12+ no longer has a PWA category, so the test asks Google Chrome directly (`Page.getInstallabilityErrors`, the check Lighthouse's installable audit used). It reports no errors. A separate test confirms `words.json` and every built file are in the precache.
  - Migration, install help (iOS, Android prompt, hidden when standalone), and import errors.
- Added `vite-plugin-pwa` (dev only), which the brief names. `npm audit` reports 4 moderate advisories in `glob`/`minimatch`, pulled in by `workbox-build`. They only run at build time on this Mac and are not shipped in the app. The only "fix" npm offers is downgrading the plugin to 1.1.0, so I left it.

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
