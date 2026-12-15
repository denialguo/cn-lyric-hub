import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from '@vercel/speed-insights/react';
import { publicPageEvent } from './lib/analytics';
import { AuthProvider } from './context/AuthContext';
import { LazyMotion, MotionConfig } from 'motion/react';

const loadMotionFeatures = () => import('./lib/motionFeatures').then(module => module.default);

// HomePage is the LCP landing route — keep it eager so first paint isn't gated on a chunk
import HomePage from './pages/HomePage';
import Footer from './components/Footer';

// Everything else loads on demand so visitors don't download recharts/editors/admin up front
const SongPage = lazy(() => import('./pages/SongPage'));
const AddSongPage = lazy(() => import('./pages/AddSongPage'));
const EditSongPage = lazy(() => import('./pages/EditSongPage'));
const AuthPage = lazy(() => import('./pages/AuthPage'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const PublicProfile = lazy(() => import('./pages/PublicProfile'));
const CataloguePage = lazy(() => import('./pages/CataloguePage'));
const ArtistPage = lazy(() => import('./pages/ArtistPage'));
const VideoReviewPage = import.meta.env.DEV ? lazy(() => import('./pages/VideoReviewPage')) : null;
const KaraokePage = lazy(() => import('./pages/KaraokePage'));
const CatalogueHealthPage = lazy(() => import('./pages/CatalogueHealthPage'));
const StatsPage = lazy(() => import('./pages/StatsPage'));
const FaqPage = lazy(() => import('./pages/FaqPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const PrivacyPage = lazy(() => import('./pages/PrivacyPage'));
const TermsPage = lazy(() => import('./pages/TermsPage'));

const RouteFallback = () => (
  <div className="min-h-screen bg-slate-950 flex items-center justify-center">
    <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
  </div>
);

const App = () => {
  return (
    <LazyMotion features={loadMotionFeatures} strict>
    <MotionConfig reducedMotion="user">
    <AuthProvider>
      <Router>
        <div className="min-h-screen bg-slate-950 text-slate-200">
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/songs" element={<CataloguePage kind="songs" />} />
              <Route path="/songs/:page" element={<CataloguePage kind="songs" />} />
              <Route path="/artists" element={<CataloguePage kind="artists" />} />
              <Route path="/login" element={<AuthPage />} />
              <Route path="/song/:slug" element={<SongPage />} />
              <Route path="/song/:slug/karaoke" element={<KaraokePage />} />
              {/* Development demo (bundled public-domain poem); not a public page. */}
              {import.meta.env.DEV && <Route path="/karaoke/demo" element={<KaraokePage />} />}
              <Route path="/add" element={<AddSongPage />} />
              <Route path="/edit/:id" element={<EditSongPage />} />
              <Route path="/admin" element={<AdminDashboard />} />
              {import.meta.env.DEV && <Route path="/admin/video-review" element={<VideoReviewPage />} />}
              <Route path="/admin/health" element={<CatalogueHealthPage />} />
              <Route path="/admin/review/:id" element={<EditSongPage isReviewMode={true} />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/user/:username" element={<PublicProfile />} />
              <Route path="/artist/:name" element={<ArtistPage />} />
              <Route path="/stats" element={<StatsPage />} />
              <Route path="/faq" element={<FaqPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>

          <Footer />

          <Analytics beforeSend={publicPageEvent} />
          <SpeedInsights beforeSend={publicPageEvent} />
        </div>
      </Router>
    </AuthProvider>
    </MotionConfig>
    </LazyMotion>
  );
};

export default App;