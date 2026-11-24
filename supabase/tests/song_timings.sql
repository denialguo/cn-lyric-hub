-- psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/song_timings.sql
-- Disposable database with the app schema + 20261122000000_song_timings.sql applied. Fixtures roll back.
-- Checks: public reads verified only; only admins write; verification is stamped server-side;
-- bad cue shapes are rejected; a lyric reflow un-verifies; one set per (song, recording).
begin;
set local plpgsql.check_asserts = on;

insert into public.songs (id, title_zh, artist_en, slug, lyrics_chinese)
values (900002, '测试', 'T', 'timings-test', E'一\n二\n三') on conflict (id) do nothing;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000b01', 'timings-admin@example.invalid'),
  ('00000000-0000-0000-0000-000000000b02', 'timings-user@example.invalid');
insert into public.profiles (id, role) values
  ('00000000-0000-0000-0000-000000000b01', 'admin'),
  ('00000000-0000-0000-0000-000000000b02', 'user')
on conflict (id) do update set role = excluded.role;

-- Admin writes a draft and a verified set for two recordings.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000b01","is_anonymous":false}';
insert into public.song_timings (song_id, youtube_video_id, cues, source, verified, verified_by)
values (900002, 'AAAAAAAAAAA', '[{"time":1.5,"line":0},{"time":4,"line":1}]', 'lrclib', false, null),
       (900002, 'BBBBBBBBBBB', '[{"time":2,"line":0}]', 'manual', true, '00000000-0000-0000-0000-000000000b02');
do $$ begin
  assert (select verified_by from public.song_timings where youtube_video_id = 'BBBBBBBBBBB') = '00000000-0000-0000-0000-000000000b01'::uuid,
    'verified_by is stamped from the session, not the client';
  assert (select verified_at is not null from public.song_timings where youtube_video_id = 'BBBBBBBBBBB'), 'verified_at stamped';
  assert (select verified_by is null from public.song_timings where youtube_video_id = 'AAAAAAAAAAA'), 'a draft has no verifier';
end $$;

-- One timing set per recording.
do $$ begin
  begin
    insert into public.song_timings (song_id, youtube_video_id, cues, source) values (900002, 'AAAAAAAAAAA', '[{"time":1,"line":0}]', 'manual');
    assert false, 'duplicate recording accepted';
  exception when unique_violation then null; end;
end $$;

-- Malformed rows are refused by the database, not just the UI.
do $$ declare bad jsonb; begin
  foreach bad in array array['[]'::jsonb, '{}', '[{"time":-1,"line":0}]', '[{"time":"1","line":0}]', '[{"time":1,"line":-2}]', '[{"time":1}]', '[1]', '[{"time":99999,"line":0}]'] loop
    begin
      insert into public.song_timings (song_id, youtube_video_id, cues, source) values (900002, 'CCCCCCCCCCC', bad, 'manual');
      assert false, 'bad cues accepted: ' || bad::text;
    exception when check_violation then null; end;
  end loop;
  begin
    insert into public.song_timings (song_id, youtube_video_id, cues, source) values (900002, 'too short', '[{"time":1,"line":0}]', 'manual');
    assert false, 'bad video id accepted';
  exception when check_violation then null; end;
  begin
    insert into public.song_timings (song_id, youtube_video_id, cues, source) values (900002, 'DDDDDDDDDDD', '[{"time":1,"line":0}]', 'whisper');
    assert false, 'unknown source accepted';
  exception when check_violation then null; end;
end $$;

-- A normal user: sees only verified, writes nothing.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000b02","is_anonymous":false}';
do $$ declare n int; begin
  assert (select count(*) from public.song_timings where song_id = 900002) = 1, 'user sees only the verified set';
  update public.song_timings set offset_ms = 5000 where song_id = 900002;
  get diagnostics n = row_count;
  assert n = 0, 'user update matched rows';
  delete from public.song_timings where song_id = 900002;
  get diagnostics n = row_count;
  assert n = 0, 'user delete matched rows';
  begin
    insert into public.song_timings (song_id, youtube_video_id, cues, source, verified) values (900002, 'EEEEEEEEEEE', '[{"time":1,"line":0}]', 'manual', true);
    assert false, 'user insert accepted';
  exception when insufficient_privilege then null; end;
end $$;

-- An anonymous session behaves like the public.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000b03","is_anonymous":true}';
do $$ begin
  assert (select count(*) from public.song_timings where song_id = 900002) = 1, 'anonymous sees only the verified set';
  begin
    insert into public.song_timings (song_id, youtube_video_id, cues, source) values (900002, 'FFFFFFFFFFF', '[{"time":1,"line":0}]', 'manual');
    assert false, 'anonymous insert accepted';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
set local role anon;
set local request.jwt.claims = '';
do $$ begin
  assert (select count(*) from public.song_timings where song_id = 900002) = 1, 'raw anon key sees only the verified set';
end $$;

-- Reflowing the lyrics (different line count) un-verifies; a same-count edit does not.
reset role;
update public.songs set lyrics_chinese = E'一\n贰\n三' where id = 900002;
do $$ begin assert (select verified from public.song_timings where youtube_video_id = 'BBBBBBBBBBB'), 'same line count keeps verification'; end $$;
update public.songs set lyrics_chinese = E'一\n二\n三\n四' where id = 900002;
do $$ begin
  assert not (select verified from public.song_timings where youtube_video_id = 'BBBBBBBBBBB'), 'added line un-verifies';
  assert (select verified_by is null and verified_at is null from public.song_timings where youtube_video_id = 'BBBBBBBBBBB'), 'verifier cleared with it';
end $$;

-- Deleting the song removes its timings.
delete from public.songs where id = 900002;
do $$ begin assert not exists (select 1 from public.song_timings where song_id = 900002), 'timings cascade'; end $$;
rollback;
