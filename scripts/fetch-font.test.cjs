const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { woff2Url } = require('./fetch-font.cjs');

test('the woff2 URL is read from Fontshare CSS, protocol-relative resolved to https', () => {
  const css = `@font-face { font-family: 'General Sans';
    src: url('//cdn.fontshare.com/wf/A/B/C.woff2') format('woff2'), url('//cdn.fontshare.com/wf/A/B/C.woff') format('woff'); }`;
  assert.equal(woff2Url(css), 'https://cdn.fontshare.com/wf/A/B/C.woff2');
  assert.equal(woff2Url('<html>error</html>'), null);
});

test('General Sans is self-hosted and never committed (the font license forbids redistribution)', () => {
  const root = path.join(__dirname, '..');
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /fontshare/);
  assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /^public\/fonts\/$/m);
  assert.match(fs.readFileSync(path.join(root, 'src/index.css'), 'utf8'),
    /@font-face \{\s*font-family: 'General Sans';\s*src: url\('\/fonts\/GeneralSans-Bold\.woff2'\) format\('woff2'\);\s*font-weight: 700;\s*font-style: normal;\s*font-display: block;\s*\}/);
});
