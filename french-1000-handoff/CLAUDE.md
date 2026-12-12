# French 1000 — Project Brief for Claude Code

## What we're building
A phone-first flashcard app for learning the 1,000 most useful French words. It must work **100% offline** once installed, and it must let the learner **mark words they already know so those words never come up again**.

A working prototype exists: `reference-design.html` (one self-contained file). It is the **source of truth for the look, feel, and study flow**. Port it faithfully into a proper project, then add the features below. Do not redesign it.

The word data lives in `words.json` (1,000 entries). Treat it as read-only content.

## Why the prototype isn't enough
On iPhone, opening an `.html` file from the Files app shows a Quick Look preview that **does not run JavaScript**, so the prototype is dead offline on a phone. The fix is an installable **Progressive Web App (PWA)**: load it once over HTTPS, then "Add to Home Screen". From then on a service worker serves everything offline. The code should also be structured so it can be wrapped later with **Capacitor** for the App Store and Play Store. Do not add Capacitor yet.

---

## Stack (decided)
- **Vite + TypeScript**, no UI framework (plain DOM, like the prototype). Keep dependencies minimal.
- **vite-plugin-pwa** (Workbox) for the service worker and manifest. Precache *everything*: HTML, JS, CSS, `words.json`, icons. No runtime network calls at all.
- **IndexedDB** (via `idb-keyval` or a tiny wrapper) for progress. Do not use localStorage for progress. Keep the current localStorage key `fr1000.v1` read-only, as a one-time migration source.
- **Playwright** for end-to-end tests, including an offline test.
- No backend, no accounts, no analytics, no ads, no external fonts or CDNs.

## Suggested structure
```
src/
  main.ts            // boot, routing between screens
  data/words.json    // copied from ./words.json
  srs.ts             // scheduling logic (pure, unit-tested)
  store.ts           // IndexedDB persistence + export/import
  screens/home.ts  study.ts  list.ts  sort.ts  settings.ts
  speech.ts          // Web Speech API wrapper
  styles.css         // design tokens + components ported from reference
public/ icons, manifest assets
tests/ (vitest for srs.ts, playwright for e2e)
```

---

## Design: keep it exactly
Lift the CSS from `reference-design.html` almost verbatim. Key rules:

**Tokens (light / dark via `prefers-color-scheme`)**
| token | light | dark |
|---|---|---|
| --bg | #f6f3ee | #14161c |
| --card | #fffdf9 | #1e2129 |
| --ink | #1f2430 | #eef0f4 |
| --muted | #6b7280 | #9aa1ad |
| --line | #e5ded3 | #2c303a |
| --accent (navy) | #1d3557 | #8fb3e0 |
| --accent2 (red) | #e63946 | #ff6b78 |
| --good (teal) | #2a9d8f | #4cc3b3 |
| --warn (amber) | #e9a23b | #f0b65a |
| --m masculine | #2f6fb3 | #7fb2ec |
| --f feminine | #c2416b | #f08aab |

**Look and feel**
- System font stack. Warm off-white background. Rounded cards (radius 18–22px), soft shadow, 1px `--line` borders.
- Max content width 560px, centred, 16px padding, with safe-area insets respected.
- Header: "French **1000**", with "1000" in `--accent2`.
- Segmented controls (pill track in `--line` with a raised active segment) for Direction, Cards per session and Card order.
- Topic chips: rounded pills showing `mastered/total`; selected = filled `--accent`.
- Study card: 3D flip (`rotateY`, 0.45s, `cubic-bezier(.3,.7,.2,1)`). The front shows the topic tag top-left, the level top-right and the word centred; the back shows the answer, the original word muted beneath it, and a "🔊 Listen" pill.
- Nouns are coloured by gender (blue m / pink f) wherever the French word appears, with the legend "blue = masculine · pink = feminine" under the card.
- Three answer buttons in a row: **Again** (red), **Hard** (amber), **Easy** (teal), each with a small subtitle. They are hidden until the card is flipped.
- Thin progress bar in the study top bar, with an ✕ to quit and an "x/y" count.
- Keep the copy tone: short, friendly, no jargon.

Anything new (the Known state, Quick Sort, Settings) must reuse these same components and tokens. A new grey/slate "Known" colour is fine: use `--muted` for the dot and add an outline-style chip.

---

## Features

### Phase 1: Port with parity
Reproduce everything in the reference:
- **Home:** New / Learning / Mastered stats, stacked progress bar, "N cards due" line, session options, topic chips with select all / clear all, Start, Reset progress (with confirm).
- **Study:** tap or Space to flip; keys 1/2/3 rate the card; "Again" re-inserts the card about 3 positions later in the same session; there's a completion screen with a summary.
- **Word list:** grouped by topic, accent-insensitive search across French and English, a progress dot per word, tap to hear it.
- **Speech:** `speechSynthesis` with an `fr-FR` voice at rate 0.9. Strip `(m)`, `(f)` and `...` before speaking. If no French voice is installed, fail silently.

**Scheduling (port exactly, then unit-test):**
- Box 0 = new. Interval in days by box: `[0, 0, 1, 3, 7, 16, 35]`.
- Mastered means box ≥ 4.
- Again → box 1, due now.
- Hard → stays at its level (minimum 1). A card at box 1 goes to box 2.
- Easy → box +1. A new card goes straight to box 3. Maximum box is 6.
- Due date = now + interval − 1 hour.
- **Smart session:** due cards first (lowest box first), then new cards in `words.json` order, then the least-known cards as filler. Shuffle the final set.
- **Shuffle all:** a random sample from the selected topics.

### Phase 2: "I already know this" (the main new feature)
- A new per-word state, **Known**. Known words are **excluded from every session**, regardless of mode. This is separate from Mastered: Mastered words are still reviewed occasionally, Known words never come up.
- **During study:** add a 4th, smaller, secondary action, "✓ I know this — don't show again". Put it as a text button under the answer row, visible on *both* sides of the card, so you can skip without flipping. Show an **Undo** toast for 5 seconds.
- **Quick Sort screen** (new, linked from Home as "Sort words I already know"): cards are shown one at a time, French side only. Swipe right or tap "Know it" to mark Known; swipe left or tap "Learn it" to leave it as New. It works per topic, has a progress bar, and has undo for the last action. This is how a learner clears out the words they already know in a few minutes.
- **Word list:** each row gets a toggle to mark or unmark Known. Add a filter: All / New / Learning / Mastered / Known.
- **Home:** add "Known" as a 4th stat, and give it its own segment in the progress bar. Topic chips show `(mastered+known)/total`.
- Reset progress offers two options: "Reset study progress" (keeps Known) and "Reset everything".

### Phase 3: Offline and installable
- A PWA manifest with name "French 1000", short_name "French 1000", `display: standalone`, theme `#1d3557`, background `#f6f3ee`, and icons at 192, 512 and maskable sizes. The icons are a simple navy rounded square with "FR" and a red "1000", generated as SVG then rasterised.
- The service worker precaches everything; the app must make **zero** network requests after install.
- **Install help screen:** detect iOS Safari and show the "Share → Add to Home Screen" steps; on Android/Chrome use the `beforeinstallprompt` button. Hide it when already running standalone.
- **Progress backup:** Settings has "Export progress" (downloads a `.json` file) and "Import progress" (with validation and a confirm before overwriting). This matters because the user's data lives only on one device.
- Call `navigator.storage.persist()` on first run.
- Migrate from the old localStorage `fr1000.v1` if it's present.

### Phase 4: Polish (only after 1–3 pass)
- A Settings screen: auto-play audio on reveal (off by default), daily new-card limit (default 20), and a theme override (system / light / dark).
- Accessibility: buttons have labels, focus states are visible, `prefers-reduced-motion` disables the flip animation, and touch targets are at least 44px.
- Cap per-session "Again" re-queues so a session always finishes.


### Phase 5: Speed Round (gamified mode)
Full spec in `SPEED_ROUND.md`. Build it only after Phases 1–3 pass. It adds a timed multiple-choice game ("Beat the Clock" and "Sudden Death"), scoring with streak multipliers, local high scores, and a "Missed words" pool. It must follow the same design tokens, work fully offline, and never send data off the device.

---

## Acceptance checks (must pass before calling a phase done)
1. `npm run build && npm run preview`. In Playwright with an iPhone 13 viewport: load the app, then set the context **offline**, reload, and complete a 10-card session. No network requests may fail.
2. Unit tests cover every rating transition in `srs.ts`, plus session building (due-first ordering, Known exclusion, the filler case).
3. Mark 5 words Known in Quick Sort, start sessions in all modes, and check that none of the 5 ever appears. Undo works.
4. Export, Reset everything, then Import restores identical state.
5. Lighthouse PWA "installable" passes, and the precache includes `words.json`.
6. Take side-by-side screenshots of Home, the card front and the card back against `reference-design.html` at 390×844 in light and dark mode. They should look the same.

## Working rules
- Commit after each phase with a clear message. Keep a short `CHANGELOG.md`.
- Don't edit word content in `words.json`. If you spot an error, list it in `CONTENT_ISSUES.md` instead.
- Don't add libraries beyond those named here without a strong reason. Write it in the changelog if you do.

## STOP and ask the owner before
These are the owner's decisions. Pause and summarise the options instead of choosing:
- **Hosting/deployment** of the PWA (e.g. GitHub Pages, Netlify, Cloudflare Pages), domain names.
- **Any backend**, user accounts, cloud sync, or login.
- **App Store / Play Store** work: adding Capacitor, bundle IDs, signing, developer accounts, store listings.
- Payments, ads, analytics, crash reporting, or anything that sends data off the device.
- Changing the word list source, adding more words, or adding example sentences or audio files.
- Any change to the visual design beyond what's specified here.
