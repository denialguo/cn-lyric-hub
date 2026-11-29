// Audit every generated indexable page without changing catalogue records.
import fs from 'node:fs';
import path from 'node:path';
import { inspectHtml } from './audit-live-seo.mjs';
import { metaWidth } from '../src/lib/pageMeta.js';
const manifest = JSON.parse(fs.readFileSync('dist/indexnow-manifest.json'));
const pages = Object.keys(manifest.pages).map(url => {
  const route = decodeURIComponent(new URL(url).pathname);
  const file = path.join('dist', route === '/' ? 'index.html' : `${route}.html`);
  const { title, description } = inspectHtml(fs.readFileSync(file, 'utf8'));
  return { url, title, description, titleLength: Array.from(title).length, titleWidth: metaWidth(title), descriptionLength: Array.from(description).length, descriptionWidth: metaWidth(description) };
});
const duplicates = field => pages.filter((p, i) => pages.findIndex(other => other[field] === p[field]) !== i).map(p => p.url);
const summary = list => ({ pages: list.length, titlesOver60: list.filter(p => p.titleLength > 60).length, descriptionsUnder120: list.filter(p => p.descriptionLength < 120).length, descriptionsOver160: list.filter(p => p.descriptionLength > 160).length });
const report = { all: summary(pages), songs: summary(pages.filter(p => new URL(p.url).pathname.startsWith('/song/'))), duplicateTitles: duplicates('title'), duplicateDescriptions: duplicates('description'), exceptions: pages.filter(p => p.titleLength > 60 || p.descriptionLength > 160) };
console.log(JSON.stringify(report, null, 2));
if (report.duplicateTitles.length || report.duplicateDescriptions.length) process.exitCode = 1;
