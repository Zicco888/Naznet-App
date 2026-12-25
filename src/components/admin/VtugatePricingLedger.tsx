import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Layers,
  RefreshCw,
  Search,
  Trash2,
  Wallet,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ExternalLink,
  ToggleLeft,
  ToggleRight,
  Edit2,
  X,
  Check,
  Terminal,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  VtugateClientPlan,
  VtugateLogEntry,
  VtugateReliabilityTier,
  VtuProviderSettings,
  adminFetchVtugatePlans,
  adminFetchVtugateBalance,
  adminTestVtugateConnection,
  adminSyncVtugatePlans,
  adminCheckVtugateLiveIds,
  adminFixVtugateMismatchedIds,
  adminDeleteVtugateInvalidPlans,
  adminUpdateProviderSettings,
  adminUpdateVtugatePlan,
  adminDeleteVtugatePlan,
} from '../../lib/vtugate';

interface VtugatePricingLedgerProps {
  canEdit?: boolean;
  showToast?: (msg: string) => void;
  showHeaderBanner?: boolean;
  showProviderBadge?: boolean;
}

const VTUGATE_DATA_TYPES = ['All', 'SME', 'SME2', 'Gifting', 'DG', 'Awoof', 'Data Share'];
const NETWORK_FILTERS = ['All', 'MTN', 'Airtel', 'Glo', '9mobile'];

function getReliabilityBadge(tier: VtugateReliabilityTier, label: string) {
  if (tier === 'frequent_issues') {
    return {
      dot: 'bg-rose-500',
      badge: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
      label: label || 'Frequent delivery issues',
    };
  }
  if (tier === 'occasional_delays') {
    return {
      dot: 'bg-amber-400',
      badge: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
      label: label || 'Occasional delays',
    };
  }
  return {
    dot: 'bg-emerald-400',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    label: label || 'Delivers reliably',
  };
}

export const VtugatePricingLedger: React.FC<VtugatePricingLedgerProps> = ({
  canEdit = true,
  showToast,
  showHeaderBanner = true,
  showProviderBadge = false,
}) => {
  const [plans, setPlans] = useState<VtugateClientPlan[]>([]);
  const [logs, setLogs] = useState<VtugateLogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);

  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [maskedKey, setMaskedKey] = useState('');
  const [rootUrl, setRootUrl] = useState('https://api.vtugate.com');
  const [online, setOnline] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [businessName, setBusinessName] = useState('');
  const [kycStatus, setKycStatus] = useState('');
  const [workingPlansEndpoint, setWorkingPlansEndpoint] = useState<string | null>(null);
  const [balanceHealthy, setBalanceHealthy] = useState(false);
  const [balanceMsg, setBalanceMsg] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isLiveSynced, setIsLiveSynced] = useState(false);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);

  const [settings, setSettings] = useState<VtuProviderSettings>({
    plusonedataEnabled: true,
    vtugateEnabled: true,
    vtugateHideRiskyPlans: true,
    vtugateAllowSales: true,
    vtugateAutoSyncEnabled: true,
    vtugateStrict24hOnly: false,
    updatedAt: '',
    updatedBy: '',
  });

  const [selectedType, setSelectedType] = useState<string>('All');
  const [selectedNetwork, setSelectedNetwork] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [isCheckingBalance, setIsCheckingBalance] = useState(false);
  const [isTestingConn, setIsTestingConn] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isCheckingIds, setIsCheckingIds] = useState(false);
  const [isFixingIds, setIsFixingIds] = useState(false);
  const [isDeletingInvalid, setIsDeletingInvalid] = useState(false);
  const [savingToggleKey, setSavingToggleKey] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [idStats, setIdStats] = useState<{
    matched: number;
    mismatch: number;
    invalid: number;
    at: string;
  } | null>(null);
  const [lastDebug, setLastDebug] = useState<{
    action: string;
    ok: boolean;
    requestUrl: string;
    httpStatus: number | null;
    responseBody: any;
    at: string;
  } | null>(null);

  // Inline Edit Modal state
  const [editingPlan, setEditingPlan] = useState<VtugateClientPlan | null>(null);
  const [editPrice, setEditPrice] = useState('');
  const [editReliability, setEditReliability] = useState<VtugateReliabilityTier>('reliable');
  const [savingEdit, setSavingEdit] = useState(false);

  const notify = useCallback(
    (msg: string, ok = true) => {
      setFeedback({ ok, msg });
      showToast?.(msg);
    },
    [showToast]
  );

  const loadData = useCallback(async (refresh = false) => {
    setLoading(true);
    try {
      const payload = await adminFetchVtugatePlans(refresh);
      if (payload) {
        setConfigured(payload.configured);
        setMaskedKey(payload.maskedKey);
        setRootUrl(payload.rootUrl || 'https://api.vtugate.com');
        setOnline(payload.online);
        setBalance(payload.balance);
        setBusinessName(payload.businessName || '');
        setKycStatus(payload.kycStatus || '');
        setWorkingPlansEndpoint(payload.workingPlansEndpoint || null);
        setBalanceHealthy(payload.balanceHealthy);
        setBalanceMsg(payload.balanceMessage || '');
        setLastSyncedAt(payload.lastSyncedAt);
        setIsLiveSynced(payload.isLiveSynced);
        setLastSyncError(payload.lastSyncError);
        setSettings(payload.settings);
        setPlans(payload.plans || []);
        setLogs(payload.recentLogs || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData(false).then(() => {
      // Trigger live POST /api/v1/accountdetails via backend on Admin load
      adminFetchVtugateBalance()
        .then((res) => {
          setConfigured(res.configured);
          setOnline(res.online);
          if (res.balance !== null) setBalance(res.balance);
          if (res.businessName) setBusinessName(res.businessName);
          if (res.kycStatus) setKycStatus(res.kycStatus);
          setBalanceHealthy(res.balanceHealthy);
          if (res.message) setBalanceMsg(res.message);
        })
        .catch(() => undefined);
    });
  }, [loadData]);

  const handleRefreshBalance = async () => {
    setIsCheckingBalance(true);
    try {
      const res = await adminFetchVtugateBalance();
      setConfigured(res.configured);
      setOnline(res.online);
      setBalance(res.balance);
      if (res.businessName) setBusinessName(res.businessName);
      if (res.kycStatus) setKycStatus(res.kycStatus);
      setBalanceHealthy(res.balanceHealthy);
      setBalanceMsg(res.message || '');
      notify(
        res.online && res.balance !== null
          ? `VTUGate balance refreshed: ₦${res.balance.toLocaleString('en-NG', {
              minimumFractionDigits: 2,
            })}`
          : res.message || 'Could not reach VTUGate POST /api/v1/accountdetails.',
        res.online
      );
    } finally {
      setIsCheckingBalance(false);
    }
  };

  const handleTestConnection = async () => {
    setIsTestingConn(true);
    setFeedback(null);
    try {
      const res = await adminTestVtugateConnection();
      setConfigured(res.configured);
      setOnline(res.online);
      if (res.balance !== null) setBalance(res.balance);
      if (res.businessName) setBusinessName(res.businessName);
      if (res.kycStatus) setKycStatus(res.kycStatus);
      setBalanceHealthy(res.balanceHealthy);
      setBalanceMsg(res.message || '');
      setLastDebug({
        action: 'Test Connection (POST /api/v1/accountdetails)',
        ok: res.success,
        requestUrl: res.requestUrl || res.endpoint || `${rootUrl}/api/v1/accountdetails`,
        httpStatus: res.httpStatus ?? null,
        responseBody: res.responseBody ?? { message: res.message },
        at: new Date().toISOString(),
      });
      notify(
        res.success
          ? `Connection OK${res.businessName ? ` • ${res.businessName}` : ''}${
              res.kycStatus ? ` (KYC: ${res.kycStatus})` : ''
            }${
              res.balance !== null
                ? ` • Balance: ₦${res.balance.toLocaleString('en-NG', {
                    minimumFractionDigits: 2,
                  })}`
                : ''
            }`
          : res.message,
        res.success
      );
      await loadData(false);
    } finally {
      setIsTestingConn(false);
    }
  };

  const handleSyncLivePlans = async () => {
    setIsSyncing(true);
    setFeedback(null);
    try {
      const res = await adminSyncVtugatePlans();
      setLastDebug({
        action: 'Sync Live Plans (fetchservices → fetchdataplans)',
        ok: res.success,
        requestUrl: res.requestUrl || res.workingEndpoint || `${rootUrl}/api/v1/fetchservices`,
        httpStatus: res.httpStatus ?? null,
        responseBody: res.responseBody ?? res.triedEndpoints ?? { message: res.message },
        at: new Date().toISOString(),
      });
      if (res.success) {
        if (Array.isArray(res.plans)) setPlans(res.plans);
        if (res.syncedAt) setLastSyncedAt(res.syncedAt);
        if (res.workingEndpoint) setWorkingPlansEndpoint(res.workingEndpoint);
        setIsLiveSynced(true);
        setLastSyncError(null);
        window.dispatchEvent(new CustomEvent('naznet_data_plans_updated'));
        const count = res.plansCount ?? res.plans?.length ?? 0;
        notify(`Synced ${count} Plans - Last Sync: Just Now`, true);
      } else {
        setLastSyncError(res.message);
        notify(res.message, false);
      }
      await loadData(false);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleCheckLiveIds = async () => {
    setIsCheckingIds(true);
    try {
      const res = await adminCheckVtugateLiveIds();
      if (res.success) {
        if (Array.isArray(res.plans)) setPlans(res.plans);
        setIdStats({
          matched: res.matchedCount || 0,
          mismatch: res.mismatchCount || 0,
          invalid: res.invalidCount || 0,
          at: new Date().toISOString(),
        });
      }
      notify(res.message, res.success);
    } finally {
      setIsCheckingIds(false);
    }
  };

  const handleFixMismatchedIds = async () => {
    setIsFixingIds(true);
    try {
      const res = await adminFixVtugateMismatchedIds();
      if (res.success && Array.isArray(res.plans)) {
        setPlans(res.plans);
        window.dispatchEvent(new CustomEvent('naznet_data_plans_updated'));
      }
      notify(res.message, res.success);
    } finally {
      setIsFixingIds(false);
    }
  };

  const handleDeleteInvalidPlans = async () => {
    setIsDeletingInvalid(true);
    try {
      const res = await adminDeleteVtugateInvalidPlans();
      if (res.success && Array.isArray(res.plans)) {
        setPlans(res.plans);
        window.dispatchEvent(new CustomEvent('naznet_data_plans_updated'));
      }
      notify(res.message, res.success);
    } finally {
      setIsDeletingInvalid(false);
    }
  };

  const handleToggleSetting = async (
    key:
      | 'vtugateEnabled'
      | 'vtugateHideRiskyPlans'
      | 'vtugateAllowSales'
      | 'vtugateAutoSyncEnabled'
      | 'vtugateStrict24hOnly'
  ) => {
    setSavingToggleKey(key);
    const nextVal = !settings[key];
    try {
      const res = await adminUpdateProviderSettings({ [key]: nextVal });
      if (res.success && res.settings) {
        setSettings(res.settings);
        window.dispatchEvent(new CustomEvent('naznet_data_plans_updated'));
        notify(res.message, true);
      } else {
        notify(res.message, false);
      }
    } finally {
      setSavingToggleKey(null);
    }
  };

  const handleTogglePlanActive = async (plan: VtugateClientPlan) => {
    const res = await adminUpdateVtugatePlan(plan.id, { isActive: !plan.isActive });
    if (res.success && Array.isArray(res.plans)) {
      setPlans(res.plans);
      window.dispatchEvent(new CustomEvent('naznet_data_plans_updated'));
    }
    notify(res.message, res.success);
  };

  const handleDeleteSinglePlan = async (plan: VtugateClientPlan) => {
    const res = await adminDeleteVtugatePlan(plan.id);
    if (res.success && Array.isArray(res.plans)) {
      setPlans(res.plans);
      window.dispatchEvent(new CustomEvent('naznet_data_plans_updated'));
    }
    notify(res.message, res.success);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;
    const numPrice = Number(editPrice);
    if (!Number.isFinite(numPrice) || numPrice <= 0) {
      notify('Enter a valid positive price.', false);
      return;
    }
    setSavingEdit(true);
    try {
      const res = await adminUpdateVtugatePlan(editingPlan.id, {
        vtugatePrice: numPrice,
        vtugateReliability: editReliability,
      });
      if (res.success && Array.isArray(res.plans)) {
        setPlans(res.plans);
        setEditingPlan(null);
        window.dispatchEvent(new CustomEvent('naznet_data_plans_updated'));
      }
      notify(res.message, res.success);
    } finally {
      setSavingEdit(false);
    }
  };

  // Dynamic data type counts (always includes standard VTUGate tabs)
  const typeCounts = useMemo(() => {
    const counts: Record<string, number> = {
      All: plans.length,
      SME: 0,
      SME2: 0,
      Gifting: 0,
      DG: 0,
      Awoof: 0,
      'Data Share': 0,
    };
    for (const p of plans) {
      const t = String(p.type || 'SME').trim();
      counts[t] = (counts[t] || 0) + 1;
    }
    return counts;
  }, [plans]);

  const tabTypes = useMemo(() => {
    const extras = Object.keys(typeCounts).filter((k) => !VTUGATE_DATA_TYPES.includes(k));
    return [...VTUGATE_DATA_TYPES, ...extras];
  }, [typeCounts]);

  const filteredPlans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return plans.filter((p) => {
      if (settings.vtugateStrict24hOnly && !p.verifiedIn24h) return false;
      if (selectedNetwork !== 'All' && p.network.toLowerCase() !== selectedNetwork.toLowerCase()) {
        return false;
      }
      if (selectedType !== 'All' && p.type.toLowerCase() !== selectedType.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return (
        p.network.toLowerCase().includes(q) ||
        p.size.toLowerCase().includes(q) ||
        p.type.toLowerCase().includes(q) ||
        p.providerPlanId.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.validity.toLowerCase().includes(q) ||
        String(p.vtugatePrice).includes(q) ||
        p.reliabilityLabel.toLowerCase().includes(q)
      );
    });
  }, [plans, settings.vtugateStrict24hOnly, selectedNetwork, selectedType, searchQuery]);

  return (
    <div className="space-y-5">
      {/* Top VTUGate Header Card */}
      {showHeaderBanner && (
        <div className="bg-gradient-to-r from-[#0B1220] via-slate-900 to-[#172554] border border-blue-800/60 rounded-3xl p-5 shadow-xl space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-blue-600/25 border border-blue-500/40 flex items-center justify-center text-blue-300">
                  <ShieldCheck className="w-4 h-4" />
                </span>
                <h2 className="text-lg font-black text-white tracking-tight">
                  VTUGate Managed Mode
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-600/30 text-blue-200 border border-blue-400/40">
                  BACKUP PROVIDER
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                    online
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      online ? 'bg-emerald-400' : 'bg-rose-500'
                    }`}
                  />
                  <span>{online ? 'API Online' : configured ? 'API Unreachable' : 'No Key'}</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span>Auto Sync via Server Proxy: ON</span>
                </span>
              </div>
              <p className="text-xs text-blue-100/80">
                Base URL: <span className="font-mono text-white">{rootUrl}</span> • Key:{' '}
                <span className="font-mono text-blue-200">
                  {configured ? maskedKey || 'ENV SET' : 'Not Configured'}
                </span>{' '}
                • Separate table: <span className="font-mono text-blue-200">provider=&quot;vtugate&quot;</span>
              </p>
              {(businessName || kycStatus || workingPlansEndpoint) && (
                <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold">
                  {businessName && (
                    <span className="px-2 py-0.5 rounded-full bg-slate-800/90 text-white border border-slate-700">
                      {businessName}
                    </span>
                  )}
                  {kycStatus && (
                    <span
                      className={`px-2 py-0.5 rounded-full border uppercase ${
                        kycStatus.toLowerCase().includes('verif') ||
                        kycStatus.toLowerCase().includes('approv')
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                      }`}
                    >
                      KYC: {kycStatus}
                    </span>
                  )}
                  {workingPlansEndpoint && (
                    <span className="px-2 py-0.5 rounded-full bg-blue-950/70 text-blue-200 border border-blue-500/30 font-mono">
                      POST {workingPlansEndpoint.replace(/^https?:\/\/[^/]+/, '')}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Test Connection Button (POST /api/v1/accountdetails via backend) */}
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={isTestingConn}
                className="px-3.5 py-2.5 rounded-2xl bg-blue-600/25 hover:bg-blue-600/40 border border-blue-400/50 text-blue-100 text-xs font-black transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                title="Calls POST /api/v1/accountdetails via server backend"
              >
                {isTestingConn ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 text-blue-300" />
                )}
                <span>{isTestingConn ? 'Testing...' : 'Test Connection'}</span>
              </button>

              {/* VTUGate Wallet Balance Chip */}
              <div className="bg-slate-950/80 border border-blue-500/30 rounded-2xl px-4 py-2.5 flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-300">
                  <Wallet className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">
                    VTUGate Balance
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-base font-black tabular-nums ${
                        balanceHealthy ? 'text-emerald-400' : 'text-white'
                      }`}
                    >
                      {balance !== null
                        ? `₦${balance.toLocaleString('en-NG', { minimumFractionDigits: 2 })}`
                        : '—'}
                    </span>
                    <a
                      href="https://vtugate.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] font-black text-blue-300 hover:text-white inline-flex items-center gap-0.5 underline"
                    >
                      <span>Top Up</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRefreshBalance}
                  disabled={isCheckingBalance}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer disabled:opacity-50"
                  title="Check live VTUGate balance (POST /api/v1/accountdetails)"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isCheckingBalance ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
          </div>

          {balanceMsg && !online && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-amber-950/50 border border-amber-500/40 text-xs font-semibold text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p>{balanceMsg}</p>
                <p className="text-[11px] font-normal text-amber-100/80">
                  Requests run directly through Naznet&apos;s own server backend to <span className="font-mono">https://api.vtugate.com/api/v1/*</span> so your live VTUGate API key stays protected. If you still see errors, click <span className="font-bold">Test Connection</span> or <span className="font-bold">Sync Live Plans</span> to view the exact request URL, HTTP status, and response body below.
                </p>
              </div>
            </div>
          )}

          {/* 4 Admin Control Toggles */}
          {canEdit && (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 pt-2 border-t border-blue-900/50">
              {(
                [
                  {
                    key: 'vtugateEnabled',
                    label: 'VTUGate Widget Visible in App',
                    value: settings.vtugateEnabled,
                    onCls: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200',
                  },
                  {
                    key: 'vtugateHideRiskyPlans',
                    label: 'Hide Risky Plans (Red)',
                    value: settings.vtugateHideRiskyPlans,
                    onCls: 'bg-blue-500/15 border-blue-400/40 text-blue-200',
                  },
                  {
                    key: 'vtugateAllowSales',
                    label: 'Allow VTUGate Sales',
                    value: settings.vtugateAllowSales,
                    onCls: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200',
                  },
                  {
                    key: 'vtugateAutoSyncEnabled',
                    label: 'Auto Sync Every 30 Mins',
                    value: settings.vtugateAutoSyncEnabled,
                    onCls: 'bg-purple-500/15 border-purple-400/40 text-purple-200',
                  },
                ] as const
              ).map((item) => {
                const busy = savingToggleKey === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={busy}
                    onClick={() => handleToggleSetting(item.key)}
                    className={`px-3 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-2 transition cursor-pointer disabled:opacity-60 ${
                      item.value
                        ? item.onCls
                        : 'bg-slate-950/70 border-slate-700 text-slate-400'
                    }`}
                  >
                    <span className="text-[11px] font-bold leading-tight">{item.label}</span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-black shrink-0">
                      {item.value ? (
                        <ToggleRight className="w-5 h-5 text-emerald-400" />
                      ) : (
                        <ToggleLeft className="w-5 h-5 text-slate-500" />
                      )}
                      <span>{item.value ? 'ON' : 'OFF'}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 ${
            feedback.ok
              ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {feedback.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{feedback.msg}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {lastDebug && (
        <div
          className={`rounded-2xl border p-3.5 space-y-2 text-[11px] font-mono ${
            lastDebug.ok
              ? 'bg-slate-950/90 border-emerald-500/35 text-emerald-100'
              : 'bg-slate-950/90 border-rose-500/40 text-rose-100'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-2 py-0.5 rounded font-black ${
                  lastDebug.ok ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                HTTP {lastDebug.httpStatus ?? 'ERR'}
              </span>
              <span className="font-bold text-white">{lastDebug.action}</span>
              <span className="text-[10px] text-slate-400">
                {new Date(lastDebug.at).toLocaleTimeString()}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLastDebug(null)}
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
              title="Close debug output"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-blue-200 break-all">
            <span className="text-slate-400">URL:</span> POST {lastDebug.requestUrl}
          </p>
          <pre className="max-h-40 overflow-auto rounded-xl bg-black/50 border border-slate-800 p-2.5 text-[10px] text-slate-200 whitespace-pre-wrap break-all">
            {JSON.stringify(lastDebug.responseBody, null, 2)}
          </pre>
        </div>
      )}

      {/* Main VTUGate Pricing Ledger Card */}
      <div className="bg-slate-900/95 border border-blue-900/60 rounded-3xl p-5 shadow-lg space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm font-bold text-white">
              Live VTUGate Pricing Ledger ({filteredPlans.length} Plans)
            </h3>
            {isLiveSynced ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
                LIVE SYNCED
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500/15 text-rose-300 border border-rose-500/40">
                STALE - Sync Now
              </span>
            )}
            {showProviderBadge && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-600/30 text-blue-200 border border-blue-500/40">
                VTUGate
              </span>
            )}
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isCheckingIds}
                onClick={handleCheckLiveIds}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Search className={`w-3.5 h-3.5 text-sky-400 ${isCheckingIds ? 'animate-pulse' : ''}`} />
                <span>{isCheckingIds ? 'Checking...' : 'Check Live IDs'}</span>
              </button>
              <button
                type="button"
                disabled={isFixingIds}
                onClick={handleFixMismatchedIds}
                className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isFixingIds ? 'animate-spin' : ''}`} />
                <span>{isFixingIds ? 'Fixing IDs...' : 'Fix Mismatched IDs'}</span>
              </button>
              <button
                type="button"
                disabled={isDeletingInvalid}
                onClick={handleDeleteInvalidPlans}
                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Trash2 className={`w-3.5 h-3.5 ${isDeletingInvalid ? 'animate-spin' : ''}`} />
                <span>{isDeletingInvalid ? 'Deleting...' : 'Delete Invalid Plans'}</span>
              </button>
              <button
                type="button"
                disabled={savingToggleKey === 'vtugateStrict24hOnly'}
                onClick={() => handleToggleSetting('vtugateStrict24hOnly')}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                  settings.vtugateStrict24hOnly
                    ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/50'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:text-white'
                }`}
              >
                <span>
                  {settings.vtugateStrict24hOnly
                    ? '24h Verified Only: ON'
                    : '24h Verified Only: OFF'}
                </span>
              </button>
              <button
                type="button"
                disabled={isSyncing}
                onClick={handleSyncLivePlans}
                className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncing ? 'Syncing...' : 'Sync Live Plans'}</span>
              </button>
            </div>
          )}
        </div>

        {/* ID Check Stats Bar */}
        {idStats && (
          <div className="px-3.5 py-2 rounded-2xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono font-bold">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-emerald-400">Matched: {idStats.matched}</span>
              <span className={idStats.mismatch > 0 ? 'text-amber-400' : 'text-slate-400'}>
                Mismatched: {idStats.mismatch}
              </span>
              <span className={idStats.invalid > 0 ? 'text-rose-400' : 'text-slate-400'}>
                Invalid: {idStats.invalid}
              </span>
            </div>
            <span className="text-[10px] text-slate-500">
              Checked {new Date(idStats.at).toLocaleTimeString()}
            </span>
          </div>
        )}

        {/* VTUGate Data Type Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {tabTypes.map((type) => {
            const active = selectedType.toLowerCase() === type.toLowerCase();
            const count = typeCounts[type] ?? 0;
            return (
              <button
                key={type}
                type="button"
                onClick={() => setSelectedType(type)}
                className={`shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                    : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-blue-700'
                }`}
              >
                {type === 'All' ? `All Types (${count})` : `${type} (${count})`}
              </button>
            );
          })}
        </div>

        {/* Network Filter + Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            {NETWORK_FILTERS.map((net) => (
              <button
                key={net}
                type="button"
                onClick={() => setSelectedNetwork(net)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold transition cursor-pointer ${
                  selectedNetwork === net
                    ? 'bg-blue-500/25 text-blue-200 border border-blue-400/50'
                    : 'bg-slate-800 text-slate-400 border border-slate-700 hover:text-white'
                }`}
              >
                {net}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search plan, ID, price..."
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* Plans Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/70 text-slate-400 uppercase text-[10px] tracking-wider">
              <tr>
                <th className="py-3 px-3 rounded-l-xl">Network</th>
                <th className="py-3 px-3">Local Plan ID</th>
                <th className="py-3 px-3">Provider Plan ID</th>
                <th className="py-3 px-3">Plan</th>
                <th className="py-3 px-3">Type</th>
                <th className="py-3 px-3">Subtype</th>
                <th className="py-3 px-3">Validity</th>
                <th className="py-3 px-3">VTUGate Price</th>
                <th className="py-3 px-3">Reliability</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 rounded-r-xl text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading && plans.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-slate-400">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
                      Loading VTUGate plans...
                    </span>
                  </td>
                </tr>
              ) : plans.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center space-y-2.5">
                    <p className="text-slate-200 font-bold text-sm">
                      No VTUGate plans synced yet
                    </p>
                    <p className="text-slate-400 text-xs max-w-md mx-auto">
                      {lastSyncError
                        ? `Last sync message: ${lastSyncError}`
                        : `Click "Sync Live Plans" to fetch live Managed Mode bundles from ${rootUrl}/api/v1/fetchservices + /api/v1/fetchdataplans.`}
                    </p>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={isSyncing}
                        onClick={handleSyncLivePlans}
                        className="mt-1 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                        <span>{isSyncing ? 'Syncing...' : 'Sync Live VTUGate Plans'}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : filteredPlans.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-slate-500">
                    No VTUGate plans match the current filters.
                  </td>
                </tr>
              ) : (
                filteredPlans.map((plan) => {
                  const rel = getReliabilityBadge(plan.vtugateReliability, plan.reliabilityLabel);
                  return (
                    <tr key={plan.id} className="hover:bg-slate-800/40 transition">
                      <td className="py-2.5 px-3 font-black text-white">{plan.network}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400">
                        {plan.id.slice(0, 14)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        <div className="flex items-center gap-1.5">
                          <span className="text-blue-300 font-bold">{plan.providerPlanId}</span>
                          {plan.idStatus === 'invalid' && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[9px] font-black">
                              Invalid ID
                            </span>
                          )}
                          {plan.idStatus === 'mismatch' && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[9px] font-black">
                              Mismatch
                            </span>
                          )}
                          {plan.idStatus === 'matched' && (
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" title="Live ID verified" />
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-bold text-white">{plan.displayName || plan.size}</td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded-md bg-blue-950/70 text-blue-200 border border-blue-800/60 text-[10px] font-bold">
                          {plan.type}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-400">{plan.subtype || plan.type}</td>
                      <td className="py-2.5 px-3 text-slate-300">{plan.validity}</td>
                      <td className="py-2.5 px-3 font-black text-emerald-300 tabular-nums">
                        ₦{plan.vtugatePrice.toLocaleString('en-NG')}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${rel.badge}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${rel.dot}`} />
                          <span>{rel.label}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            plan.isActive
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                              : 'bg-slate-800 text-slate-400 border border-slate-700'
                          }`}
                        >
                          {plan.isActive ? 'Active' : 'Hidden'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {canEdit && (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPlan(plan);
                                setEditPrice(String(plan.vtugatePrice));
                                setEditReliability(plan.vtugateReliability);
                              }}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-blue-600 text-slate-300 hover:text-white cursor-pointer"
                              title="Edit plan"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTogglePlanActive(plan)}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                              title={plan.isActive ? 'Hide plan' : 'Show plan'}
                            >
                              {plan.isActive ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSinglePlan(plan)}
                              className="p-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-600 text-rose-300 hover:text-white cursor-pointer"
                              title="Delete plan"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer Sync Metadata + Collapsible provider_logs */}
        <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <span>
            Last Sync:{' '}
            <strong className="text-slate-200">
              {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : 'Never'}
            </strong>
          </span>
          <button
            type="button"
            onClick={() => setShowLogs((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-blue-300 hover:text-blue-200 font-bold cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>{showLogs ? 'Hide Provider Logs' : `View Provider Logs (${logs.length})`}</span>
          </button>
        </div>

        {showLogs && (
          <div className="rounded-2xl bg-slate-950 border border-slate-800 p-3 max-h-60 overflow-y-auto space-y-1.5 text-[11px] font-mono">
            {logs.length === 0 ? (
              <p className="text-slate-500 text-center py-4">No VTUGate provider logs recorded yet.</p>
            ) : (
              logs.map((lg) => (
                <div
                  key={lg.id}
                  className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className={lg.ok ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                        [{lg.ok ? 'OK' : 'ERR'} {lg.responseStatus ?? 'TIMEOUT'}]
                      </span>{' '}
                      <span className="text-blue-300">{lg.action}</span>{' '}
                      <span className="text-slate-400">{lg.reference}</span>
                    </div>
                    <span className="text-[10px] text-slate-500 shrink-0">
                      {new Date(lg.timestamp).toLocaleTimeString()} • {lg.durationMs}ms
                    </span>
                  </div>
                  <p className="text-[10px] text-blue-200/90 break-all">
                    {lg.method} {lg.endpoint}
                  </p>
                  {lg.error && <p className="text-[10px] text-rose-300 break-all">{lg.error}</p>}
                  {lg.response !== undefined && lg.response !== null && (
                    <pre className="max-h-24 overflow-auto rounded-lg bg-black/40 border border-slate-800/80 p-1.5 text-[10px] text-slate-300 whitespace-pre-wrap break-all">
                      {typeof lg.response === 'string'
                        ? lg.response
                        : JSON.stringify(lg.response, null, 2)}
                    </pre>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Inline Edit VTUGate Plan Modal */}
      {editingPlan && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-sm bg-slate-950 border border-blue-700/60 rounded-3xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <h4 className="text-sm font-black text-white">
                Edit {editingPlan.network} {editingPlan.displayName}
              </h4>
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="p-1 rounded-lg bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                VTUGate Price (₦)
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={editPrice}
                onChange={(e) => setEditPrice(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Delivery Reliability
              </label>
              <select
                value={editReliability}
                onChange={(e) => setEditReliability(e.target.value as VtugateReliabilityTier)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
              >
                <option value="reliable">Delivers reliably (Green)</option>
                <option value="occasional_delays">Occasional delays (Orange)</option>
                <option value="frequent_issues">Frequent delivery issues (Red)</option>
              </select>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{savingEdit ? 'Saving...' : 'Save Plan'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
