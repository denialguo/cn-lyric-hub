/**
 * The catalogue fingerprint a build was made from: song count + newest songs.updated_at.
 * prerender writes it to dist/build-info.json; publish-check compares the live file with the
 * database to decide whether production's static snapshot is stale.
 */
const { fetchRows } = require('./build-fetch.cjs');
const { fingerprint } = require('./indexnow-manifest.cjs');

function contentVersion(rows) {
  const times = rows.map(row => Date.parse(row.updated_at || '')).filter(Number.isFinite);
  return { songs: rows.length, latestSongUpdate: times.length ? new Date(Math.max(...times)).toISOString() : null };
}

async function readContentVersion(url, key) {
  let rows = [];
  for (let from = 0; ; from += 1000) {
    const page = await fetchRows(`${url}/rest/v1/songs?select=id,updated_at&order=id.asc`,
      { apikey: key, Authorization: `Bearer ${key}`, Range: `${from}-${from + 999}` });
    rows = rows.concat(page);
    if (page.length < 1000) break;
  }
  const artistData = {};
  for (const [table, select] of [['artists', 'id,name_en,name_zh'], ['song_artists', 'id,song_id,artist_id']]) {
    artistData[table] = [];
    for (let from = 0; ; from += 1000) {
      const page = await fetchRows(`${url}/rest/v1/${table}?select=${select}&order=id.asc`,
        { apikey: key, Authorization: `Bearer ${key}`, Range: `${from}-${from + 999}` });
      artistData[table].push(...page);
      if (page.length < 1000) break;
    }
  }
  return { ...contentVersion(rows), catalogueFingerprint: fingerprint({ rows: rows.map(row => ({ id: row.id, modified: row.updated_at })), artistData }) };
}

/**
 * 'current' (snapshot matches), 'wait' (changed, but edits are still landing: batch them), or
 * 'publish'. The quiet period is the debounce: a burst of edits becomes one deployment.
 */
function publishDecision({ live, db, now = Date.now(), quietMinutes = 20 }) {
  const stale = !live || (db.catalogueFingerprint && live.catalogueFingerprint !== db.catalogueFingerprint) || live.songs !== db.songs || Date.parse(db.latestSongUpdate || 0) > Date.parse(live.latestSongUpdate || 0);
  if (!stale) return 'current';
  if (db.latestSongUpdate && now - Date.parse(db.latestSongUpdate) < quietMinutes * 60_000) return 'wait';
  return 'publish';
}

module.exports = { contentVersion, readContentVersion, publishDecision };
