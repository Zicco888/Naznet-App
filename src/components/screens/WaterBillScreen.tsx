import React from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { ArrowLeft, Droplets, Home } from 'lucide-react';

export const WaterBillScreen: React.FC = () => {
  const { goBack, navigateTo } = useApp();

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button
          onClick={goBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Water Bill</h1>
        <div className="w-8" />
      </div>

      <div className="flex-1 flex flex-col items-center justify-center px-6 text-center space-y-4">
        <div className="w-16 h-16 rounded-3xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
          <Droplets className="w-8 h-8" />
        </div>
        <div className="space-y-1.5 max-w-xs">
          <h2 className="text-base font-black text-slate-900">Water Bill Currently Unavailable</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Water utility payments are not active at the moment. Use Buy Data, Airtime, Electricity, Cable TV, or Exam PIN for instant live delivery.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigateTo('home')}
          className="px-6 py-3 rounded-2xl bg-[#4F2EBF] hover:bg-[#4323A8] text-white text-xs font-bold shadow-md transition inline-flex items-center gap-2 cursor-pointer"
        >
          <Home className="w-4 h-4" />
          <span>Back to Home</span>
        </button>
      </div>
    </div>
  );
};
