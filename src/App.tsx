import {
  Bookmark,
  ClipboardPaste,
  Gauge,
  Home,
  LogIn,
  Pause,
  Play,
  SkipForward,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {EfficiencyView} from './components/EfficiencyView';
import {HomeView} from './components/HomeView';
import {LibraryView} from './components/LibraryView';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PWAInstallButton} from './components/PWAInstallButton';
import {WatchView} from './components/WatchView';
import {YouTubeSignInModal} from './components/YouTubeSignInModal';
import {
  DEFAULT_SETTINGS,
  type AppView,
  type Collection,
  type EfficiencySettings,
  type StoredLibrary,
  type VideoItem,
} from './types';
import {
  clearAllStoredData,
  loadLibrary,
  persistLibrary,
  recordHistoryItem,
  recordRecentQuery,
  sanitizeImportedLibrary,
} from './utils/storage';
import {formatSeconds, parseYouTubePlaylistId, parseYouTubeVideoId} from './utils/youtube';

export default function App() {
  const [library, setLibrary] = useState<StoredLibrary>(() => loadLibrary());
  const [view, setView] = useState<AppView>('home');
  const [previousView, setPreviousView] = useState<AppView>('home');

  const [results, setResults] = useState<VideoItem[]>([]);
  const [lastQuery, setLastQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [focusInputSignal, setFocusInputSignal] = useState(0);

  // Ephemeral player state: iframe is strictly unmounted by default unless active or parked in Audio Bar.
  const [activeVideo, setActiveVideo] = useState<VideoItem | null>(null);
  const [isIframeMounted, setIsIframeMounted] = useState(false);
  const [isAudioMiniActive, setIsAudioMiniActive] = useState(false);
  const [isAudioOnlyActive, setIsAudioOnlyActive] = useState(false);
  const [miniProgress, setMiniProgress] = useState<{seconds: number; isPlaying: boolean}>({
    seconds: 0,
    isPlaying: true,
  });
  const [queue, setQueue] = useState<VideoItem[]>([]);

  // Sleep timer state (zero timers active when off).
  const [sleepEndAtMs, setSleepEndAtMs] = useState<number | null>(null);
  const [sleepEndOfVideo, setSleepEndOfVideo] = useState(false);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);

  // Modals: YouTube Sign-In & dual video+playlist prompt.
  const [isSignInModalOpen, setIsSignInModalOpen] = useState(false);
  const [pendingLinkChoice, setPendingLinkChoice] = useState<{
    videoId: string;
    playlistId: string;
  } | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const searchSeqRef = useRef(0);
  const lastSavedResumeRef = useRef<{id: string; seconds: number}>({id: '', seconds: 0});
  const miniPlayToggleRef = useRef<(() => void) | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => {
    persistLibrary(library);
  }, [library]);

  const cancelSleepTimer = useCallback(() => {
    setSleepEndAtMs(null);
    setSleepEndOfVideo(false);
    setSleepRemainingSec(null);
  }, []);

  const unloadActivePlayer = useCallback(
    (toastMessage?: string) => {
      setIsIframeMounted(false);
      setIsAudioMiniActive(false);
      setIsAudioOnlyActive(false);
      if (toastMessage) {
        notify(toastMessage);
      }
    },
    [notify]
  );

  // Sleep timer countdown effect.
  useEffect(() => {
    if (sleepEndAtMs === null) {
      setSleepRemainingSec(null);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((sleepEndAtMs - Date.now()) / 1000));
      setSleepRemainingSec(rem);
      if (rem <= 0) {
        cancelSleepTimer();
        unloadActivePlayer('Sleep timer finished — player unloaded.');
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [sleepEndAtMs, cancelSleepTimer, unloadActivePlayer]);

  // Free active video iframe memory when the app goes to background or screen locks (unless Background Playback or active Audio Only / Audio Bar is on).
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden' && library.settings.autoUnloadOnHide) {
        const keepAudio = (isAudioOnlyActive || isAudioMiniActive) && miniProgress.isPlaying;
        if (!keepAudio && isIframeMounted) {
          if (activeVideo && miniProgress.seconds >= 5) {
            const clean = Math.max(0, Math.floor(miniProgress.seconds));
            lastSavedResumeRef.current = {id: activeVideo.id, seconds: clean};
            setLibrary((prev) => ({
              ...prev,
              history: prev.history.map((v) =>
                v.id === activeVideo.id ? {...v, resumeSeconds: clean} : v
              ),
              saved: prev.saved.map((v) =>
                v.id === activeVideo.id ? {...v, resumeSeconds: clean} : v
              ),
            }));
            setActiveVideo((prev) =>
              prev && prev.id === activeVideo.id ? {...prev, resumeSeconds: clean} : prev
            );
          }
          setIsIframeMounted(false);
          setIsAudioMiniActive(false);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [
    library.settings.autoUnloadOnHide,
    isAudioOnlyActive,
    isAudioMiniActive,
    miniProgress.isPlaying,
    miniProgress.seconds,
    activeVideo,
    isIframeMounted,
  ]);

  const savedIds = useMemo(() => new Set(library.saved.map((v) => v.id)), [library.saved]);
  const queuedIds = useMemo(() => new Set(queue.map((v) => v.id)), [queue]);

  const getStoredResumeSeconds = useCallback(
    (videoId: string): number => {
      const h = library.history.find((v) => v.id === videoId)?.resumeSeconds ?? 0;
      const s = library.saved.find((v) => v.id === videoId)?.resumeSeconds ?? 0;
      return Math.max(h, s);
    },
    [library.history, library.saved]
  );

  const handleSaveResumePosition = useCallback((videoId: string, seconds: number, force = false) => {
    const clean = Math.max(0, Math.floor(seconds));
    if (!force && clean < 5) return;
    if (
      !force &&
      lastSavedResumeRef.current.id === videoId &&
      Math.abs(clean - lastSavedResumeRef.current.seconds) < 10
    ) {
      return;
    }
    lastSavedResumeRef.current = {id: videoId, seconds: clean};
    setLibrary((prev) => ({
      ...prev,
      history: prev.history.map((v) => (v.id === videoId ? {...v, resumeSeconds: clean} : v)),
      saved: prev.saved.map((v) => (v.id === videoId ? {...v, resumeSeconds: clean} : v)),
    }));
    setActiveVideo((prev) => (prev && prev.id === videoId ? {...prev, resumeSeconds: clean} : prev));
  }, []);

  const handleStartOverFromZero = useCallback((videoId: string) => {
    lastSavedResumeRef.current = {id: videoId, seconds: 0};
    setLibrary((prev) => ({
      ...prev,
      history: prev.history.map((v) => (v.id === videoId ? {...v, resumeSeconds: 0} : v)),
      saved: prev.saved.map((v) => (v.id === videoId ? {...v, resumeSeconds: 0} : v)),
    }));
    setActiveVideo((prev) => (prev && prev.id === videoId ? {...prev, resumeSeconds: 0} : prev));
  }, []);

  const navigate = useCallback(
    (next: AppView, keepMiniAudio = isAudioMiniActive) => {
      if (next !== 'watch' && !keepMiniAudio) {
        setIsIframeMounted(false);
        setIsAudioMiniActive(false);
      } else if (next === 'watch') {
        setIsAudioMiniActive(false);
      }
      if (next !== view) {
        setPreviousView(view === 'watch' ? previousView : view);
        setView(next);
        window.scrollTo({top: 0, behavior: 'auto'});
      }
    },
    [view, previousView, isAudioMiniActive]
  );

  const goHome = useCallback(() => {
    searchSeqRef.current += 1;
    setResults([]);
    setLastQuery('');
    setSearchError(null);
    setIsSearching(false);
    if (!isAudioMiniActive) {
      setIsIframeMounted(false);
    }
    setView('home');
    window.scrollTo({top: 0, behavior: 'auto'});
  }, [isAudioMiniActive]);

  const openVideo = useCallback(
    (video: VideoItem, mountImmediately = false) => {
      if (view !== 'watch') {
        setPreviousView(view);
      }
      const storedResume = Math.max(video.resumeSeconds ?? 0, getStoredResumeSeconds(video.id));
      const hydrated: VideoItem = {
        ...video,
        addedAt: Date.now(),
        ...(storedResume > 0 ? {resumeSeconds: storedResume} : {}),
      };
      lastSavedResumeRef.current = {id: hydrated.id, seconds: storedResume};
      setActiveVideo(hydrated);
      setIsIframeMounted(mountImmediately);
      setIsAudioMiniActive(false);
      setMiniProgress({seconds: storedResume, isPlaying: true});
      setView('watch');
      setLibrary((prev) => ({
        ...prev,
        history: recordHistoryItem(prev.history, hydrated),
      }));
      window.scrollTo({top: 0, behavior: 'auto'});
    },
    [view, getStoredResumeSeconds]
  );

  const handlePlayNextInQueue = useCallback(() => {
    if (queue.length === 0) {
      notify('Queue is empty.');
      return;
    }
    const [nextVideo, ...rest] = queue;
    setQueue(rest);
    const keepMini = view !== 'watch' && isAudioMiniActive;
    const storedResume = Math.max(nextVideo.resumeSeconds ?? 0, getStoredResumeSeconds(nextVideo.id));
    const hydrated: VideoItem = {
      ...nextVideo,
      addedAt: Date.now(),
      ...(storedResume > 0 ? {resumeSeconds: storedResume} : {}),
    };
    lastSavedResumeRef.current = {id: hydrated.id, seconds: storedResume};
    setActiveVideo(hydrated);
    setIsIframeMounted(true);
    setMiniProgress({seconds: storedResume, isPlaying: true});
    setLibrary((prev) => ({
      ...prev,
      history: recordHistoryItem(prev.history, hydrated),
    }));
    if (keepMini) {
      setIsAudioMiniActive(true);
    } else {
      setIsAudioMiniActive(false);
      setView('watch');
      window.scrollTo({top: 0, behavior: 'auto'});
    }
    notify(`Playing next: ${hydrated.title}`);
  }, [queue, view, isAudioMiniActive, getStoredResumeSeconds, notify]);

  const handleSearch = useCallback(
    async (rawQuery: string) => {
      const query = rawQuery.trim();
      if (!query) return;

      const requestSeq = ++searchSeqRef.current;
      setIsSearching(true);
      setSearchError(null);
      setLastQuery(query);
      setView('home');
      if (!isAudioMiniActive) {
        setIsIframeMounted(false);
      }

      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(query)}&limit=${library.settings.resultCap}`
        );
        const data = (await res.json()) as {items?: VideoItem[]; error?: string};
        if (requestSeq !== searchSeqRef.current) return;
        if (!res.ok) {
          throw new Error(data.error || 'Search failed. Try pasting a YouTube link directly.');
        }
        setResults(Array.isArray(data.items) ? data.items : []);
        setLibrary((prev) => ({
          ...prev,
          recentQueries: recordRecentQuery(prev.recentQueries, query),
        }));
      } catch (err) {
        if (requestSeq !== searchSeqRef.current) return;
        setResults([]);
        setSearchError(
          err instanceof Error
            ? err.message
            : 'Unable to reach search right now. Paste any YouTube link directly.'
        );
      } finally {
        if (requestSeq === searchSeqRef.current) {
          setIsSearching(false);
        }
      }
    },
    [library.settings.resultCap, isAudioMiniActive]
  );

  const handleOpenUrl = useCallback(
    async (videoId: string) => {
      setIsSearching(true);
      setSearchError(null);
      try {
        const res = await fetch(`/api/video?id=${encodeURIComponent(videoId)}`);
        if (res.ok) {
          const item = (await res.json()) as VideoItem;
          openVideo(item, false);
          return;
        }
      } catch {
        // Fallback so pasting an ID still opens the facade even if oEmbed is unreachable.
      } finally {
        setIsSearching(false);
      }

      openVideo(
        {
          id: videoId,
          title: `YouTube Video (${videoId})`,
          channel: 'Direct link',
          duration: '',
          views: '',
          thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
        },
        false
      );
    },
    [openVideo]
  );

  const handleImportPlaylist = useCallback(
    async (
      playlistId: string,
      options?: {openAfterImport?: boolean; customName?: string}
    ): Promise<{ok: boolean; collectionId?: string; count?: number; title?: string; error?: string}> => {
      const openAfterImport = options?.openAfterImport ?? true;
      if (openAfterImport) {
        setIsSearching(true);
        setSearchError(null);
      }
      try {
        const res = await fetch(`/api/playlist?list=${encodeURIComponent(playlistId)}&limit=30`);
        const data = (await res.json()) as {title?: string; items?: VideoItem[]; error?: string};
        if (!res.ok || !Array.isArray(data.items) || data.items.length === 0) {
          throw new Error(data.error || 'Could not load playlist. Make sure it is public or unlisted.');
        }
        const items = data.items;
        const rawTitle = (options?.customName?.trim() || data.title || 'Imported Playlist').slice(0, 60);
        const colId = `col_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const col: Collection = {
          id: colId,
          name: rawTitle,
          videoIds: items.map((v) => v.id),
          createdAt: Date.now(),
        };
        setLibrary((prev) => {
          const existingIds = new Set(prev.saved.map((v) => v.id));
          const newSaved = items
            .filter((v) => !existingIds.has(v.id))
            .map((v) => ({...v, addedAt: Date.now()}));
          return {
            ...prev,
            saved: [...newSaved, ...prev.saved],
            collections: [col, ...prev.collections],
          };
        });
        if (openAfterImport) {
          setQueue(items.slice(1));
          notify(`Imported "${rawTitle}" (${items.length} videos) to Queue & Playlists.`);
          openVideo(items[0], false);
        } else {
          notify(`Imported "${rawTitle}" (${items.length} videos).`);
        }
        return {ok: true, collectionId: colId, count: items.length, title: rawTitle};
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Could not load playlist. Make sure it is public or unlisted.';
        if (openAfterImport) {
          setSearchError(message);
          setView('home');
        }
        return {ok: false, error: message};
      } finally {
        if (openAfterImport) {
          setIsSearching(false);
        }
      }
    },
    [notify, openVideo]
  );

  const handleOpenLink = useCallback(
    (videoId: string | null, playlistId: string | null) => {
      if (videoId && playlistId) {
        setPendingLinkChoice({videoId, playlistId});
        return;
      }
      if (playlistId) {
        void handleImportPlaylist(playlistId);
        return;
      }
      if (videoId) {
        void handleOpenUrl(videoId);
      }
    },
    [handleImportPlaylist, handleOpenUrl]
  );

  const handlePasteQuickAction = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      const videoId = parseYouTubeVideoId(text || '');
      const playlistId = parseYouTubePlaylistId(text || '');
      if (videoId || playlistId) {
        handleOpenLink(videoId, playlistId);
        return;
      }
    } catch {
      // Clipboard blocked; fall through to focusing the search/paste input.
    }
    navigate('home', isAudioMiniActive);
    setFocusInputSignal((n) => n + 1);
  }, [handleOpenLink, navigate, isAudioMiniActive]);

  const handleToggleSave = useCallback(
    (video: VideoItem) => {
      const exists = library.saved.some((v) => v.id === video.id);
      setLibrary((prev) => {
        const saved = prev.saved.some((v) => v.id === video.id)
          ? prev.saved.filter((v) => v.id !== video.id)
          : [{...video, addedAt: Date.now()}, ...prev.saved];
        return {...prev, saved};
      });
      notify(exists ? 'Removed from Saved.' : 'Saved to Library.');
    },
    [library.saved, notify]
  );

  const handleToggleQueue = useCallback(
    (video: VideoItem) => {
      const exists = queue.some((v) => v.id === video.id);
      setQueue((prev) =>
        prev.some((v) => v.id === video.id) ? prev.filter((v) => v.id !== video.id) : [...prev, video]
      );
      notify(exists ? 'Removed from Queue.' : 'Added to Queue.');
    },
    [queue, notify]
  );

  const handleUpdateSettings = useCallback((patch: Partial<EfficiencySettings>) => {
    setLibrary((prev) => ({
      ...prev,
      settings: {...prev.settings, ...patch},
    }));
  }, []);

  const handleConfirmSignedIn = useCallback(() => {
    setLibrary((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        youtubeSignedIn: true,
        useStandardEmbed: true,
      },
    }));
    setIsSignInModalOpen(false);
    notify('Signed-in YouTube mode enabled (Standard Embed on).');
  }, [notify]);

  const handleSwitchGuestMode = useCallback(() => {
    setLibrary((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        youtubeSignedIn: false,
        useStandardEmbed: false,
      },
    }));
    setIsSignInModalOpen(false);
    notify('Switched back to Guest no-cookie mode.');
  }, [notify]);

  const handleToggleDataSaverPreset = useCallback(() => {
    const enable = !library.settings.dataSaverPreset;
    setLibrary((prev) => ({
      ...prev,
      settings: enable
        ? {
            ...prev.settings,
            thumbnailMode: 'low',
            resultCap: 10,
            autoUnloadOnHide: true,
            dataSaverPreset: true,
          }
        : {
            ...prev.settings,
            thumbnailMode: 'standard',
            resultCap: 20,
            dataSaverPreset: false,
          },
    }));
    notify(enable ? 'Data Saver enabled.' : 'Data Saver disabled.');
  }, [library.settings.dataSaverPreset, notify]);

  const handleCreateCollection = useCallback(
    (name: string, initialVideo?: VideoItem): string => {
      const id = `col_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const cleanName = name.trim().slice(0, 60);
      const newCol: Collection = {
        id,
        name: cleanName,
        videoIds: initialVideo ? [initialVideo.id] : [],
        createdAt: Date.now(),
      };
      setLibrary((prev) => {
        const saved =
          initialVideo && !prev.saved.some((v) => v.id === initialVideo.id)
            ? [{...initialVideo, addedAt: Date.now()}, ...prev.saved]
            : prev.saved;
        return {...prev, saved, collections: [newCol, ...prev.collections]};
      });
      notify(initialVideo ? `Added to "${cleanName}".` : `Playlist "${cleanName}" created.`);
      return id;
    },
    [notify]
  );

  const handleRenameCollection = useCallback(
    (collectionId: string, name: string) => {
      const clean = name.trim().slice(0, 60);
      if (!clean) return;
      setLibrary((prev) => ({
        ...prev,
        collections: prev.collections.map((col) =>
          col.id === collectionId ? {...col, name: clean} : col
        ),
      }));
      notify(`Renamed playlist to "${clean}".`);
    },
    [notify]
  );

  const handleAddToCollection = useCallback(
    (collectionId: string, video: VideoItem) => {
      setLibrary((prev) => {
        const saved = prev.saved.some((v) => v.id === video.id)
          ? prev.saved
          : [{...video, addedAt: Date.now()}, ...prev.saved];
        const collections = prev.collections.map((col) => {
          if (col.id !== collectionId) return col;
          const exists = col.videoIds.includes(video.id);
          return {
            ...col,
            videoIds: exists ? col.videoIds : [video.id, ...col.videoIds],
          };
        });
        return {...prev, saved, collections};
      });
      notify('Playlist updated.');
    },
    [notify]
  );

  const handleAddVideoUrlToCollection = useCallback(
    async (collectionId: string, videoId: string): Promise<{ok: boolean; error?: string}> => {
      let item: VideoItem = {
        id: videoId,
        title: `YouTube Video (${videoId})`,
        channel: 'Direct link',
        duration: '',
        views: '',
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      };
      try {
        const res = await fetch(`/api/video?id=${encodeURIComponent(videoId)}`);
        if (res.ok) {
          item = (await res.json()) as VideoItem;
        }
      } catch {
        // Fallback keeps basic video entry usable offline or when oEmbed fails.
      }
      setLibrary((prev) => {
        const saved = prev.saved.some((v) => v.id === item.id)
          ? prev.saved
          : [{...item, addedAt: Date.now()}, ...prev.saved];
        const collections = prev.collections.map((col) => {
          if (col.id !== collectionId) return col;
          const exists = col.videoIds.includes(item.id);
          return {
            ...col,
            videoIds: exists ? col.videoIds : [...col.videoIds, item.id],
          };
        });
        return {...prev, saved, collections};
      });
      notify(`Added "${item.title}" to playlist.`);
      return {ok: true};
    },
    [notify]
  );

  const handlePlayCollection = useCallback(
    (videos: VideoItem[]) => {
      if (videos.length === 0) return;
      setQueue(videos.slice(1));
      openVideo(videos[0], false);
    },
    [openVideo]
  );

  const handleQueueCollection = useCallback(
    (videos: VideoItem[]) => {
      if (videos.length === 0) return;
      let addedCount = 0;
      setQueue((prev) => {
        const existing = new Set(prev.map((v) => v.id));
        const additions = videos.filter((v) => !existing.has(v.id));
        addedCount = additions.length;
        return [...prev, ...additions];
      });
      notify(
        addedCount > 0
          ? `Added ${addedCount} ${addedCount === 1 ? 'video' : 'videos'} to Queue.`
          : 'All playlist videos are already queued.'
      );
    },
    [notify]
  );

  const handleDeleteCollection = useCallback(
    (collectionId: string) => {
      setLibrary((prev) => ({
        ...prev,
        collections: prev.collections.filter((c) => c.id !== collectionId),
      }));
      notify('Playlist deleted.');
    },
    [notify]
  );

  const handleRemoveFromCollection = useCallback(
    (collectionId: string, videoId: string) => {
      setLibrary((prev) => ({
        ...prev,
        collections: prev.collections.map((col) =>
          col.id === collectionId
            ? {...col, videoIds: col.videoIds.filter((id) => id !== videoId)}
            : col
        ),
      }));
      notify('Removed from playlist.');
    },
    [notify]
  );

  const handleExportJson = useCallback(() => {
    const blob = new Blob([JSON.stringify(library, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tubelite-library.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify('Library exported as JSON.');
  }, [library, notify]);

  const handleImportJson = useCallback(
    (raw: string) => {
      try {
        const parsed = JSON.parse(raw) as unknown;
        const sanitized = sanitizeImportedLibrary(parsed);
        if (!sanitized) {
          notify('Invalid TubeLite backup file.');
          return;
        }
        setLibrary((prev) => ({
          saved: sanitized.saved ?? prev.saved,
          history: sanitized.history ?? prev.history,
          collections: sanitized.collections ?? prev.collections,
          settings: sanitized.settings ?? prev.settings,
          recentQueries: prev.recentQueries,
        }));
        notify('Library imported.');
      } catch {
        notify('Could not read JSON file.');
      }
    },
    [notify]
  );

  const handleResetAllData = useCallback(() => {
    cancelSleepTimer();
    setIsIframeMounted(false);
    setIsAudioMiniActive(false);
    setIsAudioOnlyActive(false);
    setActiveVideo(null);
    setQueue([]);
    setResults([]);
    setLastQuery('');
    setLibrary({...clearAllStoredData(), settings: DEFAULT_SETTINGS});
    notify('All local data cleared.');
  }, [cancelSleepTimer, notify]);

  const sleepLabel = useMemo(() => {
    if (sleepEndOfVideo) return 'End';
    if (sleepRemainingSec !== null) return formatSeconds(sleepRemainingSec);
    return 'Off';
  }, [sleepEndOfVideo, sleepRemainingSec]);

  const showMiniBar = Boolean(
    view !== 'watch' && isAudioMiniActive && isIframeMounted && activeVideo
  );

  const registerMiniPlayToggle = useCallback((fn: (() => void) | null) => {
    miniPlayToggleRef.current = fn;
  }, []);

  const handlePlaybackProgress = useCallback((seconds: number, isPlaying: boolean) => {
    setMiniProgress((prev) =>
      prev.seconds === seconds && prev.isPlaying === isPlaying ? prev : {seconds, isPlaying}
    );
  }, []);

  return (
    <div className="min-h-screen bg-[#09090b] text-[#fafafa]">
      {/* Compact single-row header: 48px mobile / 56px desktop, zero blur */}
      <header className="sticky top-0 z-30 border-b border-[#27272a] bg-[#09090b] pt-safe">
        <div className="mx-auto flex h-12 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:h-14">
          <button
            type="button"
            onClick={goHome}
            className="text-base font-semibold tracking-tight text-[#fafafa] transition-colors hover:text-[#ef4444] whitespace-nowrap shrink-0"
          >
            TubeLite
          </button>

          <nav className="hidden items-center gap-6 text-sm font-medium lg:flex" aria-label="Primary">
            <button
              type="button"
              onClick={goHome}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                view === 'home' || view === 'watch'
                  ? 'border-[#ef4444] text-[#fafafa]'
                  : 'border-transparent text-[#a1a1aa] hover:text-[#fafafa]'
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => navigate('library')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                view === 'library'
                  ? 'border-[#ef4444] text-[#fafafa]'
                  : 'border-transparent text-[#a1a1aa] hover:text-[#fafafa]'
              }`}
            >
              Library
            </button>
            <button
              type="button"
              onClick={() => navigate('efficiency')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                view === 'efficiency'
                  ? 'border-[#ef4444] text-[#fafafa]'
                  : 'border-transparent text-[#a1a1aa] hover:text-[#fafafa]'
              }`}
            >
              Efficiency
            </button>
            <button
              type="button"
              onClick={handlePasteQuickAction}
              className="border-b-2 border-transparent py-1 text-[#a1a1aa] transition-colors hover:text-[#fafafa] whitespace-nowrap shrink-0"
            >
              Paste Link
            </button>
            <button
              type="button"
              onClick={() => navigate('efficiency')}
              className="border-b-2 border-transparent py-1 text-[#fafafa] transition-colors hover:text-[#ef4444] whitespace-nowrap shrink-0"
            >
              Get APK
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsSignInModalOpen(true)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                library.settings.youtubeSignedIn && library.settings.useStandardEmbed
                  ? 'border-[#ef4444]/60 bg-[#ef4444]/10 text-[#fafafa]'
                  : 'border-[#27272a] bg-[#121215] text-[#d4d4d8] hover:border-[#3f3f46] hover:text-[#fafafa]'
              }`}
            >
              <LogIn className="h-3.5 w-3.5 text-[#a1a1aa]" aria-hidden="true" />
              <span>
                {library.settings.youtubeSignedIn && library.settings.useStandardEmbed
                  ? 'Signed In'
                  : 'Sign In'}
              </span>
            </button>
            <PWAInstallButton variant="header" />
          </div>
        </div>
      </header>

      <main
        className={`mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:pt-8 ${
          showMiniBar ? 'pb-40 lg:pb-24' : 'pb-24 lg:pb-14'
        }`}
      >
        {view === 'home' && (
          <HomeView
            settings={library.settings}
            savedIds={savedIds}
            queuedIds={queuedIds}
            recentHistory={library.history}
            recentQueries={library.recentQueries}
            results={results}
            lastQuery={lastQuery}
            isLoading={isSearching}
            error={searchError}
            focusInputSignal={focusInputSignal}
            onSearch={handleSearch}
            onOpenLink={handleOpenLink}
            onPlay={(video) => openVideo(video, false)}
            onToggleSave={handleToggleSave}
            onToggleQueue={handleToggleQueue}
            onClearRecentQueries={() => setLibrary((prev) => ({...prev, recentQueries: []}))}
          />
        )}

        {activeVideo && (view === 'watch' || (isAudioMiniActive && isIframeMounted)) && (
          <WatchView
            video={activeVideo}
            isIframeMounted={isIframeMounted}
            isMinimized={view !== 'watch'}
            settings={library.settings}
            isSaved={savedIds.has(activeVideo.id)}
            savedIds={savedIds}
            queue={queue}
            collections={library.collections}
            sleepLabel={sleepLabel}
            sleepEndOfVideo={sleepEndOfVideo}
            onBack={() => navigate(previousView, isIframeMounted)}
            onMinimizeToAudioBar={() => {
              setIsAudioMiniActive(true);
              navigate(previousView, true);
              notify('Playing in Audio Bar — browse freely.');
            }}
            onMountPlayer={() => {
              setIsAudioMiniActive(false);
              setIsIframeMounted(true);
            }}
            onUnloadPlayer={() => unloadActivePlayer('Player unloaded — RAM freed.')}
            onPlayVideo={(v) => openVideo(v, false)}
            onPlayNextInQueue={handlePlayNextInQueue}
            onToggleSave={handleToggleSave}
            onToggleQueue={handleToggleQueue}
            onClearQueue={() => {
              setQueue([]);
              notify('Queue cleared.');
            }}
            onAddToCollection={handleAddToCollection}
            onCreateCollectionWithVideo={(name, v) => handleCreateCollection(name, v)}
            onUpdateSettings={handleUpdateSettings}
            onOpenSignInModal={() => setIsSignInModalOpen(true)}
            onSetSleepMinutes={(minutes) => {
              if (minutes === null) {
                cancelSleepTimer();
                notify('Sleep timer off.');
              } else {
                setSleepEndOfVideo(false);
                setSleepEndAtMs(Date.now() + minutes * 60_000);
                notify(`Sleep timer set for ${minutes}m.`);
              }
            }}
            onSetSleepEndOfVideo={() => {
              setSleepEndAtMs(null);
              setSleepRemainingSec(null);
              setSleepEndOfVideo(true);
              notify('Will unload when this video ends.');
            }}
            onSleepEndOfVideoTriggered={() => {
              cancelSleepTimer();
              unloadActivePlayer('Sleep timer finished — player unloaded.');
            }}
            onSaveResumePosition={handleSaveResumePosition}
            onStartOverFromZero={handleStartOverFromZero}
            onPlaybackProgress={handlePlaybackProgress}
            onRegisterMiniPlayToggle={registerMiniPlayToggle}
            onAudioOnlyChange={setIsAudioOnlyActive}
            onNotify={notify}
          />
        )}

        {view === 'library' && (
          <LibraryView
            saved={library.saved}
            history={library.history}
            collections={library.collections}
            settings={library.settings}
            queuedIds={queuedIds}
            onPlay={(video) => openVideo(video, false)}
            onToggleSave={handleToggleSave}
            onToggleQueue={handleToggleQueue}
            onRemoveSavedItem={(id) => {
              setLibrary((prev) => ({...prev, saved: prev.saved.filter((v) => v.id !== id)}));
              notify('Removed from Saved.');
            }}
            onClearSaved={() => {
              setLibrary((prev) => ({...prev, saved: []}));
              notify('All saved videos cleared.');
            }}
            onRemoveHistoryItem={(id) => {
              setLibrary((prev) => ({...prev, history: prev.history.filter((h) => h.id !== id)}));
              notify('Removed from History.');
            }}
            onClearHistory={() => {
              setLibrary((prev) => ({...prev, history: []}));
              notify('History cleared.');
            }}
            onCreateCollection={(name) => handleCreateCollection(name)}
            onRenameCollection={handleRenameCollection}
            onImportYouTubePlaylist={(playlistId, customName) =>
              handleImportPlaylist(playlistId, {openAfterImport: false, customName})
            }
            onAddToCollection={handleAddToCollection}
            onAddVideoUrlToCollection={handleAddVideoUrlToCollection}
            onPlayCollection={handlePlayCollection}
            onQueueCollection={handleQueueCollection}
            onDeleteCollection={handleDeleteCollection}
            onClearCollection={(collectionId) => {
              setLibrary((prev) => ({
                ...prev,
                collections: prev.collections.map((col) =>
                  col.id === collectionId ? {...col, videoIds: []} : col
                ),
              }));
              notify('All videos cleared from playlist.');
            }}
            onRemoveFromCollection={handleRemoveFromCollection}
            onExportJson={handleExportJson}
            onImportJson={handleImportJson}
          />
        )}

        {view === 'efficiency' && (
          <EfficiencyView
            settings={library.settings}
            savedCount={library.saved.length}
            historyCount={library.history.length}
            onUpdateSettings={handleUpdateSettings}
            onToggleDataSaverPreset={handleToggleDataSaverPreset}
            onOpenSignInModal={() => setIsSignInModalOpen(true)}
            onSwitchGuestMode={handleSwitchGuestMode}
            onResetAllData={handleResetAllData}
          />
        )}
      </main>

      {/* Docked Persistent Audio Mini-Bar (when minimized via Audio Bar) */}
      {showMiniBar && activeVideo && (
        <div
          className="fixed bottom-14 left-0 right-0 z-30 border-t border-[#27272a] bg-[#121215] px-3 py-2 lg:bottom-0 lg:px-6"
          role="region"
          aria-label="Audio mini player"
        >
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => navigate('watch', true)}
              className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-[#ef4444]"
            >
              <p className="truncate text-xs font-semibold text-[#fafafa]">{activeVideo.title}</p>
              <p className="truncate font-mono text-[11px] tabular-nums text-[#a1a1aa]">
                {miniProgress.isPlaying ? 'Audio playing' : 'Paused'}
                {miniProgress.seconds > 0 ? ` · ${formatSeconds(miniProgress.seconds)}` : ''}
                {sleepLabel !== 'Off' ? ` · Sleep ${sleepLabel}` : ''}
              </p>
            </button>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => miniPlayToggleRef.current?.()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#18181b] px-3 text-xs font-semibold text-[#fafafa] hover:border-[#3f3f46] whitespace-nowrap"
              >
                {miniProgress.isPlaying ? (
                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                )}
                <span>{miniProgress.isPlaying ? 'Pause' : 'Play'}</span>
              </button>

              {queue.length > 0 && (
                <button
                  type="button"
                  onClick={handlePlayNextInQueue}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#27272a] bg-[#18181b] px-2.5 text-xs font-medium text-[#fafafa] hover:border-[#3f3f46] whitespace-nowrap"
                >
                  <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Next</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (activeVideo && miniProgress.seconds >= 5) {
                    handleSaveResumePosition(activeVideo.id, miniProgress.seconds, true);
                  }
                  unloadActivePlayer('Audio unloaded — RAM freed.');
                }}
                aria-label="Unload audio player"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-[#27272a] bg-[#18181b] text-[#fecaca] hover:border-[#7f1d1d]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fixed Mobile Bottom Tab Bar */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#27272a] bg-[#09090b] pb-safe lg:hidden"
        aria-label="Mobile navigation"
      >
        <div className="grid h-14 grid-cols-4 items-center">
          <button
            type="button"
            onClick={goHome}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 ${
              view === 'home' || view === 'watch' ? 'text-[#ef4444]' : 'text-[#a1a1aa]'
            }`}
          >
            <Home className="h-5 w-5" aria-hidden="true" />
            <span className="text-[11px] font-medium whitespace-nowrap">Home</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('library')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 ${
              view === 'library' ? 'text-[#ef4444]' : 'text-[#a1a1aa]'
            }`}
          >
            <Bookmark className="h-5 w-5" aria-hidden="true" />
            <span className="text-[11px] font-medium whitespace-nowrap">Library</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('efficiency')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 ${
              view === 'efficiency' ? 'text-[#ef4444]' : 'text-[#a1a1aa]'
            }`}
          >
            <Gauge className="h-5 w-5" aria-hidden="true" />
            <span className="text-[11px] font-medium whitespace-nowrap">Efficiency</span>
          </button>

          <button
            type="button"
            onClick={handlePasteQuickAction}
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[#a1a1aa] active:text-[#fafafa]"
          >
            <ClipboardPaste className="h-5 w-5" aria-hidden="true" />
            <span className="text-[11px] font-medium whitespace-nowrap">Paste</span>
          </button>
        </div>
      </nav>

      <YouTubeSignInModal
        isOpen={isSignInModalOpen}
        youtubeSignedIn={library.settings.youtubeSignedIn}
        useStandardEmbed={library.settings.useStandardEmbed}
        onClose={() => setIsSignInModalOpen(false)}
        onConfirmSignedIn={handleConfirmSignedIn}
        onSwitchGuestMode={handleSwitchGuestMode}
      />

      {pendingLinkChoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="link-choice-title"
          onClick={() => setPendingLinkChoice(null)}
        >
          <div
            className="w-full max-w-sm space-y-4 rounded-2xl border border-[#27272a] bg-[#121215] p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="link-choice-title" className="text-base font-semibold text-[#fafafa]">
                  YouTube link detected
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#a1a1aa]">
                  This link includes both a video and a playlist.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingLinkChoice(null)}
                className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg text-[#a1a1aa] hover:text-[#fafafa]"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => {
                  const choice = pendingLinkChoice;
                  setPendingLinkChoice(null);
                  void handleImportPlaylist(choice.playlistId);
                }}
                className="min-h-[42px] flex-1 rounded-xl bg-[#ef4444] px-4 text-xs font-semibold text-[#fafafa] transition-colors hover:bg-[#dc2626]"
              >
                Import Playlist
              </button>
              <button
                type="button"
                onClick={() => {
                  const choice = pendingLinkChoice;
                  setPendingLinkChoice(null);
                  void handleOpenUrl(choice.videoId);
                }}
                className="min-h-[42px] flex-1 rounded-xl border border-[#27272a] bg-[#18181b] px-4 text-xs font-semibold text-[#fafafa] transition-colors hover:border-[#3f3f46]"
              >
                Open Video
              </button>
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />

      {toast && (
        <div
          role="status"
          className={`fixed left-1/2 z-40 -translate-x-1/2 rounded-lg border border-[#27272a] bg-[#18181b] px-4 py-2 text-xs font-medium text-[#fafafa] whitespace-nowrap ${
            showMiniBar ? 'bottom-32 lg:bottom-16' : 'bottom-16 lg:bottom-6'
          }`}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
