import { useState } from 'react';
import { Play } from 'lucide-react';
import { videoPosterFrame, videoPosterImage, videoPosterUrl } from '../lib/youtube';
import ListeningPlayer from './ListeningPlayer';
import { trackFeature } from '../lib/analytics';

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
    <button type="button" onClick={() => { setPlaying(videoId); trackFeature('video_play'); }} aria-label={`Play ${title}`}
      className={`${videoPosterFrame} focus-visible:outline-2 focus-visible:outline-primary`}>
      <img src={videoPosterUrl(videoId)} alt="" width="480" height="360" decoding="async"
        className={`${videoPosterImage} group-hover:opacity-100 transition-opacity`} />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex items-center justify-center w-16 h-16 rounded-full bg-black/70 text-white group-hover:bg-red-600 transition-colors">
          <Play className="w-7 h-7 ml-1" fill="currentColor" aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}
