import {ArrowRight, ClipboardPaste, Link2, ListVideo, RotateCcw, Search, X} from 'lucide-react';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import type {EfficiencySettings, VideoItem} from '../types';
import {parseYouTubePlaylistId, parseYouTubeVideoId} from '../utils/youtube';
import {VideoCard} from './VideoCard';

interface HomeViewProps {
  settings: EfficiencySettings;
  savedIds: Set<string>;
  queuedIds: Set<string>;
  recentHistory: VideoItem[];
  recentQueries: string[];
  results: VideoItem[];
  lastQuery: string;
  isLoading: boolean;
  error: string | null;
  focusInputSignal: number;
  onSearch: (query: string) => void;
  onOpenLink: (videoId: string | null, playlistId: string | null) => void;
  onPlay: (video: VideoItem) => void;
  onToggleSave: (video: VideoItem) => void;
  onToggleQueue: (video: VideoItem) => void;
  onClearRecentQueries: () => void;
}

export function HomeView({
  settings,
  savedIds,
  queuedIds,
  recentHistory,
  recentQueries,
  results,
  lastQuery,
  isLoading,
  error,
  focusInputSignal,
  onSearch,
  onOpenLink,
  onPlay,
  onToggleSave,
  onToggleQueue,
  onClearRecentQueries,
}: HomeViewProps) {
  const [inputValue, setInputValue] = useState(lastQuery);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusInputSignal > 0) {
      inputRef.current?.focus();
    }
  }, [focusInputSignal]);

  useEffect(() => {
    if (!lastQuery) {
      setInputValue('');
    }
  }, [lastQuery]);

  const detectedId = parseYouTubeVideoId(inputValue);
  const detectedPlaylistId = parseYouTubePlaylistId(inputValue);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    if (detectedId || detectedPlaylistId) {
      onOpenLink(detectedId, detectedPlaylistId);
      return;
    }
    onSearch(trimmed);
  };

  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) return;
      const clean = text.trim();
      setInputValue(clean);
      const id = parseYouTubeVideoId(clean);
      const playlistId = parseYouTubePlaylistId(clean);
      if (id || playlistId) {
        onOpenLink(id, playlistId);
      } else {
        inputRef.current?.focus();
      }
    } catch {
      inputRef.current?.focus();
    }
  };

  const visibleResults = results.slice(0, settings.resultCap);

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-[#fafafa] sm:text-3xl">
            Watch light. Load only what you tap.
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[#a1a1aa]">
            Search YouTube without Shorts or autoplay, or paste any video link to open it in a single low-RAM player.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#a1a1aa]">
              {detectedPlaylistId && !detectedId ? (
                <ListVideo className="h-4 w-4 text-[#ef4444]" />
              ) : detectedId ? (
                <Link2 className="h-4 w-4 text-[#ef4444]" />
              ) : (
                <Search className="h-4 w-4" />
              )}
            </span>
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Search videos or paste YouTube video / playlist URL..."
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className="min-h-[48px] w-full rounded-xl border border-[#27272a] bg-[#121215] pl-10 pr-11 text-sm text-[#fafafa] placeholder:text-[#71717a] focus:border-[#ef4444] focus:outline-none"
            />
            {inputValue && (
              <button
                type="button"
                onClick={() => {
                  setInputValue('');
                  inputRef.current?.focus();
                }}
                className="absolute right-1.5 top-1/2 flex min-h-[38px] min-w-[38px] -translate-y-1/2 items-center justify-center rounded-lg text-[#a1a1aa] hover:text-[#fafafa]"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={!inputValue.trim() || isLoading}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#ef4444] px-5 text-sm font-semibold text-[#fafafa] transition-colors hover:bg-[#dc2626] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none whitespace-nowrap shrink-0"
            >
              <span>
                {detectedId && detectedPlaylistId
                  ? 'Open Link'
                  : detectedPlaylistId
                    ? 'Import Playlist'
                    : detectedId
                      ? 'Open Video'
                      : 'Search'}
              </span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={handlePasteClipboard}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#27272a] bg-[#121215] px-4 text-sm font-medium text-[#fafafa] transition-colors hover:border-[#3f3f46] whitespace-nowrap shrink-0"
              title="Paste link from clipboard"
            >
              <ClipboardPaste className="h-4 w-4 text-[#a1a1aa]" aria-hidden="true" />
              <span>Paste</span>
            </button>
          </div>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#a1a1aa]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              Thumbnails:{' '}
              <strong className="font-medium text-[#fafafa]">
                {settings.thumbnailMode === 'off'
                  ? 'Off (Text only)'
                  : settings.thumbnailMode === 'low'
                    ? 'Low (120p)'
                    : 'Standard (360p)'}
              </strong>
            </span>
            <span className="text-[#52525b]" aria-hidden="true">
              ·
            </span>
            <span>
              Cap: <strong className="font-mono font-medium tabular-nums text-[#fafafa]">{settings.resultCap}</strong>
            </span>
            <span className="text-[#52525b]" aria-hidden="true">
              ·
            </span>
            <span>Active iframes: <strong className="font-mono font-medium tabular-nums text-[#fafafa]">0</strong></span>
          </div>
        </div>

        {recentQueries.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-[#71717a]">Recent:</span>
            {recentQueries.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => {
                  setInputValue(q);
                  onSearch(q);
                }}
                className="min-h-[34px] rounded-lg border border-[#27272a] bg-[#121215] px-3 text-xs text-[#d4d4d8] transition-colors hover:border-[#3f3f46] hover:text-[#fafafa] whitespace-nowrap shrink-0"
              >
                {q}
              </button>
            ))}
            <button
              type="button"
              onClick={onClearRecentQueries}
              className="min-h-[34px] px-2 text-xs text-[#71717a] transition-colors hover:text-[#fafafa] whitespace-nowrap shrink-0"
            >
              Clear
            </button>
          </div>
        )}
      </section>

      {isLoading && (
        <div className="rounded-xl border border-[#27272a] bg-[#121215] px-5 py-10 text-center">
          <p className="text-sm font-medium text-[#fafafa]">Fetching compact results…</p>
          <p className="mt-1 text-xs text-[#a1a1aa]">No video scripts or embeds are loaded during search.</p>
        </div>
      )}

      {!isLoading && error && (
        <div className="rounded-xl border border-[#7f1d1d] bg-[#181012] p-5">
          <p className="text-sm font-semibold text-[#fecaca]">{error}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {lastQuery && (
              <button
                type="button"
                onClick={() => onSearch(lastQuery)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#7f1d1d] bg-[#241416] px-3.5 text-xs font-semibold text-[#fecaca] hover:bg-[#31191d] whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry search</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => inputRef.current?.focus()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#121215] px-3.5 text-xs font-medium text-[#fafafa] hover:border-[#3f3f46] whitespace-nowrap shrink-0"
            >
              <span>Paste a YouTube link instead</span>
            </button>
          </div>
        </div>
      )}

      {!isLoading && !error && visibleResults.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-baseline justify-between gap-4 border-b border-[#27272a] pb-2.5">
            <h2 className="text-base font-semibold text-[#fafafa]">
              Results for &ldquo;{lastQuery}&rdquo;
            </h2>
            <span className="font-mono text-xs tabular-nums text-[#a1a1aa] whitespace-nowrap shrink-0">
              {visibleResults.length} shown
            </span>
          </div>

          <div
            className={
              settings.thumbnailMode === 'off'
                ? 'divide-y divide-[#27272a] border-t border-[#27272a]'
                : 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3'
            }
          >
            {visibleResults.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                thumbnailMode={settings.thumbnailMode}
                isSaved={savedIds.has(video.id)}
                isQueued={queuedIds.has(video.id)}
                onPlay={onPlay}
                onToggleSave={onToggleSave}
                onToggleQueue={onToggleQueue}
              />
            ))}
          </div>
        </section>
      )}

      {!isLoading && !error && visibleResults.length === 0 && lastQuery && (
        <div className="rounded-xl border border-[#27272a] bg-[#121215] px-5 py-10 text-center">
          <p className="text-sm font-semibold text-[#fafafa]">No standard videos matched &ldquo;{lastQuery}&rdquo;</p>
          <p className="mt-1 text-xs text-[#a1a1aa]">Try simpler keywords, or paste a direct YouTube URL above.</p>
        </div>
      )}

      {!isLoading && !error && visibleResults.length === 0 && !lastQuery && recentHistory.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-baseline justify-between gap-4 border-b border-[#27272a] pb-2.5">
            <h2 className="text-base font-semibold text-[#fafafa]">Jump back in</h2>
            <span className="font-mono text-xs tabular-nums text-[#a1a1aa] whitespace-nowrap shrink-0">
              {Math.min(recentHistory.length, 6)} recent
            </span>
          </div>

          <div
            className={
              settings.thumbnailMode === 'off'
                ? 'divide-y divide-[#27272a]'
                : 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3'
            }
          >
            {recentHistory.slice(0, 6).map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                thumbnailMode={settings.thumbnailMode}
                isSaved={savedIds.has(video.id)}
                isQueued={queuedIds.has(video.id)}
                onPlay={onPlay}
                onToggleSave={onToggleSave}
                onToggleQueue={onToggleQueue}
                showTimestamp
              />
            ))}
          </div>
        </section>
      )}

      {!isLoading && !error && visibleResults.length === 0 && !lastQuery && recentHistory.length === 0 && (
        <section className="rounded-xl border border-[#27272a] bg-[#121215] p-6 sm:p-8">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-[#fafafa]">Zero idle players</h2>
              <p className="text-xs leading-relaxed text-[#a1a1aa]">
                TubeLite boots with zero video iframes mounted. Nothing heavy runs until you press Play.
              </p>
            </div>
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-[#fafafa]">Low-RAM friendly</h2>
              <p className="text-xs leading-relaxed text-[#a1a1aa]">
                Flat matte surfaces, no Shorts shelves, no autoplay feeds, and capped result lists protect 4GB RAM devices.
              </p>
            </div>
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-[#fafafa]">Paste any video or playlist</h2>
              <p className="text-xs leading-relaxed text-[#a1a1aa]">
                Works with youtube.com, youtu.be, Shorts URLs, public playlists, or 11-character video IDs.
              </p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
