import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { ArrowLeft } from 'lucide-react';
import Navbar from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { isAdmin } from '../lib/identity';
import { catalogueHealthData } from '../lib/queries';
import { ISSUES, rankWork, issueCounts } from '../lib/contentPriority';

const FILTERS = [
  { id: 'all', label: 'Highest priority' },
  { id: 'translation', label: 'Missing translation' },
  { id: 'bio', label: 'Missing description' },
  { id: 'video', label: 'Missing video' },
  { id: 'cover', label: 'Missing cover' },
  { id: 'data', label: 'Potential data issue' },
];
const PAGE = 50;

/** Admin-only, read-only worklist: which incomplete songs are worth fixing first. */
export default function CatalogueHealthPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const admin = isAdmin(user, profile);
  const [state, setState] = useState({ status: 'loading' });
  const [filter, setFilter] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => { if (!authLoading && !admin) navigate('/'); }, [authLoading, admin, navigate]);

  useEffect(() => {
    if (!admin) return;
    let cancelled = false;
    setState({ status: 'loading' });
    (async () => {
      try {
        const [{ auditCatalogue }, data] = await Promise.all([import('../lib/catalogueAudit'), catalogueHealthData()]);
        const records = auditCatalogue(data);
        const rows = rankWork(records, { likes: data.likeCounts });
        // Statuses differ slightly between audit versions (review / line_mismatch); anything not missing counts.
        const translated = records.filter(r => r.health.translation !== 'missing' && r.health.translation !== 'not_applicable' && r.health.translation !== 'original_language').length;
        if (!cancelled) setState({ status: 'ready', rows, total: records.length, translated });
      } catch (error) {
        console.error('Catalogue health failed:', error);
        if (!cancelled) setState({ status: 'error' });
      }
    })();
    return () => { cancelled = true; };
  }, [admin, reloadKey]);

  const rows = state.rows;
  const counts = useMemo(() => rows ? issueCounts(rows) : {}, [rows]);
  const visible = useMemo(() => rows ? (filter === 'all' ? rows : rows.filter(row => row.issues.includes(filter))) : [], [rows, filter]);

  if (!admin) return null;
  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 pb-16">
      <Helmet><title>Catalogue health | CN Lyrics</title><meta name="robots" content="noindex, nofollow" /></Helmet>
      <Navbar />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
        <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-white min-h-11"><ArrowLeft size={14} aria-hidden="true" /> Admin</Link>
        <h1 className="text-3xl font-black text-white mb-1">Catalogue health</h1>
        <p className="text-sm text-slate-400 mb-6">Read-only. Priority = how much a song matters (likes, discussion, artist size, recency) × how much it is missing. No traffic data is used.</p>

        {state.status === 'loading' && <p role="status" className="text-slate-400">Auditing the catalogue…</p>}
        {state.status === 'error' && <div role="alert" className="text-slate-300">Couldn’t read the catalogue. <button className="text-primary underline min-h-11" onClick={() => setReloadKey(k => k + 1)}>Try again</button></div>}

        {state.status === 'ready' && <>
          <p className="text-sm text-slate-300 mb-4">
            <strong className="text-white">{state.translated} / {state.total}</strong> songs translated · <strong className="text-white">{rows.length}</strong> have something to fix
          </p>
          <div role="group" aria-label="Filter" className="flex flex-wrap gap-2 mb-6">
            {FILTERS.map(item => (
              <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => { setFilter(item.id); setShown(PAGE); }}
                className={`min-h-11 px-4 rounded-full border text-sm transition-colors ${filter === item.id ? 'bg-primary text-white border-primary' : 'border-slate-700 text-slate-300 hover:border-primary hover:text-primary'}`}>
                {item.label}{item.id !== 'all' && <span className="ml-1.5 text-xs opacity-70">{counts[item.id]}</span>}
              </button>
            ))}
          </div>

          {visible.length === 0 ? <p className="text-slate-400">Nothing here. 🎉</p> : (
            <ul className="divide-y divide-white/10 border-y border-white/10">
              {visible.slice(0, shown).map(row => (
                <li key={row.id} className="py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="w-12 text-right tabular-nums text-sm font-bold text-primary" title="Priority score">{row.priority}</span>
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="text-white truncate">{row.title || '(untitled)'} <span className="text-slate-500">— {row.artist || 'Unknown'}</span></p>
                    <p className="text-xs text-slate-400 flex flex-wrap gap-x-3">
                      {row.issues.map(issue => <span key={issue}>{ISSUES[issue].label}</span>)}
                      {row.likes > 0 && <span className="text-slate-500">♥ {row.likes}</span>}
                    </p>
                  </div>
                  <div className="flex gap-2 text-sm">
                    <Link to={`/edit/${row.id}`} className="min-h-11 inline-flex items-center px-4 rounded-full border border-slate-700 hover:border-primary hover:text-primary">Edit</Link>
                    {row.slug && <Link to={`/song/${row.slug}`} className="min-h-11 inline-flex items-center px-3 text-slate-400 hover:text-white">View</Link>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {visible.length > shown && <div className="mt-6 text-center"><button type="button" onClick={() => setShown(n => n + PAGE)} className="min-h-11 px-6 rounded-full border border-slate-700 text-slate-300 hover:text-white">Show more ({visible.length - shown} left)</button></div>}
        </>}
      </main>
    </div>
  );
}
