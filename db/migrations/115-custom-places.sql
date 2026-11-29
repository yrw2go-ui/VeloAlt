-- 📍 Local spots you add yourself (name + emoji), beside the built-in ones.
alter table users add column if not exists custom_places jsonb not null default '[]'::jsonb;
