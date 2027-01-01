import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Wallet,
  ShoppingBag,
  ArrowRight,
  Ban,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { TransactionPinModal } from '../common/TransactionPinModal';
import {
  DEFAULT_WALLET_SETTINGS,
  WalletTransferSwapSettings,
  createIdempotencyKey,
  executeWalletSwap,
  fetchWalletBalancesAndSettings,
  type SwapExecuteResult,
} from '../../lib/walletTransferSwap';

type SwapDirection = 'vtu_to_easybuy' | 'easybuy_to_vtu';

export const SwapWalletScreen: React.FC = () => {
  const {
    user,
    goBack,
    navigateTo,
    fetchUserTransactionsFromSupabase,
    refreshAllBalancesFromServer,
  } = useApp();

  const [direction, setDirection] = useState<SwapDirection>('vtu_to_easybuy');
  const [vtuBalance, setVtuBalance] = useState<number>(Number(user?.walletBalance || 0));
  const [easyBuyBalance, setEasyBuyBalance] = useState<number>(
    Number(user?.easyBuyBalance ?? user?.saleCredit?.easyBuyBalance ?? 0)
  );
  const [hasPinSet, setHasPinSet] = useState<boolean>(true);
  const [settings, setSettings] = useState<WalletTransferSwapSettings>(DEFAULT_WALLET_SETTINGS);
  const [isLoadingMeta, setIsLoadingMeta] = useState(true);

  const [amountInput, setAmountInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [showPinModal, setShowPinModal] = useState(false);
  const [isSwapping, setIsSwapping] = useState(false);
  const [receipt, setReceipt] = useState<SwapExecuteResult | null>(null);
  const idempotencyKeyRef = useRef<string>(createIdempotencyKey('SWP'));

  const loadBalances = useCallback(async () => {
    setIsLoadingMeta(true);
    try {
      const snap = await fetchWalletBalancesAndSettings();
      if (snap.success) {
        setVtuBalance(snap.vtuBalance);
        setEasyBuyBalance(snap.easyBuyBalance);
        setHasPinSet(snap.hasPinSet);
        setSettings(snap.settings);
      }
    } finally {
      setIsLoadingMeta(false);
    }
  }, []);

  useEffect(() => {
    loadBalances();
  }, [loadBalances]);

  useEffect(() => {
    if (typeof user?.walletBalance === 'number') {
      setVtuBalance(Math.max(0, Math.round(user.walletBalance)));
    }
  }, [user?.walletBalance]);

  useEffect(() => {
    const serverEb = user?.easyBuyBalance ?? user?.saleCredit?.easyBuyBalance;
    if (typeof serverEb === 'number') {
      setEasyBuyBalance(Math.max(0, Math.round(serverEb)));
    }
  }, [user?.easyBuyBalance, user?.saleCredit?.easyBuyBalance]);

  const isDirectionEnabled =
    direction === 'vtu_to_easybuy'
      ? settings.swapVtuToEasyBuyEnabled
      : settings.swapEasyBuyToVtuEnabled;

  const sourceBalance = direction === 'vtu_to_easybuy' ? vtuBalance : easyBuyBalance;
  const sourceLabel = direction === 'vtu_to_easybuy' ? 'VTU Wallet' : 'EasyBuy Wallet';
  const targetLabel = direction === 'vtu_to_easybuy' ? 'EasyBuy Wallet' : 'VTU Wallet';

  const parsedAmount = Math.round(Number(amountInput) || 0);
  const resultingVtu =
    direction === 'vtu_to_easybuy'
      ? Math.max(0, vtuBalance - parsedAmount)
      : vtuBalance + parsedAmount;
  const resultingEasyBuy =
    direction === 'vtu_to_easybuy'
      ? easyBuyBalance + parsedAmount
      : Math.max(0, easyBuyBalance - parsedAmount);

  const handleToggleDirection = () => {
    setDirection((prev) => (prev === 'vtu_to_easybuy' ? 'easybuy_to_vtu' : 'vtu_to_easybuy'));
    setFormError(null);
    idempotencyKeyRef.current = createIdempotencyKey('SWP');
  };

  const handleContinue = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!isDirectionEnabled) {
      setFormError(`${sourceLabel} → ${targetLabel} swap is currently disabled by Admin.`);
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount < settings.swapMinAmount) {
      setFormError(`Minimum swap amount is ₦${settings.swapMinAmount.toLocaleString('en-NG')}.`);
      return;
    }
    if (parsedAmount > sourceBalance) {
      setFormError(`Insufficient ${sourceLabel} balance (₦${sourceBalance.toLocaleString('en-NG')}).`);
      return;
    }
    if (!hasPinSet) {
      navigateTo('set_pin');
      return;
    }
    idempotencyKeyRef.current = createIdempotencyKey('SWP');
    setShowPinModal(true);
  };

  const handleVerifyPinAndSwap = async (pin: string): Promise<{ ok: boolean; error?: string }> => {
    if (isSwapping) return { ok: false, error: 'Swap already in progress.' };
    setIsSwapping(true);
    setFormError(null);
    try {
      const res = await executeWalletSwap({
        direction,
        amount: parsedAmount,
        pin,
        idempotencyKey: idempotencyKeyRef.current,
      });
      if (!res.success) {
        if (res.code === 'PIN_NOT_SET') {
          setShowPinModal(false);
          navigateTo('set_pin');
        }
        setFormError(res.message);
        return { ok: false, error: res.message };
      }
      // Refetch authoritative server balances (including any immediate auto-deduct) BEFORE showing success
      const freshSnap = await refreshAllBalancesFromServer({ force: true });
      const resolvedVtuAfter =
        freshSnap && typeof freshSnap.vtuBalance === 'number'
          ? freshSnap.vtuBalance
          : res.vtuAfter;
      const resolvedEbAfter =
        freshSnap && typeof freshSnap.easyBuyBalance === 'number'
          ? freshSnap.easyBuyBalance
          : res.easyBuyAfter;
      if (typeof resolvedVtuAfter === 'number') setVtuBalance(resolvedVtuAfter);
      if (typeof resolvedEbAfter === 'number') setEasyBuyBalance(resolvedEbAfter);
      setReceipt({
        ...res,
        vtuAfter: resolvedVtuAfter,
        easyBuyAfter: resolvedEbAfter,
      });
      if (user?.id) {
        fetchUserTransactionsFromSupabase(user.id, user.phoneNumber).catch(() => {});
      }
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || 'Wallet swap failed. No funds were moved.';
      setFormError(msg);
      return { ok: false, error: msg };
    } finally {
      setIsSwapping(false);
    }
  };

  const handleReset = () => {
    setReceipt(null);
    setAmountInput('');
    setFormError(null);
    idempotencyKeyRef.current = createIdempotencyKey('SWP');
    loadBalances();
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button
          type="button"
          onClick={goBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Swap Wallet</h1>
        <button
          type="button"
          onClick={() => navigateTo('transactions')}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition cursor-pointer"
        >
          <Clock className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Both Live Balances */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-3xl bg-gradient-to-br from-[#6B21A8] to-[#AF2EBF] text-white p-3.5 shadow-sm">
            <p className="text-[10px] font-bold uppercase tracking-wider text-purple-200 flex items-center gap-1">
              <Wallet className="w-3 h-3" />
              <span>VTU Wallet</span>
            </p>
            <p className="text-lg font-black font-mono mt-1">
              {isLoadingMeta ? '—' : `₦${vtuBalance.toLocaleString('en-NG')}`}
            </p>
          </div>
          <div className="rounded-3xl bg-gradient-to-br from-emerald-700 to-teal-600 text-white p-3.5 shadow-sm">
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-100 flex items-center gap-1">
              <ShoppingBag className="w-3 h-3" />
              <span>EasyBuy Wallet</span>
            </p>
            <p className="text-lg font-black font-mono mt-1">
              {isLoadingMeta ? '—' : `₦${easyBuyBalance.toLocaleString('en-NG')}`}
            </p>
          </div>
        </div>

        {receipt ? (
          <div className="bg-white rounded-3xl p-6 border border-emerald-200 shadow-sm space-y-4 text-center">
            <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div>
              <h2 className="text-base font-black text-slate-900">Swap Completed</h2>
              <p className="text-xs text-slate-500 mt-1">{receipt.message}</p>
            </div>
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-left space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Reference</span>
                <span className="font-mono font-bold text-slate-900">{receipt.reference}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Direction</span>
                <span className="font-bold text-slate-900">
                  {receipt.fromWallet} → {receipt.toWallet}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Amount</span>
                <span className="font-mono font-black text-emerald-700">
                  ₦{Number(receipt.amount || parsedAmount).toLocaleString('en-NG')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Rate / Fee</span>
                <span className="font-mono font-bold text-slate-800">1:1 • ₦0 Fee</span>
              </div>
              <div className="pt-2 border-t border-slate-200 space-y-1">
                <div className="flex justify-between font-bold">
                  <span className="text-slate-600">New VTU Wallet</span>
                  <span className="font-mono text-purple-700">
                    ₦{Number(receipt.vtuAfter ?? vtuBalance).toLocaleString('en-NG')}
                  </span>
                </div>
                <div className="flex justify-between font-bold">
                  <span className="text-slate-600">New EasyBuy Wallet</span>
                  <span className="font-mono text-emerald-700">
                    ₦{Number(receipt.easyBuyAfter ?? easyBuyBalance).toLocaleString('en-NG')}
                  </span>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={handleReset}
                className="py-3 rounded-2xl bg-purple-50 hover:bg-purple-100 text-[#AF2EBF] text-xs font-black transition cursor-pointer"
              >
                Swap Again
              </button>
              <button
                type="button"
                onClick={() => navigateTo('transactions')}
                className="py-3 rounded-2xl bg-[#AF2EBF] hover:bg-[#9723a6] text-white text-xs font-black transition cursor-pointer"
              >
                View History
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleContinue} className="space-y-4">
            {/* Direction Selector */}
            <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-slate-800">Swap Direction</span>
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                  1:1 • ₦0 Fee
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDirection('vtu_to_easybuy');
                    setFormError(null);
                    idempotencyKeyRef.current = createIdempotencyKey('SWP');
                  }}
                  className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                    direction === 'vtu_to_easybuy'
                      ? 'bg-purple-50 border-[#AF2EBF] text-purple-950'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  } ${!settings.swapVtuToEasyBuyEnabled ? 'opacity-60' : ''}`}
                >
                  <p className="text-[10px] font-black uppercase">VTU → EasyBuy</p>
                  <p className="text-[10px] mt-0.5 opacity-80">Move to installment wallet</p>
                  {!settings.swapVtuToEasyBuyEnabled && (
                    <span className="inline-flex items-center gap-1 mt-1 text-[9px] font-black text-rose-600">
                      <Ban className="w-2.5 h-2.5" /> Disabled
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDirection('easybuy_to_vtu');
                    setFormError(null);
                    idempotencyKeyRef.current = createIdempotencyKey('SWP');
                  }}
                  className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                    direction === 'easybuy_to_vtu'
                      ? 'bg-emerald-50 border-emerald-600 text-emerald-950'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  } ${!settings.swapEasyBuyToVtuEnabled ? 'opacity-60' : ''}`}
                >
                  <p className="text-[10px] font-black uppercase">EasyBuy → VTU</p>
                  <p className="text-[10px] mt-0.5 opacity-80">Move to bills & data wallet</p>
                  {!settings.swapEasyBuyToVtuEnabled && (
                    <span className="inline-flex items-center gap-1 mt-1 text-[9px] font-black text-rose-600">
                      <Ban className="w-2.5 h-2.5" /> Disabled
                    </span>
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={handleToggleDirection}
                className="w-full py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>Switch Direction</span>
              </button>
            </div>

            {/* Amount */}
            <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-black text-slate-800">Amount to Swap (₦)</label>
                <button
                  type="button"
                  onClick={() => {
                    setAmountInput(String(Math.floor(sourceBalance)));
                    setFormError(null);
                  }}
                  className="text-[10px] font-black text-[#AF2EBF] hover:underline cursor-pointer"
                >
                  Max: ₦{sourceBalance.toLocaleString('en-NG')}
                </button>
              </div>
              <input
                type="number"
                min={settings.swapMinAmount}
                step={1}
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setFormError(null);
                }}
                placeholder={`Minimum ₦${settings.swapMinAmount}`}
                className="w-full px-3.5 py-3 rounded-2xl bg-slate-50 border border-slate-200 text-base font-black font-mono text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
              />
              <div className="grid grid-cols-4 gap-2">
                {[500, 1000, 2000, 5000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setAmountInput(String(preset));
                      setFormError(null);
                    }}
                    className="py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-[#AF2EBF] text-[11px] font-black transition cursor-pointer"
                  >
                    ₦{preset.toLocaleString('en-NG')}
                  </button>
                ))}
              </div>
            </div>

            {/* Resulting Balances Preview */}
            <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs space-y-2.5 text-xs">
              <p className="font-black text-slate-800">Resulting Balances Preview</p>
              <div className="flex items-center justify-between bg-slate-50 rounded-2xl p-3">
                <span className="font-bold text-slate-600">VTU Wallet</span>
                <span className="font-mono font-bold text-slate-900 flex items-center gap-1.5">
                  <span className="text-slate-400">₦{vtuBalance.toLocaleString('en-NG')}</span>
                  <ArrowRight className="w-3 h-3 text-slate-400" />
                  <span
                    className={
                      direction === 'vtu_to_easybuy' && parsedAmount > 0
                        ? 'text-rose-600 font-black'
                        : 'text-emerald-700 font-black'
                    }
                  >
                    ₦{resultingVtu.toLocaleString('en-NG')}
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between bg-slate-50 rounded-2xl p-3">
                <span className="font-bold text-slate-600">EasyBuy Wallet</span>
                <span className="font-mono font-bold text-slate-900 flex items-center gap-1.5">
                  <span className="text-slate-400">₦{easyBuyBalance.toLocaleString('en-NG')}</span>
                  <ArrowRight className="w-3 h-3 text-slate-400" />
                  <span
                    className={
                      direction === 'easybuy_to_vtu' && parsedAmount > 0
                        ? 'text-rose-600 font-black'
                        : 'text-emerald-700 font-black'
                    }
                  >
                    ₦{resultingEasyBuy.toLocaleString('en-NG')}
                  </span>
                </span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-500 pt-1">
                <span>Exchange Rate: 1:1</span>
                <span>Fee: ₦0</span>
              </div>
            </div>

            {!isDirectionEnabled && (
              <div className="flex items-start gap-2 rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs font-semibold text-amber-800">
                <Ban className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {sourceLabel} → {targetLabel} swap is currently turned off by Admin.
                </span>
              </div>
            )}

            {formError && (
              <div className="flex items-start gap-2 rounded-2xl bg-rose-50 border border-rose-200 p-3 text-xs font-semibold text-rose-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={
                !isDirectionEnabled ||
                parsedAmount < settings.swapMinAmount ||
                parsedAmount > sourceBalance ||
                isSwapping
              }
              className="w-full py-3.5 rounded-2xl bg-[#AF2EBF] hover:bg-[#9723a6] disabled:opacity-50 text-white text-sm font-black shadow-lg shadow-purple-900/20 flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {isSwapping ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowLeftRight className="w-4 h-4" />
              )}
              <span>{isSwapping ? 'Swapping...' : 'Confirm Swap'}</span>
            </button>
          </form>
        )}
      </div>

      <TransactionPinModal
        isOpen={showPinModal}
        onClose={() => setShowPinModal(false)}
        onSuccess={() => {}}
        onVerifyPin={handleVerifyPinAndSwap}
        title="Confirm Wallet Swap"
        details={`${sourceLabel} → ${targetLabel}`}
        amount={parsedAmount}
      />
    </div>
  );
};
