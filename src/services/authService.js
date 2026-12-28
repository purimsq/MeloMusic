// Enterprise Authentication Service (Firebase Auth + 2-Step Email Verification OTP + Bidirectional Firestore Sync)
import { auth, db, googleProvider } from '../config/firebase.js';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  updateProfile
} from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot } from 'firebase/firestore';
import { Storage, getOrCreateDeviceId } from './storage.js';
import { networkService } from './networkService.js';
import { shareService } from './shareService.js';
import { tasteEngine } from './tasteEngine.js';
import { resolveApiUrl } from '../config/api.js';

const MAX_CONCURRENT_DEVICES = 5; // Supports at least 3+ shared users simultaneously
const PENDING_OTP_SESSION_KEY = 'muse_pending_otp_v1';
const LOCAL_AUTH_SESSION_KEY = 'muse_auth_session_v1';

class AuthService {
  constructor() {
    this.currentUser = null;
    this.userProfile = this._restoreLocalAuthSession();
    this.pendingOtp = this._readPendingOtp(); // { email, password, name, code, timestamp }
    this.authListeners = [];
    this.unsubscribeCloudDoc = null;
    this.activeCloudUid = null;
    this._syncInFlight = new Map();

    this.init();
  }

  _restoreLocalAuthSession() {
    const profile = Storage.getUserProfile();
    if (profile && profile.isLoggedIn) {
      this._persistLocalAuthSession(profile);
      return profile;
    }
    try {
      const raw = localStorage.getItem(LOCAL_AUTH_SESSION_KEY);
      if (!raw) return profile;
      const saved = JSON.parse(raw);
      if (saved && saved.isLoggedIn && saved.uid) {
        const recovered = {
          uid: saved.uid,
          name: saved.name || 'MUSE Listener',
          email: saved.email || '',
          photoURL: saved.photoURL || null,
          isLoggedIn: true,
          isGuest: !!saved.isGuest,
          favoriteArtists: Storage.getFavoriteArtists(),
          createdAt: saved.createdAt || Date.now(),
          lastLogin: saved.lastVerifiedAt || Date.now()
        };
        Storage.setUserProfile(recovered);
        return recovered;
      }
    } catch {}
    return profile;
  }

  _persistLocalAuthSession(profile) {
    if (!profile || !profile.isLoggedIn) return;
    Storage.setUserProfile(profile);
    try {
      localStorage.setItem(LOCAL_AUTH_SESSION_KEY, JSON.stringify({
        uid: profile.uid || '',
        email: profile.email || '',
        name: profile.name || 'MUSE Listener',
        photoURL: profile.photoURL || null,
        isLoggedIn: true,
        isGuest: !!profile.isGuest,
        createdAt: profile.createdAt || Date.now(),
        lastVerifiedAt: Date.now()
      }));
    } catch {}
  }

  _readPendingOtp() {
    try {
      const raw = sessionStorage.getItem(PENDING_OTP_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.email || !parsed.code || Date.now() - (parsed.timestamp || 0) > 10 * 60 * 1000) {
        sessionStorage.removeItem(PENDING_OTP_SESSION_KEY);
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  _savePendingOtp(payload) {
    this.pendingOtp = payload || null;
    try {
      if (payload) {
        sessionStorage.setItem(PENDING_OTP_SESSION_KEY, JSON.stringify(payload));
      } else {
        sessionStorage.removeItem(PENDING_OTP_SESSION_KEY);
      }
    } catch {}
  }

  getPendingOtp() {
    if (this.pendingOtp && Date.now() - (this.pendingOtp.timestamp || 0) <= 10 * 60 * 1000) {
      return this.pendingOtp;
    }
    this.pendingOtp = this._readPendingOtp();
    return this.pendingOtp;
  }

  _buildActiveDevicesMap(existingMap = {}) {
    const deviceId = getOrCreateDeviceId();
    const now = Date.now();
    const cleaned = {};
    const entries = Object.entries(existingMap && typeof existingMap === 'object' ? existingMap : {})
      .filter(([, meta]) => meta && (now - (meta.lastActiveAt || 0) < 30 * 24 * 60 * 60 * 1000))
      .sort((a, b) => (b[1]?.lastActiveAt || 0) - (a[1]?.lastActiveAt || 0))
      .slice(0, MAX_CONCURRENT_DEVICES - 1);

    for (const [k, v] of entries) {
      if (k !== deviceId) cleaned[k] = v;
    }
    cleaned[deviceId] = {
      deviceId,
      platform: 'mobile',
      label: typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '') ? 'Android' : 'Mobile Web',
      lastActiveAt: now
    };
    return cleaned;
  }

  _applyCloudDocument(user, data) {
    if (!data || !user) return null;

    const artists = Array.isArray(data.favoriteArtists) && data.favoriteArtists.length > 0
      ? data.favoriteArtists
      : Storage.getFavoriteArtists();

    Storage.setFavoriteArtistsFromCloud(artists);

    if (Array.isArray(data.likedSongs)) {
      Storage.setLikedSongsFromCloud(data.likedSongs);
    }
    if (Array.isArray(data.playlists)) {
      Storage.setPlaylistsFromCloud(data.playlists);
    }
    if (Array.isArray(data.recentActivity)) {
      Storage.setRecentHistoryFromCloud(data.recentActivity);
    }
    if (data.tasteProfile && typeof data.tasteProfile === 'object') {
      tasteEngine.mergeFromCloud(data.tasteProfile);
    } else {
      tasteEngine.seedFromLibraryIfSparse();
    }
    if (Array.isArray(data.feedbackSentAt)) {
      Storage.setFeedbackSentAtFromCloud(data.feedbackSentAt, user.uid);
    }

    const hasPlaylistTracks = Array.isArray(data.playlists) &&
      data.playlists.some(pl => Array.isArray(pl?.tracks) && pl.tracks.length > 0);
    const hasReturningLibrary =
      artists.length >= 3 ||
      (Array.isArray(data.likedSongs) && data.likedSongs.length > 0) ||
      hasPlaylistTracks ||
      (Array.isArray(data.recentActivity) && data.recentActivity.length > 0);

    if (hasReturningLibrary) {
      Storage.setCompletedOnboarding(true);
    }

    const profile = {
      uid: user.uid,
      name: data.name || user.displayName || (user.email ? user.email.split('@')[0] : 'Music Lover'),
      email: user.email || data.email,
      photoURL: data.photoCleared ? null : (data.photoURL || user.photoURL || null),
      isLoggedIn: true,
      favoriteArtists: artists,
      createdAt: data.createdAt || Date.now(),
      lastLogin: Date.now()
    };

    this.userProfile = profile;
    this._persistLocalAuthSession(profile);
    Storage.setCloudHydratedUid(user.uid);
    shareService.syncPublicProfile(user, profile).catch(() => {});
    return profile;
  }

  stopCloudRealtimeSync() {
    if (typeof this.unsubscribeCloudDoc === 'function') {
      try { this.unsubscribeCloudDoc(); } catch (e) {}
    }
    this.unsubscribeCloudDoc = null;
    this.activeCloudUid = null;
    shareService.stopNotificationsListener();
  }

  startCloudRealtimeSync(user) {
    if (!user || !user.uid || !db) return;
    if (this.activeCloudUid === user.uid && this.unsubscribeCloudDoc) return;

    this.stopCloudRealtimeSync();
    this.activeCloudUid = user.uid;
    shareService.startNotificationsListener(user.uid);
    const myDeviceId = getOrCreateDeviceId();
    const userRef = doc(db, 'users', user.uid);

    this.unsubscribeCloudDoc = onSnapshot(userRef, (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      if (!data) return;
      // Ignore our own write echoing back from Firestore unless local storage hasn't hydrated this UID yet
      if (data.lastUpdatedByDeviceId && data.lastUpdatedByDeviceId === myDeviceId && Storage.isCloudHydratedFor(user.uid)) {
        return;
      }
      this._applyCloudDocument(user, data);
      this.notifyListeners();
    }, (err) => {
      console.warn('Firestore realtime listener notice:', err?.code || err?.message);
    });
  }

  init() {
    if (!auth) {
      console.warn('Firebase Auth instance not available, using local session');
      return;
    }
    try {
      onAuthStateChanged(auth, async (user) => {
        if (user) {
          this.currentUser = user;
          const profile = await this.syncUserProfile(user);
          if (profile) {
            this.userProfile = profile;
            this._persistLocalAuthSession(profile);
          }
          this.startCloudRealtimeSync(user);
          shareService.syncPublicProfile(user, profile || this.userProfile).catch(() => {});
          shareService.startNotificationsListener(user.uid);
          Storage.flushPendingCloudSync().catch(() => {});
          this.flushPendingWelcomeEmail().catch(() => {});
        } else {
          this.currentUser = null;
          this.stopCloudRealtimeSync();
          // Preserve local authenticated session across offline/cold starts until explicit Log Out
        }
        this.notifyListeners();
      });
    } catch (e) {
      console.warn('onAuthStateChanged notice:', e);
    }
  }

  /**
   * Syncs user profile, liked songs, playlists, favorite artists & recent history with Firestore
   */
  async syncUserProfile(user) {
    if (!user || !user.uid) return null;
    const existingSync = this._syncInFlight?.get(user.uid);
    if (existingSync) return existingSync;

    const runSync = async () => {
      // Isolate per-account local data when switching directly between different signed-in accounts
      const prevUid = Storage.getUserProfile()?.uid || '';
      if (prevUid && prevUid !== user.uid && !prevUid.startsWith('guest_')) {
        Storage.clearSession();
      }

      try {
        if (!db) throw new Error('Firestore not initialized');
        const userRef = doc(db, 'users', user.uid);
        const snapshot = await getDoc(userRef);

        if (snapshot.exists()) {
          const data = snapshot.data();
          const profile = this._applyCloudDocument(user, data);
          const activeDevices = this._buildActiveDevicesMap(data.activeDevices);

          await setDoc(userRef, {
            lastLogin: Date.now(),
            photoURL: profile.photoURL,
            activeDevices
          }, { merge: true }).catch(() => {});

          this.startCloudRealtimeSync(user);
          return profile;
        } else {
          const activeDevices = this._buildActiveDevicesMap({});
          const newProfile = {
            uid: user.uid,
            name: user.displayName || (user.email ? user.email.split('@')[0] : 'Music Lover'),
            email: user.email,
            photoURL: user.photoURL || null,
            isLoggedIn: true,
            favoriteArtists: Storage.getFavoriteArtists(),
            likedSongs: Storage.getLikedSongs(),
            playlists: Storage.getPlaylists(),
            recentActivity: Storage.getRecentHistory().slice(0, 50),
            tasteProfile: tasteEngine.exportCompactCloudPayload(),
            activeDevices,
            lastUpdatedByDeviceId: getOrCreateDeviceId(),
            createdAt: Date.now(),
            lastLogin: Date.now()
          };
          await setDoc(userRef, newProfile);
          Storage.setCloudHydratedUid(user.uid);
          this.userProfile = newProfile;
          this._persistLocalAuthSession(newProfile);
          if (newProfile.favoriteArtists?.length >= 3) {
            Storage.setFavoriteArtistsFromCloud(newProfile.favoriteArtists);
          }
          this.startCloudRealtimeSync(user);
          shareService.syncPublicProfile(user, newProfile).catch(() => {});
          return newProfile;
        }
      } catch (err) {
        console.warn('Firestore profile sync fallback to local:', err);
        const fallback = {
          uid: user.uid,
          name: user.displayName || (user.email ? user.email.split('@')[0] : 'Music Lover'),
          email: user.email,
          photoURL: user.photoURL || null,
          isLoggedIn: true,
          favoriteArtists: Storage.getFavoriteArtists(),
          createdAt: Date.now()
        };
        this.userProfile = fallback;
        this._persistLocalAuthSession(fallback);
        return fallback;
      } finally {
        this._syncInFlight?.delete(user.uid);
      }
    };

    const promise = runSync();
    this._syncInFlight?.set(user.uid, promise);
    return promise;
  }

  /**
   * Step 1 of Sign Up: Generates 6-digit OTP and dispatches verification email via Vercel backend
   */
  async initiateSignUpWithOtp(name, email, password) {
    if (!networkService.isOnline && !navigator.onLine) {
      throw new Error('Internet connection required. Please connect to Wi-Fi to sign up.');
    }

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = (name || 'Music Lover').trim() || 'Music Lover';

    this._savePendingOtp({
      name: cleanName,
      email: cleanEmail,
      password,
      code,
      timestamp: Date.now()
    });

    const res = await fetch(resolveApiUrl('/api/send-otp'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, code, name: cleanName })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || errData.message || 'Failed to send OTP verification email. Please verify your email address.');
    }

    return { success: true, message: `Verification code sent to ${cleanEmail}` };
  }

  /**
   * Step 2 of Sign Up: Validates OTP and creates user in Firebase Auth
   */
  async verifyOtpAndCreateAccount(inputCode) {
    if (!networkService.isOnline && !navigator.onLine) {
      throw new Error('Internet connection required. Please connect to Wi-Fi to verify code.');
    }

    const pending = this.getPendingOtp();
    if (!pending) {
      this._savePendingOtp(null);
      throw new Error('No pending registration found. Please submit your details again.');
    }

    if (Date.now() - pending.timestamp > 10 * 60 * 1000) {
      this._savePendingOtp(null);
      throw new Error('Verification code has expired. Please request a new one.');
    }

    const cleanedCode = String(inputCode || '').replace(/\D/g, '').trim();
    if (pending.code !== cleanedCode) {
      throw new Error('Invalid verification code. Please check your email.');
    }

    const { name, email, password } = pending;

    if (auth) {
      try {
        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        const user = userCredential.user;
        await updateProfile(user, { displayName: name });
        const profile = await this.syncUserProfile(user);
        this.userProfile = profile;
        this._persistLocalAuthSession(profile);
        this._savePendingOtp(null);
        this.notifyListeners();
        return profile;
      } catch (err) {
        if (err.code === 'auth/email-already-in-use') {
          const customErr = new Error('An account already exists with this email. Please Log In instead.');
          customErr.code = 'auth/email-already-in-use';
          throw customErr;
        }
        if (err.code === 'auth/weak-password') {
          throw new Error('Password is too weak. Please choose at least 8 characters.');
        }
        if (err.code === 'auth/invalid-email') {
          throw new Error('Invalid email address.');
        }
        throw err;
      }
    }

    // Fallback only if Firebase Auth is not initialized
    const profile = {
      uid: `muse_user_${Date.now()}`,
      name: name || 'Music Lover',
      email,
      photoURL: null,
      isLoggedIn: true,
      favoriteArtists: Storage.getFavoriteArtists(),
      createdAt: Date.now()
    };
    this.userProfile = profile;
    this._persistLocalAuthSession(profile);
    this._savePendingOtp(null);
    this.notifyListeners();
    return profile;
  }

  /**
   * Log In with existing Email and Password
   */
  async logIn(email, password) {
    if (!networkService.isOnline && !navigator.onLine) {
      throw new Error('Internet connection required. Please connect to Wi-Fi to log in.');
    }

    const cleanEmail = email.trim().toLowerCase();

    try {
      const userCredential = await signInWithEmailAndPassword(auth, cleanEmail, password);
      const profile = await this.syncUserProfile(userCredential.user);
      this.userProfile = profile;
      this._persistLocalAuthSession(profile);
      this.notifyListeners();
      return profile;
    } catch (err) {
      console.warn('Firebase login error:', err.code, err.message);
      if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential') {
        const error = new Error('Invalid email or password, or no account found.');
        error.code = 'auth/user-not-found';
        throw error;
      }
      if (err.code === 'auth/wrong-password') {
        const error = new Error('Incorrect password. Please try again.');
        error.code = 'auth/wrong-password';
        throw error;
      }
      throw err;
    }
  }

  /**
   * One-tap Google Sign-In with Android WebView fallback messaging
   */
  async signInWithGoogle() {
    if (!networkService.isOnline && !navigator.onLine) {
      throw new Error('Internet connection required. Please connect to Wi-Fi to sign in with Google.');
    }

    if (!auth || !googleProvider) {
      throw new Error('Google Sign-In is unavailable right now. Continue with Email or Guest Mode below.');
    }

    try {
      const result = await signInWithPopup(auth, googleProvider);
      const profile = await this.syncUserProfile(result.user);
      this.userProfile = profile;
      this._persistLocalAuthSession(profile);
      this.notifyListeners();
      return profile;
    } catch (err) {
      console.warn('Google Popup Sign-In failed:', err.code, err.message);
      if (err.code === 'auth/popup-closed-by-user') {
        throw new Error('Google sign-in was cancelled.');
      }
      if (err.code === 'auth/unauthorized-domain' || err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment') {
        const error = new Error('Google Sign-In popup is restricted in this WebView. Use Email Sign-Up or Guest Mode below.');
        error.code = 'auth/popup-blocked';
        throw error;
      }
      if (err.code === 'auth/user-not-found') {
        const error = new Error('No existing account found with this Google profile. Please create an account.');
        error.code = 'auth/user-not-found';
        throw error;
      }
      throw err;
    }
  }

  /**
   * Guest / Local Mode (for instant access if WebView blocks Google popup)
   */
  signInAsGuest() {
    const profile = {
      uid: `guest_${Date.now()}`,
      name: 'Guest Explorer',
      email: 'guest@muse.local',
      photoURL: null,
      isLoggedIn: true,
      isGuest: true,
      favoriteArtists: Storage.getFavoriteArtists(),
      createdAt: Date.now()
    };
    this.userProfile = profile;
    this._persistLocalAuthSession(profile);
    this.notifyListeners();
    return profile;
  }

  /**
   * Sends personalized Onboarding Welcome Email featuring official MUSE Logo (deduped + retry-safe)
   */
  async sendWelcomeEmail(artists = []) {
    const storedProfile = Storage.getUserProfile();
    const activeProfile = this.userProfile || storedProfile;
    const email = (this.currentUser?.email || activeProfile?.email || '').trim().toLowerCase();
    const name = this.currentUser?.displayName || activeProfile?.name || 'Music Lover';
    if (!email || activeProfile?.isGuest || email.endsWith('@muse.local')) return false;

    const sentKey = `muse_welcome_sent_${email}`;
    const pendingKey = 'muse_pending_welcome_payload';
    try {
      if (localStorage.getItem(sentKey) === '1') return true;
    } catch (e) {}

    const payload = { email, name, artists };

    if (!networkService.isOnline && !navigator.onLine) {
      try { localStorage.setItem(pendingKey, JSON.stringify(payload)); } catch (e) {}
      return false;
    }

    try {
      const res = await fetch(resolveApiUrl('/api/send-welcome'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `HTTP ${res.status}`);
      }
      try {
        localStorage.setItem(sentKey, '1');
        localStorage.removeItem(pendingKey);
      } catch (e) {}
      return true;
    } catch (err) {
      console.warn('Welcome email dispatch error:', err);
      try { localStorage.setItem(pendingKey, JSON.stringify(payload)); } catch (e) {}
      return false;
    }
  }

  async flushPendingWelcomeEmail() {
    const pendingKey = 'muse_pending_welcome_payload';
    try {
      const raw = localStorage.getItem(pendingKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed?.email) {
        localStorage.removeItem(pendingKey);
        return;
      }
      await this.sendWelcomeEmail(parsed.artists || []);
    } catch (e) {}
  }

  /**
   * Log Out (Flushes any unsynced local data to Cloud BEFORE signing out and clearing device storage)
   */
  async logOut() {
    // 1. Flush local liked songs, playlists, artists & history ONLY if this account actually hydrated from cloud
    const uid = this.currentUser?.uid || this.userProfile?.uid;
    if (!this.userProfile?.isGuest && Storage.isCloudHydratedFor(uid)) {
      try {
        await Storage.syncUserDataToCloud();
      } catch (e) {}
    }

    this.stopCloudRealtimeSync();
    try {
      if (auth) await signOut(auth);
    } catch (e) {
      console.warn('SignOut note:', e);
    }
    this.currentUser = null;
    this.userProfile = null;
    Storage.clearSession();
    tasteEngine.resetSessionCache();
    this.notifyListeners();
  }

  /**
   * Uploads a cropped square avatar to private Backblaze B2 via /api/avatar and syncs across Auth, Firestore, and /profiles.
   */
  async updateProfilePhoto(imageDataUrl) {
    if (!networkService.isOnline && !navigator.onLine) {
      throw new Error('Internet connection required to upload a profile photo.');
    }
    const user = auth?.currentUser;
    const currentProfile = this.userProfile || Storage.getUserProfile();
    if (!user?.uid || currentProfile?.isGuest) {
      throw new Error('Sign in with a MUSE account to add a profile picture.');
    }

    const idToken = await user.getIdToken();
    const res = await fetch(resolveApiUrl('/api/avatar'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uid: user.uid,
        idToken,
        imageDataUrl
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.photoURL) {
      throw new Error(data?.error || `Upload failed (${res.status})`);
    }

    const nextPhotoUrl = data.photoURL;
    const nextProfile = {
      ...(currentProfile || {}),
      uid: user.uid,
      name: currentProfile?.name || user.displayName || 'MUSE Listener',
      email: user.email || currentProfile?.email || '',
      photoURL: nextPhotoUrl,
      isLoggedIn: true
    };

    try {
      await updateProfile(user, { photoURL: nextPhotoUrl });
    } catch (e) {
      console.warn('Firebase Auth updateProfile photo notice:', e?.message || e);
    }

    if (db) {
      await setDoc(doc(db, 'users', user.uid), {
        photoURL: nextPhotoUrl,
        photoCleared: false,
        updatedAt: Date.now()
      }, { merge: true }).catch(() => {});
    }

    this.userProfile = nextProfile;
    this._persistLocalAuthSession(nextProfile);
    await shareService.syncPublicProfile(user, nextProfile);
    this.notifyListeners();
    return nextProfile;
  }

  /**
   * Deletes the current user's Backblaze B2 avatar and clears photoURL across Auth, Firestore, and /profiles.
   */
  async removeProfilePhoto() {
    if (!networkService.isOnline && !navigator.onLine) {
      throw new Error('Internet connection required to remove your profile photo.');
    }
    const user = auth?.currentUser;
    const currentProfile = this.userProfile || Storage.getUserProfile();
    if (!user?.uid || currentProfile?.isGuest) {
      throw new Error('Sign in with a MUSE account to edit your profile picture.');
    }

    try {
      const idToken = await user.getIdToken();
      await fetch(resolveApiUrl('/api/avatar'), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: user.uid, idToken })
      });
    } catch (e) {
      console.warn('B2 avatar delete notice:', e?.message || e);
    }

    const nextProfile = {
      ...(currentProfile || {}),
      uid: user.uid,
      name: currentProfile?.name || user.displayName || 'MUSE Listener',
      email: user.email || currentProfile?.email || '',
      photoURL: null,
      isLoggedIn: true
    };

    try {
      await updateProfile(user, { photoURL: '' });
    } catch (e) {
      console.warn('Firebase Auth clear photo notice:', e?.message || e);
    }

    if (db) {
      await setDoc(doc(db, 'users', user.uid), {
        photoURL: null,
        photoCleared: true,
        updatedAt: Date.now()
      }, { merge: true }).catch(() => {});
    }

    this.userProfile = nextProfile;
    this._persistLocalAuthSession(nextProfile);
    await shareService.syncPublicProfile(user, nextProfile);
    this.notifyListeners();
    return nextProfile;
  }

  subscribe(callback) {
    this.authListeners.push(callback);
    callback(this.currentUser, this.userProfile);
    return () => {
      this.authListeners = this.authListeners.filter(cb => cb !== callback);
    };
  }

  notifyListeners() {
    this.authListeners.forEach(cb => cb(this.currentUser, this.userProfile));
  }
}

export const authService = new AuthService();
