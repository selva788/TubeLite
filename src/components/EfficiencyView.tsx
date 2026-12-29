import {RefreshCw, Trash2} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import type {EfficiencySettings, ResultCap, ThumbnailMode, VideoQuality} from '../types';
import {formatBytes, getLocalStorageBytes} from '../utils/youtube';
import {PWAInstallButton} from './PWAInstallButton';
import {StandaloneApkPanel} from './StandaloneApkPanel';

interface EfficiencyViewProps {
  settings: EfficiencySettings;
  savedCount: number;
  historyCount: number;
  onUpdateSettings: (patch: Partial<EfficiencySettings>) => void;
  onToggleDataSaverPreset: () => void;
  onOpenSignInModal: () => void;
  onSwitchGuestMode: () => void;
  onResetAllData: () => void;
}

interface LiveMetrics {
  domNodes: number;
  iframes: number;
  storageBytes: number;
  imageCount: number;
  imageBytes: number;
  jsHeapBytes: number | null;
}

function measureFootprint(): LiveMetrics {
  const domNodes = document.getElementsByTagName('*').length;
  const iframes = document.getElementsByTagName('iframe').length;
  const storageBytes = getLocalStorageBytes();

  let imageCount = 0;
  let imageBytes = 0;
  try {
    const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    for (const entry of entries) {
      if (entry.initiatorType === 'img' || /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(entry.name)) {
        imageCount += 1;
        imageBytes += entry.transferSize || entry.encodedBodySize || 0;
      }
    }
  } catch {
    // Ignore unsupported browsers.
  }

  let jsHeapBytes: number | null = null;
  const perfWithMemory = performance as Performance & {
    memory?: {usedJSHeapSize?: number};
  };
  if (typeof perfWithMemory.memory?.usedJSHeapSize === 'number') {
    jsHeapBytes = perfWithMemory.memory.usedJSHeapSize;
  }

  return {domNodes, iframes, storageBytes, imageCount, imageBytes, jsHeapBytes};
}

type WatchMinutes = 10 | 30 | 60;

const STREAM_RATES: Array<{
  label: string;
  note: string;
  lowMbPerMin: number;
  highMbPerMin: number;
}> = [
  {label: '1080p60', note: 'High frame rate', lowMbPerMin: 30, highMbPerMin: 55},
  {label: '1080p30', note: 'Standard Full HD', lowMbPerMin: 20, highMbPerMin: 35},
  {label: '720p', note: 'Crisp HD on 6.67" LCD', lowMbPerMin: 11, highMbPerMin: 22},
  {label: '480p', note: 'Balanced mobile data', lowMbPerMin: 5, highMbPerMin: 9},
  {label: '360p', note: 'Lowest video bandwidth', lowMbPerMin: 3, highMbPerMin: 5},
];

function formatDataRange(lowMb: number, highMb: number): string {
  if (highMb >= 1000) {
    return `${(lowMb / 1000).toFixed(1)}–${(highMb / 1000).toFixed(1)} GB`;
  }
  return `${Math.round(lowMb)}–${Math.round(highMb)} MB`;
}

export function EfficiencyView({
  settings,
  savedCount,
  historyCount,
  onUpdateSettings,
  onToggleDataSaverPreset,
  onOpenSignInModal,
  onSwitchGuestMode,
  onResetAllData,
}: EfficiencyViewProps) {
  const [metrics, setMetrics] = useState<LiveMetrics>(() => measureFootprint());
  const [duration, setDuration] = useState<WatchMinutes>(10);
  const [confirmReset, setConfirmReset] = useState(false);

  const refreshMetrics = useCallback(() => {
    setMetrics(measureFootprint());
  }, []);

  useEffect(() => {
    refreshMetrics();
  }, [settings, savedCount, historyCount, refreshMetrics]);

  const maxEstimatorMb = 55 * duration;

  return (
    <div className="space-y-8">
      <div className="border-b border-[#27272a] pb-5 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-[#fafafa]">
          Efficiency & Poco M2 Pro Controls
        </h1>
        <p className="max-w-2xl text-xs leading-relaxed text-[#a1a1aa]">
          Tune memory caps, thumbnail bandwidth, inspect live footprint, or download the standalone no-Chrome Android APK project.
        </p>
      </div>

      {/* Standalone Zero-Chrome Android APK */}
      <StandaloneApkPanel />

      {/* Controls Grid */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-5 rounded-xl border border-[#27272a] bg-[#121215] p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-[#fafafa]">Data Saver Preset</h2>
              <p className="text-xs leading-relaxed text-[#a1a1aa]">
                Sets Low (120p) thumbnails, caps results at 10 items, and turns off background playback to auto-unload when minimized.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.dataSaverPreset}
              onClick={onToggleDataSaverPreset}
              className={`min-h-[36px] w-14 shrink-0 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                settings.dataSaverPreset
                  ? 'border-[#ef4444] bg-[#ef4444] text-[#fafafa]'
                  : 'border-[#27272a] bg-[#18181b] text-[#a1a1aa]'
              }`}
            >
              {settings.dataSaverPreset ? 'On' : 'Off'}
            </button>
          </div>

          <div className="space-y-2 border-t border-[#27272a] pt-4">
            <p className="text-xs font-semibold text-[#fafafa]">Thumbnail Quality</p>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#27272a] bg-[#09090b] p-1">
              {(
                [
                  {id: 'off', label: 'Off'},
                  {id: 'low', label: 'Low 120p'},
                  {id: 'standard', label: 'Std 360p'},
                ] as Array<{id: ThumbnailMode; label: string}>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      thumbnailMode: opt.id,
                      dataSaverPreset: opt.id === 'low' && settings.resultCap === 10 && settings.autoUnloadOnHide,
                    })
                  }
                  className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    settings.thumbnailMode === opt.id
                      ? 'bg-[#27272a] text-[#fafafa]'
                      : 'text-[#a1a1aa] hover:text-[#fafafa]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 border-t border-[#27272a] pt-4">
            <p className="text-xs font-semibold text-[#fafafa]">Search Result Cap (DOM Limit)</p>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#27272a] bg-[#09090b] p-1">
              {([10, 20, 30] as ResultCap[]).map((cap) => (
                <button
                  key={cap}
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      resultCap: cap,
                      dataSaverPreset: settings.thumbnailMode === 'low' && cap === 10 && settings.autoUnloadOnHide,
                    })
                  }
                  className={`min-h-[40px] rounded-lg font-mono text-xs font-semibold tabular-nums transition-colors ${
                    settings.resultCap === cap
                      ? 'bg-[#27272a] text-[#fafafa]'
                      : 'text-[#a1a1aa] hover:text-[#fafafa]'
                  }`}
                >
                  {cap} items
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-start justify-between gap-4 border-t border-[#27272a] pt-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#fafafa]">Allow Background Playback</p>
              <p className="text-xs leading-relaxed text-[#a1a1aa]">
                Keeps the player running when you minimize the window or switch tabs on PC. When Off, TubeLite auto-unloads the iframe on background to save RAM.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={!settings.autoUnloadOnHide}
              onClick={() => {
                const nextAllowBackground = settings.autoUnloadOnHide;
                const nextAutoUnload = !nextAllowBackground;
                onUpdateSettings({
                  autoUnloadOnHide: nextAutoUnload,
                  dataSaverPreset:
                    settings.thumbnailMode === 'low' && settings.resultCap === 10 && nextAutoUnload,
                });
              }}
              className={`min-h-[36px] w-14 shrink-0 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                !settings.autoUnloadOnHide
                  ? 'border-[#ef4444] bg-[#ef4444] text-[#fafafa]'
                  : 'border-[#27272a] bg-[#18181b] text-[#a1a1aa]'
              }`}
            >
              {!settings.autoUnloadOnHide ? 'On' : 'Off'}
            </button>
          </div>

          <div className="space-y-2 border-t border-[#27272a] pt-4">
            <p className="text-xs font-semibold text-[#fafafa]">Default Video Resolution</p>
            <div className="grid grid-cols-5 gap-1.5 rounded-xl border border-[#27272a] bg-[#09090b] p-1">
              {(
                [
                  {id: 'auto', label: 'Auto'},
                  {id: 'hd1080', label: '1080p'},
                  {id: 'hd720', label: '720p'},
                  {id: 'large', label: '480p'},
                  {id: 'small', label: '240p'},
                ] as Array<{id: VideoQuality; label: string}>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({preferredQuality: opt.id})}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    settings.preferredQuality === opt.id
                      ? 'bg-[#27272a] text-[#fafafa]'
                      : 'text-[#a1a1aa] hover:text-[#fafafa]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 border-t border-[#27272a] pt-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-[#fafafa]">VPN &amp; YouTube Sign-In</p>
                  <span className="rounded border border-[#27272a] bg-[#09090b] px-1.5 py-0.5 font-mono text-[10px] text-[#a1a1aa]">
                    {settings.youtubeSignedIn && settings.useStandardEmbed
                      ? 'Signed-in ready'
                      : settings.useStandardEmbed
                        ? 'Standard embed'
                        : 'Guest no-cookie'}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[#a1a1aa]">
                  Uses <span className="font-mono text-[#d4d4d8]">youtube.com</span> instead of no-cookie so your signed-in YouTube session helps bypass VPN bot checks.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.useStandardEmbed}
                onClick={() => onUpdateSettings({useStandardEmbed: !settings.useStandardEmbed})}
                className={`min-h-[36px] w-14 shrink-0 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                  settings.useStandardEmbed
                    ? 'border-[#ef4444] bg-[#ef4444] text-[#fafafa]'
                    : 'border-[#27272a] bg-[#18181b] text-[#a1a1aa]'
                }`}
              >
                {settings.useStandardEmbed ? 'On' : 'Off'}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenSignInModal}
                className="inline-flex min-h-[38px] items-center justify-center rounded-lg bg-[#ef4444] px-3.5 text-xs font-semibold text-[#fafafa] transition-colors hover:bg-[#dc2626] whitespace-nowrap shrink-0"
              >
                {settings.youtubeSignedIn ? 'Manage YouTube Sign-In' : 'Sign In to YouTube'}
              </button>
              {(settings.youtubeSignedIn || settings.useStandardEmbed) && (
                <button
                  type="button"
                  onClick={onSwitchGuestMode}
                  className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-[#27272a] bg-[#18181b] px-3.5 text-xs font-medium text-[#fafafa] transition-colors hover:border-[#3f3f46] whitespace-nowrap shrink-0"
                >
                  Use Guest Mode
                </button>
              )}
            </div>
            <p className="text-[11px] leading-relaxed text-[#71717a]">
              TubeLite never sees or stores passwords; your Google session stays inside your browser.
            </p>
          </div>
        </div>

        {/* Live Footprint */}
        <div className="flex flex-col justify-between gap-5 rounded-xl border border-[#27272a] bg-[#121215] p-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#fafafa]">Live Browser Footprint</h2>
                <p className="mt-0.5 text-xs text-[#a1a1aa]">Measured directly in this tab.</p>
              </div>
              <button
                type="button"
                onClick={refreshMetrics}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#18181b] px-3 text-xs font-medium text-[#fafafa] hover:border-[#3f3f46] whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5 text-[#a1a1aa]" aria-hidden="true" />
                <span>Refresh</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3.5">
                <p className="text-xs text-[#a1a1aa]">DOM Nodes</p>
                <p className="mt-1 font-mono text-xl font-medium tabular-nums text-[#fafafa]">
                  {metrics.domNodes.toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3.5">
                <p className="text-xs text-[#a1a1aa]">Active Iframes</p>
                <p className="mt-1 font-mono text-xl font-medium tabular-nums text-[#fafafa]">
                  {metrics.iframes}
                </p>
              </div>
              <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3.5">
                <p className="text-xs text-[#a1a1aa]">Local Storage</p>
                <p className="mt-1 font-mono text-xl font-medium tabular-nums text-[#fafafa]">
                  {formatBytes(metrics.storageBytes)}
                </p>
              </div>
              <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3.5">
                <p className="text-xs text-[#a1a1aa]">JS Heap (Chrome)</p>
                <p className="mt-1 font-mono text-xl font-medium tabular-nums text-[#fafafa]">
                  {metrics.jsHeapBytes !== null ? formatBytes(metrics.jsHeapBytes) : 'N/A'}
                </p>
              </div>
            </div>

            <p className="text-xs text-[#a1a1aa]">
              Images loaded this session:{' '}
              <span className="font-mono tabular-nums text-[#fafafa]">{metrics.imageCount}</span>
              {metrics.imageBytes > 0 && (
                <>
                  <span className="mx-1.5 text-[#52525b]" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono tabular-nums text-[#fafafa]">
                    {formatBytes(metrics.imageBytes)}
                  </span>
                </>
              )}
              {metrics.jsHeapBytes === null && (
                <>
                  <span className="mx-1.5 text-[#52525b]" aria-hidden="true">
                    ·
                  </span>
                  <span>Heap API is only exposed by Chromium.</span>
                </>
              )}
            </p>
          </div>

          <div className="space-y-3 border-t border-[#27272a] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#fafafa]">Android Home Screen App</p>
                <p className="text-xs text-[#a1a1aa]">Runs standalone with no extra browser tab chrome.</p>
              </div>
              <PWAInstallButton variant="panel" />
            </div>
          </div>
        </div>
      </section>

      {/* Estimated 1080p Benchmark Comparison */}
      <section className="space-y-3 rounded-xl border border-[#27272a] bg-[#121215] p-5">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-[#fafafa]">
            Estimated 1080p Benchmark · Poco M2 Pro (4GB/6GB RAM)
          </h2>
          <p className="text-xs leading-relaxed text-[#a1a1aa]">
            Engineering estimates comparing TubeLite PWA against the typical official YouTube Android app. Actual RAM and data vary by codec (VP9/H.264/AV1), Chrome version, and ad frequency.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#27272a] text-[#a1a1aa]">
                <th className="py-2.5 pr-4 font-semibold">Metric</th>
                <th className="py-2.5 pr-4 font-semibold">Official YouTube App</th>
                <th className="py-2.5 pr-4 font-semibold">TubeLite PWA</th>
                <th className="py-2.5 font-semibold">Realistic Difference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272a] text-[#d4d4d8]">
              <tr>
                <td className="py-3 pr-4 font-medium text-[#fafafa]">App storage footprint</td>
                <td className="py-3 pr-4 font-mono tabular-nums">~180–350 MB + cache</td>
                <td className="py-3 pr-4 font-mono tabular-nums text-[#fafafa]">~1–3 MB shell</td>
                <td className="py-3 text-[#a1a1aa]">~99% smaller (no video cache)</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#fafafa]">Idle / browsing RAM</td>
                <td className="py-3 pr-4 font-mono tabular-nums">~350–550 MB</td>
                <td className="py-3 pr-4 font-mono tabular-nums text-[#fafafa]">~70–130 MB</td>
                <td className="py-3 text-[#a1a1aa]">~70–80% lower (no Shorts/player)</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#fafafa]">Active 1080p playback RAM</td>
                <td className="py-3 pr-4 font-mono tabular-nums">~500–750 MB</td>
                <td className="py-3 pr-4 font-mono tabular-nums text-[#fafafa]">~220–360 MB</td>
                <td className="py-3 text-[#a1a1aa]">~40–55% lower shell overhead</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#fafafa]">Backgrounded RAM</td>
                <td className="py-3 pr-4 font-mono tabular-nums">~300–500 MB</td>
                <td className="py-3 pr-4 font-mono tabular-nums text-[#fafafa]">~70–130 MB</td>
                <td className="py-3 text-[#a1a1aa]">Auto-unload drops iframe (when background is Off)</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#fafafa]">Browsing data (10 min)</td>
                <td className="py-3 pr-4 font-mono tabular-nums">~15–40 MB</td>
                <td className="py-3 pr-4 font-mono tabular-nums text-[#fafafa]">~0.1–1.2 MB</td>
                <td className="py-3 text-[#a1a1aa]">~90–99% lower (Low / Off thumbs)</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#fafafa]">1080p video stream (10 min)</td>
                <td className="py-3 pr-4 font-mono tabular-nums">~200–550 MB</td>
                <td className="py-3 pr-4 font-mono tabular-nums text-[#fafafa]">~200–550 MB</td>
                <td className="py-3 text-[#a1a1aa]">Identical (set by YouTube bitrate)</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Resolution Watch-Time Data Estimator */}
      <section className="space-y-4 rounded-xl border border-[#27272a] bg-[#121215] p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#fafafa]">Video Resolution Data Estimator</h2>
            <p className="mt-0.5 text-xs text-[#a1a1aa]">
              Estimated streaming bytes per watch session (cannot be reduced by the app shell itself).
            </p>
          </div>
          <div className="inline-flex rounded-xl border border-[#27272a] bg-[#09090b] p-1">
            {([10, 30, 60] as WatchMinutes[]).map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => setDuration(mins)}
                className={`min-h-[36px] rounded-lg px-3.5 font-mono text-xs font-semibold tabular-nums transition-colors whitespace-nowrap ${
                  duration === mins ? 'bg-[#27272a] text-[#fafafa]' : 'text-[#a1a1aa] hover:text-[#fafafa]'
                }`}
              >
                {mins === 60 ? '1h' : `${mins}m`}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          {STREAM_RATES.map((rate) => {
            const low = rate.lowMbPerMin * duration;
            const high = rate.highMbPerMin * duration;
            const widthPct = Math.max(6, Math.round((high / maxEstimatorMb) * 100));
            return (
              <div key={rate.label} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <div className="min-w-0 truncate">
                    <span className="font-mono font-semibold text-[#fafafa]">{rate.label}</span>
                    <span className="mx-1.5 text-[#52525b]" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-[#a1a1aa]">{rate.note}</span>
                  </div>
                  <span className="font-mono tabular-nums text-[#fafafa] whitespace-nowrap shrink-0">
                    {formatDataRange(low, high)}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#09090b]">
                  <div
                    className={`h-full rounded-full ${
                      rate.label.startsWith('1080') ? 'bg-[#ef4444]' : 'bg-[#52525b]'
                    }`}
                    style={{width: `${widthPct}%`}}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Reset Local Data */}
      <section className="flex flex-col gap-3 rounded-xl border border-[#27272a] bg-[#121215] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-[#fafafa]">Reset Local Data</h2>
          <p className="mt-0.5 text-xs text-[#a1a1aa]">
            Clears {savedCount} saved videos, {historyCount} history items, folders, and resets preferences.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {confirmReset ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onResetAllData();
                  setConfirmReset(false);
                }}
                className="min-h-[40px] rounded-lg bg-[#ef4444] px-4 text-xs font-semibold text-[#fafafa] whitespace-nowrap shrink-0"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-[40px] rounded-lg border border-[#27272a] px-3.5 text-xs text-[#a1a1aa] hover:text-[#fafafa] whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#27272a] bg-[#18181b] px-4 text-xs font-medium text-[#fafafa] transition-colors hover:border-[#7f1d1d] hover:text-[#fecaca] whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear All Data</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
