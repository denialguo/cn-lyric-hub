import React from 'react';
import { Link } from 'react-router-dom';

const Footer = () => {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-white/5 bg-slate-950">
      <div className="max-w-7xl mx-auto px-6 py-12">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-10">
          <div className="max-w-sm">
            <div className="flex items-center gap-3 mb-3">
              <img src="/logo_inverse.svg" alt="CN Lyrics" className="w-8 h-8 rounded-lg logo-dark" />
              <img src="/logo-72.png" width="36" height="36" alt="CN Lyrics" className="w-8 h-8 rounded-lg logo-light" />
              <span className="font-bold text-lg text-white">CN Lyrics</span>
            </div>
            <p className="text-sm text-slate-500 leading-relaxed">
              Chinese lyrics with pinyin and English translations.
            </p>
          </div>

          <div className="flex flex-wrap gap-x-16 gap-y-8">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Explore</h2>
              <ul className="space-y-2 text-sm">
                <li><Link to="/" className="text-slate-500 hover:text-primary transition-colors">Home</Link></li>
                <li><Link to="/stats" className="text-slate-500 hover:text-primary transition-colors">Stats</Link></li>
                <li><Link to="/add" className="text-slate-500 hover:text-primary transition-colors">Add a Song</Link></li>
              </ul>
            </div>
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Help</h2>
              <ul className="space-y-2 text-sm">
                <li><Link to="/faq" className="text-slate-500 hover:text-primary transition-colors">FAQ</Link></li>
                <li><Link to="/faq" className="text-slate-500 hover:text-primary transition-colors">Takedown Requests</Link></li>
              </ul>
            </div>
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Legal</h2>
              <ul className="space-y-2 text-sm">
                <li><Link to="/privacy" className="text-slate-500 hover:text-primary transition-colors">Privacy Policy</Link></li>
                <li><Link to="/terms" className="text-slate-500 hover:text-primary transition-colors">Terms of Service</Link></li>
                <li className="text-slate-500">Data licences: <a href="/licenses/cc-cedict.txt" className="hover:text-primary transition-colors">CC-CEDICT</a> · <a href="/licenses/hsk30.txt" className="hover:text-primary transition-colors">HSK 3.0</a> · <a href="/licenses/to-jyutping.txt" className="hover:text-primary transition-colors">Jyutping</a></li>
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-white/5 flex flex-col sm:flex-row justify-between gap-4 text-xs text-slate-600">
          <p className="max-w-2xl leading-relaxed">
            Lyrics are the property of their respective artists, songwriters, and publishers, and are provided here for
            educational and personal study only. CN Lyrics is a non-commercial project and claims no ownership
            of the underlying works. Rights holders can{' '}
            <Link to="/faq" className="text-slate-500 hover:text-primary underline">request removal</Link> via the instructions in our FAQ.
          </p>
          <p className="shrink-0">© {year} CN Lyrics</p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
