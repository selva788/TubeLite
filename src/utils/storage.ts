import {DEFAULT_SETTINGS, type Collection, type EfficiencySettings, type StoredLibrary, type VideoItem} from '../types';

const STORAGE_KEY = 'tubelite_store_v1';
const MAX_HISTORY = 60;
const MAX_QUERIES = 8;

const EMPTY_LIBRARY: StoredLibrary = {
  saved: [],
  history: [],
  collections: [],
  settings: DEFAULT_SETTINGS,
  recentQueries: [],
};

export function loadLibrary(): StoredLibrary {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_LIBRARY;
    const parsed = JSON.parse(raw) as Partial<StoredLibrary>;
    return {
      saved: Array.isArray(parsed.saved) ? parsed.saved : [],
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY) : [],
      collections: Array.isArray(parsed.collections) ? parsed.collections : [],
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings || {}),
      },
      recentQueries: Array.isArray(parsed.recentQueries) ? parsed.recentQueries.slice(0, MAX_QUERIES) : [],
    };
  } catch {
    return EMPTY_LIBRARY;
  }
}

export function persistLibrary(state: StoredLibrary): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors silently to avoid breaking playback.
  }
}

export function clearAllStoredData(): StoredLibrary {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
  return EMPTY_LIBRARY;
}

export function recordHistoryItem(history: VideoItem[], video: VideoItem): VideoItem[] {
  const existing = history.find((item) => item.id === video.id);
  const resumeSeconds = Math.max(video.resumeSeconds ?? 0, existing?.resumeSeconds ?? 0);
  const entry: VideoItem = {
    ...video,
    addedAt: Date.now(),
    ...(resumeSeconds > 0 ? {resumeSeconds} : {}),
  };
  const filtered = history.filter((item) => item.id !== video.id);
  return [entry, ...filtered].slice(0, MAX_HISTORY);
}

export function recordRecentQuery(queries: string[], query: string): string[] {
  const clean = query.trim();
  if (!clean) return queries;
  const filtered = queries.filter((q) => q.toLowerCase() !== clean.toLowerCase());
  return [clean, ...filtered].slice(0, MAX_QUERIES);
}

export function sanitizeImportedLibrary(raw: unknown): Partial<StoredLibrary> | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const isValidVideo = (v: unknown): v is VideoItem => {
    if (!v || typeof v !== 'object') return false;
    const r = v as Record<string, unknown>;
    return typeof r.id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(r.id) && typeof r.title === 'string';
  };
  const isValidCollection = (c: unknown): c is Collection => {
    if (!c || typeof c !== 'object') return false;
    const r = c as Record<string, unknown>;
    return typeof r.id === 'string' && typeof r.name === 'string' && Array.isArray(r.videoIds);
  };

  const out: Partial<StoredLibrary> = {};
  if (Array.isArray(data.saved)) out.saved = data.saved.filter(isValidVideo);
  if (Array.isArray(data.history)) out.history = data.history.filter(isValidVideo).slice(0, MAX_HISTORY);
  if (Array.isArray(data.collections)) out.collections = data.collections.filter(isValidCollection);
  if (data.settings && typeof data.settings === 'object') {
    const s = data.settings as Partial<EfficiencySettings>;
    out.settings = {
      thumbnailMode: s.thumbnailMode === 'standard' || s.thumbnailMode === 'low' || s.thumbnailMode === 'off' ? s.thumbnailMode : DEFAULT_SETTINGS.thumbnailMode,
      resultCap: s.resultCap === 10 || s.resultCap === 20 || s.resultCap === 30 ? s.resultCap : DEFAULT_SETTINGS.resultCap,
      autoUnloadOnHide: typeof s.autoUnloadOnHide === 'boolean' ? s.autoUnloadOnHide : DEFAULT_SETTINGS.autoUnloadOnHide,
      dataSaverPreset: typeof s.dataSaverPreset === 'boolean' ? s.dataSaverPreset : DEFAULT_SETTINGS.dataSaverPreset,
      useStandardEmbed: typeof s.useStandardEmbed === 'boolean' ? s.useStandardEmbed : DEFAULT_SETTINGS.useStandardEmbed,
      youtubeSignedIn: typeof s.youtubeSignedIn === 'boolean' ? s.youtubeSignedIn : DEFAULT_SETTINGS.youtubeSignedIn,
      preferredQuality:
        s.preferredQuality === 'auto' ||
        s.preferredQuality === 'hd1080' ||
        s.preferredQuality === 'hd720' ||
        s.preferredQuality === 'large' ||
        s.preferredQuality === 'small'
          ? s.preferredQuality
          : DEFAULT_SETTINGS.preferredQuality,
      volume:
        typeof s.volume === 'number' && Number.isFinite(s.volume)
          ? Math.max(0, Math.min(100, Math.round(s.volume)))
          : DEFAULT_SETTINGS.volume,
    };
  }
  return out;
}
