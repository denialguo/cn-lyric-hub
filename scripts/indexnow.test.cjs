const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fingerprint, buildManifest } = require('./indexnow-manifest.cjs');
const { changes, validate, activeManifest, submit, run } = require('./indexnow.cjs');
const url = 'https://cnlyrics.app/song/test';
const manifest = buildManifest({ [url]: fingerprint('lyrics') });
manifest.deployment.url = 'production-test.vercel.app';
manifest.id = fingerprint({ deployment: manifest.deployment, pages: manifest.pages });
const json = data => new Response(JSON.stringify(data));
const fetcher = async address => json(address.endsWith('build-info.json') ? { manifestId: manifest.id, deployment: manifest.deployment } : manifest);
test('fingerprints ignore counters and provenance, retain translations and descriptions', () => {
  assert.equal(fingerprint({ lyrics: 'a', views: 1, updated_at: 'a' }), fingerprint({ lyrics: 'a', views: 2, updated_at: 'b' }));
  assert.notEqual(fingerprint({ lyrics_english: 'a' }), fingerprint({ lyrics_english: 'b' }));
  assert.notEqual(fingerprint({ bio: 'a' }), fingerprint({ bio: 'b' }));
});
test('diff includes additions, changes and removals, excludes unchanged', () => {
  assert.deepEqual(changes({ pages: { a: '1', b: '2', c: '3' } }, { pages: { a: '1', b: '4', d: '5' } }), ['b', 'c', 'd']);
});
test('validate rejects corrupted and foreign manifests', () => {
  assert.equal(validate(manifest), manifest);
  assert.throws(() => validate({ ...manifest, id: 'bad' }));
  const invalid = buildManifest({ 'https://evil.test/': fingerprint('x') });
  assert.throws(() => validate(invalid));
});
test('active deployment must agree with build info and immutable URL', async () => {
  assert.equal((await activeManifest(fetcher)).id, manifest.id);
  await assert.rejects(activeManifest(async address => address.endsWith('build-info.json') ? json({ manifestId: 'stale' }) : json(manifest)), /stale/);
});
test('retries throttling and server/network errors, rejects permanent failures', async () => {
  let calls = 0;
  const waits = [];
  assert.equal(await submit([url], { fetcher: async () => new Response('', { status: ++calls < 3 ? 429 : 202, headers: { 'Retry-After': '2' } }), sleep: async ms => waits.push(ms) }), 202);
  assert.deepEqual(waits, [2000, 2000]);
  await assert.rejects(submit([url], { fetcher: async () => new Response('', { status: 403 }) }), /403/);
  await assert.rejects(submit([url], { fetcher: async () => new Response('', { status: 503 }), sleep: async () => {} }), /exhausted/);
});
test('dry runs and failures never advance state; accepted state survives reruns and deletions', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'indexnow-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stateFile = path.join(dir, 'state.json');
  let posts = 0;
  const accepted = async (address, options) => {
    if (options?.method === 'POST') { posts++; return new Response('', { status: 200 }); }
    return fetcher(address);
  };
  await run({ stateFile, fetcher: accepted, dryRun: true });
  assert.equal(fs.existsSync(stateFile), false);
  await assert.rejects(run({ stateFile, fetcher: async (address, options) => options?.method === 'POST' ? new Response('', { status: 403 }) : fetcher(address) }));
  assert.equal(fs.existsSync(stateFile), false);
  await run({ stateFile, fetcher: accepted });
  assert.equal(posts, 1);
  assert.deepEqual(await run({ stateFile, fetcher: accepted }), []);
  assert.equal(posts, 1);
  const state = JSON.parse(fs.readFileSync(stateFile));
  state.pages['https://cnlyrics.app/song/deleted'] = fingerprint('old');
  fs.writeFileSync(stateFile, JSON.stringify(state));
  await run({ stateFile, fetcher: accepted });
  assert.equal(posts, 2);
  assert.equal(JSON.parse(fs.readFileSync(stateFile)).pages['https://cnlyrics.app/song/deleted'], undefined);
});
test('successful batches persist if a later batch fails, then resume only remaining URLs', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'indexnow-batch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stateFile = path.join(dir, 'state.json');
  const large = buildManifest(Object.fromEntries(Array.from({ length: 1002 }, (_, i) => [`https://cnlyrics.app/song/${i}`, fingerprint(String(i))])));
  large.deployment = manifest.deployment;
  large.id = fingerprint({ deployment: large.deployment, pages: large.pages });
  let calls = 0;
  const mocked = async (address, options) => {
    if (options?.method === 'POST') return new Response('', { status: ++calls === 2 ? 403 : 200 });
    return json(address.endsWith('build-info.json') ? { manifestId: large.id, deployment: large.deployment } : large);
  };
  await assert.rejects(run({ stateFile, fetcher: mocked }), /403/);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(stateFile)).pages).length, 1000);
  assert.equal((await run({ stateFile, fetcher: mocked })).length, 2);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(stateFile)).pages).length, 1002);
});
