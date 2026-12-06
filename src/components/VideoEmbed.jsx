import { useState } from 'react';
import { Play } from 'lucide-react';
import ListeningPlayer from './ListeningPlayer';

/**
 * YouTube player behind a thumbnail. The embed pulls ~3.6 MB of player script (about 930 KB over
 * the wire) as soon as it renders, which delayed the song page's Largest Contentful Paint on
 * mobile; the real iframe now loads only when the reader asks for it, and then autoplays.
 */
export default function VideoEmbed({ videoId, title }) {
  const [playing, setPlaying] = useState(null);
  const [attempt, setAttempt] = useState(0);
  if (playing === videoId) {
    return <ListeningPlayer key={`${videoId}:${attempt}`} videoId={videoId} title={title} onRetry={() => setAttempt(value => value + 1)} />;
  }
  return (
    <button type="button" onClick={() => setPlaying(videoId)} aria-label={`Play ${title}`}
      className="group relative aspect-video min-h-[200px] w-full overflow-hidden rounded-xl border border-slate-800 bg-black focus-visible:outline-2 focus-visible:outline-primary">
      <img src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`} alt="" width="480" height="360" decoding="async"
        className="absolute inset-0 w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex items-center justify-center w-16 h-16 rounded-full bg-black/70 text-white group-hover:bg-red-600 transition-colors">
          <Play className="w-7 h-7 ml-1" fill="currentColor" aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}
