// Multi-Tier Synchronized Lyrics Engine (LRCLIB + YouTube TimedText + LRC Parser)

const LYRIC_OFFSETS_STORAGE_KEY = 'muse_lyrics_offsets_v1';
const MAX_SAVED_OFFSETS = 150;

export class LyricsEngine {
  constructor() {
    this.lines = []; // Array of { time: seconds, text: string }
    this.plainText = '';
    this.type = 'none'; // 'synced' | 'plain' | 'none'
    this.source = '';
    this.isLoading = false;
    this.offset = 0; // manual offset in seconds (e.g. +0.5s or -0.5s)
    this.currentTrackKey = '';
    this.cache = new Map();
    this.activeRequests = new Map();
  }

  getTrackOffsetKey(track) {
    if (!track) return '';
    const { title, artist } = this.cleanTrackMeta(track.title, track.artist);
    const normTitle = (title || '').toLowerCase().trim();
    const normArtist = (artist || '').toLowerCase().trim();
    if (normTitle) return `${normTitle}::${normArtist}`;
    return track.id ? String(track.id) : '';
  }

  _readSavedOffsets() {
    try {
      const raw = localStorage.getItem(LYRIC_OFFSETS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  _persistCurrentOffset() {
    if (!this.currentTrackKey) return;
    try {
      const map = this._readSavedOffsets();
      delete map[this.currentTrackKey];
      if (Math.abs(this.offset) >= 0.05) {
        map[this.currentTrackKey] = this.offset;
      }
      const keys = Object.keys(map);
      if (keys.length > MAX_SAVED_OFFSETS) {
        for (const oldKey of keys.slice(0, keys.length - MAX_SAVED_OFFSETS)) {
          delete map[oldKey];
        }
      }
      localStorage.setItem(LYRIC_OFFSETS_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }

  setTrack(track) {
    const key = this.getTrackOffsetKey(track);
    this.currentTrackKey = key;
    if (!key) {
      this.offset = 0;
      return 0;
    }
    const saved = this._readSavedOffsets()[key];
    this.offset = typeof saved === 'number' && Number.isFinite(saved)
      ? Math.round(saved * 100) / 100
      : 0;
    return this.offset;
  }

  cleanTrackMeta(rawTitle = '', rawArtist = '') {
    let title = String(rawTitle || '').trim();
    let artist = String(rawArtist || '').trim();

    title = title
      .replace(/\(Official\s+(Music\s+)?(Video|Audio|Visualizer|Lyric\s+Video|Video\s+Official|Track)\)/gi, '')
      .replace(/\[Official\s+(Music\s+)?(Video|Audio|Visualizer|Lyric\s+Video|Track)\]/gi, '')
      .replace(/\((Audio|Visualizer|Official|Lyrics?|Lyric\s+Video|Explicit|4K|HD|HQ|1080p|720p)\)/gi, '')
      .replace(/\[(Audio|Visualizer|Official|Lyrics?|Lyric\s+Video|Explicit|4K|HD|HQ|1080p|720p)\]/gi, '')
      .replace(/\|?\s*Official\s*(Music\s*)?(Video|Audio)/gi, '')
      .replace(/\((feat\.|ft\.).*?\)/gi, '')
      .replace(/\[(feat\.|ft\.).*?\]/gi, '')
      .replace(/["“”]/g, '')
      .trim();

    if (title.includes(' - ') && (!artist || artist === 'Featured Artist' || artist.toLowerCase() === 'official' || artist.toLowerCase().includes('topic'))) {
      const parts = title.split(' - ');
      artist = parts[0].trim();
      title = parts.slice(1).join(' - ').trim();
    }

    if (artist && title.toLowerCase().startsWith(artist.toLowerCase() + ' - ')) {
      title = title.slice(artist.length + 3).trim();
    }

    artist = artist.replace(/\s+(feat\.|ft\.).*$/i, '').trim();
    title = title.replace(/[-–—/]\s*$/, '').trim();

    return { title, artist };
  }

  // Parses .lrc string into timestamped lines
  parseLrc(lrcText) {
    if (!lrcText || typeof lrcText !== 'string') {
      this.lines = [];
      this.plainText = '';
      this.type = 'none';
      return [];
    }

    const lines = lrcText.split(/\r?\n/);
    const parsed = [];
    const timeRegex = /\[(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?\]/g;

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      if (/^\[(ti|ar|al|by|offset|length):/i.test(trimmed)) continue;

      timeRegex.lastIndex = 0;
      let match;
      const timestamps = [];
      while ((match = timeRegex.exec(trimmed)) !== null) {
        const min = parseInt(match[1], 10);
        const sec = parseInt(match[2], 10);
        const msStr = match[3] || '0';
        const ms = msStr.length === 2 ? parseInt(msStr, 10) * 10 : parseInt(msStr.padEnd(3, '0').slice(0, 3), 10);
        const totalSec = min * 60 + sec + ms / 1000;
        timestamps.push(totalSec);
      }

      const text = trimmed.replace(timeRegex, '').trim();
      if (text && timestamps.length > 0) {
        for (const t of timestamps) {
          parsed.push({ time: Math.round(t * 100) / 100, text });
        }
      }
    }

    parsed.sort((a, b) => a.time - b.time);
    this.lines = parsed;
    this.plainText = '';
    this.type = parsed.length > 0 ? 'synced' : 'none';
    this.source = parsed.length > 0 ? 'Synced Lyrics' : '';
    return this.lines;
  }

  applyResult(result) {
    if (!result || result.type === 'none') {
      this.lines = [];
      this.plainText = '';
      this.type = 'none';
      this.source = '';
      return;
    }
    if (result.type === 'synced' && Array.isArray(result.lines) && result.lines.length > 0) {
      this.lines = result.lines;
      this.plainText = '';
      this.type = 'synced';
      this.source = result.source || 'Synced Karaoke Lyrics';
    } else if (result.type === 'plain' && result.plainText) {
      this.lines = [];
      this.plainText = result.plainText;
      this.type = 'plain';
      this.source = result.source || 'Official Lyrics';
    }
  }

  /**
   * Fetches synchronized or plain lyrics via LRCLIB + YouTube TimedText,
   * falling back cleanly to embedded LRC if offline or unavailable.
   */
  async fetchLyrics(track) {
    if (!track) {
      this.applyResult({ type: 'none' });
      return { type: 'none', lines: [] };
    }

    const videoId = track.youtubeId || track.videoId || '';
    const cacheKey = videoId || `${track.artist || ''}_${track.title || ''}`.toLowerCase();

    if (this.cache.has(cacheKey)) {
      const cached = this.cache.get(cacheKey);
      this.applyResult(cached);
      return cached;
    }

    if (this.activeRequests.has(cacheKey)) {
      const res = await this.activeRequests.get(cacheKey);
      this.applyResult(res);
      return res;
    }

    const fetchPromise = (async () => {
      try {
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          const { title, artist } = this.cleanTrackMeta(track.title, track.artist);
          const durationSec = Math.round(Number(track.duration) || 0);

          // Tier 1: LRCLIB Direct Get
          if (title) {
            try {
              const params = new URLSearchParams({
                track_name: title,
                artist_name: artist || ''
              });
              if (durationSec > 0) params.append('duration', String(durationSec));

              const controller = new AbortController();
              const timeoutId = setTimeout(() => controller.abort(), 4500);
              const res = await fetch(`https://lrclib.net/api/get?${params}`, { signal: controller.signal });
              clearTimeout(timeoutId);

              if (res.ok) {
                const data = await res.json();
                if (data.syncedLyrics) {
                  const parsed = this.parseLrc(data.syncedLyrics);
                  if (parsed.length > 0) {
                    const result = { type: 'synced', lines: parsed, source: 'Synced Karaoke Lyrics' };
                    this.cache.set(cacheKey, result);
                    return result;
                  }
                }
                if (data.plainLyrics && data.plainLyrics.trim()) {
                  const result = { type: 'plain', plainText: data.plainLyrics.trim(), lines: [], source: 'Official Lyrics' };
                  this.cache.set(cacheKey, result);
                  return result;
                }
              }
            } catch (e) {}
          }

          // Tier 2: LRCLIB Fuzzy Search
          if (title) {
            try {
              const queryStr = artist ? `${artist} ${title}` : title;
              const controller = new AbortController();
              const timeoutId = setTimeout(() => controller.abort(), 4500);
              const sRes = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(queryStr)}`, { signal: controller.signal });
              clearTimeout(timeoutId);

              if (sRes.ok) {
                const searchResults = await sRes.json();
                if (Array.isArray(searchResults) && searchResults.length > 0) {
                  const bestMatch = searchResults.find((item) => {
                    if (!item.syncedLyrics) return false;
                    if (durationSec > 0 && item.duration) {
                      return Math.abs(item.duration - durationSec) <= 12;
                    }
                    return true;
                  }) || searchResults.find((item) => item.syncedLyrics) || searchResults[0];

                  if (bestMatch?.syncedLyrics) {
                    const parsed = this.parseLrc(bestMatch.syncedLyrics);
                    if (parsed.length > 0) {
                      const result = { type: 'synced', lines: parsed, source: 'Synced Karaoke Lyrics' };
                      this.cache.set(cacheKey, result);
                      return result;
                    }
                  }
                  if (bestMatch?.plainLyrics && bestMatch.plainLyrics.trim()) {
                    const result = { type: 'plain', plainText: bestMatch.plainLyrics.trim(), lines: [], source: 'Official Lyrics' };
                    this.cache.set(cacheKey, result);
                    return result;
                  }
                }
              }
            } catch (e) {}
          }

          // Tier 3: YouTube TimedText CC Captions
          if (videoId) {
            try {
              const timedRes = await fetch(`https://www.youtube.com/api/timedtext?v=${encodeURIComponent(videoId)}&lang=en&fmt=json3`);
              if (timedRes.ok) {
                const timedData = await timedRes.json();
                if (Array.isArray(timedData.events) && timedData.events.length > 0) {
                  const lines = timedData.events
                    .filter((e) => e.segs && Array.isArray(e.segs) && e.tStartMs !== undefined)
                    .map((e) => ({
                      time: Math.round((e.tStartMs / 1000) * 100) / 100,
                      text: e.segs.map((s) => s.utf8 || '').join('').trim()
                    }))
                    .filter((e) => e.text && e.text !== '\n' && e.text !== '[Music]' && e.text !== '♪');

                  if (lines.length > 0) {
                    const result = { type: 'synced', lines, source: 'Timed Captions' };
                    this.cache.set(cacheKey, result);
                    return result;
                  }
                }
              }
            } catch (e) {}
          }
        }

        // Tier 4: Fallback to embedded LRC if present on track (e.g. bundled samples offline)
        if (track.lyrics) {
          const parsed = this.parseLrc(track.lyrics);
          if (parsed.length > 0) {
            const result = { type: 'synced', lines: parsed, source: 'Embedded Lyrics' };
            this.cache.set(cacheKey, result);
            return result;
          }
        }

        const emptyResult = { type: 'none', lines: [], plainText: '', source: '' };
        this.cache.set(cacheKey, emptyResult);
        return emptyResult;
      } finally {
        this.activeRequests.delete(cacheKey);
      }
    })();

    this.activeRequests.set(cacheKey, fetchPromise);
    const result = await fetchPromise;
    this.applyResult(result);
    return result;
  }

  adjustOffset(deltaSec) {
    const next = Math.max(-30, Math.min(30, Math.round((this.offset + deltaSec) * 100) / 100));
    this.offset = Math.abs(next) < 0.05 ? 0 : next;
    this._persistCurrentOffset();
    return this.offset;
  }

  resetOffset() {
    this.offset = 0;
    this._persistCurrentOffset();
    return this.offset;
  }

  getActiveIndex(currentTime) {
    if (!this.lines || this.lines.length === 0) return -1;
    const adjustedTime = currentTime + this.offset;

    let activeIndex = -1;
    for (let i = 0; i < this.lines.length; i++) {
      if (this.lines[i].time <= adjustedTime) {
        activeIndex = i;
      } else {
        break;
      }
    }
    return activeIndex;
  }
}
