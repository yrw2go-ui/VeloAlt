create table if not exists chat_studio_shots (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, character_id uuid not null, session_start timestamptz not null,
  n int not null, media_id uuid, description text not null default '', created_at timestamptz not null default now()
);
