import React from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { ArrowRight } from 'lucide-react';

export const SplashScreen: React.FC = () => {
  const { navigateTo, user } = useApp();

  return (
    <div className="relative flex flex-col justify-between h-full min-h-[640px] bg-white text-slate-900 p-6 overflow-hidden select-none">
      <PhoneStatusBar />

      {/* Center Branding with official uploaded Naznet Datasub logo large on white */}
      <div className="flex-1 flex flex-col items-center justify-center text-center my-auto">
        <img
          src="/naznet-logo.png"
          alt="Naznet Datasub"
          draggable={false}
          className="w-56 h-56 sm:w-64 sm:h-64 object-contain rounded-[44px] shadow-2xl shadow-orange-500/20 bg-white mb-5 select-none"
        />

        <p className="text-[#FF6A00] font-black text-xs tracking-[0.2em] uppercase">
          Seamless Connections
        </p>

        <p className="text-xs text-slate-500 mt-2 max-w-[260px] leading-relaxed font-medium">
          Affordable Data Bundles, Instant Airtime, Utility Bills &amp; EasyBuy Installments.
        </p>
      </div>

      {/* Bottom Loading Indicator & Action */}
      <div className="flex flex-col items-center gap-3.5 pb-6 z-10">
        <div className="flex items-center gap-2">
          <div className="w-2.5 h-2.5 rounded-full bg-[#FF6A00] animate-bounce [animation-delay:-0.3s]" />
          <div className="w-2.5 h-2.5 rounded-full bg-[#2A1191] animate-bounce [animation-delay:-0.15s]" />
          <div className="w-2.5 h-2.5 rounded-full bg-[#FF6A00] animate-bounce" />
          <span className="text-xs font-bold tracking-wider text-slate-600 ml-1">Loading...</span>
        </div>

        <button
          type="button"
          onClick={() => navigateTo(user?.id || user?.phoneNumber ? 'home' : 'auth')}
          className="w-full max-w-xs py-3.5 px-6 rounded-2xl bg-[#FF6A00] hover:bg-[#e55f00] text-white font-extrabold text-sm shadow-xl shadow-orange-500/30 active:scale-[0.98] transition flex items-center justify-center gap-2 cursor-pointer"
        >
          <span>Get Started</span>
          <ArrowRight className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => navigateTo('auth')}
          className="text-xs text-[#2A1191] hover:text-[#FF6A00] underline font-bold cursor-pointer"
        >
          Sign in or Register with referral
        </button>
      </div>
    </div>
  );
};
