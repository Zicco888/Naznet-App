import React from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { ShieldAlert, LogOut, MessageCircle, Lock } from 'lucide-react';
import { SUPPORT_WHATSAPP_NUMBER, SUPPORT_WHATSAPP_INTL } from '../../utils/supportChatStorage';

export const FrozenAccountScreen: React.FC = () => {
  const { user, logoutFromSupabase } = useApp();

  const reason = user.frozenReason?.trim() || 'Account suspended for policy review';
  const accountRef = user.virtualAccountWema?.accountNumber || user.phoneNumber || user.email || 'Account';
  const whatsappText = `Hello Naznet Support, my account (${user.fullName || 'User'} - ${accountRef}) has been frozen. Reason: ${reason}. Please help me resolve this.`;
  const whatsappUrl = `https://wa.me/${SUPPORT_WHATSAPP_INTL}?text=${encodeURIComponent(whatsappText)}`;

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-gradient-to-b from-rose-950 via-[#1a0612] to-slate-950 text-white">
      <PhoneStatusBar />

      <div className="flex-1 flex flex-col items-center justify-center px-6 py-8 text-center">
        <div className="relative mb-6">
          <div className="w-24 h-24 rounded-full bg-rose-500/20 border-2 border-rose-500/50 flex items-center justify-center shadow-2xl shadow-rose-950/60">
            <ShieldAlert className="w-12 h-12 text-rose-400" />
          </div>
          <div className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-rose-600 border-2 border-slate-950 flex items-center justify-center">
            <Lock className="w-4 h-4 text-white" />
          </div>
        </div>

        <span className="px-3 py-1 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-black uppercase tracking-widest mb-3">
          Access Restricted
        </span>

        <h1 className="text-2xl font-black tracking-tight text-white">ACCOUNT FROZEN</h1>

        <p className="text-xs text-rose-100/90 mt-2 max-w-[290px] leading-relaxed font-medium">
          Your account has been frozen by Admin.
        </p>

        {/* Account & Reason Box */}
        <div className="w-full mt-6 bg-slate-900/90 border border-rose-500/30 rounded-3xl p-4 text-left space-y-3 shadow-xl">
          <div>
            <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">
              Account Holder
            </span>
            <p className="text-xs font-bold text-white mt-0.5">
              {user.fullName || 'Naznet Member'}{' '}
              {user.phoneNumber ? (
                <span className="font-mono text-slate-300">({user.phoneNumber})</span>
              ) : null}
            </p>
          </div>

          <div className="pt-2.5 border-t border-slate-800">
            <span className="text-[10px] uppercase font-bold tracking-wider text-rose-400 block">
              Reason
            </span>
            <p className="text-xs font-bold text-rose-200 mt-0.5 leading-relaxed">
              Reason: {reason}
            </p>
          </div>

          <div className="pt-2.5 border-t border-slate-800">
            <span className="text-[10px] uppercase font-bold tracking-wider text-emerald-400 block">
              Contact Support to resolve
            </span>
            <p className="text-xs font-bold text-slate-200 mt-0.5 font-mono">
              Support WhatsApp: {SUPPORT_WHATSAPP_NUMBER}
            </p>
          </div>
        </div>

        {/* Support WhatsApp Link + Logout Only */}
        <div className="w-full mt-6 space-y-3">
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3.5 px-4 rounded-2xl bg-[#25D366] hover:bg-[#20ba59] text-white font-black text-xs shadow-lg shadow-emerald-950/50 transition flex items-center justify-center gap-2"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Contact Support ({SUPPORT_WHATSAPP_NUMBER})</span>
          </a>

          <button
            type="button"
            onClick={() => logoutFromSupabase()}
            className="w-full py-3.5 px-4 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs shadow-lg shadow-rose-950/60 transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Logout</span>
          </button>
        </div>

        <p className="text-[10px] text-slate-500 mt-5 leading-relaxed max-w-[270px]">
          Your wallet balance, transactions, and referral records remain safely preserved while access is frozen.
        </p>
      </div>
    </div>
  );
};
