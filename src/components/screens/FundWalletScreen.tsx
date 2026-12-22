import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ArrowLeft,
  Building2,
  Copy,
  Check,
  CheckCircle2,
  ShieldCheck,
  RefreshCw,
  Clock,
  Sparkles,
  CreditCard,
  ArrowRight,
  Hash,
  Landmark,
  Info,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  fetchMyVirtualAccountsSnapshot,
  provisionMyVirtualAccounts,
  isLegacyTestDva,
  UserVirtualAccountsInfo,
  VirtualAccountDeposit,
  PaystackCheckoutChannel,
} from '../../lib/virtualAccounts';
import {
  updateUserBalance,
  syncCurrentUserVirtualAccount,
} from '../../utils/userStorage';
import { CardPaymentModal } from '../fund_wallet/CardPaymentModal';

interface ConfettiPiece {
  id: number;
  left: number;
  delay: number;
  color: string;
}

const CONFETTI_COLORS = ['#10B981', '#00C3F7', '#F59E0B', '#EC4899', '#3B82F6', '#A855F7'];

export const FundWalletScreen: React.FC = () => {
  const {
    user,
    navigateTo,
    fetchSupabaseUserData,
    fetchUserTransactionsFromSupabase,
  } = useApp();

  const [vaAccount, setVaAccount] = useState<UserVirtualAccountsInfo | null>(null);
  const [liveBalance, setLiveBalance] = useState<number>(user.walletBalance || 0);
  const [paystackDeposits, setPaystackDeposits] = useState<VirtualAccountDeposit[]>([]);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const [paystackPublicKey, setPaystackPublicKey] = useState<string>('');
  const [naznetAbsorbFee, setNaznetAbsorbFee] = useState<boolean>(true);
  const [showCheckoutModal, setShowCheckoutModal] = useState<boolean>(false);
  const [checkoutChannel, setCheckoutChannel] = useState<PaystackCheckoutChannel>('card');
  const [amountInput, setAmountInput] = useState<string>('1000');
  const [paymentMethodError, setPaymentMethodError] = useState<string | null>(null);
  const dvaSectionRef = useRef<HTMLDivElement | null>(null);

  // Copy feedback
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Arrival celebration popup + confetti
  const [creditPopup, setCreditPopup] = useState<{
    amount: number;
    reference?: string;
    title?: string;
    subtitle?: string;
  } | null>(null);
  const [confetti, setConfetti] = useState<ConfettiPiece[]>([]);
  const knownDepositIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef<boolean>(false);

  const triggerConfettiAndPopup = useCallback(
    (amount: number, title?: string, subtitle?: string, reference?: string) => {
      setCreditPopup({ amount, title, subtitle, reference });
      const pieces: ConfettiPiece[] = Array.from({ length: 28 }, (_, idx) => ({
        id: Date.now() + idx,
        left: Math.round(Math.random() * 96) + 2,
        delay: Math.round(Math.random() * 450),
        color: CONFETTI_COLORS[idx % CONFETTI_COLORS.length],
      }));
      setConfetti(pieces);
      setTimeout(() => {
        setConfetti([]);
      }, 3600);
    },
    []
  );

  const loadSnapshot = useCallback(
    async () => {
      try {
        const snap = await fetchMyVirtualAccountsSnapshot();
        if (!snap) return;

        setVaAccount(snap.account);
        setLiveBalance(snap.walletBalance);
        const deposits =
          snap.paystackDeposits.length > 0 ? snap.paystackDeposits : snap.recentDeposits;
        setPaystackDeposits(deposits || []);
        setPaystackPublicKey(String(snap.paystackPublicKey || ''));
        setNaznetAbsorbFee(snap.naznetAbsorbFee !== false);

        // Single Source of Truth sync when a REAL Paystack DVA is active
        if (
          snap.account?.paystack_account_number &&
          !isLegacyTestDva(
            snap.account.paystack_account_number,
            snap.account.paystack_bank_name,
            snap.account.paystack_account_name
          )
        ) {
          syncCurrentUserVirtualAccount({
            userId: user.id,
            paystack_account_number: snap.account.paystack_account_number,
            paystack_bank_name: snap.account.paystack_bank_name,
            paystack_account_name: snap.account.paystack_account_name,
            paystack_bank_id: snap.account.paystack_bank_id ?? null,
          });
        }

        // Detect newly arrived Paystack webhook deposits for live celebration popup
        const currentIds = new Set(deposits.map((d) => d.reference || d.id));
        if (initializedRef.current) {
          const newlyArrived = deposits.find(
            (d) => !knownDepositIdsRef.current.has(d.reference || d.id) && d.status === 'success'
          );
          if (newlyArrived) {
            triggerConfettiAndPopup(
              newlyArrived.netAmount,
              'Payment Successful - Naznet Balance Updated',
              `+₦${newlyArrived.netAmount.toLocaleString()} credited via Paystack`,
              newlyArrived.reference
            );
            const idKey = user.phoneNumber || user.email || user.id;
            if (idKey) updateUserBalance(idKey, snap.walletBalance);
            window.dispatchEvent(
              new CustomEvent('naznet_wallet_credited', {
                detail: { newBalance: snap.walletBalance, deposit: newlyArrived },
              })
            );
            if (user.id) {
              fetchSupabaseUserData(user.id).catch(() => {});
              fetchUserTransactionsFromSupabase(user.id, user.phoneNumber).catch(() => {});
            }
          }
        }
        knownDepositIdsRef.current = currentIds;
        initializedRef.current = true;
      } catch {
        // non-blocking
      }
    },
    [
      fetchSupabaseUserData,
      fetchUserTransactionsFromSupabase,
      triggerConfettiAndPopup,
      user.email,
      user.id,
      user.phoneNumber,
    ]
  );

  // Single non-blocking initial load on mount
  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  // SINGLE SOURCE OF TRUTH: Paystack Dedicated Virtual Account from server/user object (scrub any legacy test DVA)
  const fallbackHolderName = `NAZNET - ${(user.fullName || 'USER').toUpperCase()}`;
  const rawPaystackAccNum = String(
    vaAccount?.paystackDVA?.accountNumber ||
      vaAccount?.paystack_account_number ||
      user.paystackDVA?.accountNumber ||
      user.paystack_account_number ||
      ''
  ).trim();
  const rawPaystackBankName = String(
    vaAccount?.paystackDVA?.bankName ||
      vaAccount?.paystack_bank_name ||
      user.paystackDVA?.bankName ||
      user.paystack_bank_name ||
      ''
  ).trim();
  const rawPaystackAccName = String(
    vaAccount?.paystackDVA?.accountName ||
      vaAccount?.paystack_account_name ||
      user.paystackDVA?.accountName ||
      user.paystack_account_name ||
      ''
  ).trim();
  const isLegacyDva = isLegacyTestDva(rawPaystackAccNum, rawPaystackBankName, rawPaystackAccName);
  const paystackAccNum = isLegacyDva ? '' : rawPaystackAccNum;
  const isPaystackReady = paystackAccNum.length >= 10;
  const paystackBankName = isPaystackReady ? rawPaystackBankName || 'Wema Bank' : '';
  const paystackAccName = isPaystackReady ? rawPaystackAccName || fallbackHolderName : '';

  // Poll for incoming bank transfer webhooks when DVA is active
  useEffect(() => {
    if (!isPaystackReady) return;
    const interval = setInterval(() => {
      void loadSnapshot();
    }, 10000);
    return () => clearInterval(interval);
  }, [isPaystackReady, loadSnapshot]);

  // Keep liveBalance in sync if context updates
  useEffect(() => {
    if (typeof user.walletBalance === 'number') {
      setLiveBalance(user.walletBalance);
    }
  }, [user.walletBalance]);

  const handleManualRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    setRefreshNote(null);
    try {
      if (!isPaystackReady) {
        const res = await provisionMyVirtualAccounts({
          userId: user.id,
          fullName: user.fullName,
          email: user.email,
          phone: user.phoneNumber,
          manualRetry: true,
        }).catch(() => null);

        if (
          res?.paystack_account_number &&
          !isLegacyTestDva(
            res.paystack_account_number,
            res.paystack_bank_name,
            res.paystack_account_name
          )
        ) {
          setVaAccount(res);
          syncCurrentUserVirtualAccount({
            userId: user.id,
            paystack_account_number: res.paystack_account_number,
            paystack_bank_name: res.paystack_bank_name,
            paystack_account_name: res.paystack_account_name,
            paystack_bank_id: res.paystack_bank_id ?? null,
          });
          setRefreshNote('Paystack Virtual Account activated!');
        } else {
          setRefreshNote(
            res?.paystack_error ||
              'Virtual Account pending activation — use Card, USSD, or Bank Paystack Checkout.'
          );
        }
      }
      await loadSnapshot();
      if (user.id) {
        await fetchSupabaseUserData(user.id).catch(() => {});
        await fetchUserTransactionsFromSupabase(user.id, user.phoneNumber).catch(() => {});
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleCopy = (key: string, text: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const handleCardPaymentSuccess = async (
    amount: number,
    newBalance: number | undefined,
    reference: string
  ) => {
    if (reference) {
      knownDepositIdsRef.current.add(reference);
    }
    const updatedBal = typeof newBalance === 'number' ? newBalance : liveBalance + amount;
    setLiveBalance(updatedBal);
    const idKey = user.phoneNumber || user.email || user.id;
    if (idKey) updateUserBalance(idKey, updatedBal);
    window.dispatchEvent(
      new CustomEvent('naznet_wallet_credited', {
        detail: { newBalance: updatedBal, reference },
      })
    );
    triggerConfettiAndPopup(
      amount,
      'Payment Successful - Naznet Balance Updated',
      `₦${amount.toLocaleString()} credited via Paystack`,
      reference
    );
    await loadSnapshot();
    if (user.id) {
      fetchSupabaseUserData(user.id).catch(() => {});
      fetchUserTransactionsFromSupabase(user.id, user.phoneNumber).catch(() => {});
    }
  };

  const openCheckoutWithChannel = (channel: PaystackCheckoutChannel) => {
    setPaymentMethodError(null);
    const parsedAmt = Math.round(Number(amountInput) || 0);
    if (!Number.isFinite(parsedAmt) || parsedAmt < 100) {
      setPaymentMethodError('Enter an amount of at least ₦100 to fund your Naznet Balance.');
      return;
    }
    setCheckoutChannel(channel);
    setShowCheckoutModal(true);
  };

  const handleBankTransferOption = () => {
    setPaymentMethodError(null);
    if (isPaystackReady) {
      dvaSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      openCheckoutWithChannel('bank_transfer');
    }
  };

  const formatDate = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toLocaleString('en-NG', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="min-h-screen bg-[#150826] text-white pb-24 relative overflow-x-hidden">
      {/* Confetti Celebration Layer */}
      {confetti.length > 0 && (
        <div className="fixed inset-0 pointer-events-none z-50 overflow-hidden">
          {confetti.map((c) => (
            <span
              key={c.id}
              style={{
                left: `${c.left}%`,
                backgroundColor: c.color,
                animationDelay: `${c.delay}ms`,
              }}
              className="absolute -top-4 w-2.5 h-4 rounded-sm animate-bounce opacity-90"
            />
          ))}
        </div>
      )}

      {/* Payment Receipt & Success Popup */}
      {creditPopup && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-gradient-to-br from-emerald-600 to-teal-700 border border-emerald-300/40 rounded-3xl p-6 text-center shadow-2xl space-y-3">
            <div className="w-14 h-14 mx-auto rounded-full bg-white/20 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8 text-white" />
            </div>
            <p className="text-[11px] uppercase tracking-widest text-emerald-100 font-bold">
              Paystack Receipt • Verified
            </p>
            <h3 className="text-lg font-extrabold text-white leading-snug">
              {creditPopup.title || 'Payment Successful - Naznet Balance Updated'}
            </h3>
            <p className="text-xs text-emerald-100">
              {creditPopup.subtitle || `₦${creditPopup.amount.toLocaleString()} credited to Naznet Wallet`}
            </p>
            <div className="bg-black/20 rounded-2xl p-3 text-left text-xs space-y-1.5 border border-white/15">
              <div className="flex justify-between">
                <span className="text-emerald-100/80">Amount Credited</span>
                <span className="font-extrabold text-white">₦{creditPopup.amount.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-emerald-100/80">New Naznet Balance</span>
                <span className="font-extrabold text-white">
                  ₦{liveBalance.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
              {creditPopup.reference && (
                <div className="flex justify-between gap-2">
                  <span className="text-emerald-100/80">Reference</span>
                  <span className="font-mono text-[10.5px] text-white truncate max-w-[160px]">
                    {creditPopup.reference}
                  </span>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setCreditPopup(null)}
              className="w-full py-2.5 rounded-xl bg-white text-emerald-800 font-extrabold text-sm hover:bg-emerald-50 transition cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="bg-gradient-to-r from-[#2D1050] via-[#3A1668] to-[#2D1050] border-b border-purple-800/60 px-4 py-4 sticky top-0 z-30">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition cursor-pointer"
              aria-label="Back to Home"
            >
              <ArrowLeft className="w-5 h-5 text-white" />
            </button>
            <div>
              <h1 className="text-base font-extrabold text-white leading-tight">Fund Naznet Balance</h1>
              <p className="text-[11px] text-purple-200/80">
                Paystack LIVE • For Data, Airtime, Cable &amp; Electricity ONLY
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-purple-100 flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Checking...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      <div className="max-w-xl mx-auto px-4 pt-5 space-y-5">
        {/* Live Wallet Balance Banner */}
        <div className="bg-gradient-to-br from-[#2B144A] to-[#1D0C36] border border-purple-700/50 rounded-3xl p-4 flex items-center justify-between gap-3 shadow-lg">
          <div>
            <p className="text-[11px] font-semibold text-purple-300 uppercase tracking-wider">
              Naznet Balance (For Data &amp; Bills)
            </p>
            <p className="text-2xl font-extrabold text-white mt-0.5">
              ₦{liveBalance.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className="text-[10.5px] text-emerald-300 mt-1 font-medium">
              VTU Wallet ONLY • EasyBuy installments remain separate on Monnify
            </p>
          </div>
          <div className="text-right space-y-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10px] font-bold">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              Paystack LIVE
            </span>
          </div>
        </div>

        {/* AMOUNT INPUT + 4 PAYSTACK PAYMENT OPTIONS */}
        <div className="rounded-3xl p-5 border shadow-2xl space-y-4 bg-gradient-to-br from-[#063654] via-[#0A4D75] to-[#082A44] border-cyan-400/50">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-400/20 text-emerald-100 border border-emerald-300/40">
                Paystack LIVE Checkout
              </span>
              <h2 className="text-lg font-extrabold text-white mt-2">
                Enter Amount &amp; Choose Payment Method
              </h2>
              <p className="text-xs text-cyan-100/85 mt-0.5">
                Instant server-verified wallet funding for Data, Airtime, Cable TV &amp; Electricity.
              </p>
            </div>
            <div className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 bg-cyan-400/20 border border-cyan-300/40">
              <CreditCard className="w-5 h-5 text-cyan-200" />
            </div>
          </div>

          {/* Amount Input */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-cyan-200/90 mb-1.5">
              Amount to Fund (₦)
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-black text-cyan-200 text-base">
                ₦
              </span>
              <input
                type="number"
                min={100}
                max={5000000}
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setPaymentMethodError(null);
                }}
                placeholder="1000"
                className="w-full pl-9 pr-4 py-3 rounded-2xl bg-black/30 border border-cyan-300/40 text-white font-black text-base focus:outline-none focus:border-white"
              />
            </div>

            <div className="grid grid-cols-4 gap-2 mt-2">
              {['500', '1000', '2000', '5000'].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => {
                    setAmountInput(amt);
                    setPaymentMethodError(null);
                  }}
                  className={`py-2 rounded-xl text-xs font-extrabold border transition cursor-pointer ${
                    amountInput === amt
                      ? 'bg-white text-[#082A44] border-white shadow-md'
                      : 'bg-white/10 hover:bg-white/20 text-white border-white/15'
                  }`}
                >
                  ₦{Number(amt).toLocaleString()}
                </button>
              ))}
            </div>
          </div>

          {paymentMethodError && (
            <div className="p-2.5 rounded-xl bg-rose-500/20 border border-rose-300/40 text-rose-100 text-xs font-bold">
              {paymentMethodError}
            </div>
          )}

          {/* 4 Payment Options: Card, Bank Transfer (Paystack Virtual Account), USSD, Bank */}
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-cyan-200/90">
              Select Payment Option
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => openCheckoutWithChannel('card')}
                className="p-3 rounded-2xl bg-white text-[#051D2E] hover:bg-cyan-50 text-left shadow-lg transition cursor-pointer flex items-center gap-2.5"
              >
                <div className="w-9 h-9 rounded-xl bg-cyan-500/15 text-[#0077B6] flex items-center justify-center shrink-0">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-black block">Card</span>
                  <span className="text-[10px] text-slate-600 font-semibold block truncate">
                    Visa, Mastercard, Verve
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={handleBankTransferOption}
                className="p-3 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-left transition cursor-pointer flex items-center gap-2.5"
              >
                <div className="w-9 h-9 rounded-xl bg-emerald-400/20 text-emerald-200 flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-black block">Bank Transfer</span>
                  <span className="text-[10px] text-cyan-100/80 font-semibold block truncate">
                    Paystack Virtual Account
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => openCheckoutWithChannel('ussd')}
                className="p-3 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-left transition cursor-pointer flex items-center gap-2.5"
              >
                <div className="w-9 h-9 rounded-xl bg-amber-400/20 text-amber-200 flex items-center justify-center shrink-0">
                  <Hash className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-black block">USSD</span>
                  <span className="text-[10px] text-cyan-100/80 font-semibold block truncate">
                    Pay with Bank USSD
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => openCheckoutWithChannel('bank')}
                className="p-3 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-left transition cursor-pointer flex items-center gap-2.5"
              >
                <div className="w-9 h-9 rounded-xl bg-purple-400/20 text-purple-200 flex items-center justify-center shrink-0">
                  <Landmark className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-black block">Bank</span>
                  <span className="text-[10px] text-cyan-100/80 font-semibold block truncate">
                    Pay with Bank App
                  </span>
                </div>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => openCheckoutWithChannel('all')}
            className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-[#00C3F7] to-[#0BA4DB] hover:brightness-105 active:scale-[0.99] text-[#051D2E] font-black text-sm shadow-xl shadow-cyan-950/40 flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <span>Continue to Paystack Checkout</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 text-[11px] text-cyan-100/85 bg-black/20 px-3 py-2.5 rounded-xl border border-white/10">
            <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
            <span>
              Secured by Paystack LIVE Checkout • Balance updates automatically once Paystack verifies payment.
            </span>
          </div>
        </div>

        {/* PAYSTACK DEDICATED VIRTUAL ACCOUNT SECTION */}
        <div ref={dvaSectionRef}>
          {isPaystackReady ? (
            <div className="rounded-3xl p-5 border shadow-xl space-y-4 bg-gradient-to-br from-[#062C43] via-[#0B3B59] to-[#082238] border-cyan-500/40">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-cyan-400/20 text-cyan-200 border border-cyan-400/40">
                      Paystack Virtual Account • LIVE
                    </span>
                    {naznetAbsorbFee && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-200 border border-emerald-400/40">
                        ₦0 Fee to You
                      </span>
                    )}
                  </div>
                  <h2 className="text-lg font-extrabold text-white mt-2">
                    Fund Naznet Wallet via this Account - Paystack
                  </h2>
                </div>
                <div className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 bg-cyan-400/20 border border-cyan-300/30">
                  <Building2 className="w-6 h-6 text-cyan-200" />
                </div>
              </div>

              <div className="bg-black/25 border border-white/10 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-300/80 font-bold">
                      Bank Name
                    </p>
                    <p className="text-sm font-extrabold text-white">{paystackBankName}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy('paystack_bank', paystackBankName)}
                    className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === 'paystack_bank' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-300" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Bank</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="h-px bg-white/10" />

                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-300/80 font-bold">
                      Account Number
                    </p>
                    <p className="text-2xl font-mono font-black tracking-widest text-white">
                      {paystackAccNum}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy('paystack_num', paystackAccNum)}
                    className="px-3 py-2 rounded-xl bg-white text-slate-900 hover:bg-slate-100 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-md"
                  >
                    {copiedKey === 'paystack_num' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Number</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="h-px bg-white/10" />

                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80 font-bold">
                    Account Name
                  </p>
                  <p className="text-xs font-bold text-slate-100 mt-0.5">{paystackAccName}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  handleCopy(
                    'paystack_all',
                    `Bank: ${paystackBankName}\nAccount Number: ${paystackAccNum}\nAccount Name: ${paystackAccName}`
                  )
                }
                className="w-full py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                {copiedKey === 'paystack_all' ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-300" />
                    <span>All Account Details Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copy All Details</span>
                  </>
                )}
              </button>

              <div className="space-y-2">
                <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-start gap-2 text-[11px] text-emerald-100">
                  <Sparkles className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    {naznetAbsorbFee ? (
                      <>
                        <strong>Fee: 1% capped ₦300 - Absorbed by Naznet.</strong> You send ₦100,000, you get{' '}
                        <strong>₦100,000</strong>.
                      </>
                    ) : (
                      <>
                        <strong>Paystack Transfer Fee: 1% capped at ₦300.</strong> Your wallet credits automatically on confirmation.
                      </>
                    )}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-black/20 border border-white/10 flex items-start gap-2 text-[11px] text-slate-200/90">
                  <ShieldCheck className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    Transfer from any Nigerian bank, OPay, or Kuda to this account number. Your Naznet Balance credits automatically once Paystack verifies the deposit.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-3xl p-4 border border-purple-800/60 bg-[#200E3A] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-400/25 flex items-center justify-center shrink-0">
                    <Building2 className="w-4 h-4 text-purple-300" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-white">
                      Fund Naznet Wallet via Bank Account - Paystack
                    </h3>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleManualRefresh}
                  disabled={isRefreshing}
                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold flex items-center gap-1.5 shrink-0 transition cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>{isRefreshing ? 'Generating...' : 'Generate My Account Number'}</span>
                </button>
              </div>

              <div className="p-3 rounded-2xl bg-black/25 border border-white/10 flex items-start gap-2.5 text-xs text-purple-100/90 leading-relaxed">
                <Info className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
                <p>
                  Tap <strong>Generate My Account Number</strong> above to get your dedicated Paystack Virtual Account, or pay instantly with Card, USSD, or Bank Transfer checkout.
                </p>
              </div>

              {(refreshNote || vaAccount?.paystack_error) && (
                <p className="text-[11px] text-amber-200/95 font-medium px-1">
                  {refreshNote || vaAccount?.paystack_error}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Recent Paystack Deposits List */}
        <div className="bg-[#200E3A] border border-purple-800/50 rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-purple-300" />
              <span>Recent Paystack Deposits</span>
            </h3>
            <span className="text-[11px] font-bold text-purple-300">
              {paystackDeposits.length} record{paystackDeposits.length === 1 ? '' : 's'}
            </span>
          </div>

          {paystackDeposits.length === 0 ? (
            <div className="py-6 text-center text-xs text-purple-300/70">
              No deposits yet. Choose Card, Bank Transfer, USSD, or Bank above to fund your Naznet Balance.
            </div>
          ) : (
            <div className="space-y-2.5">
              {paystackDeposits.map((dep) => {
                const isCard = dep.channel === 'card';
                return (
                  <div
                    key={dep.id || dep.reference}
                    className="p-3 rounded-2xl bg-[#160929] border border-purple-900/60 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                          {isCard ? 'Paystack Card' : 'Paystack Transfer'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            dep.status === 'success'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : dep.status === 'pending'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {dep.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-purple-300/80 mt-1 truncate">
                        {formatDate(dep.createdAt)} • Fee:{' '}
                        {dep.fee === 0 ? '₦0 (Absorbed)' : `₦${dep.fee.toLocaleString()}`}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-extrabold text-emerald-400">
                        +₦{dep.netAmount.toLocaleString()}
                      </p>
                      <p className="text-[10px] text-purple-300/70">
                        Sent: ₦{dep.grossAmount.toLocaleString()}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Paystack LIVE Checkout Modal */}
      <CardPaymentModal
        isOpen={showCheckoutModal}
        onClose={() => setShowCheckoutModal(false)}
        userEmail={user.email}
        userName={user.fullName}
        userId={user.id}
        paystackPublicKey={paystackPublicKey}
        initialAmount={amountInput}
        initialChannel={checkoutChannel}
        onSuccess={handleCardPaymentSuccess}
      />
    </div>
  );
};

