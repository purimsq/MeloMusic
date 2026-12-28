// View 3: Full-Screen Player (Songs-Only, Dynamic Cover-Tinted Wave Backdrop, Yellow-Zone Live Lyrics, 60fps GPU Scrubber)
import { Icons } from './icons.js';
import { Storage } from '../services/storage.js';
import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import { showAddToPlaylistModal } from '../utils/uiHelpers.js';
import { extractCoverWavePalette } from '../utils/coverPalette.js';

export function renderPlayerView(container, { audioEngine, onBack, onOpenLyrics, onOpenQueue }) {
  if (typeof container._cleanupPlayer === 'function') {
    container._cleanupPlayer();
  }

  const currentTrack = audioEngine.currentTrack || audioEngine.queue[0];
  const isLiked = currentTrack ? Storage.isSongLiked(currentTrack.id) : false;

  function parseDur(d) {
    if (typeof d === 'number' && !isNaN(d) && isFinite(d) && d > 0) return d;
    if (typeof d === 'string' && d.includes(':')) {
      const parts = d.trim().split(':').map(n => parseFloat(n));
      if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) return parts[0] * 60 + parts[1];
    }
    const n = parseFloat(d);
    return (!isNaN(n) && isFinite(n) && n > 0) ? n : 0;
  }

  const initialDur = parseDur(audioEngine.duration || currentTrack?.duration || 0);
  const initialCur = Math.max(0, audioEngine.currentTime || 0);
  const initialProg = initialDur > 0 ? Math.min(1, initialCur / initialDur) : 0;
  const isInitLoading = !!audioEngine.isLoadingTrack;

  let isStageKaraoke = false;
  let activeLyricIndex = -1;
  let currentLyricsData = null;
  let isCoverFill = (() => {
    try { return localStorage.getItem('muse_player_cover_fill') === '1'; } catch { return false; }
  })();

  container.innerHTML = `
    <div class="view view-player ytm-player-view ${audioEngine.isPlaying ? 'is-playing-waves' : ''} ${isCoverFill ? 'is-cover-fill' : ''}" id="view-player" style="--wave-c1: #4F8EF7; --wave-c2: #9B6DF3;">
      <!-- YouTube Music Style Full-Bleed Cover Fill Backdrop (Single-tap cover to toggle) -->
      <div class="ytm-immersive-bg-layer" id="ytm-immersive-bg-layer" aria-hidden="true">
        <img
          class="ytm-immersive-cover-img ${audioEngine.isPlaying ? 'is-playing' : 'is-paused'}"
          id="player-cover-immersive"
          src="${currentTrack ? getTrackArtworkUrl(currentTrack) : DEFAULT_FALLBACK_COVER}"
          onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'"
          alt=""
        />
        <div class="ytm-immersive-scrim"></div>
      </div>

      <!-- Dynamic Cover-Tinted Atmospheric Waves & Soft Mesh Background -->
      <div class="ytm-dynamic-wave-bg" aria-hidden="true">
        <div class="ytm-aura-orb ytm-aura-orb-1"></div>
        <div class="ytm-aura-orb ytm-aura-orb-2"></div>
        <svg class="ytm-wave-svg" viewBox="0 0 1440 420" preserveAspectRatio="none">
          <defs>
            <linearGradient id="ytmWaveGrad1" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" style="stop-color: var(--wave-c1); stop-opacity: 0.42;" />
              <stop offset="50%" style="stop-color: var(--wave-c2); stop-opacity: 0.32;" />
              <stop offset="100%" style="stop-color: var(--wave-c1); stop-opacity: 0.42;" />
            </linearGradient>
            <linearGradient id="ytmWaveGrad2" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" style="stop-color: var(--wave-c2); stop-opacity: 0.30;" />
              <stop offset="50%" style="stop-color: var(--wave-c1); stop-opacity: 0.38;" />
              <stop offset="100%" style="stop-color: var(--wave-c2); stop-opacity: 0.30;" />
            </linearGradient>
          </defs>
          <path class="ytm-wave-path ytm-wave-path-1" fill="url(#ytmWaveGrad1)" d="M0,180 C180,100 360,260 540,180 C720,100 900,260 1080,180 C1260,100 1350,220 1440,180 L1440,420 L0,420 Z"></path>
          <path class="ytm-wave-path ytm-wave-path-2" fill="url(#ytmWaveGrad2)" d="M0,240 C200,310 400,160 600,235 C800,310 1000,160 1200,235 C1320,275 1380,210 1440,240 L1440,420 L0,420 Z"></path>
        </svg>
      </div>

      <!-- Clean Balanced Top Navigation Bar (Collapse | Now Playing | Add + Queue) -->
      <div class="player-top-bar ytm-player-topbar">
        <button class="btn-circle-nav ytm-top-glass-btn" id="btn-player-back" title="Collapse Player">
          ${Icons.chevronDown(21)}
        </button>

        <div class="ytm-header-center">
          <span class="player-header-title" id="player-header-title">
            ${audioEngine.activeSource === 'device' ? 'Device Music' : 'Now Playing'}
          </span>
        </div>

        <div class="ytm-topbar-actions">
          <button class="btn-circle-nav ytm-top-glass-btn" id="btn-player-add-playlist" title="Add to Playlist">
            ${Icons.plus(18)}
          </button>
          <button class="btn-circle-nav ytm-top-glass-btn" id="btn-player-queue" title="Up Next Queue">
            ${Icons.queue(17)}
          </button>
        </div>
      </div>

      <!-- Centered Screen Spinner Overlay (Track Loading / Network Drop) -->
      <div class="ytm-center-spinner-overlay ${isInitLoading ? 'visible' : ''}" id="ytm-center-spinner-overlay">
        <div class="ytm-center-spinner-ring">
          <div class="ceramic-spinner" style="width: 28px; height: 28px; border-color: rgba(255,255,255,0.24); border-top-color: #FFFFFF;"></div>
        </div>
        <span class="ytm-center-spinner-label" id="ytm-center-spinner-label"></span>
      </div>

      <!-- Song Artwork Swipe Stage / Flowing Stage Karaoke -->
      <div class="ytm-artwork-stage" id="ytm-artwork-stage">
        <div class="ytm-artwork-carousel" id="ytm-artwork-carousel">
          <div class="ytm-artwork-card ytm-peek-card prev" id="ytm-peek-prev" aria-hidden="true">
            <img class="ytm-artwork-img" id="player-cover-prev" src="${DEFAULT_FALLBACK_COVER}" alt="" />
          </div>

          <div class="ytm-artwork-card ${audioEngine.isPlaying ? 'is-playing' : 'is-paused'} ${isInitLoading ? 'is-loading' : ''}" id="ytm-artwork-card">
            <img
              class="ytm-artwork-img"
              id="player-cover-image"
              src="${currentTrack ? getTrackArtworkUrl(currentTrack) : DEFAULT_FALLBACK_COVER}"
              onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'"
              alt="${currentTrack ? currentTrack.title : 'MUSE'}"
            />
          </div>

          <div class="ytm-artwork-card ytm-peek-card next" id="ytm-peek-next" aria-hidden="true">
            <img class="ytm-artwork-img" id="player-cover-next" src="${DEFAULT_FALLBACK_COVER}" alt="" />
          </div>
        </div>

        <!-- In-Stage Flowing Karaoke Lyrics Panel (Toggled cleanly via Karaoke action) -->
        <div class="ytm-stage-karaoke-panel" id="ytm-stage-karaoke-panel" style="display: none;">
          <div class="ytm-stage-karaoke-scroller" id="ytm-stage-karaoke-scroller">
            <p class="ytm-karaoke-placeholder">Syncing live lyrics...</p>
          </div>
        </div>
      </div>

      <!-- Lower Control Deck: Live Lyrics Zone (Yellow Area) -> Info -> Scrubber -> Transport -> Karaoke/Lyrics Dock -->
      <div class="ytm-lower-deck">
        <!-- Live Synced Lyrics Zone directly above Track Title (Yellow Highlight Placement) -->
        <div class="ytm-inline-lyrics-zone" id="ytm-inline-lyrics-zone" title="Tap to toggle Karaoke view">
          <p class="ytm-inline-lyric-active" id="ytm-inline-lyric-active"></p>
          <p class="ytm-inline-lyric-next" id="ytm-inline-lyric-next"></p>
        </div>

        <!-- Track Info + Heart -->
        <div class="player-info-container ytm-info-row">
          <div class="player-info-text">
            <h2 class="player-track-title ytm-track-title" id="player-track-title">
              <span class="ytm-title-marquee-track" id="player-track-title-track">
                <span class="ytm-title-copy" id="player-track-title-primary"></span>
                <span class="ytm-title-copy ytm-title-copy-dup" id="player-track-title-dup" aria-hidden="true"></span>
              </span>
            </h2>
            <p class="player-artist-name ytm-artist-name" id="player-artist-name">
              ${currentTrack ? currentTrack.artist : 'MUSE Player'}
            </p>
          </div>

          <button class="btn-heart-convenient ${isLiked ? 'liked' : ''}" id="btn-player-heart" title="Save to Liked">
            ${Icons.heart(23, isLiked)}
          </button>
        </div>

        <!-- Instant 60fps Linear Progress Scrubber -->
        <div class="ytm-scrubber-block ${isInitLoading ? 'is-loading' : ''}" id="ytm-scrubber-block">
          <div class="ytm-scrubber-hitarea" id="ytm-scrubber-hitarea" role="slider" aria-label="Seek audio position" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(initialProg * 100)}">
            <div class="ytm-seek-tooltip" id="ytm-seek-tooltip" style="left: ${(initialProg * 100).toFixed(2)}%;">
              ${formatTime(initialCur)}
            </div>

            <div class="ytm-progress-track">
              <div class="ytm-progress-shimmer"></div>
              <div class="ytm-progress-fill" id="ytm-progress-fill" style="transform: scaleX(${initialProg.toFixed(4)});"></div>
              <div class="ytm-progress-thumb" id="ytm-progress-thumb" style="left: ${(initialProg * 100).toFixed(2)}%;"></div>
            </div>
          </div>

          <div class="ytm-time-row">
            <span class="ytm-time-text" id="ytm-time-elapsed">${formatTime(initialCur)}</span>
            <span class="ytm-time-text" id="ytm-time-duration">${formatTime(initialDur)}</span>
          </div>
        </div>

        <!-- Transport Controls Bar -->
        <div class="player-controls-bar ytm-controls-bar">
          <button class="btn-ctrl ${audioEngine.isShuffle ? 'active' : ''}" id="btn-player-shuffle" title="Shuffle">
            ${Icons.shuffle(21)}
          </button>

          <button class="btn-ctrl ytm-skip-btn" id="btn-player-prev" title="Previous Track">
            ${Icons.skipBack(27)}
          </button>

          <button class="btn-play-pause-black ytm-play-btn" id="btn-player-play-pause" title="Play / Pause">
            ${isInitLoading
              ? `<div class="melo-btn-spinner"></div>`
              : (audioEngine.isPlaying ? Icons.pause(28) : Icons.play(28))}
          </button>

          <button class="btn-ctrl ytm-skip-btn" id="btn-player-next" title="Next Track">
            ${Icons.skipForward(27)}
          </button>

          <button class="btn-ctrl" id="btn-player-repeat" title="Repeat Mode">
            ${audioEngine.repeatMode === 'one' ? Icons.repeatOne(21) : Icons.repeat(21)}
          </button>
        </div>

        <!-- Convenient Thumb-Zone Bottom Dock: Karaoke Switch & Full Lyrics Studio -->
        <div class="ytm-bottom-utility-dock">
          <button type="button" class="ytm-dock-pill-btn" id="btn-stage-karaoke" style="display: none;" title="Toggle Stage Karaoke">
            ${Icons.mic(14)}
            <span id="stage-karaoke-btn-label">Karaoke</span>
          </button>
          <button type="button" class="ytm-dock-pill-btn" id="btn-top-lyrics" title="Open Full Lyrics Studio">
            <span>Lyrics</span>
          </button>
        </div>
      </div>
    </div>
  `;

  // DOM References
  const playerRoot = container.querySelector('#view-player');
  const topBarEl = container.querySelector('.ytm-player-topbar');
  const artworkStageEl = container.querySelector('#ytm-artwork-stage');
  const artworkCarousel = container.querySelector('#ytm-artwork-carousel');
  const artworkCard = container.querySelector('#ytm-artwork-card');
  const peekPrevCard = container.querySelector('#ytm-peek-prev');
  const peekNextCard = container.querySelector('#ytm-peek-next');
  const coverPrevImg = container.querySelector('#player-cover-prev');
  const coverNextImg = container.querySelector('#player-cover-next');
  const karaokePanel = container.querySelector('#ytm-stage-karaoke-panel');
  const karaokeScroller = container.querySelector('#ytm-stage-karaoke-scroller');
  const inlineLyricsZone = container.querySelector('#ytm-inline-lyrics-zone');
  const inlineLyricActive = container.querySelector('#ytm-inline-lyric-active');
  const inlineLyricNext = container.querySelector('#ytm-inline-lyric-next');

  const btnStageKaraoke = container.querySelector('#btn-stage-karaoke');
  const stageKaraokeLabel = container.querySelector('#stage-karaoke-btn-label');
  const centerSpinnerOverlay = container.querySelector('#ytm-center-spinner-overlay');
  const centerSpinnerLabel = container.querySelector('#ytm-center-spinner-label');
  const coverImg = container.querySelector('#player-cover-image');
  const coverImmersiveImg = container.querySelector('#player-cover-immersive');
  const trackTitle = container.querySelector('#player-track-title');
  const trackTitleTrack = container.querySelector('#player-track-title-track');
  const trackTitlePrimary = container.querySelector('#player-track-title-primary');
  const trackTitleDup = container.querySelector('#player-track-title-dup');
  const artistName = container.querySelector('#player-artist-name');
  const headerTitle = container.querySelector('#player-header-title');

  let lastMarqueeKey = '';
  let titleMarqueeRaf = null;
  let isPlayerCleanedUp = false;

  const syncTitleMarquee = (forceRestart = false) => {
    if (isPlayerCleanedUp || !trackTitle || !trackTitleTrack || !trackTitlePrimary) return;
    const availableWidth = trackTitle.parentElement?.clientWidth || trackTitle.clientWidth;
    if (availableWidth <= 0) return;

    const textWidth = trackTitlePrimary.getBoundingClientRect().width;
    const shouldMarquee = textWidth > availableWidth + 1.5;

    if (!shouldMarquee) {
      lastMarqueeKey = '';
      trackTitle.classList.remove('is-marquee');
      trackTitleTrack.style.removeProperty('--marquee-shift');
      trackTitleTrack.style.removeProperty('--marquee-dur');
      return;
    }

    const gapPx = 40;
    const distance = textWidth + gapPx;
    const durationSec = Math.max(5.5, Math.min(20, (distance / 38) / 0.84));
    const key = `${Math.round(textWidth)}:${Math.round(availableWidth)}:${trackTitlePrimary.textContent}`;
    if (!forceRestart && key === lastMarqueeKey && trackTitle.classList.contains('is-marquee')) {
      return;
    }
    lastMarqueeKey = key;

    if (forceRestart && trackTitle.classList.contains('is-marquee')) {
      trackTitle.classList.remove('is-marquee');
      void trackTitleTrack.offsetWidth;
    }

    trackTitleTrack.style.setProperty('--marquee-shift', `-${distance.toFixed(2)}px`);
    trackTitleTrack.style.setProperty('--marquee-dur', `${durationSec.toFixed(2)}s`);
    trackTitle.classList.add('is-marquee');
  };

  const scheduleSyncTitleMarquee = (forceRestart = false) => {
    if (isPlayerCleanedUp) return;
    if (titleMarqueeRaf !== null) cancelAnimationFrame(titleMarqueeRaf);
    titleMarqueeRaf = requestAnimationFrame(() => {
      titleMarqueeRaf = null;
      syncTitleMarquee(forceRestart);
    });
  };

  const setTrackTitleText = (nextTitle) => {
    const label = nextTitle || 'Unknown Title';
    if (trackTitlePrimary) trackTitlePrimary.textContent = label;
    if (trackTitleDup) trackTitleDup.textContent = label;
    if (trackTitle) trackTitle.classList.remove('is-marquee');
    lastMarqueeKey = '';
    scheduleSyncTitleMarquee(true);
  };

  setTrackTitleText(currentTrack ? (currentTrack.title || 'No Track Playing') : 'No Track Playing');
  const titleResizeObserver = (typeof ResizeObserver === 'function' && trackTitle?.parentElement)
    ? new ResizeObserver(() => scheduleSyncTitleMarquee(false))
    : null;
  if (titleResizeObserver && trackTitle?.parentElement) {
    titleResizeObserver.observe(trackTitle.parentElement);
  }
  document.fonts?.ready?.then(() => scheduleSyncTitleMarquee(false));

  const scrubberBlock = container.querySelector('#ytm-scrubber-block');
  const scrubberHitarea = container.querySelector('#ytm-scrubber-hitarea');
  const progressFill = container.querySelector('#ytm-progress-fill');
  const progressThumb = container.querySelector('#ytm-progress-thumb');
  const seekTooltip = container.querySelector('#ytm-seek-tooltip');
  const elapsedLabel = container.querySelector('#ytm-time-elapsed');
  const durationLabel = container.querySelector('#ytm-time-duration');

  const playPauseBtn = container.querySelector('#btn-player-play-pause');
  const heartBtn = container.querySelector('#btn-player-heart');
  const repeatBtn = container.querySelector('#btn-player-repeat');
  const shuffleBtn = container.querySelector('#btn-player-shuffle');
  const lyricsBtn = container.querySelector('#btn-top-lyrics');

  let isSeeking = false;
  let isScrubDragging = false;
  let startClientX = 0;
  let dragRectLeft = 0;
  let dragRectWidth = 0;
  let currentProgressRatio = initialProg;
  let lastSeekTouchAt = 0;
  let seekLockUntil = 0;
  let scrubRafId = null;

  let cachedHitWidth = 0;

  async function applyDynamicCoverWaves(track) {
    if (!playerRoot) return;
    const url = track ? getTrackArtworkUrl(track) : DEFAULT_FALLBACK_COVER;
    const seed = `${track?.title || ''}-${track?.artist || ''}`;
    const palette = await extractCoverWavePalette(url, seed);
    playerRoot.style.setProperty('--wave-c1', palette.c1);
    playerRoot.style.setProperty('--wave-c2', palette.c2);
    playerRoot.classList.toggle('is-dark-cover', !!palette.dark);

    const payload = {
      trackId: track?.id || null,
      c1: palette.c1,
      c2: palette.c2,
      dark: !!palette.dark
    };
    window.__museActivePlayerPalette = payload;
    window.dispatchEvent(new CustomEvent('melo-player-palette', { detail: payload }));
  }

  function escapeText(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function hasPlayableLyrics() {
    return Boolean(
      currentLyricsData &&
      ((currentLyricsData.type === 'synced' && currentLyricsData.lines?.length > 0) ||
       (currentLyricsData.type === 'plain' && currentLyricsData.text?.trim()))
    );
  }

  function syncAdjacentCovers() {
    const q = audioEngine.queue || [];
    const idx = audioEngine.queueIndex || 0;
    if (q.length <= 1) {
      if (coverPrevImg) coverPrevImg.src = DEFAULT_FALLBACK_COVER;
      if (coverNextImg) coverNextImg.src = DEFAULT_FALLBACK_COVER;
      return;
    }
    const prevIdx = (idx - 1 + q.length) % q.length;
    const nextIdx = (idx + 1) % q.length;
    if (coverPrevImg) coverPrevImg.src = getTrackArtworkUrl(q[prevIdx]);
    if (coverNextImg) coverNextImg.src = getTrackArtworkUrl(q[nextIdx]);
  }

  function syncStageVisualMode() {
    const hasLyrics = hasPlayableLyrics();
    if (!hasLyrics && isStageKaraoke) {
      isStageKaraoke = false;
    }

    if (artworkCarousel) artworkCarousel.style.display = isStageKaraoke ? 'none' : 'flex';
    if (karaokePanel) karaokePanel.style.display = isStageKaraoke ? 'flex' : 'none';
    if (playerRoot) playerRoot.classList.toggle('is-karaoke-open', !!isStageKaraoke);

    if (btnStageKaraoke) {
      btnStageKaraoke.style.display = hasLyrics ? 'inline-flex' : 'none';
      btnStageKaraoke.classList.toggle('active', isStageKaraoke);
      if (stageKaraokeLabel) {
        stageKaraokeLabel.textContent = isStageKaraoke ? 'Cover' : 'Karaoke';
      }
      const iconHost = btnStageKaraoke.querySelector('svg');
      if (iconHost) {
        iconHost.outerHTML = isStageKaraoke ? Icons.disc(14) : Icons.mic(14);
      }
    }
  }

  function renderKaraokeStageLines() {
    if (!karaokeScroller) return;
    if (!hasPlayableLyrics()) {
      karaokeScroller.innerHTML = `<p class="ytm-karaoke-placeholder">No lyrics available for this track</p>`;
      return;
    }

    if (currentLyricsData.type === 'synced' && currentLyricsData.lines?.length > 0) {
      karaokeScroller.innerHTML = currentLyricsData.lines.map((line, idx) => `
        <p class="ytm-stage-k-line ${idx === activeLyricIndex ? 'active' : (idx < activeLyricIndex ? 'past' : 'future')}" data-time="${line.time}" data-kidx="${idx}">
          ${escapeText(line.text)}
        </p>
      `).join('');

      karaokeScroller.querySelectorAll('.ytm-stage-k-line').forEach(el => {
        el.addEventListener('click', () => {
          const targetSec = parseFloat(el.dataset.time);
          if (!isNaN(targetSec)) {
            audioEngine.seek(targetSec);
            if (!audioEngine.isPlaying) audioEngine.play();
          }
        });
      });
    } else if (currentLyricsData.text) {
      karaokeScroller.innerHTML = `<p class="ytm-stage-k-plain">${escapeText(currentLyricsData.text).replace(/\n/g, '<br>')}</p>`;
    }
  }

  function syncActiveKaraokeHighlight() {
    // Update Yellow-Placement Inline Lyrics Zone right above Title/Artist
    if (inlineLyricsZone && inlineLyricActive && inlineLyricNext) {
      if (isStageKaraoke) {
        inlineLyricsZone.classList.remove('visible');
      } else if (currentLyricsData?.type === 'synced' && currentLyricsData.lines?.length > 0) {
        const curLine = activeLyricIndex >= 0 ? (currentLyricsData.lines[activeLyricIndex]?.text || '♪ Instrumental ♪') : '♪ Intro ♪';
        const nextLine = currentLyricsData.lines[activeLyricIndex + 1]?.text || '';
        if (inlineLyricActive.textContent !== curLine) {
          inlineLyricActive.classList.remove('lyric-pop-in');
          void inlineLyricActive.offsetWidth;
          inlineLyricActive.textContent = curLine;
          inlineLyricActive.classList.add('lyric-pop-in');
        }
        inlineLyricNext.textContent = nextLine;
        inlineLyricNext.style.display = nextLine ? 'block' : 'none';
        inlineLyricsZone.classList.add('visible');
      } else if (currentLyricsData?.type === 'plain' && currentLyricsData.text?.trim()) {
        const firstLine = currentLyricsData.text.trim().split('\n')[0] || '';
        inlineLyricActive.textContent = firstLine;
        inlineLyricNext.textContent = 'Tap to view full lyrics';
        inlineLyricNext.style.display = 'block';
        inlineLyricsZone.classList.add('visible');
      } else {
        inlineLyricActive.textContent = '';
        inlineLyricNext.textContent = '';
        inlineLyricsZone.classList.remove('visible');
      }
    }

    if (!isStageKaraoke || !karaokeScroller) return;
    const items = karaokeScroller.querySelectorAll('.ytm-stage-k-line');
    items.forEach(el => {
      const idx = parseInt(el.dataset.kidx, 10);
      el.classList.toggle('active', idx === activeLyricIndex);
      el.classList.toggle('past', activeLyricIndex >= 0 && idx < activeLyricIndex);
      el.classList.toggle('future', activeLyricIndex < 0 || idx > activeLyricIndex);
    });

    const activeEl = karaokeScroller.querySelector('.ytm-stage-k-line.active');
    if (activeEl) {
      const offsetTop = activeEl.offsetTop - (karaokeScroller.clientHeight * 0.34);
      karaokeScroller.scrollTo({ top: Math.max(0, offsetTop), behavior: 'smooth' });
    }
  }

  function getHitWidth() {
    if (!cachedHitWidth && scrubberHitarea) {
      cachedHitWidth = scrubberHitarea.clientWidth || 0;
    }
    return cachedHitWidth;
  }

  function renderScrubber(ratio, elapsedSec = null, durSec = null) {
    const safe = (typeof ratio === 'number' && !isNaN(ratio) && isFinite(ratio))
      ? Math.max(0, Math.min(1, ratio))
      : 0;
    currentProgressRatio = safe;
    const trackW = getHitWidth();
    const px = trackW > 0 ? (safe * trackW) : 0;

    if (progressFill) progressFill.style.transform = `scaleX(${safe.toFixed(5)})`;
    if (progressThumb) {
      if (trackW > 0) {
        progressThumb.style.left = '0px';
        progressThumb.style.transform = `translate3d(${px.toFixed(2)}px, -50%, 0) translateX(-50%)`;
      } else {
        progressThumb.style.left = `${(safe * 100).toFixed(3)}%`;
        progressThumb.style.transform = 'translate3d(-50%, -50%, 0)';
      }
    }
    if (seekTooltip) {
      if (trackW > 0) {
        seekTooltip.style.left = '0px';
        seekTooltip.style.transform = `translate3d(${px.toFixed(2)}px, 0, 0) translateX(-50%)`;
      } else {
        seekTooltip.style.left = `${(safe * 100).toFixed(3)}%`;
        seekTooltip.style.transform = 'translate3d(-50%, 0, 0)';
      }
      if (elapsedSec !== null) seekTooltip.textContent = formatTime(elapsedSec);
    }
    if (scrubberHitarea) {
      scrubberHitarea.setAttribute('aria-valuenow', String(Math.round(safe * 100)));
    }
    if (elapsedSec !== null && elapsedLabel) {
      elapsedLabel.textContent = formatTime(elapsedSec);
    }
    if (durSec !== null && durationLabel) {
      durationLabel.textContent = formatTime(durSec);
    }
  }

  const onPlayerResize = () => {
    cachedHitWidth = scrubberHitarea?.clientWidth || 0;
    renderScrubber(currentProgressRatio);
    scheduleSyncTitleMarquee(false);
  };
  window.addEventListener('resize', onPlayerResize);

  function applyLoadingUI(isLoading, reason = '', isOffline = false) {
    if (scrubberBlock) scrubberBlock.classList.toggle('is-loading', !!isLoading);
    if (artworkCard) artworkCard.classList.toggle('is-loading', !!isLoading);

    if (centerSpinnerOverlay) {
      centerSpinnerOverlay.classList.toggle('visible', !!isLoading);
    }
    if (centerSpinnerLabel) {
      const showOfflineText = !!isLoading && (isOffline || !navigator.onLine);
      centerSpinnerLabel.textContent = showOfflineText ? (reason || 'Waiting for connection...') : '';
      centerSpinnerLabel.style.display = showOfflineText ? 'inline-block' : 'none';
    }

    if (playPauseBtn) {
      if (isLoading) {
        playPauseBtn.innerHTML = `<div class="melo-btn-spinner"></div>`;
      } else {
        playPauseBtn.innerHTML = audioEngine.isPlaying ? Icons.pause(28) : Icons.play(28);
      }
    }
  }

  function syncControlButtons() {
    if (shuffleBtn) {
      shuffleBtn.classList.toggle('active', audioEngine.isShuffle);
    }
    if (repeatBtn) {
      repeatBtn.innerHTML = audioEngine.repeatMode === 'one' ? Icons.repeatOne(21) : Icons.repeat(21);
      repeatBtn.classList.toggle('active', audioEngine.repeatMode !== 'off');
    }
    if (headerTitle) {
      headerTitle.textContent = audioEngine.activeSource === 'device' ? 'Device Music' : 'Now Playing';
    }
    syncStageVisualMode();
  }

  syncControlButtons();
  syncAdjacentCovers();
  applyLoadingUI(isInitLoading, audioEngine.loadingReason, audioEngine.isOfflineBlocked);
  applyDynamicCoverWaves(currentTrack);

  // Audio Engine Subscriptions
  const unsubTime = audioEngine.subscribe('timeUpdate', ({ currentTime, duration, progress }) => {
    if (isSeeking || Date.now() < seekLockUntil) return;
    const cur = isNaN(currentTime) ? 0 : Math.max(0, currentTime);
    const dur = parseDur(duration || audioEngine.currentTrack?.duration || 0);
    const calcProg = dur > 0 ? Math.min(1, cur / dur) : (progress || 0);
    renderScrubber(calcProg, cur, dur);
  });

  const unsubPlay = audioEngine.subscribe('playStateChange', ({ isPlaying }) => {
    if (playerRoot) playerRoot.classList.toggle('is-playing-waves', !!isPlaying);
    if (artworkCard) {
      artworkCard.classList.toggle('is-playing', !!isPlaying);
      artworkCard.classList.toggle('is-paused', !isPlaying);
    }
    if (coverImmersiveImg) {
      coverImmersiveImg.classList.toggle('is-playing', !!isPlaying);
      coverImmersiveImg.classList.toggle('is-paused', !isPlaying);
    }
    if (!audioEngine.isLoadingTrack && playPauseBtn) {
      playPauseBtn.innerHTML = isPlaying ? Icons.pause(28) : Icons.play(28);
    }
  });

  const unsubLoad = audioEngine.subscribe('loadingChange', ({ isLoading, reason, isOffline }) => {
    applyLoadingUI(isLoading, reason, isOffline);
    if (!isLoading) {
      const cur = Math.max(0, audioEngine.currentTime || 0);
      const dur = parseDur(audioEngine.duration || audioEngine.currentTrack?.duration || 0);
      renderScrubber(dur > 0 ? cur / dur : 0, cur, dur);
    }
  });

  const unsubTrack = audioEngine.subscribe('trackChange', (track) => {
    if (!track) return;
    setTrackTitleText(track.title || 'Unknown Title');
    if (artistName) artistName.textContent = track.artist || 'Unknown Artist';
    const nextArtUrl = getTrackArtworkUrl(track);
    if (coverImg) {
      coverImg.src = DEFAULT_FALLBACK_COVER;
      coverImg.src = nextArtUrl;
    }
    if (coverImmersiveImg) {
      coverImmersiveImg.src = DEFAULT_FALLBACK_COVER;
      coverImmersiveImg.src = nextArtUrl;
    }
    activeLyricIndex = -1;
    currentLyricsData = null;
    isStageKaraoke = false;
    const dur = parseDur(track.duration || 0);
    renderScrubber(0, 0, dur);
    if (heartBtn) {
      const isNowLiked = Storage.isSongLiked(track.id);
      heartBtn.className = `btn-heart-convenient ${isNowLiked ? 'liked' : ''}`;
      heartBtn.innerHTML = Icons.heart(23, isNowLiked);
    }
    syncControlButtons();
    syncAdjacentCovers();
    syncActiveKaraokeHighlight();
    applyDynamicCoverWaves(track);
  });

  const unsubQueue = audioEngine.subscribe('queueChange', () => {
    syncControlButtons();
    syncAdjacentCovers();
  });

  const unsubLyricsLoaded = audioEngine.subscribe('lyricsLoaded', ({ isLoading, result }) => {
    if (!isLoading) {
      currentLyricsData = result || null;
      activeLyricIndex = -1;
      renderKaraokeStageLines();
      syncStageVisualMode();
      syncActiveKaraokeHighlight();
    }
  });

  const unsubLyricsTick = audioEngine.subscribe('lyricsUpdate', ({ activeIndex }) => {
    if (typeof activeIndex === 'number' && activeIndex !== activeLyricIndex) {
      activeLyricIndex = activeIndex;
      syncActiveKaraokeHighlight();
    }
  });

  // Karaoke Toggle (from bottom dock OR clicking inline lyric zone)
  const toggleStageKaraoke = () => {
    if (!hasPlayableLyrics()) {
      onOpenLyrics();
      return;
    }
    isStageKaraoke = !isStageKaraoke;
    syncStageVisualMode();
    if (isStageKaraoke) {
      renderKaraokeStageLines();
      syncActiveKaraokeHighlight();
    } else {
      syncActiveKaraokeHighlight();
    }
  };

  btnStageKaraoke?.addEventListener('click', toggleStageKaraoke);
  inlineLyricsZone?.addEventListener('click', toggleStageKaraoke);

  // Instant & Fluid Scrubber (Smooth Tap-to-Seek Glide + Zero-Stutter Drag)
  function getPointerX(e) {
    if (e.touches && e.touches.length > 0) return e.touches[0].clientX;
    if (e.changedTouches && e.changedTouches.length > 0) return e.changedTouches[0].clientX;
    return e.clientX;
  }

  function calculateLinearProgress(clientX) {
    if (dragRectWidth > 0) {
      return Math.max(0, Math.min(1, (clientX - dragRectLeft) / dragRectWidth));
    }
    if (!scrubberHitarea) return currentProgressRatio;
    const rect = scrubberHitarea.getBoundingClientRect();
    if (!rect.width) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }

  function startSeeking(e) {
    const rect = scrubberHitarea?.getBoundingClientRect();
    if (rect && rect.width > 0) {
      dragRectLeft = rect.left;
      dragRectWidth = rect.width;
      cachedHitWidth = rect.width;
    }
    isSeeking = true;
    isScrubDragging = false;
    lastSeekTouchAt = Date.now();
    startClientX = getPointerX(e);

    scrubberBlock?.classList.remove('is-scrub-dragging');
    scrubberBlock?.classList.add('is-seeking');

    const prog = calculateLinearProgress(startClientX);
    const dur = parseDur(audioEngine.duration || audioEngine.currentTrack?.duration || 0);
    // Double rAF isn't needed on existing layer; keep tap transition smooth
    renderScrubber(prog, prog * dur, dur);
  }

  function moveSeeking(e) {
    if (!isSeeking) return;
    lastSeekTouchAt = Date.now();
    const x = getPointerX(e);
    if (!isScrubDragging && Math.abs(x - startClientX) > 3) {
      isScrubDragging = true;
      scrubberBlock?.classList.add('is-scrub-dragging');
    }

    if (scrubRafId !== null) return;
    scrubRafId = requestAnimationFrame(() => {
      scrubRafId = null;
      if (!isSeeking) return;
      const prog = calculateLinearProgress(x);
      const dur = parseDur(audioEngine.duration || audioEngine.currentTrack?.duration || 0);
      renderScrubber(prog, prog * dur, dur);
    });
  }

  function endSeeking(e) {
    if (!isSeeking) return;
    if (scrubRafId !== null) {
      cancelAnimationFrame(scrubRafId);
      scrubRafId = null;
    }
    if (e && (e.type === 'touchend' || e.type === 'mouseup')) {
      const endX = getPointerX(e);
      if (typeof endX === 'number' && !isNaN(endX)) {
        const finalProg = calculateLinearProgress(endX);
        const dur = parseDur(audioEngine.duration || audioEngine.currentTrack?.duration || 0);
        renderScrubber(finalProg, finalProg * dur, dur);
      }
    }
    isSeeking = false;
    isScrubDragging = false;
    dragRectWidth = 0;
    scrubberBlock?.classList.remove('is-scrub-dragging');
    scrubberBlock?.classList.remove('is-seeking');

    const dur = parseDur(audioEngine.duration || audioEngine.currentTrack?.duration || 0);
    const targetSec = currentProgressRatio * dur;
    seekLockUntil = Date.now() + 500;
    renderScrubber(currentProgressRatio, targetSec, dur);
    audioEngine.seekRatio(currentProgressRatio);
  }

  const onMouseDown = (e) => {
    e.preventDefault();
    startSeeking(e);
  };
  const onMouseMove = (e) => {
    if (isSeeking) moveSeeking(e);
  };
  const onTouchStart = (e) => {
    startSeeking(e);
  };
  const onTouchMove = (e) => {
    if (isSeeking) {
      e.preventDefault();
      moveSeeking(e);
    }
  };

  if (scrubberHitarea) {
    scrubberHitarea.addEventListener('mousedown', onMouseDown);
    scrubberHitarea.addEventListener('touchstart', onTouchStart, { passive: true });
  }
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', endSeeking);
  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('touchend', endSeeking);
  window.addEventListener('touchcancel', endSeeking);
  window.addEventListener('blur', endSeeking);

  const seekWatchdog = setInterval(() => {
    if (isSeeking && Date.now() - lastSeekTouchAt > 6000) {
      endSeeking();
    }
  }, 1000);

  // Smart Gestures:
  // 1. Pull Down from Top Bar or Stage to Collapse Player (Speed/Height threshold + bounce-back)
  // 2. Complete Horizontal Cover Swipe Left/Right -> Next/Prev Track with peeking adjacent covers
  let gestActive = false;
  let gestAxis = null; // 'vertical' | 'horizontal'
  let gestStartX = 0;
  let gestStartY = 0;
  let gestLastX = 0;
  let gestLastY = 0;
  let gestLastTime = 0;
  let gestVx = 0;
  let gestVy = 0;
  let gestDx = 0;
  let gestDy = 0;
  let gestFromTopBar = false;
  let isCommittingTrackSwipe = false;
  let gestStageWidth = 320;

  const getGestXY = (e) => {
    const pt = e.touches?.[0] || e.changedTouches?.[0] || e;
    return { x: pt.clientX, y: pt.clientY };
  };

  const resetCoverCards = (animate = true) => {
    const ease = animate ? 'transform 0.3s cubic-bezier(0.22, 1.14, 0.36, 1), opacity 0.24s ease' : 'none';
    if (artworkCard) {
      artworkCard.style.transition = ease;
      artworkCard.style.transform = '';
      artworkCard.style.opacity = '';
    }
    if (peekPrevCard) {
      peekPrevCard.style.transition = ease;
      peekPrevCard.style.transform = 'translate3d(-115%, 0, 0) scale(0.92)';
      peekPrevCard.style.opacity = '0';
    }
    if (peekNextCard) {
      peekNextCard.style.transition = ease;
      peekNextCard.style.transform = 'translate3d(115%, 0, 0) scale(0.92)';
      peekNextCard.style.opacity = '0';
    }
    if (animate) {
      setTimeout(() => {
        if (!gestActive && !isCommittingTrackSwipe && artworkCard) {
          artworkCard.style.transition = '';
        }
      }, 320);
    }
  };

  const resetPlayerContainerPull = (bounce = true) => {
    if (!container) return;
    if (bounce) {
      container.style.transition = 'transform 0.34s cubic-bezier(0.22, 1.15, 0.36, 1)';
      container.style.transform = 'translateY(0%)';
      setTimeout(() => {
        if (!gestActive && container) {
          container.style.transition = '';
          container.style.transform = '';
        }
      }, 360);
    } else {
      container.style.transition = '';
      container.style.transform = '';
    }
  };

  const startPlayerGesture = (e, fromTopBar) => {
    if (isSeeking || isCommittingTrackSwipe) return;
    if (e.target.closest('button') || e.target.closest('#ytm-scrubber-hitarea')) return;
    const { x, y } = getGestXY(e);
    gestActive = true;
    gestAxis = null;
    gestFromTopBar = fromTopBar;
    gestStartX = x;
    gestStartY = y;
    gestLastX = x;
    gestLastY = y;
    gestLastTime = Date.now();
    gestVx = 0;
    gestVy = 0;
    gestDx = 0;
    gestDy = 0;
    gestStageWidth = artworkStageEl?.clientWidth || window.innerWidth || 320;
  };

  const movePlayerGesture = (e) => {
    if (!gestActive || isCommittingTrackSwipe) return;
    const { x, y } = getGestXY(e);
    const dx = x - gestStartX;
    const dy = y - gestStartY;

    if (!gestAxis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (!gestFromTopBar && !isStageKaraoke && Math.abs(dx) > Math.abs(dy) * 1.15) {
        gestAxis = 'horizontal';
        syncAdjacentCovers();
      } else if (dy > 0 && (gestFromTopBar || !isStageKaraoke)) {
        gestAxis = 'vertical';
      } else {
        gestActive = false;
        return;
      }
    }

    const now = Date.now();
    const dt = Math.max(8, now - gestLastTime);
    gestVx = (x - gestLastX) / dt;
    gestVy = (y - gestLastY) / dt;
    gestLastX = x;
    gestLastY = y;
    gestLastTime = now;
    gestDx = dx;
    gestDy = dy;

    if (gestAxis === 'vertical') {
      if (e.cancelable) e.preventDefault();
      container.style.transition = 'none';
      container.style.transform = `translate3d(0, ${Math.max(0, dy).toFixed(1)}px, 0)`;
    } else if (gestAxis === 'horizontal') {
      if (e.cancelable) e.preventDefault();
      const hasMoreTracks = (audioEngine.queue || []).length > 1;
      const effectiveDx = hasMoreTracks ? dx : dx * 0.28;
      const progress = Math.min(1, Math.abs(effectiveDx) / gestStageWidth);

      if (artworkCard) {
        artworkCard.style.transition = 'none';
        artworkCard.style.transform = `translate3d(${effectiveDx.toFixed(1)}px, 0, 0) scale(${(1 - progress * 0.08).toFixed(3)})`;
        artworkCard.style.opacity = `${Math.max(0.45, 1 - progress * 0.45)}`;
      }
      if (hasMoreTracks) {
        if (effectiveDx < 0 && peekNextCard && peekPrevCard) {
          peekPrevCard.style.opacity = '0';
          peekNextCard.style.transition = 'none';
          peekNextCard.style.transform = `translate3d(${(gestStageWidth * 0.92 + effectiveDx).toFixed(1)}px, 0, 0) scale(${(0.92 + progress * 0.08).toFixed(3)})`;
          peekNextCard.style.opacity = `${Math.min(1, progress * 1.45)}`;
        } else if (effectiveDx > 0 && peekPrevCard && peekNextCard) {
          peekNextCard.style.opacity = '0';
          peekPrevCard.style.transition = 'none';
          peekPrevCard.style.transform = `translate3d(${(-gestStageWidth * 0.92 + effectiveDx).toFixed(1)}px, 0, 0) scale(${(0.92 + progress * 0.08).toFixed(3)})`;
          peekPrevCard.style.opacity = `${Math.min(1, progress * 1.45)}`;
        }
      }
    }
  };

  let lastCoverTapAt = 0;
  let lastTouchEndAt = 0;
  let singleTapTimer = null;

  const toggleCoverFill = () => {
    if (isPlayerCleanedUp || isStageKaraoke) return;
    isCoverFill = !isCoverFill;
    try { localStorage.setItem('muse_player_cover_fill', isCoverFill ? '1' : '0'); } catch {}
    if (playerRoot) {
      playerRoot.classList.toggle('is-cover-fill', isCoverFill);
    }
  };

  const triggerDoubleTapLike = async () => {
    if (!audioEngine.currentTrack || isStageKaraoke) return;
    const liked = await Storage.toggleLikeSong(audioEngine.currentTrack);
    if (heartBtn) {
      heartBtn.classList.toggle('liked', liked);
      heartBtn.innerHTML = Icons.heart(23, liked);
    }
    const burstHost = isCoverFill ? artworkStageEl : artworkCard;
    if (burstHost) {
      burstHost.querySelector('.ytm-cover-like-burst')?.remove();
      const burst = document.createElement('div');
      burst.className = `ytm-cover-like-burst ${liked ? '' : 'is-unlike'}`;
      burst.innerHTML = Icons.heart(72, liked);
      burstHost.appendChild(burst);
      setTimeout(() => burst.remove(), 700);
    }
  };

  const endPlayerGesture = (e) => {
    if (!gestActive) return;
    gestActive = false;
    const axis = gestAxis;
    gestAxis = null;

    if (!axis && !gestFromTopBar && !isStageKaraoke) {
      const now = Date.now();
      const tapOnCoverArea = Boolean(
        e?.target?.closest?.('#ytm-artwork-card') ||
        (isCoverFill && e?.target?.closest?.('#ytm-artwork-stage'))
      );
      if (e?.type === 'touchend') {
        lastTouchEndAt = now;
        if (tapOnCoverArea) {
          if (now - lastCoverTapAt < 290) {
            clearTimeout(singleTapTimer);
            singleTapTimer = null;
            lastCoverTapAt = 0;
            triggerDoubleTapLike();
          } else {
            lastCoverTapAt = now;
            clearTimeout(singleTapTimer);
            singleTapTimer = setTimeout(() => {
              singleTapTimer = null;
              lastCoverTapAt = 0;
              toggleCoverFill();
            }, 240);
          }
        }
        return;
      }
      if (e?.type === 'mouseup' && now - lastTouchEndAt > 600 && tapOnCoverArea) {
        if (now - lastCoverTapAt < 290) {
          clearTimeout(singleTapTimer);
          singleTapTimer = null;
          lastCoverTapAt = 0;
        } else {
          lastCoverTapAt = now;
          clearTimeout(singleTapTimer);
          singleTapTimer = setTimeout(() => {
            singleTapTimer = null;
            lastCoverTapAt = 0;
            toggleCoverFill();
          }, 235);
        }
        return;
      }
      return;
    }

    if (axis === 'vertical') {
      const h = container?.clientHeight || window.innerHeight || 720;
      const shouldCollapse = gestDy > h * 0.22 || (gestDy > 46 && gestVy > 0.45);
      if (shouldCollapse) {
        resetPlayerContainerPull(false);
        onBack();
      } else {
        resetPlayerContainerPull(true);
      }
    } else if (axis === 'horizontal') {
      const hasMoreTracks = (audioEngine.queue || []).length > 1;
      const isCompleteSwipe = hasMoreTracks && (
        Math.abs(gestDx) >= gestStageWidth * 0.36 ||
        (Math.abs(gestDx) >= 48 && Math.abs(gestVx) >= 0.48)
      );

      if (!isCompleteSwipe) {
        resetCoverCards(true);
        return;
      }

      isCommittingTrackSwipe = true;
      const goNext = gestDx < 0;
      const slideEase = 'transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease';
      if (artworkCard) {
        artworkCard.style.transition = slideEase;
        artworkCard.style.transform = `translate3d(${goNext ? -gestStageWidth : gestStageWidth}px, 0, 0) scale(0.92)`;
        artworkCard.style.opacity = '0';
      }
      const incoming = goNext ? peekNextCard : peekPrevCard;
      if (incoming) {
        incoming.style.transition = slideEase;
        incoming.style.transform = 'translate3d(0px, 0, 0) scale(1)';
        incoming.style.opacity = '1';
      }

      setTimeout(() => {
        isCommittingTrackSwipe = false;
        resetCoverCards(false);
        if (goNext) audioEngine.next();
        else audioEngine.prev();
      }, 190);
    }
  };

  topBarEl?.addEventListener('touchstart', (e) => startPlayerGesture(e, true), { passive: true });
  topBarEl?.addEventListener('mousedown', (e) => startPlayerGesture(e, true));
  artworkStageEl?.addEventListener('touchstart', (e) => startPlayerGesture(e, false), { passive: true });
  artworkStageEl?.addEventListener('mousedown', (e) => startPlayerGesture(e, false));
  const onCoverDblClick = () => {
    if (Date.now() - lastTouchEndAt < 600) return;
    clearTimeout(singleTapTimer);
    singleTapTimer = null;
    lastCoverTapAt = 0;
    triggerDoubleTapLike();
  };
  artworkStageEl?.addEventListener('dblclick', onCoverDblClick);
  window.addEventListener('touchmove', movePlayerGesture, { passive: false });
  window.addEventListener('mousemove', movePlayerGesture);
  window.addEventListener('touchend', endPlayerGesture);
  window.addEventListener('touchcancel', endPlayerGesture);
  window.addEventListener('mouseup', endPlayerGesture);

  // Playback Controls
  playPauseBtn?.addEventListener('click', () => audioEngine.togglePlay());
  container.querySelector('#btn-player-next')?.addEventListener('click', () => audioEngine.next());
  container.querySelector('#btn-player-prev')?.addEventListener('click', () => audioEngine.prev());

  repeatBtn?.addEventListener('click', () => {
    const mode = audioEngine.toggleRepeat();
    repeatBtn.innerHTML = mode === 'one' ? Icons.repeatOne(21) : Icons.repeat(21);
    repeatBtn.classList.toggle('active', mode !== 'off');
  });

  shuffleBtn?.addEventListener('click', () => {
    const isShuffle = audioEngine.toggleShuffle();
    shuffleBtn.classList.toggle('active', isShuffle);
  });

  heartBtn?.addEventListener('click', async () => {
    if (!audioEngine.currentTrack) return;
    const liked = await Storage.toggleLikeSong(audioEngine.currentTrack);
    heartBtn.classList.toggle('liked', liked);
    heartBtn.innerHTML = Icons.heart(23, liked);
  });

  const onLikedChanged = () => {
    const active = audioEngine.currentTrack;
    if (!active || !heartBtn) return;
    const isNowLiked = Storage.isSongLiked(active.id);
    heartBtn.className = `btn-heart-convenient ${isNowLiked ? 'liked' : ''}`;
    heartBtn.innerHTML = Icons.heart(23, isNowLiked);
  };
  window.addEventListener('melo-liked-changed', onLikedChanged);

  // Navigation, Add to Playlist, Queue & Full Lyrics modal triggers
  container.querySelector('#btn-player-back')?.addEventListener('click', onBack);
  container.querySelector('#btn-player-add-playlist')?.addEventListener('click', () => {
    if (audioEngine.currentTrack) showAddToPlaylistModal(audioEngine.currentTrack);
  });
  lyricsBtn?.addEventListener('click', onOpenLyrics);
  container.querySelector('#btn-player-queue')?.addEventListener('click', () => {
    if (onOpenQueue) onOpenQueue();
  });

  container._cleanupPlayer = () => {
    isPlayerCleanedUp = true;
    if (scrubRafId !== null) cancelAnimationFrame(scrubRafId);
    if (titleMarqueeRaf !== null) cancelAnimationFrame(titleMarqueeRaf);
    titleResizeObserver?.disconnect();
    clearInterval(seekWatchdog);
    clearTimeout(singleTapTimer);
    window.removeEventListener('resize', onPlayerResize);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', endSeeking);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('touchend', endSeeking);
    window.removeEventListener('touchcancel', endSeeking);
    window.removeEventListener('blur', endSeeking);
    artworkStageEl?.removeEventListener('dblclick', onCoverDblClick);
    window.removeEventListener('touchmove', movePlayerGesture);
    window.removeEventListener('mousemove', movePlayerGesture);
    window.removeEventListener('touchend', endPlayerGesture);
    window.removeEventListener('touchcancel', endPlayerGesture);
    window.removeEventListener('mouseup', endPlayerGesture);
    window.removeEventListener('melo-liked-changed', onLikedChanged);
    if (typeof unsubTime === 'function') unsubTime();
    if (typeof unsubPlay === 'function') unsubPlay();
    if (typeof unsubLoad === 'function') unsubLoad();
    if (typeof unsubTrack === 'function') unsubTrack();
    if (typeof unsubQueue === 'function') unsubQueue();
    if (typeof unsubLyricsLoaded === 'function') unsubLyricsLoaded();
    if (typeof unsubLyricsTick === 'function') unsubLyricsTick();
  };
}

function formatTime(sec) {
  if (isNaN(sec) || !isFinite(sec) || sec < 0) return '00:00';
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}
