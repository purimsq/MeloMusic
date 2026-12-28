// Dedicated Full-Screen Party & Vibe Mix Studio (Google-Clean 3-Step Builder, Mascot Thought-Cloud Curation & 8s Crossfade)
import { Icons } from './icons.js';
import { ARTISTS } from '../data/artists.js';
import { DEFAULT_FALLBACK_COVER, SAMPLE_TRACKS } from '../data/samples.js';
import { Storage } from '../services/storage.js';
import { musicSearchService } from '../services/musicSearchService.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import {
  mixEngine,
  MIX_GENRES,
  FLOW_STYLES,
  MIX_QUICK_PRESETS,
  DEFAULT_MIX_CROSSFADE_SEC,
  inferGenresFromArtists,
  suggestArtistsForGenres,
  suggestMashupPairings
} from '../services/mixEngine.js';
import {
  emitToast,
  escapeHtml,
  renderPlaylistCoverHtml,
  showTrackActionMenu
} from '../utils/uiHelpers.js';

function formatDurationMinSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

function formatTotalRuntime(sec) {
  const totalMin = Math.max(1, Math.round((Number(sec) || 0) / 60));
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return hrs > 0 ? `${hrs}h ${mins}m` : `${totalMin} min`;
}

export function renderMixStudioView(container, { audioEngine, onBack, onOpenPlaylist, onOpenPlayer } = {}) {
  if (!container) return { cleanup: () => {} };
  if (typeof container._mixStudioCleanup === 'function') {
    try { container._mixStudioCleanup(); } catch {}
  }

  const MIN_MIX_ARTISTS = 6;
  const MAX_MIX_ARTISTS = 10;

  let isDisposed = false;
  let stage = 'configure'; // 'configure' | 'generating' | 'preview'
  let setupStep = 1; // 1 = Artists & Presets, 2 = Vibes & Mashups, 3 = Flow & Depth
  let mascotPhase = 'thinking'; // 'thinking' | 'idea' | 'cloud' | 'reveal'
  let progressInfo = { stage: 'Looking for tracks...', pct: 12 };

  const normalizeSeedArtist = (a) => {
    if (typeof a === 'string') {
      const name = a.trim();
      if (!name) return null;
      const match = ARTISTS.find((x) => x.name.toLowerCase() === name.toLowerCase());
      return { name: match?.name || name, genre: match?.genre || '', photo: match?.photo || '' };
    }
    if (a && typeof a === 'object') {
      const name = String(a.name || a.artist || '').trim();
      if (!name) return null;
      const match = ARTISTS.find((x) => x.name.toLowerCase() === name.toLowerCase());
      return {
        name,
        genre: String(a.genre || match?.genre || ''),
        photo: String(a.photo || match?.photo || '')
      };
    }
    return null;
  };

  const userFavArtists = (Array.isArray(Storage.getFavoriteArtists()) ? Storage.getFavoriteArtists() : [])
    .map(normalizeSeedArtist)
    .filter(Boolean);
  const defaultSeeds = userFavArtists.slice(0, 2);

  const state = {
    selectedArtists: defaultSeeds,
    artistQuery: '',
    selectedGenres: inferGenresFromArtists(defaultSeeds).slice(0, 3),
    flowStyle: 'warm-to-peak',
    hiddenGemsLevel: 'balanced',
    discoveryMode: 'blend',
    includeMashups: true,
    trackCount: 25,
    activePresetId: '',
    presetTitle: '',
    presetSignatureQueries: []
  };

  if (state.selectedGenres.length === 0) {
    state.selectedGenres = ['hip-hop', 'rnb'];
  }

  let liveVerifiedArtists = [];
  let isSearchingArtists = false;
  let artistSearchError = '';
  let artistSearchTimer = null;
  let artistSearchSeq = 0;

  let generatedResult = null;
  let mixTitle = '';
  let isSavedPlaylist = false;
  let generateSeq = 0;
  let variationSeed = 0;
  let phaseTimers = [];
  let cloudCovers = SAMPLE_TRACKS.slice(0, 10).map((t) => t.cover).filter(Boolean);
  let activeFlyEl = null;
  let activeFlyAnim = null;
  let tossTimerId = null;
  let activeTossSet = new Set();
  let tossIdx = 0;
  let caughtCount = 0;

  // Individual separated parabolic toss vectors arcing over & down into the open TOP of the cover square
  const TOSS_VECTORS = [
    { sx: -172, sy: 34,  sr: -28, ax: -86, ay: -132, ar: -11, ex: -6 }, // Left flick up
    { sx: 174,  sy: 28,  sr: 28,  ax: 86,  ay: -130, ar: 11,  ex: 6  }, // Right flick up
    { sx: -146, sy: -118, sr: -20, ax: -62, ay: -148, ar: -9,  ex: -4 }, // Top-left lob
    { sx: 146,  sy: -118, sr: 20,  ax: 62,  ay: -148, ar: 9,   ex: 4  }, // Top-right lob
    { sx: -190, sy: -36, sr: -32, ax: -92, ay: -124, ar: -13, ex: -5 }, // Far-left wing toss
    { sx: 190,  sy: -36, sr: 32,  ax: 92,  ay: -124, ar: 13,  ex: 5  }, // Far-right wing toss
    { sx: -58,  sy: -172, sr: -14, ax: -26, ay: -138, ar: -6,  ex: -2 }, // High left-center drop
    { sx: 58,   sy: -172, sr: 14,  ax: 26,  ay: -138, ar: 6,   ex: 2  }, // High right-center drop
    { sx: -158, sy: 76,  sr: -34, ax: -84, ay: -118, ar: -12, ex: -3 }, // Lower-left underhand flick
    { sx: 158,  sy: 72,  sr: 34,  ax: 84,  ay: -118, ar: 12,  ex: 3  }  // Lower-right underhand flick
  ];

  function clearTossSpawner({ removeNodes = true } = {}) {
    if (tossTimerId) {
      clearTimeout(tossTimerId);
      tossTimerId = null;
    }
    if (removeNodes) {
      activeTossSet.forEach((entry) => {
        try { entry.anim?.cancel(); } catch {}
        try { entry.el?.remove(); } catch {}
      });
      activeTossSet.clear();
    }
  }

  function clearActiveFly() {
    if (activeFlyAnim) {
      try { activeFlyAnim.cancel(); } catch {}
      activeFlyAnim = null;
    }
    if (activeFlyEl && activeFlyEl.parentNode) {
      try { activeFlyEl.parentNode.removeChild(activeFlyEl); } catch {}
    }
    activeFlyEl = null;
  }

  function clearPhaseTimers() {
    phaseTimers.forEach((id) => clearTimeout(id));
    phaseTimers = [];
  }

  function getArtistCatalogPool() {
    const query = state.artistQuery.trim();
    const seen = new Set();
    const pool = [];

    const pushArtist = (item) => {
      if (!item?.name) return;
      const key = item.name.trim().toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      pool.push({
        name: item.name,
        genre: item.genre || 'Artist',
        photo: item.photo || ''
      });
    };

    if (query.length >= 2) {
      // Prioritize live verified results from Deezer / iTunes + curated catalog matches
      for (const a of liveVerifiedArtists) pushArtist(a);
      const qLower = query.toLowerCase();
      for (const a of [...userFavArtists, ...ARTISTS]) {
        if (a.name.toLowerCase().includes(qLower) || (a.genre || '').toLowerCase().includes(qLower)) {
          pushArtist(a);
        }
      }
      return pool;
    }

    // Selected artists first, then user's favorites, then genre-matched curated artists
    for (const sel of state.selectedArtists) pushArtist(sel);
    for (const fav of userFavArtists) pushArtist(fav);
    for (const suggested of suggestArtistsForGenres(state.selectedGenres, ARTISTS)) pushArtist(suggested);
    return pool.slice(0, 18);
  }

  function isArtistSelected(name) {
    const key = String(name || '').trim().toLowerCase();
    return state.selectedArtists.some((a) => a.name.trim().toLowerCase() === key);
  }

  function toggleArtist(artistObj) {
    const clean = normalizeSeedArtist(artistObj);
    if (!clean) return;
    const key = clean.name.toLowerCase();
    state.activePresetId = '';
    state.presetTitle = '';
    if (isArtistSelected(clean.name)) {
      state.selectedArtists = state.selectedArtists.filter((a) => a.name.trim().toLowerCase() !== key);
    } else if (state.selectedArtists.length >= MAX_MIX_ARTISTS) {
      emitToast(`Select up to ${MAX_MIX_ARTISTS} seed artists`, false);
      return;
    } else {
      state.selectedArtists = [...state.selectedArtists, clean];
      const inferred = inferGenresFromArtists([clean]);
      for (const gId of inferred) {
        if (!state.selectedGenres.includes(gId) && state.selectedGenres.length < 4) {
          state.selectedGenres = [...state.selectedGenres, gId];
        }
      }
    }
    render();
  }

  let presetHydrateSeq = 0;

  async function hydratePresetPhotos(artistList, seqId) {
    for (const item of artistList) {
      if (item.photo || isDisposed || seqId !== presetHydrateSeq) continue;
      try {
        const res = await musicSearchService.searchArtistsWorldwide(item.name);
        if (isDisposed || seqId !== presetHydrateSeq) return;
        const hit = Array.isArray(res) && res[0];
        if (hit?.photo) {
          const targetName = item.name.toLowerCase();
          state.selectedArtists = state.selectedArtists.map((sel) =>
            sel.name.toLowerCase() === targetName && !sel.photo
              ? { ...sel, photo: hit.photo, genre: sel.genre || hit.genre }
              : sel
          );
          if (stage === 'configure' && setupStep === 1) {
            renderArtistResultsSection();
          }
        }
      } catch {}
    }
  }

  function applyQuickPreset(presetId) {
    const preset = MIX_QUICK_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    presetHydrateSeq += 1;

    if (state.activePresetId === preset.id) {
      state.activePresetId = '';
      state.presetTitle = '';
      state.presetSignatureQueries = [];
      state.selectedArtists = [...defaultSeeds];
      state.selectedGenres = inferGenresFromArtists(defaultSeeds).slice(0, 3);
      if (state.selectedGenres.length === 0) state.selectedGenres = ['hip-hop', 'rnb'];
      render();
      return;
    }

    const hydratedArtists = preset.artists
      .map(normalizeSeedArtist)
      .filter(Boolean)
      .slice(0, MAX_MIX_ARTISTS);

    state.activePresetId = preset.id;
    state.presetTitle = preset.label;
    state.presetSignatureQueries = Array.isArray(preset.signatureQueries) ? [...preset.signatureQueries] : [];
    state.selectedArtists = hydratedArtists;
    state.selectedGenres = [...preset.genres].slice(0, 4);
    state.flowStyle = preset.flowStyle;
    state.hiddenGemsLevel = preset.hiddenGemsLevel;
    state.discoveryMode = preset.discoveryMode;
    state.includeMashups = preset.includeMashups;
    state.artistQuery = '';
    liveVerifiedArtists = [];
    artistSearchError = '';
    render();

    hydratePresetPhotos(hydratedArtists, presetHydrateSeq);
  }

  function triggerLiveArtistSearch(queryText) {
    clearTimeout(artistSearchTimer);
    const trimmed = String(queryText || '').trim();
    artistSearchError = '';
    if (trimmed.length < 2) {
      liveVerifiedArtists = [];
      isSearchingArtists = false;
      renderArtistResultsSection();
      return;
    }

    const mySeq = ++artistSearchSeq;
    isSearchingArtists = true;
    renderArtistResultsSection();

    artistSearchTimer = setTimeout(async () => {
      try {
        const res = await musicSearchService.searchArtistsWorldwide(trimmed);
        if (isDisposed || mySeq !== artistSearchSeq) return;
        liveVerifiedArtists = Array.isArray(res) ? res.slice(0, 12) : [];
        isSearchingArtists = false;
        if (liveVerifiedArtists.length === 0 && getArtistCatalogPool().length === 0) {
          artistSearchError = `No verified artist found for "${trimmed}"`;
        }
        renderArtistResultsSection();
      } catch {
        if (isDisposed || mySeq !== artistSearchSeq) return;
        isSearchingArtists = false;
        renderArtistResultsSection();
      }
    }, 260);
  }

  function pulseCollectorCatch(coverSrc, seqId) {
    if (isDisposed || seqId !== generateSeq || stage !== 'generating') return;
    const sqEl = container.querySelector('#mix-collector-square');
    const pulseRing = container.querySelector('.mix-collector-pulse-ring');
    const collectorGrid = container.querySelector('#mix-collector-grid');

    if (sqEl && typeof sqEl.animate === 'function') {
      try {
        sqEl.animate(
          [
            { transform: 'translate3d(0, 0, 0) scale(1, 1)' },
            { transform: 'translate3d(0, 4.5px, 0) scale(1.035, 0.965)' },
            { transform: 'translate3d(0, -1px, 0) scale(0.99, 1.01)' },
            { transform: 'translate3d(0, 0, 0) scale(1, 1)' }
          ],
          { duration: 290, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      } catch {}
    }

    if (pulseRing && typeof pulseRing.animate === 'function') {
      try {
        pulseRing.animate(
          [
            { transform: 'scale(0.96)', opacity: 0.72 },
            { transform: 'scale(1.38)', opacity: 0 }
          ],
          { duration: 520, easing: 'ease-out' }
        );
      } catch {}
    }

    if (collectorGrid && coverSrc && coverSrc !== DEFAULT_FALLBACK_COVER) {
      const tiles = collectorGrid.querySelectorAll('.mix-collector-tile');
      const slot = caughtCount % Math.max(1, tiles.length);
      caughtCount += 1;
      const tile = tiles[slot];
      if (tile) {
        const img = tile.querySelector('img');
        if (img && img.getAttribute('src') !== coverSrc) {
          img.setAttribute('src', coverSrc);
        }
        tile.classList.add('is-filled');
      }
    }
  }

  function spawnTossedCover(seqId) {
    if (isDisposed || seqId !== generateSeq || stage !== 'generating') return;
    const incomingStage = container.querySelector('#mix-incoming-covers');
    if (!incomingStage) return;

    const pool = cloudCovers.length > 0 ? cloudCovers : [DEFAULT_FALLBACK_COVER];
    const src = pool[tossIdx % pool.length] || DEFAULT_FALLBACK_COVER;
    const v = TOSS_VECTORS[tossIdx % TOSS_VECTORS.length];
    tossIdx += 1;

    const el = document.createElement('div');
    el.className = 'mix-tossed-cover';
    const img = document.createElement('img');
    img.referrerPolicy = 'no-referrer';
    img.alt = '';
    img.src = src;
    img.onerror = () => {
      img.onerror = null;
      img.src = DEFAULT_FALLBACK_COVER;
    };
    el.appendChild(img);
    incomingStage.appendChild(el);

    const entry = { el, anim: null };
    activeTossSet.add(entry);

    const cleanupToss = () => {
      activeTossSet.delete(entry);
      try { el.remove(); } catch {}
    };

    if (typeof el.animate === 'function') {
      try {
        entry.anim = el.animate(
          [
            {
              opacity: 0,
              transform: `translate3d(${v.sx}px, ${v.sy}px, 0) scale(0.9) rotate(${v.sr}deg)`,
              offset: 0
            },
            {
              opacity: 1,
              transform: `translate3d(${Math.round(v.sx * 0.72)}px, ${Math.round((v.sy + v.ay) * 0.5)}px, 0) scale(1.04) rotate(${Math.round(v.sr * 0.65)}deg)`,
              offset: 0.2
            },
            {
              opacity: 1,
              transform: `translate3d(${v.ax}px, ${v.ay}px, 0) scale(1) rotate(${v.ar}deg)`,
              offset: 0.52
            },
            {
              opacity: 1,
              transform: `translate3d(${v.ex}px, -68px, 0) scale(0.84) rotate(${Math.round(v.ar * 0.3)}deg)`,
              offset: 0.78
            },
            {
              opacity: 0,
              transform: 'translate3d(0px, 16px, 0) scale(0.68) rotate(0deg)',
              offset: 1
            }
          ],
          {
            duration: 940,
            easing: 'cubic-bezier(0.28, 0.62, 0.42, 0.96)',
            fill: 'forwards'
          }
        );
        entry.anim.onfinish = cleanupToss;
        phaseTimers.push(setTimeout(() => pulseCollectorCatch(src, seqId), 700));
        phaseTimers.push(setTimeout(cleanupToss, 980));
        return;
      } catch {}
    }

    cleanupToss();
  }

  function startTossLoop(seqId) {
    clearTossSpawner();
    const tick = () => {
      if (isDisposed || seqId !== generateSeq || stage !== 'generating' || mascotPhase === 'reveal') return;
      spawnTossedCover(seqId);
      tossTimerId = setTimeout(tick, 440);
    };
    tick();
  }

  function updateCloudCoverNodes(covers) {
    if (!Array.isArray(covers) || covers.length === 0) return;
    cloudCovers = covers;
    for (const src of covers.slice(0, 12)) {
      if (src && typeof Image !== 'undefined') {
        const pre = new Image();
        pre.referrerPolicy = 'no-referrer';
        pre.src = src;
      }
    }
  }

  function runCollectorFlipTransition(startRect, tracks, seqId) {
    clearActiveFly();
    const previewArt = container.querySelector('#mix-preview-art');
    if (!startRect || !startRect.width || !previewArt) {
      previewArt?.classList.remove('is-flip-waiting');
      return;
    }

    const endRect = previewArt.getBoundingClientRect();
    if (!endRect || !endRect.width || !endRect.height) {
      previewArt.classList.remove('is-flip-waiting');
      return;
    }

    const flyEl = document.createElement('div');
    flyEl.className = 'mix-hero-fly-cover';
    flyEl.innerHTML = renderPlaylistCoverHtml({ title: mixTitle || 'Custom Mix', tracks }, { isHero: false });
    flyEl.style.left = `${startRect.left}px`;
    flyEl.style.top = `${startRect.top}px`;
    flyEl.style.width = `${startRect.width}px`;
    flyEl.style.height = `${startRect.height}px`;
    document.body.appendChild(flyEl);
    activeFlyEl = flyEl;

    const dx = endRect.left - startRect.left;
    const dy = endRect.top - startRect.top;
    const endScale = endRect.width / startRect.width;

    const finalizeFly = () => {
      if (isDisposed || seqId !== generateSeq) return;
      const liveArt = container.querySelector('#mix-preview-art');
      if (liveArt) liveArt.classList.remove('is-flip-waiting');
      clearActiveFly();
    };

    if (typeof flyEl.animate === 'function') {
      try {
        activeFlyAnim = flyEl.animate(
          [
            {
              transform: 'translate3d(0, 0, 0) scale(1)',
              borderRadius: '20px',
              boxShadow: '0 22px 46px rgba(0, 0, 0, 0.2)'
            },
            {
              transform: `translate3d(${dx}px, ${dy}px, 0) scale(${endScale})`,
              borderRadius: '16px',
              boxShadow: '0 8px 22px rgba(0, 0, 0, 0.14)'
            }
          ],
          {
            duration: 580,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'forwards'
          }
        );
        activeFlyAnim.onfinish = finalizeFly;
        phaseTimers.push(setTimeout(finalizeFly, 640));
        return;
      } catch {}
    }

    flyEl.style.transition = 'transform 560ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 560ms ease';
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (isDisposed || seqId !== generateSeq) return;
        flyEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${endScale})`;
        flyEl.style.borderRadius = '16px';
      });
    });
    phaseTimers.push(setTimeout(finalizeFly, 600));
  }

  async function runGenerate({ isRegenerate = false } = {}) {
    if (state.selectedArtists.length === 0 && state.selectedGenres.length === 0) {
      emitToast('Pick at least one artist or genre first', false);
      return;
    }
    clearActiveFly();
    clearTossSpawner();
    clearPhaseTimers();
    const mySeq = ++generateSeq;
    stage = 'generating';
    mascotPhase = 'thinking';
    tossIdx = 0;
    caughtCount = 0;
    progressInfo = { stage: 'Gathering tracks from everywhere...', pct: 12 };
    isSavedPlaylist = false;

    const seedCovers = [
      ...state.selectedArtists.map((a) => a.photo).filter(Boolean),
      ...Storage.getLikedSongs().slice(0, 10).map((t) => t.cover || getTrackArtworkUrl(t)).filter(Boolean),
      ...SAMPLE_TRACKS.slice(0, 8).map((t) => t.cover).filter(Boolean)
    ];
    if (seedCovers.length > 0) {
      cloudCovers = [...new Set(seedCovers)].slice(0, 12);
    }

    render();

    const startedAt = Date.now();

    phaseTimers.push(setTimeout(() => {
      if (isDisposed || mySeq !== generateSeq || stage !== 'generating') return;
      mascotPhase = 'idea';
      applyMascotPhaseClass();
      startTossLoop(mySeq);
    }, isRegenerate ? 450 : 650));

    phaseTimers.push(setTimeout(() => {
      if (isDisposed || mySeq !== generateSeq || stage !== 'generating') return;
      mascotPhase = 'cloud';
      applyMascotPhaseClass();
    }, isRegenerate ? 900 : 1250));

    try {
      const activePreset = MIX_QUICK_PRESETS.find((p) => p.id === state.activePresetId) || null;
      const result = await mixEngine.generateMix({
        artists: state.selectedArtists,
        genres: state.selectedGenres,
        hiddenGemsLevel: state.hiddenGemsLevel,
        discoveryMode: state.discoveryMode,
        includeMashups: state.includeMashups,
        flowStyle: state.flowStyle,
        trackCount: state.trackCount,
        variationSeed,
        presetTitle: state.presetTitle,
        presetId: state.activePresetId,
        signatureQueries: Array.isArray(state.presetSignatureQueries) && state.presetSignatureQueries.length > 0
          ? state.presetSignatureQueries
          : (activePreset?.signatureQueries || [])
      }, {
        onProgress: (info) => {
          if (isDisposed || mySeq !== generateSeq) return;
          const labelText = info?.stage === 'Ready' ? 'Putting finishing touches...' : info.stage;
          progressInfo = { ...info, stage: labelText };
          const lbl = container.querySelector('#mix-gen-stage-lbl');
          if (lbl) lbl.textContent = labelText;
        },
        onCoversDiscovered: (covers) => {
          if (isDisposed || mySeq !== generateSeq || stage !== 'generating') return;
          updateCloudCoverNodes(covers);
        }
      });

      if (isDisposed || mySeq !== generateSeq) return;
      if (!result?.tracks?.length) {
        clearPhaseTimers();
        stage = 'configure';
        emitToast('Could not find enough playable tracks. Try adding another artist or vibe.', false);
        render();
        return;
      }

      // Preload first 6 covers while thought-cloud animation finishes so Result reveals crisp artwork
      for (const t of result.tracks.slice(0, 6)) {
        const u = t.cover || getTrackArtworkUrl(t);
        if (u && typeof Image !== 'undefined') {
          const img = new Image();
          img.referrerPolicy = 'no-referrer';
          img.src = u;
        }
      }

      // Longer individual cover-tossing showcase so user clearly sees covers tossed in from every angle
      const minShowcaseMs = isRegenerate ? 3400 : 4800;
      const remainingWait = Math.max(0, minShowcaseMs - (Date.now() - startedAt));
      if (remainingWait > 0) {
        await new Promise((r) => setTimeout(r, remainingWait));
      }
      if (isDisposed || mySeq !== generateSeq) return;

      // Stop launching new tosses, let the last in-flight cover drop cleanly into the open top
      clearTossSpawner({ removeNodes: false });
      await new Promise((r) => setTimeout(r, 420));
      if (isDisposed || mySeq !== generateSeq) return;
      clearTossSpawner({ removeNodes: true });

      generatedResult = result;
      mixTitle = result.title;

      // Seal the Collector Square with the finished 2x2 Mix artwork
      const collectorFinal = container.querySelector('#mix-collector-final');
      if (collectorFinal) {
        collectorFinal.innerHTML = renderPlaylistCoverHtml({ title: mixTitle, tracks: result.tracks }, { isHero: false });
        collectorFinal.classList.add('is-sealed');
      }
      const cloudLbl = container.querySelector('#mix-gen-stage-lbl');
      if (cloudLbl) cloudLbl.textContent = `${result.tracks.length} tracks ready!`;

      mascotPhase = 'reveal';
      applyMascotPhaseClass();

      // Give the finished sealed cover a clean 1-second showcase beat before gliding to the top-left slot
      await new Promise((r) => setTimeout(r, 1000));
      if (isDisposed || mySeq !== generateSeq) return;

      const collectorEl = container.querySelector('#mix-collector-square');
      const startRect = collectorEl ? collectorEl.getBoundingClientRect() : null;

      stage = 'preview';
      render({ waitingFlip: Boolean(startRect && startRect.width > 0) });

      if (startRect && startRect.width > 0) {
        runCollectorFlipTransition(startRect, result.tracks, mySeq);
      }
    } catch (err) {
      if (isDisposed || mySeq !== generateSeq) return;
      clearPhaseTimers();
      stage = 'configure';
      emitToast(err?.message || 'Mix generation failed', false);
      render();
    }
  }

  function applyMascotPhaseClass() {
    const stageEl = container.querySelector('#mix-curator-stage');
    if (!stageEl) return;
    stageEl.classList.remove('phase-thinking', 'phase-idea', 'phase-cloud', 'phase-reveal');
    stageEl.classList.add(`phase-${mascotPhase}`);
  }

  function renderArtistResultsHtml() {
    const pool = getArtistCatalogPool();
    if (isSearchingArtists && pool.length === 0) {
      return `
        <div class="mix-artist-status">
          <div class="spinner small" style="width:16px;height:16px;border-width:2px;"></div>
          <span>Checking verified artists...</span>
        </div>
      `;
    }
    if (artistSearchError && pool.length === 0) {
      return `<div class="mix-artist-status is-empty">${escapeHtml(artistSearchError)}</div>`;
    }
    if (pool.length === 0) {
      return `<div class="mix-artist-status is-empty">Search any real artist above to start blending.</div>`;
    }

    return `
      <div class="mix-artist-grid">
        ${pool.map((a) => {
          const active = isArtistSelected(a.name);
          const initials = (a.name[0] || 'A').toUpperCase();
          return `
            <button type="button" class="mix-artist-pill ${active ? 'active' : ''}" data-mix-artist="${escapeHtml(a.name)}" data-mix-genre="${escapeHtml(a.genre)}" data-mix-photo="${escapeHtml(a.photo)}">
              <span class="mix-artist-avatar">
                <span>${escapeHtml(initials)}</span>
                ${a.photo ? `<img src="${escapeHtml(a.photo)}" alt="" loading="lazy" onerror="this.remove()" />` : ''}
              </span>
              <span class="mix-artist-text">
                <strong>${escapeHtml(a.name)}</strong>
                <span>${escapeHtml(a.genre || 'Artist')}</span>
              </span>
            </button>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderArtistResultsSection() {
    const slot = container.querySelector('#mix-artist-results-slot');
    if (!slot) return;
    slot.innerHTML = renderArtistResultsHtml();
    slot.querySelectorAll('[data-mix-artist]').forEach((btn) => {
      btn.addEventListener('click', () => {
        toggleArtist({
          name: btn.dataset.mixArtist,
          genre: btn.dataset.mixGenre || '',
          photo: btn.dataset.mixPhoto || ''
        });
      });
    });
  }

  function renderStepBodyHtml() {
    const inferredGenres = new Set(inferGenresFromArtists(state.selectedArtists));
    const mashupSuggestions = suggestMashupPairings(state.selectedArtists, state.selectedGenres);

    if (setupStep === 1) {
      const selCount = state.selectedArtists.length;
      const activePreset = MIX_QUICK_PRESETS.find((p) => p.id === state.activePresetId) || null;
      return `
        <div class="mix-step-head">
          <h1 class="mix-step-title">Who are you mixing?</h1>
          <p class="mix-step-sub">Select at least ${MIN_MIX_ARTISTS} verified artists or tap a quick mix below.</p>
        </div>

        <div class="mix-quick-presets-wrap">
          <div class="mix-quick-presets-label">QUICK PICKS</div>
          <div class="mix-quick-presets-row" role="list">
            ${MIX_QUICK_PRESETS.map((p) => `
              <button type="button" class="mix-preset-chip ${state.activePresetId === p.id ? 'active' : ''}" data-mix-preset="${p.id}">
                <span class="mix-preset-title">${escapeHtml(p.label)}</span>
                <span class="mix-preset-sub">${escapeHtml(p.sub)}</span>
              </button>
            `).join('')}
          </div>
        </div>

        ${activePreset ? `
          <div class="mix-preset-assist-bar">
            <div class="mix-preset-assist-copy">
              <strong>${escapeHtml(activePreset.label)} ready</strong>
              <span>${activePreset.artists.length} artists &amp; ${activePreset.genres.length} vibes configured</span>
            </div>
            <button type="button" class="mix-preset-go-btn" id="btn-mix-preset-instant">Create Now</button>
          </div>
        ` : ''}

        <div class="mix-artist-search-wrap">
          <input type="text" id="mix-artist-search-input" value="${escapeHtml(state.artistQuery)}" placeholder="Search real artists..." autocomplete="off" />
          ${isSearchingArtists ? `<div class="spinner small" style="width:14px;height:14px;border-width:2px;"></div>` : ''}
          ${state.artistQuery ? `<button type="button" class="mix-clear-input-btn" id="btn-clear-mix-artist-search">Clear</button>` : ''}
        </div>

        ${selCount > 0 ? `
          <div class="mix-selected-summary">
            <span class="mix-selected-count ${selCount >= MIN_MIX_ARTISTS ? 'is-ready' : ''}">
              ${selCount >= MIN_MIX_ARTISTS ? `${selCount} selected ✓` : `${selCount}/${MIN_MIX_ARTISTS} minimum`}
            </span>
            <div class="mix-selected-names">
              ${state.selectedArtists.map((a) => `
                <button type="button" class="mix-selected-tag" data-remove-artist="${escapeHtml(a.name)}">
                  ${escapeHtml(a.name)} ×
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <div id="mix-artist-results-slot">
          ${renderArtistResultsHtml()}
        </div>

        ${state.selectedArtists.length > 0 ? `
          <div class="mix-hint-strip">
            <div class="mix-hint-label">SUGGESTED VIBES &amp; MASHUPS</div>
            <div class="mix-hint-text">${escapeHtml(mashupSuggestions.slice(0, 2).join(' · '))}</div>
          </div>
        ` : ''}
      `;
    }

    if (setupStep === 2) {
      return `
        <div class="mix-step-head">
          <h1 class="mix-step-title">Choose your vibes</h1>
          <p class="mix-step-sub">We highlighted genres matching your artists—pick up to 4 to blend seamlessly.</p>
        </div>

        <div class="mix-chip-cloud">
          ${MIX_GENRES.map((g) => {
            const active = state.selectedGenres.includes(g.id);
            const matched = inferredGenres.has(g.id);
            return `
              <button type="button" class="mix-select-chip ${active ? 'active' : ''} ${matched && !active ? 'is-suggested' : ''}" data-mix-genre-id="${g.id}">
                <span>${escapeHtml(g.label)}</span>
                ${matched && !active ? '<span class="mix-match-dot" title="Matches your artists"></span>' : ''}
              </button>
            `;
          }).join('')}
        </div>

        <div class="mix-toggle-card ${state.includeMashups ? 'on' : ''}" id="btn-mix-toggle-mashups" role="button" tabindex="0">
          <div class="mix-toggle-text">
            <strong>Include DJ Mashups &amp; Edits</strong>
            <span>Blend real artist mashups between genre switches</span>
          </div>
          <span class="mix-switch"><span class="mix-switch-knob"></span></span>
        </div>

        ${state.includeMashups ? `
          <div class="mix-hint-strip">
            <div class="mix-hint-label">MASHUPS WE CAN WEAVE IN</div>
            <div class="mix-hint-tags">
              ${mashupSuggestions.map((s) => `<span class="mix-hint-pill">${escapeHtml(s)}</span>`).join('')}
            </div>
          </div>
        ` : ''}
      `;
    }

    return `
      <div class="mix-step-head">
        <h1 class="mix-step-title">Shape the flow</h1>
        <p class="mix-step-sub">Smooth ${DEFAULT_MIX_CROSSFADE_SEC}s crossfade transitions are active automatically.</p>
      </div>

      <section class="mix-clean-group">
        <div class="mix-group-lbl">ENERGY CURVE</div>
        <div class="mix-flow-grid">
          ${FLOW_STYLES.map((f) => `
            <button type="button" class="mix-flow-card ${state.flowStyle === f.id ? 'active' : ''}" data-flow-id="${f.id}">
              <strong>${escapeHtml(f.label)}</strong>
              <span>${escapeHtml(f.desc)}</span>
            </button>
          `).join('')}
        </div>
      </section>

      <section class="mix-clean-group">
        <div class="mix-group-lbl">HITS VS. HIDDEN GEMS</div>
        <div class="mix-segmented-row">
          <button type="button" class="mix-seg-btn ${state.hiddenGemsLevel === 'crowd' ? 'active' : ''}" data-gems="crowd">Crowd Hits</button>
          <button type="button" class="mix-seg-btn ${state.hiddenGemsLevel === 'balanced' ? 'active' : ''}" data-gems="balanced">Balanced</button>
          <button type="button" class="mix-seg-btn ${state.hiddenGemsLevel === 'gems' ? 'active' : ''}" data-gems="gems">Hidden Gems</button>
        </div>
      </section>

      <section class="mix-clean-group">
        <div class="mix-group-lbl">MIX LENGTH</div>
        <div class="mix-segmented-row">
          ${[15, 25, 40].map((cnt) => `
            <button type="button" class="mix-seg-btn ${state.trackCount === cnt ? 'active' : ''}" data-count="${cnt}">
              ${cnt} songs
            </button>
          `).join('')}
        </div>
      </section>

      <div class="mix-toggle-card ${state.discoveryMode === 'blend' ? 'on' : ''}" id="btn-mix-toggle-discovery" role="button" tabindex="0">
        <div class="mix-toggle-text">
          <strong>Discover similar-vibe artists</strong>
          <span>Mix in fresh tracks from compatible artists</span>
        </div>
        <span class="mix-switch"><span class="mix-switch-knob"></span></span>
      </div>
    `;
  }

  function renderGeneratingHtml() {
    const quadrantTiles = Array.from({ length: 4 }, (_, qIdx) => {
      const tileSrc = cloudCovers[qIdx];
      const hasCover = Boolean(tileSrc && tileSrc !== DEFAULT_FALLBACK_COVER);
      return `
        <div class="mix-collector-tile q-${qIdx}">
          <img src="${escapeHtml(hasCover ? tileSrc : DEFAULT_FALLBACK_COVER)}" referrerpolicy="no-referrer" alt="" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
        </div>
      `;
    }).join('');

    return `
      <div class="mix-curator-stage phase-${mascotPhase}" id="mix-curator-stage">
        <!-- Soft drifting launch-splash ceramic background & acoustic contours -->
        <div class="mix-ambient-clouds" aria-hidden="true">
          <div class="muse-splash-cloud mix-amb-c1"></div>
          <div class="muse-splash-cloud mix-amb-c2"></div>
          <svg class="mix-splash-contours" viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice" fill="none">
            <circle cx="200" cy="400" r="145" stroke="rgba(0,0,0,0.04)" stroke-width="1" stroke-dasharray="4 6" />
            <circle cx="200" cy="400" r="220" stroke="rgba(30,114,39,0.045)" stroke-width="1" />
            <path d="M -30 520 Q 130 440 250 500 T 440 450" stroke="rgba(0,0,0,0.04)" stroke-width="1.2" fill="none" />
          </svg>
        </div>

        <!-- Proportionally scaled diorama so Open-Top Cover Sleeve + Muse fit cleanly on every device -->
        <div class="mix-curator-diorama">
          <!-- Open-Top Cover Collector Sleeve: individual covers tossed from every side drop cleanly into its open top -->
          <div class="mix-collector-zone">
            <div class="mix-collector-halo" aria-hidden="true"></div>
            <div class="mix-collector-back-rim" aria-hidden="true"></div>

            <div class="mix-incoming-covers" id="mix-incoming-covers" aria-hidden="true"></div>

            <div class="mix-collector-pulse-ring" aria-hidden="true"></div>

            <div class="mix-collector-square" id="mix-collector-square">
              <div class="mix-collector-grid" id="mix-collector-grid">
                ${quadrantTiles}
              </div>
              <div class="mix-collector-final" id="mix-collector-final"></div>
              <img src="/icons/logo-badge-splash.png" alt="" class="mix-collector-badge" />
            </div>
          </div>

          <!-- Clean Hand-Free Launch-Splash MUSE 3D Logo Character -->
          <div class="mix-mascot-wrap">
            <div class="mix-eureka-burst" aria-hidden="true">
              <span class="spark-ray r1"></span>
              <span class="spark-ray r2"></span>
              <span class="spark-ray r3"></span>
              <svg class="eureka-note" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z" />
              </svg>
            </div>

            <div class="mix-char-pose">
              <div class="mix-char-hop">
                <div class="mix-char-breathe">
                  <div class="mix-char-rig">
                    <img src="/icons/logo-character-body.png" alt="MUSE" class="mix-char-body" />
                    <svg class="mix-char-face" viewBox="0 0 162 162" aria-hidden="true">
                      <!-- Exact Splashscreen Cheeks -->
                      <ellipse cx="54" cy="95" rx="8.5" ry="4.8" fill="#FF7B89" opacity="0.6" />
                      <ellipse cx="112" cy="95" rx="8.5" ry="4.8" fill="#FF7B89" opacity="0.6" />

                      <!-- Exact Splashscreen Eyes (blink centered at y=79 with zero drop) -->
                      <g class="mix-eyelids">
                        <circle cx="63" cy="79" r="10.2" fill="#FFFFFF" />
                        <circle cx="103" cy="79" r="10.2" fill="#FFFFFF" />
                        <g class="mix-face-pupils">
                          <circle cx="63" cy="79" r="5.4" fill="#0E0E12" />
                          <circle cx="61" cy="76.5" r="2.2" fill="#FFFFFF" />
                          <circle cx="103" cy="79" r="5.4" fill="#0E0E12" />
                          <circle cx="101" cy="76.5" r="2.2" fill="#FFFFFF" />
                        </g>
                      </g>

                      <!-- Curious 'ooh' Thinking Mouth -> Warm Splash White Smile -->
                      <ellipse class="mix-mouth-ooh" cx="83" cy="103" rx="4.8" ry="5.8" fill="#FFFFFF" />
                      <path class="mix-mouth-smile" d="M 69 99 Q 83 113 97 99" fill="none" stroke="#FFFFFF" stroke-width="3.8" stroke-linecap="round" />
                    </svg>
                  </div>
                </div>
              </div>
            </div>

            <div class="mix-char-shadow" aria-hidden="true"></div>
          </div>

          <p class="mix-gen-sub" id="mix-gen-stage-lbl">${escapeHtml(progressInfo.stage)}</p>
        </div>
      </div>
    `;
  }

  function renderPreviewHtml({ waitingFlip = false } = {}) {
    const tracks = generatedResult?.tracks || [];
    const totalDurSec = tracks.reduce((acc, t) => acc + (Number(t?.duration) || 200), 0);

    return `
      <div class="mix-studio-scroll ${waitingFlip ? 'is-preview-cascade' : 'is-preview-reveal'}">
        <div class="mix-preview-hero">
          <div class="mix-preview-art ${waitingFlip ? 'is-flip-waiting' : ''}" id="mix-preview-art">
            ${renderPlaylistCoverHtml({ title: mixTitle || 'Custom Mix', tracks }, { isHero: false })}
          </div>
          <div class="mix-preview-meta">
            <input type="text" class="mix-title-input" id="mix-title-input" value="${escapeHtml(mixTitle)}" maxlength="90" aria-label="Mix name" />
            <div class="mix-preview-stats">
              ${tracks.length} songs · ${formatTotalRuntime(totalDurSec)}
            </div>
            <div class="mix-preview-actions-inline">
              <button type="button" class="mix-tool-pill" id="btn-mix-regenerate">
                ${Icons.sync(13)}
                <span>Regenerate</span>
              </button>
            </div>
          </div>
        </div>

        <div class="mix-track-list" id="mix-preview-track-list">
          ${tracks.map((track, idx) => {
            const ytVid = String(track.youtubeId || track.videoId || '').trim();
            const ytFb = /^[a-zA-Z0-9_-]{11}$/.test(ytVid) ? `https://i.ytimg.com/vi/${ytVid}/hqdefault.jpg` : DEFAULT_FALLBACK_COVER;
            const art = track.cover || getTrackArtworkUrl(track) || ytFb;
            const isLiked = Storage.isSongLiked(track.id);
            const albumPart = track.album && track.album !== track.title ? ` • ${track.album}` : '';
            const subLine = `${track.artist || 'Artist'}${albumPart}`;
            return `
              <div class="mix-track-row yt-qp-row mix-qp-card" data-mix-idx="${idx}" style="--row-i:${Math.min(idx, 14)};">
                <img src="${escapeHtml(art)}" alt="" class="yt-qp-thumb mix-qp-thumb" referrerpolicy="no-referrer" loading="${idx < 12 ? 'eager' : 'lazy'}" data-fb="${escapeHtml(ytFb)}" onerror="if(this.dataset.fb && this.src!==this.dataset.fb){this.src=this.dataset.fb;this.dataset.fb='';}else{this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}';}" />
                <div class="yt-qp-meta">
                  <div class="yt-qp-title">${escapeHtml(track.title)}</div>
                  <div class="yt-qp-artist">${escapeHtml(subLine)}</div>
                </div>
                <span class="yt-qp-dur">${formatDurationMinSec(track.duration || 200)}</span>
                <button type="button" class="btn-row-heart mix-row-heart-btn ${isLiked ? 'liked' : ''}" data-like-idx="${idx}" title="${isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}">
                  ${Icons.heart(16, isLiked)}
                </button>
                <button type="button" class="btn-flat-more mix-row-more-btn" data-more-idx="${idx}" title="More options">
                  ${Icons.moreVertical(16)}
                </button>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="mix-bottom-dock has-dual">
        <button type="button" class="mix-save-btn ${isSavedPlaylist ? 'is-saved' : ''}" id="btn-mix-save-playlist">
          <span>${isSavedPlaylist ? 'Saved to Library' : 'Save Playlist'}</span>
        </button>
        <button type="button" class="btn-black-pill mix-play-btn" id="btn-mix-play-queue">
          <span>Play Mix</span>
        </button>
      </div>
    `;
  }

  function renderConfigureChromeHtml() {
    const pct = Math.round((setupStep / 3) * 100);
    const remainingArtists = Math.max(0, MIN_MIX_ARTISTS - state.selectedArtists.length);
    const isStep1Blocked = setupStep === 1 && remainingArtists > 0;
    return `
      <div class="mix-step-progress-bar">
        <div class="mix-step-progress-fill" style="width: ${pct}%;"></div>
      </div>

      <div class="mix-studio-scroll">
        ${renderStepBodyHtml()}
      </div>

      <div class="mix-bottom-dock ${setupStep > 1 ? 'has-dual' : ''}">
        ${setupStep > 1 ? `
          <button type="button" class="mix-save-btn" id="btn-mix-prev-step">Back</button>
        ` : ''}
        ${setupStep < 3 ? `
          <button type="button" class="btn-black-pill mix-play-btn" id="btn-mix-next-step" ${isStep1Blocked ? 'disabled aria-disabled="true"' : ''}>
            ${isStep1Blocked
              ? `Select ${remainingArtists} More Artist${remainingArtists === 1 ? '' : 's'} (${state.selectedArtists.length}/${MIN_MIX_ARTISTS})`
              : 'Continue'}
          </button>
        ` : `
          <button type="button" class="btn-black-pill mix-play-btn" id="btn-mix-generate">Create Mix</button>
        `}
      </div>
    `;
  }

  function render({ waitingFlip = false } = {}) {
    if (isDisposed) return;
    const prevScroll = container.querySelector('.mix-studio-scroll')?.scrollTop || 0;

    container.innerHTML = `
      <section class="view view-mix-studio active" id="view-mix-studio">
        <div class="page-top-bar ambient-top-bar mix-top-bar">
          <div style="display:flex;align-items:center;gap:12px;">
            <button type="button" class="btn-circle-nav" id="btn-mix-back" title="${stage === 'preview' ? 'Back to Home' : 'Back'}">
              ${Icons.chevronLeft(20)}
            </button>
            <div>
              <h2 class="page-title">Mix Studio</h2>
            </div>
          </div>
          ${stage === 'configure' ? `
            <span class="mix-step-counter">Step ${setupStep} of 3</span>
          ` : ''}
        </div>

        <div class="mix-studio-body">
          ${stage === 'generating'
            ? renderGeneratingHtml()
            : stage === 'preview'
            ? renderPreviewHtml({ waitingFlip })
            : renderConfigureChromeHtml()}
        </div>
      </section>
    `;

    bindEvents();
    const nextScroll = container.querySelector('.mix-studio-scroll');
    if (nextScroll && prevScroll > 0 && stage === 'configure') {
      nextScroll.scrollTop = prevScroll;
    }
  }

  function bindEvents() {
    container.querySelector('#btn-mix-back')?.addEventListener('click', () => {
      if (stage === 'generating') {
        clearPhaseTimers();
        generateSeq += 1;
        stage = 'configure';
        render();
        return;
      }
      if (stage === 'configure' && setupStep > 1) {
        setupStep -= 1;
        render();
        return;
      }
      // In preview stage (or Step 1): go directly back to Home
      onBack?.();
    });

    if (stage === 'configure') {
      container.querySelector('#btn-mix-prev-step')?.addEventListener('click', () => {
        if (setupStep > 1) {
          setupStep -= 1;
          render();
        }
      });

      container.querySelector('#btn-mix-next-step')?.addEventListener('click', () => {
        if (setupStep === 1 && state.selectedArtists.length < MIN_MIX_ARTISTS) {
          emitToast(`Select at least ${MIN_MIX_ARTISTS} artists to continue`, false);
          return;
        }
        if (setupStep < 3) {
          setupStep += 1;
          render();
        }
      });

      if (setupStep === 1) {
        const searchIn = container.querySelector('#mix-artist-search-input');
        searchIn?.addEventListener('input', (e) => {
          state.artistQuery = e.target.value;
          const clearBtn = container.querySelector('#btn-clear-mix-artist-search');
          if (!clearBtn && state.artistQuery) {
            render();
            const fresh = container.querySelector('#mix-artist-search-input');
            if (fresh) {
              fresh.focus();
              try { fresh.setSelectionRange(fresh.value.length, fresh.value.length); } catch {}
            }
          }
          triggerLiveArtistSearch(state.artistQuery);
        });

        container.querySelector('#btn-clear-mix-artist-search')?.addEventListener('click', () => {
          state.artistQuery = '';
          liveVerifiedArtists = [];
          isSearchingArtists = false;
          artistSearchError = '';
          render();
        });

        container.querySelectorAll('[data-mix-preset]').forEach((btn) => {
          btn.addEventListener('click', () => applyQuickPreset(btn.dataset.mixPreset));
        });

        container.querySelector('#btn-mix-preset-instant')?.addEventListener('click', () => {
          runGenerate({ isRegenerate: false });
        });

        container.querySelectorAll('[data-remove-artist]').forEach((btn) => {
          btn.addEventListener('click', () => toggleArtist(btn.dataset.removeArtist));
        });

        container.querySelectorAll('[data-mix-artist]').forEach((btn) => {
          btn.addEventListener('click', () => {
            toggleArtist({
              name: btn.dataset.mixArtist,
              genre: btn.dataset.mixGenre || '',
              photo: btn.dataset.mixPhoto || ''
            });
          });
        });
      }

      if (setupStep === 2) {
        container.querySelectorAll('[data-mix-genre-id]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const gId = btn.dataset.mixGenreId;
            if (state.selectedGenres.includes(gId)) {
              if (state.selectedGenres.length <= 1) {
                emitToast('Keep at least one vibe selected', false);
                return;
              }
              state.selectedGenres = state.selectedGenres.filter((x) => x !== gId);
            } else if (state.selectedGenres.length >= 4) {
              emitToast('Up to 4 vibes keeps transitions seamless', false);
              return;
            } else {
              state.selectedGenres = [...state.selectedGenres, gId];
            }
            render();
          });
        });

        container.querySelector('#btn-mix-toggle-mashups')?.addEventListener('click', () => {
          state.includeMashups = !state.includeMashups;
          render();
        });
      }

      if (setupStep === 3) {
        container.querySelectorAll('[data-flow-id]').forEach((btn) => {
          btn.addEventListener('click', () => {
            state.flowStyle = btn.dataset.flowId;
            render();
          });
        });

        container.querySelectorAll('[data-gems]').forEach((btn) => {
          btn.addEventListener('click', () => {
            state.hiddenGemsLevel = btn.dataset.gems;
            render();
          });
        });

        container.querySelectorAll('[data-count]').forEach((btn) => {
          btn.addEventListener('click', () => {
            state.trackCount = Number(btn.dataset.count) || 25;
            render();
          });
        });

        container.querySelector('#btn-mix-toggle-discovery')?.addEventListener('click', () => {
          state.discoveryMode = state.discoveryMode === 'blend' ? 'seeds' : 'blend';
          render();
        });

        container.querySelector('#btn-mix-generate')?.addEventListener('click', () => runGenerate({ isRegenerate: false }));
      }
      return;
    }

    if (stage === 'preview') {
      const titleInput = container.querySelector('#mix-title-input');
      titleInput?.addEventListener('input', (e) => {
        mixTitle = e.target.value;
      });

      container.querySelector('#btn-mix-regenerate')?.addEventListener('click', () => {
        variationSeed += 1;
        runGenerate({ isRegenerate: true });
      });

      // Exact 2 buttons per song row (Like Heart + 3-dots Action Menu). No swipe-to-PlayNext so queue stays intact.
      container.querySelectorAll('.mix-row-heart-btn').forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const idx = parseInt(btn.dataset.likeIdx, 10);
          const track = generatedResult?.tracks?.[idx];
          if (!track) return;
          const isNowLiked = await Storage.toggleLikeSong(track);
          btn.classList.toggle('liked', Boolean(isNowLiked));
          btn.innerHTML = Icons.heart(16, Boolean(isNowLiked));
        });
      });

      container.querySelectorAll('.mix-row-more-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const idx = parseInt(btn.dataset.moreIdx, 10);
          const track = generatedResult?.tracks?.[idx];
          if (track) {
            showTrackActionMenu(track, { audioEngine });
          }
        });
      });

      container.querySelectorAll('.mix-track-row').forEach((row) => {
        row.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          const idx = parseInt(row.dataset.mixIdx, 10);
          const tracks = generatedResult?.tracks || [];
          if (!tracks[idx]) return;
          audioEngine?.setQueue?.(tracks, idx, true, 'youtube', {
            mixSession: true,
            crossfadeSec: DEFAULT_MIX_CROSSFADE_SEC,
            forceRebuild: true
          });
          onOpenPlayer?.();
        });
      });

      container.querySelector('#btn-mix-play-queue')?.addEventListener('click', () => {
        const tracks = generatedResult?.tracks || [];
        if (!tracks.length) return;
        audioEngine?.setQueue?.(tracks, 0, true, 'youtube', {
          mixSession: true,
          crossfadeSec: DEFAULT_MIX_CROSSFADE_SEC,
          forceRebuild: true
        });
        onOpenPlayer?.();
        emitToast(`Playing "${mixTitle || 'Custom Mix'}" (${DEFAULT_MIX_CROSSFADE_SEC}s crossfade)`);
      });

      container.querySelector('#btn-mix-save-playlist')?.addEventListener('click', () => {
        if (isSavedPlaylist) {
          emitToast('Already saved to your Library');
          return;
        }
        const tracks = generatedResult?.tracks || [];
        if (!tracks.length) return;
        const cleanTitle = (mixTitle || generatedResult.title || 'Custom Party Mix').trim();
        const created = Storage.createPlaylist(
          cleanTitle,
          generatedResult.description || 'Crafted in MUSE Mix Studio',
          {
            isMixPlaylist: true,
            crossfadeSec: DEFAULT_MIX_CROSSFADE_SEC
          }
        );
        Storage.addTracksToPlaylist(created.id, tracks);
        isSavedPlaylist = true;
        emitToast(`Saved "${created.title}" (${tracks.length} songs) to Library`);
        render();
        onOpenPlaylist?.(Storage.getPlaylists().find((p) => p.id === created.id) || created);
      });
    }
  }

  const onLikedChanged = () => {
    if (stage !== 'preview' || !generatedResult?.tracks) return;
    container.querySelectorAll('.mix-row-heart-btn').forEach((btn) => {
      const idx = parseInt(btn.dataset.likeIdx, 10);
      const track = generatedResult.tracks[idx];
      if (!track) return;
      const liked = Storage.isSongLiked(track.id);
      btn.classList.toggle('liked', liked);
      btn.innerHTML = Icons.heart(16, liked);
    });
  };
  window.addEventListener('melo-liked-changed', onLikedChanged);

  render();

  const cleanup = () => {
    isDisposed = true;
    generateSeq += 1;
    presetHydrateSeq += 1;
    clearTossSpawner();
    clearActiveFly();
    clearPhaseTimers();
    clearTimeout(artistSearchTimer);
    window.removeEventListener('melo-liked-changed', onLikedChanged);
  };
  container._mixStudioCleanup = cleanup;
  return { cleanup };
}
