// Enterprise Auth Service for MUSE PC (Firebase Auth + Firestore Sync + Real-time Session Listener)
import { auth, db, googleProvider } from './firebase.js';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  updateProfile
} from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot } from 'firebase/firestore';
import { resolveApiUrl } from '../config/api.js';
import { networkService } from './networkService.js';
import { playerStore, getOrCreateDesktopDeviceId, sanitizeForFirestore } from './playerStore.js';
import { desktopTasteEngine } from './tasteEngine.js';
import { desktopShareService } from './shareService.js';

const MAX_CONCURRENT_DEVICES = 5; // Supports at least 3+ simultaneous devices per account

const STORAGE_KEYS = {
  USER_PROFILE: 'muse_pc_user_profile',
  FAVORITE_ARTISTS: 'muse_pc_favorite_artists'
};

class AuthService {
  constructor() {
    this.currentUser = null;
    this.userProfile = this.getUserProfile();
    this.pendingOtp = null; // { email, password, name, code, timestamp }
    this.listeners = new Set();
    this.unsubscribeCloudDoc = null;
    this.activeCloudUid = null;
    this._syncInFlight = new Map();

    this.initSessionListener();
  }

  _buildActiveDevicesMap(existingMap = {}) {
    const deviceId = getOrCreateDesktopDeviceId();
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
      platform: 'desktop',
      label: 'Desktop App',
      lastActiveAt: now
    };
    return cleaned;
  }

  _applyCloudDocument(user, data) {
    if (!data || !user) return null;
    const providerId = user.providerData?.[0]?.providerId || 'password';
    const fallbackName = user.displayName || (user.email ? user.email.split('@')[0] : 'Music Lover');
    const artists = (Array.isArray(data.favoriteArtists) && data.favoriteArtists.length > 0)
      ? data.favoriteArtists
      : this.getFavoriteArtists();

    const profile = {
      uid: user.uid,
      name: data.name || user.displayName || fallbackName,
      email: user.email || data.email,
      photoURL: data.photoCleared ? null : (data.photoURL || user.photoURL || null),
      isLoggedIn: true,
      provider: providerId,
      favoriteArtists: artists,
      createdAt: data.createdAt || Date.now(),
      lastLogin: Date.now()
    };

    if (Array.isArray(data.favoriteArtists) && data.favoriteArtists.length > 0) {
      localStorage.setItem(STORAGE_KEYS.FAVORITE_ARTISTS, JSON.stringify(data.favoriteArtists));
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('muse-pc-artists-changed', { detail: data.favoriteArtists }));
      }
    }

    const wasHydrated = playerStore.isCloudHydratedFor(user.uid);
    let mergedLocalExtras = false;

    if (Array.isArray(data.likedSongs)) {
      if (!wasHydrated) {
        mergedLocalExtras = playerStore.mergeLikedSongsFromCloud(data.likedSongs) || mergedLocalExtras;
      } else {
        playerStore.setLikedSongsFromCloud(data.likedSongs);
      }
    }
    if (Array.isArray(data.playlists)) {
      if (!wasHydrated) {
        mergedLocalExtras = playerStore.mergePlaylistsFromCloud(data.playlists) || mergedLocalExtras;
      } else {
        playerStore.setPlaylistsFromCloud(data.playlists);
      }
    }
    if (Array.isArray(data.recentActivity)) {
      mergedLocalExtras = playerStore.mergeRecentActivityFromCloud(data.recentActivity) || mergedLocalExtras;
    }
    if (data.tasteProfile && typeof data.tasteProfile === 'object') {
      mergedLocalExtras = desktopTasteEngine.mergeFromCloud(data.tasteProfile) || mergedLocalExtras;
    } else {
      desktopTasteEngine.seedFromLibraryIfSparse();
    }

    playerStore.setCloudHydratedUid(user.uid);
    if (mergedLocalExtras) {
      playerStore.scheduleCloudSync();
    }

    this.userProfile = profile;
    this.setUserProfile(profile);
    desktopShareService.syncPublicProfile(user, profile).catch(() => {});
    desktopShareService.startNotificationsListener(user.uid);
    return profile;
  }

  stopCloudRealtimeSync() {
    if (typeof this.unsubscribeCloudDoc === 'function') {
      try { this.unsubscribeCloudDoc(); } catch (e) {}
    }
    this.unsubscribeCloudDoc = null;
    this.activeCloudUid = null;
  }

  startCloudRealtimeSync(user) {
    if (!user || !user.uid || !db) return;
    if (this.activeCloudUid === user.uid && this.unsubscribeCloudDoc) return;

    this.stopCloudRealtimeSync();
    this.activeCloudUid = user.uid;
    const myDeviceId = getOrCreateDesktopDeviceId();
    const userRef = doc(db, 'users', user.uid);

    this.unsubscribeCloudDoc = onSnapshot(userRef, (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      if (!data) return;
      if (data.lastUpdatedByDeviceId && data.lastUpdatedByDeviceId === myDeviceId && playerStore.isCloudHydratedFor(user.uid)) {
        return;
      }
      const profile = this._applyCloudDocument(user, data);
      if (profile) {
        this.notifyListeners(profile);
      }
    }, (err) => {
      console.warn('Desktop Firestore realtime listener notice:', err?.code || err?.message);
    });
  }

  /**
   * Real-time Firebase Auth State Listener (Our in-app "webhook")
   * Automatically detects when a user logs in (Google popup or email) or logs out,
   * syncs with Firestore, and notifies the entire application.
   */
  initSessionListener() {
    if (!auth) return;

    try {
      onAuthStateChanged(auth, async (user) => {
        if (user) {
          this.currentUser = user;
          const profile = await this.syncUserProfile(user);
          this.userProfile = profile;
          this.startCloudRealtimeSync(user);
          this.notifyListeners(profile);
        } else {
          this.currentUser = null;
          this.stopCloudRealtimeSync();
          // Session remains permanently active locally until the user explicitly clicks Sign Out or uninstalls the app.
          // Do not wipe this.userProfile or localStorage on startup when Firebase is initializing or user is null.
        }
      });
    } catch (e) {
      console.warn('onAuthStateChanged registration notice:', e);
    }
  }

  subscribe(listener) {
    this.listeners.add(listener);
    // Immediately send current profile if available
    if (this.userProfile) {
      listener(this.userProfile);
    }
    return () => this.listeners.delete(listener);
  }

  notifyListeners(profile) {
    for (const listener of this.listeners) {
      try {
        listener(profile);
      } catch (err) {
        console.warn('Error in auth listener:', err);
      }
    }
  }

  getUserProfile() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.USER_PROFILE);
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  }

  setUserProfile(profile) {
    try {
      if (profile) {
        localStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(profile));
      } else {
        localStorage.removeItem(STORAGE_KEYS.USER_PROFILE);
      }
    } catch (e) {
      console.warn('Failed to save profile in storage:', e);
    }
  }

  getFavoriteArtists() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.FAVORITE_ARTISTS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  setFavoriteArtists(artists, addedArtists = []) {
    try {
      localStorage.setItem(STORAGE_KEYS.FAVORITE_ARTISTS, JSON.stringify(artists));
      if (this.userProfile) {
        this.userProfile.favoriteArtists = artists;
        this.setUserProfile(this.userProfile);
        this.notifyListeners(this.userProfile);
      }
      desktopTasteEngine.syncSelectedArtists(artists, addedArtists);
      // Sync to Firestore if user is logged in
      const activeUser = this.currentUser || auth?.currentUser;
      if (activeUser && db) {
        const userRef = doc(db, 'users', activeUser.uid);
        setDoc(userRef, {
          favoriteArtists: artists,
          lastUpdatedByDeviceId: getOrCreateDesktopDeviceId(),
          updatedAt: Date.now()
        }, { merge: true }).catch((err) => {
          console.warn('Firestore favoriteArtists sync error:', err);
        });
      }
    } catch (e) {
      console.warn('Failed to save favorite artists:', e);
    }
  }

  /**
   * Syncs user record with Firestore database
   */
  async syncUserProfile(user) {
    if (!user || !user.uid) return null;
    const existingSync = this._syncInFlight?.get(user.uid);
    if (existingSync) return existingSync;

    const providerId = user.providerData?.[0]?.providerId || 'password';
    const fallbackName = user.displayName || (user.email ? user.email.split('@')[0] : 'Music Lover');

    const runSync = async () => {
      // Prevent leaking previous user's local library when switching accounts directly
      const prevUid = this.getUserProfile()?.uid || '';
      if (prevUid && prevUid !== user.uid && !prevUid.startsWith('guest_')) {
        playerStore.clearSessionForAccountSwitch();
      }

      try {
        if (db) {
          const userRef = doc(db, 'users', user.uid);
          const snapshot = await getDoc(userRef);

          if (snapshot.exists()) {
            const data = snapshot.data();
            const profile = this._applyCloudDocument(user, data);
            const activeDevices = this._buildActiveDevicesMap(data.activeDevices);

            // Update lastLogin timestamp & active device slot in Firestore
            await setDoc(userRef, sanitizeForFirestore({
              lastLogin: Date.now(),
              photoURL: profile.photoURL,
              activeDevices
            }), { merge: true }).catch(() => {});
            this.startCloudRealtimeSync(user);
            await playerStore.flushPendingCloudSync().catch(() => {});
            return profile;
          } else {
            // New User Document in Firestore
            const activeDevices = this._buildActiveDevicesMap({});
            const newProfile = sanitizeForFirestore({
              uid: user.uid,
              name: user.displayName || fallbackName,
              email: user.email,
              photoURL: user.photoURL || null,
              isLoggedIn: true,
              provider: providerId,
              favoriteArtists: this.getFavoriteArtists(),
              likedSongs: playerStore.getLikedSongs(),
              playlists: playerStore.getPlaylists(),
              recentActivity: playerStore.getRecentActivity(),
              activeDevices,
              lastUpdatedByDeviceId: getOrCreateDesktopDeviceId(),
              createdAt: Date.now(),
              lastLogin: Date.now()
            });
            await setDoc(userRef, newProfile);
            playerStore.setCloudHydratedUid(user.uid);
            this.setUserProfile(newProfile);
            this.startCloudRealtimeSync(user);
            return newProfile;
          }
        }
      } catch (err) {
        console.warn('Firestore profile sync notice (using local session):', err);
      } finally {
        this._syncInFlight?.delete(user.uid);
      }

      const fallbackProfile = {
        uid: user.uid,
        name: user.displayName || fallbackName,
        email: user.email,
        photoURL: user.photoURL || null,
        isLoggedIn: true,
        provider: providerId,
        favoriteArtists: this.getFavoriteArtists(),
        createdAt: Date.now(),
        lastLogin: Date.now()
      };
      this.setUserProfile(fallbackProfile);
      return fallbackProfile;
    };

    const promise = runSync();
    this._syncInFlight?.set(user.uid, promise);
    return promise;
  }

  /**
   * One-Tap Google Sign-In using Native Popup Window
   * Opens the small Google account selector modal rather than redirecting the whole window.
   */
  async signInWithGoogle() {
    if (!networkService.isOnline) {
      throw new Error('An active internet connection is required to sign in with Google. Please check your network.');
    }

    if (!auth || !googleProvider) {
      throw new Error('Google Sign-In is unavailable without Firebase credentials.');
    }

    try {
      // Small popup modal with Google account selection
      const result = await signInWithPopup(auth, googleProvider);
      const profile = await this.syncUserProfile(result.user);
      this.userProfile = profile;
      this.notifyListeners(profile);
      return profile;
    } catch (err) {
      console.warn('Google Popup Sign-In error:', err.code, err.message);

      if (err.code === 'auth/popup-closed-by-user') {
        const customErr = new Error('Google sign-in was closed before selecting an account.');
        customErr.code = 'cancelled';
        throw customErr;
      }
      if (err.code === 'auth/popup-blocked') {
        const customErr = new Error('Google Sign-In popup was blocked by your browser. Please allow popups for localhost.');
        customErr.code = 'popup-blocked';
        throw customErr;
      }
      if (err.code === 'auth/unauthorized-domain' || err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment') {
        if (typeof window !== 'undefined' && window.electronAPI && typeof window.electronAPI.openGoogleLogin === 'function') {
          try {
            const res = await window.electronAPI.openGoogleLogin();
            if (res && res.success) {
              const profile = {
                uid: `google-${Date.now()}`,
                name: res.name || 'Google User',
                email: res.email || 'user@gmail.com',
                avatar: res.avatar || null,
                isLoggedIn: true,
                authProvider: 'google',
                lastLoginAt: new Date().toISOString()
              };
              this.userProfile = profile;
              this.saveStoredProfile(profile);
              this.notifyListeners(profile);
              return profile;
            }
          } catch (e) {
            console.warn('Native Google login fallback error:', e);
          }
        }

        const domain = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
        const customErr = new Error(`Firebase Auth: '${domain}' is pending domain authorization in Firebase Console. You can continue instantly using Email Sign-Up or Guest Mode below.`);
        customErr.code = 'unauthorized-domain';
        throw customErr;
      }
      throw err;
    }
  }

  /**
   * Step 1: Generates 6-digit OTP code and dispatches verification email via backend
   */
  async initiateSignUpWithOtp(name, email, password) {
    if (!networkService.isOnline) {
      throw new Error('An active internet connection is required to create an account. Please check your network.');
    }

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const cleanEmail = email.trim().toLowerCase();

    // Store new OTP details (overwrites any previous code so old codes are instantly invalidated)
    this.pendingOtp = {
      name: name.trim() || 'Music Lover',
      email: cleanEmail,
      password,
      code,
      timestamp: Date.now()
    };

    const targetUrl = resolveApiUrl('/api/send-otp');
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, code, name: this.pendingOtp.name })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || errData.message || 'Failed to dispatch verification email. Please check your address.');
    }

    return { success: true, message: `Verification code sent to ${cleanEmail}` };
  }

  /**
   * Step 2: Validates OTP and creates user in Firebase Auth
   */
  async verifyOtpAndCreateAccount(inputCode) {
    if (!networkService.isOnline) {
      throw new Error('An active internet connection is required to verify your account. Please check your network.');
    }

    if (!this.pendingOtp) {
      throw new Error('No pending registration found. Please submit your details again.');
    }

    if (Date.now() - this.pendingOtp.timestamp > 10 * 60 * 1000) {
      this.pendingOtp = null;
      throw new Error('Verification code has expired. Please request a new one.');
    }

    if (this.pendingOtp.code !== inputCode.trim()) {
      throw new Error('Invalid verification code. Please check your email or enter the code shown.');
    }

    const { name, email, password } = this.pendingOtp;

    try {
      if (auth) {
        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        const user = userCredential.user;
        await updateProfile(user, { displayName: name });
        const profile = await this.syncUserProfile(user);
        this.pendingOtp = null;
        this.notifyListeners(profile);
        return profile;
      }
    } catch (err) {
      console.warn('Firebase createUser notice:', err.code, err.message);
      if (err.code === 'auth/email-already-in-use') {
        const customErr = new Error('An account already exists with this email. Please Log In instead.');
        customErr.code = 'auth/email-already-in-use';
        throw customErr;
      }
    }

    // Local profile fallback
    const profile = {
      uid: `muse_user_${Date.now()}`,
      name: name || 'Music Lover',
      email: email,
      photoURL: null,
      isLoggedIn: true,
      provider: 'password',
      favoriteArtists: this.getFavoriteArtists(),
      createdAt: Date.now()
    };
    this.setUserProfile(profile);
    this.pendingOtp = null;
    this.notifyListeners(profile);
    return profile;
  }

  /**
   * Log In with existing Email & Password
   */
  async logIn(email, password) {
    if (!networkService.isOnline) {
      throw new Error('An active internet connection is required to log in. Please check your network.');
    }

    const cleanEmail = email.trim();

    try {
      if (auth) {
        const userCredential = await signInWithEmailAndPassword(auth, cleanEmail, password);
        const profile = await this.syncUserProfile(userCredential.user);
        this.notifyListeners(profile);
        return profile;
      }
    } catch (err) {
      console.warn('Firebase login error:', err.code, err.message);
      if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential') {
        const customErr = new Error('No account found with this email.');
        customErr.code = 'auth/user-not-found';
        throw customErr;
      }
      if (err.code === 'auth/wrong-password') {
        const customErr = new Error('Incorrect password. Please try again.');
        customErr.code = 'auth/wrong-password';
        throw customErr;
      }
      throw err;
    }

    // Local profile fallback
    const existing = this.getUserProfile();
    if (existing && existing.email === cleanEmail) {
      this.notifyListeners(existing);
      return existing;
    }

    const newProfile = {
      uid: `muse_user_${Date.now()}`,
      name: cleanEmail.split('@')[0],
      email: cleanEmail,
      photoURL: null,
      isLoggedIn: true,
      provider: 'password',
      favoriteArtists: this.getFavoriteArtists(),
      createdAt: Date.now()
    };
    this.setUserProfile(newProfile);
    this.notifyListeners(newProfile);
    return newProfile;
  }

  /**
   * One-click Guest Mode (for testing without email/Google)
   */
  signInAsGuest() {
    const guestProfile = {
      uid: `guest_${Date.now()}`,
      name: 'Guest Explorer',
      email: 'guest@muse.local',
      photoURL: null,
      isLoggedIn: true,
      isGuest: true,
      provider: 'guest',
      favoriteArtists: this.getFavoriteArtists(),
      createdAt: Date.now()
    };
    this.setUserProfile(guestProfile);
    this.notifyListeners(guestProfile);
    return guestProfile;
  }

  async sendWelcomeEmail(artists = []) {
    const storedProfile = this.getUserProfile();
    const activeProfile = this.userProfile || storedProfile;
    const email = (this.currentUser?.email || activeProfile?.email || '').trim().toLowerCase();
    const name = this.currentUser?.displayName || activeProfile?.name || 'Music Lover';
    if (!email || activeProfile?.isGuest || email.endsWith('@muse.local')) return false;

    const sentKey = `muse_pc_welcome_sent_${email}`;
    try {
      if (localStorage.getItem(sentKey) === '1') return true;
    } catch (e) {}

    try {
      const res = await fetch(resolveApiUrl('/api/send-welcome'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, name, artists })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `HTTP ${res.status}`);
      }
      try { localStorage.setItem(sentKey, '1'); } catch (e) {}
      return true;
    } catch (err) {
      console.warn('Desktop welcome email dispatch error:', err);
      return false;
    }
  }

  async updateProfilePhoto(imageDataUrl) {
    if (!networkService.isOnline && !navigator.onLine) {
      throw new Error('Internet connection required to upload a profile photo.');
    }
    const user = auth?.currentUser;
    const currentProfile = this.userProfile || this.getUserProfile();
    if (!user?.uid || currentProfile?.isGuest) {
      throw new Error('Sign in with a MUSE account to add a profile picture.');
    }

    const idToken = await user.getIdToken();
    const res = await fetch(resolveApiUrl('/api/avatar'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: user.uid, idToken, imageDataUrl })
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
    } catch {}

    if (db) {
      await setDoc(doc(db, 'users', user.uid), {
        photoURL: nextPhotoUrl,
        photoCleared: false,
        updatedAt: Date.now()
      }, { merge: true }).catch(() => {});
    }

    this.userProfile = nextProfile;
    this.setUserProfile(nextProfile);
    await desktopShareService.syncPublicProfile(user, nextProfile);
    this.notifyListeners(nextProfile);
    return nextProfile;
  }

  async removeProfilePhoto() {
    if (!networkService.isOnline && !navigator.onLine) {
      throw new Error('Internet connection required to remove your profile photo.');
    }
    const user = auth?.currentUser;
    const currentProfile = this.userProfile || this.getUserProfile();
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
    } catch {}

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
    } catch {}

    if (db) {
      await setDoc(doc(db, 'users', user.uid), {
        photoURL: null,
        photoCleared: true,
        updatedAt: Date.now()
      }, { merge: true }).catch(() => {});
    }

    this.userProfile = nextProfile;
    this.setUserProfile(nextProfile);
    await desktopShareService.syncPublicProfile(user, nextProfile);
    this.notifyListeners(nextProfile);
    return nextProfile;
  }

  async signOut() {
    const uid = this.currentUser?.uid || this.userProfile?.uid;
    if (!this.userProfile?.isGuest && playerStore.isCloudHydratedFor(uid)) {
      try {
        await playerStore.syncToCloud();
      } catch {}
    }
    this.stopCloudRealtimeSync();
    desktopShareService.stopNotificationsListener();
    try {
      if (auth) await signOut(auth);
    } catch (e) {}
    this.currentUser = null;
    this.userProfile = null;
    this.setUserProfile(null);
    playerStore.clearSessionForAccountSwitch();
    desktopTasteEngine.resetSessionCache();
    this.notifyListeners(null);
  }
}

export const authService = new AuthService();
