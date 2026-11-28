// Queue / Up Next Bottom Sheet Component for MUSE Mobile (Desktop Queue Parity + Ceramic Sheet UI)
import { Icons } from './icons.js';
import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import { Storage } from '../services/storage.js';
import { bindSwipePlayNext, emitToast, escapeHtml, showAddToPlaylistModal, showSaveQueueModal } from '../utils/uiHelpers.js';

function formatQueueDuration(sec) {
  const total = Number(sec);
  if (!total || isNaN(total) || total <= 0) return '';
  const m = Math.floor(total / 60);
  const s = Math.floor(total % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/**
 * Contextual Action Sheet for a track inside the Playing Queue
 * Supports Move to Play Next, Play Now, Add to Playlist, Save/Unlike, and Remove from Queue
 */
function showQueueItemActionSheet(track, realIdx, { isNowPlaying = false, isHistory = false, audioEngine, onPlayTrack } = {}) {
  if (!track) return;
  const existing = document.getElementById('muse-queue-item-sheet');
  if (existing) existing.remove();

  const isLiked = Storage.isSongLiked(track);
  const sheet = document.createElement('div');
  sheet.id = 'muse-queue-item-sheet';
  sheet.className = 'auth-modal-sheet track-action-backdrop';
  sheet.style.zIndex = '1150';

  sheet.innerHTML = `
    <div class="auth-modal-card track-action-sheet-card is-loading-phase" id="queue-item-action-card">
      <div class="sheet-drag-handle"></div>

      <div class="track-action-loading-wrap">
        <div class="ceramic-spinner" style="width: 26px; height: 26px; border-width: 2.5px;"></div>
        <span>Loading queue actions...</span>
      </div>

      <div class="track-action-content-wrap">
        <div style="display: flex; align-items: center; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--border-subtle);">
          <img src="${getTrackArtworkUrl(track)}" alt="${escapeHtml(track.title || '')}" style="width: 46px; height: 46px; border-radius: 10px; object-fit: cover; flex-shrink: 0;" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
          <div style="flex: 1; min-width: 0;">
            <div style="font-size: 14.5px; font-weight: 800; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(track.title || 'Unknown Track')}</div>
            <div style="font-size: 12px; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(track.artist || 'Unknown Artist')}</div>
          </div>
          <button type="button" class="btn-circle-nav" id="btn-close-q-item-sheet" title="Close">
            ${Icons.close(18)}
          </button>
        </div>

        ${!isNowPlaying ? `
          <button type="button" class="track-action-menu-item" id="q-action-play-now">
            ${Icons.play(17)}
            <span>Play Now</span>
          </button>
          <button type="button" class="track-action-menu-item" id="q-action-move-next">
            ${Icons.playNext(18)}
            <span>Move to Play Next</span>
          </button>
        ` : `
          <button type="button" class="track-action-menu-item" id="q-action-restart">
            ${Icons.skipBack(17)}
            <span>Restart Track</span>
          </button>
        `}

        <button type="button" class="track-action-menu-item" id="q-action-save-pl">
          ${Icons.plus(18)}
          <span>Add to Playlist</span>
        </button>

        <button type="button" class="track-action-menu-item" id="q-action-like">
          ${Icons.heart(18, isLiked)}
          <span>${isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}</span>
        </button>

        ${!isNowPlaying ? `
          <button type="button" class="track-action-menu-item is-danger" id="q-action-remove">
            ${Icons.trash(17)}
            <span>Remove from Queue</span>
          </button>
        ` : ''}
      </div>
    </div>
  `;

  let revealTimer = null;
  const close = () => {
    clearTimeout(revealTimer);
    sheet.classList.remove('open');
    setTimeout(() => sheet.remove(), 380);
  };

  sheet.querySelector('#btn-close-q-item-sheet')?.addEventListener('click', close);
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) close();
  });

  sheet.querySelector('#q-action-play-now')?.addEventListener('click', () => {
    if (isHistory && typeof audioEngine.playFromQueueHistory === 'function') {
      audioEngine.playFromQueueHistory(realIdx, true);
    } else {
      audioEngine.playTrackAtIndex(realIdx, true);
    }
    if (onPlayTrack) onPlayTrack(track);
    close();
  });

  sheet.querySelector('#q-action-restart')?.addEventListener('click', () => {
    audioEngine.seek(0);
    audioEngine.play();
    close();
  });

  sheet.querySelector('#q-action-move-next')?.addEventListener('click', () => {
    audioEngine.moveQueueTrackToPlayNext(realIdx);
    close();
  });

  sheet.querySelector('#q-action-save-pl')?.addEventListener('click', () => {
    close();
    setTimeout(() => showAddToPlaylistModal(track), 200);
  });

  sheet.querySelector('#q-action-like')?.addEventListener('click', async () => {
    await Storage.toggleLikeSong(track);
    close();
  });

  sheet.querySelector('#q-action-remove')?.addEventListener('click', () => {
    audioEngine.removeFromQueue(realIdx);
    emitToast('Removed from queue');
    close();
  });

  document.body.appendChild(sheet);
  void sheet.offsetWidth;
  requestAnimationFrame(() => sheet.classList.add('open'));

  revealTimer = setTimeout(() => {
    const card = sheet.querySelector('#queue-item-action-card');
    if (card) {
      card.classList.remove('is-loading-phase');
      card.classList.add('is-ready-phase');
    }
  }, 360);
}

export function renderQueueModal(container, { audioEngine, onSelectTrack }) {
  let isOpen = false;
  let isLoadingSkeleton = false;
  let showPlayedHistory = false;
  let skeletonTimer = null;
  let reshuffleFeedbackTimer = null;

  container.innerHTML = `
    <div class="queue-sheet-overlay" id="queue-sheet-overlay">
      <div class="queue-sheet-modal" id="queue-sheet-modal">
        <div class="queue-sheet-drag-zone" id="queue-sheet-drag-zone">
          <div class="queue-grab-bar"></div>
          <div class="queue-header">
            <div class="queue-header-left">
              <div class="queue-title-row">
                <h2 class="queue-title" id="queue-sheet-title">Playing Queue</h2>
                <button type="button" class="btn-queue-save-icon" id="btn-queue-save" title="Save full queue to playlist">
                  ${Icons.listPlus(19)}
                </button>
              </div>
              <span class="queue-count" id="queue-count">0 songs</span>
            </div>
            <div class="queue-header-actions">
              <button type="button" class="btn-queue-history-toggle" id="btn-queue-history" title="Played earlier">
                <span class="queue-hist-icon queue-hist-clock">${Icons.history(18)}</span>
                <span class="queue-hist-icon queue-hist-close">${Icons.close(18)}</span>
              </button>
            </div>
          </div>
        </div>

        <div class="queue-body" id="queue-body"></div>

        <!-- Floating Bottom Reshuffle Pill -->
        <div class="queue-floating-reshuffle-wrap" id="queue-floating-reshuffle-wrap">
          <button type="button" class="btn-queue-floating-reshuffle" id="btn-queue-reshuffle" title="Shuffle upcoming tracks">
            <span class="reshuffle-icon-el">${Icons.shuffle(15)}</span>
            <span class="reshuffle-label-el" id="queue-reshuffle-label">Reshuffle</span>
          </button>
        </div>
      </div>
    </div>
  `;

  const overlay = container.querySelector('#queue-sheet-overlay');
  const sheetModal = container.querySelector('#queue-sheet-modal');
  const dragZone = container.querySelector('#queue-sheet-drag-zone');
  const queueBody = container.querySelector('#queue-body');
  const titleEl = container.querySelector('#queue-sheet-title');
  const countEl = container.querySelector('#queue-count');
  const saveBtn = container.querySelector('#btn-queue-save');
  const historyBtn = container.querySelector('#btn-queue-history');
  const reshuffleWrap = container.querySelector('#queue-floating-reshuffle-wrap');
  const reshuffleBtn = container.querySelector('#btn-queue-reshuffle');
  const reshuffleLabel = container.querySelector('#queue-reshuffle-label');

  const close = () => {
    isOpen = false;
    clearTimeout(skeletonTimer);
    clearTimeout(reshuffleFeedbackTimer);
    if (sheetModal) {
      sheetModal.style.transform = '';
      sheetModal.style.transition = '';
    }
    overlay?.classList.remove('open');
  };

  const open = () => {
    isOpen = true;
    isLoadingSkeleton = true;
    showPlayedHistory = false;
    resetReshuffleButton();
    renderQueue();
    overlay?.classList.add('open');

    clearTimeout(skeletonTimer);
    skeletonTimer = setTimeout(() => {
      if (!isOpen) return;
      isLoadingSkeleton = false;
      renderQueue();
    }, 340);
  };

  function resetReshuffleButton() {
    clearTimeout(reshuffleFeedbackTimer);
    reshuffleBtn?.classList.remove('is-shuffled');
    if (reshuffleLabel) reshuffleLabel.textContent = 'Reshuffle';
  }

  // Swipe-down gesture on the queue header/grab bar to dismiss cleanly
  let dragStartY = 0;
  let dragDeltaY = 0;
  let isDraggingSheet = false;

  if (dragZone && sheetModal) {
    dragZone.addEventListener('touchstart', (e) => {
      if (e.target.closest('button')) return;
      isDraggingSheet = true;
      dragStartY = e.touches[0].clientY;
      dragDeltaY = 0;
      sheetModal.style.transition = 'none';
    }, { passive: true });

    dragZone.addEventListener('touchmove', (e) => {
      if (!isDraggingSheet) return;
      const dy = e.touches[0].clientY - dragStartY;
      if (dy > 0) {
        dragDeltaY = dy;
        sheetModal.style.transform = `translateY(${dy}px)`;
      } else {
        dragDeltaY = 0;
        sheetModal.style.transform = 'translateY(0)';
      }
    }, { passive: true });

    const endDrag = () => {
      if (!isDraggingSheet) return;
      isDraggingSheet = false;
      sheetModal.style.transition = 'transform 0.36s cubic-bezier(0.22, 1, 0.36, 1)';
      if (dragDeltaY >= 74) {
        sheetModal.style.transform = 'translateY(100%)';
        setTimeout(() => close(), 160);
      } else {
        sheetModal.style.transform = '';
      }
      dragDeltaY = 0;
    };

    dragZone.addEventListener('touchend', endDrag, { passive: true });
    dragZone.addEventListener('touchcancel', endDrag, { passive: true });
  }

  function renderQueueSkeleton() {
    let skeletonRows = '';
    for (let i = 0; i < 6; i++) {
      skeletonRows += `
        <div class="queue-track-row skeleton-row" style="pointer-events: none; opacity: ${1 - i * 0.1};">
          <div class="skeleton-box" style="width: 18px; height: 12px; border-radius: 4px; flex-shrink: 0;"></div>
          <div class="skeleton-box" style="width: 40px; height: 40px; border-radius: 10px; flex-shrink: 0;"></div>
          <div style="flex: 1; display: flex; flex-direction: column; gap: 6px;">
            <div class="skeleton-box" style="width: ${65 - (i % 3) * 12}%; height: 13px; border-radius: 6px;"></div>
            <div class="skeleton-box" style="width: ${42 + (i % 2) * 10}%; height: 10px; border-radius: 5px;"></div>
          </div>
          <div class="skeleton-box" style="width: 32px; height: 12px; border-radius: 4px; flex-shrink: 0;"></div>
        </div>
      `;
    }
    return `
      <div class="queue-section-label">NOW PLAYING</div>
      <div class="queue-track-row now-playing" style="pointer-events: none;">
        <div class="skeleton-box" style="width: 44px; height: 44px; border-radius: 11px; flex-shrink: 0;"></div>
        <div style="flex: 1; display: flex; flex-direction: column; gap: 6px;">
          <div class="skeleton-box" style="width: 58%; height: 14px; border-radius: 6px;"></div>
          <div class="skeleton-box" style="width: 36%; height: 10px; border-radius: 5px;"></div>
        </div>
      </div>
      <div class="queue-section-label" style="margin-top: 12px;">UP NEXT</div>
      ${skeletonRows}
    `;
  }

  function renderTrackRowHtml(track, realIdx, { isNowPlaying = false, isHistory = false, displayNum = '' } = {}) {
    const coverSrc = getTrackArtworkUrl(track);
    const durStr = formatQueueDuration(track.duration) || track.durationFormatted || '';
    const isPlayingState = Boolean(audioEngine.isPlaying);
    const artistSub = durStr
      ? `${escapeHtml(track.artist || 'Artist')} · ${escapeHtml(durStr)}`
      : escapeHtml(track.artist || 'Artist');

    return `
      <div class="queue-track-row ${isNowPlaying ? 'now-playing' : ''} ${isHistory ? 'is-history-row' : ''}" data-queue-idx="${realIdx}" data-is-history="${isHistory ? '1' : '0'}">
        ${isNowPlaying ? `
          <div class="queue-thumb-wrap queue-thumb-active">
            <img src="${coverSrc}" alt="${escapeHtml(track.title || '')}" class="queue-thumb" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
          </div>
          <div class="queue-track-info">
            <span class="queue-track-title">${escapeHtml(track.title || 'Unknown Track')}</span>
            <span class="queue-track-artist">${artistSub}</span>
          </div>
          <div class="queue-now-playing-bars ${isPlayingState ? '' : 'paused'}" title="${isPlayingState ? 'Playing' : 'Paused'}">
            <span></span><span></span><span></span>
          </div>
          <button type="button" class="btn-queue-action-icon btn-queue-more" data-more-idx="${realIdx}" title="Track options">
            ${Icons.moreVertical(17)}
          </button>
        ` : `
          <span class="queue-item-num">${displayNum}</span>
          <img src="${coverSrc}" alt="${escapeHtml(track.title || '')}" class="queue-thumb" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
          <div class="queue-track-info">
            <span class="queue-track-title">${escapeHtml(track.title || 'Unknown Track')}</span>
            <span class="queue-track-artist">${artistSub}</span>
          </div>
          <button type="button" class="btn-queue-action-icon btn-queue-more" data-more-idx="${realIdx}" title="More actions">
            ${Icons.moreVertical(17)}
          </button>
        `}
      </div>
    `;
  }

  function renderQueue() {
    if (!queueBody) return;

    const queue = Array.isArray(audioEngine.queue) ? audioEngine.queue : [];
    const curIdx = typeof audioEngine.queueIndex === 'number' ? audioEngine.queueIndex : 0;
    const activeTrack = queue[curIdx] || audioEngine.currentTrack;
    const upNext = queue.slice(curIdx + 1);
    const playedEarlier = curIdx > 0 ? queue.slice(0, curIdx) : [];
    const isDeviceMode = audioEngine.activeSource === 'device';

    if (historyBtn) {
      historyBtn.classList.toggle('is-open', showPlayedHistory);
      historyBtn.title = showPlayedHistory ? 'Close played earlier' : `Played earlier (${playedEarlier.length})`;
    }
    if (saveBtn) {
      saveBtn.disabled = queue.length === 0;
      saveBtn.style.opacity = queue.length === 0 ? '0.35' : '1';
      saveBtn.style.display = showPlayedHistory ? 'none' : 'inline-flex';
    }
    if (titleEl) {
      titleEl.textContent = showPlayedHistory ? 'Played Earlier' : 'Playing Queue';
    }
    if (reshuffleWrap) {
      reshuffleWrap.style.display = (!showPlayedHistory && !isLoadingSkeleton && upNext.length > 1) ? 'flex' : 'none';
    }

    if (isLoadingSkeleton) {
      countEl.textContent = queue.length > 0
        ? `${queue.length} ${queue.length === 1 ? 'track' : 'tracks'}`
        : 'Loading...';
      queueBody.innerHTML = renderQueueSkeleton();
      return;
    }

    if (queue.length === 0) {
      countEl.textContent = '0 tracks';
      queueBody.innerHTML = `
        <div class="queue-empty-state">
          <div class="queue-empty-icon-circle">${Icons.queue(24)}</div>
          <p class="queue-empty-title">Your queue is empty</p>
          <span class="queue-empty-sub">Tap any song, album, or playlist to build an automatic queue.</span>
        </div>
      `;
      return;
    }

    // --- HISTORY VIEW (Played Earlier toggled by top-right History/X icon) ---
    if (showPlayedHistory) {
      countEl.textContent = `${playedEarlier.length} previously played ${playedEarlier.length === 1 ? 'track' : 'tracks'}`;
      if (playedEarlier.length === 0) {
        queueBody.innerHTML = `
          <div class="queue-empty-state">
            <div class="queue-empty-icon-circle">${Icons.history(24)}</div>
            <p class="queue-empty-title">No played tracks yet</p>
            <span class="queue-empty-sub">Tracks you have already listened to in this session will appear here.</span>
          </div>
        `;
        return;
      }

      let histHtml = '';
      if (activeTrack) {
        histHtml += `<div class="queue-section-label">CURRENTLY PLAYING</div>`;
        histHtml += renderTrackRowHtml(activeTrack, curIdx, { isNowPlaying: true });
      }
      histHtml += `<div class="queue-section-label" style="margin-top: 10px;">PLAYED EARLIER (${playedEarlier.length})</div>`;
      // Most recently played shown first for instant replay convenience
      for (let i = playedEarlier.length - 1; i >= 0; i--) {
        histHtml += renderTrackRowHtml(playedEarlier[i], i, {
          isNowPlaying: false,
          isHistory: true,
          displayNum: String(playedEarlier.length - i)
        });
      }
      queueBody.innerHTML = histHtml;
      attachBodyEvents(curIdx);
      return;
    }

    // --- MAIN QUEUE VIEW (Now Playing + Up Next) ---
    countEl.textContent = `${queue.length} ${queue.length === 1 ? 'track' : 'tracks'} · ${upNext.length} up next`;

    let html = '';
    if (activeTrack) {
      html += `<div class="queue-section-label">NOW PLAYING</div>`;
      html += renderTrackRowHtml(activeTrack, curIdx, { isNowPlaying: true });
    }

    html += `
      <div class="queue-section-header-row">
        <span class="queue-section-label">UP NEXT (${upNext.length})</span>
        ${audioEngine.isReplenishingQueue ? `<span class="queue-refill-tag">Adding radio tracks...</span>` : ''}
      </div>
    `;

    if (upNext.length === 0) {
      html += `
        <div class="queue-end-banner">
          <span>${isDeviceMode ? 'End of local tracks queue' : 'More radio tracks will keep playing automatically'}</span>
        </div>
      `;
    } else {
      upNext.forEach((t, offset) => {
        const realIdx = curIdx + 1 + offset;
        html += renderTrackRowHtml(t, realIdx, {
          isNowPlaying: false,
          displayNum: offset === 0 ? 'Next' : String(offset + 1)
        });
      });
    }

    queueBody.innerHTML = html;
    attachBodyEvents(curIdx);
  }

  function attachBodyEvents(curIdx) {
    queueBody.querySelectorAll('.queue-track-row').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.btn-queue-more')) return;
        const idx = parseInt(row.dataset.queueIdx, 10);
        const isHist = row.dataset.isHistory === '1';
        if (isNaN(idx)) return;

        if (isHist && typeof audioEngine.playFromQueueHistory === 'function') {
          audioEngine.playFromQueueHistory(idx, true);
          emitToast(`Playing "${audioEngine.currentTrack?.title || 'track'}"`);
        } else {
          audioEngine.playTrackAtIndex(idx, true);
          if (idx === curIdx) {
            emitToast('Restarted track');
          } else if (onSelectTrack && audioEngine.queue[idx]) {
            onSelectTrack(audioEngine.queue[idx]);
          }
        }
      });
    });

    queueBody.querySelectorAll('.btn-queue-more').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.moreIdx, 10);
        const track = audioEngine.queue[idx];
        if (!track) return;
        showQueueItemActionSheet(track, idx, {
          isNowPlaying: idx === curIdx,
          isHistory: idx < curIdx,
          audioEngine,
          onPlayTrack: onSelectTrack
        });
      });
    });

    // Swipe right on any non-playing queue or history track to queue it into Play Next!
    bindSwipePlayNext(
      queueBody,
      '.queue-track-row:not(.now-playing)',
      (row) => parseInt(row.dataset.queueIdx, 10),
      { audioEngine, isQueue: true }
    );
  }

  overlay?.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  historyBtn?.addEventListener('click', () => {
    if (isLoadingSkeleton) return;
    showPlayedHistory = !showPlayedHistory;
    renderQueue();
  });

  saveBtn?.addEventListener('click', () => {
    if (!audioEngine.queue || audioEngine.queue.length === 0) {
      emitToast('Queue is empty', false);
      return;
    }
    showSaveQueueModal(audioEngine.queue);
  });

  reshuffleBtn?.addEventListener('click', () => {
    if (!audioEngine.queue || audioEngine.queue.length <= 1) return;
    const didShuffle = typeof audioEngine.reshuffleUpcoming === 'function'
      ? audioEngine.reshuffleUpcoming()
      : audioEngine.toggleShuffle();
    if (!didShuffle) return;

    clearTimeout(reshuffleFeedbackTimer);
    reshuffleBtn.classList.add('is-shuffled');
    if (reshuffleLabel) reshuffleLabel.textContent = 'Shuffled';
    reshuffleFeedbackTimer = setTimeout(() => {
      reshuffleBtn?.classList.remove('is-shuffled');
      if (reshuffleLabel) reshuffleLabel.textContent = 'Reshuffle';
    }, 2800);
  });

  audioEngine.subscribe('queueChange', () => {
    if (isOpen && !isLoadingSkeleton) renderQueue();
  });
  audioEngine.subscribe('trackChange', () => {
    if (isOpen && !isLoadingSkeleton) renderQueue();
  });
  audioEngine.subscribe('playStateChange', () => {
    if (isOpen && !isLoadingSkeleton) renderQueue();
  });

  return {
    open,
    close,
    isOpen: () => isOpen,
    isHistoryOpen: () => isOpen && showPlayedHistory,
    closeHistory: () => {
      if (isOpen && showPlayedHistory) {
        showPlayedHistory = false;
        renderQueue();
        return true;
      }
      return false;
    }
  };
}
