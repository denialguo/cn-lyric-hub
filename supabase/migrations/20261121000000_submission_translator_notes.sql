-- Translator notes ride along with a pending submission so the reviewer sees them and decides
-- what (if anything) becomes public. They live ONLY on song_submissions; publish_song copies a
-- fixed set of columns into songs, so a note can never reach lyrics_chinese/_pinyin/_english or
-- any public page. Shape: [{ "line": <1-based line number>, "note": "<text>" }, ...].
--
-- Rollout: paste into the Supabase SQL editor. No RLS change (the existing insert/select
-- policies on song_submissions already cover the new column). The app only sends the column
-- when a submission actually has notes, so shipping the code before this migration is safe
-- until someone imports notes as a non-admin.
begin;

alter table public.song_submissions
  add column if not exists translator_notes jsonb not null default '[]'::jsonb;

alter table public.song_submissions
  drop constraint if exists song_submissions_translator_notes_check;
alter table public.song_submissions
  add constraint song_submissions_translator_notes_check
  check (jsonb_typeof(translator_notes) = 'array' and jsonb_array_length(translator_notes) <= 200);

notify pgrst, 'reload schema';
commit;

-- Rollback: alter table public.song_submissions drop column translator_notes;
