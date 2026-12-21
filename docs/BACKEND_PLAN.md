# French 1000 Speed — backend plan (Supabase)

Status: **plan only, nothing built.** The owner chose Supabase and these features:

1. Sync across devices
2. Cloud backup
3. Analytics and crash reports
4. (Maybe) cloud speech checking

Leaderboards, friends, challenges, live races, push notifications, content packs and payments are tabled for later.

The rule that doesn't change: **the game always plays fully offline.** The backend only catches up when there's a connection, and nothing in a game waits on it.

---

## 1. The pieces

| Piece | Service | Why |
|---|---|---|
| Sign-in | Supabase Auth: an emailed 6-digit code first, Sign in with Apple when the App Store app comes | Sync and backup need to know whose data it is. A code needs no password and no Apple account. It's a code, not a link, because a link in an email opens Safari, not the Home Screen app. |
| Database (sync + backup) | Supabase Postgres, with row-level security | Each user can only read and write their own rows. |
| Server code | Supabase Edge Functions | Only for cloud speech: it holds the speech service's secret key. |
| Crash reports | Sentry (`@sentry/browser`, offline queue) | Crashes recorded offline are sent later. |
| Usage analytics | PostHog (EU cloud) or TelemetryDeck | Both support anonymous, no-personal-data setups. Owner to pick. |
| Cloud speech | Azure Speech or OpenAI transcription, called from an Edge Function | Owner to pick (see section 5). |

Keys:
- The Supabase *anon* key ships in the app. That's normal: row-level security protects the data.
- The *service-role* key and the speech key never ship. They live in Supabase secrets.

---

## 2. Data

Small and simple. One game is one row, and rows are never edited, only added. Two devices therefore can't conflict: syncing just combines their games.

```
game_results                      -- one row per finished game (append-only)
  id           uuid  primary key  -- made on the phone, so re-sending is harmless
  user_id      uuid  → auth.users
  played_at    timestamptz
  score        int
  said         int               -- words said right
  best_streak  int
  avg_ms       int
  powerups     jsonb             -- {"flame":1,"freeze":0,"shield":2}
  missed       int[]             -- word ids missed this game
  app_version  text

speed_state                       -- one row per user: the "missed words" list
  user_id      uuid  primary key
  missed       int[]             -- merged list, newest first, max 30
  updated_at   timestamptz
```

- The best score, games played and similar figures are worked out from `game_results`, so they can't drift.
- Row-level security on both tables: `user_id = auth.uid()` for select, insert and update. No deletes from the app. Deleting your account removes everything (see section 6).
- **Later:** flashcard progress can use the same pattern. Its own table would hold per-word box and due date, and newest change wins.

---

## 3. Sync and backup

On the phone (IndexedDB, next to what's stored today):

- **Outbox:** every finished game goes into a "to send" list as well as local stats.
- **When:** sync runs when the app opens, after each game, and when the phone comes back online. It runs only when signed in and online.
  1. Send the outbox: insert by `id`. Already-sent games are ignored, so retries are safe.
  2. Fetch games newer than the last sync time, from any device.
  3. Merge: recompute best score and stats from all games. Missed list = union of both, newest first, minus words since said right first time.
- **First sign-in on a phone that already has games:** they're uploaded, so nothing is lost.
- **New phone:** sign in, and everything comes down. That is the cloud backup.
- **Not signed in:** the app works exactly as today. Signing in is optional, offered on the results screen ("Back up your scores").

**Backups of the server itself:**
- Supabase's free plan keeps no downloadable backups. The Pro plan ($25/month) adds daily ones.
- Until then, a weekly export script can copy the two tables to a file.

---

## 4. Crash reports and analytics

**Crash reports (Sentry)** — what's sent:
- the error and its stack trace;
- app version, browser and phone model;
- no word lists, scores or audio.

Free tier: 5,000 errors/month.

**Usage analytics** — a short list of anonymous events:

| Event | Details |
|---|---|
| `game_started` | — |
| `game_finished` | score, words said, best streak, power-ups |
| `voice_check` | accepted yes/no, time taken. **No audio, no transcript.** |
| `voice_unavailable` | reason: mic blocked, download failed |

- **Owner to decide:** on by default with a Settings switch to turn it off, or off until the user opts in.
- Either way the App Store privacy label changes and a privacy policy is needed.

---

## 5. Cloud speech checking (optional, last)

**Approach: a second opinion.**
- The phone's Whisper check still answers first: it's instant and free.
- Only when it says "wrong" *and* the phone is online *and* the user has turned cloud checking on, the clip goes to the cloud. If the cloud says it was right, the answer counts.
- Fewer unfair misses, and you only pay for misses.

**How it works:**
- An Edge Function `check-speech` takes the short clip (about 1–3 s, ~50–100 KB) and the expected word.
- It checks the user is signed in, applies a per-user daily limit and a monthly spending cap, calls the speech service, and returns `{accepted, heard}`.
- Audio is not stored.

**Provider (owner to pick):**
- **Azure Speech:** French recognition plus *pronunciation scoring*, which could later give "how good was your accent" feedback. About $1 per hour of audio.
- **OpenAI transcription:** simpler, about $0.18–0.36 per hour of audio.
- Rough cost: 1,000 cloud checks ≈ 30–60 minutes of audio, so roughly $0.20–$1.

**Wording change:** the app says "voice stays on this phone". With cloud checking turned on, the setting must say plainly that misses are sent to be double-checked.

---

## 6. Privacy and store rules (must come with sign-in)

- A short privacy policy page: what's collected, why, who processes it (Supabase, Sentry, analytics, speech provider), and how to delete it.
- **Delete my account** in the app, which removes all rows. The App Store requires this for any app with accounts.
- **Download my data:** the existing export, extended to include synced games.
- Sign in with Apple is required by the App Store only if other social sign-ins are offered. Email sign-in codes alone are fine.

---

## 7. Build order

| Step | What | Who |
|---|---|---|
| 0 | Create a Supabase project (EU or US region) and a Sentry project. Pick an analytics service and a speech service. Allow their hosts in this cloud environment. | **Owner** (accounts, billing); Claude asks for network access when building |
| 1 | Database tables + security rules as a migration file in the repo (`supabase/migrations/`) | Claude |
| 2 | Sign-in (emailed code) + sync + restore on a new device, for the Speed game. Tests: offline play, then online sync between two browser profiles. | Claude |
| 3 | Sentry crash reports + analytics events + the Settings switch | Claude |
| 4 | Privacy policy page, Delete my account, data export | Claude writes; **owner reviews the policy text** |
| 5 | Cloud speech second opinion, opt-in, with caps | Claude, after owner picks the provider and cap |
| Later | Flashcard progress sync; Sign in with Apple with the App Store app | — |

---

## 8. What it costs to start

| Service | Free tier | Paid when needed |
|---|---|---|
| Supabase | 500 MB database, 50,000 monthly users. Free projects **pause after 7 days with no activity**. | Pro $25/month: no pausing, daily backups |
| Sentry | 5,000 errors/month | from ~$26/month |
| PostHog | 1M events/month | pay per use |
| Speech | none | pay per minute (section 5) |

For testing with a few people, everything except cloud speech is free. Use the app at least once a week, or the free Supabase project pauses until someone opens the dashboard.

---

## Decisions still open (owner)

1. Supabase region (EU or US).
2. Analytics service (PostHog or TelemetryDeck), and on-by-default vs opt-in.
3. Speech service (Azure or OpenAI), and a monthly spending cap. Or skip cloud speech for now.
4. Whether to pay for Supabase Pro ($25/month) now, or start free and add it before real users.
