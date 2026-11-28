// View 7: Ceramic Wave Lyrics Studio with Playlist-Style Cover Scroll-Collapse & Live Synced Seeking
import { Icons } from './icons.js';
import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import { extractCoverWavePalette } from '../utils/coverPalette.js';

export function renderLyricsModal(container, { audioEngine, onClose }) {
  const currentTrack = audioEngine.currentTrack;

  container.innerHTML = `
    <div class="lyrics-yt-view ${audioEngine.isPlaying ? 'is-playing-waves' : ''}" id="lyrics-yt-view" style="--wave-c1: #4F8EF7; --wave-c2: #9B6DF3;">
      <!-- Dynamic Cover-Adaptive Wave Backdrop (Matches Player Vibe) -->
      <div class="ytm-dynamic-wave-bg" aria-hidden="true">
        <div class="ytm-aura-orb ytm-aura-orb-1"></div>
        <div class="ytm-aura-orb ytm-aura-orb-2"></div>
        <svg class="ytm-wave-svg" viewBox="0 0 1440 420" preserveAspectRatio="none">
          <defs>
            <linearGradient id="lyricsWaveGrad1" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" style="stop-color: var(--wave-c1); stop-opacity: 0.24;" />
              <stop offset="50%" style="stop-color: var(--wave-c2); stop-opacity: 0.18;" />
              <stop offset="100%" style="stop-color: var(--wave-c1); stop-opacity: 0.24;" />
            </linearGradient>
            <linearGradient id="lyricsWaveGrad2" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" style="stop-color: var(--wave-c2); stop-opacity: 0.18;" />
              <stop offset="50%" style="stop-color: var(--wave-c1); stop-opacity: 0.22;" />
              <stop offset="100%" style="stop-color: var(--wave-c2); stop-opacity: 0.18;" />
            </linearGradient>
          </defs>
          <path class="ytm-wave-path ytm-wave-path-1" fill="url(#lyricsWaveGrad1)" d="M0,180 C180,100 360,260 540,180 C720,100 900,260 1080,180 C1260,100 1350,220 1440,180 L1440,420 L0,420 Z"></path>
          <path class="ytm-wave-path ytm-wave-path-2" fill="url(#lyricsWaveGrad2)" d="M0,240 C200,310 400,160 600,235 C800,310 1000,160 1200,235 C1320,275 1380,210 1440,240 L1440,420 L0,420 Z"></path>
        </svg>
      </div>

      <!-- Sticky Floating Overlay Top Bar (Reveals Shrunken Cover Corner on Scroll) -->
      <div class="lyrics-overlay-topbar" id="lyrics-overlay-topbar">
        <div class="lyrics-sheet-grabber" aria-hidden="true"></div>

        <div class="lyrics-sticky-corner" id="lyrics-sticky-corner">
          <img
            class="lyrics-sticky-thumb"
            id="yt-mini-thumb"
            src="${currentTrack ? getTrackArtworkUrl(currentTrack) : DEFAULT_FALLBACK_COVER}"
            onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'"
            alt="Track Cover"
          />
          <div class="lyrics-sticky-meta">
            <span class="lyrics-sticky-title" id="yt-mini-title">${currentTrack ? escapeText(currentTrack.title) : 'Track Title'}</span>
            <span class="lyrics-sticky-artist" id="yt-mini-artist">${currentTrack ? escapeText(currentTrack.artist) : 'Artist'}</span>
          </div>
        </div>

        <div class="lyrics-topbar-right">
          <button type="button" class="btn-circle-nav ytm-top-glass-btn" id="btn-yt-mini-play" title="Play / Pause">
            ${audioEngine.isPlaying ? Icons.pause(17) : Icons.play(17)}
          </button>
        </div>
      </div>

      <!-- Main Unified Scroll Container (Hero Cover Shrinks to Top-Left Corner on Scroll) -->
      <div class="lyrics-yt-scroll" id="yt-lyrics-lines-container">
        <div class="lyrics-hero-showcase" id="lyrics-hero-showcase">
          <div class="lyrics-hero-art-stage" id="lyrics-hero-art-stage">
            <div class="lyrics-hero-art-aura"></div>
            <div class="lyrics-hero-art-box">
              <img
                id="lyrics-hero-cover"
                src="${currentTrack ? getTrackArtworkUrl(currentTrack) : DEFAULT_FALLBACK_COVER}"
                onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'"
                alt="Track Artwork"
              />
            </div>
          </div>

          <div class="lyrics-hero-meta" id="lyrics-hero-meta">
            <h2 class="lyrics-hero-title" id="lyrics-hero-title">${currentTrack ? escapeText(currentTrack.title) : 'Now Playing'}</h2>
            <p class="lyrics-hero-artist" id="lyrics-hero-artist">${currentTrack ? escapeText(currentTrack.artist) : 'MUSE'}</p>
          </div>
        </div>

        <div class="lyrics-lines-body" id="lyrics-lines-body">
          <!-- Synced or plain lines rendered here -->
        </div>
      </div>

      <!-- Floating Bottom-Right Lyrics Timing Pill -->
      <div class="lyrics-floating-sync-wrap" id="lyrics-quick-sync-bar" style="display: none;">
        <div class="lyrics-floating-timing-pill" id="lyrics-floating-timing-pill" role="group" aria-label="Lyrics timing offset">
          <button type="button" class="btn-lyrics-nudge" id="btn-yt-sub" title="Tap or hold to shift lyrics later (-0.5s)">-0.5s</button>
          <button type="button" class="btn-lyrics-offset-val" id="btn-yt-reset" title="Tap to reset offset or center current lyric">
            <span id="yt-offset-val">0.0s</span>
          </button>
          <button type="button" class="btn-lyrics-nudge" id="btn-yt-add" title="Tap or hold to shift lyrics earlier (+0.5s)">+0.5s</button>
        </div>
      </div>
    </div>
  `;

  const view = container.querySelector('#lyrics-yt-view');
  const scrollContainer = container.querySelector('#yt-lyrics-lines-container');
  const linesBody = container.querySelector('#lyrics-lines-body');
  const overlayTopBar = container.querySelector('#lyrics-overlay-topbar');
  const stickyCorner = container.querySelector('#lyrics-sticky-corner');
  const heroArtStage = container.querySelector('#lyrics-hero-art-stage');
  const heroMeta = container.querySelector('#lyrics-hero-meta');

  const miniThumb = container.querySelector('#yt-mini-thumb');
  const heroCover = container.querySelector('#lyrics-hero-cover');
  const miniTitle = container.querySelector('#yt-mini-title');
  const miniArtist = container.querySelector('#yt-mini-artist');
  const heroTitle = container.querySelector('#lyrics-hero-title');
  const heroArtist = container.querySelector('#lyrics-hero-artist');

  const miniPlayBtn = container.querySelector('#btn-yt-mini-play');
  const timingPill = container.querySelector('#lyrics-floating-timing-pill');
  const offsetVal = container.querySelector('#yt-offset-val');
  const resetBtn = container.querySelector('#btn-yt-reset');
  const subBtn = container.querySelector('#btn-yt-sub');
  const addBtn = container.querySelector('#btn-yt-add');
  const syncBar = container.querySelector('#lyrics-quick-sync-bar');

  let userScrolled = false;
  let userScrollTimer = null;
  let pillFlashTimer = null;
  let lastActiveIdx = -1;
  let collapseRafId = null;

  function updateOffsetUI() {
    const off = Number(audioEngine.lyricsEngine.offset) || 0;
    const isAdjusted = Math.abs(off) >= 0.05;
    if (offsetVal) {
      offsetVal.textContent = isAdjusted ? `${off > 0 ? '+' : ''}${off.toFixed(1)}s` : '0.0s';
    }
    resetBtn?.classList.toggle('has-offset', isAdjusted);
  }

  function clearUserScrolled() {
    clearTimeout(userScrollTimer);
    userScrolled = false;
  }

  function markUserScrolled() {
    userScrolled = true;
    clearTimeout(userScrollTimer);
    userScrollTimer = setTimeout(() => {
      userScrolled = false;
    }, 4500);
  }

  // Smart Swipe-Down-to-Collapse Gesture with Velocity & Height Threshold + Bounce-Back
  let dragStartY = 0;
  let dragStartX = 0;
  let dragLastY = 0;
  let dragLastTime = 0;
  let dragVelocityY = 0;
  let isPullDragging = false;
  let dragFromTopBar = false;
  let dragDeltaY = 0;

  const getTouchXY = (e) => {
    const pt = e.touches?.[0] || e.changedTouches?.[0] || e;
    return { x: pt.clientX, y: pt.clientY };
  };

  const resetLyricsSheetTransform = (withBounce = false) => {
    if (!view) return;
    if (withBounce) {
      view.style.transition = 'transform 0.34s cubic-bezier(0.22, 1.15, 0.36, 1)';
      view.style.transform = 'translate3d(0, 0, 0)';
      setTimeout(() => {
        if (view && !isPullDragging) {
          view.style.transition = '';
          view.style.transform = '';
        }
      }, 360);
    } else {
      view.style.transition = '';
      view.style.transform = '';
    }
  };

  const onDragStart = (e, fromTopBar = false) => {
    if (e.target.closest('button') || e.target.closest('.lyric-yt-line') || e.target.closest('#lyrics-quick-sync-bar')) return;
    const { x, y } = getTouchXY(e);
    dragStartY = y;
    dragStartX = x;
    dragLastY = y;
    dragLastTime = Date.now();
    dragVelocityY = 0;
    dragDeltaY = 0;
    isPullDragging = true;
    dragFromTopBar = fromTopBar;
  };

  const onDragMove = (e) => {
    if (!isPullDragging) return;
    const { x, y } = getTouchXY(e);
    const dy = y - dragStartY;
    const dx = x - dragStartX;

    if (!dragFromTopBar && scrollContainer.scrollTop > 4) {
      isPullDragging = false;
      return;
    }

    if (dy <= 6 || (!dragFromTopBar && Math.abs(dx) > Math.abs(dy))) {
      if (dragDeltaY === 0) return;
    }

    if (dy > 0) {
      if (e.cancelable) e.preventDefault();
      const now = Date.now();
      const dt = Math.max(8, now - dragLastTime);
      dragVelocityY = (y - dragLastY) / dt;
      dragLastY = y;
      dragLastTime = now;
      dragDeltaY = dy;
      view.style.transition = 'none';
      view.style.transform = `translate3d(0, ${Math.max(0, dy).toFixed(1)}px, 0)`;
    }
  };

  const onDragEnd = () => {
    if (!isPullDragging) return;
    isPullDragging = false;
    if (dragDeltaY <= 0) {
      resetLyricsSheetTransform(false);
      return;
    }

    const viewHeight = view?.clientHeight || window.innerHeight || 720;
    const shouldCollapse = dragDeltaY > viewHeight * 0.22 || (dragDeltaY > 44 && dragVelocityY > 0.45);
    dragDeltaY = 0;

    if (shouldCollapse) {
      resetLyricsSheetTransform(false);
      view.classList.remove('open');
      if (onClose) onClose();
    } else {
      resetLyricsSheetTransform(true);
    }
  };

  overlayTopBar?.addEventListener('touchstart', (e) => onDragStart(e, true), { passive: true });
  overlayTopBar?.addEventListener('mousedown', (e) => onDragStart(e, true));
  scrollContainer?.addEventListener('touchstart', (e) => onDragStart(e, false), { passive: true });
  window.addEventListener('touchmove', onDragMove, { passive: false });
  window.addEventListener('mousemove', onDragMove);
  window.addEventListener('touchend', onDragEnd);
  window.addEventListener('touchcancel', onDragEnd);
  window.addEventListener('mouseup', onDragEnd);

  function escapeText(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  async function applyDynamicWaves(track) {
    if (!view) return;
    const url = track ? getTrackArtworkUrl(track) : DEFAULT_FALLBACK_COVER;
    const seed = `${track?.title || ''}-${track?.artist || ''}`;
    const palette = await extractCoverWavePalette(url, seed);
    view.style.setProperty('--wave-c1', palette.c1);
    view.style.setProperty('--wave-c2', palette.c2);
    view.classList.toggle('is-dark-cover', !!palette.dark);
  }

  function applyScrollCollapse() {
    collapseRafId = null;
    if (!scrollContainer || !overlayTopBar || !stickyCorner || !heroArtStage) return;

    const y = scrollContainer.scrollTop;
    const p = Math.min(1, Math.max(0, y / 160));
    const heroFade = Math.max(0, 1 - p * 1.35);
    const artScale = 1 - p * 0.56;
    const artShiftX = -p * 54;
    const artShiftY = -p * 26;

    heroArtStage.style.transform = `translate3d(${artShiftX}px, ${artShiftY}px, 0) scale(${artScale})`;
    heroArtStage.style.opacity = `${heroFade}`;

    if (heroMeta) {
      heroMeta.style.opacity = `${Math.max(0, 1 - p * 1.6)}`;
      heroMeta.style.transform = `translate3d(0, ${-p * 10}px, 0) scale(${1 - p * 0.06})`;
    }

    const barP = Math.min(1, Math.max(0, (p - 0.32) / 0.52));
    overlayTopBar.style.background = barP > 0.02
      ? `rgba(235, 235, 233, ${(0.9 * barP).toFixed(3)})`
      : 'transparent';
    overlayTopBar.classList.toggle('is-scrolled', barP > 0.45);
    stickyCorner.style.opacity = `${barP}`;
    stickyCorner.style.transform = `translate3d(${(1 - barP) * -10}px, ${(1 - barP) * 8}px, 0) scale(${0.86 + barP * 0.14})`;
    stickyCorner.style.pointerEvents = barP > 0.4 ? 'auto' : 'none';
  }

  scrollContainer.addEventListener('scroll', () => {
    if (collapseRafId !== null) return;
    collapseRafId = requestAnimationFrame(applyScrollCollapse);
  }, { passive: true });

  scrollContainer.addEventListener('touchstart', () => {
    markUserScrolled();
  }, { passive: true });

  scrollContainer.addEventListener('wheel', () => {
    markUserScrolled();
  }, { passive: true });

  function renderLines() {
    const engine = audioEngine.lyricsEngine;
    lastActiveIdx = -1;
    updateOffsetUI();

    if (engine.isLoading) {
      if (syncBar) syncBar.style.display = 'none';
      linesBody.innerHTML = `
        <div class="page-loading-center compact" style="min-height: 220px;">
          <div class="ceramic-spinner"></div>
          <span>Fetching synchronized lyrics...</span>
        </div>
      `;
      return;
    }

    if (engine.type === 'synced' && engine.lines && engine.lines.length > 0) {
      if (syncBar) syncBar.style.display = 'flex';
      linesBody.innerHTML = engine.lines.map((item, idx) => `
        <div class="lyric-yt-line" data-index="${idx}" data-time="${item.time}">
          ${escapeText(item.text)}
        </div>
      `).join('');
      return;
    }

    if (engine.type === 'plain' && engine.plainText) {
      if (syncBar) syncBar.style.display = 'none';
      const paragraphs = engine.plainText.split(/\r?\n/);
      linesBody.innerHTML = paragraphs.map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return '<div style="height: 12px;"></div>';
        return `<div class="lyric-yt-line plain">${escapeText(trimmed)}</div>`;
      }).join('');
      return;
    }

    if (syncBar) syncBar.style.display = 'none';
    linesBody.innerHTML = `
      <div class="flat-empty-state" style="padding: 48px 12px;">
        <div class="flat-empty-icon">${Icons.mic(24)}</div>
        <p class="flat-empty-title">No lyrics found for this track</p>
        <span class="flat-empty-sub">Enjoy the high-fidelity flow on MUSE.</span>
      </div>
    `;
  }

  renderLines();
  applyDynamicWaves(currentTrack);

  function updateActiveLyric(idx, forceScroll = false) {
    if (audioEngine.lyricsEngine.type !== 'synced') return;
    if (idx === lastActiveIdx && !forceScroll) return;
    lastActiveIdx = idx;

    const allLines = linesBody.querySelectorAll('.lyric-yt-line');
    allLines.forEach((el, i) => {
      if (i === idx) {
        el.classList.add('active');
        if (!userScrolled || forceScroll) {
          const targetTop = el.offsetTop - Math.max(120, scrollContainer.clientHeight * 0.42);
          scrollContainer.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
        }
      } else {
        el.classList.remove('active');
      }
    });
  }

  function applyImmediateLyricsSync(flashPill = true) {
    clearUserScrolled();
    updateOffsetUI();
    const curTime = audioEngine.currentTime;
    const activeIdx = audioEngine.lyricsEngine.getActiveIndex(curTime);
    updateActiveLyric(activeIdx, true);
    audioEngine.notify('lyricsUpdate', {
      activeIndex: activeIdx,
      currentTime: curTime
    });
    if (flashPill && timingPill) {
      clearTimeout(pillFlashTimer);
      timingPill.classList.add('is-synced-flash');
      pillFlashTimer = setTimeout(() => {
        timingPill?.classList.remove('is-synced-flash');
      }, 280);
    }
  }

  function bindNudgeHold(btn, deltaSec) {
    if (!btn) return;
    let holdDelayTimer = null;
    let repeatTimer = null;
    let didHoldRepeat = false;

    const step = () => {
      audioEngine.lyricsEngine.adjustOffset(deltaSec);
      applyImmediateLyricsSync(true);
    };

    const stopHold = () => {
      clearTimeout(holdDelayTimer);
      clearInterval(repeatTimer);
      holdDelayTimer = null;
      repeatTimer = null;
    };

    btn.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      didHoldRepeat = false;
      stopHold();
      holdDelayTimer = setTimeout(() => {
        didHoldRepeat = true;
        step();
        repeatTimer = setInterval(step, 140);
      }, 340);
    });

    btn.addEventListener('pointerup', stopHold);
    btn.addEventListener('pointerleave', stopHold);
    btn.addEventListener('pointercancel', stopHold);

    btn.addEventListener('click', (e) => {
      if (didHoldRepeat) {
        didHoldRepeat = false;
        e.preventDefault();
        return;
      }
      step();
    });
  }

  linesBody.addEventListener('click', (e) => {
    const lineEl = e.target.closest('.lyric-yt-line');
    if (!lineEl || !lineEl.dataset.time) return;
    const time = parseFloat(lineEl.dataset.time);
    if (!isNaN(time)) {
      clearUserScrolled();
      const targetAudioTime = Math.max(0, time - (audioEngine.lyricsEngine.offset || 0));
      audioEngine.seek(targetAudioTime);
    }
  });

  miniPlayBtn.addEventListener('click', () => audioEngine.togglePlay());

  bindNudgeHold(subBtn, -0.5);
  bindNudgeHold(addBtn, 0.5);

  resetBtn?.addEventListener('click', () => {
    if (Math.abs(audioEngine.lyricsEngine.offset || 0) >= 0.05) {
      audioEngine.lyricsEngine.resetOffset();
    }
    applyImmediateLyricsSync(true);
  });

  audioEngine.subscribe('trackChange', (track) => {
    if (!track) return;
    const artUrl = getTrackArtworkUrl(track);
    miniTitle.textContent = track.title;
    miniArtist.textContent = track.artist;
    heroTitle.textContent = track.title;
    heroArtist.textContent = track.artist;
    miniThumb.src = artUrl;
    heroCover.src = artUrl;
    clearUserScrolled();
    applyDynamicWaves(track);
    renderLines();
  });

  audioEngine.subscribe('lyricsLoaded', () => {
    renderLines();
    if (view.classList.contains('open')) {
      const activeIdx = audioEngine.lyricsEngine.getActiveIndex(audioEngine.currentTime);
      updateActiveLyric(activeIdx, true);
    }
  });

  audioEngine.subscribe('playStateChange', ({ isPlaying }) => {
    view.classList.toggle('is-playing-waves', !!isPlaying);
    miniPlayBtn.innerHTML = isPlaying ? Icons.pause(17) : Icons.play(17);
  });

  audioEngine.subscribe('lyricsUpdate', ({ activeIndex }) => {
    if (view.classList.contains('open')) {
      updateActiveLyric(activeIndex);
    }
  });

  return {
    open() {
      scrollContainer.scrollTop = 0;
      applyScrollCollapse();
      clearUserScrolled();
      view.classList.add('open');
      applyDynamicWaves(audioEngine.currentTrack);
      renderLines();
      const curTime = audioEngine.currentTime;
      const activeIdx = audioEngine.lyricsEngine.getActiveIndex(curTime);
      if (activeIdx >= 0) {
        updateActiveLyric(activeIdx, true);
      }
    },
    close() {
      clearUserScrolled();
      view.classList.remove('open');
      if (onClose) onClose();
    },
    isOpen() {
      return view.classList.contains('open');
    }
  };
}
