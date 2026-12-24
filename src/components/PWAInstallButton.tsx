import {Download, X} from 'lucide-react';
import {useState} from 'react';
import {usePWAInstall} from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'panel';
}

export function PWAInstallButton({variant = 'header'}: PWAInstallButtonProps) {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'panel') {
      return (
        <p className="text-sm text-[#a1a1aa]">
          TubeLite is installed and running in standalone mode.
        </p>
      );
    }
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  if (variant === 'panel') {
    return (
      <div className="space-y-3">
        <button
          type="button"
          onClick={handleClick}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#ef4444] px-4 py-2 text-sm font-semibold text-[#fafafa] transition-colors hover:bg-[#dc2626] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ef4444] whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          {isInstallable ? 'Install TubeLite' : 'How to Install App'}
        </button>

        {showGuide && (
          <div className="rounded-xl border border-[#27272a] bg-[#09090b] p-4 text-sm text-[#a1a1aa]">
            <div className="flex items-start justify-between gap-3">
              <p className="font-semibold text-[#fafafa]">
                {isIOS ? 'Install on iPhone or iPad' : 'Install on Android Chrome'}
              </p>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-md text-[#a1a1aa] hover:text-[#fafafa]"
                aria-label="Close install instructions"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {isIOS ? (
              <p className="mt-2 leading-relaxed">
                Tap the <strong className="text-[#fafafa]">Share</strong> icon in Safari, then choose{' '}
                <strong className="text-[#fafafa]">Add to Home Screen</strong>.
              </p>
            ) : (
              <p className="mt-2 leading-relaxed">
                Open Chrome&apos;s menu (<strong className="text-[#fafafa]">⋮</strong>) and tap{' '}
                <strong className="text-[#fafafa]">Install app</strong> or{' '}
                <strong className="text-[#fafafa]">Add to Home screen</strong> for standalone low-RAM launch.
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-[#ef4444] px-4 py-2 text-xs font-semibold text-[#fafafa] transition-colors hover:bg-[#dc2626] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ef4444] whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{isInstallable ? 'Install' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#27272a] bg-[#121215] p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="install-guide-title" className="text-base font-semibold text-[#fafafa]">
                {isIOS ? 'Install on iPhone or iPad' : 'Add TubeLite to Home Screen'}
              </h2>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#a1a1aa] hover:bg-[#18181b] hover:text-[#fafafa]"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-[#a1a1aa]">
              {isIOS
                ? 'Tap Share in Safari, scroll down, and select Add to Home Screen.'
                : 'Open Chrome menu (⋮) on your Poco M2 Pro and tap Install app or Add to Home screen to run TubeLite standalone without extra browser tabs.'}
            </p>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center rounded-lg border border-[#27272a] bg-[#18181b] text-sm font-semibold text-[#fafafa] transition-colors hover:border-[#3f3f46]"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}
