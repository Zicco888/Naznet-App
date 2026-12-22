import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { BottomNav } from '../common/BottomNav';
import {
  ArrowLeft,
  Headphones,
  Mail,
  Phone,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  ExternalLink,
  ShieldCheck,
  Info,
} from 'lucide-react';

interface HelpSupportViewProps {
  onBack: () => void;
}

export const HelpSupportView: React.FC<HelpSupportViewProps> = ({ onBack }) => {
  const { navigateTo, referralSettings } = useApp();
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const faqs = [
    {
      q: 'How fast is Data & Airtime delivery?',
      a: 'Data bundles and airtime top-ups are processed instantly via direct telecom APIs. Your line is typically credited within 5 to 15 seconds.',
    },
    {
      q: 'How do I fund my Naznet wallet?',
      a: 'Open your banking app (e.g. OPay, GTBank, Zenith, Kuda) and transfer to your dedicated Paystack virtual account displayed on your Home or Fund Wallet page — Paystack credits your wallet automatically in seconds. You can also fund instantly with your debit card via Paystack Checkout.',
    },
    {
      q: 'How does the Referral program work?',
      a: referralSettings.is_active
        ? `Share your referral code (NAZ-AB12). When a friend registers and makes their first purchase, you automatically earn ₦${referralSettings.amount_per_referral.toLocaleString()}. You can withdraw once your balance reaches ₦${referralSettings.min_withdrawal.toLocaleString()}.`
        : 'Referral paused by Admin. Earnings and withdrawals will resume once re-enabled.',
    },
    {
      q: 'What if an Electricity Token does not generate?',
      a: 'If a DISCO gateway experiences momentary downtime, your token is retried automatically. You can also view generated tokens anytime under your Transactions tab.',
    },
    {
      q: 'How do I reset my Transaction PIN?',
      a: 'Go to Profile > Security (PIN & Biometrics). Enter your new 4-digit PIN, confirm, and tap Save Security Settings.',
    },
  ];

  const whatsappUrl = 'https://wa.me/2348166874297?text=Hello%20Naznet%20Support%2C%20I%20need%20help%20with%20my%20account';

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button
          type="button"
          onClick={onBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Help & Support</h1>
        <div className="w-8"></div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Support Header Card */}
        <div className="bg-gradient-to-tr from-[#4F2EBF] to-indigo-600 rounded-3xl p-5 text-white shadow-md flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
            <Headphones className="w-6 h-6 text-white" />
          </div>
          <div>
            <span className="text-[10px] font-bold text-purple-200 uppercase tracking-wider">24/7 Support Desk</span>
            <h2 className="text-sm font-black text-white">We're here to help</h2>
            <p className="text-[11px] text-purple-200 mt-0.5">
              Instant assistance via WhatsApp, Live Chat, and Email.
            </p>
          </div>
        </div>

        {/* WhatsApp Support Button */}
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full bg-[#25D366] hover:bg-[#20ba59] active:scale-[0.99] rounded-3xl p-4 text-white shadow-lg shadow-emerald-900/15 flex items-center justify-between transition group"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center">
              <MessageCircle className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-black">Chat on WhatsApp</h3>
                <span className="text-[9px] font-bold bg-white/20 px-2 py-0.5 rounded-full">
                  Online 24/7
                </span>
              </div>
              <p className="text-[10px] text-emerald-50">08166874297 • Replies under 2 mins</p>
            </div>
          </div>
          <ExternalLink className="w-4 h-4 text-white group-hover:translate-x-0.5 transition" />
        </a>

        {/* Secondary Contact Channels: In-App Live Chat & Email */}
        <div className="grid grid-cols-2 gap-3">
          {/* In-App Live Chat */}
          <div
            onClick={() => navigateTo('support')}
            className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-xs hover:border-[#4F2EBF] transition group flex flex-col justify-between cursor-pointer"
          >
            <div className="w-8 h-8 rounded-xl bg-purple-50 text-[#4F2EBF] flex items-center justify-center mb-2 group-hover:scale-105 transition">
              <MessageCircle className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-slate-900">In-App Live Chat</h4>
              <p className="text-[10px] text-slate-500 font-medium text-emerald-600">Active Now</p>
            </div>
          </div>

          {/* Email Support */}
          <a
            href="mailto:naznetdatasub@gmail.com?subject=Naznet%20Customer%20Support"
            className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-xs hover:border-[#4F2EBF] transition group flex flex-col justify-between"
          >
            <div className="w-8 h-8 rounded-xl bg-purple-50 text-[#4F2EBF] flex items-center justify-center mb-2 group-hover:scale-105 transition">
              <Mail className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-slate-900">Email Us</h4>
              <p className="text-[10px] text-slate-500 font-mono truncate">naznetdatasub@gmail.com</p>
            </div>
          </a>
        </div>

        {/* Frequently Asked Questions */}
        <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs space-y-2">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <HelpCircle className="w-4 h-4 text-[#4F2EBF]" />
            <h3 className="text-xs font-black text-slate-900">Frequently Asked Questions</h3>
          </div>

          <div className="divide-y divide-slate-100">
            {faqs.map((faq, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div key={idx} className="py-2.5">
                  <button
                    type="button"
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between text-left text-xs font-bold text-slate-800 hover:text-[#4F2EBF] transition"
                  >
                    <span>{faq.q}</span>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-[#4F2EBF] shrink-0 ml-2" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 ml-2" />
                    )}
                  </button>
                  {isOpen && (
                    <p className="text-[11px] text-slate-500 mt-2 leading-relaxed bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                      {faq.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* App Version Card */}
        <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs flex items-center justify-between text-xs">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-purple-50 text-[#4F2EBF] flex items-center justify-center">
              <Info className="w-4 h-4" />
            </div>
            <div>
              <div className="font-bold text-slate-900">Naznet Data Sub</div>
              <div className="text-[10px] text-slate-400">Version 2.4.0 (Build 2026.10)</div>
            </div>
          </div>
          <span className="text-[10px] font-bold bg-emerald-100 text-emerald-700 px-2.5 py-1 rounded-full flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 text-emerald-600" />
            Operational
          </span>
        </div>
      </div>

      <BottomNav />
    </div>
  );
};
