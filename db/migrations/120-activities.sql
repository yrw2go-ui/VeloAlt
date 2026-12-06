-- 🏐 Practices and events: each has a start and an end, and is either sporadic (now and then) or
-- recurring on set days each week. Kept per character; the list is saved whole from her card.
create table if not exists chat_activities (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references chat_characters(id) on delete cascade,
  kind text not null default 'practice' check (kind in ('practice', 'event')),
  name text not null check (char_length(name) <= 80),
  start_time text not null default '',
  end_time text not null default '',
  recurring boolean not null default false,
  days int[] not null default '{}',
  position int not null default 0
);
create index if not exists chat_activities_char on chat_activities (character_id, position);
