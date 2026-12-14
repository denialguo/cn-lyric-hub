// Local evaluation only. Validate the links against the actual built catalogue,
// then serve the existing build without writing to dist or enabling Supabase writes.
import { readFileSync } from 'node:fs';
import { loadEnv, preview } from 'vite';
import { recordings, recordingFor } from '../src/lib/recordings.js';

const host = '127.0.0.1';
const port = 5217;
const origin = 'http://' + host + ':' + port;
const api = loadEnv('production', process.cwd()).VITE_SUPABASE_URL;
if (!api) throw new Error('Set VITE_SUPABASE_URL to the public endpoint used for npm run build.');
const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

const rows = Object.entries(recordings).map(([slug, entry]) => {
  const html = readFileSync('dist/song/' + slug + '.html', 'utf8');
  const snapshot = html.match(/<script id="prerender-data" type="application\/json">(.+?)<\/script>/s);
  const song = JSON.parse(snapshot[1]).data;
  const record = recordingFor(song);
  if (!record || record.sections.length !== Object.keys(entry.sections).length ||
      record.sections.some(section => section.hash !== entry.sections[section.label] || !html.includes('id="' + section.hash.slice(1) + '"')) ||
      record.links.some(link => !html.includes('href="' + link.href + '"'))) {
    throw new Error('Review recording and section anchors for ' + slug + ' and rebuild.');
  }
  return '<a href="/song/' + slug + '">' +
    (song.cover_url ? '<img alt="" src="' + escape(song.cover_url) + '">' : '') +
    '<span>' + escape(record.title) + '<small>' + escape(song.artist_en) + ' · ' + record.year + '</small></span>' +
    '<em>' + (record.inferred ? 'Likely ' : '') + escape(record.language) + '</em></a>';
});
const index = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<title>CN Lyrics · Recording pilot</title><style>body{font:16px system-ui;background:#020617;color:white;max-width:720px;margin:4vh auto;padding:16px}' +
  'a{display:flex;align-items:center;gap:14px;padding:12px 0;border-top:1px solid #25354b;color:white;text-decoration:none}a:hover,em{color:#36ddf5}' +
  'img{width:50px;height:50px;border-radius:7px;object-fit:cover;background:#182230}small{display:block;margin-top:5px;color:#a4b2cb}' +
  'em{font:13px system-ui;margin-left:auto;text-align:right}</style><main><h1>Recording pilot</h1>' + rows.join('') + '</main></html>';

const guard = {
  name: 'local-recording-preview',
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      const { pathname } = new URL(req.url, origin);
      res.setHeader('Content-Security-Policy', "connect-src 'self'");
      if (!['GET', 'HEAD'].includes(req.method) || pathname.startsWith('/auth/') || pathname.startsWith('/rest/v1/rpc/')) {
        res.writeHead(405);
        return res.end();
      }
      if (pathname === '/pilot') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(index);
      }
      // Route public database reads through this same local guard.
      if (/^\/assets\/[a-zA-Z0-9_.-]+\.js$/.test(pathname)) {
        const script = readFileSync('dist' + pathname, 'utf8');
        if (script.includes(api)) {
          res.writeHead(200, { 'Content-Type': 'text/javascript' });
          return res.end(script.replaceAll(api, origin));
        }
      }
      next();
    });
  },
};
await preview({ plugins: [guard], preview: {
  host, port, strictPort: true, proxy: { '/rest/v1/': { target: api, changeOrigin: true } },
} });
console.log('Read-only recording pilot at ' + origin + '/pilot');
