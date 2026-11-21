import { repeatsOriginal } from './multilingual.js';

/**
 * Share-card layout, independent of the DOM: given a `measure(text, font)` function it returns
 * positioned lines for a square card. The canvas renderer and the tests use the same layout.
 */
export const CARD = { size: 1080, pad: 90, brand: 'CN Lyrics' };

/** Greedy wrap: breaks between words for Latin text and between characters for Han. */
export function wrapText(measure, text, maxWidth) {
  const tokens = String(text ?? '').match(/[\p{Script=Han}\u3000-〿＀-￯]|[^\s\p{Script=Han}]+\s*|\s+/gu) || [];
  const lines = [];
  let current = '';
  for (const token of tokens) {
    const next = current + token;
    if (current && measure(next.trimEnd()) > maxWidth) { lines.push(current.trimEnd()); current = token.trimStart(); }
    else current = next;
  }
  if (current.trim()) lines.push(current.trimEnd());
  return lines;
}

const FONT = 'system-ui, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif';

/** @returns { lines: [{ text, font, color, y }], height } — shrinks the lyric text until everything fits. */
export function layoutCard(measureWith, { title, artist, original, pinyin = '', english = '' }) {
  const { size, pad } = CARD;
  const width = size - pad * 2;
  const showEnglish = english.trim() && !repeatsOriginal(original, english);
  for (let zh = 76; zh >= 40; zh -= 6) {
    const specs = [
      { text: original, px: zh, weight: 600, color: '#f8fafc', gap: 26 },
      pinyin.trim() && { text: pinyin, px: Math.round(zh * 0.42), weight: 400, color: '#22d3ee', gap: 30 },
      showEnglish && { text: english, px: Math.round(zh * 0.46), weight: 400, color: '#cbd5e1', gap: 0 },
    ].filter(Boolean);
    const lines = [];
    let y = 330;
    for (const spec of specs) {
      const font = `${spec.weight} ${spec.px}px ${FONT}`;
      for (const text of wrapText(value => measureWith(value, font), spec.text, width)) {
        lines.push({ text, font, color: spec.color, y: y + spec.px });
        y += Math.round(spec.px * 1.35);
      }
      y += spec.gap;
    }
    if (y < size - 260 || zh === 40) return { lines, height: y, title: { text: title, artist } };
  }
  return { lines: [], height: 0, title: { text: title, artist } };
}

/** Plain-text version of the card, for "copy text" and Web Share. */
export const cardText = ({ title, artist, original, pinyin = '', english = '', url }) => [
  `“${original.trim()}”`, pinyin.trim(), english.trim() && !repeatsOriginal(original, english) ? english.trim() : '',
  `— ${title}, ${artist}`, url,
].filter(Boolean).join('\n');

/** Paint the card onto a canvas (browser only). */
export function drawCard(canvas, data) {
  const { size, pad, brand } = CARD;
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, size, size);
  gradient.addColorStop(0, '#0f172a'); gradient.addColorStop(1, '#020617');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#06b6d4'; ctx.fillRect(pad, pad, 64, 6);

  const layout = layoutCard((text, font) => { ctx.font = font; return ctx.measureText(text).width; }, data);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#e2e8f0'; ctx.font = `700 40px ${FONT}`;
  ctx.fillText(clip(ctx, data.title, size - pad * 2), pad, pad + 80);
  ctx.fillStyle = '#94a3b8'; ctx.font = `400 30px ${FONT}`;
  ctx.fillText(clip(ctx, data.artist, size - pad * 2), pad, pad + 130);
  for (const line of layout.lines) { ctx.font = line.font; ctx.fillStyle = line.color; ctx.fillText(line.text, pad, line.y); }
  ctx.fillStyle = '#64748b'; ctx.font = `600 30px ${FONT}`;
  ctx.fillText(`${brand}  ·  ${new URL(data.url).host}`, pad, size - pad);
}

function clip(ctx, text, max) {
  let out = String(text ?? '');
  while (out.length > 1 && ctx.measureText(out).width > max) out = out.slice(0, -2) + '…';
  return out;
}
