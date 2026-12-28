// Shared UI Helpers for MUSE Mobile (Dynamic Playlist Covers, Modals, Track Action Sheet)
import { Icons } from '../ui/icons.js';
import { Storage } from '../services/storage.js';
import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import { resolveApiUrl, resolveAvatarUrl } from '../config/api.js';
import { auth } from '../config/firebase.js';
import { shareService, isShareableTrack, sanitizeSharePlaylist, MAX_NOTE_LENGTH } from '../services/shareService.js';

export function renderAvatarContentHtml(photoURL, name = 'M', imgClass = '') {
  const cleanName = String(name || 'M').trim();
  const initials = (cleanName[0] || 'M').toUpperCase();
  const resolved = resolveAvatarUrl(photoURL);
  const clsAttr = imgClass ? ` class="${escapeHtml(imgClass)}"` : '';
  return `<span>${escapeHtml(initials)}</span>${resolved ? `<img src="${escapeHtml(resolved)}" alt="${escapeHtml(cleanName)}"${clsAttr} onerror="this.remove()" />` : ''}`;
}

const PLACEHOLDER_PALETTES = [
  'linear-gradient(135deg, #A8BBA2 0%, #6E8569 100%)',
  'linear-gradient(135deg, #B8B5C9 0%, #87829F 100%)',
  'linear-gradient(135deg, #9AB3C5 0%, #5E7A90 100%)',
  'linear-gradient(135deg, #D6C7B7 0%, #A6927E 100%)',
  'linear-gradient(135deg, #CFA393 0%, #A5705E 100%)',
  'linear-gradient(135deg, #A7B1AA 0%, #6E7C74 100%)'
];

export function emitToast(message, isSuccess = true) {
  window.dispatchEvent(new CustomEvent('melo-toast', { detail: { message, isSuccess } }));
}

/**
 * Reusable compact loading card that slides cleanly down as the ready sheet rises.
 */
export function buildSheetLoaderHtml(label = 'Loading...') {
  return `
    <div class="sheet-loader-float" aria-hidden="true">
      <div class="sheet-drag-handle"></div>
      <div class="sheet-loader-inner">
        <div class="ceramic-spinner" style="width: 26px; height: 26px; border-width: 2.5px;"></div>
        <span>${escapeHtml(label)}</span>
      </div>
    </div>
  `;
}

/**
 * Opens a bottom sheet with Blurred Backdrop + Loading Card -> Ready Card relay.
 * Returns a cleanup/cancel function if the sheet closes mid-relay.
 */
export function openSheetWithRelay(sheetEl, { loadingMs = 340, onReady } = {}) {
  if (!sheetEl) return () => {};
  sheetEl.classList.remove('is-ready-phase');
  sheetEl.classList.add('is-loading-phase');
  void sheetEl.offsetHeight;
  let timer = null;
  let cancelled = false;
  requestAnimationFrame(() => {
    if (cancelled) return;
    requestAnimationFrame(() => {
      if (cancelled) return;
      sheetEl.classList.add('open');
      timer = setTimeout(() => {
        if (cancelled) return;
        sheetEl.classList.remove('is-loading-phase');
        sheetEl.classList.add('is-ready-phase');
        if (typeof onReady === 'function') onReady();
      }, loadingMs);
    });
  });
  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}

/**
 * Forces frame-0 compositor layout before adding `.open` so Android WebView
 * plays a butter-smooth GPU slide without first-frame snapping.
 */
export function openSheetSmoothly(sheetEl) {
  if (!sheetEl) return;
  void sheetEl.offsetHeight;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      sheetEl.classList.add('open');
    });
  });
}

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Renders dynamic playlist cover HTML:
 * - Liked Songs: dark gradient + heart
 * - 4+ tracks: 2x2 artwork collage
 * - 1-3 tracks: 1st track artwork
 * - 0 tracks: ceramic mood gradient with disc + initial
 */
export function renderPlaylistCoverHtml(playlist, { isHero = false } = {}) {
  if (!playlist) return '';
  const tracks = Array.isArray(playlist.tracks) ? playlist.tracks : [];
  const isOnRepeat = !!(
    playlist.isForYouFolder ||
    playlist.isOnRepeatFolder ||
    playlist.id === 'playlist-for-you' ||
    playlist.id === 'playlist-on-repeat'
  );

  if (playlist.isLikedFolder || playlist.id === 'playlist-liked-songs') {
    return `
      <div class="liked-folder-art ${isHero ? 'hero' : ''}">
        ${Icons.heart(isHero ? 46 : 30, true)}
      </div>
    `;
  }

  if (isOnRepeat && tracks.length === 0) {
    return `
      <div class="on-repeat-folder-art ${isHero ? 'hero' : ''}">
        ${Icons.sparkles(isHero ? 42 : 24)}
      </div>
    `;
  }

  const wrapOnRepeat = (innerHtml) => {
    if (!isOnRepeat) return innerHtml;
    return `
      <div class="on-repeat-cover-wrap ${isHero ? 'hero' : ''}">
        ${innerHtml}
        <span class="on-repeat-corner-badge ${isHero ? 'hero' : ''}" aria-hidden="true">
          ${Icons.sparkles(isHero ? 14 : 10)}
        </span>
      </div>
    `;
  };

  if (tracks.length >= 4) {
    return wrapOnRepeat(`
      <div class="playlist-cover-collage ${isHero ? 'hero' : ''}">
        ${tracks.slice(0, 4).map(t => `
          <img src="${getTrackArtworkUrl(t)}" alt="" class="collage-tile" referrerpolicy="no-referrer" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
        `).join('')}
      </div>
    `);
  }

  if (tracks.length >= 1) {
    const coverSrc = getTrackArtworkUrl(tracks[0]);
    return wrapOnRepeat(`
      <img src="${coverSrc}" alt="${playlist.title || 'Playlist'}" class="${isHero ? 'playlist-cover-img' : 'playlist-card-thumb'}" referrerpolicy="no-referrer" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
    `);
  }

  if (playlist.cover) {
    return `
      <img src="${playlist.cover}" alt="${playlist.title || 'Playlist'}" class="${isHero ? 'playlist-cover-img' : 'playlist-card-thumb'}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
    `;
  }

  const chars = Array.from((playlist.title || 'M').trim());
  const codePoint = chars[0]?.codePointAt(0) || 77;
  const bg = PLACEHOLDER_PALETTES[codePoint % PLACEHOLDER_PALETTES.length];

  return `
    <div class="playlist-cover-placeholder ${isHero ? 'hero' : ''}" style="background: ${bg};">
      <div class="placeholder-ceramic-emboss">
        ${Icons.music(isHero ? 36 : 19)}
      </div>
    </div>
  `;
}

/**
 * Styled in-app confirmation modal with optional async loading spinner state
 */
export function showConfirmModal({
  title = 'Confirm',
  message = 'Are you sure?',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  isDanger = false,
  loadingText = '',
  onConfirm = null
} = {}) {
  return new Promise((resolve) => {
    const existing = document.getElementById('muse-confirm-modal-backdrop');
    if (existing) existing.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'muse-confirm-modal-backdrop';
    backdrop.className = 'playlist-popup-backdrop';
    backdrop.style.zIndex = '1200';
    backdrop.innerHTML = `
      <div class="playlist-popup-card" style="max-width: 340px;">
        <div id="muse-confirm-body">
          <h3 class="playlist-popup-title" style="margin-bottom: 6px;">${title}</h3>
          <p class="playlist-popup-sub" style="margin-bottom: 18px;">${message}</p>
          <div class="playlist-popup-actions">
            <button type="button" class="btn-secondary-pill" id="muse-confirm-cancel">${cancelText}</button>
            <button type="button" class="btn-black-pill" id="muse-confirm-ok" style="flex: 1; justify-content: center; ${isDanger ? 'background: #E53935; color: #FFF;' : ''}">${confirmText}</button>
          </div>
        </div>
        <div id="muse-confirm-loading" style="display: none; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 20px 8px; text-align: center;">
          <div class="ceramic-spinner" style="width: 30px; height: 30px; border-width: 2.5px;"></div>
          <span style="font-size: 13px; font-weight: 700; color: var(--text-secondary);">${loadingText || 'Processing...'}</span>
        </div>
      </div>
    `;

    let isBusy = false;
    const cleanup = (result) => {
      backdrop.classList.remove('open');
      setTimeout(() => backdrop.remove(), 200);
      resolve(result);
    };

    backdrop.querySelector('#muse-confirm-cancel')?.addEventListener('click', () => {
      if (!isBusy) cleanup(false);
    });
    backdrop.querySelector('#muse-confirm-ok')?.addEventListener('click', async () => {
      if (isBusy) return;
      if (typeof onConfirm === 'function' || loadingText) {
        isBusy = true;
        const bodyEl = backdrop.querySelector('#muse-confirm-body');
        const loadEl = backdrop.querySelector('#muse-confirm-loading');
        if (bodyEl) bodyEl.style.display = 'none';
        if (loadEl) loadEl.style.display = 'flex';
        try {
          if (typeof onConfirm === 'function') {
            await onConfirm();
          } else {
            await new Promise(r => setTimeout(r, 380));
          }
        } catch (e) {}
        cleanup(true);
        return;
      }
      cleanup(true);
    });
    backdrop.addEventListener('click', (e) => {
      if (!isBusy && e.target === backdrop) cleanup(false);
    });

    document.body.appendChild(backdrop);
    openSheetSmoothly(backdrop);
  });
}

/**
 * Reusable Add-to-Playlist bottom sheet modal usable from Home, Search, and Player
 */
export function showAddToPlaylistModal(track) {
  if (!track) return;
  const existing = document.getElementById('muse-global-pl-picker');
  if (existing) existing.remove();

  const sheet = document.createElement('div');
  sheet.id = 'muse-global-pl-picker';
  sheet.className = 'auth-modal-sheet muse-bottom-sheet';
  sheet.style.zIndex = '1150';

  const playlists = Storage.getPlaylists();

  sheet.innerHTML = `
    ${buildSheetLoaderHtml('Loading your playlists...')}
    <div class="auth-modal-card muse-sheet-card playlist-picker-sheet-card is-ready-phase" id="global-pl-picker-card">
      <div class="sheet-drag-handle"></div>

      <!-- Styled Playlist Picker -->
      <div class="sheet-content-wrap">
        <div class="auth-modal-header" style="margin-bottom: 4px;">
          <div style="min-width: 0; padding-right: 10px;">
            <h3 class="auth-modal-title" style="font-size: 18px; line-height: 1.2;">Add to Playlist</h3>
            <p style="font-size: 12px; color: var(--text-secondary); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">Save "${track.title}" to a playlist</p>
          </div>
          <button type="button" class="btn-circle-nav" id="btn-close-global-pl-picker" title="Close" style="flex-shrink: 0;">
            ${Icons.close(18)}
          </button>
        </div>

        <div class="modal-scrollable-list playlist-picker-scroll" id="global-pl-picker-list">
          ${playlists.length === 0 ? `
            <div class="flat-empty-state" style="padding: 28px 12px;">
              <div class="flat-empty-icon">${Icons.music(24)}</div>
              <p class="flat-empty-title">No playlists yet</p>
              <span class="flat-empty-sub">Create a custom playlist in your Library tab first.</span>
            </div>
          ` : playlists.map(pl => {
            const alreadyHas = (pl.tracks || []).some(t => Storage.isSameTrack(t, track));
            return `
              <div class="playlist-picker-row btn-global-pick-pl ${alreadyHas ? 'is-already-added' : ''}" data-pl-id="${pl.id}">
                <div class="playlist-card-thumb-wrap">
                  ${renderPlaylistCoverHtml(pl)}
                </div>
                <div class="playlist-picker-meta">
                  <span class="playlist-picker-name">${pl.title}</span>
                  <span class="playlist-picker-count">${(pl.tracks || []).length} ${(pl.tracks || []).length === 1 ? 'song' : 'songs'}</span>
                </div>
                <button type="button" class="btn-picker-add-pill ${alreadyHas ? 'added' : ''}" ${alreadyHas ? 'disabled' : ''}>
                  ${alreadyHas ? '✓ Added' : '+ Add'}
                </button>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `;

  let cancelRelay = () => {};
  const close = () => {
    cancelRelay();
    sheet.classList.remove('open');
    setTimeout(() => sheet.remove(), 360);
  };

  sheet.querySelector('#btn-close-global-pl-picker')?.addEventListener('click', close);
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) close();
  });

  sheet.querySelectorAll('.btn-global-pick-pl').forEach(card => {
    card.addEventListener('click', () => {
      const btn = card.querySelector('.btn-picker-add-pill');
      if (card.classList.contains('is-already-added') || btn?.disabled) {
        emitToast('Already in playlist');
        return;
      }
      const plId = card.dataset.plId;
      const added = Storage.addTrackToPlaylist(plId, track);
      card.classList.add('is-already-added');
      if (btn) {
        btn.classList.add('added');
        btn.disabled = true;
        btn.textContent = '✓ Added';
      }
      const countEl = card.querySelector('.playlist-picker-count');
      if (added && countEl) {
        const updatedPl = Storage.getPlaylists().find(p => p.id === plId);
        const cnt = (updatedPl?.tracks || []).length;
        countEl.textContent = `${cnt} ${cnt === 1 ? 'song' : 'songs'}`;
      }
      emitToast(added ? 'Added to playlist' : 'Already in playlist');
    });
  });

  document.body.appendChild(sheet);
  cancelRelay = openSheetWithRelay(sheet, { loadingMs: 320 });
}

/**
 * Reusable Track Action Menu (Smooth blurred relay from compact loader to options)
 */
export function showTrackActionMenu(track, { audioEngine } = {}) {
  if (!track) return;
  const existing = document.getElementById('muse-track-action-sheet');
  if (existing) existing.remove();

  const isLiked = Storage.isSongLiked(track.id);
  const isDevice = track.source === 'device' || track.isDeviceTrack;

  const sheet = document.createElement('div');
  sheet.id = 'muse-track-action-sheet';
  sheet.className = 'auth-modal-sheet track-action-backdrop';
  sheet.style.zIndex = '1140';

  sheet.innerHTML = `
    ${buildSheetLoaderHtml('Loading track options...')}
    <div class="auth-modal-card track-action-sheet-card is-ready-phase" id="track-action-card">
      <div class="sheet-drag-handle"></div>

      <!-- Full Action Sheet Content -->
      <div class="track-action-content-wrap" id="track-action-content-wrap">
        <div style="display: flex; align-items: center; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--border-subtle);">
          <img src="${getTrackArtworkUrl(track)}" alt="${track.title}" style="width: 46px; height: 46px; border-radius: 10px; object-fit: cover;" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
          <div style="flex: 1; min-width: 0;">
            <div style="font-size: 14.5px; font-weight: 800; color: var(--text-primary); line-height: 1.28; overflow-wrap: anywhere;">${track.title}</div>
            <div style="font-size: 12px; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px;">${track.artist}</div>
          </div>
          <button type="button" class="btn-circle-nav" id="btn-close-track-actions" title="Close">
            ${Icons.close(18)}
          </button>
        </div>

        <button type="button" class="track-action-menu-item" id="action-play-next">
          ${Icons.skipForward(18)}
          <span>Play Next</span>
        </button>
        <button type="button" class="track-action-menu-item" id="action-add-queue">
          ${Icons.queue(18)}
          <span>Add to Queue</span>
        </button>
        <button type="button" class="track-action-menu-item" id="action-add-playlist">
          ${Icons.plus(18)}
          <span>Add to Playlist</span>
        </button>
        ${isShareableTrack(track) ? `
        <button type="button" class="track-action-menu-item" id="action-share-friend">
          ${Icons.share(18)}
          <span>Send to Friend</span>
        </button>` : ''}
        <button type="button" class="track-action-menu-item" id="action-toggle-like">
          ${Icons.heart(18, isLiked)}
          <span>${isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}</span>
        </button>
      </div>
    </div>
  `;

  let cancelRelay = () => {};
  const close = () => {
    cancelRelay();
    sheet.classList.remove('open');
    setTimeout(() => sheet.remove(), 360);
  };

  sheet.querySelector('#btn-close-track-actions')?.addEventListener('click', close);
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) close();
  });

  const canQueue = () => {
    if (!audioEngine) return false;
    return (isDevice && audioEngine.activeSource === 'device') || (!isDevice && audioEngine.activeSource === 'youtube');
  };

  sheet.querySelector('#action-play-next')?.addEventListener('click', () => {
    if (canQueue()) {
      const added = audioEngine.addToQueue(track, true);
      if (added) emitToast(`Will play next: "${track.title}"`);
    } else {
      emitToast(isDevice ? 'Switch to Device mode to queue local tracks' : 'Switch to Online mode to queue online tracks', false);
    }
    close();
  });

  sheet.querySelector('#action-add-queue')?.addEventListener('click', () => {
    if (canQueue()) {
      const added = audioEngine.addToQueue(track, false);
      if (added) emitToast(`Added to queue: "${track.title}"`);
    } else {
      emitToast(isDevice ? 'Switch to Device mode to queue local tracks' : 'Switch to Online mode to queue online tracks', false);
    }
    close();
  });

  sheet.querySelector('#action-add-playlist')?.addEventListener('click', () => {
    close();
    setTimeout(() => showAddToPlaylistModal(track), 200);
  });

  sheet.querySelector('#action-share-friend')?.addEventListener('click', () => {
    close();
    setTimeout(() => showShareToFriendModal({ type: 'track', track }), 200);
  });

  sheet.querySelector('#action-toggle-like')?.addEventListener('click', async () => {
    await Storage.toggleLikeSong(track);
    close();
  });

  document.body.appendChild(sheet);
  cancelRelay = openSheetWithRelay(sheet, { loadingMs: 320 });
}

/**
 * Save Entire Queue to Playlist Modal (Desktop MainAppView Save Queue parity + Deduplication Prevention)
 */
export function showSaveQueueModal(queueTracks = []) {
  const tracks = Array.isArray(queueTracks) ? queueTracks.filter(Boolean) : [];
  if (tracks.length === 0) {
    emitToast('Queue is empty', false);
    return;
  }

  const existing = document.getElementById('muse-save-queue-sheet');
  if (existing) existing.remove();

  let selectedPlaylistId = null;
  let isSaving = false;

  const sheet = document.createElement('div');
  sheet.id = 'muse-save-queue-sheet';
  sheet.className = 'auth-modal-sheet muse-bottom-sheet';
  sheet.style.zIndex = '1160';

  sheet.innerHTML = `
    ${buildSheetLoaderHtml('Scanning playlists for duplicates...')}
    <div class="auth-modal-card muse-sheet-card save-queue-sheet-card is-ready-phase" id="save-queue-card">
      <div class="sheet-drag-handle"></div>

      <!-- Save Queue Picker & Inline Creator -->
      <div class="sheet-content-wrap save-queue-content">
        <div class="auth-modal-header" style="margin-bottom: 6px;">
          <div style="min-width: 0; padding-right: 10px;">
            <h3 class="auth-modal-title" style="font-size: 18px; line-height: 1.2;">Save Queue to Playlist</h3>
            <p class="save-queue-sub" id="save-queue-subtitle">${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'} in current queue</p>
          </div>
          <button type="button" class="btn-circle-nav" id="btn-close-save-queue" title="Close" style="flex-shrink: 0;">
            ${Icons.close(18)}
          </button>
        </div>

        <!-- Inline New Playlist Creation -->
        <div class="save-queue-create-row">
          <input
            type="text"
            class="save-queue-create-input"
            id="save-queue-new-input"
            placeholder="Create new playlist..."
            maxlength="60"
          />
          <button type="button" class="save-queue-create-btn" id="btn-save-queue-create">
            ${Icons.plus(15)}
            <span>Create</span>
          </button>
        </div>

        <!-- Custom Playlists List with Per-Playlist Deduplication Stats -->
        <div class="modal-scrollable-list playlist-picker-scroll save-queue-pl-list" id="save-queue-pl-list"></div>

        <!-- Sticky Footer Confirmation CTA -->
        <div class="save-queue-footer">
          <button type="button" class="save-queue-confirm-btn" id="btn-confirm-save-queue" disabled>
            Select a Playlist
          </button>
        </div>
      </div>
    </div>
  `;

  let cancelRelay = () => {};
  const close = () => {
    cancelRelay();
    sheet.classList.remove('open');
    setTimeout(() => sheet.remove(), 360);
  };

  const getCustomPlaylists = () =>
    Storage.getPlaylists().filter(p => p && !p.isLikedFolder && p.id !== 'playlist-liked-songs');

  const getDedupCounts = (pl) => {
    const existingTracks = Array.isArray(pl?.tracks) ? pl.tracks : [];
    const existingCount = tracks.filter(qt =>
      existingTracks.some(pt => Storage.isSameTrack(pt, qt))
    ).length;
    const newCount = Math.max(0, tracks.length - existingCount);
    return { existingCount, newCount, totalInPl: existingTracks.length };
  };

  const renderPlaylistsAndFooter = () => {
    const listEl = sheet.querySelector('#save-queue-pl-list');
    const confirmBtn = sheet.querySelector('#btn-confirm-save-queue');
    if (!listEl || !confirmBtn) return;

    const playlists = getCustomPlaylists();
    if (selectedPlaylistId && !playlists.some(p => p.id === selectedPlaylistId)) {
      selectedPlaylistId = null;
    }

    if (playlists.length === 0) {
      listEl.innerHTML = `
        <div class="flat-empty-state" style="padding: 24px 12px;">
          <div class="flat-empty-icon">${Icons.music(22)}</div>
          <p class="flat-empty-title">No playlists yet</p>
          <span class="flat-empty-sub">Type a name above to create a playlist and save this queue.</span>
        </div>
      `;
    } else {
      listEl.innerHTML = playlists.map(pl => {
        const isSelected = selectedPlaylistId === pl.id;
        const { existingCount, newCount, totalInPl } = getDedupCounts(pl);

        let badgeClass = 'is-all-new';
        let badgeText = `+${tracks.length} new`;
        if (newCount === 0) {
          badgeClass = 'is-all-saved';
          badgeText = `All ${tracks.length} saved`;
        } else if (existingCount > 0) {
          badgeClass = 'is-partial';
          badgeText = `+${newCount} new (${existingCount} in playlist)`;
        }

        return `
          <div class="playlist-picker-row save-queue-pl-row ${isSelected ? 'is-selected' : ''} ${newCount === 0 ? 'is-all-dupes' : ''}" data-pl-id="${escapeHtml(pl.id)}">
            <div class="playlist-card-thumb-wrap">
              ${renderPlaylistCoverHtml(pl)}
            </div>
            <div class="playlist-picker-meta">
              <span class="playlist-picker-name">${escapeHtml(pl.title || 'My Playlist')}</span>
              <div class="save-queue-badge-row">
                <span class="playlist-picker-count">${totalInPl} ${totalInPl === 1 ? 'song' : 'songs'}</span>
                <span class="save-queue-dedup-pill ${badgeClass}">${badgeText}</span>
              </div>
            </div>
            <div class="save-queue-check-circle ${isSelected ? 'checked' : ''}" title="${isSelected ? 'Deselect' : 'Select'}">
              ${isSelected ? Icons.check(13) : ''}
            </div>
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('.save-queue-pl-row').forEach(row => {
        row.addEventListener('click', () => {
          if (isSaving) return;
          const plId = row.dataset.plId;
          selectedPlaylistId = selectedPlaylistId === plId ? null : plId;
          renderPlaylistsAndFooter();
        });
      });
    }

    if (isSaving) {
      confirmBtn.disabled = true;
      confirmBtn.innerHTML = `<div class="ceramic-spinner" style="width: 16px; height: 16px; border-width: 2px; border-color: rgba(255,255,255,0.3); border-top-color: #fff;"></div><span>Checking & adding tracks...</span>`;
      return;
    }

    const selectedPl = playlists.find(p => p.id === selectedPlaylistId);
    if (!selectedPl) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = playlists.length === 0 ? 'Create a Playlist Above' : 'Select a Playlist';
    } else {
      const { newCount } = getDedupCounts(selectedPl);
      if (newCount === 0) {
        confirmBtn.disabled = true;
        confirmBtn.textContent = 'All Tracks Already Saved';
      } else {
        confirmBtn.disabled = false;
        confirmBtn.textContent = `Add ${newCount} New ${newCount === 1 ? 'Track' : 'Tracks'}`;
      }
    }
  };

  const handleCreatePlaylist = () => {
    const input = sheet.querySelector('#save-queue-new-input');
    const title = (input?.value || '').trim();
    if (!title) {
      emitToast('Enter a playlist name', false);
      input?.focus();
      return;
    }
    const created = Storage.createPlaylist(title);
    if (input) input.value = '';
    selectedPlaylistId = created.id;
    renderPlaylistsAndFooter();
    emitToast(`Created playlist "${created.title}"`);
  };

  sheet.querySelector('#btn-close-save-queue')?.addEventListener('click', close);
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet && !isSaving) close();
  });

  sheet.querySelector('#btn-save-queue-create')?.addEventListener('click', handleCreatePlaylist);
  sheet.querySelector('#save-queue-new-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleCreatePlaylist();
    }
  });

  sheet.querySelector('#btn-confirm-save-queue')?.addEventListener('click', async () => {
    if (isSaving || !selectedPlaylistId) return;
    const pl = getCustomPlaylists().find(p => p.id === selectedPlaylistId);
    if (!pl) return;

    isSaving = true;
    renderPlaylistsAndFooter();

    await new Promise(r => setTimeout(r, 380));
    const res = Storage.addTracksToPlaylist(pl.id, tracks);

    isSaving = false;
    if (res.addedCount > 0 && res.skippedCount > 0) {
      emitToast(`Saved ${res.addedCount} ${res.addedCount === 1 ? 'track' : 'tracks'} to "${res.playlist?.title || pl.title}" (${res.skippedCount} ${res.skippedCount === 1 ? 'duplicate' : 'duplicates'} skipped)`);
    } else if (res.addedCount > 0) {
      emitToast(`Saved ${res.addedCount} ${res.addedCount === 1 ? 'track' : 'tracks'} to "${res.playlist?.title || pl.title}"`);
    } else {
      emitToast(`All tracks are already in "${pl.title}"`, false);
    }
    close();
  });

  renderPlaylistsAndFooter();
  document.body.appendChild(sheet);
  cancelRelay = openSheetWithRelay(sheet, { loadingMs: 320 });
}

/**
 * Reusable Swipe-Right-to-Play-Next gesture binder for any song list container.
 * Uses delegated touch events + capture-phase click suppression so scrolling and clicks never clash.
 */
export function bindSwipePlayNext(containerEl, rowSelector, resolveItemFn, { audioEngine, isQueue = false } = {}) {
  if (!containerEl || !audioEngine) return;
  if (typeof containerEl._swipePlayNextCleanup === 'function') {
    containerEl._swipePlayNextCleanup();
  }

  let activeRow = null;
  let pillEl = null;
  let startX = 0;
  let startY = 0;
  let currentDx = 0;
  let mode = null; // null | 'horizontal' | 'vertical'
  let blockClickUntil = 0;
  const THRESHOLD = 66;
  const SYSTEM_EDGE_GUARD_PX = 36;

  const ensurePill = (row) => {
    let p = row.querySelector(':scope > .swipe-pn-pill');
    if (!p) {
      p = document.createElement('div');
      p.className = 'swipe-pn-pill';
      p.innerHTML = `${Icons.playNext(14)}<span>Play Next</span>`;
      row.appendChild(p);
    }
    return p;
  };

  const resetRow = (row, immediate = false) => {
    if (!row) return;
    row.classList.remove('is-swiping-play-next');
    row.style.transition = immediate ? 'none' : 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)';
    row.style.transform = '';
    const p = row.querySelector(':scope > .swipe-pn-pill');
    if (p) {
      p.classList.remove('is-ready');
      if (immediate) {
        p.remove();
      } else {
        setTimeout(() => {
          if (row.style.transform === '') p.remove();
        }, 300);
      }
    }
  };

  const onTouchStart = (e) => {
    if (e.touches.length !== 1) return;
    if (e.target.closest('button, input, a')) return;
    const touchX = e.touches[0].clientX;
    // Leave outer screen-edge zone exclusively for OS gesture navigation (back swipe)
    if (touchX < SYSTEM_EDGE_GUARD_PX || touchX > (window.innerWidth - SYSTEM_EDGE_GUARD_PX)) {
      return;
    }
    const row = e.target.closest(rowSelector);
    if (!row || !containerEl.contains(row)) return;

    activeRow = row;
    startX = touchX;
    startY = e.touches[0].clientY;
    currentDx = 0;
    mode = null;
    pillEl = null;
  };

  const onTouchMove = (e) => {
    if (!activeRow) return;
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;

    if (!mode) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) >= Math.abs(dx) * 1.1 || dx <= 0) {
        mode = 'vertical';
        activeRow = null;
        return;
      }
      mode = 'horizontal';
      activeRow.classList.add('is-swiping-play-next');
      activeRow.style.transition = 'none';
      pillEl = ensurePill(activeRow);
    }

    if (mode !== 'horizontal') return;
    const clamped = Math.max(0, dx <= 82 ? dx : 82 + (dx - 82) * 0.25);
    currentDx = Math.min(108, clamped);
    activeRow.style.transform = `translate3d(${currentDx}px, 0, 0)`;

    if (pillEl) {
      pillEl.style.opacity = String(Math.min(1, currentDx / 42));
      pillEl.classList.toggle('is-ready', currentDx >= THRESHOLD);
    }
  };

  const finishTouch = () => {
    if (!activeRow) return;
    const row = activeRow;
    const swipedHoriz = mode === 'horizontal';
    const triggered = swipedHoriz && currentDx >= THRESHOLD;
    if (swipedHoriz && currentDx > 12) {
      blockClickUntil = Date.now() + 340;
    }

    activeRow = null;
    mode = null;
    pillEl = null;
    currentDx = 0;
    resetRow(row, false);

    if (triggered) {
      const resolved = resolveItemFn(row);
      if (isQueue) {
        const idx = typeof resolved === 'number' ? resolved : parseInt(row.dataset.queueIdx, 10);
        if (!isNaN(idx)) {
          audioEngine.moveQueueTrackToPlayNext(idx);
        }
      } else if (resolved && typeof resolved === 'object') {
        const track = resolved;
        const isDev = track.source === 'device' || track.isDeviceTrack;
        const canQueue = !audioEngine.queue?.length ||
          (isDev && audioEngine.activeSource === 'device') ||
          (!isDev && audioEngine.activeSource === 'youtube');
        if (canQueue) {
          const added = audioEngine.addToQueue(track, true);
          if (added) emitToast(`Will play next: "${track.title}"`);
        } else {
          emitToast(isDev ? 'Switch to Device mode to queue local tracks' : 'Switch to Online mode to queue online tracks', false);
        }
      }
    }
  };

  const onCaptureClick = (e) => {
    if (Date.now() < blockClickUntil) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  const cancelTouch = () => {
    if (!activeRow) return;
    const row = activeRow;
    activeRow = null;
    mode = null;
    pillEl = null;
    currentDx = 0;
    resetRow(row, true);
  };

  containerEl.addEventListener('touchstart', onTouchStart, { passive: true });
  containerEl.addEventListener('touchmove', onTouchMove, { passive: true });
  containerEl.addEventListener('touchend', finishTouch, { passive: true });
  containerEl.addEventListener('touchcancel', cancelTouch, { passive: true });
  containerEl.addEventListener('click', onCaptureClick, { capture: true });

  containerEl._swipePlayNextCleanup = () => {
    containerEl.removeEventListener('touchstart', onTouchStart);
    containerEl.removeEventListener('touchmove', onTouchMove);
    containerEl.removeEventListener('touchend', finishTouch);
    containerEl.removeEventListener('touchcancel', cancelTouch);
    containerEl.removeEventListener('click', onCaptureClick, { capture: true });
  };
}

/**
 * 2-Step Sign Out Modal matching Desktop MainAppView (User Preview -> Loading Spinner -> Success Tick -> Return)
 * Never deletes cloud data; flushes cloud backup before clearing local device session.
 */
export function showSignOutModal({ profile, onConfirmSignOut, onComplete } = {}) {
  const existing = document.getElementById('muse-signout-modal');
  if (existing) existing.remove();

  const userName = profile?.name || 'MUSE Listener';
  const userEmail = profile?.email || 'MUSE Cloud Account';
  const initials = userName.charAt(0).toUpperCase();

  const overlay = document.createElement('div');
  overlay.id = 'muse-signout-modal';
  overlay.className = 'auth-modal-sheet muse-bottom-sheet';
  overlay.style.zIndex = '1180';

  let status = 'idle'; // 'idle' | 'loading' | 'success' | 'failed'

  const close = () => {
    if (status === 'loading') return;
    overlay.classList.remove('open');
    setTimeout(() => overlay.remove(), 360);
  };

  const renderState = () => {
    let bodyHtml = '';
    if (status === 'idle') {
      bodyHtml = `
        <div class="auth-modal-header" style="margin-bottom: 6px;">
          <h3 class="auth-modal-title" style="font-size: 18px;">Sign Out</h3>
          <button type="button" class="btn-circle-nav" id="btn-close-signout-modal" title="Close">
            ${Icons.close(18)}
          </button>
        </div>

        <div class="signout-user-preview-pill">
          <div class="signout-preview-avatar">
            ${renderAvatarContentHtml(profile?.photoURL, userName)}
          </div>
          <div class="signout-preview-meta">
            <span class="signout-preview-name">${escapeHtml(userName)}</span>
            <span class="signout-preview-email">${escapeHtml(userEmail)}</span>
          </div>
        </div>

        <p class="signout-confirm-message">
          ${profile?.isGuest
            ? 'Are you sure you want to leave Guest mode? Local session data on this device will be cleared.'
            : 'Are you sure you want to sign out of MUSE? Your saved playlists, liked songs, and listening history remain safely stored in your cloud account and will be restored next time you sign in.'}
        </p>

        <div class="signout-modal-actions">
          <button type="button" class="btn-signout-cancel" id="btn-signout-cancel">Cancel</button>
          <button type="button" class="btn-signout-confirm" id="btn-signout-confirm">
            ${Icons.logOut(15)}
            <span>Sign Out</span>
          </button>
        </div>
      `;
    } else if (status === 'loading') {
      bodyHtml = `
        <div class="signout-modal-status-view">
          <div class="signout-spinner-circle">
            <div class="ceramic-spinner" style="width: 32px; height: 32px; border-width: 3px;"></div>
          </div>
          <h3 class="signout-status-title">Signing out...</h3>
          <p class="signout-status-sub">Backing up &amp; securing your session</p>
        </div>
      `;
    } else if (status === 'success') {
      bodyHtml = `
        <div class="signout-modal-status-view">
          <div class="signout-tick-circle">
            ${Icons.check(28)}
          </div>
          <h3 class="signout-status-title">Signed Out Successfully</h3>
          <p class="signout-status-sub">Your cloud data is safe · returning to sign in...</p>
        </div>
      `;
    } else {
      bodyHtml = `
        <div class="signout-modal-status-view">
          <div class="signout-failed-circle">
            ${Icons.close(28)}
          </div>
          <h3 class="signout-status-title">Sign Out Failed</h3>
          <p class="signout-status-sub">Could not complete network backup, but you can still sign out locally.</p>
          <div class="signout-modal-actions" style="margin-top: 16px; width: 100%;">
            <button type="button" class="btn-signout-cancel" id="btn-signout-retry-cancel">Cancel</button>
            <button type="button" class="btn-signout-confirm" id="btn-signout-force">Sign Out Anyway</button>
          </div>
        </div>
      `;
    }

    overlay.innerHTML = `
      <div class="auth-modal-card muse-sheet-card is-ready-phase signout-sheet-card">
        <div class="sheet-drag-handle"></div>
        ${bodyHtml}
      </div>
    `;

    overlay.querySelector('#btn-close-signout-modal')?.addEventListener('click', close);
    overlay.querySelector('#btn-signout-cancel')?.addEventListener('click', close);
    overlay.querySelector('#btn-signout-retry-cancel')?.addEventListener('click', close);

    overlay.querySelector('#btn-signout-confirm')?.addEventListener('click', async () => {
      if (status === 'loading') return;
      status = 'loading';
      renderState();
      try {
        await Promise.all([
          typeof onConfirmSignOut === 'function' ? onConfirmSignOut() : Promise.resolve(),
          new Promise(r => setTimeout(r, 750))
        ]);
        status = 'success';
        renderState();
        setTimeout(() => {
          overlay.classList.remove('open');
          setTimeout(() => {
            overlay.remove();
            if (typeof onComplete === 'function') onComplete();
          }, 260);
        }, 850);
      } catch (err) {
        status = 'failed';
        renderState();
      }
    });

    overlay.querySelector('#btn-signout-force')?.addEventListener('click', async () => {
      try {
        if (typeof onConfirmSignOut === 'function') await onConfirmSignOut();
      } catch (e) {}
      overlay.classList.remove('open');
      setTimeout(() => {
        overlay.remove();
        if (typeof onComplete === 'function') onComplete();
      }, 220);
    });
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay && status !== 'loading') close();
  });

  renderState();
  document.body.appendChild(overlay);
  openSheetSmoothly(overlay);
}

/**
 * In-App Feedback & Issue Reporting Sheet (Sends directly to developer inbox via /api/send-feedback)
 */
export function showFeedbackModal({ profile, appVersion = '1.0.11' } = {}) {
  const existing = document.getElementById('muse-feedback-sheet');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'muse-feedback-sheet';
  overlay.className = 'auth-modal-sheet muse-bottom-sheet';
  overlay.style.zIndex = '1260';

  const accountEmail = (profile?.email && !profile.isGuest && !String(profile.email).endsWith('@muse.local'))
    ? String(profile.email).trim()
    : '';
  const accountName = (profile?.name && String(profile.name).trim()) || 'MUSE Listener';
  const accountInitial = accountName[0].toUpperCase();
  const platformLabel = typeof window !== 'undefined' && window.AndroidMusicBridge
    ? 'Android App'
    : /Android/i.test(navigator?.userAgent || '')
    ? 'Android Web'
    : 'Mobile Web';

  let status = 'compose'; // 'compose' | 'sending' | 'success'
  let category = 'issue'; // 'issue' | 'idea'
  let subject = '';
  let message = '';
  let errorMsg = '';
  let autoCloseTimer = null;

  const clearTimers = () => {
    if (autoCloseTimer) {
      clearTimeout(autoCloseTimer);
      autoCloseTimer = null;
    }
  };

  const close = (force = false) => {
    if (status === 'sending' && !force) return;
    clearTimers();
    try {
      if (document.activeElement instanceof HTMLElement && overlay.contains(document.activeElement)) {
        document.activeElement.blur();
      }
    } catch {}
    overlay.style.background = '';
    const cardEl = overlay.querySelector('#feedback-sheet-card');
    if (cardEl) {
      cardEl.style.transition = '';
      cardEl.style.transform = '';
    }
    overlay.classList.remove('open');
    setTimeout(() => overlay.remove(), 360);
  };

  overlay.innerHTML = `
    <div class="auth-modal-card muse-sheet-card is-ready-phase feedback-sheet-card" id="feedback-sheet-card">
      <div class="sheet-drag-handle"></div>
      <div class="feedback-compose-collapse" id="feedback-compose-collapse"></div>
      <div class="feedback-success-panel" id="feedback-success-panel" aria-live="polite"></div>
    </div>
  `;

  const card = overlay.querySelector('#feedback-sheet-card');
  const composeWrap = overlay.querySelector('#feedback-compose-collapse');
  const successWrap = overlay.querySelector('#feedback-success-panel');

  // Swipe-down gesture to smoothly dismiss the bottom sheet
  let dragStartY = 0;
  let dragStartTime = 0;
  let dragDeltaY = 0;
  let isDraggingSheet = false;
  let baseOffsetY = 0;

  const getCurrentImeOffsetY = () => {
    const imeVal = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ime-bottom')) || 0;
    return imeVal > 0 ? -imeVal : 0;
  };

  card?.addEventListener('touchstart', (e) => {
    if (status === 'sending' || !e.touches || e.touches.length !== 1) return;
    if (card.scrollTop > 0) return;

    const target = e.target;
    if (target instanceof HTMLElement) {
      const ta = target.closest('textarea');
      if (ta && ta.scrollHeight > ta.clientHeight && ta.scrollTop > 0) {
        return;
      }
    }

    dragStartY = e.touches[0].clientY;
    dragStartTime = Date.now();
    dragDeltaY = 0;
    isDraggingSheet = true;
    baseOffsetY = getCurrentImeOffsetY();
  }, { passive: true });

  card?.addEventListener('touchmove', (e) => {
    if (!isDraggingSheet || !e.touches || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - dragStartY;
    if (dy <= 0) {
      if (dragDeltaY > 0) {
        dragDeltaY = 0;
        card.style.transform = baseOffsetY ? `translate3d(0, ${baseOffsetY}px, 0)` : '';
      }
      return;
    }

    // Don't hijack scroll if pulling inside a scrollable textarea that still has room
    const target = e.target;
    if (target instanceof HTMLElement && !target.closest('.sheet-drag-handle')) {
      const ta = target.closest('textarea');
      if (ta && ta.scrollTop > 0) {
        isDraggingSheet = false;
        card.style.transition = '';
        card.style.transform = '';
        return;
      }
    }

    dragDeltaY = dy;
    card.style.transition = 'none';
    card.style.transform = `translate3d(0, ${baseOffsetY + dy}px, 0)`;
    const fade = Math.max(0.08, 0.45 * (1 - Math.min(1, dy / 340)));
    overlay.style.background = `rgba(0, 0, 0, ${fade.toFixed(3)})`;
    if (e.cancelable) e.preventDefault();
  }, { passive: false });

  const finishSheetDrag = () => {
    if (!isDraggingSheet) return;
    isDraggingSheet = false;
    const elapsed = Math.max(1, Date.now() - dragStartTime);
    const velocity = dragDeltaY / elapsed;
    const shouldClose = dragDeltaY > 85 || (dragDeltaY > 28 && velocity > 0.45);

    card.style.transition = '';
    overlay.style.background = '';

    if (shouldClose) {
      card.style.transform = '';
      close(true);
    } else {
      card.style.transform = '';
    }
    dragDeltaY = 0;
  };

  card?.addEventListener('touchend', finishSheetDrag, { passive: true });
  card?.addEventListener('touchcancel', finishSheetDrag, { passive: true });

  const renderCompose = () => {
    const isIdea = category === 'idea';
    const isBusy = status === 'sending';
    const quota = Storage.getFeedbackQuotaState(profile?.uid);
    const isQuotaReached = !quota.allowed;
    const isLocked = isBusy || isQuotaReached;

    const formatResetWait = (ms) => {
      const hrs = Math.floor(ms / 3600000);
      const mins = Math.max(1, Math.ceil((ms % 3600000) / 60000));
      return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
    };

    const bannerError = errorMsg || (isQuotaReached
      ? `Daily limit reached (${quota.limit}/${quota.limit}). You can send again in ${formatResetWait(quota.resetMs)}.`
      : '');

    composeWrap.innerHTML = `
      <div class="auth-modal-header" style="margin-bottom: 4px;">
        <div>
          <h3 class="auth-modal-title" style="font-size: 18px;">Send Feedback</h3>
          <p style="font-size: 12px; color: var(--text-secondary); margin: 2px 0 0;">Direct line to the MUSE team</p>
        </div>
        <button type="button" class="btn-circle-nav" id="btn-close-feedback-modal" title="Close" ${isBusy ? 'disabled' : ''}>
          ${Icons.close(18)}
        </button>
      </div>

      <div class="signout-user-preview-pill feedback-user-pill">
        <div class="signout-preview-avatar">
          ${renderAvatarContentHtml(profile?.photoURL, accountName)}
        </div>
        <div class="signout-preview-meta">
          <span class="signout-preview-name">${escapeHtml(accountName)}</span>
          <span class="signout-preview-email">${escapeHtml(accountEmail || 'Guest session · No account email')}</span>
        </div>
      </div>

      <div class="feedback-type-row">
        <button type="button" class="feedback-type-pill ${!isIdea ? 'active issue' : ''}" data-fb-type="issue" ${isLocked ? 'disabled' : ''}>
          ${Icons.alertCircle(14)}
          <span>Report Issue</span>
        </button>
        <button type="button" class="feedback-type-pill ${isIdea ? 'active idea' : ''}" data-fb-type="idea" ${isLocked ? 'disabled' : ''}>
          ${Icons.sparkles(14)}
          <span>Share Idea</span>
        </button>
      </div>

      ${bannerError ? `<div class="feedback-error-banner">${escapeHtml(bannerError)}</div>` : ''}

      <form id="form-muse-feedback" class="feedback-form">
        <input
          type="text"
          class="input-field"
          id="feedback-subject-input"
          maxlength="120"
          value="${escapeHtml(subject)}"
          placeholder="${isIdea ? 'Short title (e.g. Add crossfade playback)' : 'Short summary (e.g. Track pauses when locking)'}"
          autocomplete="off"
          ${isLocked ? 'disabled' : ''}
        />

        <div class="feedback-textarea-wrap">
          <textarea
            class="input-field feedback-textarea"
            id="feedback-message-input"
            rows="4"
            maxlength="1500"
            placeholder="${isIdea ? 'Describe your idea and how it would level up MUSE...' : 'What happened? Share the screen and steps to reproduce...'}"
            ${isLocked ? 'disabled' : ''}
            required
          >${escapeHtml(message)}</textarea>
          <span class="feedback-char-count" id="feedback-char-count">${message.length}/1500</span>
        </div>

        <div class="feedback-diag-note">
          Auto-attached: v${escapeHtml(appVersion)} &middot; ${escapeHtml(platformLabel)} &middot; ${quota.remaining} of ${quota.limit} left today
        </div>

        <div class="signout-modal-actions">
          <button type="button" class="btn-signout-cancel" id="btn-feedback-cancel" ${isBusy ? 'disabled' : ''}>Cancel</button>
          <button type="submit" class="btn-feedback-submit" id="btn-feedback-submit" ${isLocked ? 'disabled' : ''}>
            ${isBusy
              ? `<div class="melo-mini-spinner" style="border-top-color: currentColor;"></div><span>${isIdea ? 'Sending idea...' : 'Submitting...'}</span>`
              : isQuotaReached
              ? `<span>Limit Reached (3/3)</span>`
              : `${Icons.send(15)}<span>${isIdea ? 'Send Idea' : 'Submit Report'}</span>`}
          </button>
        </div>
      </form>
    `;

    composeWrap.querySelector('#btn-close-feedback-modal')?.addEventListener('click', () => close());
    composeWrap.querySelector('#btn-feedback-cancel')?.addEventListener('click', () => close());

    const subjectEl = composeWrap.querySelector('#feedback-subject-input');
    const messageEl = composeWrap.querySelector('#feedback-message-input');
    const charEl = composeWrap.querySelector('#feedback-char-count');

    const saveDraft = () => {
      if (subjectEl) subject = subjectEl.value;
      if (messageEl) message = messageEl.value;
    };

    messageEl?.addEventListener('input', () => {
      message = messageEl.value;
      if (charEl) charEl.textContent = `${message.length}/1500`;
    });

    composeWrap.querySelectorAll('.feedback-type-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        if (isLocked) return;
        saveDraft();
        category = btn.dataset.fbType === 'idea' ? 'idea' : 'issue';
        errorMsg = '';
        renderCompose();
      });
    });

    composeWrap.querySelector('#form-muse-feedback')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (status === 'sending') return;
      saveDraft();
      const latestQuota = Storage.getFeedbackQuotaState(profile?.uid);
      if (!latestQuota.allowed) {
        errorMsg = `Daily limit reached (${latestQuota.limit}/${latestQuota.limit}). You can send again in ${formatResetWait(latestQuota.resetMs)}.`;
        renderCompose();
        return;
      }
      const trimmedMsg = message.trim();
      if (trimmedMsg.length < 5) {
        errorMsg = 'Please enter at least 5 characters so we know what happened.';
        renderCompose();
        return;
      }
      if (!navigator.onLine) {
        errorMsg = 'Connect to Wi-Fi or mobile data to send feedback.';
        renderCompose();
        return;
      }

      try {
        if (document.activeElement instanceof HTMLElement && overlay.contains(document.activeElement)) {
          document.activeElement.blur();
        }
      } catch {}

      errorMsg = '';
      status = 'sending';
      renderCompose();

      try {
        const minSpin = new Promise((r) => setTimeout(r, 520));
        const resPromise = fetch(resolveApiUrl('/api/send-feedback'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: category,
            subject: subject.trim(),
            message: trimmedMsg,
            userName: accountName,
            userEmail: accountEmail,
            uid: profile?.uid || 'anonymous',
            appVersion,
            platform: platformLabel
          })
        });

        const [, res] = await Promise.all([minSpin, resPromise]);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || `Request failed (${res.status})`);
        }

        await Storage.recordFeedbackSent(profile?.uid);
        showSuccessCollapse();
      } catch (err) {
        status = 'compose';
        errorMsg = err?.message || 'Could not send feedback right now. Please try again.';
        renderCompose();
      }
    });
  };

  const showSuccessCollapse = () => {
    status = 'success';
    const isIdea = category === 'idea';
    const titleText = isIdea ? 'Your idea has been sent' : 'Your report has been sent';
    const subText = isIdea
      ? "Let's see if we can spin this into your next favorite feature."
      : "Let's see what knocked the beat off—our team is already looking into it.";

    successWrap.innerHTML = `
      <div class="feedback-success-inner">
        <div class="feedback-tick-wrap" aria-hidden="true">
          <svg class="feedback-tick-svg" viewBox="0 0 64 64" width="68" height="68" fill="none">
            <circle class="feedback-tick-ring" cx="32" cy="32" r="28" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" />
            <path class="feedback-tick-check" d="M20 33.2 L28.4 41.6 L44.5 23.5" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </div>
        <h3 class="feedback-success-title">${titleText}</h3>
        <p class="feedback-success-sub">${subText}</p>
      </div>
    `;

    // Lock current height for fluid collapse, then trigger smooth transition
    composeWrap.style.maxHeight = `${composeWrap.scrollHeight}px`;
    void composeWrap.offsetHeight;
    card.classList.add('is-sent');
    composeWrap.style.maxHeight = '0px';

    // Wait for SVG ring + tick draw (~680ms), then hold for 2 seconds before sliding closed
    autoCloseTimer = setTimeout(() => {
      close(true);
    }, 2680);
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay && status !== 'sending') close();
  });

  renderCompose();
  document.body.appendChild(overlay);
  openSheetSmoothly(overlay);
}

/**
 * Send a Song or Full Playlist to a Friend via Name or Email search (Bottom Sheet Module)
 */
export function showShareToFriendModal({ type = 'track', track = null, playlist = null, defaultRecipient = null } = {}) {
  const shareType = type === 'playlist' ? 'playlist' : 'track';
  const existing = document.getElementById('muse-share-friend-sheet');
  if (existing) existing.remove();

  if (shareType === 'track' && !isShareableTrack(track)) {
    emitToast('Only streamed songs can be shared with friends', false);
    return;
  }

  const sanitizedPlaylist = shareType === 'playlist' ? sanitizeSharePlaylist(playlist) : null;
  if (shareType === 'playlist' && (!sanitizedPlaylist || sanitizedPlaylist.tracks.length === 0)) {
    emitToast('Add streamed songs to this playlist before sending it', false);
    return;
  }

  const isSignedIn = Boolean(auth?.currentUser?.uid);
  if (isSignedIn) {
    shareService.syncPublicProfile(auth.currentUser, Storage.getUserProfile()).catch(() => {});
  }

  let searchQuery = '';
  let results = defaultRecipient?.uid ? [defaultRecipient] : [];
  let selectedRecipient = defaultRecipient?.uid ? defaultRecipient : null;
  let noteText = '';
  let isSearching = false;
  let isSending = false;
  let searchError = '';
  let sendError = '';
  let searchTimer = null;
  let searchSeq = 0;
  let autoCloseTimer = null;

  const sheet = document.createElement('div');
  sheet.id = 'muse-share-friend-sheet';
  sheet.className = 'auth-modal-sheet muse-bottom-sheet';
  sheet.style.zIndex = '1190';

  const previewTitle = shareType === 'playlist'
    ? (sanitizedPlaylist?.title || 'Shared Playlist')
    : (track?.title || 'Unknown Track');
  const previewSub = shareType === 'playlist'
    ? `${sanitizedPlaylist.trackCount} ${sanitizedPlaylist.trackCount === 1 ? 'song' : 'songs'}`
    : (track?.artist || 'Unknown Artist');
  const previewCover = shareType === 'playlist'
    ? (sanitizedPlaylist?.coverUrl || sanitizedPlaylist?.tracks?.[0]?.thumbnail || DEFAULT_FALLBACK_COVER)
    : getTrackArtworkUrl(track);
  const previewArtHtml = shareType === 'playlist'
    ? `<div class="share-preview-art-wrap">${renderPlaylistCoverHtml({ ...sanitizedPlaylist, tracks: sanitizedPlaylist.tracks }, { isHero: false })}</div>`
    : `<img src="${escapeHtml(previewCover)}" alt="" class="share-preview-img" onerror="this.src='${DEFAULT_FALLBACK_COVER}'" />`;

  sheet.innerHTML = `
    <div class="auth-modal-card muse-sheet-card share-friend-sheet-card is-ready-phase" id="share-friend-card">
      <div class="sheet-drag-handle share-drag-handle"></div>
      <div class="sheet-content-wrap share-friend-wrap">
        <div class="auth-modal-header" style="margin-bottom: 10px;">
          <div>
            <h3 class="auth-modal-title" style="font-size: 18px; line-height: 1.2;">${shareType === 'playlist' ? 'Send Playlist' : 'Send Song'}</h3>
            <p class="share-friend-sub">Search by name or email inside MUSE</p>
          </div>
          <button type="button" class="btn-circle-nav" id="btn-close-share-sheet" title="Close">
            ${Icons.close(18)}
          </button>
        </div>

        <div class="share-preview-pill">
          ${previewArtHtml}
          <div class="share-preview-info">
            <span class="share-preview-badge">${shareType === 'playlist' ? 'PLAYLIST' : 'SONG'}</span>
            <div class="share-preview-title">${escapeHtml(previewTitle)}</div>
            <div class="share-preview-meta">${escapeHtml(previewSub)}</div>
          </div>
        </div>

        <div id="share-friend-body"></div>
        <div id="share-friend-success" class="feedback-success-wrap share-success-wrap"></div>
      </div>
    </div>
  `;

  const card = sheet.querySelector('#share-friend-card');
  const bodyWrap = sheet.querySelector('#share-friend-body');
  const successWrap = sheet.querySelector('#share-friend-success');
  const dragHandle = sheet.querySelector('.share-drag-handle');

  const close = () => {
    if (isSending) return;
    if (searchTimer) clearTimeout(searchTimer);
    if (autoCloseTimer) clearTimeout(autoCloseTimer);
    sheet.classList.remove('open');
    sheet.classList.add('closing');
    setTimeout(() => {
      try { sheet.remove(); } catch {}
    }, 300);
  };

  if (dragHandle && card) {
    let startY = 0;
    let deltaY = 0;
    dragHandle.addEventListener('touchstart', (e) => {
      if (isSending || e.touches.length !== 1) return;
      startY = e.touches[0].clientY;
      deltaY = 0;
      card.style.transition = 'none';
    }, { passive: true });
    dragHandle.addEventListener('touchmove', (e) => {
      if (!startY || isSending) return;
      const dy = e.touches[0].clientY - startY;
      if (dy > 0) {
        deltaY = dy;
        card.style.transform = `translateY(${dy}px)`;
      }
    }, { passive: true });
    const endSwipe = () => {
      if (!startY) return;
      card.style.transition = '';
      if (deltaY > 85) {
        startY = 0;
        deltaY = 0;
        close();
        return;
      }
      card.style.transform = '';
      startY = 0;
      deltaY = 0;
    };
    dragHandle.addEventListener('touchend', endSwipe, { passive: true });
    dragHandle.addEventListener('touchcancel', endSwipe, { passive: true });
  }

  sheet.querySelector('#btn-close-share-sheet')?.addEventListener('click', close);
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet && !isSending) close();
  });

  const renderResultsList = () => {
    const listEl = bodyWrap.querySelector('#share-results-list');
    if (!listEl) return;

    if (isSearching) {
      listEl.innerHTML = `
        <div class="share-state-hint">
          <div class="spinner small" style="width:16px;height:16px;border-width:2px;"></div>
          <span>Searching names &amp; emails...</span>
        </div>
      `;
      return;
    }

    if (searchError) {
      listEl.innerHTML = `<div class="share-state-hint is-error">${escapeHtml(searchError)}</div>`;
      return;
    }

    const trimmed = searchQuery.trim();
    if (!results.length && !trimmed) {
      listEl.innerHTML = `<div class="share-state-hint">No listeners registered yet. Friends appear here after opening MUSE while signed in.</div>`;
      return;
    }

    if (!results.length) {
      listEl.innerHTML = `<div class="share-state-hint">No matching listeners found for "${escapeHtml(trimmed)}". They must sign in to MUSE at least once.</div>`;
      return;
    }

    listEl.innerHTML = results.map((person) => {
      const isSelf = Boolean(person.isSelf);
      const isSel = !isSelf && selectedRecipient?.uid === person.uid;
      const initials = String(person.name || 'M').trim().slice(0, 2).toUpperCase();
      const resolvedPhoto = resolveAvatarUrl(person.photoURL);
      return `
        <button type="button" class="share-friend-row ${isSel ? 'selected' : ''} ${isSelf ? 'is-self' : ''}" data-uid="${escapeHtml(person.uid)}" ${isSelf ? 'disabled aria-disabled="true"' : ''}>
          <div class="share-friend-avatar">
            <span>${escapeHtml(initials)}</span>
            ${resolvedPhoto ? `<img src="${escapeHtml(resolvedPhoto)}" alt="" onerror="this.remove()" />` : ''}
          </div>
          <div class="share-friend-meta">
            <div class="share-friend-name-row">
              <span class="share-friend-name">${escapeHtml(person.name || 'MUSE Listener')}</span>
              ${isSelf ? `<span class="share-self-tag">You · Can't select</span>` : ''}
            </div>
            ${person.emailMasked ? `<div class="share-friend-email">${escapeHtml(person.emailMasked)}</div>` : ''}
          </div>
          ${isSelf ? '' : `<div class="share-friend-check">${isSel ? Icons.check(15) : ''}</div>`}
        </button>
      `;
    }).join('');

    listEl.querySelectorAll('.share-friend-row:not(.is-self)').forEach((row) => {
      row.addEventListener('click', () => {
        const uid = row.dataset.uid;
        const found = results.find((r) => r.uid === uid && !r.isSelf);
        if (!found) return;
        selectedRecipient = selectedRecipient?.uid === uid ? null : found;
        sendError = '';
        renderResultsList();
        syncSendState();
      });
    });
  };

  const syncSendState = () => {
    const btn = bodyWrap.querySelector('#btn-share-send-submit');
    const errEl = bodyWrap.querySelector('#share-send-error');
    const noteEl = bodyWrap.querySelector('#share-note-input');
    if (errEl) {
      errEl.textContent = sendError;
      errEl.style.display = sendError ? 'block' : 'none';
    }
    if (noteEl) noteEl.disabled = isSending;
    if (btn) {
      btn.disabled = isSending || !selectedRecipient?.uid;
      btn.innerHTML = isSending
        ? `<div class="spinner small" style="width:16px;height:16px;border-width:2px;border-color:rgba(255,255,255,0.35);border-top-color:#fff;"></div><span>Sending...</span>`
        : `${Icons.send ? Icons.send(15) : Icons.share(15)}<span>${selectedRecipient ? `Send to ${escapeHtml((selectedRecipient.name || 'Friend').split(' ')[0])}` : 'Select a Friend'}</span>`;
    }
  };

  const showSentConfirmation = (recipient) => {
    const recipientName = recipient?.name || 'Your friend';
    const recipientInitials = String(recipientName).trim().slice(0, 2).toUpperCase();
    const resolvedPhoto = resolveAvatarUrl(recipient?.photoURL);
    successWrap.innerHTML = `
      <div class="feedback-success-inner">
        <div class="feedback-tick-wrap" aria-hidden="true">
          <svg class="feedback-tick-svg" viewBox="0 0 64 64" width="60" height="60" fill="none">
            <circle class="feedback-tick-ring" cx="32" cy="32" r="28" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" />
            <path class="feedback-tick-check" d="M20 33.2 L28.4 41.6 L44.5 23.5" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </div>
        <h3 class="feedback-success-title">${shareType === 'playlist' ? 'Playlist sent!' : 'Song sent!'}</h3>
        <div class="share-sent-recipient-pill">
          <span class="share-sent-recipient-avatar">
            <span>${escapeHtml(recipientInitials)}</span>
            ${resolvedPhoto ? `<img src="${escapeHtml(resolvedPhoto)}" alt="" onerror="this.remove()" />` : ''}
          </span>
          <span>Sent to <strong>${escapeHtml(recipientName)}</strong></span>
        </div>
        <p class="feedback-success-sub">They'll see it right away in Notifications.</p>
      </div>
    `;
    bodyWrap.style.maxHeight = `${bodyWrap.scrollHeight}px`;
    void bodyWrap.offsetHeight;
    card.classList.add('is-sent');
    bodyWrap.style.maxHeight = '0px';
    autoCloseTimer = setTimeout(close, 1650);
  };

  if (!isSignedIn) {
    bodyWrap.innerHTML = `
      <div class="share-signin-gate">
        <p>Sign in with your MUSE email or Google account in Profile to find friends and send music directly to their inbox.</p>
        <button type="button" class="btn-black-pill" id="btn-share-gate-ok" style="width:100%;justify-content:center;">Got It</button>
      </div>
    `;
    bodyWrap.querySelector('#btn-share-gate-ok')?.addEventListener('click', close);
  } else {
    bodyWrap.innerHTML = `
      <div class="share-search-box">
        ${Icons.search(16)}
        <input type="text" id="share-friend-search-input" class="share-search-input"
               placeholder="Search by name or email..." autocomplete="off" value="${escapeHtml(searchQuery)}" />
        <button type="button" id="btn-clear-share-sheet-search" class="btn-clear-search-mobile" style="display:none;" title="Clear">
          ${Icons.close(13)}
        </button>
      </div>

      <div class="share-results-list" id="share-results-list"></div>

      <div class="share-note-row">
        <div class="share-note-header">
          <label for="share-note-input" class="share-note-label">SHORT NOTE (OPTIONAL)</label>
          <span class="share-note-counter" id="share-note-counter">0 / ${MAX_NOTE_LENGTH}</span>
        </div>
        <textarea id="share-note-input" class="share-note-textarea" rows="2" maxlength="${MAX_NOTE_LENGTH}"
                  placeholder="Write a short note..."></textarea>
      </div>

      <p class="share-send-error" id="share-send-error" style="display:none;"></p>

      <button type="button" class="btn-black-pill share-send-btn" id="btn-share-send-submit" disabled>
        <span>Select a Friend</span>
      </button>
    `;

    const searchInput = bodyWrap.querySelector('#share-friend-search-input');
    const clearSearchBtn = bodyWrap.querySelector('#btn-clear-share-sheet-search');
    const noteInput = bodyWrap.querySelector('#share-note-input');
    const counterEl = bodyWrap.querySelector('#share-note-counter');
    const sendBtn = bodyWrap.querySelector('#btn-share-send-submit');

    const runSearch = async (val, { showSpinner = true } = {}) => {
      const mySeq = ++searchSeq;
      const trimmed = String(val || '').trim();
      searchError = '';

      const cached = shareService.searchCachedProfiles(trimmed);
      if (cached.length > 0) {
        results = cached;
        if (selectedRecipient && !results.some((r) => r.uid === selectedRecipient.uid)) {
          results = [selectedRecipient, ...results];
        }
        renderResultsList();
      } else if (showSpinner) {
        isSearching = true;
        renderResultsList();
      }

      try {
        const found = await shareService.searchUsers(trimmed);
        if (mySeq !== searchSeq) return;
        results = found;
        if (selectedRecipient && !results.some((r) => r.uid === selectedRecipient.uid)) {
          results = [selectedRecipient, ...results];
        }
      } catch (err) {
        if (mySeq !== searchSeq) return;
        searchError = err?.message || 'Could not search listeners right now.';
        results = [];
      } finally {
        if (mySeq === searchSeq) {
          isSearching = false;
          renderResultsList();
        }
      }
    };

    searchInput?.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      if (clearSearchBtn) clearSearchBtn.style.display = searchQuery ? 'inline-flex' : 'none';
      // Instant client-side filter while typing from cached directory
      const instantMatches = shareService.searchCachedProfiles(searchQuery);
      results = instantMatches;
      if (selectedRecipient && !results.some((r) => r.uid === selectedRecipient.uid)) {
        results = [selectedRecipient, ...results];
      }
      searchError = '';
      renderResultsList();
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => runSearch(searchQuery, { showSpinner: instantMatches.length === 0 }), 200);
    });

    clearSearchBtn?.addEventListener('click', () => {
      searchQuery = '';
      if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
      }
      if (clearSearchBtn) clearSearchBtn.style.display = 'none';
      runSearch('');
    });

    noteInput?.addEventListener('input', (e) => {
      const val = String(e.target.value || '').slice(0, MAX_NOTE_LENGTH);
      if (e.target.value !== val) e.target.value = val;
      noteText = val;
      if (counterEl) {
        counterEl.textContent = `${val.length} / ${MAX_NOTE_LENGTH}`;
        counterEl.classList.toggle('is-near-limit', val.length >= MAX_NOTE_LENGTH - 30);
      }
    });

    sendBtn?.addEventListener('click', async () => {
      if (isSending || !selectedRecipient?.uid) return;
      try {
        if (document.activeElement instanceof HTMLElement && sheet.contains(document.activeElement)) {
          document.activeElement.blur();
        }
      } catch {}

      isSending = true;
      sendError = '';
      syncSendState();

      try {
        await shareService.sendShareNotification({
          recipient: selectedRecipient,
          type: shareType,
          track,
          playlist: sanitizedPlaylist,
          note: noteText
        });
        isSending = false;
        showSentConfirmation(selectedRecipient);
      } catch (err) {
        isSending = false;
        const msg = String(err?.message || '');
        if (err?.code === 'permission-denied' || /Missing or insufficient permissions/i.test(msg)) {
          sendError = 'Firestore security rules must be deployed to project melo-bc6cc to deliver shares.';
        } else {
          sendError = msg || 'Failed to send. Please try again.';
        }
        syncSendState();
      }
    });

    renderResultsList();
    syncSendState();
    runSearch('', { showSpinner: true });
    setTimeout(() => {
      if (!defaultRecipient) searchInput?.focus();
    }, 260);
  }

  document.body.appendChild(sheet);
  openSheetSmoothly(sheet);
}

export const openSharePage = showShareToFriendModal;

/**
 * Spotify-style Profile Picture Picker & Interactive Circular Cropper Modal.
 * Uploads cropped 512x512 JPEG to Backblaze B2 via authService / /api/avatar.
 */
export function showProfilePhotoModal({ profile, onUpload, onRemove } = {}) {
  const existing = document.getElementById('muse-profile-photo-sheet');
  if (existing) existing.remove();

  const sheet = document.createElement('div');
  sheet.id = 'muse-profile-photo-sheet';
  sheet.className = 'auth-modal-sheet muse-bottom-sheet';
  sheet.style.zIndex = '1195';

  const userName = String(profile?.name || 'MUSE Listener').trim() || 'MUSE Listener';
  const hasPhoto = Boolean(resolveAvatarUrl(profile?.photoURL));

  let mode = 'picker'; // 'picker' | 'crop' | 'saving'
  let loadedBitmap = null;
  let loadedEl = null;
  let imgNatW = 0;
  let imgNatH = 0;
  let zoom = 1;
  let rotDeg = 0;
  let panX = 0;
  let panY = 0;
  let activePointers = new Map();
  let dragStart = null;
  let pinchStartDist = 0;
  let pinchStartZoom = 1;

  const STAGE_CSS_SIZE = 252;
  const CROP_DIAMETER = 220;
  const EXPORT_SIZE = 512;

  sheet.innerHTML = `
    <div class="auth-modal-card muse-sheet-card avatar-picker-sheet-card is-ready-phase" id="avatar-picker-card">
      <div class="sheet-drag-handle avatar-drag-handle"></div>
      <div class="sheet-content-wrap" id="avatar-sheet-body"></div>
    </div>
  `;

  const card = sheet.querySelector('#avatar-picker-card');
  const bodyEl = sheet.querySelector('#avatar-sheet-body');
  const dragHandle = sheet.querySelector('.avatar-drag-handle');

  const releaseBitmap = () => {
    try { loadedBitmap?.close?.(); } catch {}
    loadedBitmap = null;
    loadedEl = null;
  };

  const close = () => {
    if (mode === 'saving') return;
    releaseBitmap();
    sheet.classList.remove('open');
    sheet.classList.add('closing');
    setTimeout(() => {
      try { sheet.remove(); } catch {}
    }, 300);
  };

  if (dragHandle && card) {
    let startY = 0;
    let deltaY = 0;
    dragHandle.addEventListener('touchstart', (e) => {
      if (mode === 'saving' || e.touches.length !== 1) return;
      startY = e.touches[0].clientY;
      deltaY = 0;
      card.style.transition = 'none';
    }, { passive: true });
    dragHandle.addEventListener('touchmove', (e) => {
      if (!startY || mode === 'saving') return;
      const dy = e.touches[0].clientY - startY;
      if (dy > 0) {
        deltaY = dy;
        card.style.transform = `translateY(${dy}px)`;
      }
    }, { passive: true });
    const endSwipe = () => {
      if (!startY) return;
      card.style.transition = '';
      if (deltaY > 85) {
        startY = 0;
        deltaY = 0;
        close();
        return;
      }
      card.style.transform = '';
      startY = 0;
      deltaY = 0;
    };
    dragHandle.addEventListener('touchend', endSwipe, { passive: true });
    dragHandle.addEventListener('touchcancel', endSwipe, { passive: true });
  }

  sheet.addEventListener('click', (e) => {
    if (e.target === sheet && mode !== 'saving') close();
  });

  function getCropBounds() {
    if (!imgNatW || !imgNatH) {
      return { baseScale: 1, scale: 1, maxPanX: 0, maxPanY: 0 };
    }
    const quarterTurns = ((rotDeg % 180) + 180) % 180 !== 0;
    const effW = quarterTurns ? imgNatH : imgNatW;
    const effH = quarterTurns ? imgNatW : imgNatH;
    const baseScale = CROP_DIAMETER / Math.min(effW, effH);
    const scale = baseScale * zoom;
    const dispW = effW * scale;
    const dispH = effH * scale;
    return {
      baseScale,
      scale,
      maxPanX: Math.max(0, (dispW - CROP_DIAMETER) / 2),
      maxPanY: Math.max(0, (dispH - CROP_DIAMETER) / 2)
    };
  }

  function clampPan() {
    const { maxPanX, maxPanY } = getCropBounds();
    panX = Math.max(-maxPanX, Math.min(maxPanX, panX));
    panY = Math.max(-maxPanY, Math.min(maxPanY, panY));
  }

  function drawPreviewCanvas() {
    const canvas = bodyEl.querySelector('#avatar-crop-canvas');
    const source = loadedBitmap || loadedEl;
    if (!canvas || !source) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dprScale = canvas.width / STAGE_CSS_SIZE;
    const { scale } = getCropBounds();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.scale(dprScale, dprScale);
    ctx.translate((STAGE_CSS_SIZE / 2) + panX, (STAGE_CSS_SIZE / 2) + panY);
    ctx.rotate((rotDeg * Math.PI) / 180);
    ctx.scale(scale, scale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, -imgNatW / 2, -imgNatH / 2, imgNatW, imgNatH);
    ctx.restore();
  }

  function exportCroppedDataUrl() {
    const source = loadedBitmap || loadedEl;
    if (!source) return '';
    const outCanvas = document.createElement('canvas');
    outCanvas.width = EXPORT_SIZE;
    outCanvas.height = EXPORT_SIZE;
    const ctx = outCanvas.getContext('2d');
    const { scale } = getCropBounds();
    const outRatio = EXPORT_SIZE / CROP_DIAMETER;

    ctx.fillStyle = '#111113';
    ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
    ctx.save();
    ctx.translate((EXPORT_SIZE / 2) + (panX * outRatio), (EXPORT_SIZE / 2) + (panY * outRatio));
    ctx.rotate((rotDeg * Math.PI) / 180);
    ctx.scale(scale * outRatio, scale * outRatio);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, -imgNatW / 2, -imgNatH / 2, imgNatW, imgNatH);
    ctx.restore();

    return outCanvas.toDataURL('image/jpeg', 0.88);
  }

  async function handlePickedFile(file) {
    if (!file) return;
    if (file.type && !file.type.startsWith('image/')) {
      emitToast('Please choose an image file', false);
      return;
    }

    releaseBitmap();
    try {
      if (typeof createImageBitmap === 'function') {
        loadedBitmap = await createImageBitmap(file);
        imgNatW = loadedBitmap.width;
        imgNatH = loadedBitmap.height;
      } else {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        loadedEl = await new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = dataUrl;
        });
        imgNatW = loadedEl.naturalWidth || loadedEl.width;
        imgNatH = loadedEl.naturalHeight || loadedEl.height;
      }

      if (!imgNatW || !imgNatH) {
        throw new Error('Could not read photo dimensions');
      }

      zoom = 1;
      rotDeg = 0;
      panX = 0;
      panY = 0;
      mode = 'crop';
      renderSheet();
    } catch (err) {
      emitToast(err?.message || 'Could not load selected photo', false);
    }
  }

  function renderSheet() {
    if (mode === 'picker') {
      bodyEl.innerHTML = `
        <div class="auth-modal-header" style="margin-bottom: 12px;">
          <div>
            <h3 class="auth-modal-title" style="font-size: 18px;">Change profile photo</h3>
            <p class="share-friend-sub">Shows across your profile, search &amp; shared music</p>
          </div>
          <button type="button" class="btn-circle-nav" id="btn-close-avatar-sheet" title="Close">
            ${Icons.close(18)}
          </button>
        </div>

        <div class="avatar-picker-preview-row">
          <div class="avatar-picker-current-circle">
            ${renderAvatarContentHtml(profile?.photoURL, userName)}
          </div>
          <div class="avatar-picker-identity">
            <strong>${escapeHtml(userName)}</strong>
            <span>${hasPhoto ? 'Visible to listeners on MUSE' : 'Add a square photo for friends to recognize you'}</span>
          </div>
        </div>

        <input type="file" id="avatar-input-gallery" accept="image/*" style="display:none;" />
        <input type="file" id="avatar-input-camera" accept="image/*" capture="user" style="display:none;" />

        <div class="avatar-picker-options">
          <button type="button" class="avatar-picker-option-btn" id="btn-avatar-gallery">
            <span class="avatar-opt-icon">${Icons.image(18)}</span>
            <span class="avatar-opt-label">Choose from library</span>
            <span class="avatar-opt-chevron">${Icons.chevronRight(16)}</span>
          </button>

          <button type="button" class="avatar-picker-option-btn" id="btn-avatar-camera">
            <span class="avatar-opt-icon">${Icons.camera(18)}</span>
            <span class="avatar-opt-label">Take photo</span>
            <span class="avatar-opt-chevron">${Icons.chevronRight(16)}</span>
          </button>

          ${hasPhoto ? `
            <button type="button" class="avatar-picker-option-btn is-danger" id="btn-avatar-remove">
              <span class="avatar-opt-icon">${Icons.trash(17)}</span>
              <span class="avatar-opt-label">Remove current photo</span>
            </button>
          ` : ''}
        </div>

        <button type="button" class="avatar-picker-cancel-btn" id="btn-avatar-cancel">Cancel</button>
      `;

      bodyEl.querySelector('#btn-close-avatar-sheet')?.addEventListener('click', close);
      bodyEl.querySelector('#btn-avatar-cancel')?.addEventListener('click', close);

      const galleryInput = bodyEl.querySelector('#avatar-input-gallery');
      const cameraInput = bodyEl.querySelector('#avatar-input-camera');

      bodyEl.querySelector('#btn-avatar-gallery')?.addEventListener('click', () => {
        if (galleryInput) {
          galleryInput.value = '';
          galleryInput.click();
        }
      });
      bodyEl.querySelector('#btn-avatar-camera')?.addEventListener('click', () => {
        if (cameraInput) {
          cameraInput.value = '';
          cameraInput.click();
        }
      });

      galleryInput?.addEventListener('change', (e) => handlePickedFile(e.target.files?.[0]));
      cameraInput?.addEventListener('change', (e) => handlePickedFile(e.target.files?.[0]));

      bodyEl.querySelector('#btn-avatar-remove')?.addEventListener('click', async () => {
        if (!onRemove) return;
        mode = 'saving';
        const rmBtn = bodyEl.querySelector('#btn-avatar-remove');
        if (rmBtn) {
          rmBtn.disabled = true;
          rmBtn.innerHTML = `<div class="spinner small" style="width:16px;height:16px;border-width:2px;"></div><span>Removing photo...</span>`;
        }
        try {
          await onRemove();
          mode = 'picker';
          emitToast('Profile photo removed');
          close();
        } catch (err) {
          mode = 'picker';
          emitToast(err?.message || 'Could not remove photo', false);
          renderSheet();
        }
      });
      return;
    }

    const isSaving = mode === 'saving';
    bodyEl.innerHTML = `
      <div class="auth-modal-header" style="margin-bottom: 10px;">
        <div>
          <h3 class="auth-modal-title" style="font-size: 18px;">Move and scale</h3>
          <p class="share-friend-sub">Drag or pinch to center inside the circle</p>
        </div>
        <button type="button" class="btn-circle-nav" id="btn-close-crop-sheet" title="Close" ${isSaving ? 'disabled' : ''}>
          ${Icons.close(18)}
        </button>
      </div>

      <div class="avatar-crop-stage-wrap">
        <div class="avatar-crop-stage" id="avatar-crop-stage">
          <canvas id="avatar-crop-canvas" width="${STAGE_CSS_SIZE * 2}" height="${STAGE_CSS_SIZE * 2}"></canvas>
          <div class="avatar-crop-circle-mask" aria-hidden="true"></div>
        </div>
      </div>

      <div class="avatar-crop-controls">
        <button type="button" class="btn-circle-nav avatar-rotate-btn" id="btn-avatar-rotate" title="Rotate 90°" ${isSaving ? 'disabled' : ''}>
          ${Icons.rotateCw(17)}
        </button>
        <input type="range" id="avatar-zoom-slider" class="avatar-zoom-slider" min="1" max="3" step="0.02" value="${zoom.toFixed(2)}" ${isSaving ? 'disabled' : ''} />
        <span class="avatar-zoom-readout" id="avatar-zoom-readout">${zoom.toFixed(1)}×</span>
      </div>

      <div class="avatar-crop-footer">
        <button type="button" class="avatar-crop-back-btn" id="btn-avatar-rechoose" ${isSaving ? 'disabled' : ''}>Choose another</button>
        <button type="button" class="btn-black-pill avatar-crop-save-btn" id="btn-avatar-save" ${isSaving ? 'disabled' : ''}>
          ${isSaving
            ? `<div class="spinner small" style="width:16px;height:16px;border-width:2px;border-color:rgba(255,255,255,0.35);border-top-color:#fff;"></div><span>Uploading...</span>`
            : `${Icons.check(15)}<span>Save Photo</span>`}
        </button>
      </div>
    `;

    clampPan();
    drawPreviewCanvas();

    bodyEl.querySelector('#btn-close-crop-sheet')?.addEventListener('click', close);
    bodyEl.querySelector('#btn-avatar-rechoose')?.addEventListener('click', () => {
      mode = 'picker';
      renderSheet();
    });

    const zoomSlider = bodyEl.querySelector('#avatar-zoom-slider');
    const zoomReadout = bodyEl.querySelector('#avatar-zoom-readout');
    const stage = bodyEl.querySelector('#avatar-crop-stage');

    const syncZoomUi = () => {
      if (zoomSlider) zoomSlider.value = zoom.toFixed(2);
      if (zoomReadout) zoomReadout.textContent = `${zoom.toFixed(1)}×`;
    };

    zoomSlider?.addEventListener('input', (e) => {
      zoom = Math.max(1, Math.min(3, parseFloat(e.target.value) || 1));
      clampPan();
      syncZoomUi();
      drawPreviewCanvas();
    });

    bodyEl.querySelector('#btn-avatar-rotate')?.addEventListener('click', () => {
      rotDeg = (rotDeg + 90) % 360;
      clampPan();
      drawPreviewCanvas();
    });

    if (stage) {
      stage.addEventListener('pointerdown', (e) => {
        if (mode === 'saving') return;
        stage.setPointerCapture?.(e.pointerId);
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activePointers.size === 1) {
          dragStart = { x: e.clientX, y: e.clientY, startPanX: panX, startPanY: panY };
        } else if (activePointers.size === 2) {
          const pts = Array.from(activePointers.values());
          pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
          pinchStartZoom = zoom;
          dragStart = null;
        }
      });

      stage.addEventListener('pointermove', (e) => {
        if (!activePointers.has(e.pointerId) || mode === 'saving') return;
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activePointers.size === 2) {
          const pts = Array.from(activePointers.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
          zoom = Math.max(1, Math.min(3, pinchStartZoom * (dist / pinchStartDist)));
          clampPan();
          syncZoomUi();
          drawPreviewCanvas();
        } else if (activePointers.size === 1 && dragStart) {
          panX = dragStart.startPanX + (e.clientX - dragStart.x);
          panY = dragStart.startPanY + (e.clientY - dragStart.y);
          clampPan();
          drawPreviewCanvas();
        }
      });

      const endPtr = (e) => {
        activePointers.delete(e.pointerId);
        if (activePointers.size === 1) {
          const rem = Array.from(activePointers.values())[0];
          dragStart = { x: rem.x, y: rem.y, startPanX: panX, startPanY: panY };
        } else {
          dragStart = null;
        }
      };
      stage.addEventListener('pointerup', endPtr);
      stage.addEventListener('pointercancel', endPtr);
    }

    bodyEl.querySelector('#btn-avatar-save')?.addEventListener('click', async () => {
      if (!onUpload || mode === 'saving') return;
      const dataUrl = exportCroppedDataUrl();
      if (!dataUrl) {
        emitToast('Could not prepare photo', false);
        return;
      }
      mode = 'saving';
      renderSheet();
      try {
        await onUpload(dataUrl);
        mode = 'crop';
        emitToast('Profile photo updated');
        close();
      } catch (err) {
        mode = 'crop';
        emitToast(err?.message || 'Failed to upload profile photo', false);
        renderSheet();
      }
    });
  }

  renderSheet();
  document.body.appendChild(sheet);
  openSheetSmoothly(sheet);
}



