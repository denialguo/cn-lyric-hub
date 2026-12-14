import { ArrowDown, ArrowUpRight, ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { sify, tify } from 'chinese-conv';

export function RecordingLinks({ recording, scriptMode, section }) {
  if (!recording.links.length) return null;
  const display = scriptMode === 'traditional' ? tify : sify;
  return recording.links.filter(link => !section || link.section === section).map(link => (
    <Link key={link.href} to={link.href} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-primary hover:underline">
      {link.relation} · {display(link.title)} <ArrowUpRight size={15} aria-hidden="true" />
    </Link>
  ));
}

export default function RecordingGuide({ recording, pronunciation, scriptMode }) {
  const { language, inferred, sections, version, year, sources, note, readingNote } = recording;
  return (
    <section aria-label="Recording" className="mx-auto max-w-5xl px-4 sm:px-6">
      <details className="group/recording">
        <summary className="flex cursor-pointer list-none items-center gap-2 min-h-11 text-sm text-slate-300 hover:text-white [&::-webkit-details-marker]:hidden">
          <span>{inferred && 'Likely '}{language} · {year}</span>
          <span className="ml-auto text-xs text-slate-400">Recording notes</span>
          <ChevronDown size={16} aria-hidden="true" className="group-open/recording:rotate-180" />
        </summary>
        <div className="pb-3 max-w-prose text-sm leading-relaxed text-slate-300">
          <p className="font-semibold text-white">{version}</p>
          <p>{note}</p>
          <RecordingLinks recording={recording} scriptMode={scriptMode} />
          <p className="mt-1 text-slate-400">
            {inferred && 'The language is inferred from the lyrics. '}
            {pronunciation.mode === 'jyutping' ? 'Jyutping uses numbers 1–6 for Cantonese tones. ' : 'Showing Mandarin pinyin. '}
            {readingNote}
          </p>
          {recording.checks.length > 0 && (
            <details className="mt-1">
              <summary className="cursor-pointer py-3 text-primary">Checked Jyutping</summary>
              <dl className="space-y-1">
                {recording.checks.map(([phrase, reading]) => (
                  <div key={phrase} className="flex flex-wrap gap-x-3">
                    <dt lang="yue">{phrase}</dt>
                    <dd className="text-slate-400">{reading}</dd>
                  </div>
                ))}
              </dl>
            </details>
          )}
          <div className="flex flex-wrap items-center gap-x-4">
            {Object.entries(sources).map(([name, url]) => (
              <a key={url} className="inline-flex items-center min-h-11 text-primary hover:underline" href={url} target="_blank" rel="noreferrer">
                {name}<ArrowUpRight size={14} aria-hidden="true" />
              </a>
            ))}
          </div>
        </div>
      </details>
      <nav aria-label="Lyric sections" className="flex flex-wrap items-center gap-x-4">
        {sections.map(({ hash, label }, i) => (
          <Link key={hash} to={hash}
            className={`inline-flex items-center gap-1.5 min-h-11 text-sm font-semibold hover:underline ${i ? 'text-slate-300' : 'text-primary'}`}>
            <ArrowDown size={16} aria-hidden="true" /> {label}
          </Link>
        ))}
      </nav>
      {pronunciation.overridden && (
        <button type="button" className="text-sm text-primary min-h-11" onClick={() => pronunciation.choose(recording.mode)}>
          Restore {recording.mode === 'jyutping' ? 'Cantonese Jyutping' : 'Mandarin pinyin'}
        </button>
      )}
    </section>
  );
}
