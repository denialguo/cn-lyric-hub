/** Accept seconds or M:SS with fractional seconds, without permissive partial parsing. */
export function practiceTime(value) {
  const text = String(value).trim();
  if (/^\d{1,6}(?:\.\d{1,3})?$/.test(text)) return Number(text);
  const match = text.match(/^(\d{1,4}):([0-5]\d(?:\.\d{1,3})?)$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

export function practiceRange(a, b, duration = 0) {
  const start = practiceTime(a), end = practiceTime(b);
  if (start === null || end === null) return { error: 'Enter start and end times as M:SS or seconds.' };
  if (end - start < 1) return { error: 'End must be at least one second after start.' };
  if (Number.isFinite(duration) && duration > 0 && end > duration) return { error: 'End must be within the video.' };
  return { start, end, error: '' };
}
