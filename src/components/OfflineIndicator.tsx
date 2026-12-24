import {WifiOff} from 'lucide-react';
import {useOnlineStatus} from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-16 left-4 right-4 z-40 mx-auto flex max-w-md items-center gap-2.5 rounded-xl border border-[#78350f] bg-[#1c1917] px-4 py-2.5 text-xs font-medium text-[#fde68a] lg:bottom-5 lg:left-auto lg:right-5"
    >
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>Offline — Saved Library and History are still available.</span>
    </div>
  );
}
