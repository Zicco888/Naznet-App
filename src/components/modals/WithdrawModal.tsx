import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Building2,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ArrowUpFromLine,
  Search,
  ShieldCheck,
  Clock,
  RefreshCw,
  Edit2,
  Banknote,
} from 'lucide-react';
import {
  fetchMyWithdrawalsSnapshot,
  fetchNigerianBanks,
  resolveBankAccountWithPaystack,
  saveVerifiedBankAccount,
  submitWithdrawalRequest,
  type MyWithdrawalSnapshot,
  type NigerianBankOption,
  type SavedWithdrawalBank,
  type WithdrawalRequestItem,
} from '../../lib/withdrawals';

interface WithdrawModalProps {
  isOpen: boolean;
  onClose: () => void;
  fallbackWalletBalance?: number;
  onSuccess?: (newBalance?: number) => void;
}

const QUICK_AMOUNTS = [1000, 2000, 5000, 10000];

const formatNaira = (val: number) =>
  `₦${Math.max(0, Number(val || 0)).toLocaleString('en-NG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;

const formatStatusLabel = (status: WithdrawalRequestItem['status']) => {
  switch (status) {
    case 'paid':
      return 'Success';
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    default:
      return 'Pending';
  }
};

const statusBadgeClass = (status: WithdrawalRequestItem['status']) => {
  switch (status) {
    case 'paid':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'approved':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'rejected':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    default:
      return 'bg-amber-50 text-amber-700 border-amber-200';
  }
};

export const WithdrawModal: React.FC<WithdrawModalProps> = ({
  isOpen,
  onClose,
  fallbackWalletBalance = 0,
  onSuccess,
}) => {
  const [loading, setLoading] = useState(true);
  const [snapshot, setSnapshot] = useState<MyWithdrawalSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Sub-view: 'withdraw' | 'setup_bank' | 'receipt'
  const [mode, setMode] = useState<'withdraw' | 'setup_bank' | 'receipt'>('withdraw');

  // Bank setup state
  const [banks, setBanks] = useState<NigerianBankOption[]>([]);
  const [loadingBanks, setLoadingBanks] = useState(false);
  const [bankSearch, setBankSearch] = useState('');
  const [selectedBankCode, setSelectedBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifiedName, setVerifiedName] = useState('');
  const [bankError, setBankError] = useState<string | null>(null);
  const [savingBank, setSavingBank] = useState(false);

  // Withdrawal form state
  const [amountInput, setAmountInput] = useState('');
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Receipt state
  const [receipt, setReceipt] = useState<{
    message: string;
    request: WithdrawalRequestItem;
    newBalance?: number;
  } | null>(null);

  const loadSnapshot = async (preserveMode = false) => {
    setLoading(true);
    setLoadError(null);
    const data = await fetchMyWithdrawalsSnapshot();
    if (!data) {
      setLoadError('Could not load your Naznet Wallet details. Please try again.');
      setLoading(false);
      return;
    }
    setSnapshot(data);
    if (!preserveMode) {
      setMode(data.savedBank ? 'withdraw' : 'setup_bank');
    }
    setLoading(false);
  };

  const ensureBanksLoaded = async () => {
    if (banks.length > 0 || loadingBanks) return;
    setLoadingBanks(true);
    const list = await fetchNigerianBanks();
    setBanks(list);
    setLoadingBanks(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    setWithdrawError(null);
    setBankError(null);
    setAmountInput('');
    setReceipt(null);
    loadSnapshot(false);
    ensureBanksLoaded();
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && mode === 'setup_bank') {
      ensureBanksLoaded();
    }
  }, [isOpen, mode]);

  const filteredBanks = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    if (!q) return banks;
    return banks.filter((b) => b.name.toLowerCase().includes(q));
  }, [banks, bankSearch]);

  const selectedBank = useMemo(
    () => banks.find((b) => b.code === selectedBankCode) || null,
    [banks, selectedBankCode]
  );

  if (!isOpen) return null;

  const walletBalance = snapshot ? snapshot.walletBalance : fallbackWalletBalance;
  const savedBank: SavedWithdrawalBank | null = snapshot?.savedBank || null;
  const minWithdrawal = snapshot?.minWithdrawal ?? 500;
  const maxDailyWithdrawal = snapshot?.maxDailyWithdrawal ?? 100000;
  const flatFee = snapshot?.flatFee ?? 50;
  const dailyLimitRemaining = snapshot?.dailyLimitRemaining ?? maxDailyWithdrawal;
  const remainingGoodsPayment = snapshot?.remainingGoodsPayment ?? 0;
  const history = snapshot?.withdrawals || [];

  const parsedAmount = Math.round(Number(String(amountInput).replace(/[^\d.]/g, '')) || 0);
  const netReceive = parsedAmount > flatFee ? parsedAmount - flatFee : 0;
  const balanceAfter = walletBalance - parsedAmount;

  const handleStartChangeBank = () => {
    setBankError(null);
    setVerifiedName('');
    setBankSearch('');
    setSelectedBankCode(savedBank?.bankCode || '');
    setAccountNumber(savedBank?.accountNumber || '');
    setMode('setup_bank');
  };

  const handleVerifyAccount = async () => {
    setBankError(null);
    setVerifiedName('');
    if (!selectedBankCode) {
      setBankError('Please select your bank.');
      return;
    }
    const cleanAcct = accountNumber.replace(/\D/g, '');
    if (cleanAcct.length !== 10) {
      setBankError('Enter a valid 10-digit Nigerian account number.');
      return;
    }

    setVerifying(true);
    const res = await resolveBankAccountWithPaystack({
      accountNumber: cleanAcct,
      bankCode: selectedBankCode,
      bankName: selectedBank?.name,
    });
    setVerifying(false);

    if (!res.success || !res.accountName) {
      setBankError(res.message || 'Could not verify this account number. Please check and try again.');
      return;
    }
    setVerifiedName(res.accountName);
  };

  const handleSaveBank = async () => {
    if (!selectedBank || !verifiedName) return;
    setBankError(null);
    setSavingBank(true);
    const res = await saveVerifiedBankAccount({
      accountNumber: accountNumber.replace(/\D/g, ''),
      bankCode: selectedBank.code,
      bankName: selectedBank.name,
    });
    setSavingBank(false);

    if (!res.success || !res.savedBank) {
      setBankError(res.message || 'Failed to save bank account.');
      return;
    }

    setSnapshot((prev) => (prev ? { ...prev, savedBank: res.savedBank! } : prev));
    setMode('withdraw');
  };

  const handleSubmitWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawError(null);

    if (!savedBank) {
      setMode('setup_bank');
      return;
    }
    if (walletBalance <= 0) {
      setWithdrawError('Your Naznet Balance is ₦0. Fund your Naznet Wallet before withdrawing.');
      return;
    }
    if (parsedAmount < minWithdrawal) {
      setWithdrawError(`Minimum withdrawal is ${formatNaira(minWithdrawal)}.`);
      return;
    }
    if (parsedAmount > walletBalance) {
      setWithdrawError(
        `Insufficient Naznet Balance. Available: ${formatNaira(walletBalance)}. EasyBuy Balance cannot be withdrawn.`
      );
      return;
    }
    if (parsedAmount > dailyLimitRemaining) {
      setWithdrawError(
        `Daily withdrawal limit exceeded. You can withdraw up to ${formatNaira(
          dailyLimitRemaining
        )} more today (limit: ₦100,000/day).`
      );
      return;
    }

    setSubmitting(true);
    const res = await submitWithdrawalRequest(parsedAmount);
    setSubmitting(false);

    if (!res.success || !res.request) {
      setWithdrawError(res.message || 'Could not submit withdrawal request.');
      return;
    }

    const updatedBalance =
      typeof res.newBalance === 'number' ? res.newBalance : Math.max(0, walletBalance - parsedAmount);

    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            walletBalance: updatedBalance,
            todayWithdrawn: res.todayWithdrawn ?? prev.todayWithdrawn + parsedAmount,
            dailyLimitRemaining:
              res.dailyLimitRemaining ?? Math.max(0, prev.dailyLimitRemaining - parsedAmount),
            withdrawals: [res.request!, ...prev.withdrawals],
          }
        : prev
    );

    const exactMsg =
      res.message ||
      `Withdrawal Request Sent. You will receive ₦${res.request.netAmount.toLocaleString(
        'en-NG'
      )} in your bank within 24 hours. Request ID: ${res.request.requestId}`;

    setReceipt({
      message: exactMsg,
      request: res.request,
      newBalance: updatedBalance,
    });
    setMode('receipt');
    onSuccess?.(updatedBalance);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden text-slate-800">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-gradient-to-r from-[#AF2EBF] to-[#7C3AED] text-white shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
              <ArrowUpFromLine className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className="text-sm font-black leading-tight">Withdraw Naznet Balance</h3>
              <p className="text-[10px] text-purple-100 font-medium">
                Paystack VTU Wallet Only • Fee: ₦{flatFee} flat
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition cursor-pointer"
            aria-label="Close withdraw modal"
          >
            <X className="w-4 h-4 text-white" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-[#AF2EBF]" />
              <span className="text-xs font-semibold">Loading wallet details...</span>
            </div>
          ) : loadError ? (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-center space-y-3">
              <AlertTriangle className="w-6 h-6 text-rose-500 mx-auto" />
              <p className="text-xs font-semibold text-rose-700">{loadError}</p>
              <button
                type="button"
                onClick={() => loadSnapshot(false)}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 transition inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </button>
            </div>
          ) : (
            <>
              {/* Available Balance Summary */}
              <div className="rounded-2xl bg-purple-50 border border-purple-200/80 p-3.5 flex items-center justify-between gap-3">
                <div>
                  <span className="text-[10px] font-bold text-purple-700 uppercase tracking-wider block">
                    Available Naznet Balance
                  </span>
                  <div className="text-xl font-black text-slate-900 tabular-nums mt-0.5">
                    {formatNaira(walletBalance)}
                  </div>
                  <span className="text-[10px] text-slate-500 font-medium">
                    EasyBuy Balance &amp; Goods Credit cannot be withdrawn
                  </span>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-[10px] text-slate-500 font-semibold block">Daily left</span>
                  <span className="text-xs font-black text-[#AF2EBF] tabular-nums">
                    {formatNaira(dailyLimitRemaining)}
                  </span>
                </div>
              </div>

              {/* EasyBuy Debt Warning (does NOT block withdrawal) */}
              {remainingGoodsPayment > 0 && mode !== 'receipt' && (
                <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <p className="text-[11px] font-semibold text-amber-800 leading-snug">
                    You still have Remaining Goods Payment of{' '}
                    <span className="font-black">
                      ₦{remainingGoodsPayment.toLocaleString('en-NG')}
                    </span>{' '}
                    in EasyBuy.
                  </p>
                </div>
              )}

              {/* RECEIPT VIEW */}
              {mode === 'receipt' && receipt && (
                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-5 text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-7 h-7 text-emerald-600" />
                  </div>
                  <h4 className="text-sm font-black text-emerald-900">Withdrawal Request Sent</h4>
                  <p className="text-xs font-semibold text-emerald-800 leading-relaxed">
                    {receipt.message}
                  </p>

                  <div className="bg-white rounded-xl border border-emerald-200/80 p-3 text-left space-y-1.5 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Request ID</span>
                      <span className="font-mono font-black text-slate-900">
                        {receipt.request.requestId}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Amount Deducted</span>
                      <span className="font-bold text-slate-900 tabular-nums">
                        {formatNaira(receipt.request.amount)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Withdrawal Fee</span>
                      <span className="font-bold text-rose-600 tabular-nums">
                        -{formatNaira(receipt.request.fee)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-slate-100 pt-1.5">
                      <span className="text-slate-700 font-bold">You Will Receive</span>
                      <span className="font-black text-emerald-700 tabular-nums">
                        {formatNaira(receipt.request.netAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Bank Account</span>
                      <span className="font-bold text-slate-800 text-right">
                        {receipt.request.bankName} • {receipt.request.accountNumber}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Status</span>
                      <span className="font-bold text-amber-700">Pending</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onClose}
                    className="w-full py-2.5 rounded-xl bg-[#AF2EBF] hover:bg-[#9322a2] text-white text-xs font-black transition cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              )}

              {/* BANK ACCOUNT SETUP / CHANGE VIEW */}
              {mode === 'setup_bank' && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-[#AF2EBF]" />
                      {savedBank ? 'Change Withdrawal Bank Account' : 'Add Withdrawal Bank Account'}
                    </h4>
                    {savedBank && (
                      <button
                        type="button"
                        onClick={() => setMode('withdraw')}
                        className="text-[11px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500 leading-snug">
                    Your bank account will be verified automatically via Paystack before saving.
                  </p>

                  {/* Bank Search */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-700">Bank Name</label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={bankSearch}
                        onChange={(e) => setBankSearch(e.target.value)}
                        placeholder="Search bank (e.g. GTBank, OPay, Zenith...)"
                        className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#AF2EBF]"
                      />
                    </div>
                    <select
                      value={selectedBankCode}
                      onChange={(e) => {
                        setSelectedBankCode(e.target.value);
                        setVerifiedName('');
                        setBankError(null);
                      }}
                      className="w-full px-3 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-[#AF2EBF]"
                      disabled={loadingBanks}
                    >
                      <option value="">
                        {loadingBanks ? 'Loading Nigerian banks...' : '-- Select your bank --'}
                      </option>
                      {filteredBanks.map((bank) => (
                        <option key={`${bank.code}-${bank.slug}`} value={bank.code}>
                          {bank.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Account Number */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-700">
                      10-Digit Account Number
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={10}
                        value={accountNumber}
                        onChange={(e) => {
                          setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10));
                          setVerifiedName('');
                          setBankError(null);
                        }}
                        placeholder="0123456789"
                        className="flex-1 px-3 py-2.5 text-xs font-mono font-bold tracking-wider rounded-xl border border-slate-200 focus:outline-none focus:border-[#AF2EBF]"
                      />
                      <button
                        type="button"
                        onClick={handleVerifyAccount}
                        disabled={verifying || !selectedBankCode || accountNumber.length !== 10}
                        className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-bold transition flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        {verifying ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Verifying</span>
                          </>
                        ) : (
                          <span>Verify Account</span>
                        )}
                      </button>
                    </div>
                  </div>

                  {bankError && (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-[11px] font-semibold text-rose-700">
                      {bankError}
                    </div>
                  )}

                  {verifiedName && (
                    <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 flex items-center gap-2.5">
                      <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-emerald-700 uppercase block">
                          Verified Account Name
                        </span>
                        <span className="text-xs font-black text-emerald-950 block truncate">
                          {verifiedName}
                        </span>
                        <span className="text-[10px] text-emerald-700">
                          {selectedBank?.name} • {accountNumber}
                        </span>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleSaveBank}
                    disabled={!verifiedName || savingBank}
                    className="w-full py-3 rounded-2xl bg-[#AF2EBF] hover:bg-[#9322a2] disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-black transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {savingBank ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Saving Bank Account...</span>
                      </>
                    ) : (
                      <span>Save Bank Account</span>
                    )}
                  </button>
                </div>
              )}

              {/* WITHDRAW FORM VIEW */}
              {mode === 'withdraw' && savedBank && (
                <form onSubmit={handleSubmitWithdraw} className="space-y-3.5">
                  {/* Saved Bank Display */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0">
                        <Banknote className="w-4 h-4 text-[#AF2EBF]" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">
                          Bank Account
                        </span>
                        <p className="text-xs font-black text-slate-900 truncate">
                          {savedBank.bankName} • {savedBank.accountNumber}
                        </p>
                        <p className="text-[10px] font-semibold text-emerald-700 truncate">
                          {savedBank.accountName}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleStartChangeBank}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[10px] font-bold text-[#AF2EBF] hover:bg-purple-50 flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Edit2 className="w-3 h-3" />
                      Change
                    </button>
                  </div>

                  {walletBalance <= 0 ? (
                    <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-center space-y-1.5">
                      <AlertTriangle className="w-5 h-5 text-rose-500 mx-auto" />
                      <p className="text-xs font-black text-rose-800">
                        Naznet Balance is ₦0
                      </p>
                      <p className="text-[11px] text-rose-700">
                        Fund your Naznet Wallet first before requesting a withdrawal.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Amount Input */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] font-bold text-slate-700">
                            Amount to Withdraw
                          </label>
                          <span className="text-[10px] text-slate-500 font-semibold">
                            Min {formatNaira(minWithdrawal)} • Max {formatNaira(maxDailyWithdrawal)}/day
                          </span>
                        </div>
                        <div className="relative">
                          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-black text-slate-400">
                            ₦
                          </span>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={minWithdrawal}
                            max={maxDailyWithdrawal}
                            step="1"
                            value={amountInput}
                            onChange={(e) => {
                              setAmountInput(e.target.value);
                              setWithdrawError(null);
                            }}
                            placeholder="Enter amount (e.g. 10000)"
                            className="w-full pl-8 pr-4 py-3 text-sm font-black rounded-xl border border-slate-200 focus:outline-none focus:border-[#AF2EBF] tabular-nums"
                          />
                        </div>

                        {/* Quick amount buttons */}
                        <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                          {QUICK_AMOUNTS.map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => {
                                setAmountInput(String(amt));
                                setWithdrawError(null);
                              }}
                              className={`py-1.5 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                                parsedAmount === amt
                                  ? 'bg-[#AF2EBF] text-white border-[#AF2EBF]'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-purple-50'
                              }`}
                            >
                              ₦{amt.toLocaleString('en-NG')}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Live Fee & Payout Breakdown */}
                      {parsedAmount > 0 && (
                        <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-[11px]">
                          <div className="flex justify-between">
                            <span className="text-slate-500">Withdrawal Amount</span>
                            <span className="font-bold text-slate-900 tabular-nums">
                              {formatNaira(parsedAmount)}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-500">Withdrawal Fee (flat)</span>
                            <span className="font-bold text-rose-600 tabular-nums">
                              -{formatNaira(flatFee)}
                            </span>
                          </div>
                          <div className="flex justify-between border-t border-slate-200 pt-1.5">
                            <span className="font-black text-slate-800">You Will Receive</span>
                            <span className="text-sm font-black text-emerald-700 tabular-nums">
                              {formatNaira(netReceive)}
                            </span>
                          </div>
                          <div className="flex justify-between pt-0.5">
                            <span className="text-slate-500">Balance After</span>
                            <span
                              className={`font-bold tabular-nums ${
                                balanceAfter < 0 ? 'text-rose-600' : 'text-slate-700'
                              }`}
                            >
                              {balanceAfter < 0 ? 'Insufficient balance' : formatNaira(balanceAfter)}
                            </span>
                          </div>
                        </div>
                      )}

                      {withdrawError && (
                        <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-[11px] font-semibold text-rose-700">
                          {withdrawError}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={submitting || parsedAmount < minWithdrawal}
                        className="w-full py-3 rounded-2xl bg-[#AF2EBF] hover:bg-[#9322a2] disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-black transition flex items-center justify-center gap-2 shadow-md shadow-purple-600/20 cursor-pointer"
                      >
                        {submitting ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Submitting Request...</span>
                          </>
                        ) : (
                          <>
                            <ArrowUpFromLine className="w-4 h-4" />
                            <span>
                              {parsedAmount >= minWithdrawal
                                ? `Confirm Withdrawal (${formatNaira(parsedAmount)})`
                                : 'Confirm Withdrawal'}
                            </span>
                          </>
                        )}
                      </button>

                      <p className="text-[10px] text-center text-slate-400 font-medium">
                        Payouts are processed manually within 24 hours after Admin approval.
                      </p>
                    </>
                  )}
                </form>
              )}

              {/* User's Recent Withdrawal History */}
              {history.length > 0 && mode !== 'receipt' && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-black text-slate-700">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span>Recent Withdrawals</span>
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                    {history.slice(0, 5).map((item) => (
                      <div
                        key={item.requestId}
                        className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-black text-slate-900 font-mono">
                              {item.requestId}
                            </span>
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${statusBadgeClass(
                                item.status
                              )}`}
                            >
                              {formatStatusLabel(item.status)}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-500 truncate">
                            {item.bankName} • {item.accountNumber} • Fee ₦{item.fee}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[11px] font-black text-slate-900 tabular-nums">
                            {formatNaira(item.amount)}
                          </div>
                          <div className="text-[9px] text-emerald-700 font-bold tabular-nums">
                            Recv {formatNaira(item.netAmount)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
