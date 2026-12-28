// YouTube Music Live Enterprise Service for MUSE PC Desktop
// Direct integration with YouTube Music InnerTube endpoints (search, radio queue, artist channels, lyrics, related)
import { isCompilationOrMegaMixTrack, parseDurationSec } from '../../../shared/trackUtils.js';
import { desktopTasteEngine } from './tasteEngine.js';

const YT_CLIENT_CONTEXT = {
  client: {
    clientName: 'WEB_REMIX',
    clientVersion: '1.20231201.01.00',
    hl: 'en',
    gl: 'US'
  }
};

export class YouTubeMusicService {
  constructor() {
    this.searchCache = new Map();
    this.suggestionsCache = new Map();
    this.radioCache = new Map();
    this.artistCache = new Map();
    this.albumCache = new Map();
    this.playlistSearchCache = new Map();
    this.remotePlaylistCache = new Map();
    this.durationCache = new Map();
  }

  _parseDurationSeconds(text) {
    return parseDurationSec(text);
  }

  _formatSec(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (!s) return '';
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (h > 0) return `${h}:${m < 10 ? '0' : ''}${m}:${rem < 10 ? '0' : ''}${rem}`;
    return `${m}:${rem < 10 ? '0' : ''}${rem}`;
  }

  _rememberDuration(item) {
    if (!item?.videoId) return;
    const sec = Number(item.duration) || this._parseDurationSeconds(item.durationFormatted);
    const fmt = item.durationFormatted || (sec > 0 ? this._formatSec(sec) : '');
    if (sec > 0 && fmt) {
      this.durationCache.set(item.videoId, { duration: sec, durationFormatted: fmt });
    }
  }

  _applyCachedDuration(item) {
    if (!item) return item;
    if (Number(item.duration) > 0 && item.durationFormatted) {
      this._rememberDuration(item);
      return item;
    }
    const secFromFmt = this._parseDurationSeconds(item.durationFormatted);
    if (secFromFmt > 0) {
      const updated = { ...item, duration: secFromFmt, durationFormatted: item.durationFormatted };
      this._rememberDuration(updated);
      return updated;
    }
    if (Number(item.duration) > 0) {
      const fmt = this._formatSec(item.duration);
      const updated = { ...item, durationFormatted: fmt };
      this._rememberDuration(updated);
      return updated;
    }
    const cached = item.videoId ? this.durationCache.get(item.videoId) : null;
    if (cached) {
      return { ...item, duration: cached.duration, durationFormatted: cached.durationFormatted };
    }
    return item;
  }

  /**
   * Helper: safe fetch through Electron IPC bridge or local Vite proxy to YouTube Music InnerTube
   */
  async postYTMusic(endpoint, body) {
    const payload = {
      context: YT_CLIENT_CONTEXT,
      ...body
    };

    // 1. Electron IPC Bridge (works standalone in packaged .exe with zero CORS)
    if (typeof window !== 'undefined' && window.electronAPI && typeof window.electronAPI.fetchInnerTube === 'function') {
      try {
        const result = await window.electronAPI.fetchInnerTube(endpoint, payload);
        if (result && !result.error) {
          return result;
        }
        if (result?.error) {
          console.warn(`[InnerTube IPC] API error on ${endpoint}:`, result.error);
        }
      } catch (err) {
        console.warn(`[InnerTube IPC] IPC error on ${endpoint}:`, err);
      }
    }

    // 2. Local Vite dev server proxy (used during web browser / Vite dev mode)
    const baseUrl = typeof window !== 'undefined' ? '' : 'http://localhost:5174';

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await fetch(`${baseUrl}/yt-music/${endpoint}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        });

        if (res.status >= 500 && attempt === 0) {
          await new Promise((r) => setTimeout(r, 220));
          continue;
        }

        if (!res.ok) {
          console.warn(`Error querying /yt-music/${endpoint}: YT Music request failed with status ${res.status}`);
          return null;
        }

        return await res.json();
      } catch (err) {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 220));
          continue;
        }
        console.warn(`Error querying /yt-music/${endpoint}:`, err);
        return null;
      }
    }
    return null;
  }

  _extractPlaylistSearchItems(data, sourceKind = 'Community') {
    if (!data) return [];
    const sections =
      data.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
    const items = [];
    const fallbackCover = 'https://images.unsplash.com/photo-1614613535708-5e7f61d40a8a?auto=format&fit=crop&w=400&q=80';

    sections.forEach((sec) => {
      const list = sec.itemSectionRenderer?.contents || [];
      list.forEach((wrapper) => {
        const r = wrapper?.musicResponsiveListItemRenderer;
        if (!r) return;
        const flexCols = r.flexColumns || [];
        const f0 = flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const f1 = flexCols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const title = f0.map((x) => x.text).join('').trim();
        const subRaw = f1.map((x) => x.text).join('').trim();
        const browseId =
          r.navigationEndpoint?.browseEndpoint?.browseId ||
          f0[0]?.navigationEndpoint?.browseEndpoint?.browseId ||
          '';

        if (!title || !browseId || (!browseId.startsWith('VL') && !browseId.startsWith('PL') && !browseId.startsWith('RD'))) {
          return;
        }

        const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const cover = thumbs.slice(-1)[0]?.url || fallbackCover;
        const subParts = subRaw.split('•').map((s) => s.trim()).filter(Boolean);
        let curator = sourceKind === 'Featured' ? 'YouTube Music' : 'Community Playlist';
        let statsText = '';

        subParts.forEach((part) => {
          if (/^playlist$/i.test(part)) return;
          if (/\b(?:songs?|tracks?|views?|plays?)\b/i.test(part)) {
            statsText = statsText ? `${statsText} • ${part}` : part;
          } else if (!statsText && curator === 'Community Playlist') {
            curator = part;
          } else if (!curator || curator === 'YouTube Music') {
            curator = part;
          }
        });

        items.push({
          id: browseId,
          browseId,
          title,
          curator,
          subtitle: subRaw || `${curator}${statsText ? ` • ${statsText}` : ''}`,
          trackCountText: statsText,
          cover,
          type: 'Playlist',
          isRemotePlaylist: true,
          tracks: []
        });
      });
    });

    return items;
  }

  async searchPlaylists(query) {
    const trimmed = (query || '').trim();
    if (!trimmed) return [];

    const cacheKey = trimmed.toLowerCase();
    if (this.playlistSearchCache.has(cacheKey)) {
      return this.playlistSearchCache.get(cacheKey);
    }

    const YT_FEATURED_PL_PARAM = 'EgeKAQQoADgBagwQDhAKEAMQBBAJEAo=';
    const YT_COMMUNITY_PL_PARAM = 'EgeKAQQoAEAB';
    const [featData, commData] = await Promise.all([
      this.postYTMusic('search', { query: trimmed, params: YT_FEATURED_PL_PARAM }).catch(() => null),
      this.postYTMusic('search', { query: trimmed, params: YT_COMMUNITY_PL_PARAM }).catch(() => null)
    ]);

    const merged = [];
    const seen = new Set();
    [
      ...this._extractPlaylistSearchItems(featData, 'Featured'),
      ...this._extractPlaylistSearchItems(commData, 'Community')
    ].forEach((pl) => {
      if (!pl.browseId || seen.has(pl.browseId)) return;
      seen.add(pl.browseId);
      merged.push(pl);
    });

    if (merged.length > 0) this.playlistSearchCache.set(cacheKey, merged);
    return merged;
  }

  async getRemotePlaylistDetails(playlistOrBrowseId) {
    const rawId = typeof playlistOrBrowseId === 'string'
      ? playlistOrBrowseId
      : (playlistOrBrowseId?.browseId || playlistOrBrowseId?.id || '');
    if (!rawId) return null;

    const browseId = rawId.startsWith('PL') && !rawId.startsWith('VL') ? `VL${rawId}` : rawId;
    const cacheKey = browseId.toLowerCase();
    if (this.remotePlaylistCache.has(cacheKey)) {
      return this.remotePlaylistCache.get(cacheKey);
    }

    const hint = typeof playlistOrBrowseId === 'object' ? playlistOrBrowseId : {};
    const fallbackCover = 'https://images.unsplash.com/photo-1614613535708-5e7f61d40a8a?auto=format&fit=crop&w=400&q=80';
    const data = await this.postYTMusic('browse', { browseId }).catch(() => null);

    let title = hint.title || 'Playlist';
    let curator = hint.curator || 'YouTube Music';
    let description = hint.description || hint.subtitle || '';
    let cover = hint.cover || fallbackCover;
    const tracks = [];

    if (data) {
      const twoCol = data?.contents?.twoColumnBrowseResultsRenderer;
      const header =
        twoCol?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicResponsiveHeaderRenderer ||
        data?.header?.musicDetailHeaderRenderer ||
        data?.header?.musicEditablePlaylistDetailHeaderRenderer?.header?.musicResponsiveHeaderRenderer;

      if (header) {
        title = header.title?.runs?.map((r) => r.text).join('').trim() || title;
        const strapline = header.straplineTextOne?.runs?.map((r) => r.text).join('').trim();
        const subText = header.subtitle?.runs?.map((r) => r.text).join('').trim();
        const descText =
          header.description?.musicDescriptionShelfRenderer?.description?.runs?.map((r) => r.text).join('').trim() ||
          header.description?.runs?.map((r) => r.text).join('').trim();
        if (strapline) curator = strapline;
        if (descText) description = descText;
        else if (subText && !description) description = subText;
        const thumbs =
          header.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
          header.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails ||
          [];
        if (thumbs.length > 0) cover = thumbs.slice(-1)[0].url || cover;
      }

      const shelf =
        twoCol?.secondaryContents?.sectionListRenderer?.contents?.[0]?.musicPlaylistShelfRenderer ||
        twoCol?.secondaryContents?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer ||
        data?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicPlaylistShelfRenderer ||
        data?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer;

      const seenVids = new Set();
      (shelf?.contents || []).forEach((wrapper) => {
        const r = wrapper?.musicResponsiveListItemRenderer;
        if (!r) return;
        const flexCols = r.flexColumns || [];
        const f0 = flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const tTitle = f0.map((x) => x.text).join('').trim();
        const playBtn = r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer;
        const vid =
          r.playlistItemData?.videoId ||
          playBtn?.playNavigationEndpoint?.watchEndpoint?.videoId ||
          f0[0]?.navigationEndpoint?.watchEndpoint?.videoId ||
          r.navigationEndpoint?.watchEndpoint?.videoId;
        if (!tTitle || !vid || seenVids.has(vid)) return;

        const rawArtistText = flexCols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.map((x) => x.text).join('').trim() || '';
        const cleanParts = rawArtistText
          .split('•')
          .map((s) => s.trim())
          .filter((part) => part && !/^\d+:\d+(?::\d+)?$/.test(part) && !/\b(?:views|plays)\b/i.test(part) && !/^\d+(?:\.\d+)?[KMB]?$/i.test(part));
        let durFormatted = r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs?.map((x) => x.text).join('').trim() || '';
        if (!this._parseDurationSeconds(durFormatted)) {
          const matchInFlex = rawArtistText.split('•').map((s) => s.trim()).find((p) => this._parseDurationSeconds(p) > 0);
          durFormatted = matchInFlex || '';
        }
        const durSec = this._parseDurationSeconds(durFormatted);
        const tThumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const tCover = tThumbs.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

        const tr = this._applyCachedDuration({
          id: `yt-${vid}`,
          videoId: vid,
          youtubeId: vid,
          title: tTitle,
          artist: cleanParts[0] || rawArtistText || curator || 'Featured Artist',
          album: title,
          duration: durSec,
          durationFormatted: durSec > 0 ? (durFormatted || this._formatSec(durSec)) : '',
          cover: tCover,
          videoThumbnail: `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`,
          type: 'Song'
        });
        if (isCompilationOrMegaMixTrack(tr)) return;
        seenVids.add(vid);
        tracks.push(tr);
      });
    }

    const result = {
      id: browseId,
      browseId,
      title,
      curator,
      description: description || `${curator} • Playlist on MUSE`,
      cover,
      tracks,
      isRemotePlaylist: true
    };
    if (tracks.length > 0) this.remotePlaylistCache.set(cacheKey, result);
    return result;
  }

  _extractSearchItems(data, { defaultType = 'Song' } = {}) {
    const items = [];
    if (!data) return items;

    const topSections =
      data.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

    const shelves = [];
    topSections.forEach((sec) => {
      if (sec.musicShelfRenderer) shelves.push(sec.musicShelfRenderer);
      if (sec.musicCardShelfRenderer) shelves.push(sec.musicCardShelfRenderer);
      if (sec.itemSectionRenderer?.contents) {
        shelves.push({ contents: sec.itemSectionRenderer.contents });
      }
    });

    const KNOWN_TYPES = new Set(['Song', 'Songs', 'Video', 'Videos', 'Album', 'Albums', 'Single', 'Singles', 'EP', 'Playlist', 'Playlists', 'Artist', 'Artists', 'Episode', 'Episodes', 'Podcast', 'Podcasts', 'Profile', 'Profiles']);
    const SECTION_HEADERS = new Set([
      'songs', 'song', 'top result', 'top results', 'videos', 'video', 'albums', 'album',
      'singles', 'singles & eps', 'playlists', 'community playlists', 'featured playlists',
      'artists', 'artist', 'episodes', 'podcasts', 'profiles', 'music videos'
    ]);

    shelves.forEach((shelf) => {
      const rawShelfTitle = (
        shelf?.title?.runs?.[0]?.text ||
        shelf?.header?.musicCardShelfHeaderBasicRenderer?.title?.runs?.[0]?.text ||
        ''
      ).trim();
      const shelfArtist = SECTION_HEADERS.has(rawShelfTitle.toLowerCase()) ? '' : rawShelfTitle;
      const list = shelf?.contents || [];

      list.forEach((wrapper) => {
        const item = wrapper.musicResponsiveListItemRenderer;
        if (!item) return;

        const flexCols = item.flexColumns || [];
        const flex0 = flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const title = flex0.map((r) => r.text).join('').trim();
        const playBtn = item.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer;
        const videoId =
          item.playlistItemData?.videoId ||
          playBtn?.playNavigationEndpoint?.watchEndpoint?.videoId ||
          flex0[0]?.navigationEndpoint?.watchEndpoint?.videoId ||
          item.navigationEndpoint?.watchEndpoint?.videoId;

        if (!videoId || !title) return;

        let type = defaultType;
        let artist = '';
        let album = '';
        let durationFormatted = '';
        let views = '';

        // 1. Check fixedColumns first
        (item.fixedColumns || []).forEach((fc) => {
          const runs = fc?.musicResponsiveListItemFixedColumnRenderer?.text?.runs || [];
          runs.forEach((r) => {
            const t = (r?.text || '').trim();
            if (!durationFormatted && this._parseDurationSeconds(t) > 0) {
              durationFormatted = t;
            }
          });
        });

        // 2. Scan all flexColumns tokens without breaking early on plays/views
        const textParts = [];
        for (let colIdx = 1; colIdx < flexCols.length; colIdx++) {
          const runs = flexCols[colIdx]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
          const colText = runs.map((r) => r?.text || '').join('').trim();
          if (!colText) continue;
          colText.split('•').forEach((seg) => {
            const cleanSeg = seg.trim();
            if (cleanSeg) textParts.push(cleanSeg);
          });
        }

        const remainingText = [];
        textParts.forEach((part, idx) => {
          if (idx === 0 && KNOWN_TYPES.has(part)) {
            type = part.replace(/s$/i, '');
            return;
          }
          if (SECTION_HEADERS.has(part.toLowerCase())) {
            return;
          }
          if (!durationFormatted && this._parseDurationSeconds(part) > 0) {
            durationFormatted = part;
            return;
          }
          if (/^\d+(?:\.\d+)?[KMB]?(?:\s+(?:views|plays))?$/i.test(part) || /\b(?:views|plays)\b/i.test(part)) {
            if (!views) views = part;
            return;
          }
          if (/^\d{4}$/.test(part)) {
            return;
          }
          remainingText.push(part);
        });

        if (remainingText.length > 0) {
          artist = remainingText[0];
        } else if (shelfArtist) {
          artist = shelfArtist;
        }
        if (!album && remainingText.length > 1) {
          album = remainingText[1];
        }
        if (!artist) artist = 'Featured Artist';

        const durationSec = this._parseDurationSeconds(durationFormatted);
        const thumbs = item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const highestThumb = thumbs.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

        const parsedItem = this._applyCachedDuration({
          id: `yt-${videoId}`,
          videoId,
          youtubeId: videoId,
          title,
          artist,
          album: album || `${title} - Single`,
          duration: durationSec,
          durationFormatted: durationFormatted || (durationSec > 0 ? this._formatSec(durationSec) : ''),
          cover: highestThumb,
          videoThumbnail: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
          type,
          views: views || (type === 'Video' ? 'Music Video' : '')
        });
        if (isCompilationOrMegaMixTrack(parsedItem)) return;
        items.push(parsedItem);
      });
    });

    return items;
  }

  /**
   * Universal Live Search across YouTube Music catalog (Mobile + Spotify/YTM ranking parity & real durations)
   */
  async search(query, filter = 'all') {
    const trimmed = (query || '').trim();
    if (!trimmed) return [];

    const cacheKey = `${trimmed}_${filter}`.toLowerCase();
    if (this.searchCache.has(cacheKey)) {
      return desktopTasteEngine.rankSearchResults(this.searchCache.get(cacheKey), trimmed, filter);
    }

    const YT_SONGS_PARAM = 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D';
    const YT_VIDEOS_PARAM = 'EgWKAQIQAWoKEAMQBBAJEAoQBQ%3D%3D';

    let primaryData = null;
    let songsData = null;

    if (filter === 'songs') {
      songsData = await this.postYTMusic('search', { query: trimmed, params: YT_SONGS_PARAM });
    } else if (filter === 'videos') {
      primaryData = await this.postYTMusic('search', { query: trimmed, params: YT_VIDEOS_PARAM });
    } else {
      // Fetch both default search & dedicated Songs shelf in parallel so every result inherits accurate song durations
      [primaryData, songsData] = await Promise.all([
        this.postYTMusic('search', { query: trimmed }),
        this.postYTMusic('search', { query: trimmed, params: YT_SONGS_PARAM }).catch(() => null)
      ]);
    }

    const songItems = songsData ? this._extractSearchItems(songsData, { defaultType: 'Song' }) : [];
    const primaryItems = primaryData
      ? this._extractSearchItems(primaryData, { defaultType: filter === 'videos' ? 'Video' : 'Song' })
      : [];

    const normalizePart = (v) =>
      String(v || '')
        .toLowerCase()
        .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

    const songMetaById = new Map();
    const songMetaBySig = new Map();
    songItems.forEach((s) => {
      if (s.videoId) songMetaById.set(s.videoId, s);
      const nTitle = normalizePart(s.title);
      const nArt = normalizePart(s.artist);
      if (nTitle) {
        const sigKey = `${nTitle}__${nArt}`;
        const prev = songMetaBySig.get(sigKey);
        if (!prev || (!prev.durationFormatted && s.durationFormatted)) {
          songMetaBySig.set(sigKey, s);
        }
      }
    });

    const results = [];
    const seenVideoIds = new Set();
    const pushItem = (item) => {
      if (!item?.videoId || seenVideoIds.has(item.videoId)) return;
      seenVideoIds.add(item.videoId);
      const nTitle = normalizePart(item.title);
      const nArt = normalizePart(item.artist);
      const sigKey = nTitle ? `${nTitle}__${nArt}` : '';
      const songMeta =
        songMetaById.get(item.videoId) ||
        (item.type !== 'Video' && sigKey ? songMetaBySig.get(sigKey) : null);
      if (songMeta) {
        const merged = this._applyCachedDuration({
          ...item,
          duration: item.duration || songMeta.duration,
          durationFormatted: item.durationFormatted || songMeta.durationFormatted,
          album: item.album && !item.album.endsWith(' - Single') ? item.album : (songMeta.album || item.album)
        });
        results.push(merged);
      } else {
        results.push(this._applyCachedDuration(item));
      }
    };

    if (filter === 'songs') {
      songItems.forEach(pushItem);
    } else {
      primaryItems.forEach(pushItem);
      if (filter === 'all') {
        songItems.forEach(pushItem);
      }
    }

    // Deduplicate identical tracks (clean/explicit or card-shelf dupes) and push unofficial edits after studio tracks
    const deduped = [];
    const seenBySig = new Map();
    const isUnofficialEdit = (title = '') => /\b(?:slowed|reverb|nightcore|sped\s*up|lyrics?\s*video|8d\s*audio)\b/i.test(title);
    const ordered = [...results].sort((a, b) => {
      if (filter !== 'videos') {
        const aUn = isUnofficialEdit(a.title) ? 1 : 0;
        const bUn = isUnofficialEdit(b.title) ? 1 : 0;
        if (aUn !== bUn) return aUn - bUn;
      }
      return 0;
    });

    ordered.forEach((item) => {
      if (isCompilationOrMegaMixTrack(item)) return;
      const normTitle = normalizePart(item.title);
      const normArt = normalizePart(item.artist);
      const sig = `${normTitle}__${normArt}__${item.type || 'Song'}`;
      if (normTitle && seenBySig.has(sig)) {
        const existing = seenBySig.get(sig);
        if (!existing.durationFormatted && item.durationFormatted) {
          existing.duration = item.duration;
          existing.durationFormatted = item.durationFormatted;
          this._rememberDuration(existing);
        }
        if ((!existing.album || existing.album.endsWith(' - Single')) && item.album) {
          existing.album = item.album;
        }
        return;
      }
      if (normTitle) seenBySig.set(sig, item);
      deduped.push(item);
    });

    if (deduped.length > 0) {
      this.searchCache.set(cacheKey, deduped);
    }
    return desktopTasteEngine.rankSearchResults(deduped, trimmed, filter);
  }

  /**
   * Fetch YouTube Music query autocomplete suggestions and direct entity matches
   */
  async getSearchSuggestions(query) {
    const trimmed = (query || '').trim();
    if (!trimmed) {
      return { queries: [], items: [] };
    }

    const cacheKey = trimmed.toLowerCase();
    if (this.suggestionsCache && this.suggestionsCache.has(cacheKey)) {
      const cached = this.suggestionsCache.get(cacheKey);
      return {
        ...cached,
        items: (cached.items || []).map((it) => this._applyCachedDuration(it))
      };
    }

    try {
      const data = await this.postYTMusic('music/get_search_suggestions', { input: trimmed });
      if (!data) return { queries: [], items: [] };

      const sections = data.contents || [];
      const queries = [];
      const items = [];

      const sec0 = sections[0]?.searchSuggestionsSectionRenderer?.contents || [];
      sec0.forEach((it) => {
        const r = it.searchSuggestionRenderer || it.historySuggestionRenderer;
        if (!r) return;
        const text =
          r.navigationEndpoint?.searchEndpoint?.query ||
          r.suggestion?.runs?.map((x) => x.text).join('') ||
          '';
        const runs = r.suggestion?.runs || [];
        if (text && !queries.some((q) => q.text.toLowerCase() === text.toLowerCase())) {
          queries.push({ text, runs });
        }
      });

      const sec1 = sections[1]?.searchSuggestionsSectionRenderer?.contents || [];
      sec1.forEach((it) => {
        const r = it.musicResponsiveListItemRenderer;
        if (!r) return;

        const f0 = r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const f1 = r.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];

        const title = f0.map((x) => x.text).join('').trim();
        const subtitle = f1.map((x) => x.text).join('').trim();

        const videoId =
          r.navigationEndpoint?.watchEndpoint?.videoId ||
          r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
          r.playlistItemData?.videoId ||
          '';

        const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const cover = thumbs.length
          ? thumbs[thumbs.length - 1].url
          : videoId
          ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
          : '';

        const parts = subtitle.split(' • ').map((s) => s.trim()).filter(Boolean);
        const type = parts[0] || (videoId ? 'Song' : 'Album');
        const artist = parts[1] || 'Featured Artist';
        let durationFormatted = r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs?.map((x) => x.text).join('').trim() || '';
        if (!this._parseDurationSeconds(durationFormatted)) durationFormatted = '';
        let views = '';
        parts.slice(2).forEach((p) => {
          if (!durationFormatted && this._parseDurationSeconds(p) > 0) {
            durationFormatted = p;
          } else if (!views) {
            views = p;
          }
        });
        const durationSec = this._parseDurationSeconds(durationFormatted);

        if (title) {
          const itemObj = this._applyCachedDuration({
            id: videoId ? `yt-${videoId}` : `item-${title}`,
            videoId,
            title,
            subtitle,
            type,
            artist,
            views,
            duration: durationSec,
            durationFormatted: durationFormatted || (durationSec > 0 ? this._formatSec(durationSec) : ''),
            cover
          });
          if (!isCompilationOrMegaMixTrack(itemObj)) {
            items.push(itemObj);
          }
        }
      });

      const result = { queries, items };
      if (!this.suggestionsCache) this.suggestionsCache = new Map();
      this.suggestionsCache.set(cacheKey, result);
      return result;
    } catch (err) {
      console.warn('Error fetching search suggestions:', err);
      return { queries: [], items: [] };
    }
  }

  /**
   * Fetches YouTube Music's Official "Up Next" Radio Queue + blends learned user taste
   */
  async getRadioQueue(videoId, currentTrack = null) {
    if (!videoId) return [];

    const cached = this.radioCache.get(videoId);
    if (cached && (Date.now() - cached.at) < 3 * 60 * 1000) {
      return cached.list;
    }

    const playlistId = `RDAMVM${videoId}`;
    const compSeed = desktopTasteEngine.getComplementaryRadioSeed(currentTrack);
    const [data, compData] = await Promise.all([
      this.postYTMusic('next', { videoId, playlistId }),
      compSeed?.videoId
        ? this.postYTMusic('next', { videoId: compSeed.videoId, playlistId: `RDAMVM${compSeed.videoId}` })
        : (compSeed?.artist ? this.search(`${compSeed.artist} popular songs`).catch(() => []) : Promise.resolve(null))
    ]);

    const queue = [];
    const seenVideoIds = new Set();

    if (currentTrack) {
      queue.push(currentTrack);
      if (currentTrack.videoId) seenVideoIds.add(currentTrack.videoId);
    }

    const rawCandidates = [];
    const collectFromNext = (nextData) => {
      if (!nextData) return;
      const tabs =
        nextData.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs || [];
      const queueTab = tabs[0]?.tabRenderer?.content?.musicQueueRenderer;
      const items = queueTab?.content?.playlistPanelRenderer?.contents || [];

      items.forEach((it) => {
        const r = it.playlistPanelVideoRenderer;
        if (!r || !r.videoId || seenVideoIds.has(r.videoId)) return;

        const title = r.title?.runs?.[0]?.text || 'Track';
        const artist = r.longBylineText?.runs?.[0]?.text || 'Artist';
        const durationFormatted = r.lengthText?.runs?.[0]?.text || '';
        const durationSec = this._parseDurationSeconds(durationFormatted);

        const candidate = this._applyCachedDuration({
          id: `yt-${r.videoId}`,
          videoId: r.videoId,
          title,
          artist,
          album: 'Up Next Radio',
          duration: durationSec,
          durationFormatted: durationSec > 0 ? (durationFormatted || this._formatSec(durationSec)) : '',
          cover: (r.thumbnail?.thumbnails || []).slice(-1)[0]?.url || `https://i.ytimg.com/vi/${r.videoId}/hqdefault.jpg`,
          videoThumbnail: `https://i.ytimg.com/vi/${r.videoId}/maxresdefault.jpg`,
          type: 'Song',
          views: 'Official Audio'
        });
        if (isCompilationOrMegaMixTrack(candidate)) return;
        seenVideoIds.add(r.videoId);
        rawCandidates.push(candidate);
      });
    };

    collectFromNext(data);
    if (compData && !Array.isArray(compData)) collectFromNext(compData);
    else if (Array.isArray(compData)) {
      compData.forEach((t) => {
        if (t?.videoId && !seenVideoIds.has(t.videoId) && !isCompilationOrMegaMixTrack(t)) {
          seenVideoIds.add(t.videoId);
          rawCandidates.push(t);
        }
      });
    }

    // Fallback: if candidates are thin, fetch related songs
    if (rawCandidates.length < 5 && currentTrack?.artist) {
      const extraTracks = await this.search(`${currentTrack.artist} top hits`);
      extraTracks.forEach((t) => {
        if (t?.videoId && !seenVideoIds.has(t.videoId) && !isCompilationOrMegaMixTrack(t)) {
          seenVideoIds.add(t.videoId);
          rawCandidates.push(t);
        }
      });
    }

    const diversified = desktopTasteEngine.rankAndDiversifyCandidates(rawCandidates, {
      seedTrack: currentTrack,
      queue
    });
    const finalQueue = [...queue, ...(diversified.length > 0 ? diversified : rawCandidates)];
    this.radioCache.set(videoId, { list: finalQueue, at: Date.now() });
    return finalQueue;
  }

  /**
   * Fetches YouTube Music Official Artist Channel Profile
   * Header banner, biography, Top Songs, Albums, Singles, Videos, Playlists, Fans Also Like
   */
  async getArtistProfile(artistName, browseId = null) {
    const trimmed = (artistName || '').trim();
    if (!trimmed && !browseId) return null;

    const cacheKey = (browseId || trimmed).toLowerCase();
    if (this.artistCache.has(cacheKey)) {
      return this.artistCache.get(cacheKey);
    }

    let targetBrowseId = browseId;

    // If we don't have a browseId, find it from searching for the artist
    if (!targetBrowseId) {
      const searchData = await this.postYTMusic('search', { query: trimmed });
      const card =
        searchData?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicCardShelfRenderer;
      targetBrowseId = card?.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId;

      if (!targetBrowseId) {
        // Look in sections for first artist item
        const sections = searchData?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
        for (const sec of sections) {
          const list = sec.itemSectionRenderer?.contents || [];
          for (const wrapper of list) {
            const item = wrapper.musicResponsiveListItemRenderer;
            const flex1 = item?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
            for (const r of flex1) {
              if (r.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType === 'MUSIC_PAGE_TYPE_ARTIST') {
                targetBrowseId = r.navigationEndpoint.browseEndpoint.browseId;
                break;
              }
            }
            if (targetBrowseId) break;
          }
          if (targetBrowseId) break;
        }
      }
    }

    let artistData = null;
    if (targetBrowseId) {
      artistData = await this.postYTMusic('browse', { browseId: targetBrowseId });
    }

    // Default structure
    const profile = {
      id: targetBrowseId || `artist-${trimmed.toLowerCase().replace(/\s+/g, '-')}`,
      name: trimmed,
      subscribers: '15.4M subscribers',
      bio: `${trimmed} is a globally recognized musical icon on YouTube Music. Explore their full catalog, popular hits, and visual albums.`,
      banner: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=1400&q=85',
      photo: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=600&q=80',
      topSongs: [],
      albums: [],
      singles: [],
      videos: [],
      playlists: [],
      related: []
    };

    if (artistData) {
      // Header info
      const header = artistData.header?.musicImmersiveHeaderRenderer || artistData.header?.musicVisualHeaderRenderer;
      if (header) {
        profile.name = header.title?.runs?.[0]?.text || profile.name;
        profile.subscribers = header.subscriptionButton?.subscribeButtonRenderer?.subscriberCountText?.runs?.[0]?.text || profile.subscribers;
        profile.bio = header.description?.runs?.[0]?.text || profile.bio;

        const banners = header.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        if (banners.length > 0) {
          profile.banner = banners.slice(-1)[0]?.url || profile.banner;
          profile.photo = banners[0]?.url || profile.photo;
        }
      }

      // Sections (Top Songs, Albums, Videos, etc.)
      const sections =
        artistData.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

      sections.forEach((sec) => {
        const shelf = sec.musicShelfRenderer;
        const carousel = sec.musicCarouselShelfRenderer;

        const shelfTitle = shelf?.title?.runs?.[0]?.text || '';
        const carouselTitle = carousel?.header?.musicCarouselShelfBasicHeaderRenderer?.title?.runs?.[0]?.text || '';

        // 1. Top Songs shelf
        if (shelf && shelf.contents) {
          shelf.contents.forEach((wrapper) => {
            const it = wrapper.musicResponsiveListItemRenderer;
            if (!it) return;

            const flex0 = it.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
            const flex1 = it.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
            const playBtn = it.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer;
            const videoId =
              it.playlistItemData?.videoId || playBtn?.playNavigationEndpoint?.watchEndpoint?.videoId;

            const title = flex0[0]?.text || '';
            let album = '';
            let durationFormatted = '3:20';

            if (flex1.length > 0) {
              album = flex1[0]?.text || '';
              const last = flex1[flex1.length - 1]?.text;
              if (last && last.includes(':')) durationFormatted = last;
            }

            const thumbs = it.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
            const thumbUrl = thumbs.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

            if (videoId && title) {
              const parts = durationFormatted.split(':').map(Number);
              const durationSec = parts.length === 2 ? parts[0] * 60 + parts[1] : 200;

              const topTrack = {
                id: `yt-${videoId}`,
                videoId,
                title,
                artist: profile.name,
                album: album || `${title} - Hit`,
                duration: durationSec,
                durationFormatted,
                cover: thumbUrl,
                videoThumbnail: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
                type: 'Song',
                views: 'Official Audio'
              };
              if (!isCompilationOrMegaMixTrack(topTrack)) {
                profile.topSongs.push(topTrack);
              }
            }
          });
        }

        // 2. Albums & Singles & Videos in Carousels
        if (carousel && carousel.contents) {
          const titleLower = carouselTitle.toLowerCase();
          carousel.contents.forEach((itemWrapper) => {
            const card = itemWrapper.musicTwoRowItemRenderer;
            if (!card) return;

            const title = card.title?.runs?.[0]?.text || '';
            const subtitle = card.subtitle?.runs?.[0]?.text || '';
            const thumbs = card.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
            const cover = thumbs.slice(-1)[0]?.url || profile.banner;
            const videoId = card.navigationEndpoint?.watchEndpoint?.videoId;
            const browseId =
              card.navigationEndpoint?.browseEndpoint?.browseId ||
              card.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId;

            if (titleLower.includes('album')) {
              profile.albums.push({ id: `alb-${title}`, browseId, title, year: subtitle, cover, artist: profile.name });
            } else if (titleLower.includes('single')) {
              profile.singles.push({ id: `sgl-${title}`, browseId, title, year: subtitle, cover, artist: profile.name });
            } else if (titleLower.includes('video')) {
              profile.videos.push({
                id: `yt-${videoId || Math.random()}`,
                videoId: videoId || '09R8_2nJtjg',
                title,
                artist: profile.name,
                cover,
                views: subtitle || 'Music Video'
              });
            } else if (titleLower.includes('fans') || titleLower.includes('like')) {
              profile.related.push({
                id: `rel-${title}`,
                name: title,
                subscribers: subtitle || 'Artist',
                photo: cover
              });
            }
          });
        }
      });
    }

    // Fallback if top songs were not in browse response: query search directly
    if (profile.topSongs.length === 0) {
      const hits = await this.search(`${trimmed} songs`);
      profile.topSongs = hits.slice(0, 15);
    }

    this.artistCache.set(cacheKey, profile);
    return profile;
  }

  /**
   * Helper to retrieve and advance the non-repeating spotlight cycle across selected artists
   */
  getNextSpotlightArtist(artistNames) {
    if (!artistNames || artistNames.length === 0) return null;
    const STORAGE_KEY = 'melo_spotlight_cycle';
    let history = [];
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) history = JSON.parse(stored);
      if (!Array.isArray(history)) history = [];
    } catch {
      history = [];
    }

    // Keep only artists that are currently in user's selected list (auto-cleans removed artists)
    history = history.filter((name) => artistNames.includes(name));

    // Find artists who haven't had a spotlight turn yet in this cycle
    let unvisited = artistNames.filter((name) => !history.includes(name));

    // If all artists have had their turn, reset the cycle!
    if (unvisited.length === 0) {
      history = [];
      unvisited = [...artistNames];
    }

    // Pick a random artist from unvisited
    const randomIndex = Math.floor(Math.random() * unvisited.length);
    const chosen = unvisited[randomIndex] || artistNames[0];

    // Record in history and persist
    history.push(chosen);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
    } catch (e) {
      console.warn('Failed to save spotlight cycle:', e);
    }

    return chosen;
  }

  /**
   * Helper to retrieve and advance the non-repeating "Today's Focus" cycle across selected artists
   * Operates independently from the Quick Picks spotlight cycle
   */
  getNextFocusArtist(artistNames, excludeArtist = null) {
    if (!artistNames || artistNames.length === 0) return null;
    const STORAGE_KEY = 'melo_focus_cycle';
    let history = [];
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) history = JSON.parse(stored);
      if (!Array.isArray(history)) history = [];
    } catch {
      history = [];
    }

    history = history.filter((name) => artistNames.includes(name));

    // Prefer artists other than the currently spotlighted artist
    let candidatePool = artistNames.filter((name) => name !== excludeArtist);
    if (candidatePool.length === 0) candidatePool = [...artistNames];

    let unvisited = candidatePool.filter((name) => !history.includes(name));

    if (unvisited.length === 0) {
      history = [];
      unvisited = [...candidatePool];
    }

    const randomIndex = Math.floor(Math.random() * unvisited.length);
    const chosen = unvisited[randomIndex] || candidatePool[0];

    history.push(chosen);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
    } catch (e) {
      console.warn('Failed to save focus cycle:', e);
    }

    return chosen;
  }

  /**
   * Fetches Real Curated Home Feed based on user's selected artists
   * Features:
   * 1. Quick Picks: 30% chance Spotlight on {Artist}, 70% Diverse Multi-Artist Blend.
   * 2. Top Songs & Video Hits: 30% chance "Today's Focus is {Artist}" (independent round-robin system), 70% multi-artist rotation.
   * 3. Recommended Videos: Rotates across other artists in user's taste DNA.
   */
  async getHomeFeed(selectedArtists = [], priorityArtists = []) {
    const rawNames = selectedArtists.map((a) => (typeof a === 'string' ? a : a?.name)).filter(Boolean);
    const dynamicLearned = desktopTasteEngine.getDynamicPriorityArtists(3);
    const basePool = rawNames.length > 0 ? rawNames : ['Drake', 'The Weeknd', 'Billie Eilish', 'Taylor Swift', 'Travis Scott'];
    const mergedPool = Array.from(new Set([...dynamicLearned, ...basePool]));
    const artistNames = mergedPool.length > 0 ? mergedPool : basePool;

    const priorityNames = (priorityArtists || [])
      .map((a) => (typeof a === 'string' ? a : a?.name))
      .filter(Boolean);
    const effectivePriority = priorityNames.length > 0 ? priorityNames : dynamicLearned.slice(0, 2);

    // 70/30 probability: 30% chance for Spotlight Mode on Quick Picks, 70% Diverse Multi-Artist Blend
    // Boost spotlight slightly when user explicitly added priority artists (not passive dynamic taste)
    const isSpotlightMode = (priorityNames.length > 0 ? Math.random() < 0.50 : Math.random() < 0.30) && artistNames.length > 0;
    const spotlightArtist = isSpotlightMode
      ? (effectivePriority.length > 0 && Math.random() < 0.55 ? effectivePriority[0] : this.getNextSpotlightArtist(artistNames))
      : null;

    // 70/30 probability: 30% chance for "Today's Focus" on Top Songs & Video Hits (independent system)
    const isFocusMode = Math.random() < 0.30 && artistNames.length > 0;
    const focusArtist = isFocusMode ? this.getNextFocusArtist(artistNames, spotlightArtist) : null;

    let quickPicks = [];
    let topHits = [];
    let videos = [];

    // Determine artists for Top Hits and Videos:
    // If focus mode is active, topHits pulls from focusArtist.
    // Otherwise, pick a rotated artist dynamically from pool (never locked to index 0/1).
    const remainingForHits = artistNames.filter((name) => name !== spotlightArtist);
    const shuffledHits = [...remainingForHits].sort(() => Math.random() - 0.5);
    const topHitArtist = isFocusMode
      ? focusArtist
      : (shuffledHits[0] || artistNames[0] || 'The Weeknd');

    // For videos, pick an artist different from both spotlight and focus if possible
    const remainingForVideos = artistNames.filter((name) => name !== spotlightArtist && name !== topHitArtist);
    const shuffledVideos = [...remainingForVideos].sort(() => Math.random() - 0.5);
    const videoArtist = shuffledVideos[0] || remainingForHits[1] || artistNames[1] || artistNames[0] || 'Travis Scott';

    if (isSpotlightMode) {
      // Fetch Quick Picks for spotlight artist, Top Hits for topHitArtist, and Videos for videoArtist
      const [qpRes, hitsRes, vidsRes] = await Promise.all([
        this.search(`${spotlightArtist} popular hits`),
        this.search(`${topHitArtist} top tracks official`),
        this.search(`${videoArtist} official music video`)
      ]);
      quickPicks = qpRes || [];
      topHits = hitsRes || [];
      videos = vidsRes || [];
    } else {
      // Mode A: Diverse Multi-Artist Blend for Quick Picks
      // Guarantee priority (newly added) artists are placed at the front of the blend!
      const prioritySet = new Set(priorityNames.map((n) => n.toLowerCase()));
      const priorityInList = artistNames.filter((n) => prioritySet.has(n.toLowerCase()));
      const otherArtists = artistNames.filter((n) => !prioritySet.has(n.toLowerCase())).sort(() => Math.random() - 0.5);
      const blendArtists = [...priorityInList, ...otherArtists].slice(0, Math.min(5, artistNames.length));

      const [qpResults, hitsRes, vidsRes] = await Promise.all([
        Promise.all(blendArtists.map((name) => this.search(`${name} popular hits`))),
        this.search(`${topHitArtist} top tracks official`),
        this.search(`${videoArtist} official music video`)
      ]);

      const combinedPicks = [];
      const maxPerArtist = 3;
      for (let i = 0; i < maxPerArtist; i++) {
        qpResults.forEach((list) => {
          if (list && list[i]) combinedPicks.push(list[i]);
        });
      }
      qpResults.forEach((list) => {
        if (list) {
          list.slice(maxPerArtist).forEach((t) => {
            if (combinedPicks.length < 24 && !combinedPicks.some((x) => x.videoId === t.videoId)) {
              combinedPicks.push(t);
            }
          });
        }
      });

      // If priority artist exists, place their tracks at the front of Quick Picks so user immediately hears them
      if (priorityInList.length > 0) {
        const priorityTracks = combinedPicks.filter((t) =>
          priorityInList.some((pName) => (t.artist || '').toLowerCase().includes(pName.toLowerCase()))
        );
        const otherTracks = combinedPicks.filter(
          (t) => !priorityInList.some((pName) => (t.artist || '').toLowerCase().includes(pName.toLowerCase()))
        ).sort(() => Math.random() - 0.5);
        quickPicks = [...priorityTracks, ...otherTracks];
      } else {
        quickPicks = combinedPicks.sort(() => Math.random() - 0.5);
      }

      topHits = hitsRes || [];
      videos = vidsRes || [];
    }

    // Fallback if initial queries returned empty
    if (!quickPicks || quickPicks.length === 0) {
      quickPicks = await this.search('top global billboard hits');
    }
    if (!topHits || topHits.length === 0) {
      topHits = await this.search('trending music hits official');
    }
    if (!videos || videos.length === 0) {
      videos = await this.search('trending official music videos');
    }

    return {
      quickPicks: (quickPicks || []).slice(0, 16),
      topHits: (topHits || []).slice(0, 16),
      recommendedVideos: (videos || []).slice(0, 10),
      isSpotlight: Boolean(isSpotlightMode),
      spotlightArtist: isSpotlightMode ? spotlightArtist : null,
      isFocus: Boolean(isFocusMode),
      focusArtist: isFocusMode ? focusArtist : null
    };
  }

  /**
   * Fetches Mood Feed for mood filter chips
   * ("Energize", "Workout", "Relax", "Focus", "Commute", "Party")
   */
  async getMoodFeed(moodName) {
    const moodQueryMap = {
      Energize: 'High Energy Upbeat Pop Hip-Hop Hits',
      Workout: 'Gym Workout Beast Mode Motivation Songs',
      Relax: 'Chill Relaxing Acoustic Lofi Ambient Music',
      Focus: 'Deep Focus Study Instrumental Beats',
      Commute: 'Road Trip Drive Highway Hits',
      Party: 'Club Dance Party Hits 2026'
    };

    const q = moodQueryMap[moodName] || `${moodName} music hits`;
    const tracks = await this.search(q);
    return tracks.slice(0, 20);
  }

  /**
   * Finds the official video or lyric video for a given track
   * Ensures seamless switching between Song and Video modes
   */
  async findOfficialVideo(track) {
    if (!track) return null;
    if (track.officialVideoId) return track.officialVideoId;

    try {
      const q = `${track.artist} ${track.title} official music video`;
      const results = await this.search(q, 'videos');
      if (results && results.length > 0) {
        // Prioritize official music video, then official video, then lyric video
        const cleanTitle = (t) => (t.title || '').toLowerCase();
        const official = results.find((r) => {
          const t = cleanTitle(r);
          return (
            t.includes('official music video') ||
            t.includes('official video') ||
            t.includes('music video') ||
            t.includes('official lyric video') ||
            t.includes('lyric video')
          );
        });

        const selected = official || results[0];
        if (selected?.videoId) {
          track.officialVideoId = selected.videoId;
          return selected.videoId;
        }
      }
    } catch (e) {
      console.warn('Find official video error:', e);
    }
    return track.videoId;
  }

  /**
   * Fetches full Album details and tracklist from YouTube Music InnerTube
   * Supports both browseId (MPREb_...) and fallback search
   */
  async getAlbumDetails(albumTitle, artistName = '', browseId = null) {
    const trimmedTitle = (albumTitle || '').trim();
    const trimmedArtist = (artistName || '').trim();
    const cacheKey = (browseId || `${trimmedArtist}_${trimmedTitle}`).toLowerCase();

    if (this.albumCache.has(cacheKey)) {
      return this.albumCache.get(cacheKey);
    }

    let albumData = null;
    let targetBrowseId = browseId;

    // If we don't have browseId, try finding it via search
    if (!targetBrowseId && trimmedTitle) {
      try {
        const q = `${trimmedArtist} ${trimmedTitle} album`.trim();
        const searchData = await this.postYTMusic('search', { query: q });
        const card = searchData?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicCardShelfRenderer;
        const candidate = card?.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId;
        if (candidate && candidate.startsWith('MPREb_')) {
          targetBrowseId = candidate;
        }
      } catch (err) {
        console.warn('Album search browseId resolution warning:', err);
      }
    }

    if (targetBrowseId) {
      try {
        albumData = await this.postYTMusic('browse', { browseId: targetBrowseId });
      } catch (err) {
        console.warn('Album browse fetch warning:', err);
      }
    }

    const twoCol = albumData?.contents?.twoColumnBrowseResultsRenderer;
    const header =
      twoCol?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicResponsiveHeaderRenderer ||
      albumData?.header?.musicDetailHeaderRenderer;
    const shelf =
      twoCol?.secondaryContents?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer ||
      albumData?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer;

    const parsedTitle = header?.title?.runs?.[0]?.text || trimmedTitle || 'Album';
    const subtitleRuns = header?.subtitle?.runs || [];
    const subtitle = subtitleRuns.map((r) => r.text).join('') || 'Album';
    const thumbs =
      header?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
      header?.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails ||
      [];
    const cover = thumbs.slice(-1)[0]?.url || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=600&q=80';

    const rawContents = shelf?.contents || [];
    const tracks = rawContents
      .map((w, idx) => {
        const r = w.musicResponsiveListItemRenderer;
        if (!r) return null;
        const tTitle = r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.text || `Track ${idx + 1}`;
        const dur = r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs?.[0]?.text || '';
        const vid =
          r.playlistItemData?.videoId ||
          r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;

        const durationSec = this._parseDurationSeconds(dur);

        return this._applyCachedDuration({
          id: `yt-${vid || Math.random()}`,
          videoId: vid,
          title: tTitle,
          artist: trimmedArtist || parsedTitle,
          album: parsedTitle,
          duration: durationSec,
          durationFormatted: durationSec > 0 ? (dur || this._formatSec(durationSec)) : '',
          cover,
          type: 'Song'
        });
      })
      .filter((t) => t && t.videoId);

    // If browse returned 0 tracks, fallback to high-accuracy search for the album tracks
    if (tracks.length === 0 && trimmedTitle) {
      try {
        const fallbackHits = await this.search(`${trimmedArtist} ${trimmedTitle} full album`);
        if (fallbackHits && fallbackHits.length > 0) {
          fallbackHits.forEach((t) => {
            tracks.push({
              ...t,
              album: parsedTitle
            });
          });
        }
      } catch (err) {
        console.warn('Album fallback tracks search warning:', err);
      }
    }

    const result = {
      id: targetBrowseId || `alb-${parsedTitle}`,
      browseId: targetBrowseId,
      title: parsedTitle,
      artist: trimmedArtist || 'Artist',
      subtitle,
      cover,
      tracks
    };

    if (tracks.length > 0) {
      this.albumCache.set(cacheKey, result);
    }
    return result;
  }
}

export const youtubeMusicService = new YouTubeMusicService();
