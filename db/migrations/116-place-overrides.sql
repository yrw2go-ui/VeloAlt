-- 📍 Renamed or removed built-in local spots (per person).
alter table users add column if not exists place_overrides jsonb not null default '{}'::jsonb;
