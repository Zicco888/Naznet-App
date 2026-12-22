import React from 'react';
import { Lock, ArrowLeft, Home, ShieldAlert } from 'lucide-react';
import { PhoneStatusBar } from './PhoneStatusBar';

interface WidgetUnavailableScreenProps {
  widgetName: string;
  customMessage: string;
  onBackToHome: () => void;
  isGuest?: boolean;
}

export const WidgetUnavailableScreen: React.FC<WidgetUnavailableScreenProps> = ({
  widgetName,
  customMessage,
  onBackToHome,
  isGuest = false,
}) => {
  return (
    <div className="flex flex-col h-full min-h-[640px] bg-slate-50 text-slate-900">
      <PhoneStatusBar />

      {/* Top Bar */}
      <header className="px-4 py-3 bg-white border-b border-slate-200/80 flex items-center gap-3 sticky top-0 z-20">
        <button
          type="button"
          onClick={onBackToHome}
          className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition cursor-pointer"
          aria-label="Back to Home"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="text-sm font-black text-slate-900 truncate">{widgetName}</h1>
          <p className="text-[11px] font-semibold text-rose-600">Temporarily Unavailable</p>
        </div>
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-black shrink-0">
          <Lock className="w-3 h-3" />
          Locked
        </span>
      </header>

      {/* Main Blocked Content */}
      <main className="flex-1 flex flex-col items-center justify-center px-6 py-10 text-center">
        <div className="w-full max-w-sm bg-white rounded-3xl border border-slate-200 shadow-lg p-6 space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-slate-100 border border-slate-200 text-slate-500 flex items-center justify-center mx-auto relative">
            <Lock className="w-8 h-8 text-slate-600" />
            <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-sm">
              <ShieldAlert className="w-3.5 h-3.5" />
            </span>
          </div>

          <div className="space-y-1.5">
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-black uppercase tracking-wider">
              Service Paused by Admin
            </span>
            <h2 className="text-lg font-black text-slate-900 leading-snug">
              {widgetName} is Temporarily Unavailable
            </h2>
          </div>

          <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-4 text-xs text-slate-700 font-medium leading-relaxed">
            {customMessage || `${widgetName} is temporarily unavailable, please check back later.`}
          </div>

          <button
            type="button"
            onClick={onBackToHome}
            className="w-full py-3 px-4 rounded-2xl bg-[#AF2EBF] hover:bg-[#9322a2] active:scale-[0.99] text-white font-black text-xs shadow-md shadow-purple-900/20 transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>{isGuest ? 'Back to Naznet' : 'Back to Home'}</span>
          </button>
        </div>
      </main>
    </div>
  );
};
