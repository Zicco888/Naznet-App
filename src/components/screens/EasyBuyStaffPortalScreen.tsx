import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldAlert,
  LogOut,
  RefreshCw,
  CheckCircle2,
  ClipboardList,
  Lock,
  ArrowRight,
  ArrowLeft,
  Loader2,
  AlertTriangle,
  Sparkles,
  IdCard,
  Eye,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { replaceBrowserPath } from '../../utils/authGuard';
import {
  EasyBuyStaffRole,
  EASYBUY_ROLE_META,
} from '../../lib/easyBuyStaffTypes';
import {
  EasyBuyWorkspaceResponse,
  getActiveEasyBuyStaffSession,
  fetchEasyBuyWorkspace,
  logoutEasyBuyStaff,
  restoreAdminFromDemoImpersonation,
  ebUpdateTaskStatus,
  EASYBUY_STAFF_SESSION_EVENT,
} from '../../lib/easyBuyStaffApi';
import { CeoDashboardPanel, ManagerDashboardPanel } from '../easybuy/staff/CeoAndManagerPanels';
import { FinanceDashboardPanel, AccountantDashboardPanel } from '../easybuy/staff/FinanceAndAccountantPanels';
import { ProductManagerDashboardPanel, WarehouseDashboardPanel } from '../easybuy/staff/ProductsAndWarehousePanels';
import { LoanOfficerDashboardPanel, UnionManagerDashboardPanel } from '../easybuy/staff/LoansAndUnionsPanels';
import {
  CollectionDashboardPanel,
  SupportDashboardPanel,
  DeliveryDashboardPanel,
  AgentDashboardPanel,
} from '../easybuy/staff/OpsFieldPanels';
import { EasyBuyStaffIdCardModal } from '../easybuy/staff/EasyBuyStaffIdCardModal';

interface EasyBuyStaffPortalScreenProps {
  requestedRole: EasyBuyStaffRole;
}

export const EasyBuyStaffPortalScreen: React.FC<EasyBuyStaffPortalScreenProps> = ({
  requestedRole,
}) => {
  const { navigateTo } = useApp();
  const [session, setSession] = useState(() => getActiveEasyBuyStaffSession());
  const [workspace, setWorkspace] = useState<EasyBuyWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [toast, setToast] = useState<{ msg: string; isError: boolean } | null>(null);
  const [showMyIdCard, setShowMyIdCard] = useState<boolean>(false);

  const showToast = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4500);
  }, []);

  useEffect(() => {
    const syncSession = () => setSession(getActiveEasyBuyStaffSession());
    window.addEventListener(EASYBUY_STAFF_SESSION_EVENT, syncSession);
    return () => window.removeEventListener(EASYBUY_STAFF_SESSION_EVENT, syncSession);
  }, []);

  const loadWorkspace = useCallback(async (isSilent = false) => {
    const current = getActiveEasyBuyStaffSession();
    if (!current) {
      setLoading(false);
      return;
    }
    if (!isSilent) setRefreshing(true);
    const data = await fetchEasyBuyWorkspace();
    setRefreshing(false);
    setLoading(false);
    if (data && data.success) {
      setWorkspace(data);
      setSession(getActiveEasyBuyStaffSession());
    } else if (!getActiveEasyBuyStaffSession()) {
      setSession(null);
      setWorkspace(null);
    }
  }, []);

  // Keep browser URL synchronized to the exact role route
  useEffect(() => {
    const meta = EASYBUY_ROLE_META[requestedRole];
    if (meta) {
      replaceBrowserPath(meta.route);
    }
  }, [requestedRole]);

  // Initial load + 60-second heartbeat to keep 5-min Online green dot active
  useEffect(() => {
    if (!session) {
      setLoading(false);
      return;
    }
    if (session.staff.role !== requestedRole) {
      setLoading(false);
      return;
    }
    loadWorkspace(false);
    const timer = window.setInterval(() => {
      loadWorkspace(true);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [session?.token, session?.staff.role, requestedRole, loadWorkspace]);

  const handleLogout = async () => {
    await logoutEasyBuyStaff();
    replaceBrowserPath('/easybuy-staff-login');
    navigateTo('easybuy_staff_login');
  };

  const handleBackToAdmin = () => {
    restoreAdminFromDemoImpersonation();
    try {
      sessionStorage.setItem('naznet_admin_initial_tab', 'EasyBuy Staff Management');
    } catch {
      // ignore storage errors
    }
    replaceBrowserPath('/admin/easybuy-staff');
    navigateTo('admin');
    window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('naznet_admin_open_tab', { detail: 'EasyBuy Staff Management' })
      );
    }, 60);
  };

  const handleTaskToggle = async (taskId: string, nextStatus: 'in_progress' | 'completed') => {
    const res = await ebUpdateTaskStatus(taskId, nextStatus);
    showToast(res.message || 'Task updated.', !res.success);
    if (res.success) await loadWorkspace(true);
  };

  const requestedMeta = EASYBUY_ROLE_META[requestedRole];

  // 1. Unauthenticated -> Send cleanly to EasyBuy Staff Login
  if (!session) {
    return (
      <div className="min-h-screen bg-[#070312] text-white flex items-center justify-center p-6">
        <div className="w-full max-w-md p-7 rounded-3xl bg-slate-900/95 border border-purple-500/40 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-purple-600/20 border border-purple-500/40 flex items-center justify-center">
            <Lock className="w-7 h-7 text-purple-400" />
          </div>
          <h1 className="text-lg font-black text-white">EasyBuy Staff Login Required</h1>
          <p className="text-xs text-slate-300">
            Sign in with your EasyBuy Staff Code or Email to open{' '}
            <strong className="text-purple-300">{requestedMeta.title}</strong> ({requestedMeta.route}
            ).
          </p>
          <button
            type="button"
            onClick={() => {
              replaceBrowserPath('/easybuy-staff-login');
              navigateTo('easybuy_staff_login');
            }}
            className="w-full py-3 rounded-2xl bg-purple-600 hover:bg-purple-500 text-white text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Go to EasyBuy Staff Login</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  // 2. Suspended Account Block
  if (session.staff.status === 'suspended') {
    return (
      <div className="min-h-screen bg-[#070312] text-white flex items-center justify-center p-6">
        <div className="w-full max-w-md p-7 rounded-3xl bg-rose-950/50 border border-rose-500 text-center space-y-4">
          <ShieldAlert className="w-12 h-12 mx-auto text-rose-400" />
          <h1 className="text-xl font-black text-rose-200">Account Suspended</h1>
          <p className="text-xs text-rose-100">
            Your EasyBuy staff account ({session.staff.staffCode}) has been suspended by the
            EasyBuy CEO.
          </p>
          <button
            type="button"
            onClick={handleLogout}
            className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  // 3. STRICT ROLE GUARD — Wrong Role Accessing Another Staff Page
  if (session.staff.role !== requestedRole) {
    const myMeta = EASYBUY_ROLE_META[session.staff.role];
    return (
      <div className="min-h-screen bg-[#070312] text-white flex items-center justify-center p-6">
        <div className="w-full max-w-lg p-7 rounded-3xl bg-rose-950/35 border-2 border-rose-500/80 text-center space-y-5 shadow-2xl">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-600/20 border border-rose-500 flex items-center justify-center">
            <ShieldAlert className="w-9 h-9 text-rose-400" />
          </div>
          <div className="space-y-2">
            <span className="inline-block px-3 py-1 rounded-full bg-rose-600 text-white text-[11px] font-black uppercase tracking-wider">
              Access Denied
            </span>
            <h1 className="text-xl font-black text-white">
              Access Denied — You are {myMeta.shortTitle}, not {requestedMeta.shortTitle}
            </h1>
            <p className="text-xs text-rose-100/90 leading-relaxed">
              Signed in as <strong>{session.staff.name}</strong> ({session.staff.staffCode} •{' '}
              {myMeta.title}). You are strictly restricted to your assigned EasyBuy department
              dashboard (<span className="font-mono text-amber-300">{myMeta.route}</span>) and
              cannot open <span className="font-mono text-rose-300">{requestedMeta.route}</span>.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            {session.impersonation?.isDemoImpersonation && (
              <button
                type="button"
                onClick={handleBackToAdmin}
                className="w-full sm:w-auto px-5 py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Admin</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                replaceBrowserPath(myMeta.route);
                navigateTo(session.staff.role);
              }}
              className="w-full sm:w-auto px-5 py-3 rounded-2xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Return to My Dashboard ({myMeta.route})</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full sm:w-auto px-4 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> Switch Staff Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  const myMeta = EASYBUY_ROLE_META[session.staff.role];
  const myOpenTasks = (workspace?.tasks || []).filter(
    (t) => t.assignedToStaffId === session.staff.id && t.status !== 'completed'
  );

  const renderRolePanel = () => {
    if (!workspace) return null;
    const panelProps = {
      workspace,
      onRefresh: () => loadWorkspace(true),
      onToast: showToast,
    };
    switch (requestedRole) {
      case 'easybuy_ceo':
        return <CeoDashboardPanel {...panelProps} />;
      case 'easybuy_manager':
        return <ManagerDashboardPanel {...panelProps} />;
      case 'easybuy_finance':
        return <FinanceDashboardPanel {...panelProps} />;
      case 'easybuy_products':
        return <ProductManagerDashboardPanel {...panelProps} />;
      case 'easybuy_loans':
        return <LoanOfficerDashboardPanel {...panelProps} />;
      case 'easybuy_unions':
        return <UnionManagerDashboardPanel {...panelProps} />;
      case 'easybuy_collection':
        return <CollectionDashboardPanel {...panelProps} />;
      case 'easybuy_support':
        return <SupportDashboardPanel {...panelProps} />;
      case 'easybuy_delivery':
        return <DeliveryDashboardPanel {...panelProps} />;
      case 'easybuy_warehouse':
        return <WarehouseDashboardPanel {...panelProps} />;
      case 'easybuy_agent':
        return <AgentDashboardPanel {...panelProps} />;
      case 'easybuy_accountant':
        return <AccountantDashboardPanel {...panelProps} />;
      default:
        return null;
    }
  };

  const isViewingDemoAsAdmin = Boolean(session.impersonation?.isDemoImpersonation);

  return (
    <div className="min-h-screen bg-[#070312] text-slate-100 flex flex-col">
      {/* Top Admin Impersonation Banner — Shown ONLY when Super Admin opens a DEMO staff account */}
      {isViewingDemoAsAdmin && (
        <div className="sticky top-0 z-40 bg-amber-500 text-slate-950 border-b border-amber-600 px-4 sm:px-6 py-2.5 shadow-lg">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-xs font-black">
              <Eye className="w-4 h-4 shrink-0" />
              <span>
                You are viewing as {session.staff.name} ({myMeta.shortTitle}) — DEMO Account
              </span>
              <span className="px-2 py-0.5 rounded-md bg-slate-950/15 border border-slate-950/25 font-mono text-[10px]">
                {session.staff.personalCode || session.staff.staffCode}
              </span>
            </div>
            <button
              type="button"
              onClick={handleBackToAdmin}
              className="px-3.5 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-amber-300 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-sm transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Admin</span>
            </button>
          </div>
        </div>
      )}

      {/* Strictly EasyBuy-Scoped Top Header (Zero Naznet Market or Main Wallet Finance Links) */}
      <header
        className={`sticky ${
          isViewingDemoAsAdmin ? 'top-[44px]' : 'top-0'
        } z-30 bg-[#0d061f]/95 backdrop-blur-md border-b border-purple-900/50 px-4 sm:px-6 py-3.5`}
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-2xl bg-gradient-to-br ${myMeta.accent} flex items-center justify-center shadow-lg shrink-0`}
            >
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-base font-black text-white">{myMeta.title}</h1>
                <span className="inline-flex items-center gap-1.5 text-[10px] font-black bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  ONLINE
                </span>
                <span className="text-[10px] font-mono text-purple-300 bg-purple-950/70 border border-purple-700/50 px-2 py-0.5 rounded-md">
                  {myMeta.route}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                <strong className="text-slate-200">{session.staff.name}</strong> •{' '}
                <span className="font-mono font-bold text-emerald-300">
                  {session.staff.personalCode || session.staff.staffCode}
                </span>{' '}
                • <span className="font-mono text-purple-300">{session.staff.staffCode}</span> •{' '}
                {myMeta.department} Department
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowMyIdCard(true)}
              className="px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-xs font-black text-amber-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <IdCard className="w-3.5 h-3.5" />
              <span>My ID Card</span>
            </button>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => loadWorkspace(false)}
              className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="px-3.5 py-2 rounded-xl bg-rose-950/70 hover:bg-rose-700 border border-rose-500/40 text-xs font-black text-rose-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* Toast Feedback Banner */}
        {toast && (
          <div
            className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
              toast.isError
                ? 'bg-rose-950/80 border-rose-500 text-rose-100'
                : 'bg-emerald-950/80 border-emerald-500 text-emerald-100'
            }`}
          >
            {toast.isError ? (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span>{toast.msg}</span>
          </div>
        )}

        {/* Assigned Tasks from General Manager / CEO */}
        {myOpenTasks.length > 0 && (
          <div className="p-4 rounded-3xl bg-amber-950/25 border border-amber-500/40 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-black text-amber-300">
              <ClipboardList className="w-4 h-4" />
              <span>Daily Tasks Assigned to You ({myOpenTasks.length})</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {myOpenTasks.map((task) => (
                <div
                  key={task.id}
                  className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-xs font-black text-white">{task.title}</p>
                    {task.notes && <p className="text-[11px] text-slate-400 mt-0.5">{task.notes}</p>}
                    <p className="text-[10px] text-amber-300 mt-0.5">
                      From: {task.assignedByName}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {task.status === 'open' && (
                      <button
                        type="button"
                        onClick={() => handleTaskToggle(task.id, 'in_progress')}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-black cursor-pointer"
                      >
                        Start
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleTaskToggle(task.id, 'completed')}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-black cursor-pointer"
                    >
                      Mark Done
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Role Scope & Permissions Notice */}
        <div className="p-3.5 rounded-2xl bg-slate-900/70 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
          <span className="text-slate-300">{myMeta.summary}</span>
          <span className="text-slate-500 shrink-0">
            Restricted: {myMeta.cannotDo.slice(0, 3).join(' • ')}
          </span>
        </div>

        {/* Active Role Dashboard */}
        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
            <Loader2 className="w-8 h-8 animate-spin text-purple-400" />
            <p className="text-xs font-bold">Loading {myMeta.title} live data...</p>
          </div>
        ) : workspace ? (
          renderRolePanel()
        ) : (
          <div className="p-8 rounded-3xl bg-slate-900 border border-slate-800 text-center space-y-3">
            <p className="text-sm font-bold text-rose-300">
              Could not load EasyBuy workspace. Your session may have expired.
            </p>
            <button
              type="button"
              onClick={handleLogout}
              className="px-4 py-2 rounded-xl bg-purple-600 text-white text-xs font-black cursor-pointer"
            >
              Sign In Again
            </button>
          </div>
        )}
      </main>

      {showMyIdCard && (
        <EasyBuyStaffIdCardModal
          staff={workspace?.me || session.staff}
          onClose={() => setShowMyIdCard(false)}
        />
      )}
    </div>
  );
};
