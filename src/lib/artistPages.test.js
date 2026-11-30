import { test } from 'node:test';
import assert from 'node:assert/strict';
import { artistPages, canonicalArtistName, findArtistRow } from './artistPages.js';
import { creditedTo, hasArtistPage } from './related.js';

const rows = [
  { id: 'a', name_en: 'Faye Wong', name_zh: '王菲', slug: 'faye-wong' },
  { id: 'b', name_en: 'A-Lin', name_zh: '黄丽玲', slug: 'a-lin' },
  { id: 'c', name_en: 'Li Jiawei', name_zh: '李佳薇', slug: 'li-jiawei' },
];
const song = (id, artist_en, artist_zh) => ({ id, slug: `s${id}`, artist_en, artist_zh });

test('a Chinese-name page that duplicates an English page is canonical to it (either script)', () => {
  const songs = [song(1, 'Faye Wong', '王菲'), song(2, 'A-Lin', '黃麗玲'), song(3, '', '李佳薇'), song(4, 'Silence Wang, By2', '汪苏泷, By2')];
  const pages = artistPages(songs, rows);
  assert.equal(pages.get('王菲').canonical, 'Faye Wong');
  assert.equal(pages.get('黃麗玲').canonical, 'A-Lin'); // Traditional credit, Simplified row
  assert.equal(pages.get('Faye Wong').canonical, 'Faye Wong');
  assert.equal(pages.get('Faye Wong').alias, '王菲');
  // No English page exists for Li Jiawei, so the Chinese page stays canonical.
  assert.equal(pages.get('李佳薇').canonical, '李佳薇');
  // Different artists who share one duet are not merged.
  assert.equal(pages.get('Silence Wang').canonical, 'Silence Wang');
  assert.equal(pages.get('By2').canonical, 'By2');
});

test('canonical needs the English page to exist among these songs, and never chains', () => {
  const faye = rows[0];
  assert.equal(canonicalArtistName('王菲', faye, [song(1, '', '王菲')]), '王菲');
  assert.equal(canonicalArtistName('王菲', faye, [song(1, 'Faye Wong', '王菲')]), 'Faye Wong');
  assert.equal(canonicalArtistName('Faye Wong', faye, [song(1, 'Faye Wong', '王菲')]), 'Faye Wong');
  assert.equal(canonicalArtistName('Jay Chou & The Drifters', null, []), 'Jay Chou & The Drifters');
});

test('artist rows match by either name, either script, or slug', () => {
  assert.equal(findArtistRow('黃麗玲', rows)?.id, 'b');
  assert.equal(findArtistRow('faye wong', rows)?.id, 'a');
  assert.equal(findArtistRow('Joey Yung', rows), null);
});

test('placeholder credits get no artist page; credit matching follows artistNames', () => {
  assert.equal(hasArtistPage('Unverified performer'), false);
  assert.equal(hasArtistPage('Unknown'), false);
  assert.equal(hasArtistPage('Joey Yung'), true);
  assert.equal(artistPages([song(9, 'Unverified performer', '')], rows).size, 0);
  const duet = song(5, 'Jay Chou & The Drifters', '周杰倫、浪花兄弟');
  assert.equal(creditedTo(duet, new Set(['Jay Chou & The Drifters'])), true);
  assert.equal(creditedTo(duet, new Set(['Jay Chou'])), false);
});
