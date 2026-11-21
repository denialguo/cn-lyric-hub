/** The 11-character video id from any common YouTube URL shape, or null. */
export const youtubeId = url => {
  if (!url) return null;
  const match = String(url).match(/^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/);
  return match && match[2].length === 11 ? match[2] : null;
};
