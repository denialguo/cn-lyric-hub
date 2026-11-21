import React from 'react';
import { Check, Circle, AlertTriangle, Music } from 'lucide-react';
import LyricLine from './LyricLine';
import { draftChecklist } from '../lib/draftChecks';
import { youtubeId } from '../lib/youtube';

const noop = () => {};

/** Read-only preview of the draft as a song page would show it, plus what is still missing. */
export default function SongPreview({ form, artists }) {
  const zh = (form.lyrics_chinese || '').split('\n');
  const py = (form.lyrics_pinyin || '').split('\n');
  const en = (form.lyrics_english || '').split('\n');
  const checklist = draftChecklist(form, artists);
  const video = youtubeId(form.youtube_url);
  const title = form.title_zh || form.title_en || 'Untitled';
  const names = artists.map(a => a.name_en || a.name_zh).filter(Boolean).join(', ');
  return (
    <section aria-label="Preview" className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 space-y-6">
      <div className="flex items-center gap-4">
        {form.cover_url ? <img src={form.cover_url} alt="" className="w-20 h-20 rounded-lg object-cover" />
          : <div className="w-20 h-20 rounded-lg bg-slate-800 flex items-center justify-center"><Music className="text-slate-600" /></div>}
        <div className="min-w-0">
          <h2 className="text-2xl font-black text-white">{title}</h2>
          {form.title_en && form.title_en !== form.title_zh && <p className="text-slate-400 italic">{form.title_en}</p>}
          <p className="text-primary">{names || 'No artist yet'}{form.year ? <span className="text-slate-400"> · {form.year}</span> : null}</p>
        </div>
      </div>

      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
        {checklist.map(item => (
          <li key={item.key} className={`flex items-center gap-2 ${item.problem ? 'text-amber-300' : item.done ? 'text-slate-300' : 'text-slate-500'}`}>
            {item.problem ? <AlertTriangle size={14} aria-hidden="true" /> : item.done ? <Check size={14} className="text-emerald-400" aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
            <span>{item.label}{item.problem ? ` — ${item.problem}` : ''}</span>
          </li>
        ))}
      </ul>

      {video && <div className="aspect-video max-w-xl bg-black rounded-xl overflow-hidden border border-slate-800">
        <iframe className="w-full h-full" src={`https://www.youtube-nocookie.com/embed/${video}`} title="Video preview" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
      </div>}

      <div className="max-h-[32rem] overflow-y-auto space-y-2">
        {zh.map((line, i) => line.trim() || (en[i] || '').trim()
          ? <LyricLine key={i} index={i} originalText={line} pinyin={py[i] || ''} translatedText={en[i] || ''} isActive={false} onClick={noop} />
          : <div key={i} className="h-4" />)}
      </div>

      {form.bio && <div><h3 className="font-bold text-slate-400 mb-2">About This Song</h3><p className="text-slate-300 whitespace-pre-wrap">{form.bio}</p></div>}
      {form.credits && <div><h3 className="font-bold text-slate-400 mb-2">Credits</h3><p className="text-slate-300 whitespace-pre-wrap">{form.credits}</p></div>}
    </section>
  );
}
