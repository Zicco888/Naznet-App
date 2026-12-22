import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { Check, Share2, Copy, CheckCheck, Home } from 'lucide-react';

export const SuccessScreen: React.FC = () => {
  const { lastTransaction, transactions, user, navigateTo } = useApp();
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  const tx: {
    id: string | number;
    type: string;
    title: string;
    service?: string;
    details?: string;
    amount: number;
    status: string;
    reference?: string;
    date: string;
    phone?: string;
    token?: string;
    units?: string;
    pins?: Array<{ pin: string; serial: string }>;
    method?: string;
    newBalance?: number;
    metadata?: Record<string, any>;
  } = (lastTransaction as any) || (transactions && transactions.length > 0 ? transactions[0] : null) || {
    id: `NAZ${Date.now()}`,
    type: 'transaction',
    title: 'Transaction Successful',
    service: 'Naznet VTU Service',
    details: 'Processed Successfully',
    amount: 0,
    status: 'Successful',
    reference: `NAZ${Date.now()}`,
    date: new Date().toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }),
    phone: user.phoneNumber || (user as any).phone || '',
    token: undefined,
  };

  const txTypeLower = String(tx.type || '').toLowerCase();
  const isPaystackDeposit = ['deposit', 'fund_wallet'].includes(txTypeLower);

  const resolvedPins: Array<{ pin: string; serial: string }> = Array.isArray(tx.pins)
    ? tx.pins
    : Array.isArray(tx.metadata?.pins)
    ? tx.metadata.pins
    : [];

  const resolvedUnits = tx.units || tx.metadata?.units || '';

  const displayNewBalance =
    typeof tx.newBalance === 'number' ? tx.newBalance : Number(user.walletBalance || 0);

  const copyReceiptDetails = () => {
    const pinsText =
      resolvedPins.length > 0
        ? resolvedPins
            .map(
              (p, i) =>
                `PIN #${i + 1}: ${p.pin}${p.serial ? ` | Serial: ${p.serial}` : ''}`
            )
            .join('\n') + '\n'
        : tx.token
        ? `Token/PIN: ${tx.token}${resolvedUnits ? ` (${resolvedUnits})` : ''}\n`
        : '';

    const text = `--- NAZNET RECEIPT ---\nStatus: ${tx.status || 'Successful'}\nService: ${tx.service}\nDetails: ${tx.details}\nAmount: ₦${tx.amount.toLocaleString()}\nMethod: ${tx.method || 'Naznet Wallet'}\nNew Wallet Balance: ₦${displayNewBalance.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\nReference: ${tx.reference}\nDate: ${tx.date}\n${pinsText}Seamless Connections.`;
    navigator.clipboard.writeText(text);
    setCopiedReceipt(true);
    setTimeout(() => setCopiedReceipt(false), 2000);
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-gradient-to-b from-[#180C3D] via-[#211152] to-[#140A33] text-white p-5 overflow-y-auto">
      <PhoneStatusBar dark />

      {/* Center Success Mark */}
      <div className="flex flex-col items-center text-center mt-3 mb-4">
        <div className="relative mb-3">
          <div className="w-20 h-20 rounded-full bg-emerald-500/20 flex items-center justify-center animate-pulse">
            <div className="w-14 h-14 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-lg shadow-emerald-500/40">
              <Check className="w-8 h-8 stroke-[3]" />
            </div>
          </div>
        </div>

        <h2 className="text-xl font-black text-white tracking-tight">
          {isPaystackDeposit ? 'Payment Successful - Naznet Balance Updated' : 'Transaction Successful!'}
        </h2>
        <p className="text-xs text-purple-200/80 mt-1">Your transaction was completed.</p>
      </div>

      {/* Details Card */}
      <div className="bg-white/10 backdrop-blur-md rounded-3xl p-5 border border-white/15 shadow-2xl space-y-3.5 text-xs text-purple-100">
        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <span className="text-purple-300 font-medium">Service</span>
          <span className="font-bold text-white">{tx.service}</span>
        </div>

        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <span className="text-purple-300 font-medium">Plan / Description</span>
          <span className="font-bold text-white text-right max-w-[60%]">{tx.details}</span>
        </div>

        {tx.phone && (
          <div className="flex items-center justify-between pb-2 border-b border-white/10">
            <span className="text-purple-300 font-medium">Phone Number</span>
            <span className="font-mono font-bold text-white">{tx.phone}</span>
          </div>
        )}

        {resolvedPins.length > 0 ? (
          <div className="p-3 bg-purple-950/60 rounded-xl border border-purple-400/30 space-y-2">
            <span className="text-[10px] text-purple-300 uppercase tracking-wider font-bold block text-center">
              Exam PIN & Serial Details
            </span>
            {resolvedPins.map((entry, idx) => (
              <div key={idx} className="bg-white/5 rounded-lg p-2 space-y-1 text-left">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-purple-300 font-bold">PIN #{idx + 1}</span>
                  <span className="font-mono font-black text-xs text-amber-300">{entry.pin}</span>
                </div>
                {entry.serial && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-purple-300 font-bold">Serial</span>
                    <span className="font-mono font-bold text-[11px] text-white">{entry.serial}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : tx.token ? (
          <div className="p-3 bg-purple-950/60 rounded-xl border border-purple-400/30 text-center">
            <span className="text-[10px] text-purple-300 uppercase tracking-wider font-bold block mb-1">
              {txTypeLower === 'electricity' ? 'Meter Token Generated' : 'Token / PIN Generated'}
            </span>
            <div className="flex items-center justify-center gap-2">
              <span className="font-mono font-black text-sm text-amber-300 tracking-wider break-all">
                {tx.token}
              </span>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(tx.token || '');
                  setCopiedToken(true);
                  setTimeout(() => setCopiedToken(false), 2000);
                }}
                className="text-purple-200 hover:text-white shrink-0"
                title="Copy Token"
              >
                {copiedToken ? <CheckCheck className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
            {resolvedUnits && (
              <span className="block text-[10px] text-emerald-300 font-bold mt-1">
                Units: {resolvedUnits}
              </span>
            )}
          </div>
        ) : null}

        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <span className="text-purple-300 font-medium">Amount</span>
          <span className="font-black text-white text-sm">
            ₦{tx.amount.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>

        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <span className="text-purple-300 font-medium">Payment Method</span>
          <span className="font-bold text-emerald-300">{tx.method || 'Naznet Wallet'}</span>
        </div>

        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <span className="text-purple-300 font-medium">New Wallet Balance</span>
          <span className="font-black text-emerald-300 text-sm">
            ₦{displayNewBalance.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>

        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <span className="text-purple-300 font-medium">Reference</span>
          <span className="font-mono text-[11px] font-bold text-purple-200">{tx.reference}</span>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-purple-300 font-medium">Date</span>
          <span className="font-medium text-white text-[11px]">{tx.date}</span>
        </div>
      </div>

      {/* Buttons */}
      <div className="mt-6 space-y-3 pb-4">
        <button
          onClick={() => navigateTo('home')}
          className="w-full py-3.5 rounded-2xl bg-[#4F2EBF] hover:bg-[#4323A8] text-white font-black text-sm shadow-xl shadow-purple-950/50 active:scale-[0.99] transition flex items-center justify-center gap-2 cursor-pointer"
        >
          <Home className="w-4 h-4" />
          <span>Back to Home</span>
        </button>

        <button
          onClick={copyReceiptDetails}
          className="w-full py-3 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/20 text-white font-bold text-xs active:scale-[0.99] transition flex items-center justify-center gap-2 cursor-pointer"
        >
          {copiedReceipt ? (
            <>
              <CheckCheck className="w-4 h-4 text-emerald-400" />
              <span>Receipt Copied to Clipboard!</span>
            </>
          ) : (
            <>
              <Share2 className="w-4 h-4" />
              <span>Share Receipt</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
