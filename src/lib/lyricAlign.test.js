import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignLyrics, classifyAlignment, charSimilarity } from './lyricAlign.js';

const src = (...rows) => rows.map(([time, text]) => ({ time, text }));
const byLine = result => Object.fromEntries(result.cues.map(cue => [cue.line, cue]));

const SONG = ['天空很蓝', '风吹过来', '我爱你', '直到永远'];
const SONG_SRC = src([10, '天空很蓝'], [14, '风吹过来'], [18, '我爱你'], [22, '直到永远']);

test('exact lines align with full confidence and a strong whole-song score', async () => {
  const out = await alignLyrics(SONG, SONG_SRC);
  assert.deepEqual(out.cues.map(c => [c.line, c.time]), [[0, 10], [1, 14], [2, 18], [3, 22]]);
  assert.ok(out.cues.every(c => c.confidence >= 0.99 && c.match === 'exact'));
  assert.equal(classifyAlignment(out), 'high');
  assert.deepEqual(out.unmatched, []);
});

test('punctuation, whitespace and case do not matter', async () => {
  const out = await alignLyrics(['Hello, 世界!', '再见  朋友'], src([1, 'hello 世界'], [5, '再见，朋友。']));
  assert.deepEqual(out.cues.map(c => c.line), [0, 1]);
  assert.ok(out.cues.every(c => c.match === 'exact'));
});

test('Simplified vs Traditional counts as a match without touching either text', async () => {
  const out = await alignLyrics(['我爱你', '风吹过来'], src([3, '我愛你'], [7, '風吹過來']));
  assert.deepEqual(out.cues.map(c => c.line), [0, 1]);
  assert.ok(out.cues.every(c => c.confidence >= 0.99));
});

test('English mixed into Chinese lines still aligns', async () => {
  const out = await alignLyrics(['Baby 别走', 'I love you 真的'], src([2, 'baby 别走'], [6, 'I love you 真的']));
  assert.deepEqual(out.cues.map(c => c.line), [0, 1]);
});

test('repeated chorus keeps chronological order', async () => {
  const canonical = ['A线', 'B线', 'C线', 'A线', 'B线', 'C线'].map(x => x.replace('线', '歌词线'));
  const source = src([1, 'A歌词线'], [2, 'B歌词线'], [3, 'C歌词线'], [11, 'A歌词线'], [12, 'B歌词线'], [13, 'C歌词线']);
  const out = await alignLyrics(canonical, source);
  assert.deepEqual(out.cues.map(c => c.time), [1, 2, 3, 11, 12, 13]);
  assert.deepEqual(out.cues.map(c => c.line), [0, 1, 2, 3, 4, 5]);
});

test('adjacent repeated lines each get their own time', async () => {
  const out = await alignLyrics(['啦啦啦啦啦', '啦啦啦啦啦', '啦啦啦啦啦', '结束了吧'], src([1, '啦啦啦啦啦'], [3, '啦啦啦啦啦'], [5, '啦啦啦啦啦'], [8, '结束了吧']));
  assert.deepEqual(out.cues.map(c => c.time), [1, 3, 5, 8]);
});

test('a repeated line the source dropped is flagged as ambiguous, not trusted', async () => {
  const out = await alignLyrics(['啦啦啦啦啦', '啦啦啦啦啦', '啦啦啦啦啦', '结束了吧'], src([1, '啦啦啦啦啦'], [3, '啦啦啦啦啦'], [8, '结束了吧']));
  assert.equal(out.unmatched.length, 1);
  assert.ok(out.cues.some(c => c.repeat && c.confidence <= 0.75));
});

test('a canonical line missing from the source stays unstamped', async () => {
  const out = await alignLyrics(SONG, src([10, '天空很蓝'], [18, '我爱你'], [22, '直到永远']));
  assert.deepEqual(out.unmatched, [1]);
  assert.deepEqual(byLine(out)[2].time, 18);
});

test('extra source lines (credits, translations, ad-libs) are skipped', async () => {
  const out = await alignLyrics(SONG, src([0, '作词 : 某人'], [10, '天空很蓝'], [10, 'The sky is so blue'], [14, '风吹过来'], [18, '我爱你'], [22, '直到永远']));
  assert.deepEqual(out.cues.map(c => c.line), [0, 1, 2, 3]);
  assert.ok(out.warnings.some(w => /credit/.test(w)));
  assert.equal(byLine(out)[0].time, 10);
});

test('1 source line = 2 canonical lines: first is timed, second is a low-confidence estimate', async () => {
  const out = await alignLyrics(['我们一起走', '走向远方的路', '再见'], src([10, '我们一起走走向远方的路'], [20, '再见']));
  const cues = byLine(out);
  assert.equal(cues[0].time, 10);
  assert.equal(cues[1].match, 'split');
  assert.ok(cues[1].time > 10 && cues[1].time < 20 && cues[1].confidence <= 0.6);
  assert.ok(out.uncertain.includes(1));
  assert.equal(cues[2].time, 20);
});

test('2 source lines = 1 canonical line: timed at the first', async () => {
  const out = await alignLyrics(['我们一起走走向远方的路', '再见'], src([10, '我们一起走'], [14, '走向远方的路'], [20, '再见']));
  const cues = byLine(out);
  assert.equal(cues[0].time, 10);
  assert.equal(cues[0].match, 'merge');
  assert.equal(cues[1].time, 20);
});

test('a slight typo is fuzzy and flagged for review when it is big enough', async () => {
  const typo = await alignLyrics(['我爱你一万年'], src([4, '我爱你一万午']));
  assert.equal(typo.cues[0].match, 'fuzzy');
  assert.ok(typo.cues[0].confidence > 0.7 && typo.cues[0].confidence < 1);
  const bigger = await alignLyrics(['我爱你一万年啊'], src([4, '我爱你一万午吧']));
  assert.ok(bigger.cues[0].confidence < 0.8);
  assert.deepEqual(bigger.uncertain, [0]);
});

test('homophone differences are credited through pinyin but never treated as exact', async () => {
  const out = await alignLyrics(['在一起走吧'], src([4, '再一起走吧']));
  assert.ok(out.cues[0].confidence < 1 && out.cues[0].confidence >= 0.7);
});

test('the wrong recording (different lyrics) fails safely', async () => {
  const out = await alignLyrics(SONG, src([5, '月亮代表我的心'], [9, '你问我爱你有多深'], [14, '我爱你有几分'], [18, '星期一到星期天']));
  assert.equal(classifyAlignment(out), 'unusable');
  assert.ok(out.stats.confidence < 0.4);
});

test('cues past the recording duration are dropped with a warning', async () => {
  const out = await alignLyrics(SONG, src([10, '天空很蓝'], [14, '风吹过来'], [18, '我爱你'], [400, '直到永远']), { duration: 200 });
  assert.deepEqual(out.unmatched, [3]);
  assert.ok(out.warnings.some(w => /after the end/.test(w)));
});

test('empty and absent sources return no cues and a warning', async () => {
  for (const source of [[], null, undefined, src([1, ''], [2, '   '])]) {
    const out = await alignLyrics(SONG, source);
    assert.deepEqual(out.cues, []);
    assert.equal(out.unmatched.length, 4);
    assert.ok(out.warnings.length);
    assert.equal(classifyAlignment(out), 'unusable');
  }
});

test('out-of-order timestamps are sorted and reported', async () => {
  const out = await alignLyrics(SONG, src([18, '我爱你'], [10, '天空很蓝'], [22, '直到永远'], [14, '风吹过来']));
  assert.deepEqual(out.cues.map(c => c.line), [0, 1, 2, 3]);
  assert.ok(out.warnings.some(w => /out of order/.test(w)));
});

test('duplicate timestamps lower confidence instead of being trusted', async () => {
  const out = await alignLyrics(['天空很蓝', '风吹过来'], src([10, '天空很蓝'], [10, '风吹过来']));
  assert.ok(out.cues.every(c => c.confidence <= 0.5));
  assert.ok(out.warnings.some(w => /share a timestamp/.test(w)));
});

test('an instrumental intro (blank source marker) is ignored', async () => {
  const out = await alignLyrics(SONG, src([0, ''], [30, '天空很蓝'], [34, '风吹过来'], [38, '我爱你'], [42, '直到永远']));
  assert.equal(byLine(out)[0].time, 30);
});

test('a song with no lyrics, and blank canonical lines, are handled', async () => {
  const empty = await alignLyrics(['', '  '], SONG_SRC);
  assert.deepEqual(empty.cues, []);
  const gaps = await alignLyrics(['天空很蓝', '', '风吹过来'], src([1, '天空很蓝'], [5, '风吹过来']));
  assert.deepEqual(gaps.cues.map(c => c.line), [0, 2]);
});

test('canonical lines are never mutated and no external text leaves the module', async () => {
  const canonical = ['我愛你 (oh)', '風吹過來'];
  const copy = [...canonical];
  const out = await alignLyrics(canonical, src([1, '我爱你'], [4, '风吹过来']));
  assert.deepEqual(canonical, copy);
  assert.ok(!JSON.stringify(out).includes('风吹过来'));
  assert.equal(out.cues.length, 2);
});

test('charSimilarity is symmetric and bounded', () => {
  assert.equal(charSimilarity('abc', 'abc'), 1);
  assert.equal(charSimilarity('', 'abc'), 0);
  assert.equal(charSimilarity('abcd', 'abxd'), charSimilarity('abxd', 'abcd'));
});
