-- 📍 Reference photos for the local spots (up to 4 each): front of the building, the inside…
alter table velo_files drop constraint if exists velo_files_kind_check;
alter table velo_files add constraint velo_files_kind_check check (kind in ('file', 'face', 'portrait', 'media', 'bio', 'picame', 'place'));
alter table users add column if not exists place_photos jsonb not null default '{}'::jsonb;
