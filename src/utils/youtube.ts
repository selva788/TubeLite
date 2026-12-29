import type {ThumbnailMode} from '../types';

const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const PLAYLIST_ID_RE = /^[a-zA-Z0-9_-]{10,64}$/;

/**
 * Extracts a valid 11-character YouTube video ID from standard watch, youtu.be,
 * Shorts, embed, live, or raw ID strings. Returns null if unrecognized.
 */
export function parseYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (YOUTUBE_ID_RE.test(trimmed)) {
    return trimmed;
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate) && /(?:youtube\.com|youtu\.be)/i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const url = new URL(candidate);
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');

    if (host === 'youtu.be') {
      const seg = url.pathname.split('/').filter(Boolean)[0] || '';
      return YOUTUBE_ID_RE.test(seg) ? seg : null;
    }

    if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
      const vParam = url.searchParams.get('v');
      if (vParam && YOUTUBE_ID_RE.test(vParam)) return vParam;

      const parts = url.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) => ['shorts', 'embed', 'live', 'v'].includes(p));
      if (markerIdx !== -1 && parts[markerIdx + 1] && YOUTUBE_ID_RE.test(parts[markerIdx + 1])) {
        return parts[markerIdx + 1];
      }
    }
  } catch {
    return null;
  }

  return null;
}

const RAW_PLAYLIST_ID_RE = /^(?:PL|UU|FL|RD|OLAK5uy_)[a-zA-Z0-9_-]{8,60}$/;

/**
 * Extracts a valid YouTube playlist ID from a URL containing ?list=... or a raw playlist ID.
 */
export function parseYouTubePlaylistId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (RAW_PLAYLIST_ID_RE.test(trimmed)) {
    return trimmed;
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate) && /(?:youtube\.com|youtu\.be)/i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const url = new URL(candidate);
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (
      host !== 'youtube.com' &&
      host !== 'youtube-nocookie.com' &&
      host !== 'music.youtube.com' &&
      host !== 'youtu.be'
    ) {
      return null;
    }
    const listParam = url.searchParams.get('list');
    if (listParam && PLAYLIST_ID_RE.test(listParam)) {
      return listParam;
    }
  } catch {
    return null;
  }

  return null;
}

export function formatSeconds(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

export function getThumbnailForMode(videoId: string, mode: ThumbnailMode): string | null {
  if (mode === 'off') return null;
  if (mode === 'low') return `https://i.ytimg.com/vi/${videoId}/default.jpg`;
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
}

export function getFacadePosterUrl(videoId: string, mode: ThumbnailMode): string | null {
  if (mode === 'off') return null;
  if (mode === 'low') return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRelativeTime(ts?: number): string {
  if (!ts) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function getLocalStorageBytes(): number {
  try {
    let total = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) || '';
      const val = localStorage.getItem(key) || '';
      total += (key.length + val.length) * 2;
    }
    return total;
  } catch {
    return 0;
  }
}
