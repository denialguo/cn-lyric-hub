/** The 11-character video id from any common YouTube URL shape, or null. */
export const youtubeId = url => {
  if (!url) return null;
  const match = String(url).match(/^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/);
  return match && /^[A-Za-z0-9_-]{11}$/.test(match[2]) ? match[2] : null;
};

export const videoPosterUrl = id => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
export const videoPosterFrame = 'group relative block aspect-video w-full overflow-hidden rounded-xl border border-slate-800 bg-black';
export const videoPosterImage = 'absolute inset-0 h-full w-full object-cover opacity-80';
