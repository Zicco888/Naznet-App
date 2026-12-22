import React, { useMemo, useState } from 'react';
import {
  FileCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Star,
  Wallet,
  Bell,
  Receipt,
  Users,
  Clock,
  ShieldAlert,
  Eye,
  X,
  Lock,
  Ban,
  RefreshCw,
} from 'lucide-react';
import {
  EasyBuyWorkspaceResponse,
  ebReviewLoanApplication,
  ebNotifyFundWallet,
  ebReviewUnion,
  ebSetUnionStatus,
  ebUpdateUnionDueRule,
  ebFetchUnionLeaderDashboard,
} from '../../../lib/easyBuyStaffApi';
import {
  EasyBuyReceiptData,
  EasyBuyLeaderDashboardResponse,
  formatEasyBuyDueDateTime,
  getProductStarBadge,
} from '../../../utils/easyBuyStorage';
import {
  EasyBuyReceiptModal,
  buildEasyBuyReceiptFromRecord,
} from '../EasyBuyReceiptModal';

interface StaffPanelProps {
  workspace: EasyBuyWorkspaceResponse;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

const REJECT_REASONS = [
  'Insufficient EasyBuy Balance',
  'Low Star',
  'Goods Credit Exceeded',
  'Incomplete Info',
] as const;

export const LoanOfficerDashboardPanel: React.FC<StaffPanelProps> = ({
  workspace,
  onRefresh,
  onToast,
}) => {
  const { applications, orders, settings } = workspace;
  const [tab, setTab] = useState<'pending' | 'active'>('pending');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({});
  const [receiptModal, setReceiptModal] = useState<EasyBuyReceiptData | null>(null);
  const [staffCodeSearch, setStaffCodeSearch] = useState('');

  const pendingApps = useMemo(() => {
    const q = staffCodeSearch.trim().toLowerCase();
    return applications.filter((a) => {
      if (!(a.status === 'pending' || a.status === 'pending_admin')) return false;
      if (!q) return true;
      return (
        String(a.staff_code || '').toLowerCase().includes(q) ||
        String(a.staff_name || '').toLowerCase().includes(q) ||
        String(a.customerName || a.userName || '').toLowerCase().includes(q)
      );
    });
  }, [applications, staffCodeSearch]);

  const activeAndOverdueLoans = useMemo(() => {
    const q = staffCodeSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (!['active', 'overdue'].includes(String(o.status || '').toLowerCase())) return false;
      if (!q) return true;
      return (
        String(o.staff_code || '').toLowerCase().includes(q) ||
        String(o.staff_name || '').toLowerCase().includes(q) ||
        String(o.customerName || o.userName || '').toLowerCase().includes(q)
      );
    });
  }, [orders, staffCodeSearch]);

  const graceMs = Math.max(0, Number(settings.overdueGraceHours ?? 2)) * 60 * 60 * 1000;

  const isOrderOverdue = (o: (typeof orders)[number]): boolean => {
    if (String(o.status).toLowerCase() === 'completed') return false;
    if (String(o.status).toLowerCase() === 'overdue') return true;
    const dueIso = o.nextDueDate || o.nextDue;
    if (!dueIso) return false;
    const dueTs = new Date(dueIso).getTime();
    if (Number.isNaN(dueTs)) return false;
    return Date.now() > dueTs + graceMs;
  };

  const handleApprove = async (app: (typeof applications)[number]) => {
    setBusyId(app.id);
    const res = await ebReviewLoanApplication(app.id, 'approve');
    setBusyId(null);
    if (!res.success) {
      onToast(res.message || 'Could not approve application.', true);
      return;
    }
    onToast(res.message || 'EasyBuy approved & 20% Down Payment deducted from EasyBuy Balance.');
    const createdOrder = (res.data as any)?.order;
    if (createdOrder) {
      setReceiptModal(buildEasyBuyReceiptFromRecord(createdOrder));
    } else {
      setReceiptModal(buildEasyBuyReceiptFromRecord(app));
    }
    await onRefresh();
  };

  const handleReject = async (appId: string) => {
    const selected = rejectReasons[appId] || REJECT_REASONS[0];
    const extra = (rejectNotes[appId] || '').trim();
    const finalReason = extra ? `${selected} — ${extra}` : selected;
    setBusyId(appId);
    const res = await ebReviewLoanApplication(appId, 'reject', finalReason);
    setBusyId(null);
    onToast(res.message || 'Application rejected.', !res.success);
    if (res.success) await onRefresh();
  };

  const handleNotifyFund = async (appId: string) => {
    setBusyId(`notify_${appId}`);
    const res = await ebNotifyFundWallet(appId);
    setBusyId(null);
    onToast(res.message || 'Wallet funding notice sent.', !res.success);
    if (res.success) await onRefresh();
  };

  return (
    <div className="space-y-5">
      {/* Scope Notice */}
      <div className="p-3.5 rounded-2xl bg-indigo-950/40 border border-indigo-500/40 text-xs text-indigo-200 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <FileCheck className="w-4 h-4 text-indigo-400 shrink-0" />
          <span>
            <strong>Approval Officer Authority:</strong> Approve Personal &amp; Group Buy installment orders up to{' '}
            <strong>₦250,000</strong>. Orders above ₦250,000 require EasyBuy CEO approval.
          </span>
        </div>
        <span className="text-[11px] font-bold text-slate-300 bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-700">
          Read-Only on Products &amp; Settings
        </span>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-amber-500/40">
          <span className="text-[11px] text-amber-300 font-bold">Pending Applications</span>
          <p className="text-2xl font-black text-amber-300 mt-1">{pendingApps.length}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
          <span className="text-[11px] text-slate-400 font-bold">Active EasyBuy Orders</span>
          <p className="text-2xl font-black text-white mt-1">{activeAndOverdueLoans.length}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-rose-500/40">
          <span className="text-[11px] text-rose-300 font-bold">Overdue EasyBuy Orders</span>
          <p className="text-2xl font-black text-rose-400 mt-1">
            {activeAndOverdueLoans.filter(isOrderOverdue).length}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-purple-500/40">
          <span className="text-[11px] text-purple-300 font-bold">Escalated (&gt;₦250k)</span>
          <p className="text-2xl font-black text-purple-300 mt-1">
            {pendingApps.filter((a) => Number(a.sellPrice) > 250000).length}
          </p>
        </div>
      </div>

      {/* Sub Tabs + Staff Code Search */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('pending')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
              tab === 'pending'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-900 text-slate-300 border border-slate-800 hover:text-white'
            }`}
          >
            Pending Applications ({pendingApps.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('active')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
              tab === 'active'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-900 text-slate-300 border border-slate-800 hover:text-white'
            }`}
          >
            Active EasyBuy ({activeAndOverdueLoans.length})
          </button>
        </div>

        <input
          type="text"
          value={staffCodeSearch}
          onChange={(e) => setStaffCodeSearch(e.target.value)}
          placeholder="Filter by Staff Code (e.g. EB-COL-008)..."
          className="w-full sm:w-72 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
        />
      </div>

      {tab === 'pending' && (
        <div className="space-y-4">
          {pendingApps.length === 0 ? (
            <div className="p-8 rounded-3xl bg-slate-900/80 border border-slate-800 text-center text-sm text-slate-400">
              No pending EasyBuy applications right now.
            </div>
          ) : (
            pendingApps.map((app) => {
              const requiredStars = getProductStarBadge(app.sellPrice, settings).requiredStars;
              const userStars = Number(app.liveUserStars ?? app.applicantStars ?? 1);
              const starOk = userStars >= requiredStars && userStars >= 2;

              const maxLimit = Number(app.liveMaxLimit ?? 0);
              const usedLimit = Number(app.liveUsedLimit ?? 0);
              const remainingLimit = Math.max(0, maxLimit - usedLimit);
              const limitOk = maxLimit > 0 && usedLimit + app.sellPrice <= maxLimit;

              const downDeposit = Math.max(
                0,
                Number(
                  app.downAmount ??
                    app.downPayment ??
                    Math.round(app.sellPrice * ((app.downPercent || settings.downPercent || 20) / 100))
                )
              );
              const liveBalance = Number(app.liveMainBalance ?? 0);
              const balanceOk = liveBalance >= downDeposit;

              const exceedsOfficerLimit = Number(app.sellPrice) > 250000;
              const canApprove = starOk && limitOk && balanceOk && !exceedsOfficerLimit;

              return (
                <div
                  key={app.id}
                  className={`p-5 rounded-3xl border space-y-4 ${
                    !balanceOk
                      ? 'bg-rose-950/20 border-rose-500/50'
                      : exceedsOfficerLimit
                      ? 'bg-amber-950/20 border-amber-500/50'
                      : 'bg-slate-900/90 border-slate-800'
                  }`}
                >
                  {/* Applicant Header with Face Photo Circle + Handling Staff */}
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-start gap-3">
                      {app.face_photo_url && (
                        <img
                          src={app.face_photo_url}
                          alt={app.userName || app.customerName}
                          className="w-16 h-16 rounded-full object-cover ring-2 ring-emerald-400 shrink-0 shadow-lg"
                        />
                      )}
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-black text-white">
                            {app.userName || app.customerName}
                          </h4>
                          <span className="text-[11px] font-mono bg-slate-800 text-purple-300 px-2 py-0.5 rounded">
                            {app.userUID || app.customerUid}
                          </span>
                          <span className="text-[11px] text-slate-400">{app.customerPhone || app.phone}</span>
                          {app.loanType === 'union' && (
                            <span className="text-[10px] font-black bg-indigo-600/30 text-indigo-200 border border-indigo-500/40 px-2 py-0.5 rounded-full">
                              UNION: {app.unionName}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-bold text-purple-200 mt-1">
                          {app.productName} •{' '}
                          <span className="font-mono text-white">
                            ₦{Number(app.sellPrice).toLocaleString('en-NG')}
                          </span>{' '}
                          ({app.weeksDuration} Weeks • ₦
                          {Number(app.weeklyPayment ?? app.weeklyAmount ?? 0).toLocaleString('en-NG')}/wk)
                        </p>
                        {app.staff_code && (
                          <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-[11px] text-emerald-200 font-bold">
                            <span>
                              Handling Staff: {app.staff_name || 'EasyBuy Staff'} -{' '}
                              <strong className="font-mono text-amber-300">{app.staff_code}</strong>
                              {app.staff_role ? ` - ${app.staff_role}` : ''}
                              {app.staff_phone ? ` - Phone: ${app.staff_phone}` : ''}
                            </span>
                          </div>
                        )}
                        {app.items && app.items.length > 1 && (
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Multi-Product Cart ({app.items.length} items):{' '}
                            {app.items.map((it) => `${it.name} x${it.qty}`).join(', ')}
                          </p>
                        )}
                      </div>
                    </div>

                    {exceedsOfficerLimit && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-black bg-amber-500 text-black px-3 py-1 rounded-full">
                        <Lock className="w-3.5 h-3.5" />
                        Above ₦250,000 — CEO Approval Required
                      </span>
                    )}
                  </div>

                  {/* 4-Step Pre-Approval Checklist */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <div
                      className={`p-3 rounded-2xl border text-xs ${
                        starOk
                          ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
                          : 'bg-rose-950/40 border-rose-500/50 text-rose-200'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-black">
                        {starOk ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <XCircle className="w-4 h-4 text-rose-400" />
                        )}
                        <span>1. Star Rating</span>
                      </div>
                      <p className="mt-1 text-[11px]">
                        User: <strong>{userStars}★</strong> vs Required: <strong>{requiredStars}★</strong>
                      </p>
                    </div>

                    <div
                      className={`p-3 rounded-2xl border text-xs ${
                        limitOk
                          ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
                          : 'bg-rose-950/40 border-rose-500/50 text-rose-200'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-black">
                        {limitOk ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <XCircle className="w-4 h-4 text-rose-400" />
                        )}
                        <span>2. Goods Credit</span>
                      </div>
                      <p className="mt-1 text-[11px] font-mono">
                        Taken ₦{usedLimit.toLocaleString('en-NG')} / ₦{maxLimit.toLocaleString('en-NG')} (Avail: ₦
                        {remainingLimit.toLocaleString('en-NG')})
                      </p>
                    </div>

                    <div
                      className={`p-3 rounded-2xl border text-xs ${
                        balanceOk
                          ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
                          : 'bg-rose-950/50 border-rose-500 text-rose-200'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-black">
                        <Wallet className="w-4 h-4" />
                        <span>3. EasyBuy Balance (Monnify)</span>
                      </div>
                      <p className="mt-1 text-[11px] font-mono">
                        Bal: <strong>₦{liveBalance.toLocaleString('en-NG')}</strong> vs 20% Down:{' '}
                        <strong>₦{downDeposit.toLocaleString('en-NG')}</strong>
                      </p>
                      {!balanceOk && (
                        <span className="inline-block mt-1 text-[10px] font-black bg-rose-600 text-white px-2 py-0.5 rounded">
                          INSUFFICIENT EASYBUY BALANCE
                        </span>
                      )}
                    </div>

                    <div
                      className={`p-3 rounded-2xl border text-xs ${
                        !exceedsOfficerLimit
                          ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
                          : 'bg-amber-950/40 border-amber-500/60 text-amber-200'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-black">
                        <Star className="w-4 h-4" />
                        <span>4. Officer Ceiling</span>
                      </div>
                      <p className="mt-1 text-[11px]">
                        {exceedsOfficerLimit
                          ? 'Over ₦250,000 limit — escalate to CEO'
                          : 'Within ₦250,000 officer authority'}
                      </p>
                    </div>
                  </div>

                  {/* Action Controls */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-slate-800">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={!canApprove || busyId === app.id}
                        onClick={() => handleApprove(app)}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {busyId === app.id
                            ? 'Processing...'
                            : `Approve & Deduct ₦${downDeposit.toLocaleString('en-NG')}`}
                        </span>
                      </button>

                      {!balanceOk && (
                        <button
                          type="button"
                          disabled={busyId === `notify_${app.id}`}
                          onClick={() => handleNotifyFund(app.id)}
                          className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Bell className="w-3.5 h-3.5" />
                          <span>Notify Monnify Transfer</span>
                        </button>
                      )}
                    </div>

                    {/* Reject with Reason Dropdown */}
                    <div className="flex items-center gap-2 flex-wrap">
                      <select
                        value={rejectReasons[app.id] || REJECT_REASONS[0]}
                        onChange={(e) =>
                          setRejectReasons((prev) => ({ ...prev, [app.id]: e.target.value }))
                        }
                        className="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white"
                      >
                        {REJECT_REASONS.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        placeholder="Optional note..."
                        value={rejectNotes[app.id] || ''}
                        onChange={(e) =>
                          setRejectNotes((prev) => ({ ...prev, [app.id]: e.target.value }))
                        }
                        className="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white w-40"
                      />
                      <button
                        type="button"
                        disabled={busyId === app.id}
                        onClick={() => handleReject(app.id)}
                        className="px-3.5 py-2 rounded-xl bg-rose-700 hover:bg-rose-600 text-white text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'active' && (
        <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
          <h3 className="text-sm font-black text-white">Active &amp; Overdue EasyBuy Orders</h3>
          {activeAndOverdueLoans.length === 0 ? (
            <p className="text-xs text-slate-400">No active EasyBuy orders yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-[11px] text-slate-400 border-b border-slate-800">
                    <th className="py-2 pr-3">Customer</th>
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3">Total / Remaining</th>
                    <th className="py-2 pr-3">Weekly Due</th>
                    <th className="py-2 pr-3">Next Due Date</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {activeAndOverdueLoans.map((loan) => {
                    const overdue = isOrderOverdue(loan);
                    const dueLabel = formatEasyBuyDueDateTime(
                      loan.nextDueDate || loan.nextDue
                    );
                    return (
                      <tr
                        key={loan.id}
                        className={overdue ? 'bg-rose-950/40 text-rose-100' : 'text-slate-200'}
                      >
                        <td className="py-2.5 pr-3">
                          <div className={`font-black ${overdue ? 'text-rose-300' : 'text-white'}`}>
                            {loan.userName || loan.customerName}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {loan.userUID || loan.customerUid} • {loan.orderCode || loan.id}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 font-semibold">{loan.productName}</td>
                        <td className="py-2.5 pr-3 font-mono">
                          <div>₦{Number(loan.sellPrice || 0).toLocaleString('en-NG')}</div>
                          <div className="text-[10px] text-amber-300">
                            Bal: ₦
                            {Number(
                              loan.remainingBalance ?? loan.remainingAmount ?? 0
                            ).toLocaleString('en-NG')}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono">
                          ₦{Number(loan.weeklyPayment || 0).toLocaleString('en-NG')}
                        </td>
                        <td className="py-2.5 pr-3 text-[11px]">{dueLabel}</td>
                        <td className="py-2.5 pr-3">
                          {overdue ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black">
                              <AlertTriangle className="w-3 h-3" /> OVERDUE
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 text-[10px] font-black uppercase">
                              {loan.status}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5">
                          <button
                            type="button"
                            onClick={() => setReceiptModal(buildEasyBuyReceiptFromRecord(loan))}
                            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-purple-700 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Receipt className="w-3 h-3" /> Receipt
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {receiptModal && (
        <EasyBuyReceiptModal
          receipt={receiptModal}
          onClose={() => setReceiptModal(null)}
        />
      )}
    </div>
  );
};

export const UnionManagerDashboardPanel: React.FC<StaffPanelProps> = ({
  workspace,
  onRefresh,
  onToast,
}) => {
  const { unions, unionMemberRequests, settings } = workspace;
  const [tab, setTab] = useState<'unions' | 'requests' | 'rules'>('unions');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [graceHours, setGraceHours] = useState<number>(
    Number(settings.overdueGraceHours ?? 2)
  );
  const [leaderView, setLeaderView] = useState<{
    unionName: string;
    data: EasyBuyLeaderDashboardResponse;
  } | null>(null);
  const [loadingLeaderId, setLoadingLeaderId] = useState<string | null>(null);

  const pendingUnions = useMemo(
    () =>
      unions.filter(
        (u) => u.status === 'pending_admin' || u.status === 'waiting_members' || u.status === 'forming'
      ),
    [unions]
  );

  const handleUnionDecision = async (unionId: string, decision: 'approve' | 'reject') => {
    setBusyId(unionId);
    const res = await ebReviewUnion(unionId, decision);
    setBusyId(null);
    onToast(res.message || `Union ${decision}d.`, !res.success);
    if (res.success) await onRefresh();
  };

  const handleUnionStatus = async (unionId: string, status: 'active' | 'closed' | 'rejected') => {
    setBusyId(`st_${unionId}`);
    const res = await ebSetUnionStatus(unionId, status);
    setBusyId(null);
    onToast(res.message || 'Union status updated.', !res.success);
    if (res.success) await onRefresh();
  };

  const handleInspectLeaderDashboard = async (unionId: string, unionName: string) => {
    setLoadingLeaderId(unionId);
    const data = await ebFetchUnionLeaderDashboard(unionId);
    setLoadingLeaderId(null);
    if (!data || !data.success) {
      onToast('Could not load Union Leader Dashboard for this union.', true);
      return;
    }
    setLeaderView({ unionName, data });
  };

  const handleSaveGraceRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('due_rule');
    const res = await ebUpdateUnionDueRule(graceHours);
    setBusyId(null);
    onToast(res.message || 'Union Weekly Due Rule updated.', !res.success);
    if (res.success) await onRefresh();
  };

  return (
    <div className="space-y-5">
      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
          <span className="text-[11px] text-slate-400 font-bold">Total Unions</span>
          <p className="text-2xl font-black text-white mt-1">{unions.length}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-amber-500/40">
          <span className="text-[11px] text-amber-300 font-bold">Pending Unions</span>
          <p className="text-2xl font-black text-amber-300 mt-1">{pendingUnions.length}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-emerald-500/40">
          <span className="text-[11px] text-emerald-300 font-bold">Active Unions</span>
          <p className="text-2xl font-black text-emerald-400 mt-1">
            {unions.filter((u) => u.status === 'active').length}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-indigo-500/40">
          <span className="text-[11px] text-indigo-300 font-bold">Overdue Grace Window</span>
          <p className="text-2xl font-black text-indigo-300 mt-1">
            {Number(settings.overdueGraceHours ?? 2)} hrs
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 flex-wrap">
        {(
          [
            ['unions', `All Unions (${unions.length})`],
            ['requests', `Add Member Requests (${unionMemberRequests.length})`],
            ['rules', 'Weekly Due & Grace Rules'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
              tab === k
                ? 'bg-purple-600 text-white'
                : 'bg-slate-900 text-slate-300 border border-slate-800 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'unions' && (
        <div className="space-y-4">
          {unions.length === 0 ? (
            <div className="p-8 rounded-3xl bg-slate-900/80 border border-slate-800 text-center text-sm text-slate-400">
              No EasyBuy Unions created yet.
            </div>
          ) : (
            unions.map((u) => {
              const members = Array.isArray(u.members) ? u.members : [];
              const approvedCount = members.filter((m) => m.inviteStatus === 'approved').length;
              const isPendingUnion =
                u.status === 'pending_admin' || u.status === 'waiting_members' || u.status === 'forming';
              return (
                <div
                  key={u.id}
                  className={`p-5 rounded-3xl border space-y-3 ${
                    isPendingUnion
                      ? 'bg-amber-950/20 border-amber-500/50'
                      : u.status === 'closed' || u.status === 'rejected'
                      ? 'bg-rose-950/15 border-rose-500/40'
                      : 'bg-slate-900/90 border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <Users className="w-4 h-4 text-purple-400" />
                        <h4 className="text-sm font-black text-white">{u.name}</h4>
                        <span className="text-[10px] font-mono text-slate-400">{u.id}</span>
                        <span
                          className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                            u.status === 'active'
                              ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/40'
                              : isPendingUnion
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              : 'bg-rose-600/30 text-rose-200 border border-rose-500/40'
                          }`}
                        >
                          {u.status.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 mt-1">
                        Leader: <strong className="text-white">{u.creatorName}</strong> (
                        <span className="font-mono text-purple-300">{u.creatorUid}</span>) • Members:{' '}
                        <strong>
                          {approvedCount}/{members.length} Approved
                        </strong>
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={loadingLeaderId === u.id}
                        onClick={() => handleInspectLeaderDashboard(u.id, u.name)}
                        className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>
                          {loadingLeaderId === u.id ? 'Loading...' : 'View Leader Dashboard'}
                        </span>
                      </button>

                      {isPendingUnion && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => handleUnionDecision(u.id, 'approve')}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
                          >
                            Approve Union
                          </button>
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => handleUnionDecision(u.id, 'reject')}
                            className="px-3 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-600 text-white text-xs font-black cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      )}

                      {u.status === 'active' && (
                        <button
                          type="button"
                          disabled={busyId === `st_${u.id}`}
                          onClick={() => handleUnionStatus(u.id, 'closed')}
                          className="px-3 py-1.5 rounded-xl bg-rose-950 hover:bg-rose-700 text-rose-200 border border-rose-500/40 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5" /> Close / Suspend
                        </button>
                      )}

                      {(u.status === 'closed' || u.status === 'rejected') && (
                        <button
                          type="button"
                          disabled={busyId === `st_${u.id}`}
                          onClick={() => handleUnionStatus(u.id, 'active')}
                          className="px-3 py-1.5 rounded-xl bg-emerald-900 hover:bg-emerald-700 text-emerald-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Re-Activate
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Quick Member Roster Pills */}
                  <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800/70">
                    {members.map((m, idx) => (
                      <span
                        key={`${u.id}_m_${idx}`}
                        className="text-[10px] px-2 py-0.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300"
                      >
                        {m.name} ({m.uid}) •{' '}
                        <strong
                          className={
                            m.inviteStatus === 'approved' ? 'text-emerald-400' : 'text-amber-300'
                          }
                        >
                          {m.inviteStatus}
                        </strong>
                      </span>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'requests' && (
        <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
          <h3 className="text-sm font-black text-white">Union Add-Member Requests</h3>
          {unionMemberRequests.length === 0 ? (
            <p className="text-xs text-slate-400">
              All member additions by Union Leaders automatically sync here for oversight. No pending
              escalation requests right now.
            </p>
          ) : (
            <div className="space-y-2">
              {unionMemberRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-3 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-black text-white">
                      {req.memberName} ({req.memberUid})
                    </p>
                    <p className="text-slate-400">
                      Union: {req.unionName} • Requested by {req.requestedByLeader}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-indigo-900/50 text-indigo-200 font-bold uppercase text-[10px]">
                    {req.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'rules' && (
        <form
          onSubmit={handleSaveGraceRule}
          className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-4 max-w-xl"
        >
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-purple-400" />
            <h3 className="text-sm font-black text-white">Union Weekly Due &amp; Grace Rule</h3>
          </div>
          <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-300 space-y-1">
            <p className="font-black text-emerald-400">
              Individual Schedule Rule: Weekly Due = 7 days from each member&apos;s EasyBuy Approval Date
            </p>
            <p className="text-[11px] text-slate-400">
              Each group member has their own exact Next Due Date &amp; Time based on when their
              EasyBuy order was approved. No fixed day of week is hardcoded.
            </p>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1.5">
              Overdue Grace Period (Hours after individual due time)
            </label>
            <input
              type="number"
              min={0}
              max={72}
              value={graceHours}
              onChange={(e) => setGraceHours(Math.max(0, Math.min(72, Number(e.target.value) || 0)))}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono"
            />
          </div>
          <button
            type="submit"
            disabled={busyId === 'due_rule'}
            className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black cursor-pointer"
          >
            {busyId === 'due_rule' ? 'Saving...' : 'Save Weekly Due Grace Rule'}
          </button>
        </form>
      )}

      {/* Leader Dashboard Inspector Modal */}
      {leaderView && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[88vh] overflow-y-auto bg-slate-950 border border-slate-700 rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-black text-white">
                  Leader Dashboard — {leaderView.unionName}
                </h3>
                <p className="text-xs text-slate-400">
                  Individual member repayment schedules • Grace Period:{' '}
                  {leaderView.data.overdueGraceHours}h • Overdue Members:{' '}
                  <strong className="text-rose-400">{leaderView.data.summary.overdueCount}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLeaderView(null)}
                className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {leaderView.data.summary.overdueCount > 0 && (
              <div className="p-3 rounded-2xl bg-rose-950/60 border border-rose-500 text-xs text-rose-200 flex items-center gap-2 font-bold">
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                <span>
                  WARNING: {leaderView.data.summary.overdueCount} member(s) have missed their
                  individual weekly due date (Total Outstanding: ₦
                  {Number(leaderView.data.summary.totalOutstanding || 0).toLocaleString('en-NG')}).
                </span>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-[11px] text-slate-400 border-b border-slate-800">
                    <th className="py-2 pr-3">Member</th>
                    <th className="py-2 pr-3">UID</th>
                    <th className="py-2 pr-3">Stars</th>
                    <th className="py-2 pr-3">Individual Next Due</th>
                    <th className="py-2 pr-3">Amount Due</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Last Paid</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {leaderView.data.members.map((row, idx) => {
                    const isOverdue = row.isOverdue || row.statusForThisWeek === 'overdue';
                    const isPaid =
                      row.statusForThisWeek === 'paid' || row.statusForThisWeek === 'paid_on_time';
                    return (
                      <tr
                        key={`${row.uid}_${idx}`}
                        className={isOverdue ? 'bg-rose-950/50 text-rose-100' : 'text-slate-200'}
                      >
                        <td className="py-2.5 pr-3">
                          <span className={`font-black ${isOverdue ? 'text-rose-300' : 'text-white'}`}>
                            {row.name}
                          </span>
                          {row.isCreator && (
                            <span className="ml-1.5 text-[10px] bg-purple-700 text-white px-1.5 py-0.5 rounded">
                              Leader
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-purple-300">{row.uid}</td>
                        <td className="py-2.5 pr-3">{row.stars}★</td>
                        <td className="py-2.5 pr-3 text-[11px]">
                          {row.nextDueLabel || 'No active EasyBuy'}
                        </td>
                        <td className="py-2.5 pr-3 font-mono">
                          ₦{Number(row.amountDue || 0).toLocaleString('en-NG')}
                        </td>
                        <td className="py-2.5 pr-3">
                          {isOverdue ? (
                            <span className="inline-block px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black">
                              WARNING — OVERDUE
                            </span>
                          ) : isPaid ? (
                            <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-600/30 text-emerald-300 text-[10px] font-black">
                              PAID ON TIME
                            </span>
                          ) : row.activeLoanCount > 0 ? (
                            <span className="inline-block px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-black">
                              Pending Due
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-500">No Active EasyBuy</span>
                          )}
                        </td>
                        <td className="py-2.5 text-[11px] text-slate-400">
                          {row.lastPaidDate ? new Date(row.lastPaidDate).toLocaleDateString() : '-'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
