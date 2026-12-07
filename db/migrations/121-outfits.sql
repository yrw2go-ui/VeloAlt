create table if not exists chat_outfits (
  user_id uuid not null, character_id uuid not null, scene_id uuid, text text not null, created_at timestamptz not null default now(),
  primary key (user_id, character_id)
);
