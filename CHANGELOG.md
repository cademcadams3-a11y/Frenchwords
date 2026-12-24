# Changelog

## Flashcard app: topic chips have full-size tap areas

- Rows of topic chips (Home, Quick Sort and Speed Round) are 2px further apart (8 → 10px). Before, each chip's invisible 44px tap area overlapped the next row's by under a pixel, so a tap at the very bottom edge of a chip could pick the chip below. This fixes the last failing end-to-end test ("touch targets are at least 44×44px").

## French 1000 Speed: sign in, back up and sync (Supabase)

Step 2 of `docs/BACKEND_PLAN.md`. Optional: the game works exactly as before for a player who never signs in, and then nothing is sent anywhere.

- **New library: `@supabase/supabase-js`** (2.121.0). It's Supabase's official client for sign-in and the database. It sits in its own file, loaded only once a player signs in (or is signed in), and is precached so it works offline.
- **Sign in:** a "Back up" button on the welcome screen opens a sheet. The player types an email and gets a code by email to type in. It's a code, not a link, because a link in an email opens Safari instead of the Home Screen app. No password.
- **For now, sign-in goes through a key.** Supabase's built-in email sends a link, and its template can't show a code without a custom email service (SMTP). On iPhone, pressing and holding that link previews it, which uses it up, so pasting the link didn't work. Instead: the player taps the link; it opens the game page in Safari, which shows a sign-in key ("F1000-…") with a Copy button; the player pastes it into the Home Screen game. The Safari page never uses the key itself unless the player taps "sign in here". A used or expired link gets a page that says so. Sign-in failures send a short log to Sentry (the kind of error only, never the email or key). This is a stopgap for testing; real players need an email service, which is the owner's decision.
- **Every game is saved on the phone first** (score, words said, best streak, average time, power-ups, missed words), then sent to the account when the phone is online and signed in. Games wait in an outbox while offline; a failed send just tries again later.
- **Sync:** signing in on a new phone brings back every game and the best score. The missed-words list is combined across phones, and a word said right on one phone leaves the list on the others too.
- **Database:** `supabase/migrations/20261221000000_speed_game.sql` creates `game_results` and `speed_state`. Row-level security lets each player read and add only their own rows; games can't be edited or deleted from the app. Checked against the real database with two test players in a transaction that was rolled back.
- **What's sent:** only those game results and the player's email (for sign-in). Never audio or transcripts.
- The project's URL and publishable key are in `.env`. Both are public by design.
- Signing out works offline and keeps the games on the phone. Games then go to the next account that signs in on that phone.
- A best score from before this version stays on the phone but doesn't sync, because it wasn't saved as a game.
- **Delete my account:** in the account sheet, with a confirm step. It deletes the account, every game saved in it and its sessions on every device (database function `delete_my_account`, migration `20261224000000_delete_my_account.sql`; only the signed-in player can call it). Games already on the phone stay there and aren't sent again. Needs a connection.
- Tests: 11 unit tests for merging and sync (outbox, two phones, offline, failures, sign-out), and a browser test of the sign-in sheet against a fake Supabase.

## French 1000 Speed: crash reports with Sentry

The owner chose crash reports and analytics as part of the backend (see `docs/BACKEND_PLAN.md`) and set up Sentry through its agent handoff. This is the first thing in the project that sends data off the device. It covers only the Speed game; the flashcard app still sends nothing.

- **New library: `@sentry/browser`** (11.29.0). It's Sentry's official SDK, needed to capture and send crash reports.
- **Project:** `french1000-speed` in the owner's Sentry organization. The DSN is in `.env` as `VITE_SENTRY_DSN`. A DSN is public by design: it can only send events.
- **What's sent:** errors with stack traces and a few short app logs ("Voice failed to load", "Microphone unavailable").
- **What isn't sent:** audio, transcripts (console lines are left out of reports), words, scores, IP addresses, cookies or URL details.
- **Owner's choices:** no tracing, no Session Replay.
- **Offline:** errors made offline wait in IndexedDB and are sent once the phone is back online.
- **Release:** set to `french1000-speed@<git commit>`.
- **Only from the live site:** nothing is sent from localhost builds or tests, so the offline tests still see no outside requests.
- **Checked:** a test error from the built game reached Sentry (issue FRENCH1000-SPEED-1) with no IP stored.
- **Readable stack traces:**
  - The build makes hidden source maps (`build.sourcemap: 'hidden'`).
  - `npm run deploy` uploads them to Sentry with the Sentry CLI, under release `french1000-speed@<commit>`, then deletes every `.map` file before publishing.
  - If the CLI isn't installed or signed in, the deploy still runs and warns that traces will be minified.

## French 1000 Speed: a voice-only game (second app concept)

The owner asked for a much simpler, gamified second app to test: speed-round practice only, no normal study. It lives at `speed/` on the same site, beside the flashcard app, which is unchanged. The design was approved on the design canvas first.

- **One fixed game, no options:**
  - All 1,000 words, all topics, English → French.
  - The welcome screen shows the stick-figure runner and the three power-ups. One tap anywhere starts a 3-2-1 countdown, then the game.
- **Always-on microphone:**
  - The mic opens on that tap and stays on for the whole game (`src/voice/mic.ts`). Each thing you say is checked by the same offline Whisper voice check as the main app.
  - A word only moves on when it's said right. Noise or silence isn't counted as a miss. The mic is released when the game ends or the app goes to the background (the game pauses; tap to carry on).
- **Rules** (`src/game/rules.ts`, unit-tested):
  - **Clock:** 60 s, +1 s per right answer (up to 90 s).
  - **Points:** 100 a word, +50 for starting to speak within 2 s.
  - **Streak multiplier:** ×2 from 3 in a row, ×3 from 8.
  - **Tries:** 3 a word. After the 3rd miss the answer is shown, and you say it to move on, for no points.
- **Power-ups, shown on the runner:**
  - **Streak Flame** (5 in a row): double points for the next 5 words. Animated fire on the head, fists and feet, which shrinks as the words run out.
  - **Time Freeze** (10 in a row): the clock stops for 5 s. The runner shivers in an ice block, and snow falls.
  - **Shield** (3 fast answers in a row): the next miss doesn't break the streak. The runner gets a teal bubble that cracks and pops when it saves you.
  - With reduced motion turned on, the effects stay but don't move.
- **Results:** score with "new best", words said, best streak, average answer time, power-ups earned, and the words to practise. Missed words come back within the first ten words of the next game.
- **Saving:** the best score and missed words are kept on the device (IndexedDB `french1000-speed`), separate from flashcard progress.
- **Offline:** the site's one service worker covers both apps. The game page registers it itself and has its own home-screen manifest ("FR Speed"). The voice model is shared with the main app, so it downloads only once.
- **Fonts:** the design canvas used Space Grotesk. The app uses the system's rounded font instead, so nothing is downloaded.
- **Build:** Vite now builds two pages (`index.html`, `speed/index.html`). `setVoiceBase()` lets a page in a subfolder load the voice from the site root.
- **Tests:**
  - `tests/unit/game-rules.test.ts` covers the rules.
  - `tests/e2e/game.chrome.ts` plays the game with a recorded French voice as the microphone: right answers score and build a streak, a wrong word is a miss with the answer shown after 3, and the game works offline with no requests off the site.

## Voice answers in the app (Whisper)

The owner found the Whisper test copy better than the Vosk one and asked to make it the real app. On English → French cards, tap 🎤 "Say it in French" (or press **V**) and say the word. If it's right, the card flips, counts as **Easy** and moves on. If not, it shows what it heard and you can try again or tap to reveal.

- **On by default (owner's choice):** the speech model (~77 MB) downloads once in the background when the app opens online. Settings → "Answer by voice" turns it off. The download only starts when it needs no failing request: online, or offline with the model already stored. If voice isn't ready, the 🎤 pill offers a retry.
- **Engine:** Whisper with the short window and the expected-word check, as described under the Whisper prototype below. Everything is served from the app's own site, and no audio leaves the phone.
- **Build:** `npm run build` now runs `scripts/fetch-whisper-model.sh` first. It downloads the model once (pinned revision), edits the encoder for the short window (needs Python 3), and copies in the ONNX runtime. The main app's service worker precaches the runtime (~14 MB), so its cache limit is now 16 MB.
- **Vosk archived (owner's request):** the Vosk engine, the `vosk-browser` library and both test copies are removed. The code as it was is kept on the branch `archive/vosk-voice-test`. The site's `voice-test/` and `voice-test/whisper/` now serve only a clean-up service worker (`scripts/retired-sw.js`). On a phone that opened a test copy, it deletes what that copy stored (including its 77 MB model), unregisters itself and sends the page to the app.
- **Tests:**
  - The offline acceptance test waits for the voice download before going offline, as a learner would after installing.
  - The backup test waits for the app to start after its reload; it was reading the screen too early under load.
  - The voice end-to-end test now runs on the main build and uses "la voiture" for *car*. With the synthetic voice, "chaise" sits right on the acceptance line, so it passes or fails depending on where the recording starts.
  - Results in Chromium with the iPhone 13 screen (WebKit isn't available in the cloud machine used): 50 of 51 pass. The exception is the touch-target test, which fails the same way on the previous `main` in Chromium.

## Prototype: Whisper engine for voice answers (became the app's voice answers, above)

The owner found the Vosk test copy inaccurate on iPhone and chose to try OpenAI's Whisper, offline, as a second test copy to compare. It is published at `voice-test/whisper/`, beside the Vosk copy at `voice-test/`, and each copy has its own progress database.

- **Engine:** Whisper "base" (MIT licence), converted to ONNX by Hugging Face (`onnx-community/whisper-base`, 8-bit, ~77 MB). It runs on the ONNX runtime's CPU WebAssembly (~14 MB), loaded by the new library **@huggingface/transformers 4.3.2** (Apache-2.0). Reason for the new library: it is the standard way to run Whisper in a browser, and the owner asked to try Whisper. Only the Whisper build includes it, so the live app is unchanged.
- **Checking the expected word, not just transcribing** (`src/voice/whisper-check.ts`): Whisper's own guess is poor for short single words (*chaise* → "Shaz", *pomme* → "Bum!"). So the app also asks Whisper how likely the expected word is for this audio. It compares that with Whisper's own guess and with 6 similar-sounding words from the list (`rivalsFor` in `match.ts`). The word is accepted when all three hold:
  - it scores within 5.5 of the first guess (5.2 with the short window, below);
  - it is within 3 of the best rival (1 with the short window);
  - it scores no lower than −12.

  On a French synthetic voice, Whisper's first guess got 4 of 7 test words right. The check accepted all 7 and rejected every wrong word tried, including near misses like *chat* for *chien*. These thresholds come from a small synthetic test, so they will need tuning on a real voice.
- **Speed (owner: "too slow"):** a check takes about 0.5 s in this cloud machine's single-threaded browser, down from 13 s in the first version. Three changes did it:
  - **Short audio window:** Whisper normally analyses a fixed 30 s window, even for a 1 s answer, and the stock model can't take less. `scripts/whisper-short-window.py` edits the model's encoder so it accepts the recording plus 0.5 s (at least 3 s), the same idea as whisper.cpp's `audio_ctx`. This made the encoder 12× faster (917 → 74 ms in Node), and the sound analysis and decoder got cheaper too. The fetch script applies the edit automatically (Python 3; the `onnx` package goes into `voice-assets/.venv`). The edited model is served from its own folder (`models/local/whisper-base-short/`), so phones that cached the stock model download the new one.
  - **Shared start:** the decoder is driven directly. Its costly look at the audio happens once per answer and is reused for the first guess and every word scored, and all the scores come from one batched run.
  - **Background thread:** the model runs in a Web Worker (`whisper.worker.ts`), so the screen stays responsive.

  With the short window, Whisper's first guess tends to loop ("maison maison maison…"), so it is cut off at the first repeat. Scores also separate more cleanly, so the thresholds for this mode are tighter: within 5.2 of the first guess, and within 1 of the best rival. The timing on an iPhone is still unmeasured.
- **How it listens:** Whisper doesn't stream, so the app records from the first sound until about 0.7 s of quiet (5 s at most), shows "Checking…", then decides. The phone's noise suppression is off in this copy, because it clips the edges of short words. Known Whisper "hallucinations" in silence, such as subtitle credits, count as nothing heard. The browser console logs each check's scores (`[voice]`), for tuning.
- **Matching the first guess** (`matchesLoose` in `match.ts`, unit-tested): if Whisper's own guess already sounds like the answer, scoring is skipped. Punctuation and capitals are ignored, digits count as numbers ("2" = deux), and "c'est", "euh" or "je crois" around the word are fine. Words that sound the same count (parler / parlé / parlez, ami / amis), and long words may be one letter off.
- **Offline and private:** the model and runtime are served from the app's own site, and Hugging Face is never contacted (`allowRemoteModels = false`). The runtime is precached, with a 16 MB cache limit for this copy. The model downloads on first use and is kept in the browser cache. Audio never leaves the device.
- **Model files are not in git:** `sh scripts/fetch-whisper-model.sh` downloads them, pinned to a fixed revision, into `voice-assets/whisper/` (gitignored). Only `VITE_VARIANT=whispertest` builds include them. `scripts/deploy-voice-test.sh` now publishes both test copies.
- **Tests:** unit tests for the looser matcher, rivals, spellings and audio helpers (140 unit tests in all). A Chromium end-to-end test (`tests/e2e/whisper.chrome.ts`) feeds a French synthetic voice (Piper) in as the microphone. It checks that "chaise" for *chair* passes and "maison" doesn't, with the server switched off after the first load.

## Prototype: answer by voice with Vosk (archived on branch `archive/vosk-voice-test`)

A trial of answering English → French cards by speaking, fully offline, for the owner to judge on a phone. It isn't merged into `main` or published.

- **How it works:** turn on Settings → "Answer by voice". On English → French cards a 🎤 "Say it in French" pill appears under the word (the key **V** works too). Say the French word. If it matches, the card flips with "✓ You said …" and after a moment counts as **Easy** and moves on. If it doesn't match, it shows what it heard and the card stays, so you can try again or tap to reveal as usual. French → English cards are unchanged.
- **Matching** (`src/voice/match.ts`, unit-tested): the article is optional, and accents and case are ignored. Any listed alternative counts (désolé / désolée, le / la collègue, "il faut" for falloir, "ne pas" for ne ... pas). The whole thing you say must be the answer, so another word or a lone "la" never counts.
- **Engine** (`src/voice/listen.ts`): Vosk speech recognition running inside the app (new library **vosk-browser 0.0.8**, Apache-2.0, ~6 MB including its WebAssembly). It uses the small French model `vosk-model-small-fr-0.22` (Apache-2.0, 40 MB). The recogniser may only choose among the app's 1,000 words and their forms, which keeps it accurate. All 1,000 answers are in the model's vocabulary.
- **Offline and private:** the engine is precached with the app, so the service worker cache limit was raised to 8 MB. The model is downloaded once from the app's own site when voice is turned on, then kept in IndexedDB, and recognition works with no connection after that. Audio never leaves the device, and no third-party servers are involved.
- **The model file is not in git:** run `sh scripts/fetch-voice-model.sh` before building. It downloads the model from alphacephei.com, checks its SHA-256 and repacks it into `public/voice/`, which is gitignored.
- **Tests:** unit tests for the matcher. Two Chrome tests with real recognition: macOS's French voice says the word into a WAV file that Chrome uses as its microphone. One checks that saying "la chaise" for *chair* works with the server switched off; the other checks that saying "la table" is rejected. An informal check with the same synthetic voice recognised 24 of 25 random words (it heard *dans* as *dent*), about 1–2 s per answer.
- **Not checked yet:** a real voice, an iPhone, or a noisy room. Safari on iPhone needs HTTPS for the microphone, so trying it on a phone means publishing the branch somewhere.
- Also fixed a timing fault in the touch-target test: it now waits for the card flip to finish.

## Phase 5: Speed Round

Built from the owner's `SPEED_ROUND.md`, which is now in the project root next to the updated `CLAUDE.md`.

- **Home:** a "⚡ Speed Round" card between the stats and the session options. It shows the best score for the chosen mode ("Best: 2,450 (Beat the Clock)" or "Not played yet"). Under it, "N missed words ready to practise" opens setup with the Missed pool chosen.
- **Setup:** Mode (Beat the Clock / Sudden Death), Direction, Word pool (Learning + Mastered / Everything not Known / Missed words), the same topic chips as Home with the selection shared, Start, and sound and vibration toggles. All choices are remembered. Known words are always left out. A note shows how many words are in the pool. "Learning + Mastered" with fewer than 20 words falls back to "Everything not Known".
- **Missed words pool (owner's decision, changing the spec):** it plays just your missed words however few there are, repeating them until the round ends, so "12 missed words ready to practise" really drills those 12. Only an empty Missed pool (in the chosen topics) falls back to "Everything not Known".
- **Game:** 4-choice cards, with keys 1–4 also answering. Scoring, the multiplier, the speed bonus, the clock rules (+1s, −3s, 90s cap) and Sudden Death (3 lives, 6.0s per card shrinking 0.1s per correct answer to 2.5s) follow the spec exactly. The timer bar turns from teal to amber to red and pulses near the end. A right answer flashes green with ✓ and the points float up. A wrong answer flashes red with ✗, highlights the right one for 700ms, and costs time or a life. The game pauses on ✕ or when the app goes to the background, and paused time never counts.
- **Questions** (`src/speed/questions.ts`): distractors come from the same topic and form first, then the same topic, then the same form, then anywhere. No distractor shares a translation with the answer or with another distractor, including whole-word overlaps like "to leave" and "to leave early". For English → French, distractors match the article type (le / la / l' / verb / adjective). Options are never truncated. A unit test checks all 1,000 words in both directions.
- **Results:** final score, "🏆 New best!" per mode + direction, then Correct / Accuracy / Best streak / Average time. The Missed list shows each word, its translation and what you chose, or "Time ran out", and tapping a row plays the word. Buttons: Play again, Study missed words (a normal study session of those words), Speed Round setup, Home.
- **Study progress:** a wrong answer adds the word to the Missed pool, and a Mastered word drops to box 2, due now. A right answer changes nothing in the schedule. A word leaves the Missed pool when answered right in a later round or rated Easy in study.
- **Sound** is synthesised with Web Audio, with no audio files, and is on by default. The audio only starts after you tap Start. **Vibration** uses `navigator.vibrate`, which iPhones don't support, so there it does nothing. If auto-play is on in Settings, the French word is spoken after a right answer.
- **Data:** best scores, the Missed pool, the last 50 rounds and the setup choices are stored in IndexedDB. They are included in Export/Import and checked on import. "Reset everything" clears scores, history and Missed words but keeps the setup choices; "Reset study progress" leaves Speed Round alone.
- **Engine** (`src/speed/engine.ts`): a state machine (idle → countdown → question ⇄ reveal → finished, plus paused) with an injectable clock, timed with `performance.now()`.
- **Decisions where the spec was open:**
  - **Multiplier:** the multiplier shown is the one the next right answer earns, so ×2 starts on the 4th right answer in a row.
  - **Feedback time:** the clock and the card timer stop during the 700ms reveal and the short ✓ flash, so a wrong answer costs exactly 3s.
  - **Distractors** may be any word you don't know yet, not only words from the round's pool, so small pools still get same-topic options.
  - **Sudden Death bar:** it pulses once it turns red, under 25% of the card's time.
  - **Missed words:** a word you got wrong is only cleared by a right answer in a *later* round, not later in the same round.
- **Tests:** 117 unit tests (questions, scoring, engine, Speed Round data). 51 Playwright tests, including:
  - a full Beat the Clock round offline, with the best score shown on Home after a reload;
  - the wrong-answer highlight and the Missed list;
  - pausing when the app goes to the background;
  - Export → Reset everything → Import restoring best scores and the Missed pool;
  - Study missed words, keys 1–4, and Known words never appearing;
  - screenshots of every Speed Round screen in light and dark mode.

## Phase 4: polish

- **Settings → Study**, using the same segmented controls as Home:
  - **Play the French word aloud automatically:** Off (default) / On. When it's on, the French word is spoken as soon as it appears: on the front for French → English, and on reveal for English → French.
  - **New words per day:** 10 / 20 (default) / 30 / 50 / No limit. A word counts once, the first time you rate it, and the count resets at local midnight. The limit applies to Smart review. Reviews are never limited, and neither is Shuffle all, which is for browsing. Once today's new words are done, Smart review still offers practice on words you've already started, as the reference does when nothing is due. Home then says "Today's new words are done — nice work! Extra practice is still open." If there's truly nothing to offer, Start explains the limit instead.
  - **Appearance:** System (default) / Light / Dark. A copy of this choice is kept in localStorage (`fr1000.theme`) so it applies before the first paint, with no flash of the wrong theme. Progress still lives only in IndexedDB.
  - The settings and today's new-word count are included in backups. Phase 3 backups without them still import, using the defaults.
- **"Again" cap:** a card can come back at most 3 times in one session, so a session always finishes. After that it counts as done, and because it is due now it leads the next session.
- **Accessibility:**
  - **Labels:** the ✕ button is "End session" and Listen has a proper label. Segmented controls are labelled groups, and they and the topic chips report `aria-pressed`. The study card is a focusable button (Space/Enter flips it) and announces its new content. French text is marked `lang="fr"` so screen readers pronounce it in French. Word-list rows include their status for screen readers, and decorative bars and emoji are hidden from them.
  - **Focus:** visible keyboard focus everywhere (a 3px outline, not shown for taps).
  - **Reduced motion:** `prefers-reduced-motion` turns off the flip and every other transition.
  - **Touch targets:** every button has a tap area of at least 44×44px. Small buttons get an invisible larger hit area, so nothing looks different: the card still matches the reference pixel for pixel.
- **Undo toast:** it now goes away when you leave the study screen, instead of covering the next screen for the rest of its 5 seconds.
- Tests: 77 unit tests (daily limit and its reset at midnight, the Again cap ending a session, settings validation). 42 Playwright tests (41 on iPhone, 1 on Chrome), adding: theme override with and without system dark mode, auto-play, the daily limit end to end, an all-"Again" session finishing in 40 answers, reduced motion, visible focus, and a 44px hit test on every button of every screen.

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
