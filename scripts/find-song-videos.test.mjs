import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('discovery rejects publishing flags and unbounded batches before making requests', () => {
  for (const args of [['--write'], ['--publish'], ['--limit', '101'], ['--limit', '0']]) {
    const result = spawnSync(process.execPath, ['scripts/find-song-videos.mjs', ...args], { encoding: 'utf8', timeout: 5000 });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /no database write mode|must be 1–100/);
  }
});
