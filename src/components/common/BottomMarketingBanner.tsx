import React from 'react';
import { ShieldCheck, Zap, Headphones, DollarSign, Users } from 'lucide-react';
import { NaznetLogo } from './NaznetLogo';

export const BottomMarketingBanner: React.FC = () => {
  return (
    <div className="w-full bg-white border-t border-slate-200/80 shadow-md py-4 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6">
        {/* Features row */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 sm:gap-6 w-full md:w-auto">
          {/* Fast & Reliable */}
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-100/70 text-[#4F2EBF] flex items-center justify-center shrink-0">
              <Zap className="w-5 h-5 fill-[#4F2EBF]" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-slate-900 leading-tight">Fast & Reliable</h4>
              <p className="text-[10px] text-slate-500 leading-snug">Instant top-ups & bill payments</p>
            </div>
          </div>

          {/* Secure Payments */}
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-100/70 text-blue-600 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-slate-900 leading-tight">Secure Payments</h4>
              <p className="text-[10px] text-slate-500 leading-snug">Your security is our priority</p>
            </div>
          </div>

          {/* 24/7 Support */}
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-100/70 text-indigo-600 flex items-center justify-center shrink-0">
              <Headphones className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-slate-900 leading-tight">24/7 Support</h4>
              <p className="text-[10px] text-slate-500 leading-snug">We are always here to help</p>
            </div>
          </div>

          {/* Best Rates */}
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-100/70 text-[#4F2EBF] flex items-center justify-center shrink-0">
              <DollarSign className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-slate-900 leading-tight">Best Rates</h4>
              <p className="text-[10px] text-slate-500 leading-snug">Enjoy the lowest prices</p>
            </div>
          </div>

          {/* Trusted Platform */}
          <div className="flex items-center gap-2.5 col-span-2 sm:col-span-1">
            <div className="w-9 h-9 rounded-xl bg-emerald-100/70 text-emerald-600 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-slate-900 leading-tight">Trusted Platform</h4>
              <p className="text-[10px] text-slate-500 leading-snug">Thousands of happy users</p>
            </div>
          </div>
        </div>

        {/* Right Naznet Data Sub brand mark */}
        <div className="shrink-0 flex items-center gap-3 pl-4 border-t md:border-t-0 md:border-l border-slate-200">
          <NaznetLogo size="md" />
        </div>
      </div>
    </div>
  );
};
