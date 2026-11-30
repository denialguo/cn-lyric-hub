import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverSrc } from './covers.js';

test('Apple covers are resized to WebP; other hosts and empty values pass through', () => {
  const apple = 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/2d/a5/54/2da5544e/6923356189974.jpg/600x600bb.jpg';
  assert.equal(coverSrc(apple, 320), 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/2d/a5/54/2da5544e/6923356189974.jpg/320x320bb.webp');
  assert.equal(coverSrc(coverSrc(apple, 320), 400), apple.replace('600x600bb.jpg', '400x400bb.webp'));
  for (const other of ['https://i.scdn.co/image/ab67616d00001e02a1f2', 'https://covers.test/album.jpg', '', null, undefined]) {
    assert.equal(coverSrc(other, 320), other);
  }
});
