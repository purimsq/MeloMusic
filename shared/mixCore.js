// Shared Enterprise Party & Vibe Mix Studio Core (Presets, Multi-Genre Bridging, Mashups & Flow Sequencing)
import { isCompilationOrMegaMixTrack } from './trackUtils.js';

export const DEFAULT_MIX_CROSSFADE_SEC = 8;

export const MIX_GENRES = [
  { id: 'hip-hop', label: 'Hip-Hop', baseEnergy: 0.72, affinities: ['trap', 'rnb', 'afrobeats'], query: 'hip hop hits' },
  { id: 'rnb', label: 'R&B', baseEnergy: 0.56, affinities: ['hip-hop', 'pop', 'soul'], query: 'late night rnb slow jams hits' },
  { id: 'pop', label: 'Pop', baseEnergy: 0.74, affinities: ['dance', 'rnb', 'indie'], query: 'pop hits' },
  { id: 'afrobeats', label: 'Afrobeats', baseEnergy: 0.76, affinities: ['hip-hop', 'rnb', 'dancehall'], query: 'afrobeats party hits' },
  { id: 'dancehall', label: 'Dancehall', baseEnergy: 0.87, affinities: ['afrobeats', 'hip-hop', 'latin'], query: 'dancehall twerk bashment hits' },
  { id: 'dance', label: 'Dance / Electronic', baseEnergy: 0.88, affinities: ['pop', 'trap', 'throwbacks'], query: 'dance electronic club hits' },
  { id: 'trap', label: 'Trap', baseEnergy: 0.84, affinities: ['hip-hop', 'dance', 'rnb'], query: 'trap anthems' },
  { id: 'latin', label: 'Latin / Reggaeton', baseEnergy: 0.82, affinities: ['afrobeats', 'pop', 'dance'], query: 'reggaeton latin hits' },
  { id: 'indie', label: 'Indie / Alt', baseEnergy: 0.52, affinities: ['pop', 'rock', 'chill'], query: 'indie alt vibe' },
  { id: 'rock', label: 'Rock', baseEnergy: 0.79, affinities: ['indie', 'throwbacks', 'pop'], query: 'rock anthems' },
  { id: 'soul', label: 'Soul / Funk', baseEnergy: 0.62, affinities: ['rnb', 'throwbacks', 'pop'], query: 'neo soul funk groove' },
  { id: 'chill', label: 'Chill / Late Night', baseEnergy: 0.36, affinities: ['rnb', 'indie', 'soul'], query: 'late night chill vibe' },
  { id: 'throwbacks', label: 'Throwbacks', baseEnergy: 0.75, affinities: ['pop', 'hip-hop', 'rnb'], query: '2000s 2010s throwback party hits' }
];

export const FLOW_STYLES = [
  { id: 'warm-to-peak', label: 'Warm-up → Peak', desc: 'Builds smoothly into peak crowd anthems' },
  { id: 'nonstop-energy', label: 'Non-Stop Energy', desc: 'High-tempo heaters from track one' },
  { id: 'seamless-blend', label: 'Seamless Blend', desc: 'Steps across genres with bridge & mashup links' },
  { id: 'chill-wave', label: 'Late Night Flow', desc: 'Smooth hypnotic groove with zero harsh spikes' }
];

export const MIX_QUICK_PRESETS = [
  {
    id: 'bedroom',
    label: 'Bedroom',
    sub: 'Slow Jams & R&B',
    genres: ['rnb', 'soul', 'chill'],
    flowStyle: 'chill-wave',
    hiddenGemsLevel: 'balanced',
    discoveryMode: 'blend',
    includeMashups: false,
    artists: [
      { name: 'The Weeknd', genre: 'R&B / Synthwave' },
      { name: 'Ty Dolla $ign', genre: 'R&B / Hip-Hop' },
      { name: 'Muni Long', genre: 'R&B / Soul' },
      { name: 'Brent Faiyaz', genre: 'R&B' },
      { name: 'Summer Walker', genre: 'R&B / Soul' },
      { name: 'Bryson Tiller', genre: 'R&B / Trap Soul' },
      { name: 'SZA', genre: 'R&B / Soul' }
    ],
    signatureQueries: [
      'Often The Weeknd',
      'Simon Says YC Banks B. Smyth',
      'Or Nah Ty Dolla Sign The Weeknd Wiz Khalifa',
      'Hrs and Hrs Muni Long',
      'Girls Need Love Summer Walker',
      'Exchange Bryson Tiller',
      'Under The Influence Chris Brown',
      'PRBLMS 6LACK',
      'bedroom slow jams R&B late night'
    ]
  },
  {
    id: 'dancehall',
    label: 'Dancehall & Twerk',
    sub: 'Heavy Bass & Bashment',
    genres: ['dancehall', 'afrobeats', 'hip-hop', 'latin'],
    flowStyle: 'nonstop-energy',
    hiddenGemsLevel: 'crowd',
    discoveryMode: 'blend',
    includeMashups: true,
    artists: [
      { name: 'Masicka', genre: 'Dancehall' },
      { name: 'Vybz Kartel', genre: 'Dancehall' },
      { name: 'Popcaan', genre: 'Dancehall' },
      { name: 'Shenseea', genre: 'Dancehall / Pop' },
      { name: 'Spice', genre: 'Dancehall' },
      { name: 'Post Malone', genre: 'Hip-Hop / Pop' },
      { name: 'Sean Paul', genre: 'Dancehall' }
    ],
    signatureQueries: [
      'Brace On You Masicka',
      'Feel Post Malone Kehlani',
      'Feel Good Post Malone',
      'Fever Vybz Kartel',
      'So Mi Like It Spice',
      'Body So Good Popcaan',
      'Lick Shenseea Megan Thee Stallion',
      'dancehall twerk bashment hits'
    ]
  },
  {
    id: 'house-party',
    label: 'House Party',
    sub: 'Crowd Hits & Mashups',
    genres: ['hip-hop', 'pop', 'dance', 'throwbacks'],
    flowStyle: 'warm-to-peak',
    hiddenGemsLevel: 'crowd',
    discoveryMode: 'blend',
    includeMashups: true,
    artists: [
      { name: 'Drake', genre: 'Hip-Hop / R&B' },
      { name: 'Dua Lipa', genre: 'Dance Pop' },
      { name: 'Travis Scott', genre: 'Trap / Hip-Hop' },
      { name: 'Rihanna', genre: 'R&B / Pop' },
      { name: 'Post Malone', genre: 'Hip-Hop / Pop' },
      { name: 'Kendrick Lamar', genre: 'Hip-Hop' },
      { name: 'Justin Bieber', genre: 'Pop' }
    ]
  },
  {
    id: 'night-drive',
    label: 'Night Drive',
    sub: 'Moody & Smooth',
    genres: ['chill', 'rnb', 'hip-hop', 'indie'],
    flowStyle: 'seamless-blend',
    hiddenGemsLevel: 'deep',
    discoveryMode: 'blend',
    includeMashups: true,
    artists: [
      { name: 'The Weeknd', genre: 'R&B / Synthwave' },
      { name: 'Billie Eilish', genre: 'Alt Pop' },
      { name: 'Lana Del Rey', genre: 'Dream Pop / Indie' },
      { name: 'Travis Scott', genre: 'Trap / Hip-Hop' },
      { name: 'SZA', genre: 'R&B / Soul' },
      { name: 'Lil Tjay', genre: 'Hip-Hop / Melodic Rap' },
      { name: 'Post Malone', genre: 'Hip-Hop / Pop' }
    ]
  },
  {
    id: 'workout',
    label: 'Workout Heat',
    sub: 'Non-Stop Tempo',
    genres: ['trap', 'hip-hop', 'dance', 'rock'],
    flowStyle: 'nonstop-energy',
    hiddenGemsLevel: 'crowd',
    discoveryMode: 'blend',
    includeMashups: true,
    artists: [
      { name: 'Travis Scott', genre: 'Trap / Hip-Hop' },
      { name: 'Kendrick Lamar', genre: 'Hip-Hop' },
      { name: 'Eminem', genre: 'Hip-Hop' },
      { name: 'Kanye West', genre: 'Hip-Hop' },
      { name: 'Nicki Minaj', genre: 'Hip-Hop / Pop' },
      { name: 'Dua Lipa', genre: 'Dance Pop' },
      { name: 'PayGotti', genre: 'Hip-Hop / Trap' }
    ]
  }
];

const GENRE_BY_ID = new Map(MIX_GENRES.map((g) => [g.id, g]));

function normText(s = '') {
  return String(s || '')
    .toLowerCase()
    .replace(/['’"`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTrackKey(track) {
  if (!track || typeof track !== 'object') return '';
  const vid = String(track.youtubeId || track.videoId || '').trim();
  if (vid && /^[a-zA-Z0-9_-]{11}$/.test(vid)) return `vid:${vid}`;
  const title = normText(track.title)
    .replace(/\b(official\s*(music\s*)?video|audio|lyrics?|visualizer|hd|hq)\b/g, '')
    .trim();
  const artist = normText(track.artist).split(/\s+(feat|ft|with)\b/)[0].trim();
  return title ? `meta:${title}|${artist}` : '';
}

function extractArtistKeys(artistStr = '') {
  const parts = normText(artistStr)
    .split(/\s*(?:,|&|feat\.?|ft\.?|x|with)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [];
}

function primaryArtistKey(artistStr = '') {
  return extractArtistKeys(artistStr)[0] || '';
}

function seededVariation(key = '', pos = 0, seed = 0) {
  if (!seed) return 0;
  let hash = 2166136261 ^ (seed * 16777619) ^ (pos * 31);
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (((hash >>> 0) % 1000) / 1000 - 0.5) * 14;
}

async function runPooledTasks(taskFns = [], concurrency = 4) {
  let cursor = 0;
  const worker = async () => {
    while (cursor < taskFns.length) {
      const idx = cursor++;
      try {
        await taskFns[idx]();
      } catch {}
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, taskFns.length) }, worker));
}

export function computeMixStats(tracks = []) {
  const list = Array.isArray(tracks) ? tracks : [];
  const totalSec = list.reduce((sum, t) => sum + (Number(t?.duration) || 205), 0);
  const genreCounts = {};
  for (const t of list) {
    const g = t?.mixCluster || 'Mix';
    genreCounts[g] = (genreCounts[g] || 0) + 1;
  }
  return {
    count: list.length,
    totalDurationSec: totalSec,
    genreCounts,
    mashupCount: list.filter((t) => t?.mixRole === 'Mashup').length,
    gemCount: list.filter((t) => t?.mixRole === 'Hidden Gem').length,
    bridgeCount: list.filter((t) => t?.mixRole === 'Bridge').length
  };
}

export function isMashupTitle(title = '', artist = '') {
  const txt = `${title} ${artist}`.toLowerCase();
  return /\b(mashup|mash\s*up|blend|megamash|dj\s*edit|club\s*edit|transition\s*mix|switch\s*up|x\s+mashup)\b/.test(txt);
}

export function inferGenresFromArtists(selectedArtists = [], catalog = []) {
  const matched = new Set();
  const list = Array.isArray(selectedArtists) ? selectedArtists : [];

  for (const raw of list) {
    const name = typeof raw === 'string' ? raw : raw?.name;
    const genreText = typeof raw === 'object' && raw?.genre ? raw.genre : '';
    const artistEntry = Array.isArray(catalog) ? catalog.find((a) => normText(a.name) === normText(name)) : null;
    const combined = `${genreText} ${artistEntry?.genre || ''}`.toLowerCase();

    if (/hip[\s-]?hop|rap/.test(combined)) matched.add('hip-hop');
    if (/r&b|rnb/.test(combined)) matched.add('rnb');
    if (/pop/.test(combined)) matched.add('pop');
    if (/afrobeat|afropop|amapiano/.test(combined)) matched.add('afrobeats');
    if (/dancehall|bashment|reggae|soca|jamaic/.test(combined)) matched.add('dancehall');
    if (/dance|edm|electro|house|synth/.test(combined)) matched.add('dance');
    if (/trap/.test(combined)) matched.add('trap');
    if (/latin|reggaeton/.test(combined)) matched.add('latin');
    if (/indie|alt|dream/.test(combined)) matched.add('indie');
    if (/rock|metal|punk/.test(combined)) matched.add('rock');
    if (/soul|funk/.test(combined)) matched.add('soul');
    if (/chill|lo[\s-]?fi|ambient/.test(combined)) matched.add('chill');
  }

  return Array.from(matched);
}

export function suggestArtistsForGenres(selectedGenreIds = [], catalog = []) {
  const active = Array.isArray(selectedGenreIds) && selectedGenreIds.length > 0 ? selectedGenreIds : [];
  const baseCatalog = Array.isArray(catalog) ? catalog : [];
  const scored = baseCatalog.map((artist, idx) => {
    const inferred = inferGenresFromArtists([artist], baseCatalog);
    const overlap = active.length > 0 ? inferred.filter((g) => active.includes(g)).length : 0;
    return { artist, overlap, idx };
  });
  scored.sort((a, b) => (b.overlap - a.overlap) || (a.idx - b.idx));
  return scored.map((s) => s.artist);
}

export function suggestMashupPairings(selectedArtists = [], selectedGenres = [], catalog = []) {
  const artists = (Array.isArray(selectedArtists) ? selectedArtists : []).filter((a) => a?.name);
  const genres = (Array.isArray(selectedGenres) && selectedGenres.length > 0
    ? selectedGenres
    : inferGenresFromArtists(artists, catalog))
    .map((id) => GENRE_BY_ID.get(id)?.label)
    .filter(Boolean);

  const suggestions = [];
  if (artists.length >= 2) suggestions.push(`${artists[0].name} × ${artists[1].name} Mashup`);
  if (artists.length >= 3) suggestions.push(`${artists[0].name} × ${artists[2].name} Blend`);
  if (artists.length >= 1 && genres.length >= 1) suggestions.push(`${artists[0].name} × ${genres[0]} Club Edit`);
  if (genres.length >= 2) suggestions.push(`${genres[0]} × ${genres[1]} Transition`);
  if (suggestions.length === 0) {
    suggestions.push('Late Night R&B × Hip-Hop Blend', 'Afrobeats × Dancehall Switch');
  }
  return Array.from(new Set(suggestions)).slice(0, 4);
}

export function estimateTrackEnergy(track, clusterGenreId = 'pop') {
  const genreBase = GENRE_BY_ID.get(clusterGenreId)?.baseEnergy ?? 0.68;
  let energy = genreBase;
  const title = String(track?.title || '').toLowerCase();
  const dur = Number(track?.duration) || 200;

  if (/\b(acoustic|slowed|reverb|ballad|interlude|lullaby|unplugged|piano)\b/.test(title)) energy -= 0.24;
  if (/\b(chill|midnight|dream|rain|soft|night)\b/.test(title)) energy -= 0.12;
  if (/\b(remix|club|party|rave|fe!n|go|flex|banger|turnt|dance|hype|up|fast)\b/.test(title)) energy += 0.16;
  if (isMashupTitle(title, track?.artist || '')) energy += 0.1;

  if (dur > 0 && dur < 175) energy += 0.05;
  else if (dur > 290) energy -= 0.07;

  return Math.max(0.18, Math.min(0.98, energy));
}

function getArcTargetEnergy(flowStyle, progress) {
  const p = Math.max(0, Math.min(1, progress));
  if (flowStyle === 'nonstop-energy') return 0.78 + Math.sin(p * Math.PI) * 0.16;
  if (flowStyle === 'chill-wave') return 0.42 + Math.sin(p * Math.PI * 1.4) * 0.14;
  if (flowStyle === 'seamless-blend') return 0.56 + Math.sin(p * Math.PI) * 0.22 + (p * 0.1);
  if (p <= 0.72) return 0.48 + (p / 0.72) * 0.44;
  return 0.92 - ((p - 0.72) / 0.28) * 0.12;
}

function findMatchingGenreCluster(track, activeGenres = [], selectedArtists = [], catalog = []) {
  const artistLower = normText(track?.artist || '');
  const titleLower = normText(track?.title || '');
  const genreIds = activeGenres.length > 0 ? activeGenres : ['pop'];

  if (track?._mixGenreHint && genreIds.includes(track._mixGenreHint)) {
    return track._mixGenreHint;
  }

  for (const rawArtist of selectedArtists) {
    const aName = normText(typeof rawArtist === 'string' ? rawArtist : rawArtist?.name);
    if (aName && (artistLower.includes(aName) || titleLower.includes(aName))) {
      const inferred = inferGenresFromArtists([rawArtist], catalog);
      const overlap = inferred.find((g) => genreIds.includes(g));
      if (overlap) return overlap;
    }
  }

  return genreIds[0];
}

function detectBridgeTrack(track, selectedArtists = [], activeGenres = []) {
  const full = normText(`${track?.artist || ''} ${track?.title || ''}`);
  let hitArtists = 0;
  for (const raw of selectedArtists) {
    const aName = normText(typeof raw === 'string' ? raw : raw?.name);
    if (aName && full.includes(aName)) hitArtists += 1;
  }
  if (hitArtists >= 2) return true;
  if (isMashupTitle(track?.title, track?.artist)) return true;
  if (/\b(feat|ft|with)\b|&|,/i.test(String(track?.artist || '')) && activeGenres.length >= 2) {
    return true;
  }
  return false;
}

export function sequenceMixFlow(rawCandidates = [], config = {}) {
  const {
    artists = [],
    genres = [],
    hiddenGemsLevel = 'balanced',
    flowStyle = 'warm-to-peak',
    trackCount = 25,
    includeMashups = true,
    variationSeed = 0,
    catalog = [],
    isSongLiked = () => false,
    isCompilation = (t) => isCompilationOrMegaMixTrack(t),
    getArtwork = (t) => t?.cover || t?.thumbnail || ''
  } = config;

  const activeGenres = genres.length > 0
    ? genres
    : (inferGenresFromArtists(artists, catalog).length > 0 ? inferGenresFromArtists(artists, catalog) : ['pop', 'hip-hop']);

  const seenMap = new Map();
  const pool = [];

  for (const raw of (Array.isArray(rawCandidates) ? rawCandidates : [])) {
    if (!raw || !raw.title) continue;
    if (raw.isLocal || raw.isDeviceTrack || String(raw.id || '').startsWith('local_') || String(raw.id || '').startsWith('device-')) continue;
    if (isCompilation?.(raw)) continue;

    const dur = Number(raw.duration) || 0;
    const mashup = isMashupTitle(raw.title, raw.artist);
    if (mashup && !includeMashups) continue;
    if (mashup && dur > 0 && (dur < 75 || dur > 460)) continue;
    if (!mashup && dur > 0 && (dur < 65 || dur > 600)) continue;

    const key = getTrackKey(raw);
    if (!key) continue;
    const tier = raw._mixTier || 'crowd';
    if (seenMap.has(key)) {
      if (tier === 'signature') {
        const existing = seenMap.get(key);
        existing._mixMeta.isSignature = true;
        existing._mixMeta.crowdWeight = Math.max(existing._mixMeta.crowdWeight, 0.98);
      }
      continue;
    }

    const cluster = findMatchingGenreCluster(raw, activeGenres, artists, catalog);
    const energy = estimateTrackEnergy(raw, cluster);
    const isBridge = detectBridgeTrack(raw, artists, activeGenres);
    const isSignature = tier === 'signature';
    const isGem = tier === 'gem';
    const isDiscovery = tier === 'discovery';
    const artistKeys = extractArtistKeys(raw.artist || raw.title);

    let crowdWeight = isSignature ? 0.98 : tier === 'crowd' ? 0.85 : isGem ? 0.35 : isDiscovery ? 0.55 : 0.65;
    if (isSongLiked?.(raw)) crowdWeight = Math.min(1, crowdWeight + 0.15);

    const entry = {
      ...raw,
      cover: raw.cover || raw.thumbnail || getArtwork(raw),
      _mixMeta: {
        key,
        cluster,
        energy,
        isBridge,
        isMashup: mashup,
        isSignature,
        isGem,
        isDiscovery,
        crowdWeight,
        artistKey: artistKeys[0] || '',
        artistKeys
      }
    };
    seenMap.set(key, entry);
    pool.push(entry);
  }

  if (pool.length === 0) return [];

  const targetTotal = Math.min(pool.length, Math.max(5, Number(trackCount) || 25));
  const selected = [];
  const usedIdx = new Set();
  const recentArtistKeys = [];

  const clusterForPosition = (pos) => {
    if (activeGenres.length <= 1) return activeGenres[0];
    const bandSize = Math.max(1, targetTotal / activeGenres.length);
    const idx = Math.min(activeGenres.length - 1, Math.floor(pos / bandSize));
    return activeGenres[idx];
  };

  for (let pos = 0; pos < targetTotal; pos++) {
    const progress = targetTotal > 1 ? pos / (targetTotal - 1) : 0;
    const targetE = getArcTargetEnergy(flowStyle, progress);
    const targetCluster = clusterForPosition(pos);
    const prevTrack = selected[selected.length - 1] || null;
    const prevMeta = prevTrack?._mixMeta || null;
    const nextPosCluster = pos + 1 < targetTotal ? clusterForPosition(pos + 1) : targetCluster;
    const isTransitionStep = Boolean(prevMeta && (prevMeta.cluster !== targetCluster || targetCluster !== nextPosCluster));

    let bestIdx = -1;
    let bestScore = -Infinity;

    for (let i = 0; i < pool.length; i++) {
      if (usedIdx.has(i)) continue;
      const cand = pool[i];
      const meta = cand._mixMeta;

      let score = 0;
      score -= Math.abs(meta.energy - targetE) * 42;

      if (prevMeta) {
        const deltaE = Math.abs(meta.energy - prevMeta.energy);
        score -= (deltaE * deltaE) * 65;
        if (deltaE <= 0.14) score += 10;
      }

      if (meta.cluster === targetCluster) {
        score += 18;
      } else if (prevMeta && meta.cluster === prevMeta.cluster) {
        score += 8;
      } else if (!meta.isSignature) {
        score -= 14;
      }

      if (isTransitionStep) {
        if (meta.isBridge) score += 22;
        if (meta.isMashup && includeMashups) score += 20;
      } else if (meta.isMashup && pos === 0) {
        score -= 18;
      }

      if (meta.isSignature) {
        score += 42;
      }
      if (hiddenGemsLevel === 'crowd') {
        score += meta.crowdWeight * 22;
        if (meta.isGem) score -= 8;
      } else if (hiddenGemsLevel === 'gems') {
        score += meta.isGem ? 20 : 0;
        score -= meta.crowdWeight * 4;
      } else {
        if (pos === 0 || (progress >= 0.6 && progress <= 0.85)) {
          score += meta.crowdWeight * 16;
        } else if (meta.isGem) {
          score += 11;
        }
      }

      if (meta.artistKeys && meta.artistKeys.length > 0) {
        const recentWindow = recentArtistKeys.slice(-4).reverse();
        let worstDist = -1;
        for (const aKey of meta.artistKeys) {
          const idx = recentWindow.findIndex((set) => set.has(aKey));
          if (idx !== -1 && (worstDist === -1 || idx < worstDist)) {
            worstDist = idx;
          }
        }
        if (worstDist === 0) score -= 90;
        else if (worstDist === 1) score -= (meta.isSignature ? 16 : 45);
        else if (worstDist >= 2) score -= (meta.isSignature ? 4 : 18);
      }

      score += seededVariation(meta.key, pos, variationSeed);
      score += (pool.length - i) * 0.01;

      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    if (variationSeed > 0 && bestIdx !== -1 && pos === 0) {
      const contenders = [];
      for (let i = 0; i < pool.length; i++) {
        if (usedIdx.has(i)) continue;
        const m = pool[i]._mixMeta;
        if (m.isMashup && includeMashups) continue;
        const base = -Math.abs(m.energy - targetE) * 42 + (m.cluster === targetCluster ? 18 : -14) + m.crowdWeight * 16;
        if (base >= bestScore - 22) contenders.push(i);
      }
      if (contenders.length > 1) {
        bestIdx = contenders[variationSeed % contenders.length];
      }
    }

    if (bestIdx === -1) break;
    usedIdx.add(bestIdx);
    const chosen = pool[bestIdx];
    const m = chosen._mixMeta;

    let mixRole = 'Flow';
    if (pos === 0) mixRole = 'Opener';
    else if (m.isMashup) mixRole = 'Mashup';
    else if (isTransitionStep && m.isBridge) mixRole = 'Bridge';
    else if (m.isGem) mixRole = 'Hidden Gem';
    else if (m.isDiscovery) mixRole = 'Discovery';
    else if (progress >= 0.6 && m.energy >= 0.78) mixRole = 'Peak';
    else mixRole = GENRE_BY_ID.get(m.cluster)?.label || 'Vibe';

    recentArtistKeys.push(new Set(m.artistKeys));
    const { _mixMeta, _mixTier, _mixGenreHint, ...cleanTrack } = chosen;
    selected.push({
      ...cleanTrack,
      mixRole,
      mixEnergy: Math.round(m.energy * 100),
      mixCluster: GENRE_BY_ID.get(m.cluster)?.label || m.cluster
    });
  }

  return selected;
}

export class MixEngineCore {
  constructor(adapter = {}) {
    this.adapter = {
      catalog: [],
      sampleTracks: [],
      searchTracks: async () => [],
      isCompilation: (t) => isCompilationOrMegaMixTrack(t),
      getLikedSongs: () => [],
      getRecentHistory: () => [],
      isSongLiked: () => false,
      getArtwork: (t) => t?.cover || t?.thumbnail || '',
      ...adapter
    };
    this._candidateCache = new Map();
  }

  async generateMix(options = {}, { onProgress, onCoversDiscovered } = {}) {
    const {
      artists = [],
      genres = [],
      hiddenGemsLevel = 'balanced',
      discoveryMode = 'blend',
      includeMashups = true,
      flowStyle = 'warm-to-peak',
      trackCount = 25,
      variationSeed = 0,
      presetTitle = '',
      presetId = '',
      signatureQueries = []
    } = options;

    const cleanArtists = (Array.isArray(artists) ? artists : [])
      .map((a) => (typeof a === 'string' ? { name: a, genre: '' } : a))
      .filter((a) => a && a.name);

    const cleanSignatureQueries = Array.isArray(signatureQueries)
      ? signatureQueries.map((q) => String(q || '').trim()).filter(Boolean).slice(0, 12)
      : [];

    const activeGenres = (Array.isArray(genres) && genres.length > 0)
      ? genres.filter((id) => GENRE_BY_ID.has(id))
      : inferGenresFromArtists(cleanArtists, this.adapter.catalog);

    if (activeGenres.length === 0) {
      activeGenres.push('pop', 'hip-hop');
    }

    const report = (stage, pct) => {
      try { onProgress?.({ stage, pct }); } catch {}
    };

    const collectedCovers = new Set();
    const emitCoversFromList = (list = []) => {
      if (typeof onCoversDiscovered !== 'function') return;
      let added = false;
      for (const item of (Array.isArray(list) ? list : [])) {
        const cover = item?.cover || item?.thumbnail || (item?.youtubeId ? `https://i.ytimg.com/vi/${item.youtubeId}/hqdefault.jpg` : '');
        if (cover && !cover.startsWith('data:image/svg+xml') && !collectedCovers.has(cover)) {
          collectedCovers.add(cover);
          added = true;
        }
      }
      if (added) {
        try { onCoversDiscovered(Array.from(collectedCovers).slice(0, 12)); } catch {}
      }
    };

    const cacheSig = JSON.stringify({
      p: presetId || '',
      sq: cleanSignatureQueries,
      a: cleanArtists.map((a) => normText(a.name)).sort(),
      g: [...activeGenres].sort(),
      h: hiddenGemsLevel,
      d: discoveryMode,
      m: Boolean(includeMashups)
    });

    const cachedEntry = this._candidateCache.get(cacheSig);
    let candidates = [];
    const pushTagged = (list = [], tier = 'crowd', genreHint = null) => {
      for (const t of (Array.isArray(list) ? list : [])) {
        if (!t || !t.title) continue;
        candidates.push({
          ...t,
          _mixTier: t._mixTier || tier,
          _mixGenreHint: t._mixGenreHint || genreHint
        });
      }
      emitCoversFromList(list);
    };

    if (cachedEntry && (Date.now() - cachedEntry.fetchedAt) < 5 * 60 * 1000) {
      candidates = [...cachedEntry.candidates];
      emitCoversFromList(candidates);
      report('Re-sequencing fresh vibe flow...', 74);
    } else {
      report('Gathering artist catalogs & anthems...', 18);

      const canFetchLive = typeof navigator === 'undefined' || navigator.onLine !== false;
      const taskFns = [];

      if (canFetchLive) {
        for (const [sigIdx, sigQuery] of cleanSignatureQueries.entries()) {
          const isBroadMood = /\b(hits|mix|jams|vibes?|late night)\b/i.test(sigQuery);
          const sigGenre = activeGenres[sigIdx % Math.max(1, activeGenres.length)] || activeGenres[0];
          taskFns.push(() =>
            this.adapter.searchTracks(sigQuery, 'songs')
              .then((res) => {
                const items = (Array.isArray(res) ? res : [])
                  .filter((item) => !this.adapter.isCompilation?.(item));
                pushTagged(items.slice(0, isBroadMood ? 6 : 2), 'signature', sigGenre);
              })
              .catch(() => {})
          );
        }

        for (const [idx, artist] of cleanArtists.slice(0, 8).entries()) {
          const artistHint = inferGenresFromArtists([artist], this.adapter.catalog)[0] || activeGenres[0];
          taskFns.push(() =>
            this.adapter.searchTracks(`${artist.name} songs`, 'songs')
              .then((res) => {
                const items = Array.isArray(res) ? res : [];
                pushTagged(items.slice(0, 5), 'crowd', artistHint);
                pushTagged(items.slice(5, 11), 'gem', artistHint);
              })
              .catch(() => {})
          );

          if (hiddenGemsLevel === 'gems' || (hiddenGemsLevel === 'balanced' && idx < 2)) {
            taskFns.push(() =>
              this.adapter.searchTracks(`${artist.name} underrated deep cuts`, 'songs')
                .then((res) => pushTagged((res || []).slice(0, 5), 'gem', artistHint))
                .catch(() => {})
            );
          }
        }

        for (const gId of activeGenres.slice(0, 4)) {
          const gMeta = GENRE_BY_ID.get(gId);
          if (!gMeta) continue;
          const primarySeed = cleanArtists[0]?.name || '';
          const q = discoveryMode === 'seeds' && primarySeed
            ? `${primarySeed} ${gMeta.label} mix`
            : gMeta.query;
          taskFns.push(() =>
            this.adapter.searchTracks(q, 'songs')
              .then((res) => pushTagged((res || []).slice(0, 10), discoveryMode === 'blend' ? 'discovery' : 'crowd', gId))
              .catch(() => {})
          );
        }

        if (discoveryMode === 'blend' && cleanArtists.length > 0) {
          for (const seed of cleanArtists.slice(0, 2)) {
            const hint = inferGenresFromArtists([seed], this.adapter.catalog)[0] || activeGenres[0];
            taskFns.push(() =>
              this.adapter.searchTracks(`artists similar to ${seed.name}`, 'songs')
                .then((res) => pushTagged((res || []).slice(0, 7), 'discovery', hint))
                .catch(() => {})
            );
          }
        }

        if (includeMashups) {
          const mashQueries = [];
          if (cleanArtists.length >= 2) {
            mashQueries.push(`${cleanArtists[0].name} ${cleanArtists[1].name} mashup`);
          }
          if (cleanArtists.length >= 1) {
            const gLabel = GENRE_BY_ID.get(activeGenres[0])?.label || '';
            mashQueries.push(`${cleanArtists[0].name} ${gLabel} mashup remix`.trim());
          } else {
            const gLabel = GENRE_BY_ID.get(activeGenres[0])?.label || 'party';
            mashQueries.push(`${gLabel} dj mashup remix`);
          }
          for (const mq of mashQueries.slice(0, 2)) {
            taskFns.push(() =>
              this.adapter.searchTracks(mq, 'all')
                .then((res) => {
                  const validMashups = (res || []).filter((item) => {
                    const d = Number(item?.duration) || 0;
                    return isMashupTitle(item?.title, item?.artist) && (d === 0 || (d >= 85 && d <= 450));
                  });
                  pushTagged(validMashups.slice(0, 5), 'mashup', activeGenres[0]);
                })
                .catch(() => {})
            );
          }
        }
      }

      await runPooledTasks(taskFns, 4);

      report('Mining hidden gems & bridge tracks...', 64);

      const liked = this.adapter.getLikedSongs?.() || [];
      const recent = this.adapter.getRecentHistory?.() || [];
      const selectedNamesLower = new Set(cleanArtists.map((a) => normText(a.name)));
      for (const localCandidate of [...liked, ...recent]) {
        const aNorm = primaryArtistKey(localCandidate?.artist || '');
        if (selectedNamesLower.size === 0 || selectedNamesLower.has(aNorm)) {
          pushTagged([localCandidate], 'crowd', activeGenres[0]);
        }
      }
      if (candidates.length < 10 && Array.isArray(this.adapter.sampleTracks) && this.adapter.sampleTracks.length > 0) {
        pushTagged(this.adapter.sampleTracks, 'crowd', activeGenres[0]);
      }

      if (this._candidateCache.size >= 12) {
        const oldestKey = this._candidateCache.keys().next().value;
        this._candidateCache.delete(oldestKey);
      }
      this._candidateCache.set(cacheSig, { candidates: [...candidates], fetchedAt: Date.now() });
    }

    report('Sequencing seamless energy flow...', 88);

    const seqConfig = {
      artists: cleanArtists,
      genres: activeGenres,
      hiddenGemsLevel,
      flowStyle,
      trackCount,
      includeMashups,
      variationSeed,
      catalog: this.adapter.catalog,
      isSongLiked: this.adapter.isSongLiked,
      isCompilation: this.adapter.isCompilation,
      getArtwork: this.adapter.getArtwork
    };

    const sequenced = sequenceMixFlow(candidates, seqConfig);
    const chosenKeys = new Set(sequenced.map(getTrackKey));
    const alternates = sequenceMixFlow(
      candidates.filter((c) => !chosenKeys.has(getTrackKey(c))),
      { ...seqConfig, trackCount: 15 }
    );

    const genreLabels = activeGenres
      .map((id) => GENRE_BY_ID.get(id)?.label)
      .filter(Boolean)
      .slice(0, 3);

    let title = 'Custom Party Mix';
    if (presetTitle && cleanArtists.length >= 2) {
      title = `${presetTitle} · ${cleanArtists[0].name} & More`;
    } else if (presetTitle) {
      title = `${presetTitle} Mix`;
    } else if (cleanArtists.length >= 2) {
      title = `${cleanArtists[0].name} × ${cleanArtists[1].name} Mix`;
    } else if (cleanArtists.length === 1) {
      title = `${cleanArtists[0].name} · ${genreLabels[0] || 'Vibe'} Mix`;
    } else if (genreLabels.length > 0) {
      title = `${genreLabels.join(' × ')} Mix`;
    }

    const flowLabel = FLOW_STYLES.find((f) => f.id === flowStyle)?.label || 'Custom Flow';
    const description = [
      genreLabels.join(' · '),
      flowLabel,
      includeMashups ? 'with Mashups' : null
    ].filter(Boolean).join(' • ');

    const stats = computeMixStats(sequenced);
    report('Ready', 100);

    return {
      tracks: sequenced,
      alternates,
      title,
      description,
      stats,
      crossfadeSec: DEFAULT_MIX_CROSSFADE_SEC
    };
  }
}

