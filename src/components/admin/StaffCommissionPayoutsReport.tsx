import React, { useEffect, useState } from 'react';
import {
  Wallet,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  TrendingUp,
  BadgeDollarSign,
  Users,
  AlertCircle,
} from 'lucide-react';
import {
  StaffCommissionsReport,
  StaffWithdrawalRecord,
  fetchStaffCommissionsReport,
  reviewStaffWithdrawal,
} from '../../lib/staffCommissions';

interface Props {
  canApproveWithdrawals?: boolean;
}

export const StaffCommissionPayoutsReport: React.FC<Props> = ({
  canApproveWithdrawals = true,
}) => {
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<StaffCommissionsReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'withdrawals' | 'payouts'>('withdrawals');

  // Review modal state (replaces window.confirm / window.prompt)
  const [reviewTarget, setReviewTarget] = useState<{
    withdrawal: StaffWithdrawalRecord;
    decision: 'Approved' | 'Rejected';
  } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadReport = async () => {
    setLoading(true);
    setError(null);
    const res = await fetchStaffCommissionsReport();
    if (!res.success || !res.report) {
      setError(res.error || 'Could not load Staff Commission Payouts report.');
    } else {
      setReport(res.report);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadReport();
  }, []);

  const handleConfirmReview = async () => {
    if (!reviewTarget) return;
    setSubmittingReview(true);
    setToast(null);
    const res = await reviewStaffWithdrawal(
      reviewTarget.withdrawal.id,
      reviewTarget.decision,
      reviewNote.trim()
    );
    setSubmittingReview(false);
    if (!res.success) {
      setToast({ type: 'error', text: res.error || 'Failed to update withdrawal.' });
      return;
    }
    setToast({
      type: 'success',
      text: `${reviewTarget.decision} ₦${reviewTarget.withdrawal.amount.toLocaleString()} withdrawal for ${reviewTarget.withdrawal.staffName}.`,
    });
    setReviewTarget(null);
    setReviewNote('');
    await loadReport();
  };

  const summary = report?.summary || {
    totalNaznetFees: 0,
    totalStaffCommissions: 0,
    totalNetNaznetProfit: 0,
    totalReferredSales: 0,
    totalCommissionCount: 0,
    pendingWithdrawalsCount: 0,
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-white flex items-center gap-2">
            <BadgeDollarSign className="w-5 h-5 text-emerald-400" />
            Staff Commission Payouts &amp; Withdrawals
          </h3>
          <p className="text-xs text-slate-400">
            Track automatic staff referral commissions paid from Naznet Charges Fees and approve staff wallet withdrawals.
          </p>
        </div>
        <button
          type="button"
          onClick={loadReport}
          disabled={loading}
          className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {toast && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs font-bold flex items-center gap-2 border ${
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

      {error && (
        <div className="rounded-xl px-4 py-3 text-xs font-bold bg-amber-500/10 border border-amber-500/30 text-amber-200">
          {error}
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
          <p className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5 text-purple-400" /> Total Referred Sales
          </p>
          <p className="text-lg font-black text-white mt-1">
            ₦{summary.totalReferredSales.toLocaleString()}
          </p>
          <p className="text-[10px] text-slate-500">{summary.totalCommissionCount} settled orders</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
          <p className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
            <Users className="w-3.5 h-3.5 text-emerald-400" /> Staff Commissions Paid
          </p>
          <p className="text-lg font-black text-emerald-400 mt-1">
            ₦{summary.totalStaffCommissions.toLocaleString()}
          </p>
          <p className="text-[10px] text-slate-500">
            From ₦{summary.totalNaznetFees.toLocaleString()} Naznet fees
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
          <p className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
            <Wallet className="w-3.5 h-3.5 text-sky-400" /> Naznet Net Profit
          </p>
          <p className="text-lg font-black text-sky-400 mt-1">
            ₦{summary.totalNetNaznetProfit.toLocaleString()}
          </p>
          <p className="text-[10px] text-slate-500">After staff referral cut</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
          <p className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-amber-400" /> Pending Staff Withdrawals
          </p>
          <p className="text-lg font-black text-amber-400 mt-1">
            {summary.pendingWithdrawalsCount}
          </p>
          <p className="text-[10px] text-slate-500">Awaiting Finance review</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('withdrawals')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
            activeTab === 'withdrawals'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
          }`}
        >
          Staff Withdrawal Requests ({report?.withdrawals.length || 0})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('payouts')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
            activeTab === 'payouts'
              ? 'bg-purple-600 text-white border-purple-500'
              : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
          }`}
        >
          Commission Payouts Ledger ({report?.commissions.length || 0})
        </button>
      </div>

      {/* Withdrawals Queue */}
      {activeTab === 'withdrawals' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Staff</th>
                  <th className="px-4 py-3">Bank Details</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  {canApproveWithdrawals && <th className="px-4 py-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-slate-200">
                {!report || report.withdrawals.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canApproveWithdrawals ? 6 : 5}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      No staff withdrawal requests yet.
                    </td>
                  </tr>
                ) : (
                  report.withdrawals.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-800/40">
                      <td className="px-4 py-3 whitespace-nowrap text-slate-400">
                        {new Date(w.created).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-white">{w.staffName}</p>
                        <p className="text-[10px] font-mono text-purple-300">{w.staffCode}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-white">{w.bankName}</p>
                        <p className="text-[10px] text-slate-400">
                          {w.accountNumber} • {w.accountName}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-black text-emerald-300 whitespace-nowrap">
                        ₦{Number(w.amount || 0).toLocaleString()}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black border ${
                            w.status === 'Approved'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : w.status === 'Rejected'
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          }`}
                        >
                          {w.status}
                        </span>
                        {w.reviewNote && (
                          <p className="text-[10px] text-slate-400 mt-0.5">{w.reviewNote}</p>
                        )}
                      </td>
                      {canApproveWithdrawals && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {w.status === 'Pending' ? (
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewTarget({ withdrawal: w, decision: 'Approved' });
                                  setReviewNote('');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" /> Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewTarget({ withdrawal: w, decision: 'Rejected' });
                                  setReviewNote('');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-rose-600/80 hover:bg-rose-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <XCircle className="w-3 h-3" /> Reject
                              </button>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-500">
                              By {w.reviewedBy || 'Finance'}
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Commission Payouts Ledger */}
      {activeTab === 'payouts' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Staff</th>
                  <th className="px-4 py-3">Vendor / Order</th>
                  <th className="px-4 py-3">Naznet Fee</th>
                  <th className="px-4 py-3">Staff %</th>
                  <th className="px-4 py-3">Staff Got</th>
                  <th className="px-4 py-3">Naznet Kept</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-slate-200">
                {!report || report.commissions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No staff referral commissions paid yet. Commissions credit automatically when an invited vendor completes an Escrow order.
                    </td>
                  </tr>
                ) : (
                  report.commissions.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-800/40">
                      <td className="px-4 py-3 whitespace-nowrap text-slate-400">
                        {new Date(c.created).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-white">{c.staffName}</p>
                        <p className="text-[10px] font-mono text-purple-300">{c.staffCode}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-white">{c.shopName}</p>
                        <p className="text-[10px] text-slate-400">
                          Order #{c.orderRef} • ₦{Number(c.orderAmount || 0).toLocaleString()}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-bold text-white">
                        ₦{Number(c.naznetFee || 0).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 font-bold text-amber-300">
                        {c.commissionPercent}%
                      </td>
                      <td className="px-4 py-3 font-black text-emerald-400">
                        +₦{Number(c.staffCommission || 0).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 font-bold text-sky-300">
                        ₦{Number(c.naznetProfit || 0).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Approve / Reject */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4">
            <h4 className="text-base font-black text-white">
              {reviewTarget.decision === 'Approved'
                ? 'Approve Staff Withdrawal?'
                : 'Reject Staff Withdrawal?'}
            </h4>
            <p className="text-xs text-slate-300 leading-relaxed">
              {reviewTarget.decision === 'Approved'
                ? `Confirm payout of ₦${reviewTarget.withdrawal.amount.toLocaleString()} to ${reviewTarget.withdrawal.staffName} (${reviewTarget.withdrawal.bankName} • ${reviewTarget.withdrawal.accountNumber}).`
                : `Reject ₦${reviewTarget.withdrawal.amount.toLocaleString()} withdrawal for ${reviewTarget.withdrawal.staffName}? The funds will be refunded back to their Staff Wallet automatically.`}
            </p>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Note / Reason (optional)
              </label>
              <input
                type="text"
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                placeholder={
                  reviewTarget.decision === 'Approved'
                    ? 'e.g. Paid via bank transfer'
                    : 'e.g. Incorrect bank account details'
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-purple-500"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                disabled={submittingReview}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReview}
                disabled={submittingReview}
                className={`px-4 py-2 rounded-xl text-xs font-black text-white cursor-pointer ${
                  reviewTarget.decision === 'Approved'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-rose-600 hover:bg-rose-500'
                }`}
              >
                {submittingReview
                  ? 'Processing...'
                  : reviewTarget.decision === 'Approved'
                  ? 'Yes, Approve Payout'
                  : 'Yes, Reject & Refund'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
