import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Check,
  Clock,
  Copy,
  ExternalLink,
  FolderPlus,
  Headphones,
  ListPlus,
  LogIn,
  Minimize2,
  Moon,
  Pause,
  Play,
  PlayCircle,
  Power,
  Repeat,
  RotateCcw,
  RotateCw,
  Shield,
  SkipForward,
  Trash2,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import type {Collection, EfficiencySettings, VideoItem, VideoQuality} from '../types';
import {getFacadePosterUrl} from '../utils/youtube';
import {VideoCard} from './VideoCard';

const QUALITY_OPTIONS: Array<{id: VideoQuality; label: string}> = [
  {id: 'auto', label: 'Auto'},
  {id: 'hd1080', label: '1080p'},
  {id: 'hd720', label: '720p'},
  {id: 'large', label: '480p'},
  {id: 'small', label: '240p'},
];

const QUALITY_LABELS: Record<string, string> = {
  highres: '4K+',
  hd2160: '2160p',
  hd1440: '1440p',
  hd1080: '1080p',
  hd720: '720p',
  large: '480p',
  medium: '360p',
  small: '240p',
  tiny: '144p',
  auto: 'Auto',
  default: 'Auto',
};

interface WatchViewProps {
  video: VideoItem;
  isIframeMounted: boolean;
  isMinimized?: boolean;
  settings: EfficiencySettings;
  isSaved: boolean;
  savedIds: Set<string>;
  queue: VideoItem[];
  collections: Collection[];
  sleepLabel: string;
  sleepEndOfVideo: boolean;
  onBack: () => void;
  onMinimizeToAudioBar: () => void;
  onMountPlayer: () => void;
  onUnloadPlayer: () => void;
  onPlayVideo: (video: VideoItem) => void;
  onPlayNextInQueue: () => void;
  onToggleSave: (video: VideoItem) => void;
  onToggleQueue: (video: VideoItem) => void;
  onClearQueue: () => void;
  onAddToCollection: (collectionId: string, video: VideoItem) => void;
  onCreateCollectionWithVideo: (name: string, video: VideoItem) => void;
  onUpdateSettings: (patch: Partial<EfficiencySettings>) => void;
  onOpenSignInModal: () => void;
  onSetSleepMinutes: (minutes: number | null) => void;
  onSetSleepEndOfVideo: () => void;
  onSleepEndOfVideoTriggered: () => void;
  onSaveResumePosition: (videoId: string, seconds: number, force?: boolean) => void;
  onStartOverFromZero: (videoId: string) => void;
  onPlaybackProgress?: (seconds: number, isPlaying: boolean) => void;
  onRegisterMiniPlayToggle?: (fn: (() => void) | null) => void;
  onAudioOnlyChange?: (enabled: boolean) => void;
  onNotify: (msg: string) => void;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

export function WatchView({
  video,
  isIframeMounted,
  isMinimized = false,
  settings,
  isSaved,
  savedIds,
  queue,
  collections,
  sleepLabel,
  sleepEndOfVideo,
  onBack,
  onMinimizeToAudioBar,
  onMountPlayer,
  onUnloadPlayer,
  onPlayVideo,
  onPlayNextInQueue,
  onToggleSave,
  onToggleQueue,
  onClearQueue,
  onAddToCollection,
  onCreateCollectionWithVideo,
  onUpdateSettings,
  onOpenSignInModal,
  onSetSleepMinutes,
  onSetSleepEndOfVideo,
  onSleepEndOfVideoTriggered,
  onSaveResumePosition,
  onStartOverFromZero,
  onPlaybackProgress,
  onRegisterMiniPlayToggle,
  onAudioOnlyChange,
  onNotify,
}: WatchViewProps) {
  const resumeSec = Math.max(0, Math.floor(video.resumeSeconds ?? 0));
  const [posterFailed, setPosterFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isDimmed, setIsDimmed] = useState(false);
  const [audioOnly, setAudioOnly] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [currentSeconds, setCurrentSeconds] = useState(resumeSec);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [showCollections, setShowCollections] = useState(false);
  const [showSleepModal, setShowSleepModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [actualQuality, setActualQuality] = useState<string | null>(null);
  const [availableQualities, setAvailableQualities] = useState<string[]>([]);
  const [qualityMismatchNote, setQualityMismatchNote] = useState<string | null>(null);
  const [sessionEmbedQuality, setSessionEmbedQuality] = useState<VideoQuality>(
    settings.preferredQuality
  );
  const [sessionStartSeconds, setSessionStartSeconds] = useState<number>(
    resumeSec >= 10 ? resumeSec : 0
  );
  // In-app rotation independent of phone auto-rotate setting.
  const [rotationMode, setRotationMode] = useState<'none' | 'landscape' | 'reverse'>('none');
  const [isPortraitViewport, setIsPortraitViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const connectedRef = useRef(false);
  const appliedOnceRef = useRef(false);
  const preferredQualityRef = useRef<VideoQuality>(settings.preferredQuality);
  const audioOnlyRef = useRef<boolean>(audioOnly);
  const loopEnabledRef = useRef<boolean>(loopEnabled);
  const sleepEndOfVideoRef = useRef<boolean>(sleepEndOfVideo);
  const queueLengthRef = useRef<number>(queue.length);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const currentTimeRef = useRef<number>(resumeSec);
  const actualQualityRef = useRef<string | null>(null);
  const availableQualitiesRef = useRef<string[]>([]);
  const qualityRetryTimerRef = useRef<number | null>(null);
  const qualityCheckTimerRef = useRef<number | null>(null);
  const videoIdRef = useRef<string>(video.id);
  const onSaveResumeRef = useRef(onSaveResumePosition);
  const onPlayNextRef = useRef(onPlayNextInQueue);
  const onSleepEndOfVideoTriggeredRef = useRef(onSleepEndOfVideoTriggered);
  const onPlaybackProgressRef = useRef(onPlaybackProgress);

  const currentVolume =
    typeof settings.volume === 'number' && Number.isFinite(settings.volume)
      ? Math.max(0, Math.min(100, Math.round(settings.volume)))
      : 100;
  const volumeRef = useRef<number>(currentVolume);
  const lastNonZeroVolumeRef = useRef<number>(currentVolume > 0 ? currentVolume : 100);
  volumeRef.current = currentVolume;
  if (currentVolume > 0) {
    lastNonZeroVolumeRef.current = currentVolume;
  }

  useEffect(() => {
    preferredQualityRef.current = settings.preferredQuality;
  }, [settings.preferredQuality]);

  useEffect(() => {
    audioOnlyRef.current = audioOnly;
    onAudioOnlyChange?.(audioOnly);
  }, [audioOnly, onAudioOnlyChange]);

  useEffect(() => {
    loopEnabledRef.current = loopEnabled;
  }, [loopEnabled]);

  useEffect(() => {
    sleepEndOfVideoRef.current = sleepEndOfVideo;
  }, [sleepEndOfVideo]);

  useEffect(() => {
    queueLengthRef.current = queue.length;
  }, [queue.length]);

  useEffect(() => {
    videoIdRef.current = video.id;
    onSaveResumeRef.current = onSaveResumePosition;
    onPlayNextRef.current = onPlayNextInQueue;
    onSleepEndOfVideoTriggeredRef.current = onSleepEndOfVideoTriggered;
    onPlaybackProgressRef.current = onPlaybackProgress;
  });

  useEffect(() => {
    if (!isIframeMounted) {
      setSessionEmbedQuality(settings.preferredQuality);
      setSessionStartSeconds(resumeSec >= 10 ? resumeSec : 0);
    }
  }, [isIframeMounted, settings.preferredQuality, video.id, resumeSec]);

  const clearQualityTimers = useCallback(() => {
    if (qualityRetryTimerRef.current) {
      window.clearTimeout(qualityRetryTimerRef.current);
      qualityRetryTimerRef.current = null;
    }
    if (qualityCheckTimerRef.current) {
      window.clearTimeout(qualityCheckTimerRef.current);
      qualityCheckTimerRef.current = null;
    }
  }, []);

  const queuedIds = new Set(queue.map((q) => q.id));
  const isCurrentQueued = queuedIds.has(video.id);
  const posterUrl = getFacadePosterUrl(video.id, settings.thumbnailMode);

  const sendCommand = useCallback((func: string, args: unknown[] = []) => {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({event: 'command', func, args, id: 'tl-web-yt', channel: 'widget'}),
      '*'
    );
  }, []);

  const sendListeningHandshake = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({event: 'listening', id: 'tl-web-yt', channel: 'widget'}),
      '*'
    );
  }, []);

  const applyQualityToPlayer = useCallback(
    (quality: VideoQuality, isAudioOnly: boolean) => {
      if (isAudioOnly) {
        sendCommand('setPlaybackQualityRange', ['tiny', 'tiny']);
        sendCommand('setPlaybackQuality', ['tiny']);
        return;
      }
      if (quality === 'auto') {
        sendCommand('setPlaybackQualityRange', ['small', 'highres']);
        sendCommand('setPlaybackQuality', ['default']);
      } else {
        sendCommand('setPlaybackQualityRange', [quality, quality]);
        sendCommand('setPlaybackQuality', [quality]);
      }
    },
    [sendCommand]
  );

  useEffect(() => {
    const startSec = Math.max(0, Math.floor(video.resumeSeconds ?? 0));
    setPosterFailed(false);
    setShowCollections(false);
    setShowSleepModal(false);
    setIsDimmed(false);
    setRotationMode('none');
    setCurrentSeconds(startSec);
    currentTimeRef.current = startSec;
    setIsPlaying(true);
    isPlayingRef.current = true;
    setActualQuality(null);
    actualQualityRef.current = null;
    setAvailableQualities([]);
    availableQualitiesRef.current = [];
    setQualityMismatchNote(null);
    connectedRef.current = false;
    appliedOnceRef.current = false;
    clearQualityTimers();
  }, [video.id, clearQualityTimers]);

  useEffect(() => {
    if (!isIframeMounted) {
      const startSec = Math.max(0, Math.floor(video.resumeSeconds ?? 0));
      setRotationMode('none');
      setShowSleepModal(false);
      setCurrentSeconds(startSec);
      currentTimeRef.current = startSec;
      setIsPlaying(true);
      isPlayingRef.current = true;
      setActualQuality(null);
      actualQualityRef.current = null;
      setAvailableQualities([]);
      availableQualitiesRef.current = [];
      setQualityMismatchNote(null);
      connectedRef.current = false;
      appliedOnceRef.current = false;
      clearQualityTimers();
    }
  }, [isIframeMounted, video.resumeSeconds, clearQualityTimers]);

  useEffect(() => {
    return () => clearQualityTimers();
  }, [clearQualityTimers]);

  // Listen to YouTube IFrame API events for quality control, resume saving, Audio-Only controls, and zero-reload looping.
  useEffect(() => {
    if (!isIframeMounted) return;
    connectedRef.current = false;
    appliedOnceRef.current = false;
    let tries = 0;
    let initialPlayTimer: number | null = null;
    sendListeningHandshake();
    const ping = window.setInterval(() => {
      if (connectedRef.current || tries >= 12) {
        window.clearInterval(ping);
        return;
      }
      tries += 1;
      sendListeningHandshake();
    }, 500);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== iframeRef.current?.contentWindow) return;
      try {
        const data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
        if (!data) return;
        connectedRef.current = true;

        if (data.event === 'onReady' || data.event === 'initialDelivery') {
          const v = volumeRef.current;
          if (v <= 0) {
            sendCommand('mute');
            sendCommand('setVolume', [0]);
          } else {
            sendCommand('unMute');
            sendCommand('setVolume', [v]);
          }
          applyQualityToPlayer(preferredQualityRef.current, audioOnlyRef.current);
        }

        if (data.event === 'onPlaybackQualityChange' && typeof data.info === 'string') {
          actualQualityRef.current = data.info;
          setActualQuality(data.info);
          if (data.info === preferredQualityRef.current || preferredQualityRef.current === 'auto') {
            setQualityMismatchNote(null);
          }
        }

        if (typeof data.info?.playbackQuality === 'string') {
          actualQualityRef.current = data.info.playbackQuality;
          setActualQuality(data.info.playbackQuality);
          if (
            data.info.playbackQuality === preferredQualityRef.current ||
            preferredQualityRef.current === 'auto'
          ) {
            setQualityMismatchNote(null);
          }
        }

        if (Array.isArray(data.info?.availableQualityLevels)) {
          const levels = data.info.availableQualityLevels.filter(
            (lvl: unknown): lvl is string => typeof lvl === 'string'
          );
          availableQualitiesRef.current = levels;
          setAvailableQualities(levels);
        }

        if (typeof data.info?.currentTime === 'number') {
          currentTimeRef.current = data.info.currentTime;
          const wholeSec = Math.floor(data.info.currentTime);
          setCurrentSeconds(wholeSec);
          onPlaybackProgressRef.current?.(wholeSec, isPlayingRef.current);
          if (wholeSec >= 5 && isPlayingRef.current) {
            onSaveResumeRef.current(videoIdRef.current, wholeSec, false);
          }
        }

        if (typeof data.info?.playerState === 'number') {
          if (data.info.playerState === 1) {
            isPlayingRef.current = true;
            setIsPlaying(true);
            onPlaybackProgressRef.current?.(Math.floor(currentTimeRef.current), true);
            if (!appliedOnceRef.current) {
              appliedOnceRef.current = true;
              initialPlayTimer = window.setTimeout(() => {
                applyQualityToPlayer(preferredQualityRef.current, audioOnlyRef.current);
              }, 350);
            }
          }
          if (data.info.playerState === 2) {
            isPlayingRef.current = false;
            setIsPlaying(false);
            const wholeSec = Math.floor(currentTimeRef.current);
            onPlaybackProgressRef.current?.(wholeSec, false);
            if (wholeSec >= 5) {
              onSaveResumeRef.current(videoIdRef.current, wholeSec, true);
            }
          }
          if (data.info.playerState === 0) {
            isPlayingRef.current = false;
            setIsPlaying(false);
            onPlaybackProgressRef.current?.(0, false);
            onSaveResumeRef.current(videoIdRef.current, 0, true);
            if (sleepEndOfVideoRef.current) {
              onSleepEndOfVideoTriggeredRef.current();
              return;
            }
            if (loopEnabledRef.current) {
              sendCommand('seekTo', [0, true]);
              sendCommand('playVideo');
              isPlayingRef.current = true;
              setIsPlaying(true);
              onPlaybackProgressRef.current?.(0, true);
              return;
            }
            if (queueLengthRef.current > 0) {
              onPlayNextRef.current();
            }
          }
        }
      } catch {
        // Ignore unrelated postMessage payloads.
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.clearInterval(ping);
      if (initialPlayTimer) window.clearTimeout(initialPlayTimer);
      window.removeEventListener('message', onMessage);
    };
  }, [isIframeMounted, video.id, sendListeningHandshake, sendCommand, applyQualityToPlayer]);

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
  const originParam =
    typeof window !== 'undefined' && window.location?.origin
      ? `&origin=${encodeURIComponent(window.location.origin)}`
      : '';
  const startParam = sessionStartSeconds >= 10 ? `&start=${sessionStartSeconds}` : '';
  const vqParam = sessionEmbedQuality !== 'auto' ? `&vq=${sessionEmbedQuality}` : '';
  const embedUrl = `https://${embedHost}/embed/${video.id}?autoplay=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1${originParam}${startParam}${vqParam}`;

  const handleSelectQuality = (quality: VideoQuality) => {
    clearQualityTimers();
    preferredQualityRef.current = quality;
    onUpdateSettings({preferredQuality: quality});
    setQualityMismatchNote(null);

    const label = QUALITY_OPTIONS.find((q) => q.id === quality)?.label ?? quality;

    if (!isIframeMounted) {
      onNotify(
        quality === 'auto'
          ? 'Default resolution set to Auto.'
          : `Default resolution set to ${label} (applies when player loads).`
      );
      return;
    }

    if (audioOnly) {
      onNotify(`Saved ${label} for Video Mode (Audio Only stays at lowest quality).`);
      return;
    }

    applyQualityToPlayer(quality, false);

    if (quality === 'auto') {
      onNotify('Resolution set to Auto (adaptive up to 1080p).');
      return;
    }

    onNotify(`Switching player to ${label}…`);

    qualityRetryTimerRef.current = window.setTimeout(() => {
      qualityRetryTimerRef.current = null;
      if (preferredQualityRef.current !== quality || audioOnlyRef.current) return;
      if (actualQualityRef.current === quality) {
        onNotify(`Player quality: ${label}.`);
        return;
      }

      const resumeAt = Math.max(0, Math.floor(currentTimeRef.current));
      const loadFunc = isPlayingRef.current ? 'loadVideoById' : 'cueVideoById';
      sendCommand(loadFunc, [
        {
          videoId: video.id,
          startSeconds: resumeAt,
          suggestedQuality: quality,
        },
      ]);
      applyQualityToPlayer(quality, false);

      qualityCheckTimerRef.current = window.setTimeout(() => {
        qualityCheckTimerRef.current = null;
        if (preferredQualityRef.current !== quality || audioOnlyRef.current) return;
        const reported = actualQualityRef.current;
        if (reported && reported !== quality) {
          const reportedLabel = QUALITY_LABELS[reported] ?? reported;
          const levels = availableQualitiesRef.current;
          const unsupported = levels.length > 0 && !levels.includes(quality);
          setQualityMismatchNote(
            unsupported
              ? `${label} isn't offered for this video — player is at ${reportedLabel}.`
              : `YouTube's embed kept ${reportedLabel}. Tap ⚙️ inside the player to lock ${label}.`
          );
        }
      }, 1600);
    }, 650);
  };

  const formatTime = (totalSec: number): string => {
    const safe = Math.max(0, Math.floor(totalSec));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${m}:${String(s).padStart(2, '0')}`;
  };

  const handleToggleAudioOnly = () => {
    const next = !audioOnly;
    audioOnlyRef.current = next;
    setAudioOnly(next);
    clearQualityTimers();
    setQualityMismatchNote(null);
    if (next) {
      setRotationMode('none');
      applyQualityToPlayer(preferredQualityRef.current, true);
      onNotify('Audio Only on — video hidden & lowest quality stream.');
    } else {
      applyQualityToPlayer(preferredQualityRef.current, false);
      onNotify('Switched back to video mode.');
    }
  };

  const handleSeekBy = (delta: number) => {
    const target = Math.max(0, Math.floor(currentTimeRef.current) + delta);
    currentTimeRef.current = target;
    setCurrentSeconds(target);
    sendCommand('seekTo', [target, true]);
  };

  const handleTogglePlayPause = useCallback(() => {
    if (isPlayingRef.current) {
      sendCommand('pauseVideo');
      isPlayingRef.current = false;
      setIsPlaying(false);
      onPlaybackProgressRef.current?.(Math.floor(currentTimeRef.current), false);
    } else {
      sendCommand('playVideo');
      isPlayingRef.current = true;
      setIsPlaying(true);
      onPlaybackProgressRef.current?.(Math.floor(currentTimeRef.current), true);
    }
  }, [sendCommand]);

  useEffect(() => {
    onRegisterMiniPlayToggle?.(isIframeMounted ? handleTogglePlayPause : null);
    return () => onRegisterMiniPlayToggle?.(null);
  }, [isIframeMounted, handleTogglePlayPause, onRegisterMiniPlayToggle]);

  const applyVolumeToPlayer = (level: number) => {
    if (level <= 0) {
      sendCommand('mute');
      sendCommand('setVolume', [0]);
    } else {
      sendCommand('unMute');
      sendCommand('setVolume', [level]);
    }
  };

  const handleVolumeChange = (nextRaw: number) => {
    const next = Math.max(0, Math.min(100, Math.round(nextRaw)));
    if (next > 0) lastNonZeroVolumeRef.current = next;
    onUpdateSettings({volume: next});
    if (isIframeMounted) applyVolumeToPlayer(next);
  };

  const handleToggleMute = () => {
    if (currentVolume > 0) {
      lastNonZeroVolumeRef.current = currentVolume;
      handleVolumeChange(0);
    } else {
      handleVolumeChange(lastNonZeroVolumeRef.current > 0 ? lastNonZeroVolumeRef.current : 100);
    }
  };

  const handleMinimize = () => {
    const wholeSec = Math.floor(currentTimeRef.current);
    if (wholeSec >= 5) {
      onSaveResumePosition(video.id, wholeSec, true);
    }
    onMinimizeToAudioBar();
  };

  const handleUnload = () => {
    const wholeSec = Math.floor(currentTimeRef.current);
    if (wholeSec >= 5) {
      onSaveResumePosition(video.id, wholeSec, true);
    }
    onUnloadPlayer();
  };

  const handleStartOver = () => {
    setCurrentSeconds(0);
    currentTimeRef.current = 0;
    setSessionStartSeconds(0);
    onStartOverFromZero(video.id);
    onMountPlayer();
  };

  const handleToggleVpnEmbed = () => {
    const next = !settings.useStandardEmbed;
    const wholeSec = Math.floor(currentTimeRef.current);
    if (isIframeMounted && wholeSec >= 5) {
      onSaveResumePosition(video.id, wholeSec, true);
      setSessionStartSeconds(wholeSec);
    }
    onUpdateSettings({useStandardEmbed: next});
    onNotify(
      next
        ? 'Switched to youtube.com embed (VPN / signed-in session).'
        : 'Switched back to guest no-cookie embed.'
    );
  };

  const backgroundAllowed = !settings.autoUnloadOnHide;

  const handleToggleBackgroundPlay = () => {
    const nextAllowBackground = settings.autoUnloadOnHide;
    const nextAutoUnload = !nextAllowBackground;
    onUpdateSettings({
      autoUnloadOnHide: nextAutoUnload,
      dataSaverPreset:
        settings.thumbnailMode === 'low' && settings.resultCap === 10 && nextAutoUnload,
    });
    onNotify(
      nextAllowBackground
        ? 'Background playback allowed — stays playing when minimized.'
        : 'Background playback off — unloads player when minimized.'
    );
  };

  return (
    <div className={isMinimized ? '' : 'space-y-6'}>
      {!isMinimized && (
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
      )}

      <div className={isMinimized ? '' : 'grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start'}>
        <div className={isMinimized ? '' : 'space-y-4 lg:col-span-8'}>
          <div
            className={
              isMinimized
                ? 'pointer-events-none fixed left-0 top-0 h-px w-px overflow-hidden opacity-0'
                : isIframeMounted && rotationMode !== 'none'
                  ? 'fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-[#000000]'
                  : 'relative aspect-video w-full overflow-hidden rounded-xl border border-[#27272a] bg-[#000000]'
            }
          >
            {isIframeMounted ? (
              <>
                <div
                  className={
                    isMinimized || audioOnly
                      ? 'pointer-events-none absolute h-px w-px overflow-hidden opacity-0'
                      : rotationMode !== 'none' && isPortraitViewport
                        ? `shrink-0 ${
                            rotationMode === 'landscape' ? 'rotate-90' : '-rotate-90'
                          } h-[100vw] w-[100dvh]`
                        : 'h-full w-full'
                  }
                >
                  <iframe
                    ref={iframeRef}
                    key={`${video.id}_${embedHost}`}
                    src={embedUrl}
                    onLoad={sendListeningHandshake}
                    title={video.title}
                    className="h-full w-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                </div>

                {!isMinimized && audioOnly && (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#121215] px-6 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[#27272a] bg-[#18181b]">
                      <Headphones className="h-5 w-5 text-[#ef4444]" aria-hidden="true" />
                    </div>
                    <div className="max-w-md space-y-1">
                      <p className="text-[11px] font-semibold uppercase tracking-widest text-[#ef4444]">
                        Audio Only
                      </p>
                      <p className="truncate text-sm font-semibold text-[#fafafa]">{video.title}</p>
                      <p className="font-mono text-xs tabular-nums text-[#a1a1aa]">
                        {formatTime(currentSeconds)}
                      </p>
                      <p className="text-xs text-[#71717a]">
                        Video hidden · Lowest quality stream to save data &amp; battery
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleSeekBy(-10)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#27272a] bg-[#18181b] px-3 text-xs font-medium text-[#fafafa] hover:border-[#3f3f46] whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5 text-[#a1a1aa]" aria-hidden="true" />
                        <span>10s</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleTogglePlayPause}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#ef4444] px-4 text-xs font-semibold text-[#fafafa] hover:bg-[#dc2626] whitespace-nowrap"
                      >
                        {isPlaying ? (
                          <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        )}
                        <span>{isPlaying ? 'Pause' : 'Play'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSeekBy(10)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#27272a] bg-[#18181b] px-3 text-xs font-medium text-[#fafafa] hover:border-[#3f3f46] whitespace-nowrap"
                      >
                        <RotateCw className="h-3.5 w-3.5 text-[#a1a1aa]" aria-hidden="true" />
                        <span>10s</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleToggleAudioOnly}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#09090b] px-3 text-xs font-medium text-[#fafafa] hover:border-[#3f3f46] whitespace-nowrap"
                      >
                        <span>Video</span>
                      </button>
                    </div>
                  </div>
                )}

                {!isMinimized && !audioOnly && rotationMode !== 'none' && (
                  <div className="fixed right-3 top-16 z-50 flex items-center gap-2 pt-safe">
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
              !isMinimized && (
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
                      <p className="text-sm font-semibold text-[#fafafa]">
                        {resumeSec >= 10 ? `Resume from ${formatTime(resumeSec)}` : 'Tap to load player'}
                      </p>
                      <p className="text-xs text-[#d4d4d8]">
                        Click-to-load keeps RAM near zero until playback starts
                      </p>
                    </div>
                  </div>
                </button>
              )
            )}
          </div>

          {!isMinimized && !isIframeMounted && resumeSec >= 10 && (
            <div>
              <button
                type="button"
                onClick={handleStartOver}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#121215] px-3 text-xs font-medium text-[#fafafa] transition-colors hover:border-[#3f3f46]"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#a1a1aa]" aria-hidden="true" />
                <span>Start Over from 0:00</span>
              </button>
            </div>
          )}

          {!isMinimized && (
            <>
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
                    onClick={handleUnload}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#7f1d1d] bg-[#181012] px-3.5 text-xs font-semibold text-[#fecaca] transition-colors hover:bg-[#241416] whitespace-nowrap shrink-0"
                  >
                    <Power className="h-4 w-4" aria-hidden="true" />
                    <span>Unload</span>
                  </button>
                )}

                {isIframeMounted && (
                  <button
                    type="button"
                    onClick={handleMinimize}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#27272a] bg-[#121215] px-3.5 text-xs font-medium text-[#fafafa] transition-colors hover:border-[#3f3f46] whitespace-nowrap shrink-0"
                  >
                    <Minimize2 className="h-4 w-4 text-[#a1a1aa]" aria-hidden="true" />
                    <span>Audio Bar</span>
                  </button>
                )}

                {isIframeMounted && (
                  <button
                    type="button"
                    onClick={handleToggleAudioOnly}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      audioOnly
                        ? 'border-[#ef4444] bg-[#ef4444]/10 text-[#fafafa]'
                        : 'border-[#27272a] bg-[#121215] text-[#fafafa] hover:border-[#3f3f46]'
                    }`}
                  >
                    <Headphones
                      className={`h-4 w-4 ${audioOnly ? 'text-[#ef4444]' : 'text-[#a1a1aa]'}`}
                      aria-hidden="true"
                    />
                    <span>{audioOnly ? 'Video Mode' : 'Audio Only'}</span>
                  </button>
                )}

                <button
                  type="button"
                  role="switch"
                  aria-checked={backgroundAllowed}
                  onClick={handleToggleBackgroundPlay}
                  title="Keep playing when this window is minimized or you switch tabs"
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    backgroundAllowed
                      ? 'border-[#ef4444] bg-[#ef4444]/10 text-[#fafafa]'
                      : 'border-[#27272a] bg-[#121215] text-[#fafafa] hover:border-[#3f3f46]'
                  }`}
                >
                  <PlayCircle
                    className={`h-4 w-4 ${backgroundAllowed ? 'text-[#ef4444]' : 'text-[#a1a1aa]'}`}
                    aria-hidden="true"
                  />
                  <span>{backgroundAllowed ? 'Background: On' : 'Background: Off'}</span>
                </button>

                {isIframeMounted && !audioOnly && (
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
                    onClick={() => {
                      const next = !loopEnabled;
                      setLoopEnabled(next);
                      onNotify(next ? 'Loop enabled — video will repeat.' : 'Loop turned off.');
                    }}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      loopEnabled
                        ? 'border-[#ef4444] bg-[#ef4444]/10 text-[#fafafa]'
                        : 'border-[#27272a] bg-[#121215] text-[#fafafa] hover:border-[#3f3f46]'
                    }`}
                  >
                    <Repeat
                      className={`h-4 w-4 ${loopEnabled ? 'text-[#ef4444]' : 'text-[#a1a1aa]'}`}
                      aria-hidden="true"
                    />
                    <span>{loopEnabled ? 'Loop: On' : 'Loop'}</span>
                  </button>
                )}

                {isIframeMounted && (
                  <button
                    type="button"
                    onClick={() => setShowSleepModal(true)}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      sleepLabel !== 'Off'
                        ? 'border-[#ef4444] bg-[#ef4444]/10 text-[#fafafa]'
                        : 'border-[#27272a] bg-[#121215] text-[#fafafa] hover:border-[#3f3f46]'
                    }`}
                  >
                    <Clock
                      className={`h-4 w-4 ${sleepLabel !== 'Off' ? 'text-[#ef4444]' : 'text-[#a1a1aa]'}`}
                      aria-hidden="true"
                    />
                    <span>Sleep: {sleepLabel}</span>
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

                {queue.length > 0 && (
                  <button
                    type="button"
                    onClick={onPlayNextInQueue}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#ef4444] px-3.5 text-xs font-semibold text-[#fafafa] transition-colors hover:bg-[#dc2626] whitespace-nowrap shrink-0"
                  >
                    <SkipForward className="h-4 w-4" aria-hidden="true" />
                    <span>{isIframeMounted ? 'Next' : `Next in Queue (${queue.length})`}</span>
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
                  <span>Playlist</span>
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
              </div>

          {showCollections && (
            <div className="rounded-xl border border-[#27272a] bg-[#121215] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#fafafa]">Add to playlist</p>
                <button
                  type="button"
                  onClick={() => setShowCollections(false)}
                  className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded text-[#a1a1aa] hover:text-[#fafafa]"
                  aria-label="Close playlists panel"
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
                  placeholder="New playlist name (e.g. Study)"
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

          <div className="space-y-3 rounded-xl border border-[#27272a] bg-[#121215] p-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#fafafa]">Video Resolution</p>
                {isIframeMounted && actualQuality && (
                  <span className="font-mono text-xs tabular-nums text-[#a1a1aa]">
                    Active: {QUALITY_LABELS[actualQuality] ?? actualQuality}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-5 gap-1.5 rounded-lg border border-[#27272a] bg-[#09090b] p-1">
                {QUALITY_OPTIONS.map((opt) => {
                  const isUnavailable =
                    isIframeMounted &&
                    opt.id !== 'auto' &&
                    availableQualities.length > 0 &&
                    !availableQualities.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectQuality(opt.id)}
                      className={`min-h-[36px] rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                        settings.preferredQuality === opt.id
                          ? 'bg-[#27272a] text-[#fafafa]'
                          : isUnavailable
                            ? 'text-[#52525b] hover:text-[#a1a1aa]'
                            : 'text-[#a1a1aa] hover:text-[#fafafa]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {qualityMismatchNote && (
                <p className="text-[11px] leading-relaxed text-[#a1a1aa]">{qualityMismatchNote}</p>
              )}
            </div>

            <div className="space-y-2 border-t border-[#27272a] pt-3">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="tubelite-volume-slider" className="text-xs font-semibold text-[#fafafa]">
                  Volume
                </label>
                <span className="font-mono text-xs tabular-nums text-[#a1a1aa]">
                  {currentVolume === 0 ? 'Muted' : `${currentVolume}%`}
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={currentVolume === 0 ? 'Unmute audio' : 'Mute audio'}
                  className={`flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-lg border transition-colors ${
                    currentVolume === 0
                      ? 'border-[#ef4444]/60 bg-[#ef4444]/10 text-[#ef4444]'
                      : 'border-[#27272a] bg-[#09090b] text-[#fafafa] hover:border-[#3f3f46]'
                  }`}
                >
                  {currentVolume === 0 ? (
                    <VolumeX className="h-4 w-4" aria-hidden="true" />
                  ) : currentVolume < 50 ? (
                    <Volume1 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <input
                  id="tubelite-volume-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={currentVolume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  aria-label="Audio volume"
                  className="h-2 w-full cursor-pointer rounded-full bg-[#27272a] accent-[#ef4444]"
                />
              </div>
            </div>
          </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={handleToggleVpnEmbed}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    settings.useStandardEmbed
                      ? 'border-[#ef4444] bg-[#ef4444]/10 text-[#fafafa]'
                      : 'border-[#27272a] bg-[#121215] text-[#fafafa] hover:border-[#3f3f46]'
                  }`}
                >
                  <Shield
                    className={`h-3.5 w-3.5 ${settings.useStandardEmbed ? 'text-[#ef4444]' : 'text-[#a1a1aa]'}`}
                    aria-hidden="true"
                  />
                  <span>{settings.useStandardEmbed ? 'VPN: On' : 'VPN: Off'}</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenSignInModal}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                    settings.youtubeSignedIn
                      ? 'border-[#ef4444]/60 bg-[#ef4444]/10 text-[#fafafa]'
                      : 'border-[#27272a] bg-[#121215] text-[#fafafa] hover:border-[#3f3f46]'
                  }`}
                >
                  <LogIn className="h-3.5 w-3.5 text-[#a1a1aa]" aria-hidden="true" />
                  <span>{settings.youtubeSignedIn ? 'Signed In' : 'Sign In'}</span>
                </button>

                <a
                  href={`https://www.youtube.com/watch?v=${video.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#27272a] bg-[#121215] px-3 text-xs font-medium text-[#fafafa] transition-colors hover:border-[#3f3f46] whitespace-nowrap"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-[#a1a1aa]" aria-hidden="true" />
                  <span>YouTube</span>
                </a>
              </div>

              <p className="text-xs leading-relaxed text-[#71717a]">
                Tip: Resolution supports <span className="text-[#a1a1aa]">Auto, 1080p, 720p, 480p, and 240p</span>{' '}
                (you can also switch inside the player gear icon). Turn on{' '}
                <span className="text-[#a1a1aa]">Background: On</span> to keep playing when you minimize the browser window or switch tabs on PC, or tap{' '}
                <span className="text-[#a1a1aa]">Audio Bar</span> to keep listening while browsing inside TubeLite.
                {settings.autoUnloadOnHide && ' Auto-unload currently frees the iframe when minimized.'}
              </p>
            </>
          )}
        </div>

        {!isMinimized && (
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
        )}
      </div>

      {!isMinimized && isDimmed && (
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

      {!isMinimized && showSleepModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sleep-timer-title"
          onClick={() => setShowSleepModal(false)}
        >
          <div
            className="w-full max-w-xs space-y-3 rounded-2xl border border-[#27272a] bg-[#121215] p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 id="sleep-timer-title" className="text-sm font-semibold text-[#fafafa]">
                Sleep Timer
              </h2>
              <button
                type="button"
                onClick={() => setShowSleepModal(false)}
                className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg text-[#a1a1aa] hover:text-[#fafafa]"
                aria-label="Close sleep timer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                {label: 'Off', action: () => onSetSleepMinutes(null), active: sleepLabel === 'Off'},
                {label: '15 min', action: () => onSetSleepMinutes(15), active: false},
                {label: '30 min', action: () => onSetSleepMinutes(30), active: false},
                {label: '45 min', action: () => onSetSleepMinutes(45), active: false},
                {label: '60 min', action: () => onSetSleepMinutes(60), active: false},
                {
                  label: 'End of video',
                  action: () => onSetSleepEndOfVideo(),
                  active: sleepEndOfVideo,
                },
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    opt.action();
                    setShowSleepModal(false);
                  }}
                  className={`min-h-[40px] rounded-lg border px-3 text-xs font-semibold transition-colors ${
                    opt.active
                      ? 'border-[#ef4444] bg-[#ef4444]/10 text-[#fafafa]'
                      : 'border-[#27272a] bg-[#09090b] text-[#fafafa] hover:border-[#3f3f46]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
