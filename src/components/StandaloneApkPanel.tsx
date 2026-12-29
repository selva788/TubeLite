import {ChevronDown, ChevronUp, Download, Package, Smartphone} from 'lucide-react';
import {useEffect, useState} from 'react';
import {formatBytes} from '../utils/youtube';

interface BundleInfo {
  available: boolean;
  fileCount: number;
  totalBytes: number;
  files: string[];
}

export function StandaloneApkPanel() {
  const [info, setInfo] = useState<BundleInfo | null>(null);
  const [buildMethod, setBuildMethod] = useState<'github' | 'studio'>('github');
  const [showFiles, setShowFiles] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/android-bundle/info')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: BundleInfo | null) => {
        if (active && data) setInfo(data);
      })
      .catch(() => {
        // Leave null silently if server info endpoint is unavailable.
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section
      id="standalone-apk"
      className="space-y-5 rounded-xl border border-[#27272a] bg-[#121215] p-5"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-[#ef4444]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#fafafa]">
              Standalone Android APK (No Chrome Required)
            </h2>
          </div>
          <p className="max-w-2xl text-xs leading-relaxed text-[#a1a1aa]">
            Pure native Kotlin Android project — no Google Chrome browser, no TWA/Bubblewrap, and no backend server needed.
            Search, links, library, folders, and Efficiency controls run directly on-device.
          </p>
        </div>

        <a
          href="/api/android-bundle"
          download="tubelite-android-project.zip"
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#ef4444] px-4 py-2 text-xs font-semibold text-[#fafafa] transition-colors hover:bg-[#dc2626] whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>Download Android Project (.zip)</span>
        </a>
      </div>

      {/* Honest Architecture Comparison */}
      <div className="overflow-x-auto border-t border-[#27272a] pt-4">
        <table className="w-full min-w-[600px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[#27272a] text-[#a1a1aa]">
              <th className="py-2 pr-4 font-semibold">Feature</th>
              <th className="py-2 pr-4 font-semibold">Chrome PWA / TWA</th>
              <th className="py-2 font-semibold text-[#fafafa]">TubeLite Standalone APK</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#27272a] text-[#d4d4d8]">
            <tr>
              <td className="py-2.5 pr-4 font-medium text-[#fafafa]">Requires Chrome app</td>
              <td className="py-2.5 pr-4 text-[#a1a1aa]">Yes (Chrome Custom Tab)</td>
              <td className="py-2.5 text-[#fafafa]">No (pure native Android UI)</td>
            </tr>
            <tr>
              <td className="py-2.5 pr-4 font-medium text-[#fafafa]">Idle / browsing RAM</td>
              <td className="py-2.5 pr-4 font-mono tabular-nums text-[#a1a1aa]">~70–130 MB</td>
              <td className="py-2.5 font-mono tabular-nums text-[#fafafa]">~35–60 MB</td>
            </tr>
            <tr>
              <td className="py-2.5 pr-4 font-medium text-[#fafafa]">External server needed</td>
              <td className="py-2.5 pr-4 text-[#a1a1aa]">Yes (for search proxy)</td>
              <td className="py-2.5 text-[#fafafa]">No (direct on-device HTTPS)</td>
            </tr>
            <tr>
              <td className="py-2.5 pr-4 font-medium text-[#fafafa]">Share from other apps</td>
              <td className="py-2.5 pr-4 text-[#a1a1aa]">Limited</td>
              <td className="py-2.5 text-[#fafafa]">Native ACTION_SEND + deep links</td>
            </tr>
            <tr>
              <td className="py-2.5 pr-4 font-medium text-[#fafafa]">Background audio bar</td>
              <td className="py-2.5 pr-4 text-[#a1a1aa]">In-app Audio Mini-Bar + Sleep Timer</td>
              <td className="py-2.5 text-[#fafafa]">Native Audio Mini-Bar + Sleep Timer</td>
            </tr>
            <tr>
              <td className="py-2.5 pr-4 font-medium text-[#fafafa]">Playlists &amp; resume</td>
              <td className="py-2.5 pr-4 text-[#a1a1aa]">Playlist URL import, Queue Next &amp; Resume</td>
              <td className="py-2.5 text-[#fafafa]">Playlist URL import, Queue Next &amp; Resume</td>
            </tr>
            <tr>
              <td className="py-2.5 pr-4 font-medium text-[#fafafa]">Rotation &amp; VPN</td>
              <td className="py-2.5 pr-4 text-[#a1a1aa]">In-app Rotate + VPN / Browser Sign-In</td>
              <td className="py-2.5 text-[#fafafa]">In-app Rotate + In-WebView Sign-In</td>
            </tr>
            <tr>
              <td className="py-2.5 pr-4 font-medium text-[#fafafa]">Video playback engine</td>
              <td className="py-2.5 pr-4 text-[#a1a1aa]">Chrome iframe</td>
              <td className="py-2.5 text-[#a1a1aa]">
                1 lazy OS Android System WebView (0 until Play, destroyed on Unload/Sleep)
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Build Steps Toggle */}
      <div className="space-y-3 border-t border-[#27272a] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold text-[#fafafa]">How to compile the .apk file</p>
          <div className="inline-flex rounded-xl border border-[#27272a] bg-[#09090b] p-1">
            <button
              type="button"
              onClick={() => setBuildMethod('github')}
              className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                buildMethod === 'github' ? 'bg-[#27272a] text-[#fafafa]' : 'text-[#a1a1aa] hover:text-[#fafafa]'
              }`}
            >
              GitHub Actions (Cloud)
            </button>
            <button
              type="button"
              onClick={() => setBuildMethod('studio')}
              className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                buildMethod === 'studio' ? 'bg-[#27272a] text-[#fafafa]' : 'text-[#a1a1aa] hover:text-[#fafafa]'
              }`}
            >
              Android Studio (Local)
            </button>
          </div>
        </div>

        {buildMethod === 'github' ? (
          <ol className="space-y-1.5 rounded-lg border border-[#27272a] bg-[#09090b] p-4 text-xs leading-relaxed text-[#d4d4d8]">
            <li>
              <span className="font-mono text-[#a1a1aa]">1.</span> Push this repo or the extracted zip to a GitHub repository.
            </li>
            <li>
              <span className="font-mono text-[#a1a1aa]">2.</span> Open the <strong className="text-[#fafafa]">Actions</strong> tab, pick <strong className="text-[#fafafa]">Build TubeLite Android APK</strong>, and click <strong className="text-[#fafafa]">Run workflow</strong>.
            </li>
            <li>
              <span className="font-mono text-[#a1a1aa]">3.</span> Download <strong className="text-[#fafafa]">TubeLite-standalone-debug-apk</strong> (~2 min), unzip it on your Poco M2 Pro, and install <span className="font-mono text-[#fafafa]">app-debug.apk</span>.
            </li>
            <li>
              <span className="font-mono text-[#a1a1aa]">4.</span> Move your saved videos over anytime using <strong className="text-[#fafafa]">Library → Export JSON</strong> here and <strong className="text-[#fafafa]">Import JSON</strong> in the APK.
            </li>
          </ol>
        ) : (
          <ol className="space-y-1.5 rounded-lg border border-[#27272a] bg-[#09090b] p-4 text-xs leading-relaxed text-[#d4d4d8]">
            <li>
              <span className="font-mono text-[#a1a1aa]">1.</span> Extract <span className="font-mono text-[#fafafa]">tubelite-android-project.zip</span> and open the <span className="font-mono text-[#fafafa]">android/</span> folder in Android Studio (JDK 17).
            </li>
            <li>
              <span className="font-mono text-[#a1a1aa]">2.</span> Wait for Gradle sync to finish, then click <strong className="text-[#fafafa]">Build → Build APK(s)</strong> (or run <span className="font-mono text-[#fafafa]">gradle assembleDebug</span>).
            </li>
            <li>
              <span className="font-mono text-[#a1a1aa]">3.</span> Install <span className="font-mono text-[#fafafa]">android/app/build/outputs/apk/debug/app-debug.apk</span> onto your phone.
            </li>
          </ol>
        )}
      </div>

      {/* Included Files Accordion */}
      {info?.available && (
        <div className="border-t border-[#27272a] pt-3">
          <button
            type="button"
            onClick={() => setShowFiles((s) => !s)}
            className="flex min-h-[36px] w-full items-center justify-between gap-3 text-left text-xs text-[#a1a1aa] hover:text-[#fafafa]"
          >
            <span className="inline-flex items-center gap-2">
              <Package className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Bundle includes <strong className="font-mono text-[#fafafa]">{info.fileCount}</strong> source files (
                <span className="font-mono tabular-nums">{formatBytes(info.totalBytes)}</span> uncompressed)
              </span>
            </span>
            {showFiles ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showFiles && (
            <ul className="mt-2 grid grid-cols-1 gap-1 rounded-lg border border-[#27272a] bg-[#09090b] p-3 font-mono text-[11px] text-[#a1a1aa] sm:grid-cols-2">
              {info.files.map((file) => (
                <li key={file} className="truncate">
                  {file}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
