import React, { useState, useEffect, useRef } from 'react';
import {
  Bell,
  Play,
  Plus,
  Check,
  CheckCheck,
  Maximize2,
  X,
  Trash2,
  Heart,
  Send,
  Search,
  Loader2,
  Camera,
  Upload,
  Music,
  ListMusic,
  ListPlus,
  ZoomIn,
  MessageSquare
} from 'lucide-react';
import { desktopShareService, MAX_NOTE_LENGTH } from '../services/shareService';
import { playerStore } from '../services/playerStore';
import { resolveApiUrl, resolveAvatarUrl } from '../config/api';

const AVATAR_TONES = [
  '#1A73E8',
  '#1E8E3E',
  '#9334E6',
  '#E37400',
  '#D93025',
  '#00897B'
];

function getAvatarTone(name = '') {
  let hash = 0;
  const str = String(name || 'M');
  for (let i = 0; i < str.length; i += 1) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function formatRelativeTime(ts) {
  const num = Number(ts) || Date.now();
  const diff = Math.max(0, Date.now() - num);
  const sec = Math.floor(diff / 1000);
  if (sec < 45) return 'Just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d`;
  try {
    return new Date(num).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

function formatTrackDurationLabel(sec) {
  const s = Math.floor(Number(sec) || 0);
  if (s <= 0) return '';
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

function getTimeBucketLabel(item) {
  if (!item.read && !item.dismissed) return 'New';
  const ts = Number(item.createdAt) || Date.now();
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= startOfToday) return 'Today';
  const sevenDaysAgo = startOfToday - (6 * 24 * 60 * 60 * 1000);
  if (ts >= sevenDaysAgo) return 'This week';
  return 'Earlier';
}

function groupNotifications(items, activeFilter) {
  if (activeFilter === 'unread') {
    return [{ label: '', items }];
  }
  const order = ['New', 'Today', 'This week', 'Earlier'];
  const map = new Map();
  for (const label of order) map.set(label, []);
  for (const item of items) {
    const bucket = getTimeBucketLabel(item);
    map.get(bucket).push(item);
  }
  return order
    .map((label) => ({ label, items: map.get(label) }))
    .filter((group) => group.items.length > 0);
}

function AvatarCircle({ photoURL, name, size = 36 }) {
  const resolved = resolveAvatarUrl(photoURL);
  const initial = String(name || 'M').trim().slice(0, 2).toUpperCase() || 'M';
  const bgTone = getAvatarTone(name);
  return (
    <div
      className="pc-social-avatar"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.38)),
        background: bgTone
      }}
    >
      {resolved ? (
        <img
          src={resolved}
          alt={name || 'User'}
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
        />
      ) : (
        <span>{initial}</span>
      )}
    </div>
  );
}

function PlaylistMosaicThumb({ playlist }) {
  const tracks = Array.isArray(playlist?.tracks) ? playlist.tracks : [];
  const covers = [];
  const seen = new Set();
  for (const t of tracks) {
    const c = t?.cover || t?.thumbnail || '';
    if (c && !seen.has(c)) {
      seen.add(c);
      covers.push(c);
      if (covers.length === 4) break;
    }
  }
  if (covers.length >= 4) {
    return (
      <div className="pc-notif-mosaic-grid">
        {covers.slice(0, 4).map((src, i) => (
          <img key={i} src={src} alt="" loading="lazy" />
        ))}
      </div>
    );
  }
  const fallback = playlist?.cover || playlist?.coverUrl || covers[0] || '';
  if (fallback) {
    return <img src={fallback} alt={playlist?.title || 'Playlist'} className="pc-notif-single-art" />;
  }
  return (
    <div className="pc-notif-art-fallback">
      <ListMusic size={22} />
    </div>
  );
}

function NotificationGoogleCard({
  notif,
  compact = false,
  importingId,
  onImportPlaylist,
  onPlayTrack,
  onOpenPlaylist,
  onAddTrackToPlaylist,
  onToggleSaveTrack,
  onCloseParent
}) {
  const cachedSender = desktopShareService.getProfileByUid(notif.senderUid);
  const senderPhoto = cachedSender?.photoURL || notif.senderPhotoURL || '';
  const senderName = cachedSender?.name || notif.senderName || 'MUSE Listener';
  const isPlaylist = notif.type === 'playlist';
  const isUnread = !notif.read && !notif.dismissed;
  const isDismissed = Boolean(notif.dismissed);
  const importStatus = isPlaylist ? desktopShareService.getPlaylistImportStatus(notif) : null;
  const isTrackSaved = !isPlaylist && notif.track ? playerStore.isLiked(notif.track) : false;
  const isBusyImporting = importingId === notif.id;
  const trackDur = !isPlaylist ? formatTrackDurationLabel(notif.track?.duration) : '';

  const playItem = async (e) => {
    e?.stopPropagation?.();
    await desktopShareService.markAsRead(notif.id);
    if (isPlaylist && notif.playlist?.tracks?.length) {
      onPlayTrack?.(notif.playlist.tracks[0], true, notif.playlist.tracks);
    } else if (notif.track) {
      onPlayTrack?.(notif.track, true);
    }
    if (compact) onCloseParent?.();
  };

  return (
    <article
      className={`pc-gnotif-card ${compact ? 'is-compact' : ''} ${isUnread ? 'is-unread' : ''} ${isDismissed ? 'is-dismissed' : ''}`}
      onClick={() => {
        if (isUnread) desktopShareService.markAsRead(notif.id);
      }}
    >
      {/* Top Actor Row */}
      <div className="pc-gnotif-actor-row">
        <AvatarCircle photoURL={senderPhoto} name={senderName} size={compact ? 26 : 30} />
        <div className="pc-gnotif-actor-copy">
          <strong>{senderName}</strong>
          <span>{isPlaylist ? ' shared a playlist' : ' shared a song'}</span>
        </div>
        <div className="pc-gnotif-meta-right">
          <span className="pc-gnotif-time">{formatRelativeTime(notif.createdAt)}</span>
          {isUnread && <span className="pc-gnotif-unread-dot" title="Unread" />}
        </div>
      </div>

      {/* Optional Tonal Note */}
      {notif.note && (
        <div className="pc-gnotif-note">
          <span className="pc-gnotif-note-mark" aria-hidden="true">“</span>
          <span className="pc-gnotif-note-text">{notif.note}</span>
        </div>
      )}

      {/* Embedded Material Media Attachment Card */}
      <div className="pc-gnotif-media-card" onClick={playItem} role="button" tabIndex={0}>
        <div className={`pc-gnotif-thumb ${compact ? 'is-compact' : ''}`}>
          {isPlaylist ? (
            <PlaylistMosaicThumb playlist={notif.playlist} />
          ) : notif.track?.cover || notif.track?.thumbnail ? (
            <img
              src={notif.track.cover || notif.track.thumbnail}
              alt={notif.track.title}
              className="pc-notif-single-art"
            />
          ) : (
            <div className="pc-notif-art-fallback">
              <Music size={20} />
            </div>
          )}
          <span className="pc-gnotif-thumb-play" aria-hidden="true">
            <Play size={14} fill="#FFF" color="#FFF" />
          </span>
        </div>

        <div className="pc-gnotif-media-info">
          <div className="pc-gnotif-media-title">
            {isPlaylist ? (notif.playlist?.title || 'Shared Playlist') : (notif.track?.title || 'Shared Song')}
          </div>
          <div className="pc-gnotif-media-sub">
            {isPlaylist ? <ListMusic size={12} /> : <Music size={12} />}
            <span>
              {isPlaylist
                ? `Playlist · ${notif.playlist?.trackCount || notif.playlist?.tracks?.length || 0} songs`
                : `${notif.track?.artist || 'Artist'}${trackDur ? ` · ${trackDur}` : ''}`}
            </span>
          </div>
        </div>
      </div>

      {/* Card Action Strip */}
      <div className="pc-gnotif-actions" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="pc-gnotif-btn is-primary" onClick={playItem}>
          <Play size={12} fill="currentColor" />
          <span>Play</span>
        </button>

        {isPlaylist ? (
          importStatus?.isImported ? (
            <button
              type="button"
              className="pc-gnotif-btn is-imported"
              onClick={() => {
                desktopShareService.markAsRead(notif.id);
                if (importStatus.playlist) onOpenPlaylist?.(importStatus.playlist);
                if (compact) onCloseParent?.();
              }}
            >
              <Check size={13} />
              <span>In Playlist</span>
            </button>
          ) : (
            <button
              type="button"
              className="pc-gnotif-btn is-tonal"
              disabled={isBusyImporting}
              onClick={() => onImportPlaylist?.(notif)}
            >
              {isBusyImporting ? <Loader2 size={13} className="spin-animate" /> : <Plus size={13} />}
              <span>{isBusyImporting ? 'Importing...' : 'Import'}</span>
            </button>
          )
        ) : notif.track ? (
          <>
            <button
              type="button"
              className={`pc-gnotif-btn ${isTrackSaved ? 'is-imported' : 'is-tonal'}`}
              onClick={() => onToggleSaveTrack?.(notif)}
            >
              <Heart
                size={12}
                fill={isTrackSaved ? '#D93025' : 'transparent'}
                color={isTrackSaved ? '#D93025' : 'currentColor'}
              />
              <span>{isTrackSaved ? 'Saved' : 'Save'}</span>
            </button>
            {onAddTrackToPlaylist && (
              <button
                type="button"
                className="pc-gnotif-icon-btn"
                title="Add song to playlist"
                onClick={() => {
                  desktopShareService.markAsRead(notif.id);
                  onAddTrackToPlaylist(notif.track);
                  if (compact) onCloseParent?.();
                }}
              >
                <ListPlus size={14} />
              </button>
            )}
          </>
        ) : null}

        <div className="pc-gnotif-actions-spacer" />

        {!isDismissed ? (
          <button
            type="button"
            className="pc-gnotif-btn is-ghost"
            onClick={() => desktopShareService.dismissNotification(notif.id)}
          >
            <span>Dismiss</span>
          </button>
        ) : (
          <button
            type="button"
            className="pc-gnotif-btn is-ghost is-danger"
            onClick={() => desktopShareService.deleteNotification(notif.id)}
            title="Remove from inbox"
          >
            <Trash2 size={12} />
            <span>Remove</span>
          </button>
        )}
      </div>
    </article>
  );
}

function useNotificationsController({ onShowToast }) {
  const [importingId, setImportingId] = useState('');
  const [revision, setRevision] = useState(0);

  const handleImport = async (notif) => {
    if (!notif?.playlist || importingId) return;
    setImportingId(notif.id);
    try {
      await new Promise((r) => setTimeout(r, 520));
      const { playlist, addedCount } = desktopShareService.importSharedPlaylist(notif.playlist, notif.id);
      await desktopShareService.markAsRead(notif.id);
      setRevision((v) => v + 1);
      onShowToast?.(`Imported "${playlist.title}" (${addedCount} songs) to Library`);
    } catch (err) {
      onShowToast?.(err?.message || 'Could not import playlist');
    } finally {
      setImportingId('');
    }
  };

  const handleToggleSaveTrack = async (notif) => {
    if (!notif?.track) return;
    await desktopShareService.markAsRead(notif.id);
    const res = desktopShareService.saveSharedTrack(notif.track);
    setRevision((v) => v + 1);
    onShowToast?.(res.alreadySaved ? 'Already in Liked Music' : `Saved "${notif.track.title}" to Liked Music`);
  };

  return { importingId, revision, handleImport, handleToggleSaveTrack };
}

function filterNotifications(allItems, activeFilter) {
  if (activeFilter === 'unread') return allItems.filter((n) => !n.read && !n.dismissed);
  if (activeFilter === 'playlists') return allItems.filter((n) => n.type === 'playlist');
  if (activeFilter === 'songs') return allItems.filter((n) => n.type !== 'playlist');
  return allItems;
}

export function NotificationsPopoverCard({
  isOpen,
  shareState,
  onPlayTrack,
  onOpenPlaylist,
  onAddTrackToPlaylist,
  onOpenFullInbox,
  onClose,
  onShowToast
}) {
  const [activeFilter, setActiveFilter] = useState('all');
  const { importingId, revision, handleImport, handleToggleSaveTrack } = useNotificationsController({ onShowToast });

  if (!isOpen) return null;

  const allItems = Array.isArray(shareState?.notifications) ? shareState.notifications : [];
  const unreadCount = Number(shareState?.unreadCount) || 0;
  const playlistCount = allItems.filter((n) => n.type === 'playlist').length;
  const songCount = allItems.filter((n) => n.type !== 'playlist').length;
  const filtered = filterNotifications(allItems, activeFilter);
  const groups = groupNotifications(filtered, activeFilter);

  return (
    <div
      className="pc-gnotif-popover"
      data-rev={revision}
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-label="Notifications"
    >
      <div className="pc-gnotif-popover-head">
        <div className="pc-gnotif-popover-title-wrap">
          <h3>Notifications</h3>
          {unreadCount > 0 && <span className="pc-gnotif-unread-pill">{unreadCount} new</span>}
        </div>
        <div className="pc-gnotif-popover-tools">
          {unreadCount > 0 && (
            <button
              type="button"
              className="pc-gnotif-tool-btn"
              title="Mark all as read"
              onClick={() => {
                desktopShareService.markAllAsRead();
                onShowToast?.('All notifications marked as read');
              }}
            >
              <CheckCheck size={16} />
            </button>
          )}
          <button
            type="button"
            className="pc-gnotif-tool-btn"
            title="Open full inbox"
            onClick={() => {
              onClose?.();
              onOpenFullInbox?.();
            }}
          >
            <Maximize2 size={15} />
          </button>
        </div>
      </div>

      <div className="pc-gnotif-filter-bar" role="tablist">
        {[
          { id: 'all', label: 'All', count: allItems.length },
          { id: 'unread', label: 'Unread', count: unreadCount },
          { id: 'playlists', label: 'Playlists', count: playlistCount },
          { id: 'songs', label: 'Songs', count: songCount }
        ].map((f) => (
          <button
            key={f.id}
            type="button"
            className={`pc-gnotif-filter-chip ${activeFilter === f.id ? 'active' : ''}`}
            onClick={() => setActiveFilter(f.id)}
          >
            <span>{f.label}</span>
            {f.count > 0 && <span className="pc-gnotif-chip-count">{f.count}</span>}
          </button>
        ))}
      </div>

      <div className="pc-gnotif-popover-scroll">
        {!shareState?.isLoaded ? (
          <div className="pc-gnotif-empty is-compact">
            <Loader2 size={22} className="spin-animate" />
            <span>Syncing your inbox...</span>
          </div>
        ) : shareState?.permissionError ? (
          <div className="pc-gnotif-empty is-compact">
            <Bell size={24} />
            <strong>Sign in required</strong>
            <span>Sign in with your MUSE account to view shares.</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="pc-gnotif-empty is-compact">
            <div className="pc-gnotif-empty-circle">
              <Bell size={22} />
            </div>
            <strong>
              {activeFilter === 'unread' ? "You're all caught up" : 'No notifications yet'}
            </strong>
            <span>Songs and playlists friends share with you arrive right here.</span>
          </div>
        ) : (
          groups.map((group, gIdx) => (
            <div key={group.label || `grp-${gIdx}`} className="pc-gnotif-group">
              {group.label && <div className="pc-gnotif-section-label">{group.label}</div>}
              <div className="pc-gnotif-cards-stack">
                {group.items.map((notif) => (
                  <NotificationGoogleCard
                    key={notif.id}
                    notif={notif}
                    compact
                    importingId={importingId}
                    onImportPlaylist={handleImport}
                    onPlayTrack={onPlayTrack}
                    onOpenPlaylist={onOpenPlaylist}
                    onAddTrackToPlaylist={onAddTrackToPlaylist}
                    onToggleSaveTrack={handleToggleSaveTrack}
                    onCloseParent={onClose}
                  />
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function NotificationsInboxView({
  shareState,
  onPlayTrack,
  onOpenPlaylist,
  onAddTrackToPlaylist,
  onShowToast
}) {
  const [activeFilter, setActiveFilter] = useState('all');
  const { importingId, revision, handleImport, handleToggleSaveTrack } = useNotificationsController({ onShowToast });

  const allItems = Array.isArray(shareState?.notifications) ? shareState.notifications : [];
  const unreadCount = Number(shareState?.unreadCount) || 0;
  const playlistCount = allItems.filter((n) => n.type === 'playlist').length;
  const songCount = allItems.filter((n) => n.type !== 'playlist').length;
  const filtered = filterNotifications(allItems, activeFilter);
  const groups = groupNotifications(filtered, activeFilter);

  return (
    <div className="page-view-stage pc-gnotif-page" data-rev={revision}>
      <div className="pc-gnotif-page-header">
        <div>
          <h1 className="page-main-heading" style={{ marginBottom: 4 }}>Notifications</h1>
          <p className="pc-notif-subtitle">
            {unreadCount > 0 ? `${unreadCount} unread shares from friends` : 'Songs and playlists friends share across Phone & PC'}
          </p>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            className="pc-gnotif-btn is-tonal"
            style={{ height: 36, padding: '0 14px' }}
            onClick={() => {
              desktopShareService.markAllAsRead();
              onShowToast?.('All notifications marked as read');
            }}
          >
            <CheckCheck size={14} />
            <span>Mark all read</span>
          </button>
        )}
      </div>

      <div className="pc-gnotif-filter-bar is-page" role="tablist">
        {[
          { id: 'all', label: 'All', count: allItems.length },
          { id: 'unread', label: 'Unread', count: unreadCount },
          { id: 'playlists', label: 'Playlists', count: playlistCount },
          { id: 'songs', label: 'Songs', count: songCount }
        ].map((f) => (
          <button
            key={f.id}
            type="button"
            className={`pc-gnotif-filter-chip ${activeFilter === f.id ? 'active' : ''}`}
            onClick={() => setActiveFilter(f.id)}
          >
            <span>{f.label}</span>
            {f.count > 0 && <span className="pc-gnotif-chip-count">{f.count}</span>}
          </button>
        ))}
      </div>

      {!shareState?.isLoaded ? (
        <div className="pc-gnotif-empty">
          <Loader2 size={26} className="spin-animate" />
          <span>Syncing your inbox...</span>
        </div>
      ) : shareState?.permissionError ? (
        <div className="pc-gnotif-empty">
          <div className="pc-gnotif-empty-circle"><Bell size={24} /></div>
          <h3>Inbox Permissions Required</h3>
          <p>Sign in with your MUSE account to receive shared songs and playlists.</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="pc-gnotif-empty">
          <div className="pc-gnotif-empty-circle"><Bell size={24} /></div>
          <h3>{activeFilter === 'unread' ? "You're all caught up" : 'No notifications yet'}</h3>
          <p>When friends send tracks or playlists on MUSE, they appear here as interactive cards.</p>
        </div>
      ) : (
        <div className="pc-gnotif-page-groups">
          {groups.map((group, gIdx) => (
            <section key={group.label || `page-grp-${gIdx}`} className="pc-gnotif-group">
              {group.label && <h2 className="pc-gnotif-section-label is-page">{group.label}</h2>}
              <div className="pc-gnotif-cards-grid">
                {group.items.map((notif) => (
                  <NotificationGoogleCard
                    key={notif.id}
                    notif={notif}
                    importingId={importingId}
                    onImportPlaylist={handleImport}
                    onPlayTrack={onPlayTrack}
                    onOpenPlaylist={onOpenPlaylist}
                    onAddTrackToPlaylist={onAddTrackToPlaylist}
                    onToggleSaveTrack={handleToggleSaveTrack}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

export function IncomingShareToastCard({
  notif,
  onPlay,
  onOpenInbox,
  onDismiss
}) {
  if (!notif) return null;
  const cachedSender = desktopShareService.getProfileByUid(notif.senderUid);
  const senderPhoto = cachedSender?.photoURL || notif.senderPhotoURL || '';
  const senderName = cachedSender?.name || notif.senderName || 'A MUSE friend';
  const isPlaylist = notif.type === 'playlist';
  const title = isPlaylist ? (notif.playlist?.title || 'Shared Playlist') : (notif.track?.title || 'Shared Song');
  const cover = isPlaylist
    ? (notif.playlist?.cover || notif.playlist?.coverUrl || notif.playlist?.tracks?.[0]?.cover || '')
    : (notif.track?.cover || notif.track?.thumbnail || '');

  return (
    <div className="pc-gnotif-toast-card" role="status">
      <div className="pc-gnotif-toast-top">
        <AvatarCircle photoURL={senderPhoto} name={senderName} size={24} />
        <span className="pc-gnotif-toast-actor">
          <strong>{senderName}</strong> sent {isPlaylist ? 'a playlist' : 'a song'}
        </span>
        <button type="button" className="pc-gnotif-toast-x" onClick={onDismiss} aria-label="Close notification">
          <X size={14} />
        </button>
      </div>
      <div className="pc-gnotif-toast-body">
        <div className="pc-gnotif-toast-art">
          {cover ? <img src={cover} alt={title} /> : <Music size={18} />}
        </div>
        <div className="pc-gnotif-toast-copy">
          <div className="pc-gnotif-toast-title">{title}</div>
          {notif.note ? (
            <div className="pc-gnotif-toast-note">“{notif.note}”</div>
          ) : (
            <div className="pc-gnotif-toast-sub">
              {isPlaylist
                ? `${notif.playlist?.trackCount || notif.playlist?.tracks?.length || 0} songs`
                : (notif.track?.artist || 'Track')}
            </div>
          )}
        </div>
      </div>
      <div className="pc-gnotif-toast-actions">
        <button
          type="button"
          className="pc-gnotif-btn is-primary"
          onClick={() => onPlay?.(notif)}
        >
          <Play size={12} fill="currentColor" />
          <span>Play now</span>
        </button>
        <button
          type="button"
          className="pc-gnotif-btn is-tonal"
          onClick={() => onOpenInbox?.(notif)}
        >
          <span>Open</span>
        </button>
      </div>
    </div>
  );
}

export function ShareToFriendModal({
  payload, // { type: 'track'|'playlist', track?, playlist? }
  userProfile,
  onClose,
  onShowToast
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isSearching, setIsSearching] = useState(true);
  const [searchError, setSearchError] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [note, setNote] = useState('');
  const [sendStage, setSendStage] = useState('compose'); // 'compose' | 'sending' | 'sent'
  const [sendError, setSendError] = useState('');

  useEffect(() => {
    if (!payload) return;
    let active = true;
    setIsSearching(true);
    setSearchError('');
    const t = setTimeout(async () => {
      try {
        const list = await desktopShareService.searchUsers(query);
        if (active) {
          setResults(list);
          setIsSearching(false);
        }
      } catch (err) {
        if (active) {
          setSearchError(err?.message || 'Unable to search listeners');
          setIsSearching(false);
        }
      }
    }, query ? 180 : 30);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [query, payload]);

  if (!payload) return null;

  const isPlaylist = payload.type === 'playlist';
  const itemTitle = isPlaylist ? (payload.playlist?.title || 'Playlist') : (payload.track?.title || 'Song');
  const itemSub = isPlaylist
    ? `${payload.playlist?.tracks?.length || 0} tracks`
    : (payload.track?.artist || 'Artist');

  const handleSend = async () => {
    if (!selectedUser || sendStage === 'sending') return;
    setSendStage('sending');
    setSendError('');
    try {
      await desktopShareService.sendShareNotification({
        recipient: selectedUser,
        type: payload.type,
        track: payload.track,
        playlist: payload.playlist,
        note,
        senderProfile: userProfile
      });
      setSendStage('sent');
      onShowToast?.(`Sent "${itemTitle}" to ${selectedUser.name}`);
      setTimeout(() => {
        onClose?.();
      }, 1350);
    } catch (err) {
      setSendError(err?.message || 'Could not send share notification.');
      setSendStage('compose');
    }
  };

  return (
    <div className="pc-modal-backdrop" onClick={() => sendStage === 'compose' && onClose?.()}>
      <div className="pc-modal-card pc-share-modal" onClick={(e) => e.stopPropagation()}>
        <div className="pc-modal-header">
          <div>
            <h3>{isPlaylist ? 'Share Playlist' : 'Share Song'}</h3>
            <p>{itemTitle} • {itemSub}</p>
          </div>
          <button
            type="button"
            className="pc-modal-close-btn"
            onClick={() => onClose?.()}
            disabled={sendStage === 'sending'}
          >
            <X size={17} />
          </button>
        </div>

        {sendStage === 'sent' ? (
          <div className="pc-share-sent-state">
            <div className="pc-share-check-ring">
              <Check size={28} />
            </div>
            <h4>Sent to {selectedUser?.name}</h4>
            <p>"{itemTitle}" has been delivered to their MUSE inbox.</p>
          </div>
        ) : (
          <div className="pc-share-body">
            <div className="pc-share-search-wrap">
              <Search size={15} />
              <input
                type="text"
                placeholder="Search friends by name or email..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
              />
              {query && (
                <button type="button" className="pc-share-clear-q" onClick={() => setQuery('')}>
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="pc-share-users-list">
              {isSearching ? (
                <div className="pc-share-status-row">
                  <Loader2 size={16} className="spin-animate" />
                  <span>Finding MUSE listeners...</span>
                </div>
              ) : searchError ? (
                <div className="pc-share-status-row is-error">{searchError}</div>
              ) : results.length === 0 ? (
                <div className="pc-share-status-row">No matching listeners found.</div>
              ) : (
                results.map((u) => {
                  const isSelected = selectedUser?.uid === u.uid;
                  return (
                    <button
                      key={u.uid}
                      type="button"
                      className={`pc-share-user-row ${isSelected ? 'is-selected' : ''}`}
                      onClick={() => setSelectedUser(u)}
                    >
                      <AvatarCircle photoURL={u.photoURL} name={u.name} size={36} />
                      <div className="pc-share-user-meta">
                        <span className="pc-share-user-name">{u.name}</span>
                        {u.emailMasked && <span className="pc-share-user-email">{u.emailMasked}</span>}
                      </div>
                      <span className="pc-share-user-check">
                        {isSelected ? <Check size={15} /> : null}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="pc-share-note-wrap">
              <div className="pc-share-note-head">
                <label>Short note (optional)</label>
                <span>{note.length}/{MAX_NOTE_LENGTH}</span>
              </div>
              <textarea
                rows={2}
                maxLength={MAX_NOTE_LENGTH}
                placeholder="Say why they need to hear this..."
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>

            {sendError && <div className="pc-share-error-msg">{sendError}</div>}

            <div className="pc-share-footer">
              <button
                type="button"
                className="btn-cpl-secondary"
                onClick={() => onClose?.()}
                disabled={sendStage === 'sending'}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-cpl-primary"
                disabled={!selectedUser || sendStage === 'sending'}
                onClick={handleSend}
              >
                {sendStage === 'sending' ? (
                  <>
                    <Loader2 size={14} className="spin-animate" />
                    <span>Sending...</span>
                  </>
                ) : (
                  <>
                    <Send size={14} />
                    <span>Send {isPlaylist ? 'Playlist' : 'Song'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function ProfilePhotoModal({
  isOpen,
  userProfile,
  onUpload,
  onRemove,
  onClose,
  onShowToast
}) {
  const fileInputRef = useRef(null);
  const canvasRef = useRef(null);
  const imgRef = useRef(null);
  const [imageSrc, setImageSrc] = useState('');
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, ox: 0, oy: 0 });
  const [busyMode, setBusyMode] = useState(''); // '' | 'uploading' | 'removing'
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setImageSrc('');
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      setBusyMode('');
      setError('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!imageSrc || !imgRef.current || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const img = imgRef.current;
    if (!ctx || !img.complete || !img.naturalWidth) return;

    const size = 240;
    ctx.clearRect(0, 0, size, size);
    const baseScale = Math.max(size / img.naturalWidth, size / img.naturalHeight);
    const scale = baseScale * zoom;
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const maxOffsetX = Math.max(0, (drawW - size) / 2);
    const maxOffsetY = Math.max(0, (drawH - size) / 2);
    const clampedX = Math.max(-maxOffsetX, Math.min(maxOffsetX, offset.x));
    const clampedY = Math.max(-maxOffsetY, Math.min(maxOffsetY, offset.y));
    const x = (size - drawW) / 2 + clampedX;
    const y = (size - drawH) / 2 + clampedY;
    ctx.drawImage(img, x, y, drawW, drawH);
  }, [imageSrc, zoom, offset]);

  if (!isOpen) return null;

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please pick a JPG, PNG, or WebP image.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setError('');
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      setImageSrc(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    if (!imgRef.current || !imageSrc || busyMode) return;
    setBusyMode('uploading');
    setError('');
    try {
      const out = document.createElement('canvas');
      out.width = 512;
      out.height = 512;
      const ctx = out.getContext('2d');
      const img = imgRef.current;
      const previewSize = 240;
      const ratio = 512 / previewSize;
      const baseScale = Math.max(previewSize / img.naturalWidth, previewSize / img.naturalHeight);
      const scale = baseScale * zoom * ratio;
      const drawW = img.naturalWidth * scale;
      const drawH = img.naturalHeight * scale;
      const maxX = Math.max(0, (drawW - 512) / 2);
      const maxY = Math.max(0, (drawH - 512) / 2);
      const cx = Math.max(-maxX, Math.min(maxX, offset.x * ratio));
      const cy = Math.max(-maxY, Math.min(maxY, offset.y * ratio));
      ctx.drawImage(img, (512 - drawW) / 2 + cx, (512 - drawH) / 2 + cy, drawW, drawH);
      const dataUrl = out.toDataURL('image/jpeg', 0.88);
      await onUpload?.(dataUrl);
      onShowToast?.('Profile photo updated across PC & Mobile');
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Upload failed. Please try again.');
    } finally {
      setBusyMode('');
    }
  };

  const handleRemove = async () => {
    if (busyMode) return;
    setBusyMode('removing');
    setError('');
    try {
      await onRemove?.();
      onShowToast?.('Profile photo removed');
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Could not remove photo.');
    } finally {
      setBusyMode('');
    }
  };

  return (
    <div className="pc-modal-backdrop" onClick={() => !busyMode && onClose?.()}>
      <div className="pc-modal-card pc-avatar-modal" onClick={(e) => e.stopPropagation()}>
        <div className="pc-modal-header">
          <div>
            <h3>Profile Picture</h3>
            <p>Synced to your MUSE profile across Phone &amp; PC</p>
          </div>
          <button
            type="button"
            className="pc-modal-close-btn"
            onClick={() => onClose?.()}
            disabled={Boolean(busyMode)}
          >
            <X size={17} />
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />

        <div className="pc-avatar-stage">
          {imageSrc ? (
            <>
              <img
                ref={imgRef}
                src={imageSrc}
                alt="Crop source"
                style={{ display: 'none' }}
                onLoad={() => setZoom((z) => z + 0.0001)}
              />
              <div
                className="pc-avatar-crop-circle"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  setIsDragging(true);
                  dragStartRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
                }}
                onPointerMove={(e) => {
                  if (!isDragging) return;
                  setOffset({
                    x: dragStartRef.current.ox + (e.clientX - dragStartRef.current.x),
                    y: dragStartRef.current.oy + (e.clientY - dragStartRef.current.y)
                  });
                }}
                onPointerUp={() => setIsDragging(false)}
                onPointerCancel={() => setIsDragging(false)}
              >
                <canvas ref={canvasRef} width={240} height={240} />
              </div>
              <div className="pc-avatar-zoom-row">
                <ZoomIn size={15} />
                <input
                  type="range"
                  min={1}
                  max={2.6}
                  step={0.04}
                  value={zoom}
                  onChange={(e) => setZoom(parseFloat(e.target.value))}
                />
              </div>
            </>
          ) : (
            <div className="pc-avatar-current-wrap" onClick={() => fileInputRef.current?.click()}>
              <AvatarCircle photoURL={userProfile?.photoURL} name={userProfile?.name} size={136} />
              <div className="pc-avatar-cam-badge">
                <Camera size={16} />
              </div>
            </div>
          )}
        </div>

        {error && <div className="pc-share-error-msg">{error}</div>}

        <div className="pc-avatar-actions">
          <button
            type="button"
            className="btn-cpl-secondary"
            onClick={() => fileInputRef.current?.click()}
            disabled={Boolean(busyMode)}
          >
            <Upload size={14} />
            <span>{imageSrc ? 'Choose Another' : 'Choose Photo'}</span>
          </button>

          {imageSrc ? (
            <button
              type="button"
              className="btn-cpl-primary"
              onClick={handleSave}
              disabled={Boolean(busyMode)}
            >
              {busyMode === 'uploading' ? <Loader2 size={14} className="spin-animate" /> : <Check size={14} />}
              <span>{busyMode === 'uploading' ? 'Uploading...' : 'Save Photo'}</span>
            </button>
          ) : userProfile?.photoURL ? (
            <button
              type="button"
              className="btn-cpl-delete"
              onClick={handleRemove}
              disabled={Boolean(busyMode)}
            >
              {busyMode === 'removing' ? <Loader2 size={14} className="spin-animate" /> : <Trash2 size={14} />}
              <span>{busyMode === 'removing' ? 'Removing...' : 'Remove'}</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const FEEDBACK_QUOTA_KEY_PREFIX = 'muse_pc_feedback_quota_';
const FEEDBACK_DAILY_LIMIT = 3;
const FEEDBACK_WINDOW_MS = 24 * 60 * 60 * 1000;

function readFeedbackTimestamps(uid) {
  try {
    const raw = localStorage.getItem(`${FEEDBACK_QUOTA_KEY_PREFIX}${uid || 'anon'}`);
    const parsed = raw ? JSON.parse(raw) : [];
    const cutoff = Date.now() - FEEDBACK_WINDOW_MS;
    return (Array.isArray(parsed) ? parsed : []).filter((ts) => Number(ts) > cutoff);
  } catch {
    return [];
  }
}

export function ReportFeedbackModal({ isOpen, userProfile, onClose, onShowToast }) {
  const [category, setCategory] = useState('Feature Request');
  const [message, setMessage] = useState('');
  const [stage, setStage] = useState('compose'); // 'compose' | 'sending' | 'sent'
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setMessage('');
      setStage('compose');
      setError('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const accountEmail = userProfile?.email || 'listener@muse.app';
  const uid = userProfile?.uid || 'anon';
  const usedTimestamps = readFeedbackTimestamps(uid);
  const remaining = Math.max(0, FEEDBACK_DAILY_LIMIT - usedTimestamps.length);

  const handleSend = async () => {
    if (stage !== 'compose' || !message.trim()) return;
    if (remaining <= 0) {
      setError('Daily limit reached (3 reports per 24h). Please try again tomorrow.');
      return;
    }
    setStage('sending');
    setError('');
    try {
      const res = await fetch(resolveApiUrl('/api/send-feedback'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: accountEmail,
          name: userProfile?.name || 'MUSE PC Listener',
          type: category,
          message: message.trim(),
          platform: 'PC Desktop'
        })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      try {
        const nextTs = [...readFeedbackTimestamps(uid), Date.now()];
        localStorage.setItem(`${FEEDBACK_QUOTA_KEY_PREFIX}${uid}`, JSON.stringify(nextTs));
      } catch {}
      setStage('sent');
      onShowToast?.('Feedback sent to the MUSE team');
      setTimeout(() => onClose?.(), 1600);
    } catch (err) {
      setError(err?.message || 'Could not send report. Please try again.');
      setStage('compose');
    }
  };

  return (
    <div className="pc-modal-backdrop" onClick={() => stage === 'compose' && onClose?.()}>
      <div className="pc-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="pc-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <MessageSquare size={18} />
            <div>
              <h3 style={{ margin: 0 }}>Report / Feedback</h3>
              <p>{remaining} of {FEEDBACK_DAILY_LIMIT} daily reports remaining</p>
            </div>
          </div>
          <button type="button" className="pc-modal-close-btn" onClick={() => onClose?.()} disabled={stage === 'sending'}>
            <X size={17} />
          </button>
        </div>

        {stage === 'sent' ? (
          <div className="pc-share-sent-state">
            <div className="pc-share-check-ring">
              <Check size={28} />
            </div>
            <h4>Your {category.toLowerCase()} has been sent</h4>
            <p>
              {category === 'Feature Request'
                ? 'Let’s see how fast we can bring that idea to MUSE.'
                : 'Thanks for helping keep MUSE crisp across every device.'}
            </p>
          </div>
        ) : (
          <div className="pc-share-body">
            <div className="pc-share-note-wrap">
              <div className="pc-share-note-head"><label>Account Email</label></div>
              <input
                type="email"
                value={accountEmail}
                readOnly
                disabled
                className="pc-readonly-email-input"
              />
            </div>

            <div className="pc-mix-segment-row" style={{ marginBottom: 12 }}>
              {['Feature Request', 'Bug Report', 'General Feedback'].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`pc-mix-genre-chip ${category === cat ? 'active' : ''}`}
                  onClick={() => setCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="pc-share-note-wrap">
              <div className="pc-share-note-head">
                <label>Details</label>
                <span>{message.length}/1000</span>
              </div>
              <textarea
                rows={4}
                maxLength={1000}
                placeholder="Tell us what happened or what you'd love to see..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>

            {error && <div className="pc-share-error-msg">{error}</div>}

            <div className="pc-share-footer">
              <button type="button" className="btn-cpl-secondary" onClick={() => onClose?.()} disabled={stage === 'sending'}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-cpl-primary"
                disabled={!message.trim() || remaining <= 0 || stage === 'sending'}
                onClick={handleSend}
              >
                {stage === 'sending' ? <Loader2 size={14} className="spin-animate" /> : <Send size={14} />}
                <span>{stage === 'sending' ? 'Sending...' : 'Send Report'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

