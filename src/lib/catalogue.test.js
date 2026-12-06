import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCatalogue, cataloguePage } from './catalogue.js';

test('topic counts are based on unique tags per published song, preserving exact names', () => {
  const catalogue = buildCatalogue([
    { slug: 'a', tags: ['Love', 'Love', 'Family, (Home)', '音樂', '', null] },
    { slug: 'b', tags: ['Love', 'Friendship'] },
    { slug: 'c', tags: 'Love' },
    { tags: ['Hidden'] },
  ]);
  assert.equal(catalogue.topics.find(topic => topic.name === 'Love').count, 2);
  assert.equal(catalogue.topics.find(topic => topic.name === 'Family, (Home)').count, 1);
  assert.equal(catalogue.topics.find(topic => topic.name === '音樂').count, 1);
  assert.equal(catalogue.topics.some(topic => topic.name === 'Hidden'), false);
  assert.equal(catalogue.topics.some(topic => !topic.name), false);
  assert.deepEqual(cataloguePage(catalogue, 'home').topics, catalogue.topics);
  assert.deepEqual(cataloguePage({ songs: [], artists: [] }, 'home').topics, [], 'Older cached catalogue snapshots remain usable');
});
