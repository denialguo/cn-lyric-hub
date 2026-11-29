const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
test('all shared and account image branches explicitly declare alt text', () => {
  for (const folder of ['src/components', 'src/pages']) {
    for (const file of fs.readdirSync(folder).filter(name => name.endsWith('.jsx'))) {
      const source = fs.readFileSync(path.join(folder, file), 'utf8');
      for (const match of source.matchAll(/<img\b[\s\S]*?\/>/g)) assert.match(match[0], /\balt\s*=/, `${folder}/${file}: ${match[0]}`);
    }
  }
});
