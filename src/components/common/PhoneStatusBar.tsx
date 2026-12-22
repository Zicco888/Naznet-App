import React from 'react';
import { Wifi, BatteryMedium } from 'lucide-react';
import { shouldShowPhoneFrame } from '../../utils/authGuard';

interface PhoneStatusBarProps {
  dark?: boolean;
}

export const PhoneStatusBar: React.FC<PhoneStatusBarProps> = ({ dark = false }) => {
  // Never render fake 9:41 phone status bar on real browser links — AI Studio preview iframe only
  if (!shouldShowPhoneFrame()) {
    return null;
  }

  return (
    <div
      className={`w-full flex items-center justify-between px-6 pt-3 pb-1 text-xs font-semibold select-none z-20 ${
        dark ? 'text-white' : 'text-slate-900'
      }`}
    >
      <span className="font-medium tracking-tight">9:41</span>
      
      {/* Dynamic island / speaker pill indicator */}
      <div className="w-20 h-4 bg-black/10 rounded-full mx-auto hidden sm:block opacity-40"></div>

      <div className="flex items-center gap-1.5">
        {/* Signal bars */}
        <div className="flex items-end gap-0.5 h-3">
          <span className={`w-0.5 h-1 rounded-sm ${dark ? 'bg-white' : 'bg-slate-900'}`}></span>
          <span className={`w-0.5 h-1.5 rounded-sm ${dark ? 'bg-white' : 'bg-slate-900'}`}></span>
          <span className={`w-0.5 h-2 rounded-sm ${dark ? 'bg-white' : 'bg-slate-900'}`}></span>
          <span className={`w-0.5 h-3 rounded-sm ${dark ? 'bg-white' : 'bg-slate-900'}`}></span>
        </div>
        <Wifi className="w-3.5 h-3.5" />
        <BatteryMedium className="w-4 h-4" />
      </div>
    </div>
  );
};
