import React, { useState } from 'react';
import {
  Users,
  Settings,
  Activity,
  FileText,
  Plus,
  CheckCircle2,
  XCircle,
  ShieldAlert,
  ClipboardList,
  DollarSign,
  Send,
  Trash2,
  Ban,
  UserCheck,
  KeyRound,
  ShoppingBag,
  AlertTriangle,
  IdCard,
  RotateCw,
  Search,
} from 'lucide-react';
import {
  EasyBuyWorkspaceResponse,
  ebAddStaff,
  ebUpdateStaff,
  ebDeleteStaff,
  ebRegenerateStaffCode,
  ebAssignTask,
  ebSubmitDailyReport,
  ebReviewLoanApplication,
  ebApproveRefund,
  ebReviewUnion,
  ebSetUnionStatus,
  ebReviewBlacklist,
  ebReviewExpense,
  ebSaveEasyBuySettings,
} from '../../../lib/easyBuyStaffApi';
import {
  EASYBUY_ROLE_META,
  generateEasyBuyPersonalCode,
  type EasyBuyStaffMember,
  type EasyBuyStaffRole,
} from '../../../lib/easyBuyStaffTypes';
import { EasyBuySettingsPanel } from '../../admin/EasyBuySettingsPanel';
import { EasyBuyStaffIdCardModal } from './EasyBuyStaffIdCardModal';

interface PanelProps {
  workspace: EasyBuyWorkspaceResponse;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isErr?: boolean) => void;
}

export const CeoDashboardPanel: React.FC<PanelProps> = ({ workspace, onRefresh, onToast }) => {
  const [tab, setTab] = useState<'overview' | 'staff' | 'high_loans' | 'settings' | 'logs' | 'reports'>(
    'overview'
  );
  const [busy, setBusy] = useState(false);

  // Add Staff form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<EasyBuyStaffRole>('easybuy_loans');
  const [newPersonalCode, setNewPersonalCode] = useState(() =>
    generateEasyBuyPersonalCode(
      'easybuy_loans',
      workspace.staffList.length + 1,
      workspace.staffList.map((s) => s.personalCode || '')
    )
  );
  const [newSalary, setNewSalary] = useState('100000');
  const [newCommission, setNewCommission] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [idCardStaff, setIdCardStaff] = useState<EasyBuyStaffMember | null>(null);
  const [logSearchCode, setLogSearchCode] = useState('');

  // Inline edit salary / password state
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [editSalaryVal, setEditSalaryVal] = useState('');
  const [editPassVal, setEditPassVal] = useState('');

  const { kpis, staffList, applications, unions, activityLogs, dailyReports, companyWallet, settings } =
    workspace;

  const pendingApps = applications.filter(
    (a) => a.status === 'pending' || a.status === 'pending_admin'
  );
  const highValueApps = pendingApps.filter((a) => Number(a.sellPrice || 0) > 250000);

  const filteredActivityLogs = activityLogs.filter((l) => {
    const q = logSearchCode.trim().toLowerCase();
    if (!q) return true;
    return (
      (l.personalCode || '').toLowerCase().includes(q) ||
      (l.staffCode || '').toLowerCase().includes(q) ||
      (l.staffName || '').toLowerCase().includes(q) ||
      (l.action || '').toLowerCase().includes(q) ||
      (l.details || '').toLowerCase().includes(q)
    );
  });

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const codeClean = newPersonalCode.trim().toUpperCase();
    if (!codeClean) {
      onToast('Unique Staff Code is required.', true);
      return;
    }
    if (staffList.some((s) => (s.personalCode || '').toUpperCase() === codeClean)) {
      onToast('Code already exists, choose another', true);
      return;
    }
    setBusy(true);
    const res = await ebAddStaff({
      name: newName,
      email: newEmail,
      phone: newPhone,
      role: newRole,
      personalCode: codeClean,
      salary: Number(newSalary) || 0,
      commissionNote: newCommission,
      password: newPassword,
    });
    setBusy(false);
    if (!res.success) {
      onToast(res.message || 'Could not add staff.', true);
      return;
    }
    setNewName('');
    setNewEmail('');
    setNewPhone('');
    setNewPersonalCode(
      generateEasyBuyPersonalCode(
        newRole,
        staffList.length + 2,
        [...staffList.map((s) => s.personalCode || ''), codeClean]
      )
    );
    setNewSalary('100000');
    setNewCommission('');
    setNewPassword('');
    onToast(res.message || 'EasyBuy staff added.');
    await onRefresh();
  };

  const handleRegenerateCode = async (st: EasyBuyStaffMember) => {
    setBusy(true);
    const res = await ebRegenerateStaffCode(st.id);
    setBusy(false);
    onToast(res.message || (res.success ? 'Staff Code regenerated.' : 'Failed.'), !res.success);
    if (res.success) await onRefresh();
  };

  const handleSaveStaffEdit = async (staffId: string) => {
    setBusy(true);
    const payload: { salary?: number; newPassword?: string } = {};
    if (editSalaryVal !== '') payload.salary = Number(editSalaryVal) || 0;
    if (editPassVal.trim()) payload.newPassword = editPassVal.trim();
    const res = await ebUpdateStaff(staffId, payload);
    setBusy(false);
    if (!res.success) {
      onToast(res.message || 'Update failed.', true);
      return;
    }
    setEditingStaffId(null);
    setEditSalaryVal('');
    setEditPassVal('');
    onToast(res.message || 'Staff updated.');
    await onRefresh();
  };

  const handleToggleSuspend = async (staffId: string, currentStatus: 'active' | 'suspended') => {
    setBusy(true);
    const next = currentStatus === 'suspended' ? 'active' : 'suspended';
    const res = await ebUpdateStaff(staffId, { status: next });
    setBusy(false);
    onToast(res.message || `Staff ${next}`, !res.success);
    if (res.success) await onRefresh();
  };

  const handleRemoveStaff = async (staffId: string) => {
    setBusy(true);
    const res = await ebDeleteStaff(staffId);
    setBusy(false);
    onToast(res.message || 'Removed.', !res.success);
    if (res.success) await onRefresh();
  };

  const handleApproveLoan = async (appId: string, decision: 'approve' | 'reject') => {
    setBusy(true);
    const res = await ebReviewLoanApplication(
      appId,
      decision,
      decision === 'reject' ? 'Rejected by EasyBuy CEO' : undefined
    );
    setBusy(false);
    onToast(res.message || 'Decision recorded.', !res.success);
    if (res.success) await onRefresh();
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['overview', 'Executive Overview'],
            ['staff', `EasyBuy Staff (${staffList.length})`],
            ['high_loans', `High-Value EasyBuy >₦250k (${highValueApps.length})`],
            ['settings', 'EasyBuy Settings'],
            ['logs', `Activity Log (${activityLogs.length})`],
            ['reports', `Daily Reports (${dailyReports.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3.5 py-2 rounded-2xl text-xs font-black transition cursor-pointer ${
              tab === key
                ? 'bg-gradient-to-r from-amber-500 to-purple-600 text-white shadow'
                : 'bg-slate-900 border border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-5">
          {/* CEO 7-Metric Executive KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Total EasyBuy Orders</span>
              <p className="text-2xl font-black text-white mt-1">{kpis.totalLoans}</p>
              <p className="text-[10px] text-emerald-400 mt-1">
                {kpis.activeLoans} Active • {kpis.completedLoans} Completed
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Total Collected</span>
              <p className="text-2xl font-black text-emerald-400 mt-1 font-mono">
                ₦{kpis.totalCollected.toLocaleString('en-NG')}
              </p>
              <p className="text-[10px] text-slate-400 mt-1">
                Today: ₦{(companyWallet?.collectedToday || 0).toLocaleString('en-NG')}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-rose-500/40">
              <span className="text-[11px] text-rose-300 font-bold">Total Overdue</span>
              <p className="text-2xl font-black text-rose-400 mt-1">{kpis.totalOverdueCount}</p>
              <p className="text-[10px] text-rose-300 mt-1 font-mono">
                ₦{kpis.totalOverdueAmount.toLocaleString('en-NG')} Owed
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-amber-500/40">
              <span className="text-[11px] text-amber-300 font-bold">Total Pending Apps</span>
              <p className="text-2xl font-black text-amber-300 mt-1">{kpis.totalPendingApps}</p>
              <p className="text-[10px] text-slate-400 mt-1">
                {highValueApps.length} above ₦250,000 (CEO Only)
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Total Products</span>
              <p className="text-2xl font-black text-purple-300 mt-1">{kpis.totalProducts}</p>
              <p className="text-[10px] text-rose-400 mt-1">{kpis.lowStockProducts} Low Stock (&lt;5)</p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Total Unions</span>
              <p className="text-2xl font-black text-indigo-300 mt-1">{kpis.totalUnions}</p>
              <p className="text-[10px] text-amber-300 mt-1">{kpis.pendingUnions} Pending Approval</p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-emerald-500/40">
              <span className="text-[11px] text-emerald-300 font-bold">Staff Online (5 min)</span>
              <p className="text-2xl font-black text-emerald-400 mt-1">
                {kpis.totalStaffOnline} / {kpis.totalStaff}
              </p>
              <p className="text-[10px] text-slate-400 mt-1">Live heartbeat active</p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">EasyBuy Wallet Net</span>
              <p className="text-2xl font-black text-white mt-1 font-mono">
                ₦{(companyWallet?.netBalance || 0).toLocaleString('en-NG')}
              </p>
              <p className="text-[10px] text-emerald-400 mt-1">
                Profit Today: ₦{(companyWallet?.profitToday || 0).toLocaleString('en-NG')}
              </p>
            </div>
          </div>

          {/* Quick Pending Unions & Recent Activity */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-purple-400" />
                <span>Latest Staff Activity</span>
              </h3>
              {activityLogs.length === 0 ? (
                <p className="text-xs text-slate-400">No staff actions recorded yet.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto scrollbar-none">
                  {activityLogs.slice(0, 12).map((log) => (
                    <div
                      key={log.id}
                      className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white">
                          {log.staffName}{' '}
                          <span className="text-emerald-300 font-mono">
                            ({log.personalCode || log.staffCode})
                          </span>
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {new Date(log.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 mt-0.5">{log.details}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-amber-400" />
                <span>Latest Daily Reports from General Manager</span>
              </h3>
              {dailyReports.length === 0 ? (
                <p className="text-xs text-slate-400">No daily reports submitted yet.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto scrollbar-none">
                  {dailyReports.slice(0, 6).map((rep) => (
                    <div
                      key={rep.id}
                      className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1"
                    >
                      <div className="flex justify-between">
                        <span className="font-black text-amber-300">{rep.dateLabel}</span>
                        <span className="text-[10px] text-slate-400">By {rep.submittedBy}</span>
                      </div>
                      <p className="text-slate-200">{rep.highlights}</p>
                      <p className="text-[10px] text-emerald-400">
                        Orders: {rep.totalLoans} • Collected: ₦{rep.totalCollected.toLocaleString('en-NG')} • Overdue: {rep.totalOverdue}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'staff' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Add EasyBuy Staff Form (CEO Only) */}
          <form
            onSubmit={handleAddStaff}
            className="lg:col-span-4 p-5 rounded-3xl bg-slate-900/90 border border-purple-700/50 space-y-3"
          >
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-purple-400" />
              <span>Add EasyBuy Staff (CEO Only)</span>
            </h3>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full Name"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            />
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Email (e.g. staff@easybuy.naznet.ng)"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            />
            <input
              type="text"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="Phone Number"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            />
            <select
              value={newRole}
              onChange={(e) => {
                const nextR = e.target.value as EasyBuyStaffRole;
                setNewRole(nextR);
                setNewPersonalCode(
                  generateEasyBuyPersonalCode(
                    nextR,
                    staffList.length + 1,
                    staffList.map((s) => s.personalCode || '')
                  )
                );
              }}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            >
              {(Object.keys(EASYBUY_ROLE_META) as EasyBuyStaffRole[]).map((r) => (
                <option key={r} value={r}>
                  {EASYBUY_ROLE_META[r].title}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                required
                value={newPersonalCode}
                onChange={(e) => setNewPersonalCode(e.target.value.toUpperCase())}
                placeholder="Staff Code * (EB-ROLE-00X-XXXX)"
                className="flex-1 bg-slate-950 border border-emerald-500/40 rounded-xl px-3 py-2 text-xs font-mono font-bold text-emerald-300 uppercase"
              />
              <button
                type="button"
                onClick={() =>
                  setNewPersonalCode(
                    generateEasyBuyPersonalCode(
                      newRole,
                      staffList.length + 1,
                      staffList.map((s) => s.personalCode || '')
                    )
                  )
                }
                className="px-2.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black cursor-pointer shrink-0"
              >
                Auto
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min="0"
                value={newSalary}
                onChange={(e) => setNewSalary(e.target.value)}
                placeholder="Monthly Salary (₦)"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                value={newCommission}
                onChange={(e) => setNewCommission(e.target.value)}
                placeholder="Commission note"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Initial Password (min 6 chars)"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white text-xs font-black cursor-pointer disabled:opacity-60"
            >
              Create EasyBuy Staff Account
            </button>
          </form>

          {/* Staff Directory Table */}
          <div className="lg:col-span-8 p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-400" />
              <span>All EasyBuy Staff — Salary, Password &amp; Suspend Control</span>
            </h3>
            <div className="space-y-2.5 max-h-[560px] overflow-y-auto scrollbar-none">
              {staffList.map((st) => {
                const isEditing = editingStaffId === st.id;
                const isSelf = st.role === 'easybuy_ceo';
                return (
                  <div
                    key={st.id}
                    className={`p-3.5 rounded-2xl border space-y-2 ${
                      st.status === 'suspended'
                        ? 'bg-rose-950/30 border-rose-500/40'
                        : 'bg-slate-950 border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`w-2.5 h-2.5 rounded-full ${
                              st.isOnline ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'
                            }`}
                            title={st.isOnline ? 'Online (last 5 mins)' : 'Offline'}
                          />
                          <span className="text-xs font-black text-white">{st.name}</span>
                          <span className="text-[10px] font-mono font-black text-emerald-300 bg-emerald-950/60 border border-emerald-500/40 px-1.5 py-0.5 rounded">
                            {st.personalCode || st.staffCode}
                          </span>
                          <span className="text-[10px] font-mono text-purple-300 bg-purple-950 px-1.5 py-0.5 rounded">
                            {st.staffCode}
                          </span>
                          {st.status === 'suspended' && (
                            <span className="text-[10px] font-black bg-rose-600 text-white px-1.5 py-0.5 rounded uppercase">
                              Suspended
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-amber-300 font-bold mt-0.5">
                          {EASYBUY_ROLE_META[st.role].title} • {EASYBUY_ROLE_META[st.role].route}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {st.email} • Salary:{' '}
                          <strong className="text-emerald-400">
                            ₦{st.salary.toLocaleString('en-NG')}
                          </strong>
                          {st.commissionNote ? ` (${st.commissionNote})` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setIdCardStaff(st)}
                          className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500 text-amber-200 hover:text-black text-xs font-black flex items-center gap-1 cursor-pointer"
                        >
                          <IdCard className="w-3 h-3" />
                          <span>ID Card</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRegenerateCode(st)}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600/25 hover:bg-indigo-600 text-indigo-200 hover:text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                          title="Regenerate unique Staff Code (old code stops immediately)"
                        >
                          <RotateCw className="w-3 h-3" />
                          <span>New Code</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingStaffId(isEditing ? null : st.id);
                            setEditSalaryVal(String(st.salary));
                            setEditPassVal('');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1 cursor-pointer"
                        >
                          <KeyRound className="w-3 h-3" />
                          <span>Salary / Pass</span>
                        </button>
                        {!isSelf && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleToggleSuspend(st.id, st.status)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                                st.status === 'suspended'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-amber-600/20 text-amber-300 border border-amber-500/40'
                              }`}
                            >
                              {st.status === 'suspended' ? (
                                <>
                                  <UserCheck className="w-3 h-3" />
                                  <span>Activate</span>
                                </>
                              ) : (
                                <>
                                  <Ban className="w-3 h-3" />
                                  <span>Suspend</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRemoveStaff(st.id)}
                              className="px-2 py-1 rounded-lg bg-rose-950 text-rose-300 hover:bg-rose-700 hover:text-white text-xs cursor-pointer"
                              title="Remove staff"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {isEditing && (
                      <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center gap-2">
                        <input
                          type="number"
                          min="0"
                          value={editSalaryVal}
                          onChange={(e) => setEditSalaryVal(e.target.value)}
                          placeholder="New Salary (₦)"
                          className="w-36 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        />
                        <input
                          type="password"
                          value={editPassVal}
                          onChange={(e) => setEditPassVal(e.target.value)}
                          placeholder="Reset Password (optional)"
                          className="flex-1 min-w-[160px] bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleSaveStaffEdit(st.id)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {tab === 'high_loans' && (
        <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-4">
          <div>
            <h3 className="text-sm font-black text-white">
              CEO EasyBuy Approval Queue (All Pending + Exclusive &gt; ₦250,000 Personal &amp; Group Buy)
            </h3>
            <p className="text-xs text-slate-400">
              Only EasyBuy CEO can approve Personal EasyBuy or Group Buy goods orders above ₦250,000.
            </p>
          </div>

          {pendingApps.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No pending EasyBuy applications.</p>
          ) : (
            <div className="space-y-3">
              {pendingApps.map((app) => {
                const isHigh = Number(app.sellPrice || 0) > 250000;
                const dep = Number(app.downPaymentAmount || app.downAmount || 0);
                const liveBal = Number(app.liveMainBalance ?? 0);
                const hasFunds = liveBal >= dep;
                return (
                  <div
                    key={app.id}
                    className={`p-4 rounded-2xl border space-y-2 ${
                      isHigh
                        ? 'bg-amber-950/25 border-amber-500/60'
                        : 'bg-slate-950 border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-black text-white">
                            {app.userName || app.customerName}
                          </span>
                          <span className="text-[10px] font-mono text-purple-300">
                            {app.userUID || app.customerUid}
                          </span>
                          {isHigh && (
                            <span className="text-[10px] font-black bg-amber-500 text-black px-2 py-0.5 rounded-full">
                              CEO ONLY (&gt; ₦250k)
                            </span>
                          )}
                          {app.loanType === 'union' && (
                            <span className="text-[10px] font-bold bg-indigo-900 text-indigo-200 px-2 py-0.5 rounded-full">
                              Union: {app.unionName}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-300 mt-1">{app.productName}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Total: <strong className="text-white">₦{app.sellPrice.toLocaleString('en-NG')}</strong> •
                          Down Payment: <strong className="text-amber-300">₦{dep.toLocaleString('en-NG')}</strong> •
                          EasyBuy Balance:{' '}
                          <strong className={hasFunds ? 'text-emerald-400' : 'text-rose-400'}>
                            ₦{liveBal.toLocaleString('en-NG')}
                          </strong>
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy || !hasFunds}
                          onClick={() => handleApproveLoan(app.id, 'approve')}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-black cursor-pointer"
                        >
                          {hasFunds ? 'Approve & Deduct Deposit' : 'Insufficient Balance'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleApproveLoan(app.id, 'reject')}
                          className="px-3 py-1.5 rounded-xl bg-rose-950 hover:bg-rose-700 text-rose-200 text-xs font-bold cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'settings' && (
        <div className="space-y-3">
          <div className="p-3 rounded-2xl bg-amber-950/30 border border-amber-500/40 text-xs text-amber-200 flex items-center gap-2">
            <Settings className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              CEO Exclusive Control: Changes to Star Limits, Duration, First Deposit %, Service Fee,
              Auto-Deduct &amp; Penalty immediately apply across EasyBuy.
            </span>
          </div>
          <EasyBuySettingsPanel
            onSaveOverride={async (next) => {
              const res = await ebSaveEasyBuySettings(next);
              onToast(res.message || 'EasyBuy Settings saved.', !res.success);
              if (res.success) {
                await onRefresh();
              }
              return {
                success: res.success,
                settings: (res.data as any)?.settings || next,
                message: res.message,
              };
            }}
            onNotify={(m) => onToast(m)}
          />
        </div>
      )}

      {tab === 'logs' && (
        <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-sm font-black text-white">Complete EasyBuy Staff Activity Log</h3>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={logSearchCode}
                onChange={(e) => setLogSearchCode(e.target.value)}
                placeholder="Search by Staff Code (e.g. EB-FIN-003)..."
                className="bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 w-64 focus:outline-none focus:border-purple-500"
              />
            </div>
          </div>
          <div className="space-y-2 max-h-[540px] overflow-y-auto scrollbar-none">
            {filteredActivityLogs.map((log) => (
              <div
                key={log.id}
                className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs flex items-start justify-between gap-3"
              >
                <div>
                  <span className="text-[10px] font-mono font-black text-emerald-300 bg-emerald-950/60 border border-emerald-500/40 px-1.5 py-0.5 rounded mr-1.5">
                    {log.personalCode || log.staffCode}
                  </span>
                  <span className="font-black text-white">{log.staffName}</span>{' '}
                  <span className="text-[10px] bg-slate-800 text-amber-300 px-1.5 py-0.5 rounded font-bold">
                    {log.action}
                  </span>
                  <p className="text-slate-300 mt-1">{log.details}</p>
                </div>
                <span className="text-[10px] text-slate-500 shrink-0">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {idCardStaff && (
        <EasyBuyStaffIdCardModal staff={idCardStaff} onClose={() => setIdCardStaff(null)} />
      )}

      {tab === 'reports' && (
        <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
          <h3 className="text-sm font-black text-white">Daily Reports Received from General Manager</h3>
          {dailyReports.length === 0 ? (
            <p className="text-xs text-slate-400">No daily reports yet.</p>
          ) : (
            dailyReports.map((rep) => (
              <div key={rep.id} className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="font-black text-amber-300">{rep.dateLabel}</span>
                  <span className="text-slate-400">Submitted by {rep.submittedBy}</span>
                </div>
                <p className="text-white">{rep.highlights}</p>
                <p className="text-[11px] text-emerald-400">
                  Orders: {rep.totalLoans} • Collected Today: ₦{rep.totalCollected.toLocaleString('en-NG')} • Overdue: {rep.totalOverdue} • Pending: {rep.totalPending}
                </p>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};

export const ManagerDashboardPanel: React.FC<PanelProps> = ({ workspace, onRefresh, onToast }) => {
  const [tab, setTab] = useState<'summary' | 'tasks' | 'approvals' | 'unions' | 'governance'>('summary');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskNotes, setTaskNotes] = useState('');
  const [taskAssignee, setTaskAssignee] = useState('');
  const [reportText, setReportText] = useState('');
  const [busy, setBusy] = useState(false);

  const { kpis, staffList, applications, unions, tasks, blacklistRequests, expenses } = workspace;

  const loansUnder100k = applications.filter(
    (a) =>
      (a.status === 'pending' || a.status === 'pending_admin') && Number(a.sellPrice || 0) <= 100000
  );
  const refundsUnder100k = applications.filter(
    (a) =>
      a.status === 'rejected' &&
      !a.refunded &&
      Number(a.downPaymentAmount || a.downAmount || 0) > 0 &&
      Number(a.downPaymentAmount || a.downAmount || 0) <= 100000
  );
  const pendingExpenses = expenses.filter((e) => e.status === 'pending_manager');
  const pendingBlacklists = blacklistRequests.filter((b) => b.status === 'pending_manager');

  const handleAssignTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim() || !taskAssignee) return;
    setBusy(true);
    const res = await ebAssignTask({
      title: taskTitle.trim(),
      notes: taskNotes.trim(),
      assignedToStaffId: taskAssignee,
    });
    setBusy(false);
    onToast(res.message || 'Task assigned.', !res.success);
    if (res.success) {
      setTaskTitle('');
      setTaskNotes('');
      await onRefresh();
    }
  };

  const handleSendReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportText.trim()) return;
    setBusy(true);
    const res = await ebSubmitDailyReport(reportText.trim());
    setBusy(false);
    onToast(res.message || 'Daily report sent to CEO.', !res.success);
    if (res.success) {
      setReportText('');
      await onRefresh();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['summary', 'All Departments Summary'],
            ['tasks', `Assign Staff Tasks (${tasks.length})`],
            ['approvals', `EasyBuy & Refunds ≤₦100k (${loansUnder100k.length + refundsUnder100k.length})`],
            ['unions', `Group Buy (${unions.length})`],
            ['governance', `Expenses & Blacklist (${pendingExpenses.length + pendingBlacklists.length})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3.5 py-2 rounded-2xl text-xs font-black transition cursor-pointer ${
              tab === k
                ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow'
                : 'bg-slate-900 border border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'summary' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Products</span>
              <p className="text-xl font-black text-white mt-1">{kpis.totalProducts}</p>
              <p className="text-[10px] text-rose-400">{kpis.lowStockProducts} Low Stock</p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">EasyBuy Orders</span>
              <p className="text-xl font-black text-white mt-1">{kpis.totalLoans}</p>
              <p className="text-[10px] text-amber-300">{kpis.totalPendingApps} Pending</p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Group Buy</span>
              <p className="text-xl font-black text-indigo-300 mt-1">{kpis.totalUnions}</p>
              <p className="text-[10px] text-amber-300">{kpis.pendingUnions} Pending</p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Collections</span>
              <p className="text-xl font-black text-emerald-400 mt-1 font-mono">
                ₦{kpis.totalCollected.toLocaleString('en-NG')}
              </p>
              <p className="text-[10px] text-rose-400">{kpis.totalOverdueCount} Overdue</p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Deliveries</span>
              <p className="text-xl font-black text-amber-300 mt-1">{kpis.pendingDeliveries}</p>
              <p className="text-[10px] text-slate-400">Pending Dispatch</p>
            </div>
          </div>

          {/* Send Daily Report to CEO */}
          <form
            onSubmit={handleSendReport}
            className="p-5 rounded-3xl bg-slate-900/90 border border-purple-700/50 space-y-3"
          >
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Send className="w-4 h-4 text-purple-400" />
              <span>Send Daily EasyBuy Report to CEO (Nazif Bello)</span>
            </h3>
            <textarea
              rows={3}
              required
              value={reportText}
              onChange={(e) => setReportText(e.target.value)}
              placeholder="Summarize today's EasyBuy orders approved, collections progress, group buy status, and warehouse/delivery updates..."
              className="w-full bg-slate-950 border border-slate-800 rounded-2xl p-3 text-xs text-white"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white text-xs font-black cursor-pointer"
            >
              Submit Daily Report to CEO
            </button>
          </form>
        </div>
      )}

      {tab === 'tasks' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleAssignTask}
            className="lg:col-span-5 p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3"
          >
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-purple-400" />
              <span>Assign Daily Staff Task</span>
            </h3>
            <select
              required
              value={taskAssignee}
              onChange={(e) => setTaskAssignee(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            >
              <option value="">Select EasyBuy Staff Member...</option>
              {staffList
                .filter((s) => s.role !== 'easybuy_ceo')
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} — {EASYBUY_ROLE_META[s.role].shortTitle} ({s.isOnline ? 'Online' : 'Offline'})
                  </option>
                ))}
            </select>
            <input
              type="text"
              required
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder='e.g. "Collection Officer, call 5 overdue members today"'
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            />
            <textarea
              rows={2}
              value={taskNotes}
              onChange={(e) => setTaskNotes(e.target.value)}
              placeholder="Extra instructions..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black cursor-pointer"
            >
              Assign Task Now
            </button>
          </form>

          <div className="lg:col-span-7 p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
            <h3 className="text-sm font-black text-white">Active Staff Tasks ({tasks.length})</h3>
            {tasks.length === 0 ? (
              <p className="text-xs text-slate-400">No tasks assigned yet.</p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto scrollbar-none">
                {tasks.map((t) => (
                  <div
                    key={t.id}
                    className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs flex justify-between gap-2"
                  >
                    <div>
                      <p className="font-bold text-white">{t.title}</p>
                      <p className="text-[11px] text-purple-300">
                        To: {t.assignedToName} ({EASYBUY_ROLE_META[t.assignedToRole].shortTitle})
                      </p>
                      {t.notes && <p className="text-[10px] text-slate-400 mt-0.5">{t.notes}</p>}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black h-fit uppercase ${
                        t.status === 'completed'
                          ? 'bg-emerald-900/60 text-emerald-300'
                          : 'bg-amber-900/60 text-amber-300'
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'approvals' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-emerald-400" />
              <span>EasyBuy Orders ≤ ₦100,000 ({loansUnder100k.length})</span>
            </h3>
            {loansUnder100k.length === 0 ? (
              <p className="text-xs text-slate-400">No pending EasyBuy orders under ₦100,000.</p>
            ) : (
              loansUnder100k.map((app) => (
                <div key={app.id} className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 text-xs space-y-2">
                  <div className="flex justify-between">
                    <span className="font-black text-white">{app.userName || app.customerName}</span>
                    <span className="font-mono font-black text-emerald-400">
                      ₦{app.sellPrice.toLocaleString('en-NG')}
                    </span>
                  </div>
                  <p className="text-slate-300">{app.productName}</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const r = await ebReviewLoanApplication(app.id, 'approve');
                        setBusy(false);
                        onToast(r.message || 'Approved', !r.success);
                        if (r.success) await onRefresh();
                      }}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-black cursor-pointer"
                    >
                      Approve EasyBuy
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const r = await ebReviewLoanApplication(app.id, 'reject', 'Rejected by General Manager');
                        setBusy(false);
                        onToast(r.message || 'Rejected', !r.success);
                        if (r.success) await onRefresh();
                      }}
                      className="px-3 py-1.5 rounded-xl bg-rose-950 text-rose-200 font-bold cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-amber-400" />
              <span>First Deposit Refunds ≤ ₦100,000 ({refundsUnder100k.length})</span>
            </h3>
            {refundsUnder100k.length === 0 ? (
              <p className="text-xs text-slate-400">No pending refunds under ₦100,000.</p>
            ) : (
              refundsUnder100k.map((app) => (
                <div key={app.id} className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 text-xs flex justify-between items-center gap-2">
                  <div>
                    <p className="font-bold text-white">{app.userName || app.customerName}</p>
                    <p className="text-amber-300 font-mono">
                      Deposit: ₦{Number(app.downPaymentAmount || app.downAmount || 0).toLocaleString('en-NG')}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      const r = await ebApproveRefund(app.id);
                      setBusy(false);
                      onToast(r.message || 'Refund processed', !r.success);
                      if (r.success) await onRefresh();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-black cursor-pointer"
                  >
                    Approve Refund
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'unions' && (
        <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
          <h3 className="text-sm font-black text-white">Union Creation Approval &amp; Closure Control</h3>
          {unions.length === 0 ? (
            <p className="text-xs text-slate-400">No unions found.</p>
          ) : (
            unions.map((u) => (
              <div
                key={u.id}
                className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 text-xs flex items-center justify-between gap-3 flex-wrap"
              >
                <div>
                  <p className="font-black text-white">{u.name}</p>
                  <p className="text-slate-400">
                    Leader: {u.creatorName} ({u.creatorUid}) • {u.members.length} members • Status:{' '}
                    <strong className="text-amber-300 uppercase">{u.status}</strong>
                  </p>
                </div>
                <div className="flex gap-2">
                  {u.status === 'pending_admin' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const r = await ebReviewUnion(u.id, 'approve');
                        setBusy(false);
                        onToast(r.message || 'Union approved', !r.success);
                        if (r.success) await onRefresh();
                      }}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-black cursor-pointer"
                    >
                      Approve Union
                    </button>
                  )}
                  {u.status !== 'closed' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const r = await ebSetUnionStatus(u.id, 'closed', 'Closed by General Manager');
                        setBusy(false);
                        onToast(r.message || 'Union closed', !r.success);
                        if (r.success) await onRefresh();
                      }}
                      className="px-3 py-1.5 rounded-xl bg-rose-950 text-rose-200 font-bold cursor-pointer"
                    >
                      Close Union
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'governance' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <span>Accountant Expense Approvals ({pendingExpenses.length})</span>
            </h3>
            {pendingExpenses.length === 0 ? (
              <p className="text-xs text-slate-400">No pending expenses.</p>
            ) : (
              pendingExpenses.map((exp) => (
                <div key={exp.id} className="p-3 rounded-2xl bg-slate-950 border border-slate-800 text-xs space-y-2">
                  <div className="flex justify-between">
                    <span className="font-bold text-white">{exp.title}</span>
                    <span className="font-mono font-black text-amber-300">
                      ₦{exp.amount.toLocaleString('en-NG')}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {exp.category} • By {exp.submittedByName}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const r = await ebReviewExpense(exp.id, 'approve');
                        setBusy(false);
                        onToast(r.message || 'Expense approved', !r.success);
                        if (r.success) await onRefresh();
                      }}
                      className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3 h-3" /> Approve
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const r = await ebReviewExpense(exp.id, 'reject', 'Rejected by Manager');
                        setBusy(false);
                        onToast(r.message || 'Expense rejected', !r.success);
                        if (r.success) await onRefresh();
                      }}
                      className="px-3 py-1 rounded-lg bg-rose-950 text-rose-300 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-3 h-3" /> Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400" />
              <span>Blacklist Recommendations (&gt;14d Overdue) ({pendingBlacklists.length})</span>
            </h3>
            {pendingBlacklists.length === 0 ? (
              <p className="text-xs text-slate-400">No pending blacklist requests.</p>
            ) : (
              pendingBlacklists.map((blk) => (
                <div key={blk.id} className="p-3 rounded-2xl bg-rose-950/30 border border-rose-500/40 text-xs space-y-2">
                  <div className="flex justify-between">
                    <span className="font-black text-white">
                      {blk.userName} ({blk.userUID})
                    </span>
                    <span className="text-rose-300 font-bold">{blk.daysOverdue} days overdue</span>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    Owed: ₦{blk.amountOwed.toLocaleString('en-NG')} • Recommended by {blk.recommendedBy}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const r = await ebReviewBlacklist(blk.id, 'approve');
                        setBusy(false);
                        onToast(r.message || 'User blacklisted', !r.success);
                        if (r.success) await onRefresh();
                      }}
                      className="px-3 py-1 rounded-lg bg-rose-600 text-white font-black cursor-pointer"
                    >
                      Approve Blacklist (Drop to 1★)
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const r = await ebReviewBlacklist(blk.id, 'reject');
                        setBusy(false);
                        onToast(r.message || 'Rejected', !r.success);
                        if (r.success) await onRefresh();
                      }}
                      className="px-3 py-1 rounded-lg bg-slate-800 text-slate-200 font-bold cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
