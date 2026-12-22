import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpFromLine,
  CheckCircle2,
  Clock,
  Copy,
  Check,
  Loader2,
  RefreshCw,
  Search,
  Send,
  XCircle,
  AlertTriangle,
  Banknote,
} from 'lucide-react';
import {
  fetchAdminWithdrawals,
  adminApproveWithdrawal,
  adminMarkWithdrawalPaid,
  adminRejectWithdrawal,
  type AdminWithdrawalsSummary,
  type WithdrawalRequestItem,
  type WithdrawalStatus,
} from '../../lib/withdrawals';

interface WithdrawalRequestsPanelProps {
  onNotify?: (message: string, type?: 'success' | 'error') => void;
  onPendingCountChange?: (count: number) => void;
}

type StatusFilter = 'all' | WithdrawalStatus;

const formatNaira = (val: number) =>
  `₦${Math.max(0, Number(val || 0)).toLocaleString('en-NG')}`;

const formatDate = (iso?: string) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-NG', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const statusBadge = (status: WithdrawalStatus) => {
  switch (status) {
    case 'paid':
      return {
        label: 'Success (Paid)',
        cls: 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40',
      };
    case 'approved':
      return {
        label: 'Approved (Sending)',
        cls: 'bg-sky-950/80 text-sky-300 border-sky-500/40',
      };
    case 'rejected':
      return {
        label: 'Rejected (Refunded)',
        cls: 'bg-rose-950/80 text-rose-300 border-rose-500/40',
      };
    default:
      return {
        label: 'Pending',
        cls: 'bg-amber-950/80 text-amber-300 border-amber-500/40',
      };
  }
};

export const WithdrawalRequestsPanel: React.FC<WithdrawalRequestsPanelProps> = ({
  onNotify,
  onPendingCountChange,
}) => {
  const [requests, setRequests] = useState<WithdrawalRequestItem[]>([]);
  const [summary, setSummary] = useState<AdminWithdrawalsSummary>({
    totalCount: 0,
    pendingCount: 0,
    approvedCount: 0,
    paidCount: 0,
    rejectedCount: 0,
    totalPendingNetAmount: 0,
    totalApprovedNetAmount: 0,
    totalPaidNetAmount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('pending');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Reject inline modal/row state
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    const res = await fetchAdminWithdrawals();
    if (!res.success) {
      setError(res.message || 'Failed to load withdrawal requests.');
      setLoading(false);
      return;
    }
    setRequests(res.requests);
    setSummary(res.summary);
    onPendingCountChange?.(res.summary.pendingCount + res.summary.approvedCount);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const copyText = (text: string, key: string) => {
    try {
      navigator.clipboard?.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleApprove = async (req: WithdrawalRequestItem) => {
    setBusyId(req.requestId);
    const res = await adminApproveWithdrawal(req.requestId);
    setBusyId(null);
    if (!res.success) {
      onNotify?.(res.message || 'Failed to approve withdrawal', 'error');
      return;
    }
    onNotify?.(res.message || `Approved ${req.requestId}`, 'success');
    await loadData();
  };

  const handleMarkPaid = async (req: WithdrawalRequestItem) => {
    setBusyId(req.requestId);
    const res = await adminMarkWithdrawalPaid(req.requestId);
    setBusyId(null);
    if (!res.success) {
      onNotify?.(res.message || 'Failed to mark withdrawal as paid', 'error');
      return;
    }
    onNotify?.(res.message || `Marked ${req.requestId} as Paid`, 'success');
    await loadData();
  };

  const handleConfirmReject = async (req: WithdrawalRequestItem) => {
    const reason = rejectReason.trim() || 'Bank transfer could not be completed';
    setBusyId(req.requestId);
    const res = await adminRejectWithdrawal(req.requestId, reason);
    setBusyId(null);
    if (!res.success) {
      onNotify?.(res.message || 'Failed to reject withdrawal', 'error');
      return;
    }
    setRejectingId(null);
    setRejectReason('');
    onNotify?.(res.message || `Rejected and refunded ${req.requestId}`, 'success');
    await loadData();
  };

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (filter !== 'all' && r.status !== filter) return false;
      if (!q) return true;
      return (
        r.requestId.toLowerCase().includes(q) ||
        r.userName.toLowerCase().includes(q) ||
        r.userPhone.toLowerCase().includes(q) ||
        r.userEmail.toLowerCase().includes(q) ||
        r.accountNumber.toLowerCase().includes(q) ||
        r.bankName.toLowerCase().includes(q) ||
        r.accountName.toLowerCase().includes(q)
      );
    });
  }, [requests, filter, search]);

  return (
    <div className="space-y-5 pt-2">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-white flex items-center gap-2">
            <ArrowUpFromLine className="w-5 h-5 text-purple-400" />
            Withdrawal Requests
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Manual Naznet Wallet (Paystack) payouts. Verify bank details, transfer via Paystack Dashboard or Bank App, then click{' '}
            <span className="text-emerald-400 font-bold">Mark as Paid</span>.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white flex items-center gap-2 transition cursor-pointer shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-slate-900 border border-amber-500/30 p-4">
          <div className="flex items-center justify-between text-amber-400 text-xs font-bold">
            <span>Pending Requests</span>
            <Clock className="w-4 h-4" />
          </div>
          <div className="text-2xl font-black text-white mt-1 tabular-nums">
            {summary.pendingCount}
          </div>
          <div className="text-[11px] text-amber-300 font-semibold mt-0.5 tabular-nums">
            {formatNaira(summary.totalPendingNetAmount)} to send
          </div>
        </div>

        <div className="rounded-2xl bg-slate-900 border border-sky-500/30 p-4">
          <div className="flex items-center justify-between text-sky-400 text-xs font-bold">
            <span>Approved (Sending)</span>
            <Send className="w-4 h-4" />
          </div>
          <div className="text-2xl font-black text-white mt-1 tabular-nums">
            {summary.approvedCount}
          </div>
          <div className="text-[11px] text-sky-300 font-semibold mt-0.5 tabular-nums">
            {formatNaira(summary.totalApprovedNetAmount)} in progress
          </div>
        </div>

        <div className="rounded-2xl bg-slate-900 border border-emerald-500/30 p-4">
          <div className="flex items-center justify-between text-emerald-400 text-xs font-bold">
            <span>Paid Out</span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div className="text-2xl font-black text-white mt-1 tabular-nums">
            {summary.paidCount}
          </div>
          <div className="text-[11px] text-emerald-300 font-semibold mt-0.5 tabular-nums">
            {formatNaira(summary.totalPaidNetAmount)} total sent
          </div>
        </div>

        <div className="rounded-2xl bg-slate-900 border border-rose-500/30 p-4">
          <div className="flex items-center justify-between text-rose-400 text-xs font-bold">
            <span>Rejected</span>
            <XCircle className="w-4 h-4" />
          </div>
          <div className="text-2xl font-black text-white mt-1 tabular-nums">
            {summary.rejectedCount}
          </div>
          <div className="text-[11px] text-slate-400 font-semibold mt-0.5">
            {summary.totalCount} total requests
          </div>
        </div>
      </div>

      {/* Filter Tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {(
            [
              { key: 'all', label: `All (${summary.totalCount})` },
              { key: 'pending', label: `Pending (${summary.pendingCount})` },
              { key: 'approved', label: `Approved (${summary.approvedCount})` },
              { key: 'paid', label: `Paid (${summary.paidCount})` },
              { key: 'rejected', label: `Rejected (${summary.rejectedCount})` },
            ] as Array<{ key: StatusFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition border cursor-pointer ${
                filter === tab.key
                  ? 'bg-purple-600 text-white border-purple-500'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ID, name, phone, account..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
          />
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="rounded-2xl bg-rose-950/50 border border-rose-700/50 p-4 flex items-center gap-2.5 text-xs text-rose-200 font-semibold">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-12 flex flex-col items-center justify-center gap-2 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-purple-400" />
          <span className="text-xs font-semibold">Loading withdrawal requests...</span>
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-12 text-center space-y-2">
          <Banknote className="w-10 h-10 text-slate-600 mx-auto" />
          <p className="text-sm font-bold text-slate-300">No withdrawal requests found</p>
          <p className="text-xs text-slate-500">
            Requests submitted by users from their Naznet Wallet will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRequests.map((req) => {
            const badge = statusBadge(req.status);
            const isBusy = busyId === req.requestId;
            const isRejecting = rejectingId === req.requestId;

            return (
              <div
                key={req.requestId}
                className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3 hover:border-slate-700 transition"
              >
                {/* Top row: Request ID + Status + Date */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="font-mono text-sm font-black text-white">{req.requestId}</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400 font-medium">
                    {formatDate(req.createdAt)}
                  </span>
                </div>

                {/* Details Grid */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  {/* User Info */}
                  <div className="space-y-0.5">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">
                      User
                    </span>
                    <p className="font-bold text-white">{req.userName || 'Naznet User'}</p>
                    <p className="text-slate-400 text-[11px]">{req.userPhone || '—'}</p>
                    <p className="text-slate-500 text-[10px] truncate">{req.userEmail || '—'}</p>
                  </div>

                  {/* Destination Bank Info */}
                  <div className="space-y-0.5">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">
                      Bank Account
                    </span>
                    <p className="font-bold text-purple-300">{req.bankName}</p>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-black text-white tracking-wider">
                        {req.accountNumber}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText(req.accountNumber, `acct-${req.requestId}`)}
                        className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                        title="Copy account number"
                      >
                        {copiedKey === `acct-${req.requestId}` ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                    <p className="text-emerald-300 font-semibold text-[11px]">{req.accountName}</p>
                  </div>

                  {/* Amount Breakdown */}
                  <div className="space-y-1 md:text-right">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">
                      Transfer Amount
                    </span>
                    <div className="flex md:justify-end items-center gap-1.5">
                      <span className="text-lg font-black text-emerald-400 tabular-nums">
                        {formatNaira(req.netAmount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText(String(req.netAmount), `amt-${req.requestId}`)}
                        className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                        title="Copy net payout amount"
                      >
                        {copiedKey === `amt-${req.requestId}` ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400 tabular-nums">
                      Gross: {formatNaira(req.amount)} • Fee: {formatNaira(req.fee)}
                    </p>
                  </div>
                </div>

                {/* Admin Note / Audit trail */}
                {(req.approvedBy || req.paidBy || req.rejectedBy || req.adminNote) && (
                  <div className="rounded-xl bg-slate-950/60 border border-slate-800 px-3 py-2 text-[11px] text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                    {req.approvedBy && (
                      <span>
                        Approved by <strong className="text-sky-300">{req.approvedBy}</strong>{' '}
                        ({formatDate(req.approvedAt)})
                      </span>
                    )}
                    {req.paidBy && (
                      <span>
                        Paid by <strong className="text-emerald-300">{req.paidBy}</strong>{' '}
                        ({formatDate(req.paidAt)})
                      </span>
                    )}
                    {req.rejectedBy && (
                      <span>
                        Rejected by <strong className="text-rose-300">{req.rejectedBy}</strong>{' '}
                        ({formatDate(req.rejectedAt)})
                      </span>
                    )}
                    {req.adminNote && (
                      <span className="text-slate-300">Note: {req.adminNote}</span>
                    )}
                  </div>
                )}

                {/* Action Buttons */}
                {(req.status === 'pending' || req.status === 'approved') && (
                  <div className="pt-2 border-t border-slate-800 space-y-2.5">
                    {isRejecting ? (
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Reason for rejecting (user will be refunded in full)..."
                          className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-rose-500/40 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-rose-400"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleConfirmReject(req)}
                            disabled={isBusy}
                            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5" />
                            )}
                            Confirm Reject &amp; Refund
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingId(null);
                              setRejectReason('');
                            }}
                            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        {req.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => handleApprove(req)}
                            disabled={isBusy}
                            className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Send className="w-3.5 h-3.5" />
                            )}
                            Approve &amp; Send
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleMarkPaid(req)}
                          disabled={isBusy}
                          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          Mark as Paid
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setRejectingId(req.requestId);
                            setRejectReason('');
                          }}
                          disabled={isBusy}
                          className="px-4 py-2 rounded-xl bg-rose-950/80 hover:bg-rose-900 border border-rose-500/40 text-rose-300 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject &amp; Refund
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
