// PC Song & Playlist Sharing Service (Shared Firestore Profiles & Notifications + Cross-Platform Push)
import { auth, db } from './firebase.js';
import {
  doc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  onSnapshot,
  writeBatch
} from 'firebase/firestore';
import { playerStore } from './playerStore.js';
import { networkService } from './networkService.js';
import { resolveApiUrl } from '../config/api.js';

const MAX_SHARED_PLAYLIST_TRACKS = 1500;
const MAX_PLAYLIST_PAYLOAD_BYTES = 820 * 1024;
const MAX_NOTIFICATIONS_LIMIT = 50;
export const MAX_NOTE_LENGTH = 500;
const IMPORTED_PLAYLISTS_MAP_KEY = 'muse_pc_imported_shared_playlists_v1';

export function maskEmail(email) {
  const raw = String(email || '').trim().toLowerCase();
  const atIndex = raw.indexOf('@');
  if (atIndex <= 0) return '';
  const local = raw.slice(0, atIndex);
  const domain = raw.slice(atIndex + 1);
  if (!domain) return '';
  if (local.length <= 2) return `${local[0]}*@${domain}`;
  const stars = '*'.repeat(Math.min(Math.max(local.length - 2, 2), 5));
  return `${local[0]}${stars}${local[local.length - 1]}@${domain}`;
}

export function filterDiscoveryProfiles(profiles, rawQuery, currentUid = '') {
  const q = String(rawQuery || '').trim().toLowerCase();
  const seen = new Set();
  const friendPrefix = [];
  const friendPartial = [];

  for (const data of (Array.isArray(profiles) ? profiles : [])) {
    if (!data || typeof data !== 'object') continue;
    const uid = String(data.uid || '').trim();
    if (!uid || seen.has(uid) || (currentUid && uid === currentUid)) continue;

    const name = String(data.name || 'MUSE Listener').trim();
    const nameLower = String(data.nameLower || name).trim().toLowerCase();
    const emailLower = String(data.emailLower || data.email || '').trim().toLowerCase();
    const emailMasked = String(data.emailMasked || maskEmail(emailLower)).trim();
    const emailMaskedLower = emailMasked.toLowerCase();

    if (q.length > 0) {
      const matches =
        nameLower.includes(q)
        || (emailLower && emailLower.includes(q))
        || (emailMaskedLower && emailMaskedLower.includes(q));
      if (!matches) continue;
    }

    seen.add(uid);
    const candidate = {
      uid,
      name,
      emailMasked,
      photoURL: String(data.photoURL || ''),
      isSelf: false
    };

    if (!q || nameLower.startsWith(q) || emailLower.startsWith(q)) {
      friendPrefix.push(candidate);
    } else {
      friendPartial.push(candidate);
    }
  }

  return [...friendPrefix, ...friendPartial];
}

function getTrackMatchKey(track) {
  if (!track || typeof track !== 'object') return '';
  const mediaId = String(track.youtubeId || track.videoId || (!String(track.id || '').startsWith('local_') ? track.id : '') || '').trim();
  if (mediaId) return `id:${mediaId.toLowerCase()}`;
  const title = String(track.title || '').trim().toLowerCase();
  const artist = String(track.artist || '').trim().toLowerCase();
  return title ? `meta:${title}|${artist}` : '';
}

function readImportedPlaylistsMap() {
  try {
    const raw = localStorage.getItem(IMPORTED_PLAYLISTS_MAP_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeImportedPlaylistMapping(notifId, playlistId) {
  if (!notifId || !playlistId) return;
  try {
    const map = readImportedPlaylistsMap();
    map[notifId] = playlistId;
    localStorage.setItem(IMPORTED_PLAYLISTS_MAP_KEY, JSON.stringify(map));
  } catch {}
}

export function isShareableTrack(track) {
  if (!track || typeof track !== 'object') return false;
  if (track.isLocal && !track.youtubeId && !track.videoId) return false;
  return Boolean(track.youtubeId || track.videoId || (track.id && !String(track.id).startsWith('local_')));
}

export function sanitizeShareTrack(track) {
  const clean = track && typeof track === 'object' ? track : {};
  const youtubeId = String(clean.youtubeId || clean.videoId || (!String(clean.id || '').startsWith('local_') ? clean.id : '') || '').trim();
  const pickCover = [clean.cover, clean.thumbnail, clean.artwork, clean.image]
    .find((val) => typeof val === 'string' && val.trim() && !val.startsWith('data:image/svg+xml'));
  const resolvedCover = pickCover
    || (/^[a-zA-Z0-9_-]{11}$/.test(youtubeId) ? `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg` : '');

  return {
    id: String(clean.id || youtubeId || ''),
    youtubeId,
    videoId: String(clean.videoId || youtubeId || ''),
    title: String(clean.title || 'Unknown Track').slice(0, 160),
    artist: String(clean.artist || 'Unknown Artist').slice(0, 140),
    album: String(clean.album || '').slice(0, 140),
    duration: Number(clean.duration) || 0,
    cover: resolvedCover,
    thumbnail: resolvedCover,
    isYoutube: true,
    source: String(clean.source || 'youtube')
  };
}

export function sanitizeSharePlaylist(playlist) {
  const rawTracks = Array.isArray(playlist?.tracks) ? playlist.tracks : [];
  const candidates = rawTracks
    .filter(isShareableTrack)
    .slice(0, MAX_SHARED_PLAYLIST_TRACKS)
    .map(sanitizeShareTrack);

  const shareableTracks = [];
  let runningBytes = 2048;
  for (const item of candidates) {
    const itemBytes = JSON.stringify(item).length + 4;
    if (runningBytes + itemBytes > MAX_PLAYLIST_PAYLOAD_BYTES) break;
    shareableTracks.push(item);
    runningBytes += itemBytes;
  }

  const pickPlaylistCover = [
    playlist?.cover,
    playlist?.coverUrl,
    shareableTracks[0]?.cover,
    shareableTracks[0]?.thumbnail
  ].find((val) => typeof val === 'string' && val.trim() && !val.startsWith('data:image/svg+xml'));
  const coverUrl = String(pickPlaylistCover || '');

  return {
    id: String(playlist?.id || ''),
    title: String(playlist?.title || 'Shared Playlist').trim().slice(0, 120) || 'Shared Playlist',
    description: String(playlist?.description || '').trim().slice(0, 240),
    cover: coverUrl,
    coverUrl,
    trackCount: shareableTracks.length,
    totalOriginalTracks: rawTracks.length,
    tracks: shareableTracks,
    ...(playlist?.isMixPlaylist ? { isMixPlaylist: true } : {}),
    ...(Number(playlist?.crossfadeSec) > 0 ? { crossfadeSec: Number(playlist.crossfadeSec) } : {})
  };
}

class DesktopShareService {
  constructor() {
    this.activeUid = null;
    this.notifications = [];
    this.unreadCount = 0;
    this.permissionError = false;
    this.isLoaded = false;
    this.unsubscribeSnapshot = null;
    this.listeners = new Set();
    this._lastSyncedSignature = '';
    this._directoryCache = [];
    this._directoryFetchedAt = 0;
    this._seenAlertIds = new Set();
  }

  getState() {
    return {
      activeUid: this.activeUid,
      notifications: this.notifications,
      unreadCount: this.unreadCount,
      permissionError: this.permissionError,
      isLoaded: this.isLoaded
    };
  }

  subscribe(callback) {
    if (typeof callback !== 'function') return () => {};
    this.listeners.add(callback);
    callback(this.getState());
    return () => {
      this.listeners.delete(callback);
    };
  }

  _notify() {
    const state = this.getState();
    this.listeners.forEach((cb) => {
      try {
        cb(state);
      } catch (e) {
        console.warn('[DesktopShareService] Subscriber error:', e);
      }
    });
  }

  _isWindowFocused() {
    if (typeof document === 'undefined') return true;
    const visible = document.visibilityState === 'visible';
    const focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
    return visible && focused;
  }

  _markSeen(notifId) {
    if (!notifId) return;
    this._seenAlertIds.add(notifId);
    if (this._seenAlertIds.size > 200) {
      const oldest = this._seenAlertIds.values().next().value;
      this._seenAlertIds.delete(oldest);
    }
  }

  _showDesktopNativeAlert(incoming) {
    const senderName = String(incoming.senderName || 'A MUSE Listener').trim();
    const itemTitle = incoming.type === 'playlist'
      ? String(incoming.playlist?.title || 'a playlist').trim()
      : String(incoming.track?.title || 'a song').trim();
    const title = incoming.type === 'playlist'
      ? `${senderName} sent you a playlist`
      : `${senderName} sent you a song`;
    const body = incoming.note
      ? `${itemTitle} — "${String(incoming.note).trim()}"`
      : itemTitle;

    if (typeof window !== 'undefined' && window.electronAPI?.showNotification) {
      window.electronAPI.showNotification({
        notifId: incoming.id,
        title,
        body
      });
      return;
    }

    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        const n = new Notification(title, { body });
        n.onclick = () => {
          window.focus?.();
          window.dispatchEvent(new CustomEvent('muse-pc-open-notifications', { detail: { notifId: incoming.id } }));
        };
      } catch {}
    }
  }

  async syncPublicProfile(user, profile) {
    if (!db || !user?.uid || networkService.isOnline === false) return;

    const email = String(profile?.email || user.email || '').trim();
    const name = String(profile?.name || user.displayName || (email ? email.split('@')[0] : '') || 'MUSE Listener').trim().slice(0, 120);
    const photoURL = String(profile?.photoURL ?? '');
    const emailLower = email.toLowerCase();
    const nameLower = name.toLowerCase();
    const emailMasked = maskEmail(emailLower);

    const signature = `${user.uid}|${nameLower}|${emailLower}|${photoURL}`;
    if (signature === this._lastSyncedSignature) return;

    try {
      const profileDoc = {
        uid: user.uid,
        name,
        nameLower,
        emailLower,
        emailMasked,
        photoURL,
        updatedAt: Date.now()
      };
      this._mergeDirectoryDocs([profileDoc]);
      await setDoc(doc(db, 'profiles', user.uid), profileDoc, { merge: true });
      this._lastSyncedSignature = signature;
    } catch (e) {
      console.warn('[DesktopShareService] Public profile sync warning:', e?.message || e);
    }
  }

  _mergeDirectoryDocs(list) {
    const byUid = new Map();
    for (const item of this._directoryCache) {
      if (item?.uid) byUid.set(item.uid, item);
    }
    for (const item of (Array.isArray(list) ? list : [])) {
      if (item?.uid) byUid.set(item.uid, item);
    }
    this._directoryCache = Array.from(byUid.values());
  }

  getProfileByUid(uid) {
    const cleanUid = String(uid || '').trim();
    if (!cleanUid) return null;
    return this._directoryCache.find((p) => p?.uid === cleanUid) || null;
  }

  async preloadDirectory() {
    if (!db || !auth?.currentUser?.uid || networkService.isOnline === false) return;
    if (this._directoryCache.length > 0 && (Date.now() - this._directoryFetchedAt) < 2 * 60 * 1000) return;
    try {
      const snap = await getDocs(query(collection(db, 'profiles'), limit(100)));
      const docs = [];
      snap.forEach((docSnap) => {
        docs.push({ uid: docSnap.id, ...(docSnap.data() || {}) });
      });
      this._mergeDirectoryDocs(docs);
      this._directoryFetchedAt = Date.now();
      this._notify();
    } catch {}
  }

  startNotificationsListener(uid) {
    if (!db || !uid) {
      this.stopNotificationsListener();
      return;
    }
    if (this.activeUid === uid && this.unsubscribeSnapshot) return;

    this.stopNotificationsListener();
    this.activeUid = uid;
    this.permissionError = false;
    this.preloadDirectory().catch(() => {});

    const listenerStartedAt = Date.now();
    let isInitialSnapshot = true;

    const notifRef = query(
      collection(db, 'users', uid, 'notifications'),
      orderBy('createdAt', 'desc'),
      limit(MAX_NOTIFICATIONS_LIMIT)
    );

    this.unsubscribeSnapshot = onSnapshot(
      notifRef,
      (snapshot) => {
        const items = [];
        let unread = 0;
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() || {};
          const item = {
            id: docSnap.id,
            ...data,
            read: Boolean(data.read),
            dismissed: Boolean(data.dismissed),
            createdAt: Number(data.createdAt) || Date.now()
          };
          if (!item.read && !item.dismissed) unread += 1;
          items.push(item);
        });

        this.notifications = items;
        this.unreadCount = unread;
        this.permissionError = false;
        this.isLoaded = true;
        this._notify();

        if (isInitialSnapshot) {
          isInitialSnapshot = false;
          items.forEach((it) => this._markSeen(it.id));
          return;
        }

        const newlyAdded = [];
        snapshot.docChanges?.().forEach((change) => {
          if (change.type !== 'added') return;
          const raw = change.doc?.data?.() || {};
          const item = {
            id: change.doc.id,
            ...raw,
            read: Boolean(raw.read),
            dismissed: Boolean(raw.dismissed),
            createdAt: Number(raw.createdAt) || Date.now()
          };
          if (item.read || item.dismissed) return;
          if (item.createdAt < listenerStartedAt - 10000) return;
          if (this._seenAlertIds.has(item.id)) return;
          newlyAdded.push(item);
        });

        for (const incoming of newlyAdded) {
          this._markSeen(incoming.id);
          if (this._isWindowFocused()) {
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('muse-pc-inapp-share', { detail: incoming }));
            }
          } else {
            this._showDesktopNativeAlert(incoming);
          }
        }
      },
      (err) => {
        console.warn('[DesktopShareService] Notifications listener error:', err?.code || err?.message || err);
        if (err?.code === 'permission-denied') {
          this.permissionError = true;
        }
        this.isLoaded = true;
        this._notify();
      }
    );
  }

  stopNotificationsListener() {
    if (this.unsubscribeSnapshot) {
      try {
        this.unsubscribeSnapshot();
      } catch {}
      this.unsubscribeSnapshot = null;
    }
    this.activeUid = null;
    this.notifications = [];
    this.unreadCount = 0;
    this.permissionError = false;
    this.isLoaded = false;
    this._lastSyncedSignature = '';
    this._notify();
  }

  async searchUsers(rawQuery) {
    if (!db) throw new Error('Cloud database is unavailable.');
    const currentUser = auth?.currentUser;
    if (!currentUser?.uid) {
      throw new Error('Sign in with your account to search and send to friends.');
    }
    if (networkService.isOnline === false) {
      throw new Error('You are currently offline.');
    }

    const q = String(rawQuery || '').trim().toLowerCase();
    const currentUid = currentUser.uid;
    const profilesRef = collection(db, 'profiles');

    const queries = q.length >= 1
      ? [
          getDocs(query(profilesRef, where('nameLower', '>=', q), where('nameLower', '<=', `${q}\uf8ff`), limit(25))),
          getDocs(query(profilesRef, where('emailLower', '>=', q), where('emailLower', '<=', `${q}\uf8ff`), limit(25))),
          getDocs(query(profilesRef, limit(100)))
        ]
      : [getDocs(query(profilesRef, limit(100)))];

    const settled = await Promise.allSettled(queries);
    const docs = [];
    let permissionErrorCount = 0;

    for (const outcome of settled) {
      if (outcome.status === 'fulfilled') {
        outcome.value.forEach((docSnap) => {
          docs.push({ uid: docSnap.id, ...(docSnap.data() || {}) });
        });
      } else if (outcome.reason?.code === 'permission-denied') {
        permissionErrorCount += 1;
      }
    }

    if (permissionErrorCount === settled.length) {
      throw new Error('Firestore permissions need update to search listeners.');
    }

    this._mergeDirectoryDocs(docs);
    this._directoryFetchedAt = Date.now();
    return filterDiscoveryProfiles(this._directoryCache, q, currentUid);
  }

  async _sendRemoteAndroidPush({ recipientUid, notifId, type, senderName, itemTitle, note = '', coverUrl = '' }) {
    const sender = auth?.currentUser;
    if (!sender || !recipientUid) return;
    try {
      const idToken = await sender.getIdToken();
      if (!idToken) return;
      await fetch(resolveApiUrl('/api/push'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          recipientUid,
          notifId,
          type,
          senderName,
          itemTitle,
          note,
          coverUrl
        })
      }).catch(() => {});
    } catch {}
  }

  async sendShareNotification({ recipient, type, track = null, playlist = null, note = '', senderProfile = null }) {
    if (!db) throw new Error('Cloud database is unavailable.');
    const sender = auth?.currentUser;
    if (!sender?.uid) {
      throw new Error('Sign in with your account to share music.');
    }
    if (networkService.isOnline === false) {
      throw new Error('You are offline. Reconnect to send.');
    }
    if (!recipient?.uid) {
      throw new Error('Choose a friend to send to.');
    }
    if (recipient.uid === sender.uid) {
      throw new Error('You cannot select or send to your own account.');
    }

    const senderName = String(senderProfile?.name || sender.displayName || 'A MUSE Listener').trim().slice(0, 120);
    const senderEmail = String(senderProfile?.email || sender.email || '').trim();
    const senderPhotoURL = String(senderProfile?.photoURL || sender.photoURL || '');
    const cleanNote = String(note || '').trim().slice(0, MAX_NOTE_LENGTH);

    const payload = {
      type: type === 'playlist' ? 'playlist' : 'track',
      senderUid: sender.uid,
      senderName,
      senderEmailMasked: maskEmail(senderEmail),
      senderPhotoURL,
      recipientUid: recipient.uid,
      read: false,
      createdAt: Date.now()
    };

    if (cleanNote) {
      payload.note = cleanNote;
    }

    if (payload.type === 'track') {
      if (!isShareableTrack(track)) {
        throw new Error('Only streamed songs can be shared with friends.');
      }
      payload.track = sanitizeShareTrack(track);
    } else {
      const sanitizedPlaylist = sanitizeSharePlaylist(playlist);
      if (sanitizedPlaylist.tracks.length === 0) {
        throw new Error('This playlist has no streamed songs to share yet.');
      }
      payload.playlist = sanitizedPlaylist;
    }

    const ref = await addDoc(collection(db, 'users', recipient.uid, 'notifications'), payload);

    const itemTitle = payload.type === 'playlist'
      ? payload.playlist?.title || 'a playlist'
      : payload.track?.title || 'a song';
    const coverUrl = payload.type === 'playlist'
      ? (payload.playlist?.cover || payload.playlist?.coverUrl || payload.playlist?.tracks?.[0]?.cover || senderPhotoURL || '')
      : (payload.track?.cover || payload.track?.thumbnail || senderPhotoURL || '');

    this._sendRemoteAndroidPush({
      recipientUid: recipient.uid,
      notifId: ref.id,
      type: payload.type,
      senderName,
      itemTitle,
      note: cleanNote,
      coverUrl
    });

    return { id: ref.id, ...payload };
  }

  async markAsRead(notifId) {
    const uid = this.activeUid || auth?.currentUser?.uid;
    if (!db || !uid || !notifId) return;
    try {
      await updateDoc(doc(db, 'users', uid, 'notifications', notifId), {
        read: true,
        readAt: Date.now()
      });
    } catch {}
  }

  async markAllAsRead() {
    const uid = this.activeUid || auth?.currentUser?.uid;
    if (!db || !uid) return;
    const unreadItems = this.notifications.filter((n) => !n.read);
    if (unreadItems.length === 0) return;
    try {
      const batch = writeBatch(db);
      const now = Date.now();
      unreadItems.forEach((item) => {
        batch.update(doc(db, 'users', uid, 'notifications', item.id), {
          read: true,
          readAt: now
        });
      });
      await batch.commit();
    } catch {}
  }

  async dismissNotification(notifId) {
    const uid = this.activeUid || auth?.currentUser?.uid;
    if (!db || !uid || !notifId) return;
    try {
      await updateDoc(doc(db, 'users', uid, 'notifications', notifId), {
        dismissed: true,
        read: true,
        dismissedAt: Date.now()
      });
    } catch {}
  }

  async deleteNotification(notifId) {
    const uid = this.activeUid || auth?.currentUser?.uid;
    if (!db || !uid || !notifId) return;
    try {
      await deleteDoc(doc(db, 'users', uid, 'notifications', notifId));
    } catch {}
  }

  getPlaylistImportStatus(notif) {
    const payload = notif?.playlist;
    if (!payload) return { isImported: false, playlist: null };

    const allPlaylists = (playerStore.getPlaylists() || []).filter((p) => p && !p.isLikedFolder);
    const map = readImportedPlaylistsMap();
    const mappedId = notif?.id ? map[notif.id] : null;
    if (mappedId) {
      const exactMatch = allPlaylists.find((p) => p.id === mappedId);
      if (exactMatch) return { isImported: true, playlist: exactMatch };
    }

    const baseTitle = String(payload.title || '').trim().toLowerCase();
    const incomingKeys = new Set((payload.tracks || []).map(getTrackMatchKey).filter(Boolean));
    if (baseTitle && incomingKeys.size > 0) {
      const heuristic = allPlaylists.find((p) => {
        const pTitle = String(p.title || '').trim().toLowerCase();
        if (pTitle !== baseTitle && pTitle !== `${baseTitle} (shared)`) return false;
        const pTracks = Array.isArray(p.tracks) ? p.tracks : [];
        return pTracks.some((t) => incomingKeys.has(getTrackMatchKey(t)));
      });
      if (heuristic) return { isImported: true, playlist: heuristic };
    }

    return { isImported: false, playlist: null };
  }

  saveSharedTrack(track) {
    if (!track) return { saved: false, alreadySaved: false };
    const clean = sanitizeShareTrack(track);
    if (playerStore.isLiked(clean)) {
      return { saved: true, alreadySaved: true };
    }
    playerStore.toggleLike(clean);
    return { saved: true, alreadySaved: false };
  }

  importSharedPlaylist(playlistPayload, notifId = null) {
    const sanitized = sanitizeSharePlaylist(playlistPayload);
    if (!sanitized.tracks.length) {
      throw new Error('This shared playlist has no tracks to import.');
    }

    const baseTitle = sanitized.title || 'Shared Playlist';
    const existingNames = new Set((playerStore.getPlaylists() || []).map((p) => String(p.title || '').trim().toLowerCase()));
    let finalTitle = baseTitle;
    if (existingNames.has(finalTitle.toLowerCase())) {
      finalTitle = `${baseTitle} (Shared)`;
    }

    const extra = {};
    if (sanitized.isMixPlaylist) extra.isMixPlaylist = true;
    if (sanitized.crossfadeSec > 0) extra.crossfadeSec = sanitized.crossfadeSec;
    if (sanitized.cover) extra.cover = sanitized.cover;

    const created = playerStore.createPlaylist(
      finalTitle,
      sanitized.description || 'Shared with you on MUSE',
      extra
    );
    const { addedCount } = playerStore.addTracksToPlaylist(created.id, sanitized.tracks);
    if (notifId) {
      writeImportedPlaylistMapping(notifId, created.id);
    }
    return { playlist: playerStore.getPlaylist(created.id) || created, addedCount };
  }
}

export const desktopShareService = new DesktopShareService();

