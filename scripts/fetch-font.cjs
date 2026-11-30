/**
 * Fetches General Sans Bold (the homepage heading font) into public/fonts before the build.
 *
 * Why self-host: served from Fontshare it always swaps in late (font-display: swap), so the
 * prerendered heading first paints in the system font and React's heading, drawn later in the
 * wider General Sans, counts as a new, later LCP. Same-origin, preloaded and `font-display: block`
 * (src/index.css), the heading's first paint is already in this font.
 *
 * The ITF Free Font License allows self-hosting on our own site but not redistribution, and this
 * repo is public: the file is fetched at build time and gitignored, never committed.
 * Fail-soft: without it the heading falls back to the system font; the build carries on.
 */
const fs = require('fs');
const path = require('path');

const CSS_URL = 'https://api.fontshare.com/v2/css?f[]=general-sans@700&display=swap';
const OUT = path.join(__dirname, '..', 'public', 'fonts', 'GeneralSans-Bold.woff2');

/** The woff2 source in Fontshare's @font-face CSS (protocol-relative there). */
const woff2Url = css => {
  const match = /url\('([^']+\.woff2)'\)/.exec(css);
  return match ? new URL(match[1], CSS_URL).href : null;
};

async function fetchFont() {
  if (fs.existsSync(OUT)) return;
  try {
    const css = await fetch(CSS_URL, { signal: AbortSignal.timeout(15000) }).then(response => response.text());
    const url = woff2Url(css);
    if (!url) throw new Error('no woff2 in the Fontshare CSS');
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.subarray(0, 4).toString('latin1') !== 'wOF2') throw new Error('response is not a woff2 file');
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, bytes);
    console.log(`Fetched General Sans Bold (${bytes.length} bytes)`);
  } catch (error) {
    console.warn(`⚠️  General Sans not fetched (${error.message}); the homepage heading will use the system font.`);
  }
}

if (require.main === module) fetchFont();
module.exports = { woff2Url };
