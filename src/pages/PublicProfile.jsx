import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { supabase } from '../lib/supabaseClient';
import { User, Music, ArrowLeft } from 'lucide-react';
import SongCard from '../components/SongCard';
import Navbar from '../components/Navbar';
import { CARD_COLUMNS, likedSongIds } from '../lib/queries';
import { useAuth } from '../context/AuthContext';

const PublicProfile = () => {
  const { username } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [profile, setProfile] = useState(null);
  const [likedIds, setLikedIds] = useState(new Set());
  const [songs, setSongs] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchProfileData = async () => {
      // Query by unique username, not display_name
      const { data: profileData, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('username', username)
        .single();

      if (error || !profileData) {
        setLoading(false);
        return; 
      }

      setProfile(profileData);

      const { data: songsData } = await supabase
        .from('songs')
        .select(CARD_COLUMNS)
        .eq('user_id', profileData.id)
        .order('created_at', { ascending: false });

      if (songsData) setSongs(songsData);
      setLoading(false);
    };

    fetchProfileData();
  }, [username]);

  useEffect(() => {
    let cancelled = false;
    if (!user) { setLikedIds(new Set()); return; }
    likedSongIds(user.id).then((ids) => { if (!cancelled) setLikedIds(ids); });
    return () => { cancelled = true; };
  }, [user]);

  if (loading) return <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-500">Loading profile...</div>;
  if (!profile) {
    return (
      <div className="min-h-screen bg-slate-950">
        <Helmet>
          <title>User not found | CN Lyrics</title>
          <meta name="robots" content="noindex, follow" />
        </Helmet>
        <Navbar />
        <div className="max-w-md mx-auto px-6 py-24 text-center">
          <h1 className="text-2xl font-bold text-white mb-3">We couldn't find that profile</h1>
          <p className="text-slate-400 mb-8">The user may have changed their username or deleted their account.</p>
          <button onClick={() => navigate('/')} className="bg-primary text-white font-bold px-6 py-3 rounded-full hover:opacity-90 transition-opacity">
            Back to Library
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950">
      <Helmet>
        <meta name="robots" content="noindex, follow" />
      </Helmet>
      <Navbar />
      <div className="max-w-6xl mx-auto p-6 md:p-12">
        
        <button 
          onClick={() => navigate('/')} 
          className="flex items-center text-slate-400 hover:text-white mb-8 transition-colors"
        >
          <ArrowLeft className="w-5 h-5 mr-2" /> Back to Library
        </button>

        {/* Profile Header Card */}
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-8 mb-12 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 right-0 w-64 h-64 bg-primary/10 rounded-full blur-[80px] -translate-y-1/2 translate-x-1/2 pointer-events-none" />

          <div className="flex flex-col md:flex-row items-center md:items-start gap-8 relative z-10">
            <div className="w-32 h-32 rounded-full border-4 border-slate-800 overflow-hidden bg-slate-950 shadow-xl flex-shrink-0">
               {profile.avatar_url ? (
                 <img src={profile.avatar_url} className="w-full h-full object-cover" alt={profile.display_name || profile.username ? `Profile photo for ${profile.display_name || profile.username}` : 'Member profile photo'} />
               ) : (
                 <div className="w-full h-full flex items-center justify-center text-slate-600 bg-slate-900">
                    <User size={48} />
                 </div>
               )}
            </div>

            <div className="text-center md:text-left space-y-4 flex-1">
               <div>
                 <h1 className="text-3xl md:text-4xl font-bold text-white mb-1">
                   {profile.display_name || profile.username}
                 </h1>
                 <p className="text-slate-500 text-sm">@{profile.username}</p>
               </div>

               {profile.bio && (
                 <p className="text-slate-400 max-w-2xl leading-relaxed text-lg">{profile.bio}</p>
               )}
            </div>

            <div className="bg-slate-950/50 rounded-2xl p-6 border border-slate-800 text-center min-w-[140px]">
               <div className="text-3xl font-bold text-white mb-1">{songs.length}</div>
               <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">Contributions</div>
            </div>
          </div>
        </div>

        {/* User's Songs Grid */}
        <div className="flex items-center gap-3 mb-6">
            <div className="bg-primary/10 p-2 rounded-lg text-primary">
                <Music size={20} />
            </div>
            <h2 className="text-2xl font-bold text-white">Latest Contributions</h2>
        </div>

        {songs.length === 0 ? (
            <div className="text-slate-500 italic">This user hasn't uploaded any songs yet.</div>
        ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
                {songs.map((song) => (
                    <SongCard
                      key={song.id}
                      song={song}
                      initialLikeCount={song.song_likes ? song.song_likes[0]?.count || 0 : undefined}
                      initialIsLiked={likedIds.has(song.id)}
                    />
                ))}
            </div>
        )}

      </div>
    </div>
  );
};

export default PublicProfile;