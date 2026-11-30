import { useState } from 'react';
import { Play } from 'lucide-react';

/**
 * YouTube player behind a thumbnail. The embed pulls ~3.6 MB of player script (about 930 KB over
 * the wire) as soon as it renders, which delayed the song page's Largest Contentful Paint on
 * mobile; the real iframe now loads only when the reader asks for it, and then autoplays.
 */
export default function VideoEmbed({ videoId, title }) {
  const [playing, setPlaying] = useState(false);
  if (playing) {
    return (
      <iframe className="w-full h-full" src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1`} title={title}
        allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
    );
  }
  return (
    <button type="button" onClick={() => setPlaying(true)} aria-label={`Play ${title}`}
      className="group relative w-full h-full focus-visible:outline-2 focus-visible:outline-primary">
      <img src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`} alt="" width="480" height="360" decoding="async"
        className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex items-center justify-center w-16 h-16 rounded-full bg-black/70 text-white group-hover:bg-red-600 transition-colors">
          <Play className="w-7 h-7 ml-1" fill="currentColor" aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}
