import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectHtml } from './audit-live-seo.mjs';

test('inspectHtml extracts the SEO facts the live audit checks', () => {
  const html = `<html><head><title>Song &amp; Pinyin | CN Lyrics</title>
    <meta data-rh="true" name="description" content="A &quot;line&quot;" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="https://cnlyrics.app/song/a-b" data-rh="true" />
    <script id="prerender-data" type="application/json">{"type":"song","key":"a-b","data":{}}</script>
    <script type="application/ld+json" data-rh="true">{"@type":"BreadcrumbList","itemListElement":[{"item":"https://cnlyrics.app/artist/A"}]}</script>
  </head><body><div id="root"><main><h1 class="x">Song</h1><a href="/song/c">c</a><p>lyrics</p></main></div>
  </body></html>`;
  const info = inspectHtml(html);
  assert.equal(info.title, 'Song & Pinyin | CN Lyrics');
  assert.equal(info.description, 'A "line"');
  assert.equal(info.robots, 'index, follow');
  assert.equal(info.canonical, 'https://cnlyrics.app/song/a-b');
  assert.equal(info.canonicalCount, 1);
  assert.equal(info.h1, 'Song');
  assert.equal(info.prerenderKey, 'a-b');
  assert.deepEqual(info.jsonLdUrls, ['https://cnlyrics.app/artist/A']);
  assert.equal(info.links, 1);
  assert.equal(info.textLength, 'Songclyrics'.length);
});

test('inspectHtml reports an empty SPA shell as having no content', () => {
  const info = inspectHtml('<html><head><title>CN Lyrics</title></head><body><div id="root"></div></body></html>');
  assert.equal(info.canonical, null);
  assert.equal(info.h1, null);
  assert.equal(info.textLength, 0);
});

test('inspectHtml confirms the first lyric line is in the initial HTML, not only in the JSON snapshot', () => {
  const data = JSON.stringify({ type: 'song', key: 'k', data: { lyrics_chinese: "\n  I'm here & ready \n第二行" } });
  const page = body => `<html><head><script id="prerender-data" type="application/json">${data}</script></head><body><div id="root">${body}</div>\n</body></html>`;
  assert.equal(inspectHtml(page('<p>I&#39;m here &amp; ready</p>')).lyricInHtml, true);
  assert.equal(inspectHtml(page('<p>something else</p>')).lyricInHtml, false);
});
