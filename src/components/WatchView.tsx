import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  ExternalLink,
  FolderPlus,
  ListPlus,
  Moon,
  Play,
  Power,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import type {Collection, EfficiencySettings, VideoItem} from '../types';
import {getFacadePosterUrl} from '../utils/youtube';
import {VideoCard} from './VideoCard';

interface WatchViewProps {
  video: VideoItem;
  isIframeMounted: boolean;
  settings: EfficiencySettings;
  isSaved: boolean;
  savedIds: Set<string>;
  queue: VideoItem[];
  collections: Collection[];
  onBack: () => void;
  onMountPlayer: () => void;
  onUnloadPlayer: () => void;
  onPlayVideo: (video: VideoItem) => void;
  onToggleSave: (video: VideoItem) => void;
  onToggleQueue: (video: VideoItem) => void;
  onClearQueue: () => void;
  onAddToCollection: (collectionId: string, video: VideoItem) => void;
  onCreateCollectionWithVideo: (name: string, video: VideoItem) => void;
  onNotify: (msg: string) => void;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

export function WatchView({
  video,
  isIframeMounted,
  settings,
  isSaved,
  savedIds,
  queue,
  collections,
  onBack,
  onMountPlayer,
  onUnloadPlayer,
  onPlayVideo,
  onToggleSave,
  onToggleQueue,
  onClearQueue,
  onAddToCollection,
  onCreateCollectionWithVideo,
  onNotify,
}: WatchViewProps) {
  const [posterFailed, setPosterFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isDimmed, setIsDimmed] = useState(false);
  const [showCollections, setShowCollections] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  // In-app rotation independent of phone auto-rotate setting.
  const [rotationMode, setRotationMode] = useState<'none' | 'landscape' | 'reverse'>('none');
  const [isPortraitViewport, setIsPortraitViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  const queuedIds = new Set(queue.map((q) => q.id));
  const isCurrentQueued = queuedIds.has(video.id);
  const posterUrl = getFacadePosterUrl(video.id, settings.thumbnailMode);

  useEffect(() => {
    setPosterFailed(false);
    setShowCollections(false);
    setIsDimmed(false);
    setRotationMode('none');
  }, [video.id]);

  useEffect(() => {
    if (!isIframeMounted) {
      setRotationMode('none');
    }
  }, [isIframeMounted]);

  useEffect(() => {
    const updateViewport = () => {
      setIsPortraitViewport(window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
    };
  }, []);

  // Attempt native screen orientation lock when supported, while CSS rotation handles everything else.
  useEffect(() => {
    const orientationApi = screen.orientation as ScreenOrientation & {
      lock?: (orientation: 'landscape-primary' | 'landscape-secondary' | 'portrait') => Promise<void>;
      unlock?: () => void;
    };

    if (rotationMode === 'none') {
      orientationApi?.unlock?.();
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRotationMode('none');
      }
    };
    document.addEventListener('keydown', onKeyDown);

    const target = rotationMode === 'landscape' ? 'landscape-primary' : 'landscape-secondary';
    document.documentElement
      .requestFullscreen?.()
      .then(() => orientationApi?.lock?.(target))
      .catch(() => {
        // Fallback: CSS 90° rotation rotates video inside the app without phone permissions.
      });

    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [rotationMode]);

  // Manage optional Screen Wake Lock while Dim overlay is active.
  useEffect(() => {
    let cancelled = false;
    const acquireWakeLock = async () => {
      if (!isDimmed) {
        if (wakeLockRef.current) {
          await wakeLockRef.current.release().catch(() => {});
          wakeLockRef.current = null;
        }
        return;
      }
      const nav = navigator as Navigator & {
        wakeLock?: {request: (type: 'screen') => Promise<WakeLockSentinelLike>};
      };
      if (nav.wakeLock) {
        try {
          const lock = await nav.wakeLock.request('screen');
          if (cancelled) {
            await lock.release().catch(() => {});
          } else {
            wakeLockRef.current = lock;
          }
        } catch {
          // Wake Lock unsupported or denied; blackout overlay still functions cleanly.
        }
      }
    };
    acquireWakeLock();
    return () => {
      cancelled = true;
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [isDimmed]);

  const handleCopyLink = async () => {
    const url = `https://www.youtube.com/watch?v=${video.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      onNotify('YouTube link copied.');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify('Copy failed — use the Open on YouTube link.');
    }
  };

  const handleCreateFolder = () => {
    const name = newFolderName.trim();
    if (!name) return;
    onCreateCollectionWithVideo(name, video);
    setNewFolderName('');
    setShowCollections(false);
  };

  const embedHost = settings.useStandardEmbed ? 'www.youtube.com' : 'www.youtube-nocookie.com';
  const embedUrl = `https://${embedHost}/embed/${video.id}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#27272a] bg-[#121215] px-3.5 text-sm font-medium text-[#fafafa] transition-colors hover:border-[#3f3f46] whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back</span>
        </button>

        <span className="font-mono text-xs tabular-nums text-[#a1a1aa]">
          {isIframeMounted ? 'Player mounted · 1 iframe' : 'Facade active · 0 iframes'}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <div className="space-y-4 lg:col-span-8">
          <div
            className={
              isIframeMounted && rotationMode !== 'none'
                ? 'fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-[#000000]'
                : 'relative aspect-video w-full overflow-hidden rounded-xl border border-[#27272a] bg-[#000000]'
            }
          >
            {isIframeMounted ? (
              <>
                <div
                  className={
                    rotationMode !== 'none' && isPortraitViewport
                      ? `shrink-0 ${
                          rotationMode === 'landscape' ? 'rotate-90' : '-rotate-90'
                        } h-[100vw] w-[100dvh]`
                      : 'h-full w-full'
                  }
                >
                  <iframe
                    key={video.id}
                    src={embedUrl}
                    title={video.title}
                    className="h-full w-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                </div>

                {rotationMode !== 'none' && (
                  <div className="fixed right-3 top-3 z-50 flex items-center gap-2 pt-safe">
                    <button
                      type="button"
                      onClick={() =>
                        setRotationMode((m) => (m === 'landscape' ? 'reverse' : 'landscape'))
                      }
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#121215]/90 px-3 text-xs font-medium text-[#fafafa] hover:border-[#3f3f46] whitespace-nowrap"
                    >
                      <RotateCw className="h-3.5 w-3.5 text-[#a1a1aa]" aria-hidden="true" />
                      <span>Flip 180°</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRotationMode('none')}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#121215]/90 px-3 text-xs font-semibold text-[#fafafa] hover:border-[#ef4444] whitespace-nowrap"
                    >
                      <X className="h-3.5 w-3.5 text-[#ef4444]" aria-hidden="true" />
                      <span>Portrait</span>
                    </button>
                  </div>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={onMountPlayer}
                className="group relative flex h-full w-full items-center justify-center overflow-hidden bg-[#121215] text-left focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#ef4444]"
                aria-label={`Load and play ${video.title}`}
              >
                {posterUrl && !posterFailed && (
                  <img
                    src={posterUrl}
                    alt={video.title}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setPosterFailed(true)}
                    className="h-full w-full object-cover opacity-75 transition-opacity group-hover:opacity-90"
                  />
                )}
                <div
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/20"
                  aria-hidden="true"
                />
                <div className="relative z-10 flex flex-col items-center gap-3 px-4 text-center">
                  <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#ef4444] text-[#fafafa] transition-transform group-hover:scale-105">
                    <Play className="ml-0.5 h-7 w-7 fill-current" aria-hidden="true" />
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-[#fafafa]">Tap to load player</p>
                    <p className="text-xs text-[#d4d4d8]">
                      Click-to-load keeps RAM near zero until playback starts
                    </p>
                  </div>
                </div>
              </button>
            )}
          </div>

          <div className="space-y-2 border-b border-[#27272a] pb-4">
            <h1 className="text-lg font-semibold leading-snug text-[#fafafa] sm:text-xl">
              {video.title}
            </h1>
            <p className="text-xs text-[#a1a1aa]">
              <span className="font-medium text-[#d4d4d8]">{video.channel}</span>
              {video.duration && (
                <>
                  <span className="mx-1.5 text-[#52525b]" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">{video.duration}</span>
                </>
              )}
              {video.views && (
                <>
                  <span className="mx-1.5 text-[#52525b]" aria-hidden="true">
                    ·
                  </span>
                  <span className="tabular-nums">{video.views}</span>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isIframeMounted && (
              <button
                type="button"
                onClick={onUnloadPlayer}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#7f1d1d] bg-[#181012] px-3.5 text-xs font-semibold text-[#fecaca] transition-colors hover:bg-[#241416] whitespace-nowrap shrink-0"
              >
                <Power className="h-4 w-4" aria-hidden="true" />
                <span>Unload Player</span>
              </button>
            )}

            {isIframeMounted && (
              <button
                type="button"
                onClick={() => setRotationMode('landscape')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#27272a] bg-[#121215] px-3.5 text-xs font-medium text-[#fafafa] transition-colors hover:border-[#3f3f46] whitespace-nowrap shrink-0"
              >
                <RotateCw className="h-4 w-4 text-[#a1a1aa]" aria-hidden="true" />
                <span>Rotate</span>
              </button>
            )}

            {isIframeMounted && (
              <button
                type="button"
                onClick={() => setIsDimmed(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#27272a] bg-[#121215] px-3.5 text-xs font-medium text-[#fafafa] transition-colors hover:border-[#3f3f46] whitespace-nowrap shrink-0"
              >
                <Moon className="h-4 w-4 text-[#a1a1aa]" aria-hidden="true" />
                <span>Dim Screen</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleSave(video)}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isSaved
                  ? 'border-[#ef4444] bg-[#ef4444]/10 text-[#fafafa]'
                  : 'border-[#27272a] bg-[#121215] text-[#fafafa] hover:border-[#3f3f46]'
              }`}
            >
              {isSaved ? (
                <BookmarkCheck className="h-4 w-4 text-[#ef4444]" aria-hidden="true" />
              ) : (
                <Bookmark className="h-4 w-4 text-[#a1a1aa]" aria-hidden="true" />
              )}
              <span>{isSaved ? 'Saved' : 'Save'}</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleQueue(video)}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isCurrentQueued
                  ? 'border-[#ef4444] bg-[#ef4444]/10 text-[#fafafa]'
                  : 'border-[#27272a] bg-[#121215] text-[#fafafa] hover:border-[#3f3f46]'
              }`}
            >
              <ListPlus className="h-4 w-4 text-[#a1a1aa]" aria-hidden="true" />
              <span>{isCurrentQueued ? 'Queued' : 'Queue'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCollections((s) => !s)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#27272a] bg-[#121215] px-3.5 text-xs font-medium text-[#fafafa] transition-colors hover:border-[#3f3f46] whitespace-nowrap shrink-0"
            >
              <FolderPlus className="h-4 w-4 text-[#a1a1aa]" aria-hidden="true" />
              <span>Folder</span>
            </button>

            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#27272a] bg-[#121215] px-3.5 text-xs font-medium text-[#fafafa] transition-colors hover:border-[#3f3f46] whitespace-nowrap shrink-0"
            >
              {copied ? (
                <Check className="h-4 w-4 text-[#ef4444]" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4 text-[#a1a1aa]" aria-hidden="true" />
              )}
              <span>{copied ? 'Copied' : 'Copy Link'}</span>
            </button>

            <a
              href={`https://www.youtube.com/watch?v=${video.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#27272a] bg-[#121215] px-3.5 text-xs font-medium text-[#fafafa] transition-colors hover:border-[#3f3f46] whitespace-nowrap shrink-0"
            >
              <ExternalLink className="h-4 w-4 text-[#a1a1aa]" aria-hidden="true" />
              <span>YouTube</span>
            </a>
          </div>

          {showCollections && (
            <div className="rounded-xl border border-[#27272a] bg-[#121215] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#fafafa]">Add to local collection</p>
                <button
                  type="button"
                  onClick={() => setShowCollections(false)}
                  className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded text-[#a1a1aa] hover:text-[#fafafa]"
                  aria-label="Close folders panel"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {collections.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {collections.map((col) => {
                    const alreadyIn = col.videoIds.includes(video.id);
                    return (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => {
                          onAddToCollection(col.id, video);
                          setShowCollections(false);
                        }}
                        className={`min-h-[38px] rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          alreadyIn
                            ? 'border-[#ef4444] bg-[#ef4444]/10 text-[#fafafa]'
                            : 'border-[#27272a] bg-[#18181b] text-[#d4d4d8] hover:border-[#3f3f46]'
                        }`}
                      >
                        {alreadyIn ? `In ${col.name}` : col.name}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleCreateFolder()}
                  placeholder="New folder name (e.g. Study)"
                  className="min-h-[40px] flex-1 rounded-lg border border-[#27272a] bg-[#09090b] px-3 text-xs text-[#fafafa] placeholder:text-[#71717a] focus:border-[#ef4444] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleCreateFolder}
                  disabled={!newFolderName.trim()}
                  className="min-h-[40px] rounded-lg bg-[#ef4444] px-3.5 text-xs font-semibold text-[#fafafa] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  Create
                </button>
              </div>
            </div>
          )}

          <p className="text-xs leading-relaxed text-[#71717a]">
            Tip: Inside the player gear icon, pick <span className="text-[#a1a1aa]">480p</span> or{' '}
            <span className="text-[#a1a1aa]">360p</span> to cut streaming data by up to 80% compared to 1080p.
            {settings.autoUnloadOnHide && ' Auto-unload frees the iframe when you leave this tab or lock your phone.'}{' '}
            On a VPN and seeing a bot check?{' '}
            <a
              href="https://accounts.google.com/ServiceLogin?service=youtube"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#a1a1aa] underline underline-offset-2 hover:text-[#fafafa]"
            >
              Sign in on YouTube
            </a>{' '}
            and enable Standard YouTube Embed in Efficiency.
          </p>
        </div>

        <aside className="rounded-xl border border-[#27272a] bg-[#121215] p-4 lg:col-span-4">
          <div className="flex items-center justify-between gap-2 border-b border-[#27272a] pb-3">
            <h2 className="text-sm font-semibold text-[#fafafa]">
              Queue
              <span className="ml-2 font-mono text-xs font-normal tabular-nums text-[#a1a1aa]">
                {queue.length}
              </span>
            </h2>
            {queue.length > 0 && (
              <button
                type="button"
                onClick={onClearQueue}
                className="inline-flex min-h-[32px] items-center gap-1 px-2 text-xs text-[#a1a1aa] hover:text-[#ef4444] whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
          </div>

          {queue.length === 0 ? (
            <p className="py-8 text-center text-xs leading-relaxed text-[#71717a]">
              Queue is empty. Tap the queue button on any video to line up your next watch.
            </p>
          ) : (
            <div className="mt-1 divide-y divide-[#27272a]">
              {queue.map((item) => (
                <VideoCard
                  key={item.id}
                  video={item}
                  thumbnailMode={settings.thumbnailMode}
                  isSaved={savedIds.has(item.id)}
                  isQueued={true}
                  compact
                  onPlay={onPlayVideo}
                  onToggleSave={onToggleSave}
                  onToggleQueue={onToggleQueue}
                />
              ))}
            </div>
          )}
        </aside>
      </div>

      {isDimmed && (
        <button
          type="button"
          onClick={() => setIsDimmed(false)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#000000] p-6 text-center"
          aria-label="Tap anywhere to exit dim screen mode"
        >
          <p className="text-sm font-medium text-[#3f3f46]">Screen dimmed · Tap anywhere to return</p>
          <p className="mt-1 max-w-xs text-xs text-[#27272a]">
            On LCD phones like Poco M2 Pro, also lower system brightness for maximum battery saving.
          </p>
        </button>
      )}
    </div>
  );
}
