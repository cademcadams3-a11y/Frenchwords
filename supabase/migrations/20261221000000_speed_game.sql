-- French 1000 Speed: sync and cloud backup (docs/BACKEND_PLAN.md, section 2).
-- One row per finished game, never edited, so two devices can't conflict.
-- Row-level security: each signed-in player sees and writes only their own rows.

create table public.game_results (
  id          uuid primary key,                         -- made on the phone, so a re-send is harmless
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  played_at   timestamptz not null,
  score       integer not null check (score >= 0),
  said        integer not null check (said >= 0),
  best_streak integer not null check (best_streak >= 0),
  avg_ms      integer not null check (avg_ms >= 0),
  powerups    jsonb not null default '{}'::jsonb,       -- {"flame":1,"freeze":0,"shield":2}
  missed      integer[] not null default '{}',          -- word ids missed in this game
  app_version text,
  created_at  timestamptz not null default now()        -- when it reached the server (sync cursor)
);
create index game_results_user_created on public.game_results (user_id, created_at);

create table public.speed_state (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  missed     integer[] not null default '{}',           -- merged "missed words" list, newest first
  updated_at timestamptz not null default now()
);

alter table public.game_results enable row level security;
alter table public.speed_state enable row level security;

-- Only signed-in players, only their own rows. No deletes from the app (deleting the account
-- removes everything, through "on delete cascade").
create policy "own games: read" on public.game_results
  for select to authenticated using (user_id = (select auth.uid()));
create policy "own games: add" on public.game_results
  for insert to authenticated with check (user_id = (select auth.uid()));

create policy "own state: read" on public.speed_state
  for select to authenticated using (user_id = (select auth.uid()));
create policy "own state: add" on public.speed_state
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own state: change" on public.speed_state
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Table rights to match: nothing for signed-out visitors, and no editing or deleting games.
revoke all on public.game_results, public.speed_state from anon, authenticated;
grant select, insert on public.game_results to authenticated;
grant select, insert, update on public.speed_state to authenticated;
