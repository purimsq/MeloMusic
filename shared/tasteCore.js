// Shared Adaptive Taste Engine Core: Multi-Device Listen Merge, Radio Re-Ranking, Search Ranking & For You
import {
  isCompilationOrMegaMixTrack,
  getCanonicalTrackKey,
  extractPrimaryArtist,
  normalizeArtistKey,
  extractVideoId
} from './trackUtils.js';

export const TASTE_PROFILE_KEY = 'muse_taste_profile_v1';
export const MAX_TRACK_TELEMETRY = 250;
export const MAX_ARTIST_AFFINITIES = 64;
export const MAX_RECENT_PLAYED_KEYS = 120;
export const ON_REPEAT_LIMIT = 20;
export const FOR_YOU_MIN_QUALIFIED_SONGS = 21; // Strictly >20 qualifying tracks before revealing "For You"
export const FOR_YOU_MIN_PLAYS = 10;           // >=10 verified listens per track
export const FOR_YOU_MIN_COMPLETIONS = 4;      // proves genuine full listens, not rapid partial starts
export const FOR_YOU_MAX_SKIP_RATIO = 0.2;     // reject tracks skipped >20% of plays

const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;
const SIMULTANEOUS_DEDUPE_MS = 45 * 1000;
const MAX_DEVICE_BUCKETS = 4;

const DEFAULT_ARTWORK = 'https://images.unsplash.com/photo-1614613535708-5e7f61d40a8a?auto=format&fit=crop&w=400&q=80';

function isTrackEligibleForStreamPlaylist(track) {
  if (!track || typeof track !== 'object') return false;
  if (track.isDeviceTrack || track.source === 'device' || track.isLocal) return false;
  if (isCompilationOrMegaMixTrack(track)) return false;
  return Boolean(track.title && (extractVideoId(track) || track.id));
}

function createEmptyProfile() {
  return {
    v: 1,
    seededAt: 0,
    tracks: {},
    artists: {},
    recent: []
  };
}

function decodeDevTuple(raw) {
  if (!raw) return null;
  if (Array.isArray(raw)) {
    return {
      p: Math.max(0, Math.round(Number(raw[0]) || 0)),
      c: Math.max(0, Math.round(Number(raw[1]) || 0)),
      s: Math.max(0, Math.round(Number(raw[2]) || 0)),
      r: Math.max(0, Math.round(Number(raw[3]) || 0))
    };
  }
  if (typeof raw === 'object') {
    return {
      p: Math.max(0, Math.round(Number(raw.p) || 0)),
      c: Math.max(0, Math.round(Number(raw.c) || 0)),
      s: Math.max(0, Math.round(Number(raw.s) || 0)),
      r: Math.max(0, Math.round(Number(raw.r) || 0))
    };
  }
  return null;
}

function encodeDevTuple(d) {
  const arr = [
    Math.max(0, Math.round(Number(d?.p) || 0)),
    Math.max(0, Math.round(Number(d?.c) || 0)),
    Math.max(0, Math.round(Number(d?.s) || 0)),
    Math.max(0, Math.round(Number(d?.r) || 0))
  ];
  while (arr.length > 0 && arr[arr.length - 1] === 0) arr.pop();
  return arr;
}

function compactDeviceKey(rawId = 'def') {
  const s = String(rawId || 'def').trim();
  if (!s) return 'def';
  if (s.startsWith('mobile-')) return `m${s.slice(-6)}`;
  if (s.startsWith('pc-')) return `p${s.slice(-6)}`;
  return s.length > 8 ? s.slice(-8) : s;
}

function sanitizeDevMap(devsRaw) {
  if (!devsRaw || typeof devsRaw !== 'object') return undefined;
  const entries = Object.entries(devsRaw)
    .filter(([k]) => Boolean(k))
    .map(([k, raw]) => {
      const dec = decodeDevTuple(raw);
      if (!dec || (dec.p + dec.c + dec.s + dec.r) === 0) return null;
      return [compactDeviceKey(k), encodeDevTuple(dec)];
    })
    .filter(Boolean);

  if (entries.length === 0) return undefined;

  const kept = entries.slice(0, MAX_DEVICE_BUCKETS);
  const out = {};
  for (const [k, v] of kept) out[k] = v;
  return out;
}

function sumDevField(devs, field) {
  if (!devs || typeof devs !== 'object') return 0;
  const idx = field === 'p' ? 0 : field === 'c' ? 1 : field === 's' ? 2 : 3;
  let total = 0;
  for (const raw of Object.values(devs)) {
    if (Array.isArray(raw)) total += Math.max(0, Number(raw[idx]) || 0);
    else total += Math.max(0, Number(raw?.[field]) || 0);
  }
  return total;
}

function sanitizeCompactTrackEntry(entry) {
  if (!entry || typeof entry !== 'object' || !entry.k || !entry.title) return null;
  const devs = sanitizeDevMap(entry.devs);
  const devP = sumDevField(devs, 'p');
  const devC = sumDevField(devs, 'c');
  const devS = sumDevField(devs, 's');
  const devR = sumDevField(devs, 'r');

  const rawP = Math.max(0, Math.round(Number(entry.plays) || 0));
  const rawC = Math.max(0, Math.round(Number(entry.comps) || 0));
  const rawS = Math.max(0, Math.round(Number(entry.skips) || 0));
  const rawR = Math.max(0, Math.round(Number(entry.srch) || 0));

  const baseP = entry.baseP !== undefined ? Math.max(0, Math.round(Number(entry.baseP) || 0)) : Math.max(0, rawP - devP);
  const baseC = entry.baseC !== undefined ? Math.max(0, Math.round(Number(entry.baseC) || 0)) : Math.max(0, rawC - devC);
  const baseS = entry.baseS !== undefined ? Math.max(0, Math.round(Number(entry.baseS) || 0)) : Math.max(0, rawS - devS);
  const baseR = entry.baseR !== undefined ? Math.max(0, Math.round(Number(entry.baseR) || 0)) : Math.max(0, rawR - devR);

  const out = {
    k: String(entry.k).slice(0, 120),
    id: String(entry.id || '').slice(0, 80),
    vid: String(entry.vid || '').slice(0, 16),
    title: String(entry.title || '').slice(0, 160),
    artist: String(entry.artist || 'Unknown Artist').slice(0, 120),
    album: String(entry.album || '').slice(0, 120),
    dur: Math.max(0, Number(entry.dur) || 0),
    cov: String(entry.cov || '').slice(0, 320),
    plays: baseP + devP,
    comps: baseC + devC,
    skips: baseS + devS,
    srch: baseR + devR,
    liked: Boolean(entry.liked),
    lastAt: Math.max(0, Number(entry.lastAt) || 0)
  };
  if (baseP > 0) out.baseP = baseP;
  if (baseC > 0) out.baseC = baseC;
  if (baseS > 0) out.baseS = baseS;
  if (baseR > 0) out.baseR = baseR;
  if (devs) out.devs = devs;
  return out;
}

function sanitizeCompactArtistEntry(entry) {
  if (!entry || typeof entry !== 'object' || !entry.name) return null;
  const devs = sanitizeDevMap(entry.devs);
  const devP = sumDevField(devs, 'p');
  const devC = sumDevField(devs, 'c');
  const devS = sumDevField(devs, 's');
  const devR = sumDevField(devs, 'r');

  const rawP = Math.max(0, Math.round(Number(entry.plays) || 0));
  const rawC = Math.max(0, Math.round(Number(entry.comps) || 0));
  const rawS = Math.max(0, Math.round(Number(entry.skips) || 0));
  const rawR = Math.max(0, Math.round(Number(entry.srch) || 0));

  const baseP = entry.baseP !== undefined ? Math.max(0, Math.round(Number(entry.baseP) || 0)) : Math.max(0, rawP - devP);
  const baseC = entry.baseC !== undefined ? Math.max(0, Math.round(Number(entry.baseC) || 0)) : Math.max(0, rawC - devC);
  const baseS = entry.baseS !== undefined ? Math.max(0, Math.round(Number(entry.baseS) || 0)) : Math.max(0, rawS - devS);
  const baseR = entry.baseR !== undefined ? Math.max(0, Math.round(Number(entry.baseR) || 0)) : Math.max(0, rawR - devR);

  const out = {
    name: String(entry.name).slice(0, 100),
    plays: baseP + devP,
    comps: baseC + devC,
    skips: baseS + devS,
    likes: Math.max(0, Math.round(Number(entry.likes) || 0)),
    srch: baseR + devR,
    score: Number.isFinite(Number(entry.score)) ? Number(Number(entry.score).toFixed(2)) : 0,
    lastAt: Math.max(0, Number(entry.lastAt) || 0)
  };
  if (baseP > 0) out.baseP = baseP;
  if (baseC > 0) out.baseC = baseC;
  if (baseS > 0) out.baseS = baseS;
  if (baseR > 0) out.baseR = baseR;
  if (devs) out.devs = devs;
  return out;
}

function mergeDeviceMaps(lDevs = {}, cDevs = {}) {
  const keys = new Set([...Object.keys(lDevs || {}), ...Object.keys(cDevs || {})]);
  if (keys.size === 0) return { devs: undefined, overflow: { p: 0, c: 0, s: 0, r: 0 } };
  const mergedEntries = [];
  for (const k of keys) {
    const ld = decodeDevTuple(lDevs?.[k]);
    const cd = decodeDevTuple(cDevs?.[k]);
    const merged = {
      p: Math.max(ld?.p || 0, cd?.p || 0),
      c: Math.max(ld?.c || 0, cd?.c || 0),
      s: Math.max(ld?.s || 0, cd?.s || 0),
      r: Math.max(ld?.r || 0, cd?.r || 0)
    };
    if ((merged.p + merged.c + merged.s + merged.r) > 0) {
      mergedEntries.push([compactDeviceKey(k), merged]);
    }
  }
  const kept = mergedEntries.slice(0, MAX_DEVICE_BUCKETS);
  const dropped = mergedEntries.slice(MAX_DEVICE_BUCKETS);
  const overflow = { p: 0, c: 0, s: 0, r: 0 };
  for (const [, d] of dropped) {
    overflow.p += d.p;
    overflow.c += d.c;
    overflow.s += d.s;
    overflow.r += d.r;
  }
  const devs = kept.length > 0
    ? Object.fromEntries(kept.map(([k, d]) => [k, encodeDevTuple(d)]))
    : undefined;
  return { devs, overflow };
}

function computeTrackRepeatScore(entry, playlistTrackCounts, now = Date.now()) {
  const plays = entry.plays || 0;
  const comps = entry.comps || 0;
  const skips = entry.skips || 0;
  const srch = entry.srch || 0;
  const inPlaylists = playlistTrackCounts.get(entry.k) || 0;
  const likedBonus = entry.liked ? 3.2 : 0;

  const rawEngagement = (plays * 1.7) + (comps * 2.4) + likedBonus + (Math.min(inPlaylists, 3) * 1.3) + (srch * 0.7) - (skips * 2.8);
  if (rawEngagement <= 0) return 0;

  const ageMs = Math.max(0, now - (entry.lastAt || now));
  const decay = 0.35 + 0.65 * Math.pow(0.5, ageMs / FOURTEEN_DAYS_MS);
  return rawEngagement * decay;
}

export function arrangeOnRepeatSequence(scoredItems, limit = ON_REPEAT_LIMIT, fallbackCover = DEFAULT_ARTWORK) {
  if (!Array.isArray(scoredItems) || scoredItems.length === 0) return [];
  const hydrate = (entry) => {
    const vid = entry.vid || '';
    const cover = entry.cov || (vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : fallbackCover);
    const id = entry.id || (vid ? `yt-${vid}` : entry.k);
    return {
      id,
      videoId: vid || undefined,
      youtubeId: vid || undefined,
      title: entry.title,
      artist: entry.artist || 'Featured Artist',
      album: entry.album || '',
      duration: entry.dur || 210,
      cover,
      thumbnail: cover,
      type: 'Song',
      playCount: entry.plays || 0,
      completeCount: entry.comps || 0
    };
  };

  const normalizeItem = (raw, idx) => {
    if (raw?.entry) return raw;
    const tr = raw?.track || raw || {};
    return {
      entry: {
        k: getCanonicalTrackKey(tr) || `item-${idx}`,
        id: tr.id || `yt-${idx}`,
        vid: tr.videoId || tr.youtubeId || null,
        title: tr.title || '',
        artist: tr.artist || '',
        album: tr.album || '',
        dur: Number(tr.duration) || 210,
        cov: tr.cover || '',
        lastAt: tr.lastAt || Date.now()
      },
      _rawTrack: raw?.track || null,
      score: Number(raw?.repeatScore ?? raw?.score ?? Math.max(0, 100 - idx)),
      isGenuineRepeat: Boolean(raw?.isGenuineRepeat)
    };
  };

  const pool = scoredItems.map(normalizeItem).slice(0, Math.max(limit * 2, limit));
  const arranged = [];
  const usedKeys = new Set();

  const first = pool.shift();
  if (!first) return [];
  arranged.push(first);
  usedKeys.add(first.entry.k);

  while (arranged.length < limit && pool.length > 0) {
    const prev1 = arranged[arranged.length - 1];
    const prev2 = arranged[arranged.length - 2];
    const prevArtist1 = normalizeArtistKey(prev1.entry.artist);
    const prevArtist2 = prev2 ? normalizeArtistKey(prev2.entry.artist) : '';
    const prevDur = Number(prev1.entry.dur) || 210;
    const prevWasFreshBurst = arranged.length % 2 === 1;

    let bestIdx = 0;
    let bestFlowScore = -Infinity;

    for (let i = 0; i < pool.length; i++) {
      const item = pool[i];
      if (usedKeys.has(item.entry.k)) continue;

      const curArtist = normalizeArtistKey(item.entry.artist);
      let flowScore = item.score;

      if (curArtist && curArtist === prevArtist1) {
        flowScore -= 100;
      } else if (curArtist && curArtist === prevArtist2) {
        flowScore -= 18;
      }

      const isFreshBurst = (Date.now() - (item.entry.lastAt || 0)) < 7 * 24 * 60 * 60 * 1000;
      if (isFreshBurst === prevWasFreshBurst) {
        flowScore += 1.4;
      }

      const durDiff = Math.abs((Number(item.entry.dur) || 210) - prevDur);
      if (durDiff >= 25 && durDiff <= 120) {
        flowScore += 0.9;
      }

      if (flowScore > bestFlowScore) {
        bestFlowScore = flowScore;
        bestIdx = i;
      }
    }

    const [chosen] = pool.splice(bestIdx, 1);
    if (chosen) {
      arranged.push(chosen);
      usedKeys.add(chosen.entry.k);
    } else {
      break;
    }
  }

  return arranged.map((item) => ({
    ...(item._rawTrack || hydrate(item.entry)),
    repeatScore: Number(item.score.toFixed(2)),
    isGenuineRepeat: Boolean(item.isGenuineRepeat)
  }));
}

export class TasteEngineCore {
  constructor(adapter = {}) {
    this.adapter = {
      storageKey: TASTE_PROFILE_KEY,
      fallbackCover: DEFAULT_ARTWORK,
      getLikedSongs: () => [],
      getRecentHistory: () => [],
      getPlaylists: () => [],
      getFavoriteArtists: () => [],
      isSongLiked: () => false,
      getCuratedArtists: () => [],
      getDeviceId: () => 'default-dev',
      scheduleCloudSync: () => {},
      onProfileChanged: () => {},
      onForYouUnlocked: () => {},
      forYouUnlockStorageKey: 'muse_for_you_unlocked_v2',
      ...adapter
    };
    this._profile = null;
    this._emitTimer = null;
    this._playGuards = new Map();
  }

  _getPlayGuard(k) {
    return this._playGuards.get(k) || null;
  }

  _setPlayGuard(k, patch) {
    const prev = this._playGuards.get(k) || {};
    this._playGuards.set(k, { ...prev, ...patch });
    if (this._playGuards.size > 16) {
      const oldest = this._playGuards.keys().next().value;
      this._playGuards.delete(oldest);
    }
  }

  _devId() {
    try {
      return compactDeviceKey(this.adapter.getDeviceId?.() || 'def');
    } catch {
      return 'def';
    }
  }

  _bumpDevField(entry, devId, field, delta) {
    if (!entry.devs || typeof entry.devs !== 'object') entry.devs = {};
    const dec = decodeDevTuple(entry.devs[devId]) || { p: 0, c: 0, s: 0, r: 0 };
    dec[field] = Math.max(0, (dec[field] || 0) + delta);
    entry.devs[devId] = encodeDevTuple(dec);

    const baseKey = field === 'p' ? 'baseP' : field === 'c' ? 'baseC' : field === 's' ? 'baseS' : 'baseR';
    const totalKey = field === 'p' ? 'plays' : field === 'c' ? 'comps' : field === 's' ? 'skips' : 'srch';
    const devSum = sumDevField(entry.devs, field);
    if (entry[baseKey] === undefined) {
      const inferredBase = Math.max(0, (entry[totalKey] || 0) - (devSum - delta));
      if (inferredBase > 0) entry[baseKey] = inferredBase;
    }
    entry[totalKey] = (entry[baseKey] || 0) + devSum;
  }

  _readProfile() {
    if (this._profile) return this._profile;
    try {
      const key = this.adapter.storageKey || TASTE_PROFILE_KEY;
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this._profile = {
            v: 1,
            seededAt: Number(parsed.seededAt) || 0,
            tracks: parsed.tracks && typeof parsed.tracks === 'object' ? parsed.tracks : {},
            artists: parsed.artists && typeof parsed.artists === 'object' ? parsed.artists : {},
            recent: Array.isArray(parsed.recent) ? parsed.recent : []
          };
          return this._profile;
        }
      }
    } catch {}
    this._profile = createEmptyProfile();
    this.seedFromLibraryIfSparse();
    return this._profile;
  }

  _saveProfile({ syncCloud = true, emitEvent = true } = {}) {
    const p = this._profile || createEmptyProfile();
    this._pruneIfNeeded(p);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.adapter.storageKey || TASTE_PROFILE_KEY, JSON.stringify(p));
      }
    } catch {}
    if (syncCloud) {
      try { this.adapter.scheduleCloudSync?.(); } catch {}
    }
    if (emitEvent) {
      if (this._emitTimer) clearTimeout(this._emitTimer);
      this._emitTimer = setTimeout(() => {
        try {
          this.adapter.onProfileChanged?.();
        } catch {}
      }, 80);
    }
  }

  _pruneIfNeeded(profile) {
    const now = Date.now();
    const trackEntries = Object.values(profile.tracks || {});
    if (trackEntries.length > MAX_TRACK_TELEMETRY) {
      trackEntries.sort((a, b) => {
        const keepScoreA = (a.liked ? 12 : 0) + (a.plays * 2) + (a.comps * 2.5) - (a.skips * 1.5) - Math.min(20, (now - (a.lastAt || 0)) / FOURTEEN_DAYS_MS);
        const keepScoreB = (b.liked ? 12 : 0) + (b.plays * 2) + (b.comps * 2.5) - (b.skips * 1.5) - Math.min(20, (now - (b.lastAt || 0)) / FOURTEEN_DAYS_MS);
        return keepScoreB - keepScoreA;
      });
      const nextTracks = {};
      trackEntries.slice(0, MAX_TRACK_TELEMETRY).forEach((e) => {
        if (e?.k) nextTracks[e.k] = e;
      });
      profile.tracks = nextTracks;
    }

    const artistEntries = Object.entries(profile.artists || {});
    if (artistEntries.length > MAX_ARTIST_AFFINITIES) {
      artistEntries.sort((a, b) => ((b[1]?.score || 0) - (a[1]?.score || 0)) || ((b[1]?.lastAt || 0) - (a[1]?.lastAt || 0)));
      const nextArtists = {};
      artistEntries.slice(0, MAX_ARTIST_AFFINITIES).forEach(([k, v]) => {
        nextArtists[k] = v;
      });
      profile.artists = nextArtists;
    }

    if (Array.isArray(profile.recent) && profile.recent.length > MAX_RECENT_PLAYED_KEYS) {
      profile.recent = profile.recent.slice(0, MAX_RECENT_PLAYED_KEYS);
    }
  }

  seedFromLibraryIfSparse() {
    const p = this._profile || createEmptyProfile();
    if (Object.keys(p.tracks || {}).length > 0) return false;

    const liked = this.adapter.getLikedSongs?.() || [];
    const recent = this.adapter.getRecentHistory?.() || [];
    const playlists = this.adapter.getPlaylists?.() || [];
    const hasCustomPlaylistTracks = playlists.some(
      (pl) => !pl?.isLikedFolder && pl?.id !== 'playlist-liked-songs' && Array.isArray(pl?.tracks) && pl.tracks.length > 0
    );

    if (liked.length === 0 && recent.length === 0 && !hasCustomPlaylistTracks) {
      p.seededAt = p.seededAt || Date.now();
      return false;
    }

    const now = Date.now();
    const upsertSeed = (track, { likedDelta = 0, playDelta = 0, at = now }) => {
      if (!isTrackEligibleForStreamPlaylist(track)) return;
      const entry = this._upsertTrackRecord(p, track, at);
      if (!entry) return;
      if (likedDelta > 0) entry.liked = true;
      if (playDelta > 0) {
        entry.plays = Math.min(4, (entry.plays || 0) + playDelta);
        entry.baseP = entry.plays;
      }
      const artKey = normalizeArtistKey(entry.artist);
      if (artKey) {
        const art = this._upsertArtistRecord(p, extractPrimaryArtist(entry.artist), artKey, at);
        art.score = Number((art.score + (likedDelta * 2.5) + (playDelta * 1.1)).toFixed(2));
        art.likes += likedDelta;
        art.plays += playDelta;
        art.baseP = art.plays;
      }
    };

    liked.forEach((t, idx) => upsertSeed(t, { likedDelta: 1, playDelta: 1, at: Number(t.likedAt) || (now - idx * 60000) }));
    recent.forEach((t, idx) => upsertSeed(t, { playDelta: 1, at: Number(t.playedAt) || (now - idx * 120000) }));
    playlists.forEach((pl) => {
      if (pl?.isLikedFolder || pl?.id === 'playlist-liked-songs') return;
      (pl?.tracks || []).forEach((t) => upsertSeed(t, { playDelta: 1, at: Number(pl.createdAt) || now }));
    });

    const recentSeen = new Set((p.recent || []).map((r) => r?.k).filter(Boolean));
    recent.slice(0, MAX_RECENT_PLAYED_KEYS).forEach((t) => {
      const k = getCanonicalTrackKey(t);
      if (k && !recentSeen.has(k)) {
        recentSeen.add(k);
        p.recent.push({ k, at: Number(t.playedAt) || now });
      }
    });

    p.seededAt = now;
    this._profile = p;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.adapter.storageKey || TASTE_PROFILE_KEY, JSON.stringify(p));
      }
    } catch {}
    return true;
  }

  _seedFromExistingLibraryIfEmpty() {
    this.seedFromLibraryIfSparse();
  }

  _upsertTrackRecord(profile, track, now = Date.now()) {
    const k = getCanonicalTrackKey(track);
    if (!k) return null;
    const vid = extractVideoId(track);
    const existing = profile.tracks[k];
    const cov = String(track.cover || track.thumbnail || (vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : '')).slice(0, 320);

    if (existing) {
      if (vid && !existing.vid) existing.vid = vid;
      if (track.id && !existing.id) existing.id = String(track.id).slice(0, 80);
      if (cov && (!existing.cov || existing.cov.includes('unsplash'))) existing.cov = cov;
      if (track.album && !existing.album) existing.album = String(track.album).slice(0, 120);
      if (Number(track.duration) > 0 && !existing.dur) existing.dur = Math.round(Number(track.duration));
      existing.lastAt = Math.max(existing.lastAt || 0, now);
      return existing;
    }

    const created = sanitizeCompactTrackEntry({
      k,
      id: track.id || (vid ? `yt-${vid}` : k),
      vid,
      title: track.title || 'Unknown Track',
      artist: track.artist || 'Featured Artist',
      album: track.album || '',
      dur: Number(track.duration) || 210,
      cov,
      plays: 0,
      comps: 0,
      skips: 0,
      srch: 0,
      liked: Boolean(this.adapter.isSongLiked?.(track)),
      lastAt: now
    });
    if (created) profile.tracks[k] = created;
    return created;
  }

  _upsertArtistRecord(profile, displayName, artistKey, now = Date.now()) {
    const existing = profile.artists[artistKey];
    if (existing) {
      if (displayName && displayName.length >= existing.name.length) existing.name = displayName.slice(0, 100);
      existing.lastAt = Math.max(existing.lastAt || 0, now);
      return existing;
    }
    const created = sanitizeCompactArtistEntry({
      name: displayName || artistKey,
      plays: 0,
      comps: 0,
      skips: 0,
      likes: 0,
      srch: 0,
      score: 0,
      lastAt: now
    });
    profile.artists[artistKey] = created;
    return created;
  }

  recordPlay(track) {
    if (!isTrackEligibleForStreamPlaylist(track)) return;
    const p = this._readProfile();
    const now = Date.now();
    const devId = this._devId();
    const entry = this._upsertTrackRecord(p, track, now);
    if (!entry) return;

    const guard = this._getPlayGuard(entry.k);
    const isSimultaneousOtherDevice =
      guard?.ld &&
      guard.ld !== devId &&
      guard.la &&
      (now - guard.la) < SIMULTANEOUS_DEDUPE_MS;

    if (!isSimultaneousOtherDevice) {
      this._bumpDevField(entry, devId, 'p', 1);
    }
    this._setPlayGuard(entry.k, { ld: devId, la: now });
    entry.lastAt = now;
    entry.liked = Boolean(this.adapter.isSongLiked?.(track)) || entry.liked;

    p.recent = [{ k: entry.k, at: now }, ...(p.recent || []).filter((r) => r?.k !== entry.k)].slice(0, MAX_RECENT_PLAYED_KEYS);

    const primaryArtist = extractPrimaryArtist(entry.artist);
    const artKey = normalizeArtistKey(primaryArtist);
    if (artKey && !isSimultaneousOtherDevice) {
      const art = this._upsertArtistRecord(p, primaryArtist, artKey, now);
      this._bumpDevField(art, devId, 'p', 1);
      art.score = Number((art.score + 1.0).toFixed(2));
    }

    this._saveProfile({ syncCloud: true, emitEvent: true });
  }

  recordTrackOutcome(track, { completed = false, skippedEarly = false, listenedSec = 0 } = {}) {
    if (!isTrackEligibleForStreamPlaylist(track)) return;
    const p = this._readProfile();
    const now = Date.now();
    const devId = this._devId();
    const entry = this._upsertTrackRecord(p, track, now);
    if (!entry) return;

    const primaryArtist = extractPrimaryArtist(entry.artist);
    const artKey = normalizeArtistKey(primaryArtist);
    const art = artKey ? this._upsertArtistRecord(p, primaryArtist, artKey, now) : null;

    if (completed) {
      const guard = this._getPlayGuard(entry.k);
      const isSimultaneousComp =
        guard?.cd &&
        guard.cd !== devId &&
        guard.ca &&
        (now - guard.ca) < SIMULTANEOUS_DEDUPE_MS;
      if (!isSimultaneousComp) {
        this._bumpDevField(entry, devId, 'c', 1);
        if (art) {
          this._bumpDevField(art, devId, 'c', 1);
          art.score = Number((art.score + 2.8).toFixed(2));
        }
      }
      this._setPlayGuard(entry.k, { cd: devId, ca: now });
    } else if (skippedEarly) {
      this._bumpDevField(entry, devId, 's', 1);
      if (art) {
        this._bumpDevField(art, devId, 's', 1);
        art.score = Number(Math.max(-15, art.score - 1.2).toFixed(2));
      }
    } else if (listenedSec >= 35 && art) {
      art.score = Number((art.score + 0.9).toFixed(2));
    }

    this._saveProfile({ syncCloud: true, emitEvent: true });
  }

  recordSearchIntent(query, track = null) {
    const p = this._readProfile();
    const now = Date.now();
    const devId = this._devId();
    let changed = false;

    if (track && isTrackEligibleForStreamPlaylist(track)) {
      const entry = this._upsertTrackRecord(p, track, now);
      if (entry) {
        this._bumpDevField(entry, devId, 'r', 1, now);
        const primaryArtist = extractPrimaryArtist(entry.artist);
        const artKey = normalizeArtistKey(primaryArtist);
        if (artKey) {
          const art = this._upsertArtistRecord(p, primaryArtist, artKey, now);
          this._bumpDevField(art, devId, 'r', 1, now);
          art.score = Number((art.score + 0.8).toFixed(2));
        }
        changed = true;
      }
    } else if (query) {
      const qLower = String(query).trim().toLowerCase();
      const catalog = this.adapter.getCuratedArtists?.() || [];
      const matched = catalog.find((a) => a?.name?.toLowerCase() === qLower || qLower.includes(String(a?.name || '').toLowerCase()));
      if (matched) {
        const artKey = normalizeArtistKey(matched.name);
        const art = this._upsertArtistRecord(p, matched.name, artKey, now);
        this._bumpDevField(art, devId, 'r', 1, now);
        art.score = Number((art.score + 0.6).toFixed(2));
        changed = true;
      }
    }

    if (changed) {
      this._saveProfile({ syncCloud: true, emitEvent: false });
    }
  }

  recordLikeChange(track, isLiked) {
    if (!isTrackEligibleForStreamPlaylist(track)) return;
    const p = this._readProfile();
    const now = Date.now();
    const entry = this._upsertTrackRecord(p, track, now);
    if (!entry) return;

    const wasLiked = entry.liked;
    entry.liked = Boolean(isLiked);
    const primaryArtist = extractPrimaryArtist(entry.artist);
    const artKey = normalizeArtistKey(primaryArtist);
    if (artKey) {
      const art = this._upsertArtistRecord(p, primaryArtist, artKey, now);
      if (isLiked && !wasLiked) {
        art.likes += 1;
        art.score = Number((art.score + 3.2).toFixed(2));
      } else if (!isLiked && wasLiked) {
        art.likes = Math.max(0, art.likes - 1);
        art.score = Number(Math.max(-10, art.score - 2.0).toFixed(2));
      }
    }

    this._saveProfile({ syncCloud: true, emitEvent: true });
  }

  _resolveFavoriteArtistEntries(customList = null) {
    const rawList = Array.isArray(customList) ? customList : (this.adapter.getFavoriteArtists?.() || []);
    const metaCache = this.adapter.getArtistMetadataCache?.() || {};
    const curated = this.adapter.getCuratedArtists?.() || [];

    const byId = new Map();
    if (metaCache && typeof metaCache === 'object') {
      Object.entries(metaCache).forEach(([idKey, entry]) => {
        if (entry?.name) {
          byId.set(String(idKey).toLowerCase(), entry.name);
          if (entry.id) byId.set(String(entry.id).toLowerCase(), entry.name);
        }
      });
    }
    for (const c of curated) {
      if (c?.name) {
        if (c.id) byId.set(String(c.id).toLowerCase(), c.name);
        byId.set(c.name.toLowerCase(), c.name);
      }
    }

    const resolved = [];
    const seenKeys = new Set();
    for (const item of rawList) {
      if (!item) continue;
      let name = '';
      if (typeof item === 'object') {
        name = String(item.name || item.artist || byId.get(String(item.id || '').toLowerCase()) || '').trim();
      } else {
        const rawStr = String(item).trim();
        const mapped = byId.get(rawStr.toLowerCase());
        if (mapped) {
          name = mapped;
        } else if (!/^dz-\d+$/i.test(rawStr)) {
          name = rawStr.replace(/^artist-/i, '').replace(/-/g, ' ').trim();
        }
      }
      if (!name || /^\d+$/.test(name)) continue;
      const key = normalizeArtistKey(name);
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      resolved.push({ key, name });
    }
    return resolved;
  }

  syncSelectedArtists(artistList = null, newlyAddedArtists = []) {
    const selectedEntries = this._resolveFavoriteArtistEntries(artistList);
    const addedEntries = this._resolveFavoriteArtistEntries(newlyAddedArtists);
    const addedKeySet = new Set(addedEntries.map((e) => e.key));
    const selectedKeySet = new Set(selectedEntries.map((e) => e.key));

    const p = this._readProfile();
    const now = Date.now();
    let changed = false;

    for (const { key, name } of selectedEntries) {
      const existing = p.artists[key];
      const isNewlyAdded = addedKeySet.has(key);
      if (!existing) {
        const art = this._upsertArtistRecord(p, name, key, now);
        art.score = isNewlyAdded ? 3.2 : 2.5;
        changed = true;
      } else {
        const hasRealSignals = (existing.plays || 0) + (existing.comps || 0) + (existing.likes || 0) + (existing.srch || 0) > 0;
        if (isNewlyAdded && !hasRealSignals) {
          existing.score = Math.max(existing.score || 0, 3.2);
          existing.lastAt = now;
          changed = true;
        } else if (isNewlyAdded) {
          existing.score = Number(Math.min(18, (existing.score || 0) + 1.5).toFixed(2));
          existing.lastAt = now;
          changed = true;
        }
      }
    }

    // Prune pure starter-only entries (zero real interactions) for deselected artists
    for (const [k, art] of Object.entries(p.artists || {})) {
      if (selectedKeySet.has(k)) continue;
      const interactions = (art?.plays || 0) + (art?.comps || 0) + (art?.likes || 0) + (art?.srch || 0);
      if (interactions === 0) {
        delete p.artists[k];
        changed = true;
      }
    }

    if (changed) {
      this._saveProfile({ syncCloud: true, emitEvent: true });
    }
    return selectedEntries;
  }

  getDynamicPriorityArtists(limit = 5, { minConfidence = true } = {}) {
    const p = this._readProfile();
    const now = Date.now();
    const favEntries = this._resolveFavoriteArtistEntries();
    const favMap = new Map(favEntries.map((e) => [e.key, e.name]));

    const scoredByKey = new Map();
    Object.entries(p.artists || {}).forEach(([key, art]) => {
      const ageMs = Math.max(0, now - (art?.lastAt || now));
      const decayed = (art?.score || 0) * Math.pow(0.5, ageMs / FOURTEEN_DAYS_MS);
      const isFav = favMap.has(key);
      const favBoost = isFav ? 2.5 : 0;
      const interactions = (art?.plays || 0) + (art?.comps || 0);
      const isConfident = !minConfidence || isFav || (decayed >= 4.5 && (interactions >= 3 || (art?.likes || 0) >= 1));
      scoredByKey.set(key, {
        name: favMap.get(key) || art?.name || key,
        rank: decayed + favBoost,
        isConfident
      });
    });

    // Ensure newly selected favorite artists with zero prior listens still participate with starter affinity
    for (const [key, name] of favMap.entries()) {
      if (!scoredByKey.has(key)) {
        scoredByKey.set(key, {
          name,
          rank: 2.5,
          isConfident: true
        });
      }
    }

    const scored = Array.from(scoredByKey.values());
    scored.sort((a, b) => b.rank - a.rank);
    return scored.filter((s) => s.isConfident && s.rank > 1.2).slice(0, limit).map((s) => s.name);
  }

  getComplementaryRadioSeed(seedTrack = null) {
    const p = this._readProfile();
    const seedArtistKey = normalizeArtistKey(seedTrack?.artist || '');
    const topArtists = this.getDynamicPriorityArtists(6).filter((name) => normalizeArtistKey(name) !== seedArtistKey);

    const entries = Object.values(p.tracks || {}).filter((e) =>
      e && e.vid && normalizeArtistKey(e.artist) !== seedArtistKey && (e.skips <= e.comps)
    );

    if (entries.length > 0) {
      entries.sort((a, b) => ((b.comps * 2 + b.plays + (b.liked ? 2 : 0)) - (a.comps * 2 + a.plays + (a.liked ? 2 : 0))));
      const topPool = entries.slice(0, Math.min(6, entries.length));
      const pick = topPool[Math.floor(Math.random() * topPool.length)];
      if (pick) return { videoId: pick.vid, artist: pick.artist, title: pick.title };
    }

    if (topArtists.length > 0) {
      const pickArtist = topArtists[Math.floor(Math.random() * topArtists.length)];
      return { videoId: null, artist: pickArtist, title: '' };
    }

    const favArtists = this.adapter.getFavoriteArtists?.() || [];
    if (favArtists.length > 0) {
      const resolved = favArtists[Math.floor(Math.random() * favArtists.length)];
      const name = typeof resolved === 'string' ? resolved.replace(/^artist-|^dz-/, '').replace(/-/g, ' ') : resolved?.name;
      if (name && normalizeArtistKey(name) !== seedArtistKey) {
        return { videoId: null, artist: name, title: '' };
      }
    }

    return null;
  }

  rankAndDiversifyCandidates(candidates = [], { seedTrack = null, queue = [] } = {}) {
    if (!Array.isArray(candidates) || candidates.length === 0) return [];
    const p = this._readProfile();
    const now = Date.now();

    const queueKeys = new Set((queue || []).map(getCanonicalTrackKey).filter(Boolean));
    const seedKey = getCanonicalTrackKey(seedTrack);
    const seedArtistKey = normalizeArtistKey(seedTrack?.artist || '');

    const recentAtMap = new Map();
    (p.recent || []).forEach((item) => {
      if (item?.k && !recentAtMap.has(item.k)) recentAtMap.set(item.k, item.at || 0);
    });

    const favNamesLower = new Set(this._resolveFavoriteArtistEntries().map((e) => e.key));

    const totalVerifiedListens = Object.values(p.tracks || {}).reduce((acc, e) => acc + (e?.plays || 0), 0);
    const hasLearnedProfile = totalVerifiedListens >= 8 || Object.keys(p.artists || {}).length >= 3;
    const confidenceWeight = Math.min(1, Math.max(0.25, totalVerifiedListens / 12));
    const seenKeys = new Set();
    const scoredPool = [];

    candidates.forEach((track, originalIdx) => {
      if (!track || !track.title) return;
      if (isCompilationOrMegaMixTrack(track)) return;
      const k = getCanonicalTrackKey(track);
      if (!k || k === seedKey || queueKeys.has(k) || seenKeys.has(k)) return;
      seenKeys.add(k);

      const tStats = p.tracks[k];
      const artKey = normalizeArtistKey(track.artist);
      const artStats = artKey ? p.artists[artKey] : null;
      const lastPlayedAt = recentAtMap.get(k) || tStats?.lastAt || 0;
      const ageMs = lastPlayedAt ? Math.max(0, now - lastPlayedAt) : Infinity;

      let score = Math.max(0, 8 - originalIdx * 0.25);

      if (ageMs < SIX_HOURS_MS) {
        score -= 18;
      } else if (ageMs < TWO_DAYS_MS) {
        score -= 8;
      } else if (!lastPlayedAt) {
        score += 3.2;
      }

      if (tStats) {
        if (tStats.skips > tStats.comps) {
          score -= 11 * Math.min(3, tStats.skips - tStats.comps);
        } else if (tStats.liked || tStats.comps >= 2) {
          score += 2.2 * confidenceWeight;
        }
      }

      if (artStats) {
        const artAgeMs = Math.max(0, now - (artStats.lastAt || now));
        const decayedArtScore = (artStats.score || 0) * Math.pow(0.5, artAgeMs / FOURTEEN_DAYS_MS);
        score += Math.max(-8, Math.min(8, decayedArtScore * 0.65 * confidenceWeight));
      } else if (artKey && favNamesLower.has(artKey)) {
        score += hasLearnedProfile ? 2.4 : 4.6;
      }

      if (artKey && artKey === seedArtistKey) {
        score += 1.4;
      }

      score += Math.random() * 4.5;
      scoredPool.push({ track, score, artKey });
    });

    const selected = [];
    const artistCounts = new Map();
    const remaining = [...scoredPool].sort((a, b) => b.score - a.score);

    while (remaining.length > 0 && selected.length < 30) {
      const prevArt = selected.length > 0 ? selected[selected.length - 1].artKey : '';
      let bestIdx = 0;
      let bestAdjScore = -Infinity;

      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];
        const count = artistCounts.get(cand.artKey) || 0;
        let adj = cand.score;

        if (cand.artKey && cand.artKey === prevArt) adj -= 12;
        if (count >= 2) adj -= 6 * (count - 1);

        if (adj > bestAdjScore) {
          bestAdjScore = adj;
          bestIdx = i;
        }
      }

      const [picked] = remaining.splice(bestIdx, 1);
      if (picked) {
        selected.push(picked);
        if (picked.artKey) artistCounts.set(picked.artKey, (artistCounts.get(picked.artKey) || 0) + 1);
      }
    }

    return selected.map((s) => s.track);
  }

  rankSearchResults(tracks = [], query = '', filter = 'all') {
    if (!Array.isArray(tracks) || tracks.length <= 1) return Array.isArray(tracks) ? tracks : [];
    const p = this._readProfile();
    const qNorm = String(query || '').toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const qTokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];

    const parseViewsNum = (str = '') => {
      const m = String(str).match(/(\d+(?:\.\d+)?)\s*([KMB])?/i);
      if (!m) return 0;
      const val = parseFloat(m[1]) || 0;
      const mult = m[2] ? ({ k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase()] || 1) : 1;
      return val * mult;
    };

    const favNamesLower = new Set(this._resolveFavoriteArtistEntries().map((e) => e.key));

    const isSecondaryVariant = (title = '') =>
      /\b(?:cover|karaoke|instrumental|piano\s+version|acoustic\s+cover|slowed|reverb|nightcore|sped\s*up|8d\s*audio|lyrics?\s*video|remix|live\s+at|live\s+version|tribute)\b/i.test(title);
    const userRequestedVariant = isSecondaryVariant(query);

    const scored = tracks.map((track, idx) => {
      if (!track) return { track, score: -999, idx };
      const titleNorm = String(track.title || '').toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
      const artistNorm = String(track.artist || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const combinedNorm = `${titleNorm} ${artistNorm}`.trim();

      let score = Math.max(0, 6 - idx * 0.18);

      if (qNorm) {
        if (titleNorm === qNorm) score += 16;
        else if (titleNorm.startsWith(qNorm)) score += 11;
        else if (titleNorm.includes(qNorm)) score += 7.5;
        else if (artistNorm.includes(qNorm)) score += 5.5;

        if (qTokens.length > 0) {
          const hitCount = qTokens.filter((tok) => combinedNorm.includes(tok)).length;
          score += (hitCount / qTokens.length) * 6;
        }
      }

      const popCount = parseViewsNum(track.views || track.subtitle || '');
      if (popCount > 0) {
        score += Math.min(11, Math.log10(popCount + 1) * 1.15);
      }

      if (filter !== 'videos') {
        if (track.type === 'Song' || !track.type) score += 4.5;
        else if (track.type === 'Video') score -= 1.2;
      }

      if (!userRequestedVariant && isSecondaryVariant(track.title || '')) {
        score -= 10;
      }

      const isLiked = Boolean(this.adapter.isSongLiked?.(track));
      const k = getCanonicalTrackKey(track);
      const tStats = k ? p.tracks[k] : null;
      const artKey = normalizeArtistKey(track.artist);
      const artStats = artKey ? p.artists[artKey] : null;

      if (isLiked || tStats?.liked) {
        score += 18;
      }
      if (tStats) {
        if ((tStats.skips || 0) > (tStats.comps || 0)) {
          score -= 10;
        } else {
          score += Math.min(8, (tStats.plays || 0) * 1.2 + (tStats.comps || 0) * 1.6);
        }
      }
      if (artStats && (artStats.score || 0) > 2) {
        score += Math.min(4.5, artStats.score * 0.35);
      } else if (artKey && favNamesLower.has(artKey)) {
        score += 2.5;
      }

      return { track, score, idx };
    });

    scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
    return scored.map((s) => s.track);
  }

  getForYouPlaylist() {
    const p = this._readProfile();
    const now = Date.now();
    const playlists = this.adapter.getPlaylists?.() || [];
    const playlistCounts = new Map();

    playlists.forEach((pl) => {
      if (pl?.isLikedFolder || pl?.id === 'playlist-liked-songs') return;
      (pl?.tracks || []).forEach((t) => {
        const k = getCanonicalTrackKey(t);
        if (k) playlistCounts.set(k, (playlistCounts.get(k) || 0) + 1);
      });
    });

    const allEntries = Object.values(p.tracks || {});
    const qualifiedCandidates = [];

    allEntries.forEach((entry) => {
      if (!entry || !entry.title || entry.k.startsWith('dev:')) return;
      if (isCompilationOrMegaMixTrack({ title: entry.title, duration: entry.dur })) return;

      const plays = entry.plays || 0;
      const comps = entry.comps || 0;
      const skips = entry.skips || 0;
      const netListens = plays - skips;
      const totalDecisions = plays + skips;
      const skipRatio = totalDecisions > 0 ? (skips / totalDecisions) : 0;

      const isQualifiedRepeat =
        plays >= FOR_YOU_MIN_PLAYS &&
        netListens >= FOR_YOU_MIN_PLAYS &&
        (comps >= FOR_YOU_MIN_COMPLETIONS || plays >= 14) &&
        skipRatio <= FOR_YOU_MAX_SKIP_RATIO;

      if (!isQualifiedRepeat) return;

      const score = computeTrackRepeatScore(entry, playlistCounts, now);
      if (score <= 0) return;

      qualifiedCandidates.push({ entry, score, isGenuineRepeat: true });
    });

    const learnedArtistCount = Object.values(p.artists || {}).filter((a) => a && (a.score || 0) > 2.0).length;
    const isReady =
      qualifiedCandidates.length >= FOR_YOU_MIN_QUALIFIED_SONGS &&
      learnedArtistCount >= 3;

    if (!isReady) {
      return {
        id: 'playlist-for-you',
        title: 'For You',
        description: 'Unlocks once you have over 20 heavily replayed, non-skipped favorites.',
        cover: this.adapter.fallbackCover || DEFAULT_ARTWORK,
        tracks: [],
        isForYouFolder: true,
        isOnRepeatFolder: true,
        isReady: false,
        genuineRepeatCount: qualifiedCandidates.length
      };
    }

    qualifiedCandidates.sort((a, b) => b.score - a.score);
    const arranged = arrangeOnRepeatSequence(qualifiedCandidates, ON_REPEAT_LIMIT, this.adapter.fallbackCover || DEFAULT_ARTWORK);
    const genuineCount = Math.min(qualifiedCandidates.length, ON_REPEAT_LIMIT);

    try {
      const unlockKey = this.adapter.forYouUnlockStorageKey || 'muse_for_you_unlocked_v2';
      if (typeof localStorage !== 'undefined' && arranged.length >= ON_REPEAT_LIMIT && !localStorage.getItem(unlockKey)) {
        localStorage.setItem(unlockKey, '1');
        this.adapter.onForYouUnlocked?.();
      }
    } catch {}

    return {
      id: 'playlist-for-you',
      title: 'For You',
      description: 'Curated from your true 10+ listen favorites — arranged for flow.',
      cover: arranged[0]?.cover || this.adapter.fallbackCover || DEFAULT_ARTWORK,
      tracks: arranged,
      isForYouFolder: true,
      isOnRepeatFolder: true,
      isReady: true,
      genuineRepeatCount: genuineCount
    };
  }

  getOnRepeatPlaylist() {
    return this.getForYouPlaylist();
  }

  exportCompactCloudPayload() {
    const p = this._readProfile();
    this._pruneIfNeeded(p);
    const activeGuard = {};
    const now = Date.now();
    const recentGuards = Array.from(this._playGuards.entries())
      .filter(([, g]) => (g.la && (now - g.la) < SIMULTANEOUS_DEDUPE_MS) || (g.ca && (now - g.ca) < SIMULTANEOUS_DEDUPE_MS))
      .slice(-3);
    for (const [k, g] of recentGuards) {
      activeGuard[k] = g;
    }
    return {
      v: 1,
      seededAt: p.seededAt || now,
      tracks: p.tracks || {},
      artists: p.artists || {},
      recent: (p.recent || []).slice(0, MAX_RECENT_PLAYED_KEYS),
      ...(Object.keys(activeGuard).length > 0 ? { g: activeGuard } : {})
    };
  }

  mergeFromCloud(cloudProfile) {
    if (!cloudProfile || typeof cloudProfile !== 'object') return false;
    if (cloudProfile.g && typeof cloudProfile.g === 'object') {
      const now = Date.now();
      for (const [k, g] of Object.entries(cloudProfile.g)) {
        if (g && typeof g === 'object' && ((g.la && (now - g.la) < SIMULTANEOUS_DEDUPE_MS) || (g.ca && (now - g.ca) < SIMULTANEOUS_DEDUPE_MS))) {
          const prev = this._playGuards.get(k) || {};
          this._playGuards.set(k, {
            ld: (g.la || 0) >= (prev.la || 0) ? g.ld : prev.ld,
            la: Math.max(g.la || 0, prev.la || 0),
            cd: (g.ca || 0) >= (prev.ca || 0) ? g.cd : prev.cd,
            ca: Math.max(g.ca || 0, prev.ca || 0)
          });
        }
      }
    }
    const local = this._readProfile();
    let hasLocalAdditions = false;

    const mergedTracks = {};
    Object.entries(local.tracks || {}).forEach(([k, lRaw]) => {
      const l = sanitizeCompactTrackEntry({ k, ...(lRaw || {}) });
      if (l) {
        mergedTracks[k] = l;
        if (!cloudProfile.tracks?.[k]) hasLocalAdditions = true;
      }
    });

    Object.entries(cloudProfile.tracks || {}).forEach(([k, cRaw]) => {
      const c = sanitizeCompactTrackEntry({ k, ...(cRaw || {}) });
      if (!c) return;
      const l = mergedTracks[k];
      if (!l) {
        mergedTracks[k] = c;
      } else {
        const { devs, overflow } = mergeDeviceMaps(l.devs, c.devs);
        const lBaseP = l.baseP !== undefined ? l.baseP : Math.max(0, (l.plays || 0) - sumDevField(l.devs, 'p'));
        const cBaseP = c.baseP !== undefined ? c.baseP : Math.max(0, (c.plays || 0) - sumDevField(c.devs, 'p'));
        const lBaseC = l.baseC !== undefined ? l.baseC : Math.max(0, (l.comps || 0) - sumDevField(l.devs, 'c'));
        const cBaseC = c.baseC !== undefined ? c.baseC : Math.max(0, (c.comps || 0) - sumDevField(c.devs, 'c'));
        const lBaseS = l.baseS !== undefined ? l.baseS : Math.max(0, (l.skips || 0) - sumDevField(l.devs, 's'));
        const cBaseS = c.baseS !== undefined ? c.baseS : Math.max(0, (c.skips || 0) - sumDevField(c.devs, 's'));
        const lBaseR = l.baseR !== undefined ? l.baseR : Math.max(0, (l.srch || 0) - sumDevField(l.devs, 'r'));
        const cBaseR = c.baseR !== undefined ? c.baseR : Math.max(0, (c.srch || 0) - sumDevField(c.devs, 'r'));

        const nextBaseP = Math.max(lBaseP, cBaseP) + overflow.p;
        const nextBaseC = Math.max(lBaseC, cBaseC) + overflow.c;
        const nextBaseS = Math.max(lBaseS, cBaseS) + overflow.s;
        const nextBaseR = Math.max(lBaseR, cBaseR) + overflow.r;

        const nextPlays = nextBaseP + sumDevField(devs, 'p');
        const nextComps = nextBaseC + sumDevField(devs, 'c');
        if (nextPlays > (c.plays || 0) || nextComps > (c.comps || 0) || (l.liked && !c.liked)) {
          hasLocalAdditions = true;
        }

        mergedTracks[k] = sanitizeCompactTrackEntry({
          ...l,
          vid: l.vid || c.vid,
          id: l.id || c.id,
          cov: l.cov || c.cov,
          album: l.album || c.album,
          dur: l.dur || c.dur,
          baseP: nextBaseP,
          baseC: nextBaseC,
          baseS: nextBaseS,
          baseR: nextBaseR,
          devs,
          plays: nextPlays,
          comps: nextComps,
          skips: nextBaseS + sumDevField(devs, 's'),
          srch: nextBaseR + sumDevField(devs, 'r'),
          liked: Boolean(l.liked || c.liked),
          lastAt: Math.max(l.lastAt || 0, c.lastAt || 0)
        });
      }
    });

    const mergedArtists = {};
    Object.entries(local.artists || {}).forEach(([k, lRaw]) => {
      const l = sanitizeCompactArtistEntry(lRaw);
      if (l) {
        mergedArtists[k] = l;
        if (!cloudProfile.artists?.[k]) hasLocalAdditions = true;
      }
    });

    Object.entries(cloudProfile.artists || {}).forEach(([k, cRaw]) => {
      const c = sanitizeCompactArtistEntry(cRaw);
      if (!c) return;
      const l = mergedArtists[k];
      if (!l) {
        mergedArtists[k] = c;
      } else {
        const { devs, overflow } = mergeDeviceMaps(l.devs, c.devs);
        const lBaseP = l.baseP !== undefined ? l.baseP : Math.max(0, (l.plays || 0) - sumDevField(l.devs, 'p'));
        const cBaseP = c.baseP !== undefined ? c.baseP : Math.max(0, (c.plays || 0) - sumDevField(c.devs, 'p'));
        const lBaseC = l.baseC !== undefined ? l.baseC : Math.max(0, (l.comps || 0) - sumDevField(l.devs, 'c'));
        const cBaseC = c.baseC !== undefined ? c.baseC : Math.max(0, (c.comps || 0) - sumDevField(c.devs, 'c'));
        const lBaseS = l.baseS !== undefined ? l.baseS : Math.max(0, (l.skips || 0) - sumDevField(l.devs, 's'));
        const cBaseS = c.baseS !== undefined ? c.baseS : Math.max(0, (c.skips || 0) - sumDevField(c.devs, 's'));
        const lBaseR = l.baseR !== undefined ? l.baseR : Math.max(0, (l.srch || 0) - sumDevField(l.devs, 'r'));
        const cBaseR = c.baseR !== undefined ? c.baseR : Math.max(0, (c.srch || 0) - sumDevField(c.devs, 'r'));

        const nextBaseP = Math.max(lBaseP, cBaseP) + overflow.p;
        const nextBaseC = Math.max(lBaseC, cBaseC) + overflow.c;
        const nextBaseS = Math.max(lBaseS, cBaseS) + overflow.s;
        const nextBaseR = Math.max(lBaseR, cBaseR) + overflow.r;

        mergedArtists[k] = sanitizeCompactArtistEntry({
          name: (c.name && c.name.length > (l.name || '').length) ? c.name : l.name,
          baseP: nextBaseP,
          baseC: nextBaseC,
          baseS: nextBaseS,
          baseR: nextBaseR,
          devs,
          plays: nextBaseP + sumDevField(devs, 'p'),
          comps: nextBaseC + sumDevField(devs, 'c'),
          skips: nextBaseS + sumDevField(devs, 's'),
          srch: nextBaseR + sumDevField(devs, 'r'),
          likes: Math.max(l.likes || 0, c.likes || 0),
          score: Math.max(l.score || 0, c.score || 0),
          lastAt: Math.max(l.lastAt || 0, c.lastAt || 0)
        });
      }
    });

    const recentMap = new Map();
    [...(local.recent || []), ...(Array.isArray(cloudProfile.recent) ? cloudProfile.recent : [])].forEach((r) => {
      if (r?.k) {
        const prevAt = recentMap.get(r.k) || 0;
        recentMap.set(r.k, Math.max(prevAt, Number(r.at) || 0));
      }
    });
    const mergedRecent = Array.from(recentMap.entries())
      .map(([k, at]) => ({ k, at }))
      .sort((a, b) => b.at - a.at)
      .slice(0, MAX_RECENT_PLAYED_KEYS);

    this._profile = {
      v: 1,
      seededAt: Math.max(local.seededAt || 0, Number(cloudProfile.seededAt) || 0),
      tracks: mergedTracks,
      artists: mergedArtists,
      recent: mergedRecent
    };
    this._saveProfile({ syncCloud: false, emitEvent: true });
    return hasLocalAdditions;
  }

  resetSessionCache() {
    this._profile = null;
  }
}
