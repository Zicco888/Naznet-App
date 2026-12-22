import React, { useEffect, useState } from 'react';
import {
  Wallet,
  TrendingUp,
  Store,
  Copy,
  Check,
  RefreshCw,
  ArrowUpRight,
  CheckCircle2,
  AlertCircle,
  Clock,
} from 'lucide-react';
import { StaffProfile } from '../../lib/staffManagement';
import {
  MyStaffWalletSummary,
  fetchMyStaffWalletSummary,
  submitStaffWithdrawal,
} from '../../lib/staffCommissions';
import { APP_BASE_URL } from '../../config/appUrl';

interface Props {
  staff: StaffProfile;
  compactHeaderOnly?: boolean;
  onOpenFullTab?: () => void;
}

export const StaffWalletEarningsPanel: React.FC<Props> = ({
  staff,
  compactHeaderOnly = false,
  onOpenFullTab,
}) => {
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<MyStaffWalletSummary | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Withdraw modal
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState(staff.name || '');
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadSummary = async () => {
    setLoading(true);
    const res = await fetchMyStaffWalletSummary();
    if (res.success && res.data) {
      setSummary(res.data);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadSummary();
  }, [staff.id]);

  const inviteLink = `${APP_BASE_URL}/merchant-register?ref=${encodeURIComponent(staff.staffCode)}`;

  const copyText = (text: string, which: 'code' | 'link') => {
    navigator.clipboard?.writeText(text).catch(() => {});
    if (which === 'code') {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } else {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setToast(null);
    const numAmt = Number(amount);
    if (!Number.isFinite(numAmt) || numAmt < 100) {
      setToast({ type: 'error', text: 'Enter a valid amount (minimum ₦100).' });
      return;
    }
    if (!bankName.trim() || accountNumber.replace(/\D/g, '').length < 10 || !accountName.trim()) {
      setToast({
        type: 'error',
        text: 'Enter Bank Name, 10-digit Account Number, and Account Name.',
      });
      return;
    }
    setSubmitting(true);
    const res = await submitStaffWithdrawal({
      amount: numAmt,
      bankName: bankName.trim(),
      accountNumber: accountNumber.replace(/\D/g, ''),
      accountName: accountName.trim(),
    });
    setSubmitting(false);
    if (!res.success) {
      setToast({ type: 'error', text: res.error || 'Withdrawal request failed.' });
      return;
    }
    setToast({
      type: 'success',
      text: res.message || 'Withdrawal request sent to Finance for approval.',
    });
    setWithdrawOpen(false);
    setAmount('');
    await loadSummary();
  };

  const walletBal = summary?.walletBalance ?? Number(staff.walletBalance || 0);
  const totalEarned = summary?.totalCommissionEarned ?? Number(staff.totalCommissionEarned || 0);
  const vendorsCount = summary?.totalVendorsInvited ?? Number(staff.totalVendorsInvited || 0);
  const effectivePct = summary?.effectivePercent ?? 20;

  if (compactHeaderOnly) {
    return (
      <div className="bg-gradient-to-r from-[#1E1035] via-[#281548] to-[#1A102E] border border-purple-500/30 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase text-purple-300">My Referral Earnings</p>
            <p className="text-xl font-black text-emerald-400">
              ₦{totalEarned.toLocaleString()}
            </p>
          </div>
          <div className="h-8 w-px bg-purple-500/30 hidden sm:block" />
          <div>
            <p className="text-[10px] font-bold uppercase text-purple-300">My Wallet</p>
            <p className="text-xl font-black text-white">₦{walletBal.toLocaleString()}</p>
          </div>
          <div className="h-8 w-px bg-purple-500/30 hidden sm:block" />
          <div>
            <p className="text-[10px] font-bold uppercase text-purple-300">Vendors Invited</p>
            <p className="text-base font-black text-amber-300">
              {vendorsCount} <span className="text-[10px] font-bold text-slate-400">({effectivePct}% fee share)</span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => copyText(staff.staffCode, 'code')}
            className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-mono font-bold text-white flex items-center gap-1.5 cursor-pointer"
          >
            {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {staff.staffCode}
          </button>
          {onOpenFullTab && (
            <button
              type="button"
              onClick={onOpenFullTab}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-black text-white flex items-center gap-1.5 cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5" />
              Wallet &amp; Withdraw
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-gradient-to-br from-emerald-950/70 to-slate-900 border border-emerald-500/30 rounded-2xl p-5">
          <p className="text-[11px] font-bold uppercase text-emerald-300 flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4" /> My Referral Earnings
          </p>
          <p className="text-2xl font-black text-white mt-2">₦{totalEarned.toLocaleString()}</p>
          <p className="text-[11px] text-emerald-200/80 mt-1">
            Your commission rate: <span className="font-black">{effectivePct}%</span> of Naznet Charges Fee
          </p>
        </div>

        <div className="bg-gradient-to-br from-purple-950/70 to-slate-900 border border-purple-500/30 rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase text-purple-300 flex items-center gap-1.5">
              <Wallet className="w-4 h-4" /> My Wallet
            </p>
            <p className="text-2xl font-black text-white mt-2">₦{walletBal.toLocaleString()}</p>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setToast(null);
                setWithdrawOpen(true);
              }}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-black text-white flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              Withdraw
            </button>
            <button
              type="button"
              onClick={loadSummary}
              disabled={loading}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-slate-200 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-2.5">
          <p className="text-[11px] font-bold uppercase text-amber-300 flex items-center gap-1.5">
            <Store className="w-4 h-4" /> Share Your Staff Code
          </p>
          <div className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-xl px-3 py-2">
            <span className="font-mono font-black text-sm text-white">{staff.staffCode}</span>
            <button
              type="button"
              onClick={() => copyText(staff.staffCode, 'code')}
              className="text-[11px] font-bold text-purple-300 hover:text-white flex items-center gap-1 cursor-pointer"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedCode ? 'Copied' : 'Copy'}
            </button>
          </div>
          <button
            type="button"
            onClick={() => copyText(inviteLink, 'link')}
            className="w-full py-2 rounded-xl bg-purple-600/25 hover:bg-purple-600/35 border border-purple-500/40 text-[11px] font-bold text-purple-200 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedLink ? 'Vendor Invite Link Copied!' : 'Copy Vendor Registration Invite Link'}
          </button>
        </div>
      </div>

      {toast && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-bold flex items-center gap-2 border ${
            toast.type === 'success'
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Vendors I Invited */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-black text-white">
            Vendors I Invited ({summary?.vendorsInvited.length || 0})
          </h3>
          <span className="text-[11px] text-slate-400">Shop names, sales &amp; commission earned</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950 text-slate-400 uppercase text-[10px]">
              <tr>
                <th className="px-4 py-2.5">Shop Name</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Completed Orders</th>
                <th className="px-4 py-2.5">Total Sales</th>
                <th className="px-4 py-2.5 text-right">My Commission</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-slate-200">
              {!summary || summary.vendorsInvited.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                    No vendors invited yet. Share your code <span className="font-mono text-purple-300 font-bold">{staff.staffCode}</span> when onboarding shops!
                  </td>
                </tr>
              ) : (
                summary.vendorsInvited.map((v) => (
                  <tr key={v.shopId} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-bold text-white">{v.shopName}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-800 text-slate-200 border border-slate-700 capitalize">
                        {v.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-300">{v.totalOrders}</td>
                    <td className="px-4 py-3 font-bold text-white">
                      ₦{Number(v.totalSales || 0).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right font-black text-emerald-400">
                      +₦{Number(v.totalCommission || 0).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Referral History Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-black text-white">
            Referral History ({summary?.commissions.length || 0})
          </h3>
          <span className="text-[11px] text-slate-400">Automatic credits on Escrow Release</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950 text-slate-400 uppercase text-[10px]">
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Vendor</th>
                <th className="px-4 py-2.5">Order</th>
                <th className="px-4 py-2.5">Naznet Fee</th>
                <th className="px-4 py-2.5">My %</th>
                <th className="px-4 py-2.5 text-right">My Commission</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-slate-200">
              {!summary || summary.commissions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    No commission transactions recorded yet.
                  </td>
                </tr>
              ) : (
                summary.commissions.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-400">
                      {new Date(c.created).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 font-bold text-white">{c.shopName}</td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-purple-300">#{c.orderRef}</span>
                      <span className="text-[10px] text-slate-400 ml-1.5">
                        (₦{Number(c.orderAmount || 0).toLocaleString()})
                      </span>
                    </td>
                    <td className="px-4 py-3 font-bold text-white">
                      ₦{Number(c.naznetFee || 0).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-bold text-amber-300">{c.commissionPercent}%</td>
                    <td className="px-4 py-3 text-right font-black text-emerald-400">
                      +₦{Number(c.staffCommission || 0).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* My Withdrawal History */}
      {summary && summary.withdrawals.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-black text-white flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-amber-400" />
              My Withdrawal Requests
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Bank Account</th>
                  <th className="px-4 py-2.5">Amount</th>
                  <th className="px-4 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-slate-200">
                {summary.withdrawals.map((w) => (
                  <tr key={w.id}>
                    <td className="px-4 py-2.5 text-slate-400">
                      {new Date(w.created).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-2.5">
                      {w.bankName} • {w.accountNumber} ({w.accountName})
                    </td>
                    <td className="px-4 py-2.5 font-black text-white">
                      ₦{Number(w.amount || 0).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-black border ${
                          w.status === 'Approved'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : w.status === 'Rejected'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {w.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Withdraw Modal */}
      {withdrawOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleWithdrawSubmit}
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4"
          >
            <div>
              <h4 className="text-base font-black text-white">Withdraw from Staff Wallet</h4>
              <p className="text-xs text-slate-400 mt-0.5">
                Available Balance:{' '}
                <span className="font-black text-emerald-400">₦{walletBal.toLocaleString()}</span>. Requests are sent to Finance for approval.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Amount (₦)
                </label>
                <input
                  type="number"
                  min={100}
                  max={Math.max(100, walletBal)}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g. 5000"
                  required
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Bank Name
                </label>
                <input
                  type="text"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="e.g. OPay, Access Bank, GTBank"
                  required
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Account Number (10 digits)
                </label>
                <input
                  type="text"
                  maxLength={10}
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ''))}
                  placeholder="0123456789"
                  required
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Account Name
                </label>
                <input
                  type="text"
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  placeholder="Full bank account name"
                  required
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setWithdrawOpen(false)}
                disabled={submitting}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || walletBal < 100}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-black text-white cursor-pointer"
              >
                {submitting ? 'Submitting...' : 'Submit Withdrawal'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
