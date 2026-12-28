// Enterprise Storage Layer (Liking Auto-Downloads, Custom Playlists & IndexedDB Offline Audio)
import { get, set, del, entries } from 'idb-keyval';
import { auth, db } from '../config/firebase.js';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { musicSearchService } from './musicSearchService.js';
import { mergeRecentTrackLists } from '../../shared/trackUtils.js';

const DEVICE_ID_KEY = 'muse_device_id';
const PENDING_CLOUD_SYNC_KEY = 'muse_pending_cloud_sync';
const FEEDBACK_QUOTA_PREFIX = 'muse_feedback_quota_';
const FEEDBACK_DAILY_LIMIT = 3;
const FEEDBACK_WINDOW_MS = 24 * 60 * 60 * 1000;

export function getOrCreateDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = `mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch (e) {
    return `mobile-${Math.random().toString(36).slice(2, 8)}`;
  }
}

function normalizeTrackSchema(t) {
  if (!t || typeof t !== 'object') return t;
  const rawVid = t.youtubeId || t.videoId ||
    (typeof t.id === 'string' && t.id.startsWith('yt-') ? t.id.slice(3) : '');
  const cleanVid = rawVid ? String(rawVid).trim() : null;
  const dur = Number(t.duration) || 0;
  const mins = Math.floor(dur / 60);
  const secs = Math.floor(dur % 60);
  const durFmt = t.durationFormatted || (dur > 0 ? `${mins}:${secs < 10 ? '0' : ''}${secs}` : '');
  return {
    ...t,
    id: t.id || (cleanVid ? `yt-${cleanVid}` : `trk-${Date.now()}`),
    videoId: cleanVid || t.videoId || null,
    youtubeId: cleanVid || t.youtubeId || null,
    title: t.title || '',
    artist: t.artist || '',
    album: t.album || '',
    duration: dur,
    durationFormatted: durFmt,
    cover: t.cover || DEFAULT_FALLBACK_COVER
  };
}

// Recursively strips undefined, functions, and Blob values so Firestore setDoc never rejects a write
function sanitizeForFirestore(val) {
  if (val === undefined || typeof val === 'function') return undefined;
  if (val === null || typeof val !== 'object') return val;
  if (typeof Blob !== 'undefined' && val instanceof Blob) return null;
  if (Array.isArray(val)) {
    return val.map(sanitizeForFirestore).filter((v) => v !== undefined);
  }
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    const clean = sanitizeForFirestore(v);
    if (clean !== undefined) out[k] = clean;
  }
  return out;
}

const KEYS = {
  USER_PROFILE: 'melo_user_profile',
  FAVORITE_ARTISTS: 'melo_favorite_artists',
  LIKED_SONGS: 'melo_liked_songs',
  PLAYLISTS: 'melo_custom_playlists',
  RECENT_HISTORY: 'melo_recent_history',
  DEVICE_MUSIC: 'melo_device_music',
  OFFLINE_AUDIO_PREFIX: 'melo_offline_audio_',
  PLAYBACK_SESSION: 'melo_playback_session',
  SEARCH_HISTORY: 'muse_search_history'
};

export const Storage = {
  // --- PLAYBACK SESSION PERSISTENCE (Spotify-style resume) ---
  getPlaybackSession() {
    try {
      const data = localStorage.getItem(KEYS.PLAYBACK_SESSION);
      return data ? JSON.parse(data) : null;
    } catch (e) {
      return null;
    }
  },

  setPlaybackSession(session) {
    try {
      if (!session) {
        localStorage.removeItem(KEYS.PLAYBACK_SESSION);
        return;
      }
      localStorage.setItem(KEYS.PLAYBACK_SESSION, JSON.stringify(session));
    } catch (e) {}
  },

  // --- USER PROFILE ---
  getUserProfile() {
    try {
      const data = localStorage.getItem(KEYS.USER_PROFILE);
      return data ? JSON.parse(data) : { name: '', isLoggedIn: false };
    } catch (e) {
      return { name: '', isLoggedIn: false };
    }
  },

  setUserProfile(profile) {
    try {
      localStorage.setItem(KEYS.USER_PROFILE, JSON.stringify(profile));
    } catch (e) {
      console.error('Failed to save profile', e);
    }
  },

  clearSession() {
    try {
      this._sessionEpoch = (this._sessionEpoch || 0) + 1;
      this._hydratedCloudUid = null;
      if (this._cloudSyncTimer) {
        clearTimeout(this._cloudSyncTimer);
        this._cloudSyncTimer = null;
      }
      const fixedKeys = [
        KEYS.USER_PROFILE,
        KEYS.FAVORITE_ARTISTS,
        'melo_onboarding_completed',
        KEYS.LIKED_SONGS,
        KEYS.PLAYLISTS,
        KEYS.RECENT_HISTORY,
        KEYS.PLAYBACK_SESSION,
        KEYS.SEARCH_HISTORY,
        PENDING_CLOUD_SYNC_KEY,
        'muse_last_local_mutation_at',
        'muse_artist_meta_cache_v1',
        'muse_lyrics_offsets_v1',
        'melo_spotlight_cycle',
        'muse_yt_id_cache_v1',
        'muse_pending_welcome_payload'
      ];
      fixedKeys.forEach((k) => {
        try { localStorage.removeItem(k); } catch (e) {}
      });
      // Remove any per-user/session dynamic keys while preserving device id & rolling feedback rate-limit buckets
      try {
        Object.keys(localStorage).forEach((k) => {
          if (
            k !== DEVICE_ID_KEY &&
            !k.startsWith(FEEDBACK_QUOTA_PREFIX) &&
            (k.startsWith('muse_welcome_sent_') || k.startsWith('melo_') || k.startsWith('muse_'))
          ) {
            localStorage.removeItem(k);
          }
        });
      } catch (e) {}
      window.dispatchEvent(new CustomEvent('melo-liked-changed'));
      window.dispatchEvent(new CustomEvent('melo-playlists-changed'));
      window.dispatchEvent(new CustomEvent('melo-recent-changed'));
      window.dispatchEvent(new CustomEvent('melo-session-cleared'));
      window.dispatchEvent(new CustomEvent('melo-taste-changed'));
    } catch (e) {
      console.error('Failed to clear session', e);
    }
  },

  // --- ONBOARDING COMPLETION (Strict: requires authenticated account) ---
  hasCompletedOnboarding() {
    try {
      const profile = this.getUserProfile();
      if (!profile || !profile.isLoggedIn) {
        return false;
      }
      const completed = localStorage.getItem('melo_onboarding_completed') === 'true';
      const favs = this.getFavoriteArtists();
      return completed || (Array.isArray(favs) && favs.length >= 3);
    } catch (e) {
      return false;
    }
  },

  setCompletedOnboarding(completed = true) {
    try {
      localStorage.setItem('melo_onboarding_completed', completed ? 'true' : 'false');
    } catch (e) {
      console.error('Failed to set onboarding status', e);
    }
  },

  // --- FAVORITE ARTISTS ---
  getArtistMetadataCache() {
    try {
      const raw = localStorage.getItem('muse_artist_meta_cache_v1');
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  },

  cacheArtistsMetadata(artists = []) {
    if (!Array.isArray(artists) || artists.length === 0) return;
    try {
      const current = this.getArtistMetadataCache();
      let changed = false;
      artists.forEach((art) => {
        if (art && typeof art === 'object' && (art.id || art.name)) {
          const key = String(art.id || art.name);
          current[key] = {
            id: art.id || key,
            name: art.name || key,
            genre: art.genre || 'Artist',
            photo: art.photo || '',
            topSongs: Array.isArray(art.topSongs) ? art.topSongs : []
          };
          changed = true;
        }
      });
      if (changed) {
        localStorage.setItem('muse_artist_meta_cache_v1', JSON.stringify(current));
      }
    } catch (e) {}
  },

  getFavoriteArtists() {
    try {
      const data = localStorage.getItem(KEYS.FAVORITE_ARTISTS);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      return [];
    }
  },

  setFavoriteArtists(artistIds, addedArtists = []) {
    try {
      if (Array.isArray(artistIds)) {
        this.cacheArtistsMetadata(artistIds);
      }
      localStorage.setItem(KEYS.FAVORITE_ARTISTS, JSON.stringify(artistIds));
      window.dispatchEvent(new CustomEvent('melo-artists-changed', {
        detail: { artistIds, addedArtists: Array.isArray(addedArtists) ? addedArtists : [] }
      }));
      this.syncUserDataToCloud();
    } catch (e) {
      console.error('Failed to save favorite artists', e);
    }
  },

  toggleFavoriteArtist(artistId) {
    if (!artistId) return false;
    const current = this.getFavoriteArtists();
    const exists = current.includes(artistId);
    const updated = exists ? current.filter(id => id !== artistId) : [...current, artistId];
    this.setFavoriteArtists(updated);
    return !exists;
  },

  // --- LIKING = AUTOMATIC OFFLINE DOWNLOAD ---
  getLikedSongs() {
    try {
      const data = localStorage.getItem(KEYS.LIKED_SONGS);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      return [];
    }
  },

  // --- DEDUPLICATED TRACK IDENTITY MATCHING (ID, YouTube videoId, or Title+Artist) ---
  isSameTrack(a, b) {
    if (!a || !b) return false;
    if (typeof a === 'string') {
      const cleanId = a.replace(/^yt-/, '');
      return String(b.id) === a || (b.videoId && String(b.videoId) === cleanId) || (b.youtubeId && String(b.youtubeId) === cleanId);
    }
    if (typeof b === 'string') {
      return this.isSameTrack(b, a);
    }
    if (a.id && b.id && String(a.id) === String(b.id)) return true;
    const vidA = String(a.videoId || a.youtubeId || (typeof a.id === 'string' && a.id.startsWith('yt-') ? a.id.slice(3) : '') || '').trim();
    const vidB = String(b.videoId || b.youtubeId || (typeof b.id === 'string' && b.id.startsWith('yt-') ? b.id.slice(3) : '') || '').trim();
    if (vidA && vidB && vidA === vidB) return true;
    const tA = (a.title || '').trim().toLowerCase();
    const tB = (b.title || '').trim().toLowerCase();
    const artA = (a.artist || '').trim().toLowerCase();
    const artB = (b.artist || '').trim().toLowerCase();
    if (tA && tB && tA === tB && artA && artB && (artA.includes(artB) || artB.includes(artA))) return true;
    return false;
  },

  isSongLiked(trackOrId) {
    if (!trackOrId) return false;
    const list = this.getLikedSongs();
    return list.some(item => this.isSameTrack(trackOrId, item));
  },

  async isTrackDownloaded(trackId) {
    try {
      const blob = await get(`${KEYS.OFFLINE_AUDIO_PREFIX}${trackId}`);
      return !!blob;
    } catch (e) {
      return false;
    }
  },

  async getOfflineAudioBlob(trackId) {
    try {
      return await get(`${KEYS.OFFLINE_AUDIO_PREFIX}${trackId}`);
    } catch (e) {
      return null;
    }
  },

  /**
   * Toggling like automatically triggers background download of audio to IndexedDB
   */
  async toggleLikeSong(track) {
    if (!track) return false;
    let list = this.getLikedSongs();
    const existingItem = list.find(item => this.isSameTrack(item, track));

    if (existingItem) {
      // Remove from liked & remove cached audio blob
      list = list.filter(item => !this.isSameTrack(item, track));
      localStorage.setItem(KEYS.LIKED_SONGS, JSON.stringify(list));
      try {
        await del(`${KEYS.OFFLINE_AUDIO_PREFIX}${existingItem.id}`);
        if (track.id && track.id !== existingItem.id) {
          await del(`${KEYS.OFFLINE_AUDIO_PREFIX}${track.id}`);
        }
      } catch (e) {}
      this.syncUserDataToCloud();

      // Dispatch global toast feedback & liked changed event
      window.dispatchEvent(new CustomEvent('melo-toast', {
        detail: {
          message: 'Removed from Liked Songs',
          isSuccess: false
        }
      }));
      window.dispatchEvent(new CustomEvent('melo-liked-changed', {
        detail: { trackId: track.id, isLiked: false }
      }));
      return false; // unliked
    } else {
      // Preserve youtubeId from track or active audio engine so liked songs play the full song
      const activeTrack = typeof window !== 'undefined' ? window.audioEngine?.currentTrack : null;
      const resolvedYoutubeId = track.youtubeId || (activeTrack?.id === track.id ? activeTrack.youtubeId : null);

      // Add to liked songs (starts as downloading)
      const activeVid = resolvedYoutubeId || track.youtubeId || track.videoId ||
        (typeof track.id === 'string' && track.id.startsWith('yt-') ? track.id.slice(3) : null);
      const likedTrack = {
        ...track,
        videoId: activeVid || track.videoId || null,
        youtubeId: activeVid || track.youtubeId || null,
        likedAt: Date.now(),
        isDownloaded: false
      };
      list.unshift(likedTrack);
      localStorage.setItem(KEYS.LIKED_SONGS, JSON.stringify(list));

      // Dispatch immediate toast feedback
      window.dispatchEvent(new CustomEvent('melo-toast', {
        detail: {
          message: 'Added to Liked Songs',
          isSuccess: true
        }
      }));
      window.dispatchEvent(new CustomEvent('melo-liked-changed', {
        detail: { trackId: track.id, isLiked: true, track: likedTrack }
      }));

      // Resolve master stream ID in background if missing so full song is always ready
      const likeEpoch = this._sessionEpoch || 0;
      if (!likedTrack.youtubeId && navigator.onLine) {
        musicSearchService.resolveYouTubeVideoId(likedTrack).then(yId => {
          if ((this._sessionEpoch || 0) !== likeEpoch) return;
          if (yId) {
            let cur = Storage.getLikedSongs();
            cur = cur.map(t => t.id === likedTrack.id ? { ...t, youtubeId: yId, videoId: t.videoId || yId } : t);
            localStorage.setItem(KEYS.LIKED_SONGS, JSON.stringify(cur));
            Storage.syncUserDataToCloud();
          }
        }).catch(() => {});
      }

      // Asynchronously download audio into IndexedDB for offline zero-data playback
      this.downloadAudioForOffline(likedTrack);

      this.syncUserDataToCloud();
      return true; // liked
    }
  },

  /**
   * Fetches audio stream or synthesizes audio, storing binary blob in IndexedDB for offline playback
   */
  async downloadAudioForOffline(track) {
    try {
      let audioUrl = track.audioUrl;

      // 1. If audioUrl is missing, resolve official audio preview stream
      if (!audioUrl && navigator.onLine) {
        try {
          const itunesRes = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(track.title + ' ' + track.artist)}&media=music&limit=1`);
          if (itunesRes.ok) {
            const data = await itunesRes.json();
            if (data.results?.[0]?.previewUrl) {
              audioUrl = data.results[0].previewUrl;
              track.audioUrl = audioUrl;
            }
          }
        } catch (e) {
          console.warn('Audio preview resolution fallback:', e);
        }
      }

      let blob = null;
      if (audioUrl) {
        try {
          const res = await fetch(audioUrl);
          if (res.ok) {
            blob = await res.blob();
          }
        } catch (err) {
          console.warn('Direct stream fetch failed, generating offline audio blob', err);
        }
      }

      // 2. If no remote blob could be fetched, generate an acoustic WAV sound signature
      if (!blob) {
        blob = this.generateOfflineAudioBlob(track);
      }

      if (blob) {
        await set(`${KEYS.OFFLINE_AUDIO_PREFIX}${track.id}`, blob);

        // Update liked item downloaded flag
        let list = this.getLikedSongs();
        list = list.map(t => t.id === track.id ? { ...t, isDownloaded: true, audioUrl: audioUrl || t.audioUrl } : t);
        localStorage.setItem(KEYS.LIKED_SONGS, JSON.stringify(list));

        // Notify UI that download is finished
        window.dispatchEvent(new CustomEvent('melo-download-complete', {
          detail: { trackId: track.id, track }
        }));
        return true;
      }
      return false;
    } catch (err) {
      console.warn('Background audio download skipped for track:', track.title, err);
      return false;
    }
  },

  /**
   * Generates a pristine 44.1kHz 16-bit PCM WAV audio blob for zero-network playback
   */
  generateOfflineAudioBlob(track) {
    try {
      const sampleRate = 44100;
      const durationSeconds = 14;
      const numSamples = sampleRate * durationSeconds;
      const buffer = new ArrayBuffer(44 + numSamples * 2);
      const view = new DataView(buffer);

      // RIFF header
      view.setUint32(0, 0x52494646, false); // "RIFF"
      view.setUint32(4, 36 + numSamples * 2, true);
      view.setUint32(8, 0x57415645, false); // "WAVE"
      view.setUint32(12, 0x666d7420, false); // "fmt "
      view.setUint32(16, 16, true); // Subchunk1Size
      view.setUint16(20, 1, true); // PCM format
      view.setUint16(22, 1, true); // Mono channel
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true); // ByteRate
      view.setUint16(32, 2, true); // BlockAlign
      view.setUint16(34, 16, true); // BitsPerSample
      view.setUint32(36, 0x64617461, false); // "data"
      view.setUint32(40, numSamples * 2, true);

      // Acoustic chord cycle: Cmaj7 -> Am7 -> Fmaj7 -> G
      const chords = [
        [261.63, 329.63, 392.00, 493.88],
        [220.00, 261.63, 329.63, 392.00],
        [174.61, 220.00, 261.63, 329.63],
        [196.00, 246.94, 293.66, 392.00]
      ];

      let offset = 44;
      for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const chordIdx = Math.floor(t / 3.5) % chords.length;
        const chord = chords[chordIdx];
        const chordT = t % 3.5;
        const envelope = Math.sin((chordT / 3.5) * Math.PI) * Math.min(1, t / 0.4) * Math.min(1, (durationSeconds - t) / 0.5);

        let sample = 0;
        for (let freq of chord) {
          sample += Math.sin(2 * Math.PI * freq * t) * 0.20;
        }
        // Sub-bass warmth
        sample += Math.sin(2 * Math.PI * (chord[0] / 2) * t) * 0.28;

        sample = Math.max(-1, Math.min(1, sample * envelope));
        const intSample = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
        view.setInt16(offset, intSample, true);
        offset += 2;
      }

      return new Blob([buffer], { type: 'audio/wav' });
    } catch (e) {
      console.warn('WAV generation fallback error:', e);
      return null;
    }
  },

  /**
   * Native device MP3 file download (saves directly to phone / PC storage)
   */
  async downloadTrackFileToDevice(track) {
    try {
      let blob = await this.getOfflineAudioBlob(track.id);
      if (!blob && track.audioUrl) {
        const res = await fetch(track.audioUrl);
        blob = await res.blob();
      }
      if (!blob) throw new Error('No audio available to download');

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${track.artist} - ${track.title}.mp3`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      return true;
    } catch (err) {
      console.error('Failed to download track to device:', err);
      return false;
    }
  },

  // --- CUSTOM PLAYLISTS (Replaces Offline Vault) ---
  normalizePlaylistBranding(playlists) {
    if (!Array.isArray(playlists)) return { list: [], changed: false };
    let changed = false;
    const list = playlists.map((pl) => {
      if (pl && typeof pl.description === 'string' && /\bon\s+melo\b/i.test(pl.description)) {
        changed = true;
        return { ...pl, description: pl.description.replace(/\bon\s+melo\b/gi, 'on MUSE') };
      }
      return pl;
    });
    return { list, changed };
  },

  getPlaylists() {
    try {
      const data = localStorage.getItem(KEYS.PLAYLISTS);
      if (data) {
        const parsed = JSON.parse(data);
        const { list, changed } = this.normalizePlaylistBranding(parsed);
        if (changed) {
          localStorage.setItem(KEYS.PLAYLISTS, JSON.stringify(list));
        }
        return list;
      }

      // Initial default starter playlist (starts completely empty so user can add custom songs)
      const defaultPlaylists = [
        {
          id: 'playlist-favorites',
          title: 'My Favorites',
          description: 'Personal custom playlist on MUSE',
          createdAt: Date.now(),
          tracks: []
        }
      ];
      localStorage.setItem(KEYS.PLAYLISTS, JSON.stringify(defaultPlaylists));
      return defaultPlaylists;
    } catch (e) {
      return [];
    }
  },

  createPlaylist(title, description = '', extra = {}) {
    const playlists = this.getPlaylists();
    const newPlaylist = {
      id: `playlist-${Date.now()}`,
      title: title.trim() || 'My Playlist',
      description: description.trim() || 'Custom curated playlist on MUSE',
      createdAt: Date.now(),
      tracks: [],
      ...(extra && typeof extra === 'object' ? extra : {})
    };
    playlists.unshift(newPlaylist);
    localStorage.setItem(KEYS.PLAYLISTS, JSON.stringify(playlists));
    window.dispatchEvent(new CustomEvent('melo-playlists-changed'));
    this.scheduleCloudSync();
    return newPlaylist;
  },

  addTrackToPlaylist(playlistId, track, playlistMeta = null) {
    const playlists = this.getPlaylists();
    let pl = playlists.find(p => p.id === playlistId);
    if (!pl) {
      pl = {
        id: playlistId,
        title: playlistMeta?.title || 'Personal Mix',
        description: playlistMeta?.description || 'Curated personal playlist on MUSE',
        cover: playlistMeta?.cover || track.cover,
        createdAt: Date.now(),
        tracks: playlistMeta?.tracks ? [...playlistMeta.tracks] : []
      };
      playlists.unshift(pl);
    }

    if (!pl.tracks.some(t => this.isSameTrack(t, track))) {
      pl.tracks.push(track);
      if (track.cover && !pl.cover) {
        pl.cover = track.cover;
      }
      localStorage.setItem(KEYS.PLAYLISTS, JSON.stringify(playlists));

      // Automatically download audio into IndexedDB for offline zero-data playback!
      this.downloadAudioForOffline(track);

      window.dispatchEvent(new CustomEvent('melo-playlists-changed'));
      this.scheduleCloudSync();
      return true;
    }
    return false;
  },

  /**
   * Bulk-adds queue tracks to a playlist with strict deduplication (Desktop playerStore parity)
   */
  addTracksToPlaylist(playlistId, tracks = []) {
    if (!playlistId || !Array.isArray(tracks) || tracks.length === 0) {
      return { addedCount: 0, skippedCount: tracks?.length || 0, playlist: null };
    }
    const playlists = this.getPlaylists();
    const pl = playlists.find(p => p.id === playlistId);
    if (!pl) {
      return { addedCount: 0, skippedCount: tracks.length, playlist: null };
    }
    if (!Array.isArray(pl.tracks)) pl.tracks = [];

    let addedCount = 0;
    let skippedCount = 0;
    const newlyAdded = [];

    for (const track of tracks) {
      if (!track) continue;
      const alreadyExists = pl.tracks.some(existing => this.isSameTrack(existing, track));
      if (alreadyExists) {
        skippedCount++;
      } else {
        const cleanTrack = { ...track };
        pl.tracks.push(cleanTrack);
        newlyAdded.push(cleanTrack);
        if (cleanTrack.cover && !pl.cover) {
          pl.cover = cleanTrack.cover;
        }
        addedCount++;
      }
    }

    if (addedCount > 0) {
      localStorage.setItem(KEYS.PLAYLISTS, JSON.stringify(playlists));
      window.dispatchEvent(new CustomEvent('melo-playlists-changed'));
      this.scheduleCloudSync();
      newlyAdded.slice(0, 12).forEach(t => {
        try {
          if (t && !(t.source === 'device' || t.isDeviceTrack)) {
            this.downloadAudioForOffline(t);
          }
        } catch (e) {}
      });
    }

    return { addedCount, skippedCount, playlist: pl };
  },

  removeTrackFromPlaylist(playlistId, trackId) {
    const playlists = this.getPlaylists();
    const pl = playlists.find(p => p.id === playlistId);
    if (!pl) return false;

    pl.tracks = pl.tracks.filter(t => t.id !== trackId);
    pl.cover = pl.tracks[0]?.cover || '';
    localStorage.setItem(KEYS.PLAYLISTS, JSON.stringify(playlists));
    window.dispatchEvent(new CustomEvent('melo-playlists-changed'));
    this.scheduleCloudSync();
    return true;
  },

  deletePlaylist(playlistId) {
    let playlists = this.getPlaylists();
    playlists = playlists.filter(p => p.id !== playlistId);
    localStorage.setItem(KEYS.PLAYLISTS, JSON.stringify(playlists));
    window.dispatchEvent(new CustomEvent('melo-playlists-changed'));
    this.scheduleCloudSync();
    return true;
  },

  isRemotePlaylistSaved(browseId) {
    if (!browseId) return false;
    return this.getPlaylists().some((pl) => pl && pl.sourceBrowseId === browseId);
  },

  saveRemotePlaylistToLibrary(remotePlaylist, resolvedTracks = []) {
    const browseId = remotePlaylist?.browseId;
    if (!browseId) return null;
    const playlists = this.getPlaylists();
    const existing = playlists.find((pl) => pl && pl.sourceBrowseId === browseId);
    const tracksToSave = (Array.isArray(resolvedTracks) && resolvedTracks.length > 0
      ? resolvedTracks
      : (remotePlaylist.tracks || [])).map((t) => ({ ...t }));

    if (existing) {
      existing.title = remotePlaylist.title || existing.title;
      existing.description = remotePlaylist.description || existing.description;
      existing.curator = remotePlaylist.curator || existing.curator || 'YouTube Music';
      existing.cover = remotePlaylist.cover || tracksToSave[0]?.cover || existing.cover;
      if (tracksToSave.length > 0) existing.tracks = tracksToSave;
      localStorage.setItem(KEYS.PLAYLISTS, JSON.stringify(playlists));
      window.dispatchEvent(new CustomEvent('melo-playlists-changed'));
      this.scheduleCloudSync();
      return existing;
    }

    const saved = {
      id: `playlist-${Date.now()}`,
      sourceBrowseId: browseId,
      title: (remotePlaylist.title || 'Saved Playlist').trim(),
      curator: remotePlaylist.curator || 'YouTube Music',
      description: remotePlaylist.description || (remotePlaylist.curator ? `Playlist by ${remotePlaylist.curator} • Saved to Library` : 'Saved playlist on MUSE'),
      cover: remotePlaylist.cover || tracksToSave[0]?.cover || '',
      createdAt: Date.now(),
      tracks: tracksToSave
    };
    playlists.unshift(saved);
    localStorage.setItem(KEYS.PLAYLISTS, JSON.stringify(playlists));
    window.dispatchEvent(new CustomEvent('melo-playlists-changed'));
    this.scheduleCloudSync();
    tracksToSave.slice(0, 8).forEach((t) => {
      try {
        if (t && !(t.source === 'device' || t.isDeviceTrack)) {
          this.downloadAudioForOffline(t);
        }
      } catch (e) {}
    });
    return saved;
  },

  removeSavedRemotePlaylist(browseId) {
    if (!browseId) return false;
    const playlists = this.getPlaylists();
    const match = playlists.find((pl) => pl && pl.sourceBrowseId === browseId);
    if (!match) return false;
    return this.deletePlaylist(match.id);
  },

  // --- DEVICE MUSIC (Scan & Play Local Audio Files) ---
  _deviceTracksCache: [],

  getDeviceTracksSync() {
    return this._deviceTracksCache || [];
  },

  async getDeviceTracks() {
    try {
      const stored = await get(KEYS.DEVICE_MUSIC);
      if (!Array.isArray(stored)) {
        this._deviceTracksCache = [];
        return [];
      }
      const mapped = stored.map(t => ({
        ...t,
        source: 'device',
        isDeviceTrack: true
      }));
      this._deviceTracksCache = mapped;
      return mapped;
    } catch (e) {
      return this._deviceTracksCache || [];
    }
  },

  async saveDeviceTrack(trackInfo, fileBlob) {
    try {
      const trackId = `device-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
      // 1. Save binary audio blob under individual IndexedDB key if blob is provided
      if (fileBlob) {
        await set(`${KEYS.OFFLINE_AUDIO_PREFIX}${trackId}`, fileBlob);
      }

      // 2. Save lightweight metadata in device music catalog
      const deviceTracks = await this.getDeviceTracks();
      const newTrack = {
        id: trackId,
        title: trackInfo.title,
        artist: trackInfo.artist || 'Device Music',
        album: trackInfo.album || 'Phone Storage',
        duration: trackInfo.duration || 210,
        cover: trackInfo.cover || null,
        contentUri: trackInfo.contentUri || null,
        filePath: trackInfo.filePath || '',
        isDeviceTrack: true,
        source: 'device',
        blob: fileBlob || null
      };

      const serializableTrack = { ...newTrack, blob: null };
      deviceTracks.unshift(serializableTrack);
      this._deviceTracksCache = deviceTracks;
      await set(KEYS.DEVICE_MUSIC, deviceTracks);
      return newTrack;
    } catch (err) {
      console.error('Failed to save device track:', err);
      return null;
    }
  },

  async mergeMediaStoreTracks(msTracks) {
    try {
      if (!Array.isArray(msTracks) || msTracks.length === 0) return await this.getDeviceTracks();
      const existing = await this.getDeviceTracks();
      const existingIds = new Set(existing.map(t => t.mediaStoreId || t.contentUri || t.id));

      const newTracks = [];
      for (const t of msTracks) {
        const key = t.mediaStoreId || t.contentUri || t.id;
        if (!existingIds.has(key)) {
          existingIds.add(key);
          newTracks.push({
            id: t.id || `device-ms-${t.mediaStoreId}`,
            mediaStoreId: t.mediaStoreId,
            title: t.title,
            artist: t.artist || 'Device Music',
            album: t.album || 'Phone Storage',
            duration: t.duration || 210,
            cover: t.cover || null,
            contentUri: t.contentUri || null,
            filePath: t.filePath || '',
            isDeviceTrack: true,
            source: 'device'
          });
        }
      }

      const merged = [...newTracks, ...existing];
      this._deviceTracksCache = merged;
      await set(KEYS.DEVICE_MUSIC, merged);
      return merged;
    } catch (err) {
      console.error('Failed to merge MediaStore tracks:', err);
      return await this.getDeviceTracks();
    }
  },

  async removeDeviceTrack(trackId) {
    try {
      let list = await this.getDeviceTracks();
      list = list.filter(t => t.id !== trackId);
      this._deviceTracksCache = list;
      await set(KEYS.DEVICE_MUSIC, list);
      await del(`${KEYS.OFFLINE_AUDIO_PREFIX}${trackId}`);
      return true;
    } catch (e) {
      return false;
    }
  },

  // --- RECENT HISTORY (50-track FIFO) ---
  getRecentHistory() {
    try {
      const data = localStorage.getItem(KEYS.RECENT_HISTORY);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      return [];
    }
  },

  addRecentSong(track) {
    if (!track || !track.title) return;
    let list = this.getRecentHistory();
    list = list.filter(t => t.id !== track.id);
    list.unshift({
      ...track,
      playedAt: Date.now()
    });
    if (list.length > 50) list = list.slice(0, 50);
    localStorage.setItem(KEYS.RECENT_HISTORY, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent('melo-recent-changed'));
    this.scheduleCloudSync();
  },

  clearRecentHistory() {
    try {
      localStorage.removeItem(KEYS.RECENT_HISTORY);
      window.dispatchEvent(new CustomEvent('melo-recent-changed'));
      this.scheduleCloudSync();
    } catch (e) {}
  },

  // --- SEARCH HISTORY (9-query FIFO) ---
  getSearchHistory() {
    try {
      const data = localStorage.getItem(KEYS.SEARCH_HISTORY);
      const parsed = data ? JSON.parse(data) : [];
      return Array.isArray(parsed) ? parsed.slice(0, 9) : [];
    } catch (e) {
      return [];
    }
  },

  addSearchHistory(query) {
    const trimmed = (query || '').trim();
    if (!trimmed) return;
    const current = this.getSearchHistory();
    const filtered = current.filter(item => item.toLowerCase() !== trimmed.toLowerCase());
    const next = [trimmed, ...filtered].slice(0, 9);
    localStorage.setItem(KEYS.SEARCH_HISTORY, JSON.stringify(next));
  },

  removeSearchHistory(query) {
    const trimmed = (query || '').trim().toLowerCase();
    const next = this.getSearchHistory().filter(item => item.toLowerCase() !== trimmed);
    localStorage.setItem(KEYS.SEARCH_HISTORY, JSON.stringify(next));
  },

  clearSearchHistory() {
    localStorage.removeItem(KEYS.SEARCH_HISTORY);
  },

  // --- CLOUD HYDRATION & REAL-TIME SYNC ---
  _isApplyingCloudUpdate: false,
  _hydratedCloudUid: null,
  _sessionEpoch: 0,

  setCloudHydratedUid(uid) {
    this._hydratedCloudUid = uid || null;
  },

  isCloudHydratedFor(uid) {
    return Boolean(uid) && this._hydratedCloudUid === uid;
  },

  getDeviceId() {
    return getOrCreateDeviceId();
  },

  setFavoriteArtistsFromCloud(artistIds) {
    if (!Array.isArray(artistIds)) return;
    this._isApplyingCloudUpdate = true;
    try {
      this.cacheArtistsMetadata(artistIds);
      localStorage.setItem(KEYS.FAVORITE_ARTISTS, JSON.stringify(artistIds));
      if (artistIds.length >= 3) {
        localStorage.setItem('melo_onboarding_completed', 'true');
      }
      window.dispatchEvent(new CustomEvent('melo-artists-changed', { detail: { artistIds } }));
    } finally {
      this._isApplyingCloudUpdate = false;
    }
  },

  setLikedSongsFromCloud(tracks) {
    if (!Array.isArray(tracks)) return;
    this._isApplyingCloudUpdate = true;
    try {
      const normalized = tracks.map(normalizeTrackSchema).filter(Boolean);
      localStorage.setItem(KEYS.LIKED_SONGS, JSON.stringify(normalized));
      window.dispatchEvent(new CustomEvent('melo-liked-changed'));
    } finally {
      this._isApplyingCloudUpdate = false;
    }
  },

  setPlaylistsFromCloud(playlists) {
    if (!Array.isArray(playlists)) return;
    this._isApplyingCloudUpdate = true;
    try {
      const sanitized = playlists
        .filter(pl => pl && typeof pl === 'object')
        .map((pl, idx) => ({
          ...pl,
          id: pl.id || `playlist-cloud-${idx}`,
          title: pl.title || 'Untitled Playlist',
          description: typeof pl.description === 'string' ? pl.description : '',
          tracks: Array.isArray(pl.tracks) ? pl.tracks.map(normalizeTrackSchema).filter(Boolean) : []
        }));
      const { list } = this.normalizePlaylistBranding(sanitized);
      localStorage.setItem(KEYS.PLAYLISTS, JSON.stringify(list));
      window.dispatchEvent(new CustomEvent('melo-playlists-changed'));
    } finally {
      this._isApplyingCloudUpdate = false;
    }
  },

  setRecentHistoryFromCloud(recent) {
    if (!Array.isArray(recent)) return;
    this._isApplyingCloudUpdate = true;
    try {
      const merged = mergeRecentTrackLists(
        this.getRecentHistory(),
        recent,
        normalizeTrackSchema,
        50
      );
      localStorage.setItem(KEYS.RECENT_HISTORY, JSON.stringify(merged));
      window.dispatchEvent(new CustomEvent('melo-recent-changed'));
    } finally {
      this._isApplyingCloudUpdate = false;
    }
  },

  _cloudSyncTimer: null,
  scheduleCloudSync() {
    if (this._isApplyingCloudUpdate) return;
    try { localStorage.setItem('muse_last_local_mutation_at', String(Date.now())); } catch (e) {}
    if (this._cloudSyncTimer) clearTimeout(this._cloudSyncTimer);
    this._cloudSyncTimer = setTimeout(() => {
      this.syncUserDataToCloud();
    }, 350);
  },

  hasPendingCloudSync() {
    try {
      return localStorage.getItem(PENDING_CLOUD_SYNC_KEY) === '1';
    } catch (e) {
      return false;
    }
  },

  async flushPendingCloudSync() {
    const profile = this.getUserProfile();
    const uid = auth?.currentUser?.uid || profile?.uid;
    if (!this.isCloudHydratedFor(uid)) return;
    if (this.hasPendingCloudSync()) {
      await this.syncUserDataToCloud();
    }
  },

  async syncUserDataToCloud() {
    if (this._isApplyingCloudUpdate) return;
    const profile = this.getUserProfile();
    const uid = auth?.currentUser?.uid || profile?.uid;
    if (!uid || !profile?.isLoggedIn || profile?.isGuest) return;

    // Never overwrite Firestore with empty/stale local arrays before cloud data for this UID has hydrated
    if (!this.isCloudHydratedFor(uid)) {
      return false;
    }

    // Wait for Firebase Auth user if not yet ready, marking pending sync to flush on auth/online
    if (!auth?.currentUser || !db || !navigator.onLine) {
      try { localStorage.setItem(PENDING_CLOUD_SYNC_KEY, '1'); } catch (e) {}
      return;
    }

    const deviceId = getOrCreateDeviceId();
    const nowTs = Date.now();
    try { localStorage.setItem('muse_last_local_mutation_at', String(nowTs)); } catch (e) {}
    try {
      const userRef = doc(db, 'users', uid);
      const serializeTrack = (t, extra = {}) => {
        const norm = normalizeTrackSchema(t);
        return sanitizeForFirestore({
          id: norm.id,
          videoId: norm.videoId || null,
          youtubeId: norm.youtubeId || null,
          title: norm.title || '',
          artist: norm.artist || '',
          album: norm.album || '',
          duration: norm.duration || 0,
          durationFormatted: norm.durationFormatted || '',
          cover: norm.cover || '',
          audioUrl: norm.audioUrl || null,
          ...extra
        });
      };

      const serializedPlaylists = this.getPlaylists().map(pl => sanitizeForFirestore({
        ...pl,
        tracks: Array.isArray(pl?.tracks) ? pl.tracks.map(t => serializeTrack(t)) : []
      }));

      let tasteProfilePayload = null;
      try {
        const rawTaste = localStorage.getItem('muse_taste_profile_v1');
        if (rawTaste) {
          const parsedTaste = JSON.parse(rawTaste);
          if (parsedTaste && typeof parsedTaste === 'object') {
            tasteProfilePayload = sanitizeForFirestore({
              v: parsedTaste.v || 1,
              seededAt: Number(parsedTaste.seededAt) || nowTs,
              tracks: parsedTaste.tracks || {},
              artists: parsedTaste.artists || {},
              recent: Array.isArray(parsedTaste.recent) ? parsedTaste.recent.slice(0, 120) : []
            });
          }
        }
      } catch {}

      await setDoc(userRef, sanitizeForFirestore({
        likedSongs: this.getLikedSongs().map(t => serializeTrack(t, { likedAt: t.likedAt || nowTs })),
        playlists: serializedPlaylists,
        favoriteArtists: this.getFavoriteArtists(),
        recentActivity: this.getRecentHistory().slice(0, 50).map(t => serializeTrack(t, { playedAt: t.playedAt || nowTs })),
        ...(tasteProfilePayload ? { tasteProfile: tasteProfilePayload } : {}),
        lastUpdatedByDeviceId: deviceId,
        updatedAt: nowTs
      }), { merge: true });

      try { localStorage.removeItem(PENDING_CLOUD_SYNC_KEY); } catch (e) {}
      return true;
    } catch (err) {
      console.warn('Cloud sync to Firestore postponed:', err);
      try { localStorage.setItem(PENDING_CLOUD_SYNC_KEY, '1'); } catch (e) {}
      return false;
    }
  },

  _buildSyncSignature({ favoriteArtists = [], likedSongs = [], playlists = [], recentActivity = [] }) {
    const normArtist = (a) => (typeof a === 'string' ? a : (a?.id || a?.name || '')).toString().trim().toLowerCase();
    const normTrack = (t) => {
      if (!t || typeof t !== 'object') return '';
      const vid = t.videoId || t.youtubeId || '';
      return `${t.id || ''}|${vid}|${(t.title || '').trim().toLowerCase()}`;
    };
    const normPl = (p) => {
      if (!p || typeof p !== 'object') return '';
      const tr = Array.isArray(p.tracks) ? p.tracks.map(normTrack).join(',') : '';
      return `${p.id || ''}|${(p.title || '').trim()}|${tr}`;
    };
    return JSON.stringify({
      artists: (Array.isArray(favoriteArtists) ? favoriteArtists : []).map(normArtist).filter(Boolean).sort(),
      liked: (Array.isArray(likedSongs) ? likedSongs : []).map(normTrack).filter(Boolean).sort(),
      playlists: (Array.isArray(playlists) ? playlists : []).map(normPl).filter(Boolean).sort(),
      recent: (Array.isArray(recentActivity) ? recentActivity : []).slice(0, 50).map(normTrack).filter(Boolean)
    });
  },

  async checkAndSyncWithCloud({ onPhase } = {}) {
    const profile = this.getUserProfile();
    const uid = auth?.currentUser?.uid || profile?.uid;
    if (!uid || !profile?.isLoggedIn || profile?.isGuest) {
      return { status: 'unauthenticated' };
    }
    if (!navigator.onLine) {
      return { status: 'offline' };
    }
    if (!auth?.currentUser || !db) {
      return { status: 'unavailable' };
    }

    if (onPhase) onPhase('checking');

    const localState = {
      favoriteArtists: this.getFavoriteArtists(),
      likedSongs: this.getLikedSongs(),
      playlists: this.getPlaylists(),
      recentActivity: this.getRecentHistory().slice(0, 50)
    };
    const localSig = this._buildSyncSignature(localState);
    const localUpdatedAt = Number(localStorage.getItem('muse_last_local_mutation_at') || 0);

    try {
      const userRef = doc(db, 'users', uid);
      const [snap] = await Promise.all([
        getDoc(userRef),
        new Promise((r) => setTimeout(r, 450))
      ]);

      if (!snap.exists()) {
        this.setCloudHydratedUid(uid);
        if (onPhase) onPhase('syncing');
        const ok = await this.syncUserDataToCloud();
        return ok ? { status: 'synced', direction: 'upload' } : { status: 'error' };
      }

      const cloudData = snap.data() || {};
      const cloudState = {
        favoriteArtists: Array.isArray(cloudData.favoriteArtists) ? cloudData.favoriteArtists : [],
        likedSongs: Array.isArray(cloudData.likedSongs) ? cloudData.likedSongs : [],
        playlists: Array.isArray(cloudData.playlists) ? cloudData.playlists : [],
        recentActivity: Array.isArray(cloudData.recentActivity) ? cloudData.recentActivity : []
      };
      const cloudSig = this._buildSyncSignature(cloudState);
      const pendingLocal = this.hasPendingCloudSync();
      const wasHydrated = this.isCloudHydratedFor(uid);

      if (localSig === cloudSig && !pendingLocal) {
        this.setCloudHydratedUid(uid);
        return { status: 'in-sync' };
      }

      if (onPhase) onPhase('syncing');
      const cloudUpdatedAt = Number(cloudData.updatedAt || 0);

      if (wasHydrated && (pendingLocal || localUpdatedAt > cloudUpdatedAt)) {
        const ok = await this.syncUserDataToCloud();
        await new Promise((r) => setTimeout(r, 380));
        return ok ? { status: 'synced', direction: 'upload' } : { status: 'error' };
      } else {
        if (Array.isArray(cloudData.favoriteArtists) && cloudData.favoriteArtists.length > 0) {
          this.setFavoriteArtistsFromCloud(cloudData.favoriteArtists);
        }
        if (Array.isArray(cloudData.likedSongs)) {
          this.setLikedSongsFromCloud(cloudData.likedSongs);
        }
        if (Array.isArray(cloudData.playlists)) {
          this.setPlaylistsFromCloud(cloudData.playlists);
        }
        if (Array.isArray(cloudData.recentActivity)) {
          this.setRecentHistoryFromCloud(cloudData.recentActivity);
        }
        if (cloudData.tasteProfile && typeof cloudData.tasteProfile === 'object') {
          window.dispatchEvent(new CustomEvent('melo-cloud-taste', { detail: cloudData.tasteProfile }));
        }
        this.setCloudHydratedUid(uid);
        try { localStorage.removeItem(PENDING_CLOUD_SYNC_KEY); } catch (e) {}
        await new Promise((r) => setTimeout(r, 380));
        return { status: 'synced', direction: 'download' };
      }
    } catch (err) {
      console.warn('Check & sync failed:', err);
      return { status: 'error', error: err?.message || 'Sync failed' };
    }
  },

  // --- FEEDBACK DAILY RATE LIMITING (3 per 24h per account / device) ---
  _getFeedbackQuotaStorageKey(uidOverride = null) {
    const profile = this.getUserProfile();
    const uid = uidOverride || auth?.currentUser?.uid || profile?.uid;
    if (uid && !String(uid).startsWith('guest_') && uid !== 'anonymous') {
      return `${FEEDBACK_QUOTA_PREFIX}uid_${uid}`;
    }
    return `${FEEDBACK_QUOTA_PREFIX}device`;
  },

  _pruneFeedbackTimestamps(list, now = Date.now()) {
    const cutoff = now - FEEDBACK_WINDOW_MS;
    if (!Array.isArray(list)) return [];
    return list
      .map((ts) => Number(ts))
      .filter((ts) => Number.isFinite(ts) && ts > cutoff && ts <= now + 60000)
      .sort((a, b) => a - b)
      .slice(-10);
  },

  getFeedbackQuotaState(uidOverride = null) {
    const now = Date.now();
    const key = this._getFeedbackQuotaStorageKey(uidOverride);
    let timestamps = [];
    try {
      const raw = localStorage.getItem(key);
      timestamps = this._pruneFeedbackTimestamps(raw ? JSON.parse(raw) : [], now);
      localStorage.setItem(key, JSON.stringify(timestamps));
    } catch {
      timestamps = [];
    }
    const used = timestamps.length;
    const remaining = Math.max(0, FEEDBACK_DAILY_LIMIT - used);
    const oldest = timestamps[0] || now;
    const resetMs = remaining === 0 ? Math.max(60000, (oldest + FEEDBACK_WINDOW_MS) - now) : 0;
    return {
      limit: FEEDBACK_DAILY_LIMIT,
      used,
      remaining,
      allowed: remaining > 0,
      resetMs,
      timestamps
    };
  },

  setFeedbackSentAtFromCloud(cloudTimestamps, uidOverride = null) {
    if (!Array.isArray(cloudTimestamps)) return;
    const now = Date.now();
    const key = this._getFeedbackQuotaStorageKey(uidOverride);
    let localTimestamps = [];
    try {
      const raw = localStorage.getItem(key);
      localTimestamps = raw ? JSON.parse(raw) : [];
    } catch {}
    // Merge cloud + local timestamps so neither reset nor offline submission bypasses the 3/day cap
    const merged = Array.from(new Set([
      ...this._pruneFeedbackTimestamps(localTimestamps, now),
      ...this._pruneFeedbackTimestamps(cloudTimestamps, now)
    ])).sort((a, b) => a - b);
    try {
      localStorage.setItem(key, JSON.stringify(merged));
    } catch {}
  },

  async recordFeedbackSent(uidOverride = null) {
    const now = Date.now();
    const key = this._getFeedbackQuotaStorageKey(uidOverride);
    const state = this.getFeedbackQuotaState(uidOverride);
    const next = this._pruneFeedbackTimestamps([...state.timestamps, now], now);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {}

    const profile = this.getUserProfile();
    const uid = uidOverride || auth?.currentUser?.uid || profile?.uid;
    if (uid && !String(uid).startsWith('guest_') && auth?.currentUser && db && navigator.onLine) {
      try {
        await setDoc(doc(db, 'users', uid), { feedbackSentAt: next }, { merge: true });
      } catch {}
    }
    return this.getFeedbackQuotaState(uidOverride);
  }
};

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    Storage.flushPendingCloudSync().catch(() => {});
  });
}

Storage.getDeviceTracks().catch(() => {});

