import { supabase } from './supabaseClient';
import { sify, tify } from 'chinese-conv';
import { recentActivityIds } from './recentActivity.js';
import { artistNames, creditedTo, hasArtistPage, primaryArtistName } from './related.js';
import { pickTrending, curatedSlugs } from './trending.js';
import { collaborators } from './artistHub.js';
import { topicArray } from './topicFilter.js';

/**
 * The shared data-access seam.
 *
 * Before this file, `supabase` was imported into 15 components and each one
 * independently re-decided whether to sanitise user input, whether to page past
 * the 1000-row cap, and whether to check `error`. The search sanitiser existed in
 * HomePage only, so ArtistPage and ArtistSearch would 400 on a name containing a
 * comma or bracket. Queries that belong to more than one caller live here now.
 */

/** PostgREST returns at most 1000 rows per request, whatever you ask for. */
export const PAGE_CAP = 1000;

/** The columns the song grid needs — never the heavy lyrics blobs. */
export const CARD_COLUMNS =
  'id, slug, title_zh, title_en, cover_url, artist_en, artist_zh, tags, source, created_at, song_likes(count)';

/** Save content, resolve/link artists, and optionally approve a review in one transaction. */
export async function publishSong(song, artists, { songId = null, submissionId = null } = {}) {
  const { data, error } = await supabase.rpc('publish_song', {
    p_song: song,
    p_artists: artists.map(artist => ({
      id: artist.isNew ? null : artist.id,
      name_en: artist.name_en,
      name_zh: artist.name_zh,
    })),
    p_song_id: songId,
    p_submission_id: submissionId,
  });
  if (error) throw error;
  return data;
}

/**
 * Make a value safe to embed in a PostgREST `or=` filter.
 *
 * That filter is a mini-language: `,` separates conditions, `.` separates
 * column.operator.value, `()` groups, and `%` is the LIKE wildcard. Interpolating
 * raw user input lets a typed comma rewrite the filter tree — at best a 400 that
 * shows "no results", at worst a filter the caller never intended. Artist names
 * like "S.H.E" and "Jay Chou, Jr." hit this in normal use.
 */
/** True when a slug is a live song slug or a retired one that still redirects (a new song must not take either). */
export async function isSlugTaken(slug) {
  const live = await supabase.from('songs').select('id', { head: true, count: 'exact' }).eq('slug', slug);
  if (live.error) throw live.error;
  if (live.count) return true;
  // song_slug_aliases may not exist yet (migration 20261120000000), in which case there is nothing to clash with.
  const alias = await supabase.from('song_slug_aliases').select('old_slug', { head: true, count: 'exact' }).eq('old_slug', slug);
  return !alias.error && Boolean(alias.count);
}

export const sanitizeFilterValue = (value) => String(value ?? '').replace(/[,%().\\]/g, ' ').trim();

/**
 * Build an `or=` clause matching a term against English and Chinese name columns.
 * The DB stores one script form (mostly Simplified), so Chinese columns are matched
 * against both conversions of whatever was typed.
 */
export function buildNameFilter(term, { enColumns, zhColumns }) {
  const safe = sanitizeFilterValue(term);
  if (!safe) return null;

  const variants = [...new Set([safe, sify(safe), tify(safe)])];
  return [
    ...enColumns.map((c) => `${c}.ilike.%${safe}%`),
    ...zhColumns.flatMap((c) => variants.map((v) => `${c}.ilike.%${v}%`)),
  ].join(',');
}

/** Search the whole catalogue, imports included. Returns [] on failure, never throws. */
export async function searchSongs(term, { page = 0, pageSize = 36, topic = '' } = {}) {
  const filter = buildNameFilter(term, {
    enColumns: ['title_en', 'artist_en'],
    zhColumns: ['title_zh', 'artist_zh'],
  });
  if (!filter) return { songs: [], hasMore: false };

  const limit = (page + 1) * pageSize;
  let query = supabase
    .from('songs')
    .select(CARD_COLUMNS)
    .or(filter)
    // Recently-edited first so freshly-curated songs surface above import order
    .order('updated_at', { ascending: false })
    .range(0, limit - 1);
  if (topic) query = query.contains('tags', topicArray(topic));
  const { data, error } = await query;

  if (error) {
    console.error('searchSongs failed:', error.message);
    return { songs: [], hasMore: false, error };
  }
  return { songs: data || [], hasMore: (data || []).length === limit };
}

/** Topic browsing uses exact array membership and never interpolates a filter expression. */
export async function songsForTopic(topic, { page = 0, pageSize = 36 } = {}) {
  if (!topic) return { songs: [], hasMore: false };
  const limit = (page + 1) * pageSize;
  const rows = [];
  for (let from = 0; from <= limit; from += PAGE_CAP) {
    const to = Math.min(from + PAGE_CAP - 1, limit);
    const { data, error } = await supabase.from('songs').select(CARD_COLUMNS)
      .contains('tags', topicArray(topic)).order('id').range(from, to);
    if (error) return { songs: [], hasMore: false, error };
    rows.push(...data || []);
    if ((data || []).length < to - from + 1) break;
  }
  return { songs: rows.slice(0, limit), hasMore: rows.length > limit };
}

/** The full catalogue, gated on completeness (listed OR has a cover). */
export async function listSongs({ page = 0, pageSize = 36 } = {}) {
  const limit = (page + 1) * pageSize;
  const { data, error } = await supabase
    .from('songs')
    .select(CARD_COLUMNS)
    .or('source.eq.user,cover_url.neq.""')
    .order('created_at', { ascending: false })
    .range(0, limit - 1);

  if (error) {
    console.error('listSongs failed:', error.message);
    return { songs: [], hasMore: false, error };
  }
  return { songs: data || [], hasMore: (data || []).length === limit };
}

/** New songs and their latest published edits, translations, or comments. */
export async function recentlyActiveSongs({ page = 0, pageSize = 36 } = {}) {
  const limit = (page + 1) * pageSize;
  try {
    const ids = await recentActivityIds(supabase, limit + 1);
    const visibleIds = ids.slice(0, limit);
    const songs = [];
    // Keep URL lengths and PostgREST's row cap out of Load More pagination.
    for (let from = 0; from < visibleIds.length; from += 100) {
      const { data, error } = await supabase.from('songs').select(CARD_COLUMNS)
        .in('id', visibleIds.slice(from, from + 100));
      if (error) throw error;
      songs.push(...data || []);
    }
    const order = new Map(visibleIds.map((id, index) => [id, index]));
    songs.sort((a, b) => order.get(a.id) - order.get(b.id));
    return { songs, hasMore: ids.length > limit };
  } catch (error) {
    console.error('recentlyActiveSongs failed:', error.message);
    return { songs: [], hasMore: false, error };
  }
}

/** Exact artist lookup; song membership comes only from the indexed junction. */
export async function songsByArtist(artistName) {
  const name = String(artistName ?? '').trim();
  if (!name) return { songs: [], names: [] };

  // Quote filter values instead of stripping punctuation from names like G.E.M.
  const variants = [...new Set([name, sify(name), tify(name)])];
  const filter = [
    ...['name_en', 'name_zh'].flatMap(column => variants.map(value => `${column}.eq.${JSON.stringify(value)}`)),
    `slug.eq.${JSON.stringify(name.toLowerCase().replace(/\s+/g, '-'))}`,
  ].join(',');
  const { data: matched, error: artistError } = await supabase.from('artists')
    .select('id, name_en, name_zh').or(filter).limit(1).maybeSingle();
  if (artistError) return { songs: [], names: [], error: artistError };
  if (matched) {
    const { data: links, error } = await supabase.from('song_artists')
      .select(`songs(${CARD_COLUMNS})`).eq('artist_id', matched.id);
    if (error) return { songs: [], names: [], error };
    const songs = (links || []).map(link => link.songs).filter(Boolean);
    songs.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    return { songs, names: [matched.name_en, matched.name_zh].filter(Boolean), artist: matched };
  }

  // No artists row ("Jay Chou & The Drifters", a performer not linked yet): artist pages are
  // generated from the songs' credit columns, so match there by the same rule (artistNames).
  // Without this, a page that lists songs in its static HTML hydrated to "no songs" + noindex.
  // Placeholder credits ("Unverified performer") are not artists and get no page here either.
  if (!hasArtistPage(name)) return { songs: [], names: [] };
  const like = variants.flatMap(value => ['artist_en', 'artist_zh'].map(column => `${column}.ilike.${JSON.stringify(`*${value}*`)}`)).join(',');
  const { data: credited, error } = await supabase.from('songs').select(CARD_COLUMNS).or(like).limit(PAGE_CAP);
  if (error) return { songs: [], names: [], error };
  const wanted = new Set(variants);
  const songs = (credited || []).filter(song => creditedTo(song, wanted));
  songs.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return { songs, names: songs.length ? [name] : [] };
}

/**
 * Most-liked songs.
 *
 * HomePage used to `select('song_id')` with no filter, pulling every like row on
 * the site and silently truncating at 1000. This pages properly and only fetches
 * the songs that actually placed.
 *
 * ponytail: O(all likes) by design. Fine at this size; when likes outgrow a few
 * thousand rows this wants a materialised view or an RPC that returns the top N.
 */
export async function trendingSongs({ limit = 36 } = {}) {
  const likes = await fetchAllRows('song_likes', 'song_id');
  if (!likes.length) return { songs: [], hasMore: false };

  const counts = new Map();
  for (const { song_id } of likes) counts.set(song_id, (counts.get(song_id) || 0) + 1);

  const topIds = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => id);

  const { data, error } = await supabase.from('songs').select(CARD_COLUMNS).in('id', topIds);
  if (error) {
    console.error('trendingSongs failed:', error.message);
    return { songs: [], hasMore: false, error };
  }
  // Preserve the like-count ordering the ids were chosen in.
  const order = new Map(topIds.map((id, i) => [id, i]));
  const songs = (data || []).sort((a, b) => order.get(a.id) - order.get(b.id));
  return { songs, hasMore: false };
}

/**
 * Older material. This used to filter on tags, but only 4 songs in the whole
 * catalogue carry any tag, so the Classics tab rendered zero cards. `year` is
 * populated for ~320 songs, which is thin but real — pre-2000 gives ~112.
 */
export async function classicSongs({ page = 0, pageSize = 36 } = {}) {
  const limit = (page + 1) * pageSize;
  const { data, error } = await supabase
    .from('songs')
    .select(CARD_COLUMNS)
    .lt('year', 2000)
    .order('year', { ascending: true })
    .range(0, limit - 1);

  if (error) {
    console.error('classicSongs failed:', error.message);
    return { songs: [], hasMore: false, error };
  }
  return { songs: data || [], hasMore: (data || []).length === limit };
}

/** Artist typeahead for the submission form. */
export async function searchArtists(term, { limit = 5 } = {}) {
  const filter = buildNameFilter(term, { enColumns: ['name_en'], zhColumns: ['name_zh'] });
  if (!filter) return [];

  const { data, error } = await supabase.from('artists').select('*').or(filter).limit(limit);
  if (error) {
    console.error('searchArtists failed:', error.message);
    return [];
  }
  return data || [];
}

/**
 * Every row of a table, paged past the 1000-row cap.
 * StatsPage silently analysed 1000 of 1608 songs without this.
 */
export async function fetchAllRows(table, select, { pageSize = PAGE_CAP, max = 100000, strict = false } = {}) {
  let all = [];
  for (let from = 0; from < max; from += pageSize) {
    const { data, error } = await supabase.from(table).select(select).range(from, from + pageSize - 1);
    if (error) {
      if (strict) throw error; // a partial read would make a report look healthier than it is
      console.error(`fetchAllRows(${table}) failed:`, error.message);
      break;
    }
    all = all.concat(data || []);
    if (!data || data.length < pageSize) break;
  }
  return all;
}

/** Song ids the given user has liked. Scoped to one user — never the whole table. */
export async function likedSongIds(userId) {
  if (!userId) return new Set();
  const { data, error } = await supabase.from('song_likes').select('song_id').eq('user_id', userId);
  if (error) {
    console.error('likedSongIds failed:', error.message);
    return new Set();
  }
  return new Set((data || []).map((r) => r.song_id));
}

/** Positive translation badges without downloading lyric bodies into the grid. */
export async function translatedSongIds(ids) {
  const found = new Set();
  // Chunked: a long id list would overflow the request URL.
  for (let from = 0; from < ids.length; from += 100) {
    const { data, error } = await supabase.from('songs').select('id')
      .in('id', ids.slice(from, from + 100)).not('lyrics_english', 'is', null).neq('lyrics_english', '');
    if (error) return found;
    for (const song of data || []) found.add(song.id);
  }
  return found;
}

/** Shared precomputed chart data; never download the catalogue in the browser. */
export function catalogueStats() {
  return supabase.from('catalogue_stats_snapshot')
    .select('generated_at,payload').eq('id', true).single();
}

/** Contributions stay song-scoped, including anchors beyond deleted final lines. */
export async function songContributions(table, songId, columns) {
  const rows = [];
  for (let from = 0; ; from += PAGE_CAP) {
    const { data, error } = await supabase.from(table).select(columns)
      .eq('song_id', songId).order('id').range(from, from + PAGE_CAP - 1);
    if (error) return { data: null, error };
    rows.push(...data);
    if (data.length < PAGE_CAP) return { data: rows, error: null };
  }
}

/**
 * Candidates for the song page's "More by" / "Related" sections: the primary artist's
 * songs, collaborators' songs, shared-tag songs, plus a small recent pool so a song
 * with no artist or tag overlap still has somewhere to send the reader.
 * Selection itself lives in related.js. Never throws; a failed leg is just empty.
 *
 * ponytail: the fallback pool is recency-gated, not like-ranked; swap in a top-N RPC
 * when likes outgrow what trendingSongs can scan.
 */
export async function relatedCandidates(song) {
  const primary = primaryArtistName(song);
  const collaborators = artistNames(song).filter(name => name !== primary).slice(0, 2);
  const tagged = song.tags?.length
    ? supabase.from('songs').select(CARD_COLUMNS).overlaps('tags', song.tags).limit(30).then(r => r.data || [])
    : Promise.resolve([]);
  const [artist, collab, tag, recent] = await Promise.all([
    primary ? songsByArtist(primary) : { songs: [] },
    Promise.all(collaborators.map(name => songsByArtist(name))),
    tagged,
    listSongs({ pageSize: 24 }),
  ]);
  const artistSongs = artist.songs || [];
  const pool = [...collab.flatMap(r => r.songs || []), ...tag, ...(recent.songs || [])];
  return { artistSongs, pool, translated: await translatedSongIds([...artistSongs, ...pool].map(s => s.id)) };
}

/**
 * Homepage "Trending": curated slugs (src/lib/trending.json) first, then the newest songs.
 *
 * Deliberately NOT user activity (likes, translations, comments, votes): the production
 * database holds QA fixture accounts that own test contributions, and nothing readable from
 * the browser identifies them (the QA tag lives in auth metadata). New songs are different:
 * only admins can write to `songs` (everything else goes through the review queue), so
 * `created_at` cannot be inflated by test accounts. Curation is the authoritative signal.
 * Never throws.
 */
export async function trendingNow({ limit } = {}) {
  const [curated, recent] = await Promise.all([
    curatedSlugs.length
      ? supabase.from('songs').select(CARD_COLUMNS).in('slug', curatedSlugs).then(r => r.data || [])
      : [],
    listSongs({ pageSize: 24 }),
  ]);
  const order = new Map(curatedSlugs.map((slug, i) => [slug, i]));
  curated.sort((a, b) => order.get(a.slug) - order.get(b.slug));
  const songs = pickTrending({ curated, recent: recent.songs, limit });
  return { songs, translated: await translatedSongIds(songs.map(song => song.id)) };
}

/** Existing songs that might be the one being added. Matching/ranking is duplicates.js. Never throws. */
export async function findDuplicateCandidates(titles) {
  const filters = [...new Set(titles.map(title => String(title ?? '').replace(/[(（[【].*$/, '').trim()).filter(title => title.length > 1))]
    .map(title => buildNameFilter(title, { enColumns: ['title_en'], zhColumns: ['title_zh'] })).filter(Boolean);
  if (!filters.length) return [];
  const { data, error } = await supabase.from('songs').select(CARD_COLUMNS).or(filters.join(',')).limit(40);
  if (error) console.error('findDuplicateCandidates failed:', error.message);
  return data || [];
}

/** Publish reviewer-approved translator notes as ordinary line comments. Returns how many failed. */
export async function publishNoteComments(rows) {
  let failed = 0;
  for (const row of rows) {
    const { error } = await supabase.from('line_comments').insert(row);
    if (error) { console.error('note comment failed:', error.message); failed++; }
  }
  return failed;
}

/** Card rows for specific song ids, in the order given. Missing/deleted songs are simply absent. */
let levelsPromise;
/** Build-time [songId, HSK band] pairs (scripts/prerender.cjs). One fetch per session; a failure can retry. */
function songLevels() {
  levelsPromise ||= fetch('/song-levels.json').then(response => {
    if (!response.ok) throw new Error(`song-levels.json ${response.status}`);
    return response.json();
  }).catch(error => { levelsPromise = null; throw error; });
  return levelsPromise;
}

/** Songs whose reading level is at most maxLevel, easiest first, optionally within a topic. */
export async function songsByLevel(maxLevel, { topic = '', page = 0, pageSize = 36 } = {}) {
  let levels;
  try { levels = new Map(await songLevels()); } catch (error) {
    console.error('songsByLevel failed:', error.message);
    return { songs: [], hasMore: false, error };
  }
  const easiestFirst = (a, b) => levels.get(a) - levels.get(b) || a - b;
  const limit = (page + 1) * pageSize;
  if (topic) {
    // Topics are small (≤ a few hundred songs), so fetch the whole topic and filter here.
    const result = await songsForTopic(topic, { pageSize: PAGE_CAP });
    if (result.error) return result;
    const songs = result.songs.filter(song => levels.get(song.id) <= maxLevel)
      .sort((a, b) => easiestFirst(a.id, b.id));
    return { songs: songs.slice(0, limit), hasMore: songs.length > limit };
  }
  const ids = [...levels.keys()].filter(id => levels.get(id) <= maxLevel).sort(easiestFirst);
  const songs = await songsByIds(ids.slice(0, limit));
  if (!songs.length && ids.length) return { songs: [], hasMore: false, error: new Error('songsByIds failed') };
  return { songs, hasMore: ids.length > limit };
}

export async function songsByIds(ids) {
  if (!ids.length) return [];
  const rows = [];
  // Chunked so a long id list can't overflow the request URL.
  for (let from = 0; from < ids.length; from += 100) {
    const { data, error } = await supabase.from('songs').select(CARD_COLUMNS).in('id', ids.slice(from, from + 100));
    if (error) { console.error('songsByIds failed:', error.message); return []; }
    rows.push(...data || []);
  }
  const order = new Map(ids.map((id, i) => [id, i]));
  return rows.sort((a, b) => order.get(a.id) - order.get(b.id));
}

/** Everything the admin health dashboard needs, read-only. Throws on any failed page. */
export async function catalogueHealthData() {
  const all = (table, select) => fetchAllRows(table, select, { strict: true });
  const [songs, artists, songArtists, lineTranslations, lineComments, songComments, likes] = await Promise.all([
    all('songs', '*'), all('artists', 'id,name_en,name_zh'), all('song_artists', 'id,song_id,artist_id,role'),
    all('line_translations', 'id,song_id'), all('line_comments', 'id,song_id'), all('comments', 'id,song_id'),
    all('song_likes', 'song_id'),
  ]);
  const likeCounts = new Map();
  for (const { song_id } of likes) likeCounts.set(song_id, (likeCounts.get(song_id) || 0) + 1);
  return { songs, artists, songArtists, lineTranslations, lineComments, songComments, likeCounts };
}

/** Artists sharing songs with `artistId`, from the structured song_artists junction. Never throws. */
export async function artistCollaborators(artistId, songIds) {
  const links = [];
  for (let from = 0; from < songIds.length; from += 100) {
    const { data, error } = await supabase.from('song_artists')
      .select('song_id, artist_id, artists(id, name_en, name_zh)').in('song_id', songIds.slice(from, from + 100));
    if (error) return [];
    links.push(...data);
  }
  return collaborators(links, artistId);
}

/** Songs with a real English translation column (the homepage "Translated" browse view). */
export async function translatedSongs({ page = 0, pageSize = 36 } = {}) {
  const limit = (page + 1) * pageSize;
  const { data, error } = await supabase.from('songs').select(CARD_COLUMNS)
    .not('lyrics_english', 'is', null).neq('lyrics_english', '')
    .order('created_at', { ascending: false }).range(0, limit - 1);
  if (error) {
    console.error('translatedSongs failed:', error.message);
    return { songs: [], hasMore: false, error };
  }
  return { songs: data || [], hasMore: (data || []).length === limit };
}

/**
 * Songs whose lyrics contain `phrase` (either script), a page at a time. Returns the lyric
 * columns because the explorer extracts matching lines client-side; pages are small (12) so
 * the payload stays modest. Never throws.
 */
export async function songsContainingPhrase(phrase, { page = 0, pageSize = 12 } = {}) {
  const filter = buildNameFilter(phrase, { enColumns: [], zhColumns: ['lyrics_chinese'] });
  if (!filter) return { songs: [], hasMore: false };
  const from = page * pageSize;
  const { data, error } = await supabase.from('songs')
    .select('id, slug, title_zh, title_en, artist_en, artist_zh, lyrics_chinese, lyrics_pinyin, lyrics_english')
    .or(filter).order('id').range(from, from + pageSize); // one extra row tells us whether there is a next page
  if (error) {
    console.error('songsContainingPhrase failed:', error.message);
    return { songs: [], hasMore: false, error };
  }
  return { songs: (data || []).slice(0, pageSize), hasMore: (data || []).length > pageSize };
}

/** A random song slug (covered songs only, so the landing page looks right). Null on failure. */
export async function randomSongSlug() {
  const covered = query => query.neq('cover_url', '');
  const { count, error } = await covered(supabase.from('songs').select('id', { count: 'exact', head: true }));
  if (error || !count) return null;
  const offset = Math.floor(Math.random() * count);
  const { data } = await covered(supabase.from('songs').select('slug')).order('id').range(offset, offset);
  return data?.[0]?.slug ?? null;
}

/**
 * The timing set for one recording of a song (karaoke). Public callers get only verified sets
 * (RLS enforces it too); a reviewer passes `verifiedOnly: false` to also see drafts.
 * Never throws: a missing table (migration not applied yet), a network error or no row all mean "no timing".
 */
export async function songTiming(songId, videoId, { verifiedOnly = true } = {}) {
  if (songId == null || !videoId) return null;
  let query = supabase.from('song_timings')
    .select('cues, offset_ms, source, source_ref, confidence, verified').eq('song_id', songId).eq('youtube_video_id', videoId);
  if (verifiedOnly) query = query.eq('verified', true);
  const { data, error } = await query.maybeSingle();
  if (error) { console.warn('songTiming unavailable:', error.code || error.message); return null; }
  return data;
}

/** Save a reviewed timing set (admin only; RLS decides). Returns `{ error }` with a friendly `message`. */
export async function saveSongTiming(row) {
  const { error } = await supabase.from('song_timings').upsert(row, { onConflict: 'song_id,youtube_video_id' });
  if (!error) return { error: null };
  const missing = error.code === 'PGRST205' || error.code === '42P01' || /song_timings/.test(error.message || '') && /schema cache|does not exist/.test(error.message || '');
  return { error: { ...error, message: missing ? 'The timing table isn’t set up yet (the song_timings migration hasn’t been applied).' : error.message } };
}
