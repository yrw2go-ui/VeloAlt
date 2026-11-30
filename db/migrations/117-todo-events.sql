-- 📅 Events you add yourself on the Today tab: a date, an optional time, and any characters who are in it.
create table if not exists todo_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  details text not null default '' check (char_length(details) <= 600),
  day date not null,
  at_time text not null default '' check (at_time = '' or at_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  character_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists todo_events_user_idx on todo_events (user_id, day);
