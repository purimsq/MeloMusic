// Shared UI Helpers for MUSE Mobile (Dynamic Playlist Covers, Modals, Track Action Sheet)
import { Icons } from '../ui/icons.js';
import { Storage } from '../services/storage.js';
import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';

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

  if (playlist.isLikedFolder || playlist.id === 'playlist-liked-songs') {
    return `
      <div class="liked-folder-art ${isHero ? 'hero' : ''}">
        ${Icons.heart(isHero ? 46 : 30, true)}
      </div>
    `;
  }

  if (tracks.length >= 4) {
    return `
      <div class="playlist-cover-collage ${isHero ? 'hero' : ''}">
        ${tracks.slice(0, 4).map(t => `
          <img src="${getTrackArtworkUrl(t)}" alt="" class="collage-tile" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
        `).join('')}
      </div>
    `;
  }

  if (tracks.length >= 1) {
    const coverSrc = getTrackArtworkUrl(tracks[0]);
    return `
      <img src="${coverSrc}" alt="${playlist.title || 'Playlist'}" class="${isHero ? 'playlist-cover-img' : 'playlist-card-thumb'}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
    `;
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
            ${profile?.photoURL ? `<img src="${escapeHtml(profile.photoURL)}" alt="${escapeHtml(userName)}" />` : `<span>${initials}</span>`}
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

