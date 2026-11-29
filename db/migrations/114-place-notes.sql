-- 📍 A few words about each local spot, so talk about where people are has some detail.
alter table users add column if not exists place_notes jsonb not null default '{}'::jsonb;
