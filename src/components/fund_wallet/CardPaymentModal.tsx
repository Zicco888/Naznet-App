import React, { useState, useEffect } from 'react';
import {
  X,
  CreditCard,
  Lock,
  Loader2,
  ShieldCheck,
  ArrowRight,
  ExternalLink,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import {
  initializePaystackCardPayment,
  verifyPaystackCardPayment,
  PaystackCheckoutChannel,
} from '../../lib/virtualAccounts';

interface CardPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  userEmail: string;
  userName: string;
  userId?: string;
  paystackPublicKey?: string;
  initialAmount?: string;
  initialChannel?: PaystackCheckoutChannel;
  onSuccess: (amount: number, newBalance: number | undefined, reference: string) => void;
}

interface PaystackPopupV2Instance {
  resumeTransaction?: (
    accessCode: string,
    callbacks?: {
      onSuccess?: (transaction: { reference?: string }) => void;
      onCancel?: () => void;
      onError?: (error: { message?: string }) => void;
    }
  ) => void;
}

declare global {
  interface Window {
    PaystackPop?: (new () => PaystackPopupV2Instance) & {
      setup?: (options: {
        key: string;
        email: string;
        amount: number;
        ref: string;
        channels?: string[];
        metadata?: Record<string, unknown>;
        callback: (response: { reference?: string }) => void;
        onClose: () => void;
      }) => { openIframe: () => void };
    };
  }
}

const CHANNEL_LABELS: Record<PaystackCheckoutChannel, string> = {
  card: 'Card (Visa / Mastercard / Verve)',
  ussd: 'USSD',
  bank: 'Bank',
  bank_transfer: 'Bank Transfer',
  all: 'All Paystack Channels',
};

function loadPaystackInlineV2Script(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve(false);
      return;
    }
    if (typeof window.PaystackPop === 'function') {
      resolve(true);
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://js.paystack.co/v2/inline.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(typeof window.PaystackPop === 'function'), {
        once: true,
      });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://js.paystack.co/v2/inline.js';
    script.async = true;
    script.onload = () => resolve(typeof window.PaystackPop === 'function');
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export const CardPaymentModal: React.FC<CardPaymentModalProps> = ({
  isOpen,
  onClose,
  userEmail,
  userName,
  paystackPublicKey,
  initialAmount,
  initialChannel = 'card',
  onSuccess,
}) => {
  const [amount, setAmount] = useState(initialAmount || '1000');
  const [selectedChannel, setSelectedChannel] = useState<PaystackCheckoutChannel>(initialChannel);
  const [isInitializing, setIsInitializing] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingSession, setPendingSession] = useState<{
    reference: string;
    accessCode: string;
    authorizationUrl: string;
    amount: number;
    channel: PaystackCheckoutChannel;
  } | null>(null);

  useEffect(() => {
    if (isOpen && initialAmount) {
      setAmount(initialAmount);
    }
    if (isOpen && initialChannel) {
      setSelectedChannel(initialChannel);
    }
    if (!isOpen) {
      setErrorMessage(null);
      setStatusMessage(null);
      setPendingSession(null);
      setIsInitializing(false);
      setIsVerifying(false);
    }
  }, [isOpen, initialAmount, initialChannel]);

  if (!isOpen) return null;

  const numericAmount = Math.round(Number(amount) || 0);
  const isBusy = isInitializing || isVerifying;

  const runServerVerification = async (reference: string, expectedAmount: number) => {
    setIsVerifying(true);
    setErrorMessage(null);
    setStatusMessage('Verifying payment with Paystack...');
    try {
      const verifyRes = await verifyPaystackCardPayment(reference);
      if (verifyRes.success) {
        const creditedAmount =
          verifyRes.amount && verifyRes.amount > 0 ? verifyRes.amount : expectedAmount;
        setPendingSession(null);
        setStatusMessage(null);
        onClose();
        onSuccess(creditedAmount, verifyRes.newBalance, verifyRes.reference || reference);
      } else {
        setErrorMessage(verifyRes.message || 'Payment Not Verified - Contact Support');
        setStatusMessage(null);
      }
    } finally {
      setIsVerifying(false);
    }
  };

  const resolveSetupChannels = (ch: PaystackCheckoutChannel): string[] => {
    if (ch === 'card') return ['card'];
    if (ch === 'ussd') return ['ussd'];
    if (ch === 'bank') return ['bank'];
    if (ch === 'bank_transfer') return ['bank_transfer'];
    return ['card', 'bank', 'ussd', 'bank_transfer'];
  };

  const openInlineCheckout = async (session: {
    reference: string;
    accessCode: string;
    authorizationUrl: string;
    amount: number;
    channel: PaystackCheckoutChannel;
    publicKey?: string;
    email?: string;
    amountKobo?: number;
  }): Promise<boolean> => {
    const loaded = await loadPaystackInlineV2Script();
    if (!loaded || !window.PaystackPop) {
      return false;
    }

    try {
      // Paystack Inline v2: resumeTransaction(accessCode) opens the server-initialized LIVE checkout
      if (session.accessCode && typeof window.PaystackPop === 'function') {
        const popup = new window.PaystackPop();
        if (typeof popup?.resumeTransaction === 'function') {
          popup.resumeTransaction(session.accessCode, {
            onSuccess: (tx) => {
              const verifiedRef = tx?.reference || session.reference;
              void runServerVerification(verifiedRef, session.amount);
            },
            onCancel: () => {
              setStatusMessage(null);
            },
            onError: (err) => {
              setStatusMessage(null);
              setErrorMessage(
                err?.message ||
                  'Could not open Paystack Inline checkout. Use the Hosted Checkout button below.'
              );
            },
          });
          return true;
        }
      }

      // Fallback if v1 PaystackPop.setup is present with a LIVE public key
      const resolvedPublicKey = (session.publicKey || paystackPublicKey || '').trim();
      if (
        resolvedPublicKey &&
        resolvedPublicKey.startsWith('pk_live_') &&
        typeof window.PaystackPop.setup === 'function'
      ) {
        const handler = window.PaystackPop.setup({
          key: resolvedPublicKey,
          email: (session.email || userEmail || 'customer@naznet.ng').trim(),
          amount: session.amountKobo || session.amount * 100,
          ref: session.reference,
          channels: resolveSetupChannels(session.channel),
          callback: (response) => {
            const verifiedRef = response?.reference || session.reference;
            void runServerVerification(verifiedRef, session.amount);
          },
          onClose: () => {
            setStatusMessage(null);
          },
        });
        handler.openIframe();
        return true;
      }
    } catch {
      return false;
    }

    return false;
  };

  const handleStartPaystackCheckout = async () => {
    if (isBusy) return;
    setErrorMessage(null);

    if (!Number.isFinite(numericAmount) || numericAmount < 100) {
      setErrorMessage('Please enter an amount of at least ₦100.');
      return;
    }
    if (numericAmount > 5000000) {
      setErrorMessage('Maximum single Paystack funding amount is ₦5,000,000.');
      return;
    }

    setIsInitializing(true);
    setStatusMessage('Starting Paystack Live Checkout...');

    try {
      const initRes = await initializePaystackCardPayment(numericAmount, selectedChannel);
      if (!initRes.success || !initRes.reference) {
        setErrorMessage(initRes.message || 'Could not initialize Paystack checkout.');
        setStatusMessage(null);
        return;
      }

      const session = {
        reference: initRes.reference,
        accessCode: initRes.accessCode || '',
        authorizationUrl: initRes.authorizationUrl || '',
        amount: numericAmount,
        channel: selectedChannel,
      };
      setPendingSession(session);

      setStatusMessage('Opening Paystack Checkout...');
      const opened = await openInlineCheckout({
        ...session,
        publicKey: initRes.publicKey,
        email: initRes.email,
        amountKobo: initRes.amountKobo,
      });

      setStatusMessage(null);
      if (!opened && !session.authorizationUrl) {
        setErrorMessage('Could not load Paystack Checkout script. Please try again.');
      }
    } finally {
      setIsInitializing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl overflow-hidden border border-slate-100 animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#0BA4DB] to-[#0077B6] text-white p-4 relative">
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="absolute top-3.5 right-3.5 p-1 rounded-full bg-white/20 hover:bg-white/30 text-white transition cursor-pointer disabled:opacity-50"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
              <CreditCard className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white">Fund Wallet via Paystack</h3>
              <p className="text-[10.5px] text-cyan-100">
                Paystack LIVE • Card, USSD, Bank Transfer &amp; Bank
              </p>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 space-y-4 text-xs text-slate-700">
          {errorMessage && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-[11px] rounded-xl font-bold">
              {errorMessage}
            </div>
          )}

          {/* Amount Input & Quick Selectors */}
          <div>
            <label className="block text-[11px] font-bold text-slate-800 mb-1">
              Amount to Fund (₦)
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 font-black text-slate-400">
                ₦
              </span>
              <input
                type="number"
                min={100}
                max={5000000}
                disabled={isBusy}
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setPendingSession(null);
                  setErrorMessage(null);
                }}
                placeholder="1000"
                className="w-full pl-8 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 text-sm focus:outline-none focus:border-[#0BA4DB] focus:bg-white"
              />
            </div>
            <div className="flex gap-1.5 mt-2">
              {[500, 1000, 2000, 5000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setAmount(String(amt));
                    setPendingSession(null);
                    setErrorMessage(null);
                  }}
                  className={`flex-1 py-1.5 rounded-lg text-[10.5px] font-bold border transition cursor-pointer ${
                    Number(amount) === amt
                      ? 'bg-[#0BA4DB] text-white border-[#0BA4DB]'
                      : 'bg-slate-50 hover:bg-cyan-50 text-slate-600 border-slate-200'
                  }`}
                >
                  ₦{amt >= 1000 ? `${amt / 1000}k` : amt}
                </button>
              ))}
            </div>
          </div>

          {/* Payment Channel Selector */}
          <div>
            <label className="block text-[11px] font-bold text-slate-800 mb-1.5">
              Payment Option
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'card' as const, label: 'Card' },
                  { id: 'ussd' as const, label: 'USSD' },
                  { id: 'bank' as const, label: 'Bank' },
                  { id: 'all' as const, label: 'All' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setSelectedChannel(opt.id);
                    setPendingSession(null);
                    setErrorMessage(null);
                  }}
                  className={`py-2 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                    selectedChannel === opt.id
                      ? 'bg-[#0BA4DB] text-white border-[#0BA4DB] shadow-xs'
                      : 'bg-slate-50 hover:bg-cyan-50 text-slate-700 border-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Account Summary */}
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">Wallet Holder</span>
              <span className="font-bold text-slate-900 truncate max-w-[180px]">
                {userName || 'Naznet User'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">Receipt Email</span>
              <span className="font-semibold text-slate-700 truncate max-w-[180px]">
                {userEmail || 'customer@naznet.ng'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 font-medium">Channel</span>
              <span className="font-bold text-slate-800">{CHANNEL_LABELS[selectedChannel]}</span>
            </div>
          </div>

          {/* Hosted Checkout Fallback / Manual Verify Panel when a Paystack session is active */}
          {pendingSession && (
            <div className="p-3 rounded-2xl bg-cyan-50 border border-cyan-200 space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-cyan-900">Checkout Reference</span>
                <span className="font-mono text-[10px] font-bold text-cyan-800 truncate max-w-[165px]">
                  {pendingSession.reference}
                </span>
              </div>
              {pendingSession.authorizationUrl && (
                <a
                  href={pendingSession.authorizationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2 px-3 rounded-xl bg-white border border-cyan-300 text-cyan-900 hover:bg-cyan-100/60 font-bold text-[11px] flex items-center justify-center gap-1.5 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Paystack Hosted Checkout</span>
                </a>
              )}
              <button
                type="button"
                disabled={isBusy}
                onClick={() => runServerVerification(pendingSession.reference, pendingSession.amount)}
                className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60"
              >
                {isVerifying ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Verifying Payment...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>I&apos;ve Paid — Verify &amp; Credit Wallet</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* Security notice */}
          <div className="flex items-center gap-2 text-[10.5px] text-slate-500 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Secured by Paystack LIVE Checkout — verified server-side before crediting your Naznet Balance.
            </span>
          </div>

          {/* Primary Pay Button */}
          <div className="pt-1">
            <button
              type="button"
              disabled={isBusy || numericAmount < 100}
              onClick={handleStartPaystackCheckout}
              className="w-full h-[48px] rounded-xl bg-gradient-to-r from-[#0BA4DB] to-[#0077B6] hover:brightness-105 text-white text-xs font-extrabold transition shadow-md shadow-cyan-900/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {isBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{statusMessage || 'Processing...'}</span>
                </>
              ) : pendingSession ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Re-open Paystack Checkout</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>Pay ₦{Math.max(100, numericAmount).toLocaleString()} with Paystack</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

