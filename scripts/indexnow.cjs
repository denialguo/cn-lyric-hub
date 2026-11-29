// Deployment-aware submissions. State lives on a dedicated Git branch in CI, never in a cache.
const fs = require('node:fs');
const { fingerprint } = require('./indexnow-manifest.cjs');
const origin = 'https://cnlyrics.app';
const key = 'cf253a099c95f7ae9d2b54800ad07809';
function validate(manifest) {
  if (manifest?.version !== 1 || !manifest.deployment?.commit || !manifest.pages || !Object.keys(manifest.pages).length || manifest.id !== fingerprint({ deployment: manifest.deployment, pages: manifest.pages })) throw new Error('Invalid manifest');
  for (const [url, hash] of Object.entries(manifest.pages)) {
    const parsed = new URL(url);
    if (parsed.origin !== origin || parsed.search || parsed.hash || !/^[a-f0-9]{64}$/.test(hash)) throw new Error(`Invalid page: ${url}`);
  }
  return manifest;
}
function changes(previous, current) {
  return [...new Set([...Object.keys(current.pages), ...Object.keys(previous.pages)])].sort().filter(url => previous.pages[url] !== current.pages[url]);
}
async function getJson(url, fetcher) {
  const response = await fetcher(url, { cache: 'no-store', signal: AbortSignal.timeout(30_000), headers: new URL(url).hostname.endsWith('.vercel.app') && process.env.VERCEL_PROTECTION_BYPASS ? { 'x-vercel-protection-bypass': process.env.VERCEL_PROTECTION_BYPASS } : {} });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
}
async function activeManifest(fetcher = fetch) {
  const manifest = validate(await getJson(`${origin}/indexnow-manifest.json`, fetcher));
  const info = await getJson(`${origin}/build-info.json`, fetcher);
  if (info.manifestId !== manifest.id || JSON.stringify(info.deployment) !== JSON.stringify(manifest.deployment)) throw new Error('Production deployment changed or manifest is stale');
  // An immutable deployment must publish exactly the manifest served by the production alias.
  const host = manifest.deployment.url;
  if (!host || !/^[a-z0-9-]+\.vercel\.app$/.test(host)) throw new Error('Missing immutable Vercel deployment URL');
  const immutable = validate(await getJson(`https://${host}/indexnow-manifest.json`, fetcher));
  if (immutable.id !== manifest.id) throw new Error('Production manifest differs from immutable deployment');
  return manifest;
}
async function submit(urls, { fetcher = fetch, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  for (let attempt = 0; attempt < 5; attempt++) {
    let response;
    try {
      response = await fetcher('https://api.indexnow.org/IndexNow', { method: 'POST', signal: AbortSignal.timeout(30_000), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ host: 'cnlyrics.app', key, keyLocation: `${origin}/${key}.txt`, urlList: urls }) });
    } catch (error) { if (attempt === 4) throw error; }
    if (response && [200, 202].includes(response.status)) return response.status;
    if (response && response.status !== 429 && response.status < 500) throw new Error(`IndexNow rejected batch: ${response.status}`);
    if (attempt === 4) throw new Error(`IndexNow retries exhausted: ${response?.status}`);
    const retry = response?.headers.get('retry-after');
    const delay = retry ? (/^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now()) : 1000 * 2 ** attempt;
    // Let the next scheduled run retry very long server-requested delays.
    if (delay > 60_000) throw new Error(`IndexNow retry deferred: ${retry}`);
    await sleep(Math.max(1000, delay || 0));
  }
}
async function run({ stateFile, dryRun = false, fetcher = fetch, save = state => { fs.mkdirSync(require('node:path').dirname(stateFile), { recursive: true }); fs.writeFileSync(`${stateFile}.tmp`, JSON.stringify(state)); fs.renameSync(`${stateFile}.tmp`, stateFile); } }) {
  const current = await activeManifest(fetcher);
  const previous = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : { version: 1, pages: {} };
  if (previous.version !== 1 || !previous.pages) throw new Error('Invalid submission state');
  const urls = changes(previous, current);
  console.log(JSON.stringify({ deployment: current.deployment, changed: urls.length, removed: urls.filter(url => !current.pages[url]).length, dryRun }));
  if (dryRun) return urls;
  for (let offset = 0; offset < urls.length; offset += 1000) {
    const active = await activeManifest(fetcher);
    if (active.id !== current.id) throw new Error('Production changed during submission; retry next run');
    const batch = urls.slice(offset, offset + 1000);
    const status = await submit(batch, { fetcher });
    for (const url of batch) {
      if (current.pages[url]) previous.pages[url] = current.pages[url];
      else delete previous.pages[url];
    }
    previous.lastSubmission = { manifestId: current.id, deployment: current.deployment, status };
    save(previous);
    console.log(`Accepted ${batch.length} URLs (${status})`);
  }
  return urls;
}
module.exports = { validate, changes, activeManifest, submit, run };
if (require.main === module) run({ stateFile: process.env.INDEXNOW_STATE_FILE || '/tmp/cnlyrics-indexnow-state.json', dryRun: process.argv.includes('--dry-run') }).catch(error => { console.error(error.message); process.exitCode = 1; });
