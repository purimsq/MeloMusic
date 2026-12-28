import { Icons } from './icons.js';
import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { auth } from '../config/firebase.js';
import { resolveAvatarUrl } from '../config/api.js';
import { Storage } from '../services/storage.js';
import { shareService } from '../services/shareService.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import {
  emitToast,
  escapeHtml,
  renderPlaylistCoverHtml,
  showAddToPlaylistModal
} from '../utils/uiHelpers.js';

const AVATAR_TONES = [
  '#1A73E8',
  '#1E8E3E',
  '#9334E6',
  '#E37400',
  '#D93025',
  '#00897B'
];

function getAvatarTone(name = '') {
  let hash = 0;
  const str = String(name || 'M');
  for (let i = 0; i < str.length; i += 1) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function formatRelativeTime(ts) {
  const num = Number(ts) || Date.now();
  const diff = Math.max(0, Date.now() - num);
  const sec = Math.floor(diff / 1000);
  if (sec < 45) return 'Just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d`;
  try {
    return new Date(num).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

function formatTrackDuration(sec) {
  const s = Math.floor(Number(sec) || 0);
  if (s <= 0) return '';
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

function getTimeBucketLabel(item) {
  if (!item.read && !item.dismissed) return 'New';
  const ts = Number(item.createdAt) || Date.now();
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= startOfToday) return 'Today';
  const sevenDaysAgo = startOfToday - (6 * 24 * 60 * 60 * 1000);
  if (ts >= sevenDaysAgo) return 'This week';
  return 'Earlier';
}

function groupNotifications(items, activeFilter) {
  if (activeFilter === 'unread') {
    return [{ label: '', items }];
  }
  const order = ['New', 'Today', 'This week', 'Earlier'];
  const map = new Map();
  for (const label of order) map.set(label, []);
  for (const item of items) {
    const bucket = getTimeBucketLabel(item);
    map.get(bucket).push(item);
  }
  return order
    .map((label) => ({ label, items: map.get(label) }))
    .filter((group) => group.items.length > 0);
}

export function renderNotificationsView(container, callbacks = {}) {
  if (!container) return { cleanup: () => {} };
  if (typeof container._notifCleanup === 'function') {
    try { container._notifCleanup(); } catch {}
  }

  let activeFilter = 'all'; // 'all' | 'unread' | 'playlists' | 'songs'
  let currentState = shareService.getState();
  const importingIds = new Set();
  let isDisposed = false;

  const render = () => {
    if (isDisposed) return;
    const isSignedIn = Boolean(auth?.currentUser?.uid);
    const allItems = Array.isArray(currentState.notifications) ? currentState.notifications : [];
    const unreadCount = Number(currentState.unreadCount) || 0;
    const playlistCount = allItems.filter((n) => n.type === 'playlist').length;
    const songCount = allItems.filter((n) => n.type !== 'playlist').length;

    let items = allItems;
    if (activeFilter === 'unread') {
      items = allItems.filter((n) => !n.read && !n.dismissed);
    } else if (activeFilter === 'playlists') {
      items = allItems.filter((n) => n.type === 'playlist');
    } else if (activeFilter === 'songs') {
      items = allItems.filter((n) => n.type !== 'playlist');
    }

    const groups = groupNotifications(items, activeFilter);

    container.innerHTML = `
      <section class="view view-notifications active" id="view-notifications">
        <div class="page-top-bar ambient-top-bar notif-top-bar">
          <div class="notif-top-left">
            <button type="button" class="btn-circle-nav" id="btn-notif-back" title="Back">
              ${Icons.chevronLeft(20)}
            </button>
            <div>
              <h2 class="page-title notif-page-title">Notifications</h2>
              <p class="notif-top-sub">${unreadCount > 0 ? `${unreadCount} unread` : 'Shared songs & playlists'}</p>
            </div>
          </div>
          ${isSignedIn && unreadCount > 0 ? `
            <button type="button" class="notif-mark-all-btn" id="btn-notif-mark-all">
              ${Icons.check(13)}
              <span>Mark all read</span>
            </button>
          ` : ''}
        </div>

        ${isSignedIn ? `
          <div class="notif-filter-row" role="tablist" aria-label="Filter notifications">
            <button type="button" class="notif-filter-pill ${activeFilter === 'all' ? 'active' : ''}" data-filter="all">
              All${allItems.length ? ` <span class="notif-chip-count">${allItems.length}</span>` : ''}
            </button>
            <button type="button" class="notif-filter-pill ${activeFilter === 'unread' ? 'active' : ''}" data-filter="unread">
              Unread${unreadCount ? ` <span class="notif-chip-count">${unreadCount}</span>` : ''}
            </button>
            <button type="button" class="notif-filter-pill ${activeFilter === 'playlists' ? 'active' : ''}" data-filter="playlists">
              Playlists${playlistCount ? ` <span class="notif-chip-count">${playlistCount}</span>` : ''}
            </button>
            <button type="button" class="notif-filter-pill ${activeFilter === 'songs' ? 'active' : ''}" data-filter="songs">
              Songs${songCount ? ` <span class="notif-chip-count">${songCount}</span>` : ''}
            </button>
          </div>
        ` : ''}

        <div class="notif-scroll-body">
          ${currentState.permissionError ? `
            <div class="notif-rules-banner">
              <strong>Firestore rules update needed</strong>
              <span>Deploy the updated <code>firestore.rules</code> on project <code>melo-bc6cc</code> to sync inbox shares.</span>
            </div>
          ` : ''}

          ${!isSignedIn ? `
            <div class="notif-empty-state">
              <div class="notif-empty-icon">${Icons.bell(26)}</div>
              <h3>Sign in to receive shares</h3>
              <p>Sign in with your MUSE email or Google account so friends can find you by name or email and send songs &amp; playlists.</p>
              ${callbacks.onOpenAuth ? `<button type="button" class="btn-black-pill" id="btn-notif-signin">Sign In / Sign Up</button>` : ''}
            </div>
          ` : !currentState.isLoaded ? `
            <div class="notif-empty-state">
              <div class="spinner" style="margin: 0 auto 12px;"></div>
              <p>Checking your inbox...</p>
            </div>
          ` : items.length === 0 ? `
            <div class="notif-empty-state">
              <div class="notif-empty-icon">${Icons.bell(26)}</div>
              <h3>${activeFilter === 'unread' ? 'You\'re all caught up' : activeFilter === 'playlists' ? 'No shared playlists yet' : activeFilter === 'songs' ? 'No shared songs yet' : 'No notifications yet'}</h3>
              <p>${activeFilter === 'unread'
                ? 'Every shared song and playlist has been opened.'
                : 'Songs and playlists friends send you on MUSE will appear here.'}</p>
            </div>
          ` : `
            <div class="notif-feed-list">
              ${groups.map((group) => `
                ${group.label ? `<div class="notif-section-header">${escapeHtml(group.label)}</div>` : ''}
                ${group.items.map((notif) => renderNotificationRow(notif)).join('')}
              `).join('')}
            </div>
          `}
        </div>
      </section>
    `;

    bindEvents();
  };

  const renderNotificationRow = (notif) => {
    const isPlaylist = notif.type === 'playlist';
    const track = !isPlaylist ? notif.track : null;
    const playlist = isPlaylist ? notif.playlist : null;
    const cachedSender = shareService.getProfileByUid(notif.senderUid);
    const senderName = cachedSender?.name || notif.senderName || 'A MUSE Listener';
    const senderPhotoUrl = resolveAvatarUrl(cachedSender?.photoURL || notif.senderPhotoURL);
    const senderInitials = String(senderName).trim().slice(0, 2).toUpperCase();
    const avatarTone = getAvatarTone(senderName);
    const timeLabel = formatRelativeTime(notif.createdAt);
    const isUnread = !notif.read && !notif.dismissed;
    const isDismissed = Boolean(notif.dismissed);

    const trackStatus = !isPlaylist && track ? shareService.getTrackPlaylistStatus(track) : null;
    const playlistStatus = isPlaylist ? shareService.getPlaylistImportStatus(notif) : null;
    const isImporting = importingIds.has(notif.id);
    const isAlreadyInPlaylist = !isImporting && (isPlaylist
      ? Boolean(playlistStatus?.isImported)
      : Boolean(trackStatus?.isInPlaylist));

    let artworkHtml = '';
    let mediaHeadline = '';
    let mediaDetail = '';

    if (isPlaylist) {
      const plTracks = Array.isArray(playlist?.tracks) ? playlist.tracks : [];
      const count = playlist?.trackCount || plTracks.length || 0;
      artworkHtml = `
        <div class="notif-art-slot is-playlist notif-play-trigger" data-id="${escapeHtml(notif.id)}" title="Play playlist">
          ${renderPlaylistCoverHtml({ ...playlist, cover: playlist?.cover || playlist?.coverUrl, tracks: plTracks }, { isHero: false })}
        </div>
      `;
      mediaHeadline = playlist?.title || 'Shared Playlist';
      mediaDetail = `Playlist · ${count} ${count === 1 ? 'song' : 'songs'}`;
    } else {
      const cover = getTrackArtworkUrl(track) || DEFAULT_FALLBACK_COVER;
      const durText = formatTrackDuration(track?.duration);
      artworkHtml = `
        <div class="notif-art-slot notif-play-trigger" data-id="${escapeHtml(notif.id)}" title="Play song">
          <img src="${escapeHtml(cover)}" alt="" class="notif-art-img" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
        </div>
      `;
      mediaHeadline = track?.title || 'Shared Song';
      mediaDetail = durText
        ? `${track?.artist || 'Unknown Artist'} · ${durText}`
        : (track?.artist || 'Unknown Artist');
    }

    return `
      <div class="notif-row ${isUnread ? 'is-unread' : ''} ${isDismissed ? 'is-dismissed' : ''} ${isImporting ? 'is-importing' : ''}" data-notif-id="${escapeHtml(notif.id)}">
        <div class="notif-actor-line">
          <span class="notif-mini-avatar" style="background: ${avatarTone};">
            <span>${escapeHtml(senderInitials)}</span>
            ${senderPhotoUrl
              ? `<img src="${escapeHtml(senderPhotoUrl)}" alt="" onerror="this.remove()" />`
              : ''}
          </span>
          <span class="notif-actor-text">
            <strong>${escapeHtml(senderName)}</strong> ${isPlaylist ? 'shared a playlist' : 'shared a song'}
          </span>
          <span class="notif-time-cluster">
            <span class="notif-time-stamp">${escapeHtml(timeLabel)}</span>
            ${isUnread ? '<span class="notif-unread-dot" aria-label="Unread"></span>' : ''}
          </span>
        </div>

        ${notif.note ? `
          <div class="notif-note-wrap">
            <div class="notif-note-bubble">
              <span class="notif-note-quote" aria-hidden="true">“</span>
              <span class="notif-note-copy">${escapeHtml(notif.note)}</span>
            </div>
          </div>
        ` : ''}

        <div class="notif-media-row">
          ${artworkHtml}

          <div class="notif-row-content">
            <div class="notif-media-block notif-play-trigger" data-id="${escapeHtml(notif.id)}">
              <div class="notif-title-line">${escapeHtml(mediaHeadline)}</div>
              <div class="notif-sub-line">
                <span class="notif-kind-glyph" aria-hidden="true">${isPlaylist ? Icons.queue(12) : Icons.music(12)}</span>
                <span>${escapeHtml(mediaDetail)}</span>
              </div>
            </div>

            <div class="notif-row-actions">
              <button type="button" class="notif-pill-btn is-play" data-action="play" data-id="${escapeHtml(notif.id)}">
                ${Icons.play(11)}
                <span>Play</span>
              </button>

              <button type="button" class="notif-pill-btn ${isImporting ? 'is-loading' : isAlreadyInPlaylist ? 'is-in-playlist' : 'is-import'}" data-action="import" data-id="${escapeHtml(notif.id)}" ${isImporting ? 'disabled aria-busy="true"' : ''}>
                ${isImporting
                  ? `<span class="notif-btn-spinner" aria-hidden="true"></span><span>Importing...</span>`
                  : `${isAlreadyInPlaylist ? Icons.check(12) : Icons.plus(12)}<span>${isAlreadyInPlaylist ? 'In Playlist' : 'Import'}</span>`}
              </button>

              ${!isDismissed ? `
                <button type="button" class="notif-pill-btn is-dismiss" data-action="dismiss" data-id="${escapeHtml(notif.id)}" ${isImporting ? 'disabled' : ''}>
                  <span>Dismiss</span>
                </button>
              ` : `
                <span class="notif-dismissed-tag">Dismissed</span>
              `}
            </div>
          </div>
        </div>
      </div>
    `;
  };

  const findNotif = (id) => (currentState.notifications || []).find((n) => n.id === id);

  const playNotificationMedia = (notif) => {
    if (!notif) return;
    if (!notif.read) shareService.markAsRead(notif.id);

    if (notif.type === 'playlist') {
      const tracks = notif.playlist?.tracks || [];
      if (!tracks.length) {
        emitToast('No playable songs found in this shared playlist', false);
        return;
      }
      callbacks.audioEngine?.setQueue?.(tracks, 0, true, 'youtube');
      callbacks.onOpenPlayer?.();
      emitToast(`Playing "${notif.playlist?.title || 'Shared Playlist'}"`);
    } else if (notif.track) {
      callbacks.audioEngine?.loadTrack?.(notif.track, true);
      callbacks.onOpenPlayer?.();
    }
  };

  const bindEvents = () => {
    container.querySelector('#btn-notif-back')?.addEventListener('click', () => {
      callbacks.onBack?.();
    });

    container.querySelector('#btn-notif-signin')?.addEventListener('click', () => {
      callbacks.onOpenAuth?.();
    });

    container.querySelector('#btn-notif-mark-all')?.addEventListener('click', async () => {
      await shareService.markAllAsRead();
      emitToast('All notifications marked as read');
    });

    container.querySelectorAll('.notif-filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        const next = pill.dataset.filter;
        activeFilter = ['all', 'unread', 'playlists', 'songs'].includes(next) ? next : 'all';
        render();
      });
    });

    container.querySelectorAll('.notif-row').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('button') || e.target.closest('.notif-play-trigger')) return;
        const notif = findNotif(row.dataset.notifId);
        if (notif && !notif.read) {
          shareService.markAsRead(notif.id);
        }
      });
    });

    container.querySelectorAll('.notif-play-trigger').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        playNotificationMedia(findNotif(el.dataset.id));
      });
    });

    container.querySelectorAll('[data-action="dismiss"]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const row = btn.closest('.notif-row');
        if (row) row.classList.add('is-dismissed');
        await shareService.dismissNotification(btn.dataset.id);
      });
    });

    container.querySelectorAll('[data-action="play"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        playNotificationMedia(findNotif(btn.dataset.id));
      });
    });

    container.querySelectorAll('[data-action="import"]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const notifId = btn.dataset.id;
        const notif = findNotif(notifId);
        if (!notif || importingIds.has(notifId)) return;
        if (!notif.read) shareService.markAsRead(notif.id);

        if (notif.type === 'playlist') {
          const status = shareService.getPlaylistImportStatus(notif);
          if (status.isImported && status.playlist) {
            callbacks.onOpenPlaylist?.(status.playlist);
            return;
          }

          importingIds.add(notifId);
          render();

          try {
            const minLoadingDelay = new Promise((resolve) => setTimeout(resolve, 950));
            const result = shareService.importSharedPlaylist(notif.playlist, notif.id);
            const cloudFlush = Promise.race([
              Storage.flushPendingCloudSync().catch(() => {}),
              new Promise((resolve) => setTimeout(resolve, 1400))
            ]);
            await Promise.all([minLoadingDelay, cloudFlush]);

            importingIds.delete(notifId);
            emitToast(`Imported "${result.playlist.title}" (${result.addedCount} songs)`);
            render();
          } catch (err) {
            importingIds.delete(notifId);
            emitToast(err?.message || 'Could not import playlist', false);
            render();
          }
        } else if (notif.track) {
          importingIds.add(notifId);
          render();
          await new Promise((resolve) => setTimeout(resolve, 260));
          importingIds.delete(notifId);
          render();
          if (!isDisposed) {
            showAddToPlaylistModal(notif.track);
          }
        }
      });
    });
  };

  const onLibraryChanged = () => render();
  window.addEventListener('melo-playlists-changed', onLibraryChanged);
  window.addEventListener('melo-liked-changed', onLibraryChanged);

  const unsubscribe = shareService.subscribe((state) => {
    currentState = state;
    render();
  });

  const cleanup = () => {
    isDisposed = true;
    importingIds.clear();
    unsubscribe?.();
    window.removeEventListener('melo-playlists-changed', onLibraryChanged);
    window.removeEventListener('melo-liked-changed', onLibraryChanged);
  };

  container._notifCleanup = cleanup;
  return { cleanup };
}
