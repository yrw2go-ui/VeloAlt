-- 🏷️ An optional label on each place photo ("kitchen", "living room"), so the right one is used.
alter table users add column if not exists place_labels jsonb not null default '{}'::jsonb;
