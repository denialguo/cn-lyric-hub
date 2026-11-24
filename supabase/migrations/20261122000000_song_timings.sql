-- Karaoke timings, one set per (song, YouTube recording). Cues are the karaoke format
-- [{ "time": <seconds>, "line": <0-based index into lyrics_chinese lines> }], and the effective
-- time of a cue is time + offset_ms/1000. A timing belongs to a RECORDING (the official MV, a
-- lyric video, a live cut…), never to the song alone: a different video of the same song needs
-- its own row, and the client only uses a row whose youtube_video_id is the song's current video.
--
-- Visibility: the public reads only verified rows; drafts are admin-only. Only admins write.
-- verified_by / verified_at / updated_at are stamped by a trigger, so a client cannot claim
-- someone else verified a set. If a lyric edit changes the number of lines, every timing set for
-- that song is un-verified (line indices shifted), and a reviewer re-checks it.
--
-- Rollout: paste into the Supabase SQL editor. Nothing in the app requires it to exist: the
-- karaoke page treats a missing table the same as "no timing yet".
begin;

create or replace function public.song_timings_cues_valid(cues jsonb)
returns boolean language sql immutable as $$
  select jsonb_typeof(cues) = 'array'
     and jsonb_array_length(cues) between 1 and 1500
     and not exists (
       select 1 from jsonb_array_elements(cues) cue
       where case
         when jsonb_typeof(cue) is distinct from 'object' then true
         when jsonb_typeof(cue -> 'time') is distinct from 'number' then true
         when jsonb_typeof(cue -> 'line') is distinct from 'number' then true
         else (cue ->> 'time')::numeric < 0
           or (cue ->> 'time')::numeric > 36000
           or (cue ->> 'line') !~ '^[0-9]{1,5}$'
       end
     )
$$;

create table if not exists public.song_timings (
  id uuid primary key default gen_random_uuid(),
  song_id bigint not null references public.songs(id) on delete cascade,
  youtube_video_id text not null check (youtube_video_id ~ '^[A-Za-z0-9_-]{11}$'),
  cues jsonb not null check (public.song_timings_cues_valid(cues)),
  source text not null check (source in ('lrclib', 'youtube_captions', 'manual', 'forced_alignment')),
  source_ref text check (source_ref is null or length(source_ref) <= 200),
  offset_ms integer not null default 0 check (offset_ms between -120000 and 120000),
  confidence real check (confidence is null or confidence between 0 and 1),
  verified boolean not null default false,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (song_id, youtube_video_id)
);

alter table public.song_timings enable row level security;

drop policy if exists "verified timings are public, drafts are admin-only" on public.song_timings;
create policy "verified timings are public, drafts are admin-only" on public.song_timings
  for select to anon, authenticated using (verified or public.is_admin());

drop policy if exists "admins insert timings" on public.song_timings;
create policy "admins insert timings" on public.song_timings
  for insert to authenticated with check (public.is_admin());

drop policy if exists "admins update timings" on public.song_timings;
create policy "admins update timings" on public.song_timings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admins delete timings" on public.song_timings;
create policy "admins delete timings" on public.song_timings
  for delete to authenticated using (public.is_admin());

revoke all on public.song_timings from anon, authenticated;
grant select on public.song_timings to anon, authenticated;
grant insert, update, delete on public.song_timings to authenticated;

-- Stamp who verified and when; a reviewer cannot be impersonated from the client.
create or replace function public.song_timings_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if new.verified then
    if tg_op = 'INSERT' or not old.verified then
      new.verified_by := auth.uid();
      new.verified_at := now();
    else
      new.verified_by := old.verified_by;
      new.verified_at := old.verified_at;
    end if;
  else
    new.verified_by := null;
    new.verified_at := null;
  end if;
  return new;
end $$;

drop trigger if exists song_timings_stamp on public.song_timings;
create trigger song_timings_stamp before insert or update on public.song_timings
  for each row execute function public.song_timings_stamp();

-- Line indices are only meaningful for the line count they were made against.
create or replace function public.song_timings_unverify_on_reflow() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(array_length(string_to_array(old.lyrics_chinese, E'\n'), 1), 0)
     is distinct from coalesce(array_length(string_to_array(new.lyrics_chinese, E'\n'), 1), 0) then
    update public.song_timings set verified = false where song_id = new.id and verified;
  end if;
  return new;
end $$;

drop trigger if exists songs_unverify_timings on public.songs;
create trigger songs_unverify_timings after update of lyrics_chinese on public.songs
  for each row execute function public.song_timings_unverify_on_reflow();

notify pgrst, 'reload schema';
commit;

-- Rollback:
--   drop trigger if exists songs_unverify_timings on public.songs;
--   drop function if exists public.song_timings_unverify_on_reflow();
--   drop table if exists public.song_timings;
--   drop function if exists public.song_timings_stamp();
--   drop function if exists public.song_timings_cues_valid(jsonb);
