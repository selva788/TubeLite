import {Bookmark, ClipboardPaste, Gauge, Home} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {EfficiencyView} from './components/EfficiencyView';
import {HomeView} from './components/HomeView';
import {LibraryView} from './components/LibraryView';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PWAInstallButton} from './components/PWAInstallButton';
import {WatchView} from './components/WatchView';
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
import {parseYouTubeVideoId} from './utils/youtube';

export default function App() {
  const [library, setLibrary] = useState<StoredLibrary>(() => loadLibrary());
  const [view, setView] = useState<AppView>('home');
  const [previousView, setPreviousView] = useState<AppView>('home');

  const [results, setResults] = useState<VideoItem[]>([]);
  const [lastQuery, setLastQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [focusInputSignal, setFocusInputSignal] = useState(0);

  // Ephemeral player state: iframe is strictly unmounted by default.
  const [activeVideo, setActiveVideo] = useState<VideoItem | null>(null);
  const [isIframeMounted, setIsIframeMounted] = useState(false);
  const [queue, setQueue] = useState<VideoItem[]>([]);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const searchSeqRef = useRef(0);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2200);
  }, []);

  useEffect(() => {
    persistLibrary(library);
  }, [library]);

  // Free active video iframe memory when the app goes to background or screen locks.
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden' && library.settings.autoUnloadOnHide) {
        setIsIframeMounted(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [library.settings.autoUnloadOnHide]);

  const savedIds = useMemo(() => new Set(library.saved.map((v) => v.id)), [library.saved]);
  const queuedIds = useMemo(() => new Set(queue.map((v) => v.id)), [queue]);

  const navigate = useCallback(
    (next: AppView) => {
      if (next !== 'watch') {
        setIsIframeMounted(false);
      }
      if (next !== view) {
        setPreviousView(view === 'watch' ? previousView : view);
        setView(next);
        window.scrollTo({top: 0, behavior: 'auto'});
      }
    },
    [view, previousView]
  );

  const goHome = useCallback(() => {
    searchSeqRef.current += 1;
    setResults([]);
    setLastQuery('');
    setSearchError(null);
    setIsSearching(false);
    setIsIframeMounted(false);
    setView('home');
    window.scrollTo({top: 0, behavior: 'auto'});
  }, []);

  const openVideo = useCallback(
    (video: VideoItem, mountImmediately = false) => {
      if (view !== 'watch') {
        setPreviousView(view);
      }
      setActiveVideo(video);
      setIsIframeMounted(mountImmediately);
      setView('watch');
      setLibrary((prev) => ({
        ...prev,
        history: recordHistoryItem(prev.history, video),
      }));
      window.scrollTo({top: 0, behavior: 'auto'});
    },
    [view]
  );

  const handleSearch = useCallback(
    async (rawQuery: string) => {
      const query = rawQuery.trim();
      if (!query) return;

      const requestSeq = ++searchSeqRef.current;
      setIsSearching(true);
      setSearchError(null);
      setLastQuery(query);
      setView('home');
      setIsIframeMounted(false);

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
    [library.settings.resultCap]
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

  const handlePasteQuickAction = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      const id = parseYouTubeVideoId(text || '');
      if (id) {
        await handleOpenUrl(id);
        return;
      }
    } catch {
      // Clipboard blocked; fall through to focusing the search/paste input.
    }
    navigate('home');
    setFocusInputSignal((n) => n + 1);
  }, [handleOpenUrl, navigate]);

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
    (name: string, initialVideo?: VideoItem) => {
      const id = `col_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const newCol: Collection = {
        id,
        name,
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
      notify(initialVideo ? `Added to "${name}".` : `Folder "${name}" created.`);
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
      notify('Folder updated.');
    },
    [notify]
  );

  const handleDeleteCollection = useCallback(
    (collectionId: string) => {
      setLibrary((prev) => ({
        ...prev,
        collections: prev.collections.filter((c) => c.id !== collectionId),
      }));
      notify('Folder deleted.');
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
      notify('Removed from folder.');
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
    setIsIframeMounted(false);
    setActiveVideo(null);
    setQueue([]);
    setResults([]);
    setLastQuery('');
    setLibrary({...clearAllStoredData(), settings: DEFAULT_SETTINGS});
    notify('All local data cleared.');
  }, [notify]);

  return (
    <div className="min-h-screen bg-[#09090b] text-[#fafafa]">
      {/* Compact single-row header: 48px mobile / 56px desktop, zero blur */}
      <header className="sticky top-0 z-30 border-b border-[#27272a] bg-[#09090b] pt-safe">
        <div className="mx-auto flex h-12 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:h-14">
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

          <div className="flex items-center shrink-0">
            <PWAInstallButton variant="header" />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pb-24 pt-6 sm:px-6 lg:pb-14 lg:pt-8">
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
            onOpenUrl={handleOpenUrl}
            onPlay={(video) => openVideo(video, false)}
            onToggleSave={handleToggleSave}
            onToggleQueue={handleToggleQueue}
            onClearRecentQueries={() => setLibrary((prev) => ({...prev, recentQueries: []}))}
          />
        )}

        {view === 'watch' && activeVideo && (
          <WatchView
            video={activeVideo}
            isIframeMounted={isIframeMounted}
            settings={library.settings}
            isSaved={savedIds.has(activeVideo.id)}
            savedIds={savedIds}
            queue={queue}
            collections={library.collections}
            onBack={() => navigate(previousView)}
            onMountPlayer={() => setIsIframeMounted(true)}
            onUnloadPlayer={() => {
              setIsIframeMounted(false);
              notify('Player unloaded — RAM freed.');
            }}
            onPlayVideo={(v) => openVideo(v, false)}
            onToggleSave={handleToggleSave}
            onToggleQueue={handleToggleQueue}
            onClearQueue={() => {
              setQueue([]);
              notify('Queue cleared.');
            }}
            onAddToCollection={handleAddToCollection}
            onCreateCollectionWithVideo={(name, v) => handleCreateCollection(name, v)}
            onUpdateSettings={handleUpdateSettings}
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
            onDeleteCollection={handleDeleteCollection}
            onClearCollection={(collectionId) => {
              setLibrary((prev) => ({
                ...prev,
                collections: prev.collections.map((col) =>
                  col.id === collectionId ? {...col, videoIds: []} : col
                ),
              }));
              notify('All videos cleared from folder.');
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
            onResetAllData={handleResetAllData}
          />
        )}
      </main>

      {/* Fixed Mobile Bottom Tab Bar: 56px + 48px header = 104px (under 15% cap) */}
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

      <OfflineIndicator />

      {toast && (
        <div
          role="status"
          className="fixed bottom-16 left-1/2 z-40 -translate-x-1/2 rounded-lg border border-[#27272a] bg-[#18181b] px-4 py-2 text-xs font-medium text-[#fafafa] lg:bottom-6 whitespace-nowrap"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
