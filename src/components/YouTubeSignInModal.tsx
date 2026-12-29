import {CheckCircle2, ExternalLink, LogOut, ShieldCheck, X} from 'lucide-react';

interface YouTubeSignInModalProps {
  isOpen: boolean;
  youtubeSignedIn: boolean;
  useStandardEmbed: boolean;
  onClose: () => void;
  onConfirmSignedIn: () => void;
  onSwitchGuestMode: () => void;
}

export function YouTubeSignInModal({
  isOpen,
  youtubeSignedIn,
  useStandardEmbed,
  onClose,
  onConfirmSignedIn,
  onSwitchGuestMode,
}: YouTubeSignInModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="yt-signin-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md space-y-4 rounded-2xl border border-[#27272a] bg-[#121215] p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 id="yt-signin-title" className="text-base font-semibold text-[#fafafa]">
              YouTube Sign-In (VPN &amp; Bot Check)
            </h2>
            <p className="text-xs text-[#a1a1aa]">
              {youtubeSignedIn && useStandardEmbed
                ? 'Signed-in YouTube mode active (youtube.com embed).'
                : useStandardEmbed
                  ? 'Standard YouTube embed enabled (guest/browser session).'
                  : 'Guest no-cookie mode active (youtube-nocookie.com).'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#a1a1aa] hover:bg-[#18181b] hover:text-[#fafafa]"
            aria-label="Close YouTube sign-in dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2 rounded-xl border border-[#27272a] bg-[#09090b] p-3.5 text-xs leading-relaxed text-[#a1a1aa]">
          <p>
            If a VPN triggers <span className="text-[#fafafa]">&ldquo;Sign in to confirm you&apos;re not a bot&rdquo;</span>, sign in to YouTube in your browser and enable Standard Embed so the player uses your browser&apos;s YouTube session.
          </p>
          <p className="flex items-start gap-2 text-[11px] text-[#71717a]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#ef4444]" aria-hidden="true" />
            <span>
              TubeLite never reads or stores your password. Your Google cookies stay strictly inside your browser.
            </span>
          </p>
        </div>

        <div className="space-y-2.5">
          <a
            href="https://accounts.google.com/ServiceLogin?service=youtube"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#ef4444] px-4 text-xs font-semibold text-[#fafafa] transition-colors hover:bg-[#dc2626]"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            <span>1. Sign In on YouTube / Google</span>
          </a>

          <button
            type="button"
            onClick={onConfirmSignedIn}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#27272a] bg-[#18181b] px-4 text-xs font-semibold text-[#fafafa] transition-colors hover:border-[#ef4444]"
          >
            <CheckCircle2 className="h-4 w-4 text-[#ef4444]" aria-hidden="true" />
            <span>2. Done — Use Signed-In Standard Embed</span>
          </button>

          {(youtubeSignedIn || useStandardEmbed) && (
            <button
              type="button"
              onClick={onSwitchGuestMode}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-[#27272a] bg-[#09090b] px-4 text-xs font-medium text-[#a1a1aa] transition-colors hover:border-[#7f1d1d] hover:text-[#fecaca]"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Switch Back to Guest No-Cookie Mode</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
