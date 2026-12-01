-- 🧰 Catch-up for alt's database: everything the app expects that may not be there yet.
-- Safe to run more than once — every line is "if not exists".

-- 🏠 063: the town they live in (About you), and where a Picagram woman lives.
alter table users add column if not exists home_town text check (home_town is null or char_length(home_town) <= 80);
alter table pica_accounts add column if not exists lives text check (lives is null or char_length(lives) <= 120);

-- 📝 080: their own photo wording.
alter table users add column if not exists prompt_words jsonb not null default '{}'::jsonb;

-- 🗺️ 109: which local spot she works at.
alter table chat_characters add column if not exists works_at text not null default '';

-- 👥 110: when you last read a group, so its unread count means something.
create table if not exists chat_group_reads (
  user_id uuid not null references users(id) on delete cascade,
  group_id uuid not null references chat_groups(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, group_id)
);

-- 💬 111: the comment lines you add yourself in Settings → Admin.
alter table users add column if not exists pica_comments jsonb not null default '{}'::jsonb;

-- 📊 112: what the AI is asked, by day, feature and model (counts only).
create table if not exists llm_usage (
  day date not null default current_date,
  source text not null,
  model text not null,
  calls int not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  primary key (day, source, model)
);

-- 📍 113: reference photos for the local spots (up to 4 each).
alter table velo_files drop constraint if exists velo_files_kind_check;
alter table velo_files add constraint velo_files_kind_check check (kind in ('file', 'face', 'portrait', 'media', 'bio', 'picame', 'place'));
alter table users add column if not exists place_photos jsonb not null default '{}'::jsonb;

-- 📍 114: a few words about each local spot.
alter table users add column if not exists place_notes jsonb not null default '{}'::jsonb;

-- 📍 115: local spots you add yourself.
alter table users add column if not exists custom_places jsonb not null default '[]'::jsonb;

-- 📍 116: renamed or removed built-in local spots.
alter table users add column if not exists place_overrides jsonb not null default '{}'::jsonb;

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

-- 🏷️ 118: optional labels on place photos.
alter table users add column if not exists place_labels jsonb not null default '{}'::jsonb;

-- 🦙 Llama as a brain: the database only allowed a fixed list of brain names, so picking it was refused.
alter table users drop constraint if exists users_chat_model_check;
alter table users add constraint users_chat_model_check check (chat_model in ('claude', 'qwen', 'deepseek', 'kimi', 'llama'));
alter table chat_characters drop constraint if exists chat_characters_brain_check;
alter table chat_characters add constraint chat_characters_brain_check check (brain in ('', 'claude', 'qwen', 'qwen2', 'deepseek', 'kimi', 'qwen-chain', 'llama'));
alter table pica_accounts drop constraint if exists pica_accounts_brain_check;
alter table pica_accounts add constraint pica_accounts_brain_check check (brain in ('', 'claude', 'qwen', 'qwen2', 'deepseek', 'kimi', 'qwen-chain', 'llama'));
