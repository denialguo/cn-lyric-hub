import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isChunkError, mayAutoReload, reloadOnce, RELOAD_KEY } from './chunkRecovery.js';

test('recognises the browsers\' dynamic-import failure messages and nothing else', () => {
  for (const message of ['Failed to fetch dynamically imported module: https://x/a.js', 'error loading dynamically imported module', 'Importing a module script failed.', 'Loading chunk 12 failed.'])
    assert.equal(isChunkError(new Error(message)), true, message);
  assert.equal(isChunkError(Object.assign(new Error('x'), { name: 'ChunkLoadError' })), true);
  assert.equal(isChunkError(new Error('Cannot read properties of undefined')), false);
  assert.equal(isChunkError(null), false);
});

test('auto reload is allowed once per window and never loops', () => {
  assert.equal(mayAutoReload(null, 1000), true);
  assert.equal(mayAutoReload(1000, 2000), false);
  assert.equal(mayAutoReload(1000, 1000 + 61_000), true);
});

test('reloadOnce reloads the first time, then refuses; broken storage refuses', () => {
  const data = new Map();
  const storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  let reloads = 0;
  assert.equal(reloadOnce(storage, () => reloads++, 5000), true);
  assert.equal(reloadOnce(storage, () => reloads++, 6000), false);
  assert.equal(reloads, 1);
  assert.equal(data.get(RELOAD_KEY), '5000');
  assert.equal(reloadOnce({ getItem() { throw new Error('denied'); } }, () => reloads++, 1), false);
  assert.equal(reloads, 1);
});
