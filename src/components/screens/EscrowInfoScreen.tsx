import React from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import {
  ArrowLeft,
  ShieldCheck,
  Lock,
  Truck,
  KeyRound,
  CheckCircle2,
  Store,
  AlertTriangle,
  Globe2,
  ArrowRight,
} from 'lucide-react';

export const EscrowInfoScreen: React.FC = () => {
  const { navigateTo } = useApp();

  const steps = [
    {
      num: '01',
      title: 'Place Order & Pay into Escrow Vault',
      desc: 'When you buy any product on Naznet Market, your wallet payment is locked inside Naznet’s protected Escrow Vault — NEVER released directly to the seller yet.',
      icon: Lock,
      color: 'from-purple-600 to-indigo-600',
    },
    {
      num: '02',
      title: 'Receive Your 6-Digit Secret Key',
      desc: 'Immediately after payment, Naznet generates a unique 6-digit Secret Key inside My Orders. Never share this code before inspecting your item.',
      icon: KeyRound,
      color: 'from-amber-500 to-orange-600',
    },
    {
      num: '03',
      title: 'Delivery or Free Shop Pickup',
      desc: 'Your verified seller dispatches to your state or prepares your item for FREE pickup at their physical shop / market stall.',
      icon: Truck,
      color: 'from-blue-500 to-cyan-600',
    },
    {
      num: '04',
      title: 'Inspect & Release Escrow Payment',
      desc: 'Confirm the item matches your order, then hand over your 6-digit Secret Key. Only then are the funds released to the seller’s wallet.',
      icon: CheckCircle2,
      color: 'from-emerald-500 to-teal-600',
    },
  ];

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#130826] text-white font-sans">
      <PhoneStatusBar dark={true} />

      {/* Header */}
      <header className="px-4 py-3 bg-[#1a0b33] border-b border-purple-900/50 flex items-center gap-3 sticky top-0 z-20 shadow-md">
        <button
          type="button"
          onClick={() => navigateTo('market')}
          className="w-8 h-8 rounded-full bg-purple-900/60 border border-purple-700/50 flex items-center justify-center text-purple-200 hover:bg-purple-800 transition cursor-pointer shrink-0"
          aria-label="Back to Market"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="text-sm font-black text-white flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>100% Escrow Protection</span>
          </h1>
          <p className="text-[10px] text-purple-300 truncate">
            How Naznet keeps your money safe until delivery
          </p>
        </div>
        <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0">
          Secret Key Delivery
        </span>
      </header>

      <main className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Hero Card */}
        <div className="p-4 rounded-3xl bg-gradient-to-br from-[#2a134d] via-[#221040] to-[#170a2a] border border-purple-600/40 shadow-lg space-y-2.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-black uppercase tracking-wider">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Buyer Guarantee</span>
          </div>
          <h2 className="text-base font-black text-white leading-snug">
            Buy from Verified Merchants, Companies, Factories &amp; Farms Across Nigeria
          </h2>
          <p className="text-xs text-purple-200 leading-relaxed">
            Your money is held safely in escrow and released <strong className="text-white">ONLY</strong> when you physically inspect your goods and give the seller your 6-digit Secret Key.
          </p>
        </div>

        {/* Step-by-step How It Works */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-black uppercase tracking-wider text-purple-300 px-1">
            How Escrow Works
          </h3>
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.num}
                className="p-3.5 rounded-2xl bg-[#1f0e3d] border border-purple-800/50 flex items-start gap-3 shadow-sm"
              >
                <div
                  className={`w-9 h-9 rounded-xl bg-gradient-to-br ${step.color} flex items-center justify-center text-white shrink-0 shadow-md`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-black text-amber-400">STEP {step.num}</span>
                    <span className="text-xs font-black text-white">{step.title}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-purple-200/90 leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Dispute & Refund Protection */}
        <div className="p-3.5 rounded-2xl bg-amber-950/30 border border-amber-500/30 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-[11px] text-amber-100 leading-relaxed">
            <strong className="text-amber-300 block mb-0.5">Didn’t receive your item or item is faulty?</strong>
            Do NOT share your 6-digit Secret Key. Open a dispute inside <strong>My Orders</strong> and Naznet Admin will freeze the payout and refund your wallet in full after review.
          </div>
        </div>

        {/* CTAs */}
        <div className="grid grid-cols-2 gap-2.5 pt-1 pb-4">
          <button
            type="button"
            onClick={() => navigateTo('market')}
            className="py-3 px-3 rounded-2xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer active:scale-[0.98]"
          >
            <Store className="w-4 h-4" />
            <span>Back to Market</span>
          </button>
          <button
            type="button"
            onClick={() => navigateTo('explore_nigeria')}
            className="py-3 px-3 rounded-2xl bg-purple-700 hover:bg-purple-600 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer active:scale-[0.98]"
          >
            <Globe2 className="w-4 h-4" />
            <span>Explore Nigeria</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </main>
    </div>
  );
};
