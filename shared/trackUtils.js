// Unified Track Identity, Duration, Compilation Filtering & History Merge Utilities
// Shared cleanly by MUSE Mobile (src/) and MUSE PC (desktop/)

export function parseDurationSec(text) {
  if (typeof text === 'number' && Number.isFinite(text)) return Math.max(0, text);
  if (!text || typeof text !== 'string') return 0;
  const clean = text.trim();
  if (!/^\d{1,3}:\d{2}(?::\d{2})?$/.test(clean)) return 0;
  const parts = clean.split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

const COMPILATION_TITLE_REGEX = /\b(?:full\s+album(?:\s+20\d{2})?|greatest\s+hits(?:\s+playlist|\s+20\d{2}|\s+mix|\s+collection)?|best\s+songs\s+of|all\s+songs(?:\s+of|\s+playlist|\s+collection|\s+20\d{2})?|top\s+\d+\s+(?:[\w&-]+\s+){0,2}(?:songs|hits)|non[-\s]?stop\s+(?:[\w&-]+\s+)?(?:mix|hits|songs|music|playlist)|mega[-\s]?mix|audio\s+jukebox|\d+\s*(?:hour|hours|hr|hrs)\s+(?:[\w&-]+\s+)?(?:mix|playlist|music|hits|songs|version)|songs?\s+(?:compilation|playlist)|full\s+playlist|playlist\s+20\d{2}|mashup\s+(?:collection|mix|20\d{2}))\b/i;
const LONG_MIX_TITLE_REGEX = /\b(?:mix|playlist|hits|collection|edition|medley|continuous|complete|all\s+songs)\b/i;

/**
 * Excludes multi-song YouTube compilation uploads / megamixes (e.g. 68-minute "Best Songs / Full Album" videos)
 * across search results, Quick Picks, Radio queues, For You, and Mix Studio.
 */
export function isCompilationOrMegaMixTrack(track) {
  if (!track || typeof track !== 'object') return false;
  if (track.type === 'Playlist' || track.isRemotePlaylist || track.browseId?.startsWith?.('VL') || track.browseId?.startsWith?.('PL')) {
    return false;
  }
  const dur = Math.max(
    Number(track.duration || track.dur) || 0,
    parseDurationSec(track.durationFormatted)
  );
  if (dur >= 960) return true;
  const title = String(track.title || '').trim();
  if (!title) return false;
  if (COMPILATION_TITLE_REGEX.test(title)) return true;
  if (dur >= 600 && LONG_MIX_TITLE_REGEX.test(title)) return true;
  return false;
}

export function extractVideoId(track) {
  const raw = track?.youtubeId || track?.videoId ||
    (typeof track?.id === 'string' && track.id.startsWith('yt-') && track.id.length === 14 ? track.id.slice(3) : '');
  const trimmed = String(raw || '').trim();
  return /^[a-zA-Z0-9_-]{11}$/.test(trimmed) ? trimmed : '';
}

export function getCanonicalTrackKey(track) {
  if (!track || typeof track !== 'object') return '';
  const vid = extractVideoId(track);
  if (vid) return `yt:${vid}`;

  const rawId = String(track.id || '').trim();
  if (rawId && (rawId.startsWith('device-') || rawId.startsWith('local-') || rawId.startsWith('local_'))) {
    return `dev:${rawId}`;
  }

  const title = String(track.title || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const artist = String(track.artist || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!title) return rawId ? `id:${rawId}` : '';
  return `meta:${title}|${artist}`;
}

export function extractPrimaryArtist(artistStr) {
  const raw = String(artistStr || '').trim();
  if (!raw) return '';
  const primary = raw.split(/\s*(?:,|&|feat\.?|ft\.?|×| x )\s*/i)[0].trim();
  return primary || raw;
}

export function normalizeArtistKey(artistStr) {
  return extractPrimaryArtist(artistStr).toLowerCase().replace(/\s+/g, ' ').trim();
}

export function isSameTrackIdentity(a, b) {
  if (!a || !b) return false;
  if (a.id && b.id && String(a.id) === String(b.id)) return true;
  const kA = getCanonicalTrackKey(a);
  const kB = getCanonicalTrackKey(b);
  if (kA && kB && kA === kB) return true;
  const tA = (a.title || '').trim().toLowerCase();
  const tB = (b.title || '').trim().toLowerCase();
  const artA = normalizeArtistKey(a.artist || '');
  const artB = normalizeArtistKey(b.artist || '');
  return Boolean(tA && tB && tA === tB && artA && artB && (artA.includes(artB) || artB.includes(artA)));
}

/**
 * Unifies Recently Played histories across devices (Phone + PC) sorted newest-first
 * so playing different tracks on each device keeps both without overwriting either.
 */
export function mergeRecentTrackLists(localList = [], cloudList = [], normalizeFn = (t) => t, limit = 50) {
  const map = new Map();
  const ingest = (raw) => {
    const t = normalizeFn(raw);
    if (!t || !t.title) return;
    const key = getCanonicalTrackKey(t) || String(t.id || t.title).toLowerCase();
    const playedAt = Number(t.playedAt || t.timestamp) || 0;
    const existing = map.get(key);
    if (!existing || playedAt >= (Number(existing.playedAt) || 0)) {
      map.set(key, {
        ...(existing || {}),
        ...t,
        playedAt: Math.max(playedAt, Number(existing?.playedAt) || 0)
      });
    }
  };
  (Array.isArray(cloudList) ? cloudList : []).forEach(ingest);
  (Array.isArray(localList) ? localList : []).forEach(ingest);

  return Array.from(map.values())
    .sort((a, b) => (Number(b.playedAt) || 0) - (Number(a.playedAt) || 0))
    .slice(0, Math.max(1, Number(limit) || 50));
}

