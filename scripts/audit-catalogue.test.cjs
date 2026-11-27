const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('the catalogue audit script is read-only', () => {
  // read-all.cjs is the only place these scripts query; it must contain select calls and nothing else.
  for (const file of ['audit-catalogue.cjs', 'read-all.cjs']) {
    const source = fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(source, /\.(insert|update|upsert|delete|rpc)\s*\(/, file);
  }
  assert.match(fs.readFileSync(path.join(__dirname, 'read-all.cjs'), 'utf8'), /\.select\(/);
});

test('the backfill script has no database writes of its own and only passes --write through', () => {
  const source = fs.readFileSync(path.join(__dirname, 'backfill-pinyin.cjs'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(source, /\.(insert|update|upsert|delete|rpc)\s*\(/);
  assert.match(source, /write: options\.write/);
});
