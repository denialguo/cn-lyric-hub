import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

let server, VideoEmbed;
before(async () => {
  server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false } });
  VideoEmbed = (await server.ssrLoadModule('/src/components/VideoEmbed.jsx')).default;
});
after(() => server?.close());

test('the YouTube player is not loaded until the reader asks for it', () => {
  const html = renderToStaticMarkup(createElement(VideoEmbed, { videoId: 'hX9S94XsySk', title: 'Hong Kong music video' }));
  assert.doesNotMatch(html, /<iframe/);
  assert.match(html, /<button[^>]*aria-label="Play Hong Kong music video"/);
  assert.match(html, /src="https:\/\/i\.ytimg\.com\/vi\/hX9S94XsySk\/hqdefault\.jpg"/);
});
