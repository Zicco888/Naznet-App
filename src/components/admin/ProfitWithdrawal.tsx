import React, { useState, useEffect, useRef } from 'react';
import {
  Wallet,
  ArrowUpRight,
  TrendingUp,
  Building,
  CreditCard,
  CheckCircle2,
  Clock,
  AlertCircle,
  ShieldCheck,
  ShieldAlert,
  Calendar,
  DollarSign,
  ArrowDownToLine,
  ExternalLink,
  ChevronRight,
  Lock,
} from 'lucide-react';
import {
  ProfitWithdrawal as IProfitWithdrawal,
  SUPPORTED_BANKS,
  getProfitBalance,
  getProfitWithdrawals,
  submitProfitWithdrawal,
  getThisWeekProfit,
} from '../../utils/profitStorage';

interface ProfitWithdrawalProps {
  currentRole: string;
  showToast: (msg: string) => void;
}

export const ProfitWithdrawal: React.FC<ProfitWithdrawalProps> = ({ currentRole, showToast }) => {
  const [profitBalance, setProfitBalance] = useState<number>(() => getProfitBalance());
  const [thisWeekProfit, setThisWeekProfit] = useState<number>(() => getThisWeekProfit());
  const [withdrawals, setWithdrawals] = useState<IProfitWithdrawal[]>(() => getProfitWithdrawals());

  // Form State
  const [bankName, setBankName] = useState<string>('Guaranty Trust Bank (GTBank)');
  const [accountNumber, setAccountNumber] = useState<string>('0234567890');
  const [accountName, setAccountName] = useState<string>('NAZNET ENTERPRISE / JAFARU SANI');
  const [isVerifyingAccount, setIsVerifyingAccount] = useState<boolean>(false);
  const [isAccountVerified, setIsAccountVerified] = useState<boolean>(true);
  const [withdrawAmount, setWithdrawAmount] = useState<string>('50000');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const formRef = useRef<HTMLDivElement>(null);
  const isSuperAdmin = currentRole === 'super_admin';

  // React to profit balance or withdrawals updates
  useEffect(() => {
    const handleSync = () => {
      setProfitBalance(getProfitBalance());
      setThisWeekProfit(getThisWeekProfit());
      setWithdrawals(getProfitWithdrawals());
    };
    window.addEventListener('naznet_profit_updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('naznet_profit_updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  // Handle account number verification mock
  const handleAccountNumberChange = (val: string) => {
    const cleaned = val.replace(/\D/g, '').slice(0, 10);
    setAccountNumber(cleaned);

    if (cleaned.length === 10) {
      setIsVerifyingAccount(true);
      setTimeout(() => {
        setIsVerifyingAccount(false);
        setIsAccountVerified(true);
        setAccountName('NAZNET ENTERPRISE / JAFARU SANI');
      }, 400);
    } else {
      setIsAccountVerified(false);
      setAccountName('');
    }
  };

  const scrollToWithdrawalForm = () => {
    formRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleQuickAmount = (amt: number) => {
    const capped = Math.min(amt, profitBalance);
    setWithdrawAmount(String(capped));
  };

  const handleSubmitWithdrawal = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!isSuperAdmin) {
      setFormError('Access Restricted: Only Super Admin is authorized to withdraw platform profits.');
      return;
    }

    const amt = parseInt(withdrawAmount, 10);
    if (isNaN(amt) || amt < 5000) {
      setFormError('Minimum withdrawal amount is ₦5,000.');
      return;
    }

    if (amt > profitBalance) {
      setFormError(`Insufficient profit balance. Available: ₦${profitBalance.toLocaleString()}.`);
      return;
    }

    if (!accountNumber || accountNumber.length !== 10) {
      setFormError('Please enter a valid 10-digit Nigerian NUBAN account number.');
      return;
    }

    setIsSubmitting(true);
    setTimeout(() => {
      const res = submitProfitWithdrawal({
        amount: amt,
        bank: bankName,
        accountNumber,
        accountName: accountName || 'NAZNET ENTERPRISE / JAFARU SANI',
      });

      setIsSubmitting(false);

      if (res.success && res.withdrawal) {
        setProfitBalance(res.newBalance);
        setWithdrawals(getProfitWithdrawals());
        showToast(`Withdrawal ₦${amt.toLocaleString()} submitted, will arrive in 24hrs`);
        setWithdrawAmount('');
      } else {
        setFormError(res.error || 'Failed to submit withdrawal.');
      }
    }, 600);
  };

  const totalWithdrawn = withdrawals
    .filter((w) => w.status === 'Successful' || w.status === 'Pending')
    .reduce((sum, w) => sum + w.amount, 0);

  return (
    <div className="space-y-6 mt-6 animate-in fade-in duration-200">
      {/* Top 3 Profit Stat Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Card 1: Total Profit */}
        <div className="bg-gradient-to-br from-slate-900 via-[#190A2E] to-slate-900 border border-purple-500/40 rounded-3xl p-6 shadow-xl relative overflow-hidden">
          <div className="absolute right-0 top-0 w-32 h-32 bg-[#AF2EBF]/20 rounded-full blur-2xl pointer-events-none" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-purple-300">Total Profit Balance</span>
            <div className="w-8 h-8 rounded-xl bg-[#AF2EBF]/20 border border-[#AF2EBF]/40 flex items-center justify-center text-[#AF2EBF]">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-black text-white mt-2 font-mono tracking-tight">
            ₦{profitBalance.toLocaleString()}
          </div>
          <div className="flex items-center justify-between mt-4 pt-3 border-t border-purple-900/40 text-xs">
            <span className="text-slate-400">Available to withdraw</span>
            <button
              onClick={scrollToWithdrawalForm}
              className="text-xs font-bold text-[#AF2EBF] hover:text-purple-300 transition flex items-center gap-1"
            >
              <span>Withdraw Now</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Card 2: This Week's Profit */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">This Week's Profit</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-black text-emerald-400 mt-2 font-mono tracking-tight">
            ₦{thisWeekProfit.toLocaleString()}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-4 pt-3 border-t border-slate-800">
            <span className="text-emerald-400 font-bold">+18.4%</span>
            <span>from previous 7-day period</span>
          </div>
        </div>

        {/* Card 3: Total Withdrawn */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Total Payouts</span>
            <div className="w-8 h-8 rounded-xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <ArrowDownToLine className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-black text-white mt-2 font-mono tracking-tight">
            ₦{totalWithdrawn.toLocaleString()}
          </div>
          <div className="flex items-center justify-between text-xs text-slate-400 mt-4 pt-3 border-t border-slate-800">
            <span>{withdrawals.length} completed requests</span>
            <span className="text-slate-300 font-mono text-[11px]">NUBAN Direct</span>
          </div>
        </div>
      </div>

      {/* Main Grid: Withdrawal Form & Production Payout Info */}
      <div ref={formRef} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* SECTION: Withdrawal Form */}
        <div className="lg:col-span-7 bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-sm">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[#AF2EBF]" />
                <span>Withdraw to Bank Account</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Transfer platform margins directly to your registered enterprise bank account.
              </p>
            </div>
            {isSuperAdmin ? (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-purple-900/40 text-purple-300 border border-purple-500/30">
                Super Admin Authorized
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-900/40 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                <Lock className="w-3 h-3" />
                <span>View Only</span>
              </span>
            )}
          </div>

          {!isSuperAdmin && (
            <div className="bg-amber-950/40 border border-amber-700/50 rounded-2xl p-3.5 my-4 flex items-center gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
              <div className="text-xs text-amber-200">
                <span className="font-bold">Restricted Access:</span> Only users with <span className="font-bold">Super Admin</span> role can execute profit withdrawals. As <span className="font-bold uppercase">{currentRole}</span>, you can monitor balances and past transactions.
              </div>
            </div>
          )}

          {formError && (
            <div className="bg-rose-950/40 border border-rose-700/50 rounded-2xl p-3.5 my-4 flex items-center gap-3">
              <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
              <div className="text-xs text-rose-200">{formError}</div>
            </div>
          )}

          <form onSubmit={handleSubmitWithdrawal} className="space-y-4 mt-5">
            {/* Bank Dropdown */}
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">Destination Bank</label>
              <div className="relative">
                <Building className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <select
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  disabled={!isSuperAdmin}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#AF2EBF]"
                >
                  {SUPPORTED_BANKS.map((b) => (
                    <option key={b} value={b} className="bg-slate-900 text-white">
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Account Number */}
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">NUBAN Account Number (10 Digits)</label>
              <div className="relative">
                <input
                  type="text"
                  maxLength={10}
                  placeholder="e.g. 0234567890"
                  value={accountNumber}
                  onChange={(e) => handleAccountNumberChange(e.target.value)}
                  disabled={!isSuperAdmin}
                  className="w-full pl-3.5 pr-28 py-2.5 bg-slate-800 border border-slate-700 rounded-xl font-mono text-xs text-white focus:outline-none focus:border-[#AF2EBF]"
                />
                <div className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold">
                  {isVerifyingAccount ? (
                    <span className="text-purple-400 animate-pulse">Verifying...</span>
                  ) : isAccountVerified ? (
                    <span className="text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" /> Verified
                    </span>
                  ) : (
                    <span className="text-slate-500">10 digits required</span>
                  )}
                </div>
              </div>

              {/* Verified Account Name Badge */}
              {accountName && (
                <div className="mt-2 bg-emerald-950/40 border border-emerald-500/30 px-3 py-1.5 rounded-xl flex items-center justify-between text-xs">
                  <span className="text-slate-400 text-[11px]">Account Name:</span>
                  <span className="font-mono font-bold text-emerald-300 uppercase">{accountName}</span>
                </div>
              )}
            </div>

            {/* Amount Input */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-bold text-slate-300">Amount to Withdraw (₦)</label>
                <span className="text-[11px] text-slate-400">
                  Max: <span className="text-purple-300 font-mono font-bold">₦{profitBalance.toLocaleString()}</span>
                </span>
              </div>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-mono text-sm">₦</span>
                <input
                  type="number"
                  min="5000"
                  max={profitBalance}
                  step="1000"
                  placeholder="Min ₦5,000"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  disabled={!isSuperAdmin}
                  className="w-full pl-8 pr-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl font-mono text-sm font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                />
              </div>

              {/* Quick Amount Chips */}
              {isSuperAdmin && (
                <div className="flex flex-wrap items-center gap-2 mt-2.5">
                  <span className="text-[10px] font-bold text-slate-400">Quick Select:</span>
                  {[10000, 25000, 50000, 100000].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => handleQuickAmount(chip)}
                      className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[10px] font-mono font-bold transition border border-slate-700"
                    >
                      ₦{chip.toLocaleString()}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => handleQuickAmount(profitBalance)}
                    className="px-2.5 py-1 bg-[#AF2EBF]/20 hover:bg-[#AF2EBF]/30 text-purple-300 rounded-lg text-[10px] font-mono font-bold transition border border-[#AF2EBF]/40"
                  >
                    Max (₦{profitBalance.toLocaleString()})
                  </button>
                </div>
              )}
            </div>

            {/* Submit Button */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={!isSuperAdmin || isSubmitting || profitBalance < 5000}
                className={`w-full py-3 rounded-2xl text-xs font-black transition flex items-center justify-center gap-2 shadow-lg ${
                  isSuperAdmin && profitBalance >= 5000
                    ? 'bg-[#AF2EBF] hover:bg-[#9625A4] text-white shadow-purple-900/40 cursor-pointer'
                    : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
                }`}
              >
                {isSubmitting ? (
                  <span>Processing Payout Request...</span>
                ) : (
                  <>
                    <ArrowUpRight className="w-4 h-4" />
                    <span>Submit Withdrawal Request</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>

        {/* SECTION: Gateway Info & Security Details */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-sm">
            <h4 className="text-sm font-bold text-white flex items-center gap-2 mb-3">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Payment Gateway Engine</span>
            </h4>
            <p className="text-xs text-slate-300 leading-relaxed">
              In production, this module automatically triggers the <span className="font-bold text-white">Paystack Transfer API</span> directly to your verified commercial bank account.
            </p>

            <div className="mt-4 space-y-2.5 text-xs text-slate-400">
              <div className="flex items-center justify-between p-2.5 bg-slate-800/60 rounded-xl border border-slate-700/60">
                <span>Processing SLA:</span>
                <span className="font-bold text-white">Instant - 24 Hours</span>
              </div>
              <div className="flex items-center justify-between p-2.5 bg-slate-800/60 rounded-xl border border-slate-700/60">
                <span>Disbursement Fee:</span>
                <span className="font-bold text-emerald-400">₦0 (Covered by Naznet)</span>
              </div>
              <div className="flex items-center justify-between p-2.5 bg-slate-800/60 rounded-xl border border-slate-700/60">
                <span>Direct Authorization:</span>
                <span className="font-bold text-purple-300">Super Admin Token</span>
              </div>
            </div>
          </div>

          <div className="bg-purple-950/20 border border-purple-900/40 rounded-3xl p-5 text-xs text-slate-300 space-y-2">
            <span className="font-bold text-purple-300 block text-xs">Security Guarantee</span>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              All transactions are encrypted with bank-grade 256-bit TLS protocol. Payout requests are audited and recorded permanently in the platform ledger.
            </p>
          </div>
        </div>
      </div>

      {/* SECTION: Past Withdrawals Ledger */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-bold text-white">Withdrawal History & Audit Ledger</h3>
            <p className="text-xs text-slate-400">
              Complete record of all platform profit disbursements and bank payouts.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700 font-mono">
            {withdrawals.length} Total Records
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/60 text-slate-400 uppercase text-[10px] tracking-wider">
              <tr>
                <th className="py-2.5 px-3 rounded-l-xl">Reference ID</th>
                <th className="py-2.5 px-3">Bank Details</th>
                <th className="py-2.5 px-3">Account Name</th>
                <th className="py-2.5 px-3">Amount</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 rounded-r-xl">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {withdrawals.map((w) => (
                <tr key={w.id} className="hover:bg-slate-800/40 transition">
                  <td className="py-3 px-3 font-mono font-bold text-purple-300">
                    {w.reference || String(w.id)}
                  </td>
                  <td className="py-3 px-3">
                    <span className="font-bold text-white block">{w.bank}</span>
                    <span className="font-mono text-[10px] text-slate-400">{w.accountNumber}</span>
                  </td>
                  <td className="py-3 px-3 font-mono text-slate-300 uppercase text-[11px]">
                    {w.accountName || 'JAFARU SANI'}
                  </td>
                  <td className="py-3 px-3 font-mono font-bold text-emerald-400 text-sm">
                    ₦{w.amount.toLocaleString()}
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        w.status === 'Successful'
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                          : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                      }`}
                    >
                      {w.status === 'Successful' ? (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Clock className="w-3 h-3 text-amber-400" />
                      )}
                      <span>{w.status}</span>
                    </span>
                  </td>
                  <td className="py-3 px-3 text-slate-400 text-[11px]">{w.date}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
