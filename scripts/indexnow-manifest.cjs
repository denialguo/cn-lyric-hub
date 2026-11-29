const { createHash } = require('node:crypto');
const { execSync } = require('node:child_process');
// Hydration data includes private provenance and operational fields that do not change a page.
const ignored = new Set(['created_at', 'updated_at', 'source', 'user_id', 'submitted_by', 'last_edited_by', 'likes', 'views', 'like_count', 'view_count']);
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().filter(key => !ignored.has(key)).map(key => [key, stable(value[key])]));
  return value;
}
const fingerprint = value => createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
function localCommit() {
  try { return execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return 'local'; }
}
function buildManifest(pages) {
  const deployment = { commit: process.env.VERCEL_GIT_COMMIT_SHA || localCommit(), url: process.env.VERCEL_URL || null };
  return { version: 1, deployment, id: fingerprint({ deployment, pages }), pages };
}
module.exports = { fingerprint, buildManifest };
