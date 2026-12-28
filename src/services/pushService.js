// Native Android Push Notification Registration, Spotify-Style Foreground Suppression & Deep-Link Router
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { auth, db } from '../config/firebase.js';
import { doc, setDoc, arrayUnion } from 'firebase/firestore';
import { resolveApiUrl } from '../config/api.js';

const LOCAL_FCM_TOKEN_KEY = 'muse_fcm_token_v1';

class PushService {
  constructor() {
    this.initialized = false;
    this.activeUid = '';
    this.currentToken = '';
    this.seenNotifIds = new Set();
    this._listenersBound = false;
  }

  isAppInForeground() {
    if (typeof window !== 'undefined' && window.AndroidMusicBridge?.isAppInForeground) {
      try {
        return Boolean(window.AndroidMusicBridge.isAppInForeground());
      } catch {}
    }
    if (typeof document !== 'undefined') {
      return document.visibilityState === 'visible';
    }
    return true;
  }

  markNotificationHandled(notifId) {
    const clean = String(notifId || '').trim();
    if (!clean) return;
    this.seenNotifIds.add(clean);
    if (this.seenNotifIds.size > 200) {
      const first = this.seenNotifIds.values().next().value;
      this.seenNotifIds.delete(first);
    }
  }

  hasSeenNotification(notifId) {
    const clean = String(notifId || '').trim();
    return Boolean(clean && this.seenNotifIds.has(clean));
  }

  _emitOpenNotifications(notifId = '') {
    const cleanId = String(notifId || '').trim();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('muse-open-notifications', {
        detail: { notifId: cleanId }
      }));
    }
  }

  consumePendingLaunchTap() {
    if (typeof window === 'undefined' || !window.AndroidMusicBridge?.consumePendingNotificationTap) {
      return null;
    }
    try {
      const raw = window.AndroidMusicBridge.consumePendingNotificationTap();
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed?.openNotifications ? { notifId: String(parsed.notifId || '') } : null;
    } catch {
      return null;
    }
  }

  async _persistTokenForUser(uid, token) {
    if (!db || !uid || !token) return;
    try {
      localStorage.setItem(LOCAL_FCM_TOKEN_KEY, token);
    } catch {}
    try {
      await setDoc(
        doc(db, 'profiles', uid),
        { fcmTokens: arrayUnion(token), pushUpdatedAt: Date.now() },
        { merge: true }
      );
    } catch (e) {
      console.warn('[PushService] Could not persist FCM token:', e?.message || e);
    }
  }

  async _ensureListeners() {
    if (this._listenersBound || !Capacitor.isNativePlatform()) return;
    this._listenersBound = true;

    try {
      await PushNotifications.createChannel?.({
        id: 'muse_social_channel',
        name: 'Shared Music & Friends',
        description: 'Songs and playlists shared with you on MUSE',
        importance: 4,
        visibility: 1,
        vibration: true
      });
    } catch {}

    PushNotifications.addListener('registration', (tokenObj) => {
      const token = String(tokenObj?.value || '').trim();
      if (!token) return;
      this.currentToken = token;
      const uid = this.activeUid || auth?.currentUser?.uid || '';
      if (uid) {
        this._persistTokenForUser(uid, token);
      }
    });

    PushNotifications.addListener('registrationError', (err) => {
      console.warn('[PushService] FCM registration warning:', err?.error || err);
    });

    // Spotify behavior: when user is actively inside MUSE, suppress OS heads-up banner cleanly;
    // live Firestore snapshot handles updating the bell dot & subtle in-app toast.
    PushNotifications.addListener('pushNotificationReceived', (notification) => {
      const notifId = String(notification?.data?.notifId || '').trim();
      if (notifId) this.markNotificationHandled(notifId);
    });

    // Tapped FCM push notification from Android status bar / lockscreen -> open Notifications page
    PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const data = action?.notification?.data || {};
      const notifId = String(data?.notifId || '').trim();
      if (notifId) this.markNotificationHandled(notifId);
      this._emitOpenNotifications(notifId);
    });
  }

  async initForUser(uid) {
    if (!uid) return;
    this.activeUid = uid;

    if (this.currentToken) {
      await this._persistTokenForUser(uid, this.currentToken);
    } else {
      try {
        const cached = localStorage.getItem(LOCAL_FCM_TOKEN_KEY);
        if (cached) {
          this.currentToken = cached;
          await this._persistTokenForUser(uid, cached);
        }
      } catch {}
    }

    if (!Capacitor.isNativePlatform()) return;

    await this._ensureListeners();
    if (this.initialized) return;
    this.initialized = true;

    try {
      let perm = await PushNotifications.checkPermissions();
      if (perm?.receive === 'prompt' || perm?.receive === 'prompt-with-rationale') {
        perm = await PushNotifications.requestPermissions();
      }
      if (perm?.receive === 'granted') {
        await PushNotifications.register();
      }
    } catch (e) {
      console.warn('[PushService] Permission/register notice:', e?.message || e);
    }
  }

  showNativeShareFallback(notif) {
    if (!notif?.id || this.hasSeenNotification(notif.id)) return;
    if (this.isAppInForeground()) return;

    this.markNotificationHandled(notif.id);
    if (typeof window === 'undefined' || !window.AndroidMusicBridge?.showShareNotification) return;

    const senderName = String(notif.senderName || 'A MUSE Listener').trim();
    const itemTitle = notif.type === 'playlist'
      ? String(notif.playlist?.title || 'a playlist').trim()
      : String(notif.track?.title || 'a song').trim();
    const subText = notif.type === 'playlist' ? 'Shared Playlist' : 'Shared Song';
    const artworkUrl = notif.type === 'playlist'
      ? String(notif.playlist?.cover || notif.playlist?.coverUrl || notif.playlist?.tracks?.[0]?.cover || notif.senderPhotoURL || '')
      : String(notif.track?.cover || notif.track?.thumbnail || notif.senderPhotoURL || '');
    const title = notif.type === 'playlist'
      ? `${senderName} sent you a playlist`
      : `${senderName} sent you a song`;
    const body = notif.note
      ? `${itemTitle} — "${String(notif.note).trim()}"`
      : itemTitle;

    try {
      window.AndroidMusicBridge.showShareNotification(String(notif.id), title, body, subText, artworkUrl);
    } catch (e) {
      console.warn('[PushService] Native notification bridge error:', e?.message || e);
    }
  }

  async sendRemotePush({ recipientUid, notifId, type, senderName, itemTitle, note = '', coverUrl = '' }) {
    const sender = auth?.currentUser;
    if (!sender || !recipientUid) return { sent: 0 };

    try {
      const idToken = await sender.getIdToken();
      if (!idToken) return { sent: 0 };

      const res = await fetch(resolveApiUrl('/api/push'), {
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
      });
      if (!res.ok) return { sent: 0 };
      return await res.json().catch(() => ({ sent: 0 }));
    } catch {
      return { sent: 0 };
    }
  }
}

export const pushService = new PushService();
