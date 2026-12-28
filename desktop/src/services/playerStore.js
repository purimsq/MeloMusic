// Central State Store for Playback, Liked Songs, Playlists, and Recent Activity
// Persisted in localStorage and synchronized with Firebase Firestore when logged in
import { auth, db } from './firebase.js';
import { doc, setDoc } from 'firebase/firestore';
import { isSameTrackIdentity, mergeRecentTrackLists, getCanonicalTrackKey } from '../../../shared/trackUtils.js';

const DEVICE_ID_KEY = 'muse_pc_device_id';
const PENDING_CLOUD_SYNC_KEY = 'muse_pc_pending_cloud_sync';

export function getOrCreateDesktopDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = `pc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return `pc-${Math.random().toString(36).slice(2, 8)}`;
  }
}

export function sanitizeForFirestore(val) {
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

function normalizeDesktopTrack(t) {
  if (!t || typeof t !== 'object') return t;
  const rawVid = t.videoId || t.youtubeId ||
    (typeof t.id === 'string' && t.id.startsWith('yt-') ? t.id.slice(3) : '');
  const cleanVid = rawVid ? String(rawVid).trim() : null;
  const dur = Number(t.duration) || 0;
  const mins = Math.floor(dur / 60);
  const secs = Math.floor(dur % 60);
  return {
    ...t,
    id: t.id || (cleanVid ? `yt-${cleanVid}` : `trk-${Date.now()}`),
    videoId: cleanVid || t.videoId || null,
    youtubeId: cleanVid || t.youtubeId || null,
    title: t.title || '',
    artist: t.artist || '',
    album: t.album || '',
    duration: dur,
    durationFormatted: t.durationFormatted || (dur > 0 ? `${mins}:${secs < 10 ? '0' : ''}${secs}` : ''),
    cover: t.cover || ''
  };
}

const STORAGE_KEYS = {
  LIKED: 'melo_desktop_liked_songs',
  PLAYLISTS: 'melo_desktop_playlists',
  RECENT: 'melo_desktop_recent_activity',
  SETTINGS: 'melo_desktop_player_settings',
  SEARCH_HISTORY: 'melo_desktop_search_history'
};

class PlayerStore {
  constructor() {
    this.subscribers = new Set();
    this.cloudSyncTimer = null;
    this.hydratedCloudUid = null;
    this.likedSongs = this.load(STORAGE_KEYS.LIKED, []);
    this.playlists = this.load(STORAGE_KEYS.PLAYLISTS, [
      {
        id: 'pl-favorites',
        title: 'Late Night Chill & Vibe',
        description: 'Atmospheric evening jams and chill visualizers.',
        cover: 'https://images.unsplash.com/photo-1518609878373-06d740f60d8b?auto=format&fit=crop&w=600&q=80',
        tracks: []
      },
      {
        id: 'pl-focus',
        title: 'Deep Focus & Flow',
        description: 'Instrumental rhythms for intense concentration.',
        cover: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=600&q=80',
        tracks: []
      }
    ]);
    this.recentActivity = this.load(STORAGE_KEYS.RECENT, []);
    const savedHistory = this.load(STORAGE_KEYS.SEARCH_HISTORY, []);
    this.searchHistory = Array.isArray(savedHistory) ? savedHistory.slice(0, 9) : [];
    this.settings = this.load(STORAGE_KEYS.SETTINGS, {
      volume: 0.85,
      isMuted: false,
      playerMode: 'song', // 'song' by default | 'video'
      repeatMode: 'all', // 'off' | 'all' | 'one'
      isShuffle: false
    });
  }

  load(key, fallback) {
    try {
      const saved = localStorage.getItem(key);
      return saved ? JSON.parse(saved) : fallback;
    } catch {
      return fallback;
    }
  }

  save(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {
      console.warn('Storage save error:', e);
    }
  }

  subscribe(listener) {
    this.subscribers.add(listener);
    return () => this.subscribers.delete(listener);
  }

  notify(eventType, payload) {
    this.subscribers.forEach((fn) => {
      try {
        fn(eventType, payload);
      } catch (e) {
        console.error('Subscriber error:', e);
      }
    });
  }

  // LIKED SONGS
  getLikedSongs() {
    return [...this.likedSongs];
  }

  isLiked(trackOrId) {
    if (!trackOrId) return false;
    const targetId = typeof trackOrId === 'object'
      ? (trackOrId.videoId || trackOrId.id)
      : trackOrId;
    if (!targetId || typeof targetId !== 'string') return false;

    const cleanTargetId = targetId.startsWith('yt-') ? targetId.replace('yt-', '') : targetId;
    if (!cleanTargetId) return false;

    return this.likedSongs.some((t) => {
      const tId = t.id || '';
      const tVid = t.videoId || '';
      const cleanTId = typeof tId === 'string' && tId.startsWith('yt-') ? tId.replace('yt-', '') : tId;
      const cleanTVid = typeof tVid === 'string' && tVid.startsWith('yt-') ? tVid.replace('yt-', '') : tVid;
      return (
        (cleanTargetId && cleanTId && cleanTargetId === cleanTId) ||
        (cleanTargetId && cleanTVid && cleanTargetId === cleanTVid) ||
        (targetId && tId && targetId === tId) ||
        (targetId && tVid && targetId === tVid)
      );
    });
  }

  toggleLike(track) {
    if (!track) return { isLiked: false, message: '' };

    const existsIndex = this.likedSongs.findIndex(
      (t) => t.id === track.id || (t.videoId && track.videoId && t.videoId === track.videoId)
    );

    let isLiked = false;
    let message = '';

    if (existsIndex >= 0) {
      this.likedSongs.splice(existsIndex, 1);
      isLiked = false;
      message = `Removed "${track.title}" from Liked Songs`;
    } else {
      this.likedSongs.unshift({
        ...track,
        likedAt: Date.now()
      });
      isLiked = true;
      message = `Added "${track.title}" to Liked Songs`;
    }

    this.save(STORAGE_KEYS.LIKED, this.likedSongs);
    this.notify('likedChange', { track, isLiked, message, count: this.likedSongs.length });
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('melo-pc-liked-changed', { detail: { track, isLiked } }));
    }
    this.scheduleCloudSync();
    return { isLiked, message };
  }

  // Cloud hydration guards & non-destructive merge helpers
  setCloudHydratedUid(uid) {
    this.hydratedCloudUid = uid || null;
  }

  isCloudHydratedFor(uid) {
    return Boolean(uid) && this.hydratedCloudUid === uid;
  }

  clearSessionForAccountSwitch() {
    if (this.cloudSyncTimer) {
      clearTimeout(this.cloudSyncTimer);
      this.cloudSyncTimer = null;
    }
    this.hydratedCloudUid = null;
    this.likedSongs = [];
    this.playlists = [];
    this.recentActivity = [];
    try {
      localStorage.removeItem(STORAGE_KEYS.LIKED);
      localStorage.removeItem(STORAGE_KEYS.PLAYLISTS);
      localStorage.removeItem(STORAGE_KEYS.RECENT);
      localStorage.removeItem(PENDING_CLOUD_SYNC_KEY);
    } catch {}
    this.notify('likedChange', { count: 0 });
    this.notify('playlistsChange', { playlists: [] });
    this.notify('recentChange', { recentActivity: [] });
  }

  _isSameTrackIdentity(a, b) {
    return isSameTrackIdentity(a, b);
  }

  setLikedSongsFromCloud(tracks) {
    if (!Array.isArray(tracks)) return;
    this.isApplyingCloudUpdate = true;
    try {
      const normalized = tracks.map(normalizeDesktopTrack).filter(Boolean);
      this.likedSongs = normalized;
      this.save(STORAGE_KEYS.LIKED, normalized);
      this.notify('likedChange', { count: normalized.length });
    } finally {
      this.isApplyingCloudUpdate = false;
    }
  }

  mergeLikedSongsFromCloud(cloudTracks) {
    if (!Array.isArray(cloudTracks)) return false;
    this.isApplyingCloudUpdate = true;
    let hasLocalOnly = false;
    try {
      const merged = cloudTracks.map(normalizeDesktopTrack).filter(Boolean);
      for (const localTrack of this.likedSongs || []) {
        const normLocal = normalizeDesktopTrack(localTrack);
        if (normLocal && !merged.some((c) => this._isSameTrackIdentity(c, normLocal))) {
          merged.push(normLocal);
          hasLocalOnly = true;
        }
      }
      this.likedSongs = merged;
      this.save(STORAGE_KEYS.LIKED, merged);
      this.notify('likedChange', { count: merged.length });
    } finally {
      this.isApplyingCloudUpdate = false;
    }
    return hasLocalOnly;
  }

  setPlaylistsFromCloud(playlists) {
    if (!Array.isArray(playlists)) return;
    this.isApplyingCloudUpdate = true;
    try {
      const normalized = playlists
        .filter((pl) => pl && typeof pl === 'object')
        .map((pl, idx) => ({
          ...pl,
          id: pl.id || `pl-cloud-${idx}`,
          title: pl.title || 'Untitled Playlist',
          description: typeof pl.description === 'string' ? pl.description : '',
          tracks: Array.isArray(pl.tracks) ? pl.tracks.map(normalizeDesktopTrack).filter(Boolean) : []
        }));
      this.playlists = normalized;
      this.save(STORAGE_KEYS.PLAYLISTS, normalized);
      this.notify('playlistsChange', { playlists: normalized });
    } finally {
      this.isApplyingCloudUpdate = false;
    }
  }

  mergePlaylistsFromCloud(cloudPlaylists) {
    if (!Array.isArray(cloudPlaylists)) return false;
    this.isApplyingCloudUpdate = true;
    let hasLocalOnly = false;
    try {
      const STARTER_IDS = new Set(['pl-favorites', 'pl-focus', 'playlist-favorites']);
      const normalizedCloud = cloudPlaylists
        .filter((pl) => pl && typeof pl === 'object')
        .map((pl, idx) => ({
          ...pl,
          id: pl.id || `pl-cloud-${idx}`,
          title: pl.title || 'Untitled Playlist',
          description: typeof pl.description === 'string' ? pl.description : '',
          tracks: Array.isArray(pl.tracks) ? pl.tracks.map(normalizeDesktopTrack).filter(Boolean) : []
        }));

      const merged = normalizedCloud.map((pl) => ({ ...pl, tracks: [...pl.tracks] }));
      for (const localPl of this.playlists || []) {
        if (!localPl || typeof localPl !== 'object') continue;
        const localTracks = Array.isArray(localPl.tracks) ? localPl.tracks.map(normalizeDesktopTrack).filter(Boolean) : [];
        const isEmptyStarter = STARTER_IDS.has(localPl.id) && localTracks.length === 0;
        if (isEmptyStarter) continue;

        const target = merged.find((c) => c.id === localPl.id);
        if (target) {
          for (const lt of localTracks) {
            if (!target.tracks.some((ct) => this._isSameTrackIdentity(ct, lt))) {
              target.tracks.push(lt);
              hasLocalOnly = true;
            }
          }
          if (!target.cover && localPl.cover) target.cover = localPl.cover;
        } else {
          merged.push({
            ...localPl,
            tracks: localTracks
          });
          hasLocalOnly = true;
        }
      }

      this.playlists = merged;
      this.save(STORAGE_KEYS.PLAYLISTS, merged);
      this.notify('playlistsChange', { playlists: merged });
    } finally {
      this.isApplyingCloudUpdate = false;
    }
    return hasLocalOnly;
  }

  setRecentActivityFromCloud(recent) {
    this.mergeRecentActivityFromCloud(recent);
  }

  mergeRecentActivityFromCloud(cloudRecent) {
    if (!Array.isArray(cloudRecent)) return false;
    this.isApplyingCloudUpdate = true;
    let hasLocalOnly = false;
    try {
      const localKeys = new Set((this.recentActivity || []).map((t) => getCanonicalTrackKey(t) || t?.id || t?.videoId).filter(Boolean));
      const cloudKeys = new Set(cloudRecent.map((t) => getCanonicalTrackKey(t) || t?.id || t?.videoId).filter(Boolean));
      for (const lk of localKeys) {
        if (!cloudKeys.has(lk)) {
          hasLocalOnly = true;
          break;
        }
      }
      const merged = mergeRecentTrackLists(
        this.recentActivity,
        cloudRecent,
        normalizeDesktopTrack,
        50
      );
      this.recentActivity = merged;
      this.save(STORAGE_KEYS.RECENT, merged);
      this.notify('recentChange', { recentActivity: merged });
    } finally {
      this.isApplyingCloudUpdate = false;
    }
    return hasLocalOnly;
  }

  scheduleCloudSync() {
    if (this.isApplyingCloudUpdate) return;
    if (this.cloudSyncTimer) clearTimeout(this.cloudSyncTimer);
    this.cloudSyncTimer = setTimeout(() => {
      this.syncToCloud();
    }, 350);
  }

  async flushPendingCloudSync() {
    const uid = auth?.currentUser?.uid;
    if (!this.isCloudHydratedFor(uid)) return;
    try {
      if (localStorage.getItem(PENDING_CLOUD_SYNC_KEY) === '1') {
        await this.syncToCloud();
      }
    } catch {}
  }

  async syncToCloud() {
    if (this.isApplyingCloudUpdate) return false;
    const user = auth?.currentUser;
    if (!user || !db) {
      try { localStorage.setItem(PENDING_CLOUD_SYNC_KEY, '1'); } catch {}
      return false;
    }
    if (!this.isCloudHydratedFor(user.uid)) {
      return false;
    }
    try {
      const userRef = doc(db, 'users', user.uid);
      const serializeTrack = (t, extra = {}) => {
        const norm = normalizeDesktopTrack(t);
        return sanitizeForFirestore({
          id: norm.id,
          videoId: norm.videoId || norm.id,
          youtubeId: norm.youtubeId || norm.videoId || null,
          title: norm.title || '',
          artist: norm.artist || '',
          album: norm.album || '',
          duration: norm.duration || 0,
          durationFormatted: norm.durationFormatted || '3:30',
          cover: norm.cover || '',
          ...extra
        });
      };
      const nowTs = Date.now();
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

      await setDoc(
        userRef,
        sanitizeForFirestore({
          likedSongs: this.likedSongs.map((t) => serializeTrack(t, { likedAt: t.likedAt || nowTs })),
          playlists: this.playlists.map((pl) => ({
            ...pl,
            tracks: Array.isArray(pl?.tracks) ? pl.tracks.map((t) => serializeTrack(t)) : []
          })),
          recentActivity: this.recentActivity.slice(0, 50).map((t) => serializeTrack(t, { playedAt: t.playedAt || nowTs })),
          ...(tasteProfilePayload ? { tasteProfile: tasteProfilePayload } : {}),
          lastUpdatedByDeviceId: getOrCreateDesktopDeviceId(),
          updatedAt: nowTs
        }),
        { merge: true }
      );
      try { localStorage.removeItem(PENDING_CLOUD_SYNC_KEY); } catch {}
      return true;
    } catch (e) {
      console.warn('playerStore cloud sync notice:', e);
      try { localStorage.setItem(PENDING_CLOUD_SYNC_KEY, '1'); } catch {}
      return false;
    }
  }

  // PLAYLISTS
  getPlaylists() {
    return [...this.playlists];
  }

  getPlaylist(playlistId) {
    return this.playlists.find((p) => p.id === playlistId) || null;
  }

  createPlaylist(title, description = '', extra = {}) {
    const trimmedTitle = (title || 'New Playlist').trim();
    const newPl = {
      id: `pl-${Date.now()}`,
      title: trimmedTitle,
      description: description || 'Created on MUSE Desktop',
      cover: '',
      createdAt: Date.now(),
      tracks: [],
      ...(extra && typeof extra === 'object' ? extra : {})
    };

    this.playlists.unshift(newPl);
    this.save(STORAGE_KEYS.PLAYLISTS, this.playlists);
    this.notify('playlistsChange', { playlists: this.playlists, newPlaylist: newPl });
    this.scheduleCloudSync();
    return newPl;
  }

  addTrackToPlaylist(playlistId, track) {
    const pl = this.playlists.find((p) => p.id === playlistId);
    if (!pl || !track) return false;

    // Check duplicate
    if (!pl.tracks.some((t) => t.id === track.id || (t.videoId && t.videoId === track.videoId))) {
      pl.tracks.push(track);
      if (track.cover && (!pl.cover || pl.cover.includes('unsplash'))) {
        pl.cover = track.cover;
      }
      this.save(STORAGE_KEYS.PLAYLISTS, this.playlists);
      this.notify('playlistsChange', { playlists: this.playlists, updatedPlaylist: pl });
      this.scheduleCloudSync();
      return true;
    }
    return false;
  }

  addTracksToPlaylist(playlistId, tracks = []) {
    const pl = this.playlists.find((p) => p.id === playlistId);
    if (!pl || !Array.isArray(tracks) || tracks.length === 0) {
      return { addedCount: 0, skippedCount: 0, playlist: null };
    }

    if (!Array.isArray(pl.tracks)) {
      pl.tracks = [];
    }

    let addedCount = 0;
    let skippedCount = 0;

    tracks.forEach((track) => {
      if (!track) return;
      const isDuplicate = pl.tracks.some(
        (t) => (t.id && track.id && t.id === track.id) ||
               (t.videoId && track.videoId && t.videoId === track.videoId)
      );

      if (!isDuplicate) {
        pl.tracks.push(track);
        if (track.cover && (!pl.cover || pl.cover.includes('unsplash'))) {
          pl.cover = track.cover;
        }
        addedCount++;
      } else {
        skippedCount++;
      }
    });

    if (addedCount > 0) {
      this.save(STORAGE_KEYS.PLAYLISTS, this.playlists);
      this.notify('playlistsChange', { playlists: this.playlists, updatedPlaylist: pl });
      this.scheduleCloudSync();
    }

    return { addedCount, skippedCount, playlist: pl };
  }

  removeTrackFromPlaylist(playlistId, trackId) {
    const pl = this.playlists.find((p) => p.id === playlistId);
    if (!pl) return false;

    pl.tracks = pl.tracks.filter((t) => t.id !== trackId && t.videoId !== trackId);
    if (pl.tracks.length === 0) {
      pl.cover = '';
    } else if (pl.tracks[0]?.cover) {
      pl.cover = pl.tracks[0].cover;
    }
    this.save(STORAGE_KEYS.PLAYLISTS, this.playlists);
    this.notify('playlistsChange', { playlists: this.playlists, updatedPlaylist: pl });
    this.scheduleCloudSync();
    return true;
  }

  deletePlaylist(playlistId) {
    this.playlists = this.playlists.filter((p) => p.id !== playlistId);
    this.save(STORAGE_KEYS.PLAYLISTS, this.playlists);
    this.notify('playlistsChange', { playlists: this.playlists });
    this.scheduleCloudSync();
    return true;
  }

  // RECENT ACTIVITY
  getRecentActivity() {
    return [...this.recentActivity];
  }

  recordRecentTrack(track) {
    if (!track || !track.title) return;

    // Filter out existing instance
    this.recentActivity = this.recentActivity.filter(
      (t) => t.id !== track.id && (!track.videoId || t.videoId !== track.videoId)
    );

    // Prepend new record
    this.recentActivity.unshift({
      ...track,
      playedAt: Date.now()
    });

    // FIFO: Keep strictly the last 50 tracks aligned with Mobile
    if (this.recentActivity.length > 50) {
      this.recentActivity = this.recentActivity.slice(0, 50);
    }

    this.save(STORAGE_KEYS.RECENT, this.recentActivity);
    this.notify('recentChange', { recentActivity: this.recentActivity });
    this.scheduleCloudSync();
  }

  clearRecentActivity() {
    this.recentActivity = [];
    this.save(STORAGE_KEYS.RECENT, []);
    this.notify('recentChange', { recentActivity: [] });
    this.scheduleCloudSync();
  }

  // SEARCH HISTORY (FIFO queue maintaining the 9 most recent unique queries)
  getSearchHistory() {
    return Array.isArray(this.searchHistory) ? [...this.searchHistory].slice(0, 9) : [];
  }

  addSearchHistory(query) {
    const trimmed = (query || '').trim();
    if (!trimmed) return;
    const current = Array.isArray(this.searchHistory) ? this.searchHistory : [];
    // Remove previous instance so it moves to front (most recent)
    const filtered = current.filter((item) => item.toLowerCase() !== trimmed.toLowerCase());
    // FIFO eviction: prepend newest search, keep only the 9 most recent
    this.searchHistory = [trimmed, ...filtered].slice(0, 9);
    this.save(STORAGE_KEYS.SEARCH_HISTORY, this.searchHistory);
    this.notify('searchHistoryChange', { searchHistory: this.searchHistory });
  }

  removeSearchHistory(query) {
    const trimmed = (query || '').trim().toLowerCase();
    const current = Array.isArray(this.searchHistory) ? this.searchHistory : [];
    this.searchHistory = current.filter((item) => item.toLowerCase() !== trimmed);
    this.save(STORAGE_KEYS.SEARCH_HISTORY, this.searchHistory);
    this.notify('searchHistoryChange', { searchHistory: this.searchHistory });
  }

  clearSearchHistory() {
    this.searchHistory = [];
    this.save(STORAGE_KEYS.SEARCH_HISTORY, []);
    this.notify('searchHistoryChange', { searchHistory: [] });
  }

  // SETTINGS
  getSettings() {
    return { ...this.settings };
  }

  updateSettings(updates) {
    this.settings = { ...this.settings, ...updates };
    this.save(STORAGE_KEYS.SETTINGS, this.settings);
    this.notify('settingsChange', this.settings);
  }

  // PLAYBACK SESSION PERSISTENCE (Spotify-style restore on launch / after sudden exit)
  getPlaybackSession() {
    return this.load('melo_desktop_playback_session', null);
  }

  savePlaybackSession(session) {
    if (!session || !session.currentTrack) return;
    this.save('melo_desktop_playback_session', session);
  }
}

export const playerStore = new PlayerStore();
