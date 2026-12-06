const action = 'min-h-11 rounded-lg border border-slate-600 px-3 text-sm text-white hover:text-primary';

export default function SongEditDraft({ recovery, confirm }) {
  const { pending, draft, canRestore, dirty, status, restore, discard } = recovery;
  return <>
    {pending !== null && <section aria-label="Saved lyrics draft" className="space-y-2 rounded-xl border border-slate-700 bg-slate-900 p-4 text-sm text-slate-300">
      <p>{canRestore ? 'You have an unsent lyrics draft on this device.'
        : dirty ? 'There is a saved draft. Download it to compare with the lyrics you’re editing.'
        : draft ? 'The published lyrics changed since this draft was saved. Download it to recover your text and compare it with the current lyrics.'
        : 'This saved draft couldn’t be read. You can download the original file before discarding it.'}</p>
      <div className="flex flex-wrap gap-2">
        {canRestore && <button type="button" className={action} onClick={() => { restore(); document.getElementById('lyrics_chinese')?.focus(); }}>Restore lyrics draft</button>}
        <a className={`inline-flex items-center ${action}`} download="cn-lyrics-edit-draft.json" href={`data:application/json;charset=utf-8,${encodeURIComponent(pending.toWellFormed())}`}>Download draft</a>
        <button type="button" className={action} onClick={async () => {
          if (await confirm('Discard the saved lyrics draft on this device?', { destructive: true, confirmLabel: 'Discard draft' })) discard();
        }}>Discard draft</button>
      </div>
    </section>}
    <p role="status" className="text-sm text-slate-300">{status}</p>
  </>;
}
