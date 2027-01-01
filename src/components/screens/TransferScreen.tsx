import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  ArrowLeft,
  Send,
  Clock,
  Search,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ShieldCheck,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { TransactionPinModal } from '../common/TransactionPinModal';
import {
  DEFAULT_WALLET_SETTINGS,
  WalletTransferSwapSettings,
  createIdempotencyKey,
  executeWalletTransfer,
  fetchWalletBalancesAndSettings,
  lookupTransferRecipient,
  type TransferExecuteResult,
} from '../../lib/walletTransferSwap';

interface VerifiedRecipient {
  id: string;
  uid: string;
  name: string;
  maskedEmail: string;
  maskedPhone: string;
}

type TransferStep = 'form' | 'confirm' | 'success';

export const TransferScreen: React.FC = () => {
  const {
    user,
    goBack,
    navigateTo,
    fetchUserTransactionsFromSupabase,
    refreshAllBalancesFromServer,
  } = useApp();

  const [step, setStep] = useState<TransferStep>('form');
  const [vtuBalance, setVtuBalance] = useState<number>(Number(user?.walletBalance || 0));
  const [hasPinSet, setHasPinSet] = useState<boolean>(true);
  const [settings, setSettings] = useState<WalletTransferSwapSettings>(DEFAULT_WALLET_SETTINGS);
  const [isLoadingMeta, setIsLoadingMeta] = useState(true);

  const [identifier, setIdentifier] = useState('');
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [recipient, setRecipient] = useState<VerifiedRecipient | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const [amountInput, setAmountInput] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [showPinModal, setShowPinModal] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const idempotencyKeyRef = useRef<string>(createIdempotencyKey('TRF'));
  const [receipt, setReceipt] = useState<TransferExecuteResult | null>(null);

  const loadWalletInfo = useCallback(async () => {
    setIsLoadingMeta(true);
    try {
      const snap = await fetchWalletBalancesAndSettings();
      if (snap.success) {
        setVtuBalance(snap.vtuBalance);
        setHasPinSet(snap.hasPinSet);
        setSettings(snap.settings);
      }
    } finally {
      setIsLoadingMeta(false);
    }
  }, []);

  useEffect(() => {
    loadWalletInfo();
  }, [loadWalletInfo]);

  useEffect(() => {
    if (typeof user?.walletBalance === 'number') {
      setVtuBalance(Math.max(0, Math.round(user.walletBalance)));
    }
  }, [user?.walletBalance]);

  const parsedAmount = Math.round(Number(amountInput) || 0);
  const fee = 0;
  const totalDebit = parsedAmount + fee;
  const balanceAfter = Math.max(0, vtuBalance - totalDebit);

  const handleLookup = async () => {
    const clean = identifier.trim();
    if (!clean || clean.length < 3) {
      setLookupError('Enter a valid UID, email address, or phone number.');
      return;
    }
    setLookupError(null);
    setFormError(null);
    setRecipient(null);
    setIsLookingUp(true);
    try {
      const res = await lookupTransferRecipient(clean);
      if (res.success && res.recipient) {
        setRecipient(res.recipient);
        idempotencyKeyRef.current = createIdempotencyKey('TRF');
      } else {
        setLookupError(res.message || 'No account found.');
      }
    } catch (err: any) {
      setLookupError(err?.message || 'Unable to verify recipient right now.');
    } finally {
      setIsLookingUp(false);
    }
  };

  const handleReviewTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!recipient) {
      setFormError('Please look up and verify the recipient first.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount < settings.minTransferAmount) {
      setFormError(`Minimum transfer amount is ₦${settings.minTransferAmount.toLocaleString('en-NG')}.`);
      return;
    }
    if (parsedAmount > settings.maxPerTransfer) {
      setFormError(`Maximum per transfer is ₦${settings.maxPerTransfer.toLocaleString('en-NG')}.`);
      return;
    }
    if (parsedAmount > vtuBalance) {
      setFormError(`Insufficient VTU Wallet balance (₦${vtuBalance.toLocaleString('en-NG')}).`);
      return;
    }
    if (!hasPinSet) {
      navigateTo('set_pin');
      return;
    }
    idempotencyKeyRef.current = createIdempotencyKey('TRF');
    setStep('confirm');
  };

  const handleVerifyPinAndSend = async (pin: string): Promise<{ ok: boolean; error?: string }> => {
    if (!recipient || isSending) {
      return { ok: false, error: 'Transfer already in progress.' };
    }
    setIsSending(true);
    setFormError(null);
    try {
      const res = await executeWalletTransfer({
        recipientId: recipient.id,
        amount: parsedAmount,
        note: note.trim(),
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
      // Refetch authoritative server balances BEFORE showing success screen
      const freshSnap = await refreshAllBalancesFromServer({ force: true });
      if (freshSnap && typeof freshSnap.vtuBalance === 'number') {
        setVtuBalance(freshSnap.vtuBalance);
      } else if (typeof res.senderNewBalance === 'number') {
        setVtuBalance(res.senderNewBalance);
      }
      setReceipt({
        ...res,
        senderNewBalance: freshSnap?.vtuBalance ?? res.senderNewBalance,
      });
      setStep('success');
      if (user?.id) {
        fetchUserTransactionsFromSupabase(user.id, user.phoneNumber).catch(() => {});
      }
      return { ok: true };
    } catch (err: any) {
      const msg = err?.message || 'Transfer failed. No funds were debited.';
      setFormError(msg);
      return { ok: false, error: msg };
    } finally {
      setIsSending(false);
    }
  };

  const handleReset = () => {
    setStep('form');
    setIdentifier('');
    setRecipient(null);
    setAmountInput('');
    setNote('');
    setLookupError(null);
    setFormError(null);
    setReceipt(null);
    idempotencyKeyRef.current = createIdempotencyKey('TRF');
    loadWalletInfo();
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button
          type="button"
          onClick={() => (step === 'confirm' ? setStep('form') : goBack())}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Transfer Funds</h1>
        <button
          type="button"
          onClick={() => navigateTo('transactions')}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition cursor-pointer"
        >
          <Clock className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* VTU Balance Banner */}
        <div className="rounded-3xl bg-gradient-to-br from-[#6B21A8] via-[#7E22CE] to-[#AF2EBF] text-white p-4 shadow-md">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-purple-200 flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5" />
                <span>VTU Wallet Balance</span>
              </p>
              <p className="text-2xl font-black mt-1 tracking-tight font-mono">
                {isLoadingMeta ? '—' : `₦${vtuBalance.toLocaleString('en-NG')}`}
              </p>
            </div>
            <div className="text-right text-[10px] text-purple-100 space-y-0.5">
              <p className="font-bold">Fee: ₦0 (Free)</p>
              <p>Min: ₦{settings.minTransferAmount.toLocaleString('en-NG')}</p>
              <p>Max: ₦{settings.maxPerTransfer.toLocaleString('en-NG')}</p>
            </div>
          </div>
          <p className="mt-2 pt-2 border-t border-white/15 text-[10px] text-purple-100">
            Daily limit: ₦{settings.dailyTransferLimit.toLocaleString('en-NG')} • Instant Naznet-to-Naznet transfer
          </p>
        </div>

        {/* STEP 1: FORM */}
        {step === 'form' && (
          <form onSubmit={handleReviewTransfer} className="space-y-4">
            {/* Recipient Lookup */}
            <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs space-y-3">
              <label className="block text-xs font-black text-slate-800">
                Recipient (UID, Email, or Phone)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    if (recipient) setRecipient(null);
                    setLookupError(null);
                  }}
                  placeholder="e.g. NAZ-1234, email, or 080..."
                  className="flex-1 min-w-0 px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                />
                <button
                  type="button"
                  onClick={handleLookup}
                  disabled={isLookingUp || identifier.trim().length < 3}
                  className="px-4 py-2.5 rounded-2xl bg-[#AF2EBF] hover:bg-[#9723a6] disabled:opacity-50 text-white text-xs font-black flex items-center gap-1.5 shrink-0 transition cursor-pointer"
                >
                  {isLookingUp ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  <span>Verify</span>
                </button>
              </div>

              {lookupError && (
                <div className="flex items-start gap-2 rounded-2xl bg-rose-50 border border-rose-200 p-2.5 text-[11px] font-semibold text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{lookupError}</span>
                </div>
              )}

              {recipient && (
                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-black text-emerald-950 truncate">{recipient.name}</p>
                    <p className="text-[10px] font-mono text-emerald-800">UID: {recipient.uid}</p>
                    <p className="text-[10px] text-emerald-700 truncate">
                      {[recipient.maskedPhone, recipient.maskedEmail].filter(Boolean).join(' • ')}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Amount & Note */}
            <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs space-y-3">
              <div>
                <label className="block text-xs font-black text-slate-800 mb-1.5">
                  Amount (₦)
                </label>
                <input
                  type="number"
                  min={settings.minTransferAmount}
                  step={1}
                  value={amountInput}
                  onChange={(e) => {
                    setAmountInput(e.target.value);
                    setFormError(null);
                  }}
                  placeholder={`Minimum ₦${settings.minTransferAmount}`}
                  className="w-full px-3.5 py-3 rounded-2xl bg-slate-50 border border-slate-200 text-base font-black font-mono text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                />
                <div className="grid grid-cols-4 gap-2 mt-2">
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

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Note (Optional)
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="What is this transfer for?"
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                />
              </div>

              {parsedAmount >= settings.minTransferAmount && (
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 space-y-1 text-[11px]">
                  <div className="flex justify-between text-slate-600">
                    <span>Transfer Amount</span>
                    <span className="font-mono font-bold text-slate-900">
                      ₦{parsedAmount.toLocaleString('en-NG')}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Transfer Fee</span>
                    <span className="font-mono font-bold text-emerald-700">₦0</span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-slate-200 font-black text-slate-900">
                    <span>Remaining VTU Balance</span>
                    <span className="font-mono">₦{balanceAfter.toLocaleString('en-NG')}</span>
                  </div>
                </div>
              )}
            </div>

            {formError && (
              <div className="flex items-start gap-2 rounded-2xl bg-rose-50 border border-rose-200 p-3 text-xs font-semibold text-rose-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={!recipient || parsedAmount < settings.minTransferAmount || isSending}
              className="w-full py-3.5 rounded-2xl bg-[#AF2EBF] hover:bg-[#9723a6] disabled:opacity-50 text-white text-sm font-black shadow-lg shadow-purple-900/20 flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>Continue to Confirm</span>
            </button>
          </form>
        )}

        {/* STEP 2: CONFIRMATION */}
        {step === 'confirm' && recipient && (
          <div className="space-y-4">
            <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs space-y-3">
              <div className="flex items-center gap-2 text-purple-700">
                <ShieldCheck className="w-5 h-5" />
                <h2 className="text-sm font-black">Confirm Transfer Details</h2>
              </div>

              <div className="rounded-2xl bg-purple-50 border border-purple-100 p-4 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-purple-700">
                  Amount to Send
                </p>
                <p className="text-3xl font-black font-mono text-slate-900 mt-1">
                  ₦{parsedAmount.toLocaleString('en-NG')}
                </p>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Recipient Name</span>
                  <span className="font-black text-slate-900 text-right">{recipient.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Recipient UID</span>
                  <span className="font-mono font-bold text-slate-800">{recipient.uid}</span>
                </div>
                {recipient.maskedPhone && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Phone</span>
                    <span className="font-mono text-slate-700">{recipient.maskedPhone}</span>
                  </div>
                )}
                {recipient.maskedEmail && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Email</span>
                    <span className="font-mono text-slate-700">{recipient.maskedEmail}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Fee</span>
                  <span className="font-mono font-bold text-emerald-700">₦0</span>
                </div>
                {note.trim() && (
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-500 shrink-0">Note</span>
                    <span className="text-slate-800 font-semibold text-right">{note.trim()}</span>
                  </div>
                )}
                <div className="pt-2 border-t border-slate-100 flex justify-between font-black">
                  <span className="text-slate-700">Balance After Transfer</span>
                  <span className="font-mono text-slate-900">
                    ₦{balanceAfter.toLocaleString('en-NG')}
                  </span>
                </div>
              </div>
            </div>

            {formError && (
              <div className="flex items-start gap-2 rounded-2xl bg-rose-50 border border-rose-200 p-3 text-xs font-semibold text-rose-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isSending}
                onClick={() => setStep('form')}
                className="py-3 rounded-2xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-black transition cursor-pointer"
              >
                Edit
              </button>
              <button
                type="button"
                disabled={isSending}
                onClick={() => setShowPinModal(true)}
                className="py-3 rounded-2xl bg-[#AF2EBF] hover:bg-[#9723a6] disabled:opacity-50 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-lg shadow-purple-900/20 transition cursor-pointer"
              >
                {isSending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>{isSending ? 'Sending...' : 'Enter PIN & Send'}</span>
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: SUCCESS */}
        {step === 'success' && receipt && (
          <div className="bg-white rounded-3xl p-6 border border-emerald-200 shadow-sm space-y-4 text-center">
            <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div>
              <h2 className="text-base font-black text-slate-900">Transfer Successful</h2>
              <p className="text-xs text-slate-500 mt-1">{receipt.message}</p>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-left space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Reference</span>
                <span className="font-mono font-bold text-slate-900">{receipt.reference}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Recipient</span>
                <span className="font-bold text-slate-900">{receipt.receiverName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Amount</span>
                <span className="font-mono font-black text-emerald-700">
                  ₦{Number(receipt.amount || parsedAmount).toLocaleString('en-NG')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Fee</span>
                <span className="font-mono font-bold text-slate-800">₦{Number(receipt.fee || 0)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200 font-black">
                <span className="text-slate-700">New VTU Balance</span>
                <span className="font-mono text-slate-900">
                  ₦{Number(receipt.senderNewBalance ?? balanceAfter).toLocaleString('en-NG')}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={handleReset}
                className="py-3 rounded-2xl bg-purple-50 hover:bg-purple-100 text-[#AF2EBF] text-xs font-black transition cursor-pointer"
              >
                New Transfer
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
        )}
      </div>

      <TransactionPinModal
        isOpen={showPinModal}
        onClose={() => setShowPinModal(false)}
        onSuccess={() => {}}
        onVerifyPin={handleVerifyPinAndSend}
        title="Confirm Transfer"
        details={`Transfer Out to ${recipient?.name || ''}`}
        amount={parsedAmount}
        recipient={recipient ? `${recipient.name} (${recipient.uid})` : undefined}
      />
    </div>
  );
};
