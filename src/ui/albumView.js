// Dedicated Album & Single Detail View (Exact PC album-detail Parity with Mobile Styling)
import { Icons } from './icons.js';
import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { Storage } from '../services/storage.js';
import { homeFeedService } from '../services/homeFeedService.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import { showTrackActionMenu, bindSwipePlayNext } from '../utils/uiHelpers.js';

export function renderAlbumView(container, { album, artistName = '', audioEngine, onBack, onOpenPlayer, onOpenArtist }) {
  if (typeof container._cleanupAlbum === 'function') {
    container._cleanupAlbum();
  }

  const resolvedArtist = artistName || album?.artist || 'Artist';
  const fallbackCover = album?.cover || DEFAULT_FALLBACK_COVER;
  let isAlbumLoading = true;
  let albumDetails = null;
  let hasAnimatedReveal = false;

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
    const title = albumDetails?.title || album?.title || 'Album';
    const artist = albumDetails?.artist || resolvedArtist;
    const cover = albumDetails?.cover || fallbackCover;
    const subtitle = albumDetails?.subtitle || album?.year || 'Official Release';
    const tracks = albumDetails?.tracks || [];
    const currentId = audioEngine?.currentTrack?.id;
    const isPlaying = audioEngine?.isPlaying;

    const shouldReveal = !isAlbumLoading && !hasAnimatedReveal;
    if (!isAlbumLoading) hasAnimatedReveal = true;

    container.innerHTML = `
      <div class="view view-album active" id="view-album">
        <div class="page-top-bar ambient-top-bar">
          <button type="button" class="btn-circle-nav" id="btn-album-view-back" title="Go Back">
            ${Icons.chevronLeft(20)}
          </button>
          <span class="page-top-title">${title}</span>
          <div style="width: 38px;"></div>
        </div>

        <div class="page-scroll-body page-ambient-scroll">
          <!-- Album Hero Wash -->
          <section class="ambient-hero-band ambient-playlist ${shouldReveal ? 'artist-reveal' : ''}">
            <div class="playlist-ambient-hero">
              <div class="playlist-cover-scalloped">
                <img src="${cover}" alt="${escapeAttr(title)}" class="playlist-cover-img" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
              </div>

              <div class="playlist-hero-meta">
                <span class="playlist-type-pill">Album</span>
                <h1 class="ambient-hero-title">${title}</h1>
                <button type="button" class="album-artist-link-btn" id="btn-album-open-artist" title="View artist profile">
                  ${artist}
                </button>
                <span class="playlist-stats-dot">
                  ${isAlbumLoading ? 'Fetching tracklist...' : `${tracks.length} tracks`} • ${subtitle}
                </span>
              </div>
            </div>

            <div class="ambient-actions-row">
              <button type="button" class="btn-black-pill" id="btn-album-play-all" ${isAlbumLoading || tracks.length === 0 ? 'disabled' : ''}>
                ${Icons.play(16)}
                <span>Play All</span>
              </button>
              <button type="button" class="btn-ceramic-pill" id="btn-album-shuffle" ${isAlbumLoading || tracks.length === 0 ? 'disabled' : ''}>
                ${Icons.shuffle(15)}
                <span>Shuffle</span>
              </button>
            </div>
          </section>

          <div class="page-list-inset">
            ${isAlbumLoading ? `
              <div class="page-loading-center compact">
                <div class="ceramic-spinner"></div>
                <span>Loading full album tracklist...</span>
              </div>
            ` : tracks.length > 0 ? `
              <div class="flat-track-list ${shouldReveal ? 'artist-reveal' : ''}" id="album-tracks-list">
                ${tracks.map((track, idx) => {
                  const isCurrent = currentId === track.id || (track.youtubeId && audioEngine?.currentTrack?.youtubeId === track.youtubeId);
                  const isLiked = Storage.isSongLiked(track.id);
                  const durText = track.durationFormatted || formatTime(track.duration);
                  return `
                    <div class="flat-track-row ${isCurrent ? 'playing' : ''}" data-alb-idx="${idx}">
                      <span class="flat-row-num">
                        ${isCurrent && isPlaying ? `<div class="mini-eq-bars"><span></span><span></span><span></span></div>` : (idx + 1)}
                      </span>
                      <img class="flat-row-thumb" src="${getTrackArtworkUrl(track) || cover}" alt="${escapeAttr(track.title)}" loading="lazy" onerror="this.onerror=null;this.src='${cover}'" />
                      <div class="flat-row-info">
                        <span class="flat-row-title ${isCurrent ? 'active' : ''}">${track.title}</span>
                        <span class="flat-row-sub">${track.artist || artist}</span>
                      </div>
                      <div class="flat-row-trailing">
                        <button type="button" class="btn-row-heart ${isLiked ? 'liked' : ''}" data-alb-like="${idx}" title="Save to Liked">
                          ${Icons.heart(16, isLiked)}
                        </button>
                        <button type="button" class="btn-flat-more" data-alb-idx="${idx}" title="Options">
                          ${Icons.moreVertical(16)}
                        </button>
                        <span class="flat-row-dur">${durText}</span>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            ` : `
              <div class="flat-empty-state">
                <div class="flat-empty-icon">${Icons.music(28)}</div>
                <p class="flat-empty-title">Unable to load album tracklist</p>
                <span class="flat-empty-sub">Try another release or search for songs directly.</span>
              </div>
            `}
          </div>
        </div>
      </div>
    `;

    bindEvents(tracks, artist);
  }

  function bindEvents(tracks, artist) {
    container.querySelector('#btn-album-view-back')?.addEventListener('click', () => {
      if (onBack) onBack();
    });

    container.querySelector('#btn-album-open-artist')?.addEventListener('click', () => {
      if (onOpenArtist) onOpenArtist({ name: artist });
    });

    if (isAlbumLoading) return;

    container.querySelector('#btn-album-play-all')?.addEventListener('click', () => {
      if (tracks.length === 0) return;
      audioEngine.sourceStates.youtube.isShuffle = false;
      audioEngine.setQueue(tracks, 0, true, 'youtube');
      if (onOpenPlayer) onOpenPlayer();
    });

    container.querySelector('#btn-album-shuffle')?.addEventListener('click', () => {
      if (tracks.length === 0) return;
      const rand = Math.floor(Math.random() * tracks.length);
      audioEngine.sourceStates.youtube.isShuffle = true;
      audioEngine.setQueue(tracks, rand, true, 'youtube');
      if (onOpenPlayer) onOpenPlayer();
    });

    container.querySelectorAll('#album-tracks-list .flat-track-row').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.btn-flat-more') || e.target.closest('.btn-row-heart')) return;
        const idx = parseInt(row.dataset.albIdx, 10);
        if (!isNaN(idx) && tracks[idx]) {
          audioEngine.setQueue(tracks, idx, true, 'youtube');
          if (onOpenPlayer) onOpenPlayer();
        }
      });
    });

    container.querySelectorAll('[data-alb-like]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.albLike, 10);
        if (isNaN(idx) || !tracks[idx]) return;
        const liked = await Storage.toggleLikeSong(tracks[idx]);
        btn.classList.toggle('liked', liked);
        btn.innerHTML = Icons.heart(16, liked);
      });
    });

    container.querySelectorAll('.btn-flat-more').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.albIdx, 10);
        if (!isNaN(idx) && tracks[idx]) {
          showTrackActionMenu(tracks[idx], { audioEngine });
        }
      });
    });

    const albListEl = container.querySelector('#album-tracks-list');
    if (albListEl) {
      bindSwipePlayNext(
        albListEl,
        '.flat-track-row',
        (row) => tracks[parseInt(row.dataset.albIdx, 10)],
        { audioEngine }
      );
    }
  }

  const refreshIfReady = () => {
    if (!isAlbumLoading && container.querySelector('#view-album')) {
      renderHtml();
    }
  };
  const onLikedChanged = () => refreshIfReady();
  const unsubTrack = audioEngine?.subscribe('trackChange', refreshIfReady);
  const unsubPlay = audioEngine?.subscribe('playStateChange', refreshIfReady);

  let isUnmounted = false;
  window.addEventListener('melo-liked-changed', onLikedChanged);
  container._cleanupAlbum = () => {
    isUnmounted = true;
    window.removeEventListener('melo-liked-changed', onLikedChanged);
    if (typeof unsubTrack === 'function') unsubTrack();
    if (typeof unsubPlay === 'function') unsubPlay();
  };

  renderHtml();

  homeFeedService.getAlbumDetails(album, resolvedArtist).then(details => {
    if (isUnmounted) return;
    albumDetails = details;
    isAlbumLoading = false;
    if (container.querySelector('#view-album')) {
      renderHtml();
    }
  }).catch(() => {
    if (isUnmounted) return;
    isAlbumLoading = false;
    if (container.querySelector('#view-album')) {
      renderHtml();
    }
  });
}

