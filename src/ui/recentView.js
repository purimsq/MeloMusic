// Dedicated Full-Page Recently Played View (34-Track FIFO History Synced to Cloud)
import { Icons } from './icons.js';
import { Storage } from '../services/storage.js';
import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import { showTrackActionMenu, emitToast, bindSwipePlayNext } from '../utils/uiHelpers.js';

export function renderRecentView(container, { audioEngine, onBack, onOpenPlayer }) {
  if (typeof container._cleanupRecent === 'function') {
    container._cleanupRecent();
  }

  let confirmClear = false;
  let confirmTimer = null;
  let isClearingHistory = false;

  function formatTime(sec) {
    if (!sec || isNaN(sec)) return '3:20';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function escapeAttr(str) {
    return String(str || '').replace(/"/g, '&quot;');
  }

  function renderHtml() {
    const recentTracks = Storage.getRecentHistory();
    const currentId = audioEngine?.currentTrack?.id;
    const isPlaying = audioEngine?.isPlaying;
    const heroArt = recentTracks[0] ? getTrackArtworkUrl(recentTracks[0]) : DEFAULT_FALLBACK_COVER;

    container.innerHTML = `
      <div class="view view-recent active" id="view-recent">
        <div class="page-top-bar ambient-top-bar">
          <button type="button" class="btn-circle-nav" id="btn-recent-back" title="Go Back">
            ${Icons.chevronLeft(20)}
          </button>
          <span class="page-top-title">Recently Played</span>
          <div style="width: 38px;"></div>
        </div>

        <div class="page-scroll-body page-ambient-scroll">
          <!-- Subtle Sage Ambient Hero Wash fading into #EBEBE9 -->
          <section class="ambient-hero-band ambient-recent">
            <div class="recent-hero-row">
              <div class="recent-hero-art-stack">
                <img src="${heroArt}" alt="Recent Art" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
              </div>
              <div class="recent-hero-meta">
                <span class="section-eyebrow-txt" style="color: #2f5e3b;">Listening History</span>
                <h1 class="ambient-hero-title">Recently Played</h1>
                <p class="ambient-hero-sub">
                  ${recentTracks.length} of 34 FIFO tracks • Synced across devices
                </p>
              </div>
            </div>

            <div class="ambient-actions-row">
              <button type="button" class="btn-black-pill" id="btn-recent-play-all" ${recentTracks.length === 0 ? 'disabled' : ''}>
                ${Icons.play(15)}
                <span>Play All</span>
              </button>
              <button type="button" class="btn-ceramic-pill" id="btn-recent-shuffle" ${recentTracks.length === 0 ? 'disabled' : ''}>
                ${Icons.shuffle(15)}
                <span>Shuffle</span>
              </button>
              ${recentTracks.length > 0 ? `
                <button type="button" class="btn-ceramic-pill ${confirmClear ? 'danger-confirm' : ''}" id="btn-clear-recent-all" title="Clear History" ${isClearingHistory ? 'disabled' : ''}>
                  ${isClearingHistory ? `<div class="melo-mini-spinner"></div><span>Clearing...</span>` : `${Icons.trash(14)}<span>${confirmClear ? 'Confirm Clear?' : 'Clear'}</span>`}
                </button>
              ` : ''}
            </div>
          </section>

          <div class="flat-track-list page-list-inset" id="recent-full-list">
            ${recentTracks.length === 0 ? `
              <div class="flat-empty-state">
                <div class="flat-empty-icon">${Icons.music(28)}</div>
                <p class="flat-empty-title">Your listening trail starts here</p>
                <span class="flat-empty-sub">Every song you play on MUSE is kept in a 34-track history synced to your account.</span>
              </div>
            ` : recentTracks.map((t, idx) => {
              const isCurrent = currentId === t.id;
              const isLiked = Storage.isSongLiked(t.id);
              const isDevice = t.source === 'device' || t.isDeviceTrack;
              return `
                <div class="flat-track-row ${isCurrent ? 'playing' : ''}" data-recent-idx="${idx}">
                  <span class="flat-row-num">
                    ${isCurrent && isPlaying ? `
                      <div class="mini-eq-bars"><span></span><span></span><span></span></div>
                    ` : (idx + 1)}
                  </span>
                  <img class="flat-row-thumb" src="${getTrackArtworkUrl(t)}" alt="${escapeAttr(t.title)}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
                  <div class="flat-row-info">
                    <span class="flat-row-title ${isCurrent ? 'active' : ''}">${t.title}</span>
                    <span class="flat-row-sub">
                      ${t.artist}${t.album ? ` • ${t.album}` : ''}
                      ${isDevice ? `<span class="inline-device-tag">DEVICE</span>` : ''}
                    </span>
                  </div>
                  <div class="flat-row-trailing">
                    <button type="button" class="btn-row-heart ${isLiked ? 'liked' : ''}" data-recent-like="${idx}" title="Save to Liked">
                      ${Icons.heart(16, isLiked)}
                    </button>
                    <span class="flat-row-dur">${formatTime(t.duration)}</span>
                    <button type="button" class="btn-flat-more btn-recent-more" data-recent-idx="${idx}" title="Options">
                      ${Icons.moreVertical(16)}
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;

    bindEvents();
  }

  function playListAt(index, shuffle = false) {
    const list = Storage.getRecentHistory();
    if (!list[index]) return;
    const selected = list[index];
    const isDev = selected.source === 'device' || selected.isDeviceTrack;
    const targetSource = isDev ? 'device' : 'youtube';
    const queue = list.filter(t => (t.source === 'device' || t.isDeviceTrack) === isDev);
    const startIdx = Math.max(0, queue.findIndex(t => t.id === selected.id));
    if (audioEngine.sourceStates?.[targetSource]) {
      audioEngine.sourceStates[targetSource].isShuffle = shuffle;
    }
    audioEngine.setQueue(queue.length > 0 ? queue : [selected], startIdx, true, targetSource);
    if (onOpenPlayer) onOpenPlayer();
  }

  function bindEvents() {
    container.querySelector('#btn-recent-back')?.addEventListener('click', () => {
      if (onBack) onBack();
    });

    container.querySelector('#btn-recent-play-all')?.addEventListener('click', () => {
      playListAt(0, false);
    });

    container.querySelector('#btn-recent-shuffle')?.addEventListener('click', () => {
      const list = Storage.getRecentHistory();
      if (list.length === 0) return;
      const randIdx = Math.floor(Math.random() * list.length);
      playListAt(randIdx, true);
    });

    container.querySelector('#btn-clear-recent-all')?.addEventListener('click', () => {
      if (isClearingHistory) return;
      if (!confirmClear) {
        confirmClear = true;
        clearTimeout(confirmTimer);
        confirmTimer = setTimeout(() => {
          confirmClear = false;
          if (container.querySelector('#view-recent')) renderHtml();
        }, 3500);
        renderHtml();
        return;
      }
      clearTimeout(confirmTimer);
      confirmClear = false;
      isClearingHistory = true;
      renderHtml();
      setTimeout(() => {
        isClearingHistory = false;
        Storage.clearRecentHistory();
        renderHtml();
        emitToast('Listening history cleared');
      }, 320);
    });

    container.querySelectorAll('#recent-full-list .flat-track-row').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.btn-flat-more') || e.target.closest('.btn-row-heart')) return;
        const idx = parseInt(row.dataset.recentIdx, 10);
        if (!isNaN(idx)) playListAt(idx, false);
      });
    });

    container.querySelectorAll('[data-recent-like]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.recentLike, 10);
        const list = Storage.getRecentHistory();
        const track = list[idx];
        if (!track) return;
        const liked = await Storage.toggleLikeSong(track);
        btn.classList.toggle('liked', liked);
        btn.innerHTML = Icons.heart(16, liked);
      });
    });

    container.querySelectorAll('.btn-recent-more').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.recentIdx, 10);
        const list = Storage.getRecentHistory();
        if (list[idx]) showTrackActionMenu(list[idx], { audioEngine });
      });
    });

    const recentListEl = container.querySelector('#recent-full-list');
    if (recentListEl) {
      bindSwipePlayNext(
        recentListEl,
        '.flat-track-row',
        (row) => {
          const idx = parseInt(row.dataset.recentIdx, 10);
          return Storage.getRecentHistory()[idx];
        },
        { audioEngine }
      );
    }
  }

  const onRecentChanged = () => {
    if (container.querySelector('#view-recent')) renderHtml();
  };
  const onLikedChanged = () => {
    if (container.querySelector('#view-recent')) renderHtml();
  };
  const unsubTrack = audioEngine?.subscribe('trackChange', () => {
    if (container.querySelector('#view-recent')) renderHtml();
  });
  const unsubPlay = audioEngine?.subscribe('playStateChange', () => {
    if (container.querySelector('#view-recent')) renderHtml();
  });

  window.addEventListener('melo-recent-changed', onRecentChanged);
  window.addEventListener('melo-liked-changed', onLikedChanged);
  container._cleanupRecent = () => {
    clearTimeout(confirmTimer);
    window.removeEventListener('melo-recent-changed', onRecentChanged);
    window.removeEventListener('melo-liked-changed', onLikedChanged);
    if (typeof unsubTrack === 'function') unsubTrack();
    if (typeof unsubPlay === 'function') unsubPlay();
  };

  renderHtml();
}
