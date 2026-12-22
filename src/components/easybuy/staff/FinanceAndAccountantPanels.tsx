import React, { useState } from 'react';
import {
  Wallet,
  DollarSign,
  AlertTriangle,
  RotateCcw,
  Users,
  CheckCircle2,
  XCircle,
  Bell,
  FileSpreadsheet,
  Printer,
  Plus,
  Camera,
} from 'lucide-react';
import {
  EasyBuyWorkspaceResponse,
  ebApproveRefund,
  ebConfirmCashCollection,
  ebPayStaffSalary,
  ebLogCollectionContact,
  ebSubmitExpense,
} from '../../../lib/easyBuyStaffApi';
import { EASYBUY_ROLE_META } from '../../../lib/easyBuyStaffTypes';
import { uploadImageToCloudinary } from '../../../lib/cloudinary';
import { compressImageToSmallDataUrl } from '../../../lib/imageOptimization';

interface PanelProps {
  workspace: EasyBuyWorkspaceResponse;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isErr?: boolean) => void;
}

export const FinanceDashboardPanel: React.FC<PanelProps> = ({ workspace, onRefresh, onToast }) => {
  const [tab, setTab] = useState<'wallet' | 'deposits' | 'weekly' | 'overdue' | 'refunds' | 'cash' | 'salaries'>(
    'wallet'
  );
  const [busy, setBusy] = useState(false);
  const [bonusByStaff, setBonusByStaff] = useState<Record<string, string>>({});

  const { companyWallet, applications, orders, cashCollections, staffList, salaryPayments, settings } =
    workspace;

  const pendingCash = cashCollections.filter((c) => c.status === 'pending_finance');
  const overdueOrders = orders.filter(
    (o) => o.status !== 'completed' && (o.status === 'overdue' || Number(o.daysOverdue || 0) > 0)
  );
  const rejectedApps = applications.filter((a) => a.status === 'rejected');

  return (
    <div className="space-y-6">
      {/* Finance Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['wallet', 'EasyBuy Wallet'],
            ['deposits', `First Deposits (${applications.length})`],
            ['weekly', `Weekly Collections (${orders.length})`],
            ['cash', `Pending Cash Confirm (${pendingCash.length})`],
            ['overdue', `Overdue (${overdueOrders.length})`],
            ['refunds', `Refunds (${rejectedApps.filter((a) => !a.refunded).length})`],
            ['salaries', `EasyBuy Salaries (${staffList.length})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3 py-2 rounded-2xl text-xs font-black transition cursor-pointer ${
              tab === k
                ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow'
                : 'bg-slate-900 border border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'wallet' && companyWallet && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-3xl bg-emerald-950/30 border border-emerald-500/40">
            <span className="text-xs text-emerald-300 font-bold">Total In (Deposits + Weekly + Cash)</span>
            <p className="text-2xl font-black text-emerald-400 font-mono mt-1">
              ₦{companyWallet.totalIn.toLocaleString('en-NG')}
            </p>
            <p className="text-[11px] text-slate-400 mt-2">
              Deposits: ₦{companyWallet.totalFirstDepositsIn.toLocaleString('en-NG')}
            </p>
          </div>
          <div className="p-5 rounded-3xl bg-rose-950/30 border border-rose-500/40">
            <span className="text-xs text-rose-300 font-bold">Total Out (Refunds + Salaries + Exp.)</span>
            <p className="text-2xl font-black text-rose-400 font-mono mt-1">
              ₦{companyWallet.totalOut.toLocaleString('en-NG')}
            </p>
            <p className="text-[11px] text-slate-400 mt-2">
              Salaries: ₦{companyWallet.totalSalariesOut.toLocaleString('en-NG')}
            </p>
          </div>
          <div className="p-5 rounded-3xl bg-slate-900/90 border border-purple-700/50">
            <span className="text-xs text-purple-300 font-bold">EasyBuy Company Wallet Balance</span>
            <p className="text-2xl font-black text-white font-mono mt-1">
              ₦{companyWallet.netBalance.toLocaleString('en-NG')}
            </p>
            <p className="text-[11px] text-purple-300 mt-2">Isolated EasyBuy Fund Only</p>
          </div>
          <div className="p-5 rounded-3xl bg-slate-900/90 border border-amber-500/40">
            <span className="text-xs text-amber-300 font-bold">Profit Today</span>
            <p className="text-2xl font-black text-amber-300 font-mono mt-1">
              ₦{companyWallet.profitToday.toLocaleString('en-NG')}
            </p>
            <p className="text-[11px] text-slate-400 mt-2">
              Collected Today: ₦{companyWallet.collectedToday.toLocaleString('en-NG')}
            </p>
          </div>
        </div>
      )}

      {tab === 'deposits' && (
        <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            <Wallet className="w-4 h-4 text-emerald-400" />
            <span>First Deposit Collection Ledger</span>
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-[10px] uppercase text-slate-400 border-b border-slate-800">
                  <th className="py-2.5 pr-3">User</th>
                  <th className="py-2.5 pr-3">Product</th>
                  <th className="py-2.5 pr-3">Deposit</th>
                  <th className="py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {applications.map((app) => {
                  const collected = app.status === 'approved' || Boolean(app.downPaymentPaid);
                  return (
                    <tr key={app.id}>
                      <td className="py-2.5 pr-3 font-bold text-white">
                        {app.userName || app.customerName}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-300">{app.productName}</td>
                      <td className="py-2.5 pr-3 font-mono font-bold text-amber-300">
                        ₦{Number(app.downPaymentAmount || app.downAmount || 0).toLocaleString('en-NG')}
                      </td>
                      <td className="py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            collected
                              ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                              : 'bg-amber-950 text-amber-300 border border-amber-500/40'
                          }`}
                        >
                          {collected ? 'Collected' : 'Pending'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'weekly' && (
        <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h3 className="text-sm font-black text-white">Weekly Payments (Auto-Deduct + Manual)</h3>
            <span className="text-xs font-mono font-black text-emerald-400">
              Total Collected Today: ₦{(companyWallet?.collectedToday || 0).toLocaleString('en-NG')}
            </span>
          </div>
          <div className="space-y-2">
            {orders.map((ord) => (
              <div
                key={ord.id}
                className="p-3 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-xs"
              >
                <div>
                  <p className="font-bold text-white">
                    {ord.userName || ord.customerName} — {ord.productName}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Paid Weeks: {ord.paidWeeks}/{ord.totalWeeks} • Weekly: ₦
                    {Number(ord.weeklyPayment || ord.weeklyAmount || 0).toLocaleString('en-NG')}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono font-black text-emerald-400">
                    Paid: ₦
                    {(
                      Number(ord.paidWeeks || 0) *
                      Number(ord.weeklyPayment || ord.weeklyAmount || 0)
                    ).toLocaleString('en-NG')}
                  </p>
                  <p className="text-[10px] text-slate-400">
                    Rem: ₦{Number(ord.remainingBalance ?? ord.remainingAmount ?? 0).toLocaleString('en-NG')}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'cash' && (
        <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
          <h3 className="text-sm font-black text-white">
            Cash Collections Submitted by Collection Officers &amp; Field Agents
          </h3>
          {cashCollections.length === 0 ? (
            <p className="text-xs text-slate-400">No cash collection records submitted yet.</p>
          ) : (
            cashCollections.map((c) => (
              <div
                key={c.id}
                className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 text-xs flex items-start justify-between gap-3 flex-wrap"
              >
                <div className="space-y-1">
                  <p className="font-black text-white">
                    {c.userName} ({c.orderCode}) —{' '}
                    <span className="text-emerald-400 font-mono">
                      ₦{c.amount.toLocaleString('en-NG')}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Type: {c.paymentType.replace('_', ' ')} • Collected By:{' '}
                    <span className="font-mono text-emerald-300 font-bold">
                      {c.collectedByPersonalCode
                        ? `${c.collectedByPersonalCode} (${c.collectedByName})`
                        : c.collectedByName}
                    </span>
                  </p>
                  {c.receiptPhoto && (
                    <img
                      src={c.receiptPhoto}
                      alt="Cash receipt"
                      className="w-16 h-16 rounded-xl object-cover border border-slate-700"
                    />
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {c.status === 'pending_finance' ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          const r = await ebConfirmCashCollection(c.id, 'confirm');
                          setBusy(false);
                          onToast(r.message || 'Cash confirmed', !r.success);
                          if (r.success) await onRefresh();
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-black flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Confirm &amp; Update EasyBuy
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          const r = await ebConfirmCashCollection(c.id, 'reject', 'Receipt unverified');
                          setBusy(false);
                          onToast(r.message || 'Rejected', !r.success);
                          if (r.success) await onRefresh();
                        }}
                        className="px-3 py-1.5 rounded-xl bg-rose-950 text-rose-200 font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    </>
                  ) : (
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                        c.status === 'confirmed'
                          ? 'bg-emerald-950 text-emerald-300'
                          : 'bg-rose-950 text-rose-300'
                      }`}
                    >
                      {c.status}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'overdue' && (
        <div className="p-5 rounded-3xl bg-slate-900/90 border border-rose-500/40 space-y-3">
          <h3 className="text-sm font-black text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            <span>Overdue Payments (+ ₦{(settings.lateFee || 1000).toLocaleString('en-NG')} Penalty)</span>
          </h3>
          {overdueOrders.length === 0 ? (
            <p className="text-xs text-slate-400">No overdue EasyBuy payments right now.</p>
          ) : (
            overdueOrders.map((ord) => (
              <div
                key={ord.id}
                className="p-3.5 rounded-2xl bg-rose-950/30 border border-rose-500/40 flex items-center justify-between gap-2 text-xs flex-wrap"
              >
                <div>
                  <p className="font-black text-white">
                    {ord.userName || ord.customerName} ({ord.customerPhone})
                  </p>
                  <p className="text-rose-200 font-mono">
                    Remaining: ₦{Number(ord.remainingBalance ?? ord.remainingAmount ?? 0).toLocaleString('en-NG')} • Penalty: ₦
                    {Number(ord.penaltyAmount || settings.lateFee || 1000).toLocaleString('en-NG')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const r = await ebLogCollectionContact({
                      orderId: ord.id,
                      orderCode: ord.orderCode || ord.id,
                      userName: ord.userName || ord.customerName,
                      userPhone: ord.customerPhone,
                      actionType: 'reminder_sent',
                      note: 'Finance Officer sent overdue reminder with late fee notice.',
                    });
                    setBusy(false);
                    onToast(r.message || 'Reminder sent.', !r.success);
                    if (r.success) await onRefresh();
                  }}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black flex items-center gap-1 cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" /> Send Reminder
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'refunds' && (
        <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-amber-400" />
            <span>Rejected Applications — Approve Down Payment Refund to EasyBuy Balance</span>
          </h3>
          {rejectedApps.length === 0 ? (
            <p className="text-xs text-slate-400">No rejected applications awaiting refund.</p>
          ) : (
            rejectedApps.map((app) => (
              <div
                key={app.id}
                className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3 text-xs flex-wrap"
              >
                <div>
                  <p className="font-bold text-white">
                    {app.userName || app.customerName} — {app.productName}
                  </p>
                  <p className="text-amber-300 font-mono">
                    First Deposit: ₦{Number(app.downPaymentAmount || app.downAmount || 0).toLocaleString('en-NG')}
                  </p>
                </div>
                {app.refunded ? (
                  <span className="px-2.5 py-1 rounded-full bg-emerald-950 text-emerald-300 text-[10px] font-black">
                    REFUNDED
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      const r = await ebApproveRefund(app.id);
                      setBusy(false);
                      onToast(r.message || 'Refund approved', !r.success);
                      if (r.success) await onRefresh();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black cursor-pointer"
                  >
                    Approve Refund to EasyBuy Balance
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'salaries' && (
        <div className="space-y-4">
          <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-400" />
              <span>EasyBuy Staff Salaries (Paid from EasyBuy Wallet Only)</span>
            </h3>
            <div className="space-y-2">
              {staffList
                .filter((s) => s.salary > 0)
                .map((st) => (
                  <div
                    key={st.id}
                    className="p-3 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-xs flex-wrap"
                  >
                    <div>
                      <p className="font-black text-white">
                        {st.name} <span className="text-purple-300 font-mono">({st.staffCode})</span>
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {EASYBUY_ROLE_META[st.role].shortTitle} • Base Salary:{' '}
                        <strong className="text-emerald-400">₦{st.salary.toLocaleString('en-NG')}</strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="0"
                        value={bonusByStaff[st.id] || ''}
                        onChange={(e) =>
                          setBonusByStaff((prev) => ({ ...prev, [st.id]: e.target.value }))
                        }
                        placeholder="Bonus (₦)"
                        className="w-24 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          const r = await ebPayStaffSalary({
                            staffId: st.id,
                            bonusAmount: Number(bonusByStaff[st.id]) || 0,
                          });
                          setBusy(false);
                          onToast(r.message || 'Salary paid', !r.success);
                          if (r.success) await onRefresh();
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black cursor-pointer"
                      >
                        Pay Salary
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>

          {salaryPayments.length > 0 && (
            <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-2">
              <h4 className="text-xs font-black text-slate-300 uppercase">Recent Salary Disbursements</h4>
              {salaryPayments.slice(0, 10).map((sp) => (
                <div
                  key={sp.id}
                  className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 flex justify-between text-xs"
                >
                  <span className="text-white font-bold">
                    {sp.staffName} ({sp.monthLabel})
                  </span>
                  <span className="font-mono text-emerald-400 font-black">
                    ₦{sp.totalPaid.toLocaleString('en-NG')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const AccountantDashboardPanel: React.FC<PanelProps> = ({ workspace, onRefresh, onToast }) => {
  const [dateFilter, setDateFilter] = useState('');
  const [expTitle, setExpTitle] = useState('');
  const [expCat, setExpCat] = useState('Inventory Purchase');
  const [expAmount, setExpAmount] = useState('');
  const [expPhoto, setExpPhoto] = useState('');
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);

  const { companyWallet, orders, applications, expenses, salaryPayments, cashCollections } = workspace;

  // Build unified EasyBuy Ledger rows
  const ledgerRows = [
    ...orders.map((o) => ({
      date: String(o.approvedDate || o.startDate || '').slice(0, 10),
      type: 'Down Payment / Installment',
      ref: o.orderCode || o.id,
      party: o.userName || o.customerName,
      direction: 'IN' as const,
      amount:
        Number(o.downPaymentAmount || o.downAmount || 0) +
        Number(o.paidWeeks || 0) * Number(o.weeklyPayment || o.weeklyAmount || 0),
    })),
    ...cashCollections
      .filter((c) => c.status === 'confirmed')
      .map((c) => ({
        date: String(c.confirmedAt || c.createdAt).slice(0, 10),
        type: 'Confirmed Cash Collection',
        ref: c.orderCode,
        party: c.userName,
        direction: 'IN' as const,
        amount: c.amount,
      })),
    ...applications
      .filter((a) => a.refunded)
      .map((a) => ({
        date: String(a.reviewedAt || a.createdAt).slice(0, 10),
        type: 'Deposit Refund',
        ref: a.refundTxRef || a.appCode || a.id,
        party: a.userName || a.customerName,
        direction: 'OUT' as const,
        amount: Number(a.downPaymentAmount || a.downAmount || 0),
      })),
    ...salaryPayments.map((s) => ({
      date: String(s.paidAt).slice(0, 10),
      type: 'EasyBuy Staff Salary',
      ref: s.staffCode,
      party: s.staffName,
      direction: 'OUT' as const,
      amount: s.totalPaid,
    })),
    ...expenses
      .filter((e) => e.status === 'approved')
      .map((e) => ({
        date: String(e.reviewedAt || e.createdAt).slice(0, 10),
        type: `Expense: ${e.category}`,
        ref: e.id,
        party: e.title,
        direction: 'OUT' as const,
        amount: e.amount,
      })),
  ].filter((row) => (!dateFilter ? true : row.date === dateFilter));

  const handleExportCsv = () => {
    const header = ['Date', 'Type', 'Reference', 'Party/Description', 'Direction', 'Amount (NGN)'];
    const lines = [
      header.join(','),
      ...ledgerRows.map((r) =>
        [r.date, r.type, r.ref, `"${String(r.party).replace(/"/g, '""')}"`, r.direction, r.amount].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `EasyBuy-Ledger-${dateFilter || 'All'}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    onToast('EasyBuy Ledger CSV exported.');
  };

  const handleUploadReceipt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      let url = '';
      try {
        url = await uploadImageToCloudinary(file, { folder: 'naznet/easybuy-receipts' });
      } catch {
        url = await compressImageToSmallDataUrl(file);
      }
      setExpPhoto(url);
      onToast('Expense receipt photo attached.');
    } catch {
      onToast('Failed to process photo.', true);
    } finally {
      setUploading(false);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await ebSubmitExpense({
      title: expTitle,
      category: expCat,
      amount: Number(expAmount) || 0,
      receiptPhoto: expPhoto || undefined,
    });
    setBusy(false);
    onToast(res.message || 'Expense submitted.', !res.success);
    if (res.success) {
      setExpTitle('');
      setExpAmount('');
      setExpPhoto('');
      await onRefresh();
    }
  };

  return (
    <div className="space-y-6">
      {/* Automated Daily EasyBuy Report */}
      {companyWallet && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
            <span className="text-[10px] text-slate-400 font-bold">First Deposits Collected</span>
            <p className="text-lg font-black text-emerald-400 font-mono mt-1">
              ₦{companyWallet.totalFirstDepositsIn.toLocaleString('en-NG')}
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
            <span className="text-[10px] text-slate-400 font-bold">Weekly Collected</span>
            <p className="text-lg font-black text-emerald-400 font-mono mt-1">
              ₦{companyWallet.totalWeeklyCollectedIn.toLocaleString('en-NG')}
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
            <span className="text-[10px] text-slate-400 font-bold">Total Overdue</span>
            <p className="text-lg font-black text-rose-400 font-mono mt-1">
              ₦{workspace.kpis.totalOverdueAmount.toLocaleString('en-NG')}
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
            <span className="text-[10px] text-slate-400 font-bold">Total Refunds</span>
            <p className="text-lg font-black text-amber-300 font-mono mt-1">
              ₦{companyWallet.totalRefundsOut.toLocaleString('en-NG')}
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-900/90 border border-emerald-500/40">
            <span className="text-[10px] text-emerald-300 font-bold">Profit Today</span>
            <p className="text-lg font-black text-white font-mono mt-1">
              ₦{companyWallet.profitToday.toLocaleString('en-NG')}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* EasyBuy Expenses Form */}
        <form
          onSubmit={handleAddExpense}
          className="lg:col-span-5 p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3"
        >
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-blue-400" />
            <span>Log EasyBuy Expense (Sent to Manager)</span>
          </h3>
          <input
            type="text"
            required
            value={expTitle}
            onChange={(e) => setExpTitle(e.target.value)}
            placeholder='e.g. "Bought 10 Atiku Kaftan"'
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={expCat}
              onChange={(e) => setExpCat(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            >
              <option value="Inventory Purchase">Inventory Purchase</option>
              <option value="Logistics / Fuel">Logistics / Fuel</option>
              <option value="Office / Operations">Office / Operations</option>
              <option value="Marketing">Marketing</option>
            </select>
            <input
              type="number"
              required
              min="1"
              value={expAmount}
              onChange={(e) => setExpAmount(e.target.value)}
              placeholder="Amount (₦)"
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            />
          </div>
          <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-950 border border-dashed border-slate-700 text-xs text-purple-300 cursor-pointer">
            <Camera className="w-4 h-4" />
            <span>{uploading ? 'Uploading receipt...' : expPhoto ? 'Receipt photo attached' : 'Upload Receipt Photo'}</span>
            <input type="file" accept="image/*" onChange={handleUploadReceipt} className="hidden" />
          </label>
          <button
            type="submit"
            disabled={busy || uploading}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black cursor-pointer"
          >
            Submit Expense for Manager Approval
          </button>

          {expenses.length > 0 && (
            <div className="pt-3 border-t border-slate-800 space-y-2 max-h-56 overflow-y-auto scrollbar-none">
              {expenses.map((ex) => (
                <div key={ex.id} className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs flex justify-between gap-2">
                  <div>
                    <p className="font-bold text-white">{ex.title}</p>
                    <p className="text-[10px] text-slate-400">₦{ex.amount.toLocaleString('en-NG')} • {ex.category}</p>
                  </div>
                  <span className="text-[10px] font-black uppercase text-amber-300">{ex.status}</span>
                </div>
              ))}
            </div>
          )}
        </form>

        {/* EasyBuy Ledger + Export */}
        <div className="lg:col-span-7 p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-emerald-400" />
              <span>EasyBuy Financial Ledger ({ledgerRows.length})</span>
            </h3>
            <div className="flex items-center gap-2 flex-wrap">
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                onClick={handleExportCsv}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel/CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Print PDF
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-96 overflow-y-auto scrollbar-none">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-[10px] text-slate-400 uppercase border-b border-slate-800">
                  <th className="py-2 pr-2">Date</th>
                  <th className="py-2 pr-2">Type</th>
                  <th className="py-2 pr-2">Description</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {ledgerRows.map((r, i) => (
                  <tr key={`${r.ref}-${i}`}>
                    <td className="py-2 pr-2 text-slate-400 font-mono">{r.date}</td>
                    <td className="py-2 pr-2 text-purple-300 font-semibold">{r.type}</td>
                    <td className="py-2 pr-2 text-white">{r.party}</td>
                    <td
                      className={`py-2 text-right font-mono font-black ${
                        r.direction === 'IN' ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {r.direction === 'IN' ? '+' : '-'}₦{r.amount.toLocaleString('en-NG')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
