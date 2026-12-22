import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full bg-amber-500 text-slate-950 px-3 py-1.5 text-[11px] font-extrabold flex items-center justify-center gap-1.5 shadow-sm z-50 shrink-0"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>You are offline — reconnect to sync balances &amp; orders.</span>
    </div>
  );
};
