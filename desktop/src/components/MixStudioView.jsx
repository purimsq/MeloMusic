import React, { useState, useMemo, useRef, useEffect, useLayoutEffect } from 'react';
import {
  Sparkles,
  Check,
  X,
  Play,
  RefreshCw,
  Heart,
  MoreVertical,
  Plus,
  Loader2,
  Disc,
  ArrowLeft,
  SlidersHorizontal
} from 'lucide-react';
import { CURATED_ARTISTS } from '../data/curatedArtists';
import { youtubeMusicService } from '../services/youtubeMusicService';
import { playerStore } from '../services/playerStore';
import {
  desktopMixEngine,
  MIX_GENRES,
  FLOW_STYLES,
  MIX_QUICK_PRESETS,
  DEFAULT_MIX_CROSSFADE_SEC,
  inferGenresFromArtists,
  suggestArtistsForGenres,
  suggestMashupPairings
} from '../services/mixEngine';
import mascotBodyImg from '../assets/logo-character-body.png';
import badgeSplashImg from '../assets/logo-badge-splash.png';

const MIN_MIX_ARTISTS = 6;
const MAX_MIX_ARTISTS = 10;

// Individual parabolic toss trajectories arcing over & dropping cleanly into the open top of the collector sleeve
const TOSS_VECTORS = [
  { sx: -210, sy: 42,   sr: -28, ax: -102, ay: -146, ar: -11, ex: -6 },
  { sx: 212,  sy: 36,   sr: 28,  ax: 102,  ay: -144, ar: 11,  ex: 6  },
  { sx: -168, sy: -130, sr: -20, ax: -72,  ay: -164, ar: -9,  ex: -4 },
  { sx: 168,  sy: -130, sr: 20,  ax: 72,   ay: -164, ar: 9,   ex: 4  },
  { sx: -236, sy: -42,  sr: -32, ax: -108, ay: -138, ar: -13, ex: -5 },
  { sx: 236,  sy: -42,  sr: 32,  ax: 108,  ay: -138, ar: 13,  ex: 5  },
  { sx: -72,  sy: -194, sr: -14, ax: -30,  ay: -154, ar: -6,  ex: -2 },
  { sx: 72,   sy: -194, sr: 14,  ax: 30,   ay: -154, ar: 6,   ex: 2  },
  { sx: -188, sy: 88,   sr: -34, ax: -96,  ay: -132, ar: -12, ex: -3 },
  { sx: 188,  sy: 84,   sr: 34,  ax: 96,   ay: -132, ar: 12,  ex: 3  }
];

function formatTrackDuration(track) {
  if (track?.durationFormatted && track.durationFormatted !== '3:30') {
    return track.durationFormatted;
  }
  const sec = Math.floor(Number(track?.duration) || 0);
  if (sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

function formatTotalRuntime(tracks = []) {
  const totalSec = tracks.reduce((sum, t) => sum + (Number(t?.duration) || 205), 0);
  const totalMin = Math.max(1, Math.round(totalSec / 60));
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return hrs > 0 ? `${hrs}h ${mins}m` : `${totalMin} min`;
}

function normalizeSeedArtist(a) {
  if (typeof a === 'string') {
    const name = a.trim();
    if (!name) return null;
    const match = CURATED_ARTISTS.find((x) => x.name.toLowerCase() === name.toLowerCase());
    return { name: match?.name || name, genre: match?.genre || '', photo: match?.photo || '' };
  }
  if (a && typeof a === 'object') {
    const name = String(a.name || a.artist || '').trim();
    if (!name) return null;
    const match = CURATED_ARTISTS.find((x) => x.name.toLowerCase() === name.toLowerCase());
    return {
      name,
      genre: String(a.genre || match?.genre || ''),
      photo: String(a.photo || match?.photo || '')
    };
  }
  return null;
}

export function MixBuilderModal({
  isOpen,
  onClose,
  userArtists = [],
  savedSetup,
  onMixGenerated,
  onShowToast
}) {
  const defaultSeeds = useMemo(
    () => (Array.isArray(userArtists) ? userArtists : []).map(normalizeSeedArtist).filter(Boolean).slice(0, 2),
    [userArtists]
  );

  const [stage, setStage] = useState('configure'); // 'configure' | 'generating'
  const [setupStep, setSetupStep] = useState(1);
  const [selectedArtists, setSelectedArtists] = useState(defaultSeeds);
  const [artistQuery, setArtistQuery] = useState('');
  const [liveArtistResults, setLiveArtistResults] = useState([]);
  const [isSearchingArtists, setIsSearchingArtists] = useState(false);

  const [selectedGenres, setSelectedGenres] = useState(() => {
    const inferred = inferGenresFromArtists(defaultSeeds).slice(0, 3);
    return inferred.length > 0 ? inferred : ['hip-hop', 'rnb'];
  });
  const [flowStyle, setFlowStyle] = useState('warm-to-peak');
  const [hiddenGemsLevel, setHiddenGemsLevel] = useState('balanced');
  const [discoveryMode, setDiscoveryMode] = useState('blend');
  const [includeMashups, setIncludeMashups] = useState(true);
  const [trackCount, setTrackCount] = useState(25);

  const [activePresetId, setActivePresetId] = useState('');
  const [presetTitle, setPresetTitle] = useState('');
  const [presetSignatureQueries, setPresetSignatureQueries] = useState([]);

  // Curation animation state (plays directly on blurred backdrop, NOT inside dialog card)
  const [mascotPhase, setMascotPhase] = useState('thinking'); // 'thinking' | 'idea' | 'cloud' | 'reveal'
  const [genProgress, setGenProgress] = useState({ stage: 'Gathering tracks from everywhere...', pct: 18 });
  const [quadrantCovers, setQuadrantCovers] = useState(['', '', '', '']);
  const [sealedMosaicCovers, setSealedMosaicCovers] = useState(null);

  const searchTimerRef = useRef(null);
  const genSeqRef = useRef(0);
  const collectorSquareRef = useRef(null);
  const pulseRingRef = useRef(null);
  const incomingCoversRef = useRef(null);
  const cloudCoversRef = useRef([]);
  const phaseTimersRef = useRef([]);
  const tossTimerRef = useRef(null);
  const activeTossSetRef = useRef(new Set());
  const tossIdxRef = useRef(0);
  const caughtCountRef = useRef(0);
  const mascotPhaseRef = useRef('thinking');

  const clearTimersAndTosses = (removeNodes = true) => {
    phaseTimersRef.current.forEach((id) => clearTimeout(id));
    phaseTimersRef.current = [];
    if (tossTimerRef.current) {
      clearTimeout(tossTimerRef.current);
      tossTimerRef.current = null;
    }
    if (removeNodes) {
      activeTossSetRef.current.forEach((entry) => {
        try { entry.anim?.cancel(); } catch {}
        try { entry.el?.remove(); } catch {}
      });
      activeTossSetRef.current.clear();
    }
  };

  useEffect(() => {
    if (!isOpen) {
      genSeqRef.current += 1;
      clearTimersAndTosses(true);
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
      setStage('configure');
      setMascotPhase('thinking');
      mascotPhaseRef.current = 'thinking';
      setSealedMosaicCovers(null);
      return;
    }

    if (savedSetup) {
      if (Array.isArray(savedSetup.artists) && savedSetup.artists.length > 0) {
        setSelectedArtists(savedSetup.artists);
      }
      if (Array.isArray(savedSetup.genres) && savedSetup.genres.length > 0) {
        setSelectedGenres(savedSetup.genres);
      }
      if (savedSetup.flowStyle) setFlowStyle(savedSetup.flowStyle);
      if (savedSetup.hiddenGemsLevel) setHiddenGemsLevel(savedSetup.hiddenGemsLevel);
      if (savedSetup.discoveryMode) setDiscoveryMode(savedSetup.discoveryMode);
      if (typeof savedSetup.includeMashups === 'boolean') setIncludeMashups(savedSetup.includeMashups);
      if (Number(savedSetup.trackCount) > 0) setTrackCount(Number(savedSetup.trackCount));
      setActivePresetId(savedSetup.presetId || '');
      setPresetTitle(savedSetup.presetTitle || '');
      setPresetSignatureQueries(Array.isArray(savedSetup.signatureQueries) ? savedSetup.signatureQueries : []);
    }
    setSetupStep(1);
    setStage('configure');
    setSealedMosaicCovers(null);
  }, [isOpen, savedSetup]);

  useEffect(() => {
    return () => {
      genSeqRef.current += 1;
      clearTimersAndTosses(true);
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, []);

  const pulseCollectorCatch = (coverSrc, seqId) => {
    if (seqId !== genSeqRef.current) return;
    const sqEl = collectorSquareRef.current;
    const pulseEl = pulseRingRef.current;

    if (sqEl && typeof sqEl.animate === 'function') {
      try {
        sqEl.animate(
          [
            { transform: 'translate3d(0, 0, 0) scale(1, 1)' },
            { transform: 'translate3d(0, 5px, 0) scale(1.04, 0.96)' },
            { transform: 'translate3d(0, -1px, 0) scale(0.99, 1.01)' },
            { transform: 'translate3d(0, 0, 0) scale(1, 1)' }
          ],
          { duration: 290, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      } catch {}
    }

    if (pulseEl && typeof pulseEl.animate === 'function') {
      try {
        pulseEl.animate(
          [
            { transform: 'scale(0.96)', opacity: 0.72 },
            { transform: 'scale(1.42)', opacity: 0 }
          ],
          { duration: 520, easing: 'ease-out' }
        );
      } catch {}
    }

    if (coverSrc) {
      const slot = caughtCountRef.current % 4;
      caughtCountRef.current += 1;
      setQuadrantCovers((prev) => {
        if (prev[slot] === coverSrc) return prev;
        const next = [...prev];
        next[slot] = coverSrc;
        return next;
      });
    }
  };

  const spawnTossedCover = (seqId) => {
    if (seqId !== genSeqRef.current || mascotPhaseRef.current === 'reveal') return;
    const stageEl = incomingCoversRef.current;
    if (!stageEl) return;

    const pool = cloudCoversRef.current;
    if (!pool.length) return;
    const src = pool[tossIdxRef.current % pool.length];
    const v = TOSS_VECTORS[tossIdxRef.current % TOSS_VECTORS.length];
    tossIdxRef.current += 1;

    const el = document.createElement('div');
    el.className = 'mix-tossed-cover';
    const img = document.createElement('img');
    img.referrerPolicy = 'no-referrer';
    img.alt = '';
    img.src = src;
    el.appendChild(img);
    stageEl.appendChild(el);

    const entry = { el, anim: null };
    activeTossSetRef.current.add(entry);

    const cleanupToss = () => {
      activeTossSetRef.current.delete(entry);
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
              transform: `translate3d(${v.ex}px, -74px, 0) scale(0.84) rotate(${Math.round(v.ar * 0.3)}deg)`,
              offset: 0.78
            },
            {
              opacity: 0,
              transform: 'translate3d(0px, 18px, 0) scale(0.68) rotate(0deg)',
              offset: 1
            }
          ],
          {
            duration: 720,
            easing: 'cubic-bezier(0.28, 0.62, 0.42, 0.96)',
            fill: 'forwards'
          }
        );
        entry.anim.onfinish = cleanupToss;
        const t1 = setTimeout(() => pulseCollectorCatch(src, seqId), 520);
        const t2 = setTimeout(cleanupToss, 760);
        phaseTimersRef.current.push(t1, t2);
        return;
      } catch {}
    }

    cleanupToss();
  };

  const startTossLoop = (seqId) => {
    if (tossTimerRef.current) clearTimeout(tossTimerRef.current);
    const tick = () => {
      if (seqId !== genSeqRef.current || mascotPhaseRef.current === 'reveal') return;
      spawnTossedCover(seqId);
      tossTimerRef.current = setTimeout(tick, 320);
    };
    tick();
  };

  const updateCloudCovers = (covers) => {
    if (!Array.isArray(covers) || covers.length === 0) return;
    const valid = covers.filter((u) => typeof u === 'string' && u.trim());
    if (!valid.length) return;
    cloudCoversRef.current = valid;
    for (const src of valid.slice(0, 12)) {
      if (typeof Image !== 'undefined') {
        const pre = new Image();
        pre.referrerPolicy = 'no-referrer';
        pre.src = src;
      }
    }
  };

  const isArtistSelected = (name) => {
    const key = String(name || '').trim().toLowerCase();
    return selectedArtists.some((a) => a.name.trim().toLowerCase() === key);
  };

  const toggleArtist = (artistObj) => {
    const clean = normalizeSeedArtist(artistObj);
    if (!clean) return;
    const key = clean.name.toLowerCase();
    setActivePresetId('');
    setPresetTitle('');
    setPresetSignatureQueries([]);
    if (isArtistSelected(clean.name)) {
      setSelectedArtists((prev) => prev.filter((a) => a.name.trim().toLowerCase() !== key));
      return;
    }
    if (selectedArtists.length >= MAX_MIX_ARTISTS) {
      onShowToast?.(`Select up to ${MAX_MIX_ARTISTS} seed artists`);
      return;
    }
    setSelectedArtists((prev) => [...prev, clean]);
    const inferred = inferGenresFromArtists([clean]);
    setSelectedGenres((prev) => {
      const next = [...prev];
      for (const gId of inferred) {
        if (!next.includes(gId) && next.length < 4) next.push(gId);
      }
      return next;
    });
  };

  const handleArtistSearch = (val) => {
    setArtistQuery(val);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    const trimmed = val.trim();
    if (trimmed.length < 2) {
      setLiveArtistResults([]);
      setIsSearchingArtists(false);
      return;
    }
    setIsSearchingArtists(true);
    searchTimerRef.current = setTimeout(async () => {
      try {
        const res = await youtubeMusicService.search(trimmed, 'all');
        const seen = new Set();
        const extracted = [];
        for (const item of res || []) {
          const name = String(item?.artist || '').split(/\s*(?:,|&|feat\.?|ft\.?)\s*/i)[0].trim();
          if (!name || seen.has(name.toLowerCase())) continue;
          seen.add(name.toLowerCase());
          extracted.push({
            name,
            genre: item?.type || 'Artist',
            photo: item?.cover || ''
          });
          if (extracted.length >= 10) break;
        }
        setLiveArtistResults(extracted);
      } catch {
        setLiveArtistResults([]);
      } finally {
        setIsSearchingArtists(false);
      }
    }, 260);
  };

  const applyQuickPreset = (presetId) => {
    const preset = MIX_QUICK_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (activePresetId === preset.id) {
      setActivePresetId('');
      setPresetTitle('');
      setPresetSignatureQueries([]);
      setSelectedArtists(defaultSeeds);
      const inferred = inferGenresFromArtists(defaultSeeds).slice(0, 3);
      setSelectedGenres(inferred.length > 0 ? inferred : ['hip-hop', 'rnb']);
      return;
    }
    const hydrated = preset.artists.map(normalizeSeedArtist).filter(Boolean).slice(0, MAX_MIX_ARTISTS);
    setActivePresetId(preset.id);
    setPresetTitle(preset.label);
    setPresetSignatureQueries(Array.isArray(preset.signatureQueries) ? [...preset.signatureQueries] : []);
    setSelectedArtists(hydrated);
    setSelectedGenres([...preset.genres].slice(0, 4));
    setFlowStyle(preset.flowStyle);
    setHiddenGemsLevel(preset.hiddenGemsLevel);
    setDiscoveryMode(preset.discoveryMode);
    setIncludeMashups(preset.includeMashups);
    setArtistQuery('');
    setLiveArtistResults([]);
  };

  const runGenerate = async ({ presetOverride = null } = {}) => {
    clearTimersAndTosses(true);
    const mySeq = ++genSeqRef.current;

    const p = presetOverride || MIX_QUICK_PRESETS.find((x) => x.id === activePresetId) || null;
    const useArtists = p ? p.artists.map(normalizeSeedArtist).filter(Boolean) : selectedArtists;
    const useGenres = p ? [...p.genres].slice(0, 4) : selectedGenres;
    const sigQueries = p?.signatureQueries || presetSignatureQueries || [];
    const setupConfig = {
      artists: useArtists,
      genres: useGenres,
      hiddenGemsLevel: p ? p.hiddenGemsLevel : hiddenGemsLevel,
      discoveryMode: p ? p.discoveryMode : discoveryMode,
      includeMashups: p ? p.includeMashups : includeMashups,
      flowStyle: p ? p.flowStyle : flowStyle,
      trackCount,
      presetTitle: p ? p.label : presetTitle,
      presetId: p ? p.id : activePresetId,
      signatureQueries: sigQueries
    };

    const seedCovers = useArtists.map((a) => a.photo).filter(Boolean);
    cloudCoversRef.current = seedCovers.length > 0 ? seedCovers : [];
    tossIdxRef.current = 0;
    caughtCountRef.current = 0;
    setQuadrantCovers([
      seedCovers[0] || '',
      seedCovers[1] || '',
      seedCovers[2] || '',
      seedCovers[3] || ''
    ]);
    setSealedMosaicCovers(null);

    mascotPhaseRef.current = 'thinking';
    setMascotPhase('thinking');
    setStage('generating');
    setGenProgress({ stage: 'Gathering tracks from everywhere...', pct: 16 });

    const startedAt = Date.now();

    phaseTimersRef.current.push(
      setTimeout(() => {
        if (mySeq !== genSeqRef.current) return;
        mascotPhaseRef.current = 'idea';
        setMascotPhase('idea');
        startTossLoop(mySeq);
      }, 320),
      setTimeout(() => {
        if (mySeq !== genSeqRef.current) return;
        mascotPhaseRef.current = 'cloud';
        setMascotPhase('cloud');
      }, 680)
    );

    try {
      const result = await desktopMixEngine.generateMix(
        { ...setupConfig, variationSeed: 0 },
        {
          onProgress: (info) => {
            if (mySeq !== genSeqRef.current || !info) return;
            const stageLabel = info.stage === 'Ready' ? 'Putting finishing touches...' : info.stage;
            setGenProgress({ ...info, stage: stageLabel });
          },
          onCoversDiscovered: (covers) => {
            if (mySeq === genSeqRef.current) updateCloudCovers(covers);
          }
        }
      );

      if (mySeq !== genSeqRef.current) return;
      if (!result?.tracks?.length) {
        clearTimersAndTosses(true);
        setStage('configure');
        onShowToast?.('Could not find enough playable tracks. Try adding another artist or vibe.');
        return;
      }

      const finalCovers = result.tracks.slice(0, 4).map((t) => t.cover).filter(Boolean);
      for (const u of finalCovers) {
        if (typeof Image !== 'undefined') {
          const preload = new Image();
          preload.referrerPolicy = 'no-referrer';
          preload.src = u;
        }
      }

      const minShowcaseMs = 2200;
      const remainingWait = Math.max(0, minShowcaseMs - (Date.now() - startedAt));
      if (remainingWait > 0) {
        await new Promise((r) => setTimeout(r, remainingWait));
      }
      if (mySeq !== genSeqRef.current) return;

      // Stop launching new tosses, let final in-flight cover drop cleanly inside the open sleeve
      clearTimersAndTosses(false);
      await new Promise((r) => setTimeout(r, 240));
      if (mySeq !== genSeqRef.current) return;
      clearTimersAndTosses(true);

      // Seal the collector square with the final 2x2 mix mosaic & fade mascot down
      setSealedMosaicCovers(finalCovers);
      setGenProgress({ stage: `${result.tracks.length} tracks ready!`, pct: 100 });
      mascotPhaseRef.current = 'reveal';
      setMascotPhase('reveal');

      // Short showcase beat before FLIP glide from center square to hero art slot
      await new Promise((r) => setTimeout(r, 480));
      if (mySeq !== genSeqRef.current) return;

      const sqRect = collectorSquareRef.current?.getBoundingClientRect();
      const startRect = sqRect && sqRect.width > 0
        ? { left: sqRect.left, top: sqRect.top, width: sqRect.width, height: sqRect.height }
        : null;

      onMixGenerated?.(result, setupConfig, startRect);
      onClose?.();
    } catch {
      if (mySeq !== genSeqRef.current) return;
      clearTimersAndTosses(true);
      setStage('configure');
      onShowToast?.('Mix curation failed — please check your connection.');
    }
  };

  const displayedArtists = useMemo(() => {
    if (artistQuery.trim().length >= 2 && liveArtistResults.length > 0) {
      return liveArtistResults;
    }
    const localMatch = CURATED_ARTISTS.filter((a) =>
      !artistQuery.trim() || a.name.toLowerCase().includes(artistQuery.trim().toLowerCase())
    );
    return suggestArtistsForGenres(selectedGenres, localMatch).slice(0, 18);
  }, [artistQuery, liveArtistResults, selectedGenres]);

  const inferredGenres = useMemo(
    () => new Set(inferGenresFromArtists(selectedArtists)),
    [selectedArtists]
  );

  const mashupPairings = useMemo(
    () => suggestMashupPairings(selectedArtists, selectedGenres),
    [selectedArtists, selectedGenres]
  );

  if (!isOpen) return null;

  const activePreset = MIX_QUICK_PRESETS.find((p) => p.id === activePresetId) || null;
  const remainingArtists = Math.max(0, MIN_MIX_ARTISTS - selectedArtists.length);

  // Stage 2: Generating Animation plays directly over the blurred background (NO card modal wrapper!)
  if (stage === 'generating') {
    return (
      <div
        className={`pc-gmix-backdrop is-curating phase-${mascotPhase}`}
        role="status"
        aria-live="polite"
      >
        <div className="pc-curate-scene">
          {/* Open-Top Cover Collector Sleeve + Parabolic Cover Tosses */}
          <div className="mix-collector-zone pc-mix-collector-zone">
            <div className="mix-collector-halo" aria-hidden="true" />
            <div className="mix-collector-back-rim" aria-hidden="true" />
            <div className="mix-incoming-covers" ref={incomingCoversRef} aria-hidden="true" />
            <div className="mix-collector-pulse-ring" ref={pulseRingRef} aria-hidden="true" />

            <div className="mix-collector-square" ref={collectorSquareRef}>
              <div className="mix-collector-grid">
                {[0, 1, 2, 3].map((qIdx) => {
                  const tileSrc = quadrantCovers[qIdx];
                  return (
                    <div key={qIdx} className={`mix-collector-tile ${tileSrc ? 'is-filled' : ''}`}>
                      {tileSrc ? <img src={tileSrc} referrerPolicy="no-referrer" alt="" /> : null}
                    </div>
                  );
                })}
              </div>

              {sealedMosaicCovers && (
                <div className="mix-collector-final is-sealed">
                  {sealedMosaicCovers.length >= 4 ? (
                    <div className="pc-notif-mosaic-grid">
                      {sealedMosaicCovers.slice(0, 4).map((u, i) => (
                        <img key={i} src={u} referrerPolicy="no-referrer" alt="" />
                      ))}
                    </div>
                  ) : sealedMosaicCovers[0] ? (
                    <img src={sealedMosaicCovers[0]} referrerPolicy="no-referrer" alt="" />
                  ) : null}
                </div>
              )}

              <img src={badgeSplashImg} alt="" className="mix-collector-badge" />
            </div>
          </div>

          {/* Launch-Splash 3D MUSE Logo Mascot */}
          <div className="mix-mascot-wrap pc-mix-mascot-wrap">
            <div className="mix-eureka-burst" aria-hidden="true">
              <span className="spark-ray r1" />
              <span className="spark-ray r2" />
              <span className="spark-ray r3" />
              <svg className="eureka-note" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z" />
              </svg>
            </div>

            <div className="mix-char-pose">
              <div className="mix-char-hop">
                <div className="mix-char-breathe">
                  <div className="mix-char-rig">
                    <img src={mascotBodyImg} alt="MUSE" className="mix-char-body" />
                    <svg className="mix-char-face" viewBox="0 0 162 162" aria-hidden="true">
                      <ellipse cx="54" cy="95" rx="8.5" ry="4.8" fill="#FF7B89" opacity="0.6" />
                      <ellipse cx="112" cy="95" rx="8.5" ry="4.8" fill="#FF7B89" opacity="0.6" />
                      <g className="mix-eyelids">
                        <circle cx="63" cy="79" r="10.2" fill="#FFFFFF" />
                        <circle cx="103" cy="79" r="10.2" fill="#FFFFFF" />
                        <g className="mix-face-pupils">
                          <circle cx="63" cy="79" r="5.4" fill="#0E0E12" />
                          <circle cx="61" cy="76.5" r="2.2" fill="#FFFFFF" />
                          <circle cx="103" cy="79" r="5.4" fill="#0E0E12" />
                          <circle cx="101" cy="76.5" r="2.2" fill="#FFFFFF" />
                        </g>
                      </g>
                      <ellipse className="mix-mouth-ooh" cx="83" cy="103" rx="4.8" ry="5.8" fill="#FFFFFF" />
                      <path
                        className="mix-mouth-smile"
                        d="M 69 99 Q 83 113 97 99"
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="3.8"
                        strokeLinecap="round"
                      />
                    </svg>
                  </div>
                </div>
              </div>
            </div>

            <div className="mix-char-shadow" aria-hidden="true" />
          </div>

          <p className="pc-curate-stage-label">{genProgress.stage}</p>
        </div>
      </div>
    );
  }

  const stepMeta = {
    1: {
      title: 'Who would you like to hear?',
      sub: `Select at least ${MIN_MIX_ARTISTS} artists to blend, or start with a quick preset.`
    },
    2: {
      title: 'What vibes should it blend?',
      sub: 'Pick up to 4 genres — we highlighted ones matching your selected artists.'
    },
    3: {
      title: 'Shape your flow',
      sub: `Smooth ${DEFAULT_MIX_CROSSFADE_SEC}-second equal-power crossfades are active automatically.`
    }
  }[setupStep] || { title: 'Create mix', sub: '' };

  return (
    <div className="pc-gmix-backdrop" onClick={() => onClose?.()}>
      <div
        className="pc-gmix-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Create Mix"
      >
        <div className="pc-gmix-header">
          <div className="pc-gmix-title-block">
            <div className="pc-gmix-eyebrow">MIX BUILDER · {DEFAULT_MIX_CROSSFADE_SEC}S CROSSFADE</div>
            <h2>{stepMeta.title}</h2>
            <p>{stepMeta.sub}</p>
          </div>
          <button
            type="button"
            className="pc-gmix-text-close"
            onClick={() => onClose?.()}
            aria-label="Close Create Mix"
          >
            Close
          </button>
        </div>

        <div className="pc-gmix-stepper" aria-label="Mix builder steps">
          {[
            { step: 1, label: 'Artists' },
            { step: 2, label: 'Vibes' },
            { step: 3, label: 'Flow' }
          ].map((item) => {
            const isCurrent = setupStep === item.step;
            const isCompleted = setupStep > item.step;
            const canJump = item.step === 1 || selectedArtists.length >= MIN_MIX_ARTISTS;
            return (
              <button
                key={item.step}
                type="button"
                className={`pc-gmix-step-tab ${isCurrent ? 'is-current' : ''} ${isCompleted ? 'is-done' : ''}`}
                disabled={!canJump && item.step > setupStep}
                onClick={() => {
                  if (item.step === 1 || selectedArtists.length >= MIN_MIX_ARTISTS) {
                    setSetupStep(item.step);
                  }
                }}
              >
                <span className="pc-gmix-step-index">{item.step}</span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="pc-gmix-body-scroll">
          {setupStep === 1 && (
            <div className="pc-gmix-pane">
              <div className="pc-gmix-label-row">
                <span>Quick starts</span>
                <span className="pc-gmix-helper-note">Optional one-click presets</span>
              </div>
              <div className="pc-gmix-presets-grid">
                {MIX_QUICK_PRESETS.map((p) => {
                  const active = activePresetId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`pc-gmix-preset-card ${active ? 'active' : ''}`}
                      onClick={() => applyQuickPreset(p.id)}
                    >
                      <div className="pc-gmix-preset-head">
                        <strong>{p.label}</strong>
                        {active && <span className="pc-gmix-preset-badge">Active</span>}
                      </div>
                      <span>{p.sub}</span>
                    </button>
                  );
                })}
              </div>

              {activePreset && (
                <div className="pc-gmix-ready-banner">
                  <div>
                    <strong>{activePreset.label} preset loaded</strong>
                    <span>{activePreset.artists.length} artists and {activePreset.genres.length} matching vibes configured</span>
                  </div>
                  <button
                    type="button"
                    className="pc-gmix-btn-primary is-sm"
                    onClick={() => runGenerate({ presetOverride: activePreset })}
                  >
                    Create mix now
                  </button>
                </div>
              )}

              <div className="pc-gmix-label-row" style={{ marginTop: 22 }}>
                <span>Seed artists</span>
                <span className={`pc-gmix-count-pill ${remainingArtists === 0 ? 'is-ready' : ''}`}>
                  {remainingArtists === 0
                    ? `${selectedArtists.length} selected · Ready`
                    : `${selectedArtists.length} of ${MIN_MIX_ARTISTS} minimum`}
                </span>
              </div>

              <div className="pc-gmix-search-field">
                <input
                  type="text"
                  placeholder="Search artists by name..."
                  value={artistQuery}
                  onChange={(e) => handleArtistSearch(e.target.value)}
                />
                {isSearchingArtists && <span className="pc-gmix-search-status">Searching...</span>}
                {artistQuery && !isSearchingArtists && (
                  <button type="button" className="pc-gmix-clear-text" onClick={() => handleArtistSearch('')}>
                    Clear
                  </button>
                )}
              </div>

              {selectedArtists.length > 0 && (
                <div className="pc-gmix-selected-strip" title="Click an artist chip to remove">
                  {selectedArtists.map((art) => (
                    <button
                      key={art.name}
                      type="button"
                      className="pc-gmix-sel-chip"
                      onClick={() => toggleArtist(art)}
                    >
                      {art.photo && <img src={art.photo} alt="" />}
                      <span>{art.name}</span>
                      <span className="pc-gmix-sel-remove">Remove</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="pc-gmix-artists-grid">
                {displayedArtists.map((art) => {
                  const sel = isArtistSelected(art.name);
                  return (
                    <button
                      key={art.name}
                      type="button"
                      className={`pc-gmix-artist-card ${sel ? 'is-selected' : ''}`}
                      onClick={() => toggleArtist(art)}
                      aria-pressed={sel}
                    >
                      <div className="pc-gmix-artist-avatar">
                        {art.photo ? <img src={art.photo} alt={art.name} /> : <span>{art.name.charAt(0)}</span>}
                      </div>
                      <span className="pc-gmix-artist-name">{art.name}</span>
                      {sel && <span className="pc-gmix-artist-selected-tag">Selected</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {setupStep === 2 && (
            <div className="pc-gmix-pane">
              <div className="pc-gmix-label-row">
                <span>Genres &amp; vibes</span>
                <span className="pc-gmix-count-pill is-ready">{selectedGenres.length} of 4 selected</span>
              </div>

              <div className="pc-gmix-chips-wrap">
                {MIX_GENRES.map((g) => {
                  const active = selectedGenres.includes(g.id);
                  const matched = inferredGenres.has(g.id);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      className={`pc-gmix-filter-chip ${active ? 'active' : ''} ${matched && !active ? 'is-suggested' : ''}`}
                      onClick={() => {
                        setActivePresetId('');
                        setSelectedGenres((prev) => {
                          if (prev.includes(g.id)) {
                            return prev.length > 1 ? prev.filter((x) => x !== g.id) : prev;
                          }
                          if (prev.length >= 4) {
                            onShowToast?.('Select up to 4 vibes');
                            return prev;
                          }
                          return [...prev, g.id];
                        });
                      }}
                    >
                      <span>{g.label}</span>
                      {matched && !active && <span className="pc-gmix-match-label">Match</span>}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                className={`pc-gmix-switch-card ${includeMashups ? 'is-on' : ''}`}
                onClick={() => setIncludeMashups((v) => !v)}
                role="switch"
                aria-checked={includeMashups}
              >
                <div className="pc-gmix-switch-copy">
                  <strong>Include DJ mashups &amp; blends</strong>
                  <span>Smooths genre or tempo changes with real mashup bridges</span>
                  {includeMashups && mashupPairings.length > 0 && (
                    <div className="pc-gmix-pairing-row">
                      {mashupPairings.slice(0, 3).map((pair) => (
                        <span key={pair} className="pc-gmix-pairing-tag">{pair}</span>
                      ))}
                    </div>
                  )}
                </div>
                <span className={`pc-m3-switch ${includeMashups ? 'on' : ''}`} aria-hidden="true">
                  <span className="pc-m3-switch-thumb" />
                </span>
              </button>
            </div>
          )}

          {setupStep === 3 && (
            <div className="pc-gmix-pane">
              <div className="pc-gmix-label-row">
                <span>Energy progression</span>
              </div>
              <div className="pc-gmix-flow-grid">
                {FLOW_STYLES.map((f) => {
                  const active = flowStyle === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      className={`pc-gmix-flow-card ${active ? 'active' : ''}`}
                      onClick={() => setFlowStyle(f.id)}
                    >
                      <div className="pc-gmix-flow-top">
                        <strong>{f.label}</strong>
                        <span className={`pc-m3-radio ${active ? 'checked' : ''}`} />
                      </div>
                      <span>{f.desc}</span>
                    </button>
                  );
                })}
              </div>

              <div className="pc-gmix-label-row" style={{ marginTop: 22 }}>
                <span>Track balance</span>
              </div>
              <div className="pc-m3-segmented">
                {[
                  { id: 'crowd', label: 'Crowd hits' },
                  { id: 'balanced', label: 'Balanced' },
                  { id: 'gems', label: 'Hidden gems' }
                ].map((opt) => {
                  const active = hiddenGemsLevel === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`pc-m3-seg-btn ${active ? 'active' : ''}`}
                      onClick={() => setHiddenGemsLevel(opt.id)}
                    >
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="pc-gmix-label-row" style={{ marginTop: 20 }}>
                <span>Mix length</span>
              </div>
              <div className="pc-m3-segmented">
                {[15, 25, 35, 45].map((cnt) => {
                  const active = trackCount === cnt;
                  return (
                    <button
                      key={cnt}
                      type="button"
                      className={`pc-m3-seg-btn ${active ? 'active' : ''}`}
                      onClick={() => setTrackCount(cnt)}
                    >
                      <span>{cnt} songs</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                className={`pc-gmix-switch-card ${discoveryMode === 'blend' ? 'is-on' : ''}`}
                style={{ marginTop: 20 }}
                onClick={() => setDiscoveryMode((d) => (d === 'blend' ? 'strict' : 'blend'))}
                role="switch"
                aria-checked={discoveryMode === 'blend'}
              >
                <div className="pc-gmix-switch-copy">
                  <strong>Discover similar-vibe artists</strong>
                  <span>Weave in fresh tracks from compatible artists alongside your selections</span>
                </div>
                <span className={`pc-m3-switch ${discoveryMode === 'blend' ? 'on' : ''}`} aria-hidden="true">
                  <span className="pc-m3-switch-thumb" />
                </span>
              </button>
            </div>
          )}
        </div>

        <div className="pc-gmix-footer">
          <button
            type="button"
            className="pc-gmix-btn-ghost"
            onClick={() => (setupStep > 1 ? setSetupStep((s) => s - 1) : onClose?.())}
          >
            {setupStep > 1 ? 'Back' : 'Cancel'}
          </button>

          {setupStep < 3 ? (
            <button
              type="button"
              className="pc-gmix-btn-primary"
              disabled={setupStep === 1 && remainingArtists > 0}
              onClick={() => setSetupStep((s) => s + 1)}
            >
              {setupStep === 1 && remainingArtists > 0
                ? `Select ${remainingArtists} more artist${remainingArtists === 1 ? '' : 's'}`
                : 'Continue'}
            </button>
          ) : (
            <button
              type="button"
              className="pc-gmix-btn-primary"
              onClick={() => runGenerate()}
            >
              Create mix
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function MixStudioView({
  generatedResult,
  setupConfig,
  flipStartRect,
  onFlipComplete,
  currentTrack,
  onRegenerated,
  onOpenBuilder,
  onPlayMixQueue,
  onToggleLike,
  onOpenTrackMenu,
  onOpenPlaylist,
  onBack,
  onShowToast
}) {
  const [mixTitle, setMixTitle] = useState(generatedResult?.title || 'Custom Party Mix');
  const [isSavedPlaylist, setIsSavedPlaylist] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [variationSeed, setVariationSeed] = useState(1);
  const [isFlipWaiting, setIsFlipWaiting] = useState(Boolean(flipStartRect));
  const previewArtRef = useRef(null);

  useEffect(() => {
    setMixTitle(generatedResult?.title || 'Custom Party Mix');
    setIsSavedPlaylist(false);
  }, [generatedResult]);

  // Shared-Element FLIP transition gliding the curated cover square smoothly to #pc-mix-preview-art
  useLayoutEffect(() => {
    const startRect = flipStartRect;
    const targetEl = previewArtRef.current;
    const tracks = generatedResult?.tracks || [];
    if (!startRect?.width || !targetEl || !tracks.length) {
      setIsFlipWaiting(false);
      return;
    }

    const endRect = targetEl.getBoundingClientRect();
    if (!endRect?.width || !endRect?.height) {
      setIsFlipWaiting(false);
      onFlipComplete?.();
      return;
    }

    setIsFlipWaiting(true);
    const coverGrid = tracks.slice(0, 4).map((t) => t.cover).filter(Boolean);
    const flyEl = document.createElement('div');
    flyEl.className = 'mix-hero-fly-cover';
    flyEl.style.left = `${startRect.left}px`;
    flyEl.style.top = `${startRect.top}px`;
    flyEl.style.width = `${startRect.width}px`;
    flyEl.style.height = `${startRect.height}px`;

    if (coverGrid.length >= 4) {
      const grid = document.createElement('div');
      grid.className = 'pc-notif-mosaic-grid';
      coverGrid.forEach((src) => {
        const im = document.createElement('img');
        im.src = src;
        im.alt = '';
        grid.appendChild(im);
      });
      flyEl.appendChild(grid);
    } else if (coverGrid[0]) {
      const im = document.createElement('img');
      im.src = coverGrid[0];
      im.alt = '';
      flyEl.appendChild(im);
    }

    document.body.appendChild(flyEl);

    const dx = endRect.left - startRect.left;
    const dy = endRect.top - startRect.top;
    const scaleX = endRect.width / startRect.width;

    let anim = null;
    let done = false;
    const finishFlip = () => {
      if (done) return;
      done = true;
      setIsFlipWaiting(false);
      try { anim?.cancel(); } catch {}
      try { flyEl.remove(); } catch {}
      onFlipComplete?.();
    };

    if (typeof flyEl.animate === 'function') {
      try {
        anim = flyEl.animate(
          [
            {
              transform: 'translate3d(0, 0, 0) scale(1)',
              borderRadius: '20px',
              boxShadow: '0 22px 48px rgba(0, 0, 0, 0.22)'
            },
            {
              transform: `translate3d(${dx}px, ${dy}px, 0) scale(${scaleX})`,
              borderRadius: '14px',
              boxShadow: '0 8px 22px rgba(0, 0, 0, 0.14)'
            }
          ],
          {
            duration: 480,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'forwards'
          }
        );
        anim.onfinish = finishFlip;
      } catch {
        finishFlip();
      }
    }

    const fallbackTimer = setTimeout(finishFlip, 560);
    return () => {
      clearTimeout(fallbackTimer);
      try { anim?.cancel(); } catch {}
      try { flyEl.remove(); } catch {}
    };
  }, [flipStartRect, generatedResult]);

  if (!generatedResult || !Array.isArray(generatedResult.tracks) || generatedResult.tracks.length === 0) {
    return (
      <div className="page-view-stage pc-mix-preview-stage">
        <div className="pc-gnotif-empty">
          <div className="pc-gnotif-empty-circle"><Disc size={26} /></div>
          <h3>Create your party mix</h3>
          <p>Blend artists and genres with smooth {DEFAULT_MIX_CROSSFADE_SEC}s crossfades right from the Home Mix pill.</p>
          <button type="button" className="pc-gmix-btn-primary" onClick={() => onOpenBuilder?.()}>
            <Sparkles size={15} />
            <span>Open Create Mix</span>
          </button>
        </div>
      </div>
    );
  }

  const tracks = generatedResult.tracks;
  const coverGrid = tracks.slice(0, 4).map((t) => t.cover).filter(Boolean);

  const handleRegenerate = async () => {
    if (isRegenerating || !setupConfig) return;
    setIsRegenerating(true);
    try {
      const nextSeed = variationSeed + 1;
      setVariationSeed(nextSeed);
      const nextRes = await desktopMixEngine.generateMix({
        ...setupConfig,
        variationSeed: nextSeed
      });
      if (nextRes?.tracks?.length) {
        onRegenerated?.(nextRes);
        onShowToast?.('Fresh variation generated');
      }
    } catch {
      onShowToast?.('Could not regenerate mix');
    } finally {
      setIsRegenerating(false);
    }
  };

  return (
    <div className="page-view-stage pc-mix-preview-stage is-preview-reveal">
      <div className="pc-mix-topbar">
        <button type="button" className="btn-cpl-secondary" onClick={() => onBack?.()}>
          <ArrowLeft size={15} />
          <span>Home</span>
        </button>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn-cpl-secondary" onClick={() => onOpenBuilder?.()}>
            <SlidersHorizontal size={14} />
            <span>Edit Mix</span>
          </button>
          <button
            type="button"
            className="btn-cpl-secondary"
            disabled={isRegenerating}
            onClick={handleRegenerate}
          >
            {isRegenerating ? <Loader2 size={14} className="spin-animate" /> : <RefreshCw size={14} />}
            <span>{isRegenerating ? 'Refreshing...' : 'Regenerate'}</span>
          </button>
        </div>
      </div>

      <div className="custom-pl-hero-card">
        <div
          ref={previewArtRef}
          className={`custom-pl-cover-wrapper ${isFlipWaiting ? 'is-flip-waiting' : ''}`}
        >
          {coverGrid.length >= 4 ? (
            <div className="pc-notif-mosaic-grid" style={{ borderRadius: 14 }}>
              {coverGrid.map((u, i) => <img key={i} src={u} alt="" />)}
            </div>
          ) : coverGrid[0] ? (
            <img src={coverGrid[0]} alt={mixTitle} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 14 }} />
          ) : (
            <div className="pc-notif-art-fallback"><Disc size={44} /></div>
          )}
        </div>

        <div className="custom-pl-info-block">
          <div className="custom-pl-tag-row">
            <span className="custom-pl-pill">
              <Sparkles size={12} /> Mix · {DEFAULT_MIX_CROSSFADE_SEC}s Crossfade
            </span>
            <span className="custom-pl-dot">•</span>
            <span className="custom-pl-meta-pill">{tracks.length} tracks • {formatTotalRuntime(tracks)}</span>
          </div>

          <input
            type="text"
            className="pc-mix-title-edit"
            value={mixTitle}
            onChange={(e) => setMixTitle(e.target.value)}
          />
          <p className="custom-pl-desc">{generatedResult.description}</p>

          <div className="custom-pl-actions-bar">
            <button
              type="button"
              className="btn-cpl-primary"
              onClick={() => {
                onPlayMixQueue?.(tracks, 0, DEFAULT_MIX_CROSSFADE_SEC);
                onShowToast?.(`Playing "${mixTitle || 'Custom Mix'}" (${DEFAULT_MIX_CROSSFADE_SEC}s crossfade)`);
              }}
            >
              <Play size={16} fill="#FFF" />
              <span>Play Mix</span>
            </button>

            <button
              type="button"
              className="btn-cpl-secondary"
              disabled={isSavedPlaylist}
              onClick={() => {
                const created = playerStore.createPlaylist(
                  (mixTitle || 'Custom Party Mix').trim(),
                  generatedResult.description || 'Crafted in MUSE Mix Studio',
                  {
                    isMixPlaylist: true,
                    crossfadeSec: DEFAULT_MIX_CROSSFADE_SEC,
                    cover: tracks[0]?.cover || ''
                  }
                );
                playerStore.addTracksToPlaylist(created.id, tracks);
                setIsSavedPlaylist(true);
                onShowToast?.(`Saved "${created.title}" to Library (8s crossfade included)`);
                onOpenPlaylist?.(playerStore.getPlaylist(created.id) || created);
              }}
            >
              {isSavedPlaylist ? <Check size={15} /> : <Plus size={15} />}
              <span>{isSavedPlaylist ? 'Saved in Library' : 'Save Mix Playlist'}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="custom-pl-tracks-container">
        <div className="custom-pl-tracks-list">
          {tracks.map((track, idx) => {
            const isTrackActive = currentTrack?.videoId === track.videoId;
            const isLiked = playerStore.isLiked(track.videoId || track.id);
            const durLabel = formatTrackDuration(track);
            return (
              <div
                key={`pc-mix-tr-${track.videoId || track.id}-${idx}`}
                className={`custom-pl-track-row ${isTrackActive ? 'is-active-row' : ''}`}
                onClick={() => onPlayMixQueue?.(tracks, idx, DEFAULT_MIX_CROSSFADE_SEC)}
              >
                <span className="cpl-col-idx">
                  <span className="cpl-idx-num">{idx + 1}</span>
                </span>
                <div className="cpl-col-title cpl-title-cell">
                  <img src={track.cover} alt={track.title} className="cpl-track-thumb" />
                  <div className="cpl-track-meta">
                    <span className={`cpl-track-title ${isTrackActive ? 'active-title' : ''}`}>{track.title}</span>
                    <span className="cpl-track-artist-sub">{track.artist}</span>
                  </div>
                </div>
                <div className="cpl-col-artist cpl-artist-cell">
                  <span>{track.mixCluster || track.album || track.artist}</span>
                </div>
                <span className="cpl-col-time cpl-duration-text">{durLabel}</span>
                <div className="cpl-col-actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="btn-cpl-row-action"
                    onClick={() => onToggleLike?.(track)}
                  >
                    <Heart
                      size={15}
                      fill={isLiked ? '#E53935' : 'transparent'}
                      color={isLiked ? '#E53935' : 'var(--text-muted)'}
                    />
                  </button>
                  <button
                    type="button"
                    className="btn-cpl-row-action"
                    onClick={(e) => onOpenTrackMenu?.(e, track)}
                  >
                    <MoreVertical size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
