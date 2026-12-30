import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  RefreshCw,
  ShieldCheck,
  Search,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Edit2,
  Trash2,
  Link2,
  Wallet,
  Terminal,
  Sparkles,
  X,
  FlaskConical,
  ArrowRightLeft,
  Clock,
} from 'lucide-react';
import {
  MaskawaFailoverConfig,
  MaskawaPlan,
  MappingRow,
  MaskawaLogEntry,
  adminFetchMaskawaConfig,
  adminUpdateMaskawaConfig,
  adminFetchMaskawaBalance,
  adminFetchMaskawaPlans,
  adminSyncMaskawaPlans,
  adminUpdateMaskawaPlan,
  adminDeleteMaskawaPlan,
  adminFetchMaskawaMappings,
  adminAutoSuggestMaskawaMappings,
  adminConfirmMaskawaMapping,
  adminDeleteMaskawaMapping,
  adminFetchMaskawaLogs,
  adminPollPendingMaskawa,
} from '../../lib/maskawa';

interface MaskawaPricingLedgerProps {
  canEdit: boolean;
  showToast: (msg: string) => void;
}

type SubTab = 'catalog' | 'mapping' | 'logs';

export const MaskawaPricingLedger: React.FC<MaskawaPricingLedgerProps> = ({
  canEdit,
  showToast,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('catalog');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [checkingBalance, setCheckingBalance] = useState(false);
  const [polling, setPolling] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);
  const [busyMapId, setBusyMapId] = useState<string | null>(null);

  const [baseUrl, setBaseUrl] = useState('https://maskawasubapi.com');
  const [tokenConfigured, setTokenConfigured] = useState(false);
  const [maskedToken, setMaskedToken] = useState('UNSET');
  const [online, setOnline] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [balanceMessage, setBalanceMessage] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);

  const [config, setConfig] = useState<MaskawaFailoverConfig>({
    plusonedataEnabled: true,
    maskawaEnabled: true,
    priority: 'plusonedata_first',
    maskawaTestMode: false,
    maskawaTestScenario: 'success',
    updatedAt: '',
    updatedBy: '',
  });

  const [plans, setPlans] = useState<MaskawaPlan[]>([]);
  const [mappingRows, setMappingRows] = useState<MappingRow[]>([]);
  const [logs, setLogs] = useState<MaskawaLogEntry[]>([]);

  // Catalog filters
  const [search, setSearch] = useState('');
  const [networkFilter, setNetworkFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('All');
  const [hideJunk, setHideJunk] = useState(true);

  // Mapping filters + pending selection per row
  const [mapSearch, setMapSearch] = useState('');
  const [mapNetworkFilter, setMapNetworkFilter] = useState('All');
  const [selectedMatchByCp, setSelectedMatchByCp] = useState<Record<string, string>>({});

  // Edit modal
  const [editingPlan, setEditingPlan] = useState<MaskawaPlan | null>(null);
  const [editCost, setEditCost] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editNetworkId, setEditNetworkId] = useState('');

  const loadAll = useCallback(async (refreshPlans = false) => {
    setLoading(true);
    try {
      const [cfgRes, planRes, mapRes, logRes] = await Promise.all([
        adminFetchMaskawaConfig(),
        adminFetchMaskawaPlans(refreshPlans),
        adminFetchMaskawaMappings(),
        adminFetchMaskawaLogs(),
      ]);
      if (cfgRes) {
        setConfig(cfgRes.config);
        setBaseUrl(cfgRes.baseUrl || 'https://maskawasubapi.com');
        setTokenConfigured(cfgRes.tokenConfigured);
        setMaskedToken(cfgRes.maskedToken || 'UNSET');
        setOnline(cfgRes.online);
        setBalance(cfgRes.balance);
        setBalanceMessage(cfgRes.balanceMessage || '');
        setLastSyncedAt(cfgRes.lastSyncedAt);
        setLastSyncError(cfgRes.lastSyncError);
      }
      if (planRes) {
        setPlans(planRes.plans || []);
        if (planRes.lastSyncedAt) setLastSyncedAt(planRes.lastSyncedAt);
        if (planRes.lastSyncError !== undefined) setLastSyncError(planRes.lastSyncError || null);
      }
      if (mapRes) {
        setMappingRows(mapRes.rows || []);
        const prefill: Record<string, string> = {};
        for (const r of mapRes.rows || []) {
          const id = r.confirmedPlan?.id || r.suggestedPlan?.id || r.eligibleMatches[0]?.id || '';
          if (id) prefill[r.customerPlan.id] = id;
        }
        setSelectedMatchByCp((prev) => ({ ...prefill, ...prev }));
      }
      setLogs(logRes || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

  const handleUpdateConfig = async (
    patch: Partial<
      Pick<
        MaskawaFailoverConfig,
        'plusonedataEnabled' | 'maskawaEnabled' | 'priority' | 'maskawaTestMode' | 'maskawaTestScenario'
      >
    >
  ) => {
    if (!canEdit) return;
    setSavingConfig(true);
    const res = await adminUpdateMaskawaConfig(patch);
    setSavingConfig(false);
    if (res.success && res.config) {
      setConfig(res.config);
      showToast(res.message);
    } else {
      showToast(res.message || 'Could not update setting');
    }
  };

  const handleCheckBalance = async () => {
    setCheckingBalance(true);
    const res = await adminFetchMaskawaBalance();
    setCheckingBalance(false);
    setTokenConfigured(res.configured);
    setOnline(res.online);
    setBalance(res.balance);
    setBalanceMessage(res.message);
    showToast(res.message || (res.online ? 'Maskawa balance refreshed' : 'Maskawa unreachable'));
    adminFetchMaskawaLogs().then(setLogs);
  };

  const handleSyncPlans = async () => {
    if (!canEdit) return;
    setSyncing(true);
    const res = await adminSyncMaskawaPlans();
    setSyncing(false);
    if (res.success) {
      if (Array.isArray(res.plans)) setPlans(res.plans);
      if (typeof res.balance === 'number') setBalance(res.balance);
      if (res.syncedAt) setLastSyncedAt(res.syncedAt);
      setLastSyncError(null);
      setOnline(true);
      showToast(res.message);
      await loadAll(false);
    } else {
      setLastSyncError(res.message);
      showToast(res.message || 'Maskawa sync failed');
      adminFetchMaskawaLogs().then(setLogs);
    }
  };

  const handlePollPending = async () => {
    setPolling(true);
    const res = await adminPollPendingMaskawa();
    setPolling(false);
    showToast(res.message);
    adminFetchMaskawaLogs().then(setLogs);
  };

  const handleTogglePlan = async (plan: MaskawaPlan) => {
    if (!canEdit) return;
    if (!plan.isActive && plan.isJunk) {
      showToast(`Blocked warning: ${plan.name} is flagged as junk (${plan.junkReason || 'unusual plan'}). Review before mapping.`);
    }
    setBusyPlanId(plan.id);
    const res = await adminUpdateMaskawaPlan(plan.id, { isActive: !plan.isActive });
    setBusyPlanId(null);
    if (res.success) {
      if (res.plans) setPlans(res.plans);
      showToast(`${plan.name} ${!plan.isActive ? 'enabled' : 'disabled'}.`);
      adminFetchMaskawaMappings().then((m) => {
        if (m) setMappingRows(m.rows || []);
      });
    } else {
      showToast(res.message);
    }
  };

  const handleDeletePlan = async (plan: MaskawaPlan) => {
    if (!canEdit) return;
    setBusyPlanId(plan.id);
    const res = await adminDeleteMaskawaPlan(plan.id);
    setBusyPlanId(null);
    if (res.success) {
      if (res.plans) setPlans(res.plans);
      showToast(`Deleted ${plan.name}`);
    } else {
      showToast(res.message);
    }
  };

  const openEditModal = (plan: MaskawaPlan) => {
    setEditingPlan(plan);
    setEditCost(String(plan.providerCost));
    setEditPrice(String(plan.sellingPrice));
    setEditNetworkId(String(plan.networkId));
  };

  const handleSaveEdit = async () => {
    if (!editingPlan || !canEdit) return;
    const costNum = Number(editCost);
    const priceNum = Number(editPrice);
    const netNum = Number(editNetworkId);
    if (!Number.isFinite(costNum) || costNum <= 0 || !Number.isFinite(priceNum) || priceNum <= 0) {
      showToast('Enter valid positive cost and selling price.');
      return;
    }
    setBusyPlanId(editingPlan.id);
    const res = await adminUpdateMaskawaPlan(editingPlan.id, {
      providerCost: costNum,
      sellingPrice: priceNum,
      networkId: Number.isFinite(netNum) && netNum > 0 ? Math.round(netNum) : undefined,
    });
    setBusyPlanId(null);
    if (res.success) {
      if (res.plans) setPlans(res.plans);
      setEditingPlan(null);
      showToast('Plan updated.');
      adminFetchMaskawaMappings().then((m) => {
        if (m) setMappingRows(m.rows || []);
      });
    } else {
      showToast(res.message);
    }
  };

  const handleAutoSuggest = async () => {
    if (!canEdit) return;
    setSuggesting(true);
    const res = await adminAutoSuggestMaskawaMappings();
    setSuggesting(false);
    showToast(res.message);
    const mapRes = await adminFetchMaskawaMappings();
    if (mapRes) {
      setMappingRows(mapRes.rows || []);
      const nextSel: Record<string, string> = {};
      for (const r of mapRes.rows || []) {
        const id = r.confirmedPlan?.id || r.suggestedPlan?.id || r.eligibleMatches[0]?.id || '';
        if (id) nextSel[r.customerPlan.id] = id;
      }
      setSelectedMatchByCp(nextSel);
    }
  };

  const handleConfirmMapping = async (row: MappingRow) => {
    if (!canEdit) return;
    const targetId = selectedMatchByCp[row.customerPlan.id];
    if (!targetId) {
      showToast('Select a matching Maskawa plan first.');
      return;
    }
    setBusyMapId(row.customerPlan.id);
    const res = await adminConfirmMaskawaMapping(row.customerPlan.id, targetId);
    setBusyMapId(null);
    showToast(res.message);
    if (res.success) {
      const mapRes = await adminFetchMaskawaMappings();
      if (mapRes) setMappingRows(mapRes.rows || []);
    }
  };

  const handleClearMapping = async (row: MappingRow) => {
    if (!canEdit) return;
    setBusyMapId(row.customerPlan.id);
    const res = await adminDeleteMaskawaMapping(row.customerPlan.id);
    setBusyMapId(null);
    showToast(res.message);
    if (res.success) {
      const mapRes = await adminFetchMaskawaMappings();
      if (mapRes) setMappingRows(mapRes.rows || []);
    }
  };

  const availableTypes = useMemo(() => {
    const set = new Set<string>();
    plans.forEach((p) => {
      if (p.planType) set.add(p.planType);
    });
    return ['All', ...Array.from(set).sort()];
  }, [plans]);

  const filteredPlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return plans.filter((p) => {
      if (hideJunk && p.isJunk) return false;
      if (networkFilter !== 'All' && p.network !== networkFilter) return false;
      if (typeFilter !== 'All' && p.planType.toLowerCase() !== typeFilter.toLowerCase()) return false;
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          p.providerPlanId.toLowerCase().includes(q) ||
          p.network.toLowerCase().includes(q) ||
          p.planType.toLowerCase().includes(q) ||
          p.validityLabel.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [plans, hideJunk, networkFilter, typeFilter, search]);

  const filteredMappings = useMemo(() => {
    const q = mapSearch.trim().toLowerCase();
    return mappingRows.filter((r) => {
      if (mapNetworkFilter !== 'All' && r.customerPlan.network !== mapNetworkFilter) return false;
      if (q) {
        return (
          r.customerPlan.name.toLowerCase().includes(q) ||
          r.customerPlan.network.toLowerCase().includes(q) ||
          r.customerPlan.type.toLowerCase().includes(q) ||
          (r.confirmedPlan?.name || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [mappingRows, mapNetworkFilter, mapSearch]);

  const enabledCount = plans.filter((p) => p.isActive).length;
  const junkCount = plans.filter((p) => p.isJunk).length;
  const confirmedCount = mappingRows.filter((r) => r.mapping?.confirmed && r.confirmedPlan).length;

  return (
    <div className="space-y-5">
      {/* Header & Controls Card */}
      <div className="bg-gradient-to-r from-slate-900 via-amber-950/30 to-slate-900 border border-amber-500/30 rounded-3xl p-5 shadow-xl space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <h2 className="text-lg font-black text-white tracking-tight">
                MaskawaSub Backup Provider & Auto-Failover
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                  online
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${online ? 'bg-emerald-400' : 'bg-rose-400'}`}
                />
                <span>{online ? 'API Online' : 'Offline / Unverified'}</span>
              </span>
              {config.maskawaTestMode && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                  <FlaskConical className="w-3 h-3" />
                  <span>TEST MODE: {config.maskawaTestScenario.toUpperCase()}</span>
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
              <span>
                Base URL: <span className="font-mono text-amber-200">{baseUrl}</span>
              </span>
              <span>
                Key:{' '}
                <span
                  className={`font-mono font-bold ${
                    tokenConfigured ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {tokenConfigured ? `ENV SET (${maskedToken})` : 'MASKAWA_API_TOKEN UNSET'}
                </span>
              </span>
              <span>
                Last Sync:{' '}
                <span className="text-slate-200">
                  {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString('en-NG') : 'Never'}
                </span>
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Silent backend failover only — customers never see provider names. Newly synced plans always start{' '}
              <span className="text-amber-300 font-bold">DISABLED</span> until manually reviewed and mapped.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="px-3.5 py-2 rounded-2xl bg-slate-950/80 border border-slate-700/80 flex items-center gap-2">
              <Wallet className="w-4 h-4 text-amber-300" />
              <div>
                <div className="text-[9px] uppercase font-bold text-slate-400">Maskawa Wallet</div>
                <div className="text-xs font-black text-white font-mono">
                  {balance !== null
                    ? `₦${balance.toLocaleString('en-NG', { minimumFractionDigits: 2 })}`
                    : '—'}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCheckBalance}
                disabled={checkingBalance}
                className="ml-1 p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer disabled:opacity-50"
                title="Refresh Maskawa Balance"
              >
                {checkingBalance ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={handlePollPending}
              disabled={polling}
              className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {polling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Clock className="w-3.5 h-3.5" />}
              <span>Poll Pending</span>
            </button>

            <button
              type="button"
              onClick={handleSyncPlans}
              disabled={syncing || !canEdit}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:opacity-95 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-lg shadow-amber-900/30 cursor-pointer disabled:opacity-50"
            >
              {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>Sync Maskawa Plans</span>
            </button>
          </div>
        </div>

        {(lastSyncError || (!tokenConfigured && !config.maskawaTestMode)) && (
          <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
            <span>
              {lastSyncError ||
                'MASKAWA_API_TOKEN is not set in server env yet. Add it in Vercel/AI Studio env vars before going live, or turn on Maskawa Test Mode below to test failover safely.'}
            </span>
          </div>
        )}

        {balanceMessage && !lastSyncError && (
          <div className="text-[11px] text-slate-300">{balanceMessage}</div>
        )}

        {/* Failover Switches, Priority & Test Mode */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-800/80">
          {/* Provider Priority */}
          <div className="p-3 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-2">
            <div className="text-[10px] font-black uppercase text-slate-400 flex items-center gap-1">
              <ArrowRightLeft className="w-3 h-3 text-amber-300" />
              <span>Provider Priority</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={savingConfig || !canEdit}
                onClick={() => handleUpdateConfig({ priority: 'plusonedata_first' })}
                className={`px-2 py-1.5 rounded-lg text-[10px] font-black border cursor-pointer ${
                  config.priority === 'plusonedata_first'
                    ? 'bg-purple-600/30 text-purple-200 border-purple-500/60'
                    : 'bg-slate-900 text-slate-400 border-slate-800'
                }`}
              >
                PlusOne → Maskawa
              </button>
              <button
                type="button"
                disabled={savingConfig || !canEdit}
                onClick={() => handleUpdateConfig({ priority: 'maskawa_first' })}
                className={`px-2 py-1.5 rounded-lg text-[10px] font-black border cursor-pointer ${
                  config.priority === 'maskawa_first'
                    ? 'bg-amber-600/30 text-amber-200 border-amber-500/60'
                    : 'bg-slate-900 text-slate-400 border-slate-800'
                }`}
              >
                Maskawa → PlusOne
              </button>
            </div>
          </div>

          {/* PlusOneData Toggle */}
          <div className="p-3 rounded-2xl bg-slate-950/60 border border-slate-800 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-black uppercase text-slate-400">PlusOneData</div>
              <div className="text-xs font-bold text-white">
                {config.plusonedataEnabled ? 'Enabled' : 'Disabled'}
              </div>
            </div>
            <button
              type="button"
              disabled={savingConfig || !canEdit}
              onClick={() =>
                handleUpdateConfig({ plusonedataEnabled: !config.plusonedataEnabled })
              }
              className={`px-3 py-1.5 rounded-xl text-[10px] font-black border cursor-pointer ${
                config.plusonedataEnabled
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
              }`}
            >
              {config.plusonedataEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Maskawa Toggle */}
          <div className="p-3 rounded-2xl bg-slate-950/60 border border-slate-800 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-black uppercase text-slate-400">MaskawaSub</div>
              <div className="text-xs font-bold text-white">
                {config.maskawaEnabled ? 'Enabled' : 'Disabled'}
              </div>
            </div>
            <button
              type="button"
              disabled={savingConfig || !canEdit}
              onClick={() => handleUpdateConfig({ maskawaEnabled: !config.maskawaEnabled })}
              className={`px-3 py-1.5 rounded-xl text-[10px] font-black border cursor-pointer ${
                config.maskawaEnabled
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
              }`}
            >
              {config.maskawaEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Test Mode */}
          <div className="p-3 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase text-cyan-300 flex items-center gap-1">
                <FlaskConical className="w-3 h-3" />
                <span>Test Mode</span>
              </span>
              <button
                type="button"
                disabled={savingConfig || !canEdit}
                onClick={() => handleUpdateConfig({ maskawaTestMode: !config.maskawaTestMode })}
                className={`px-2.5 py-0.5 rounded-lg text-[10px] font-black border cursor-pointer ${
                  config.maskawaTestMode
                    ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400/50'
                    : 'bg-slate-900 text-slate-400 border-slate-700'
                }`}
              >
                {config.maskawaTestMode ? 'ON' : 'OFF'}
              </button>
            </div>
            <select
              value={config.maskawaTestScenario}
              disabled={savingConfig || !canEdit || !config.maskawaTestMode}
              onChange={(e) =>
                handleUpdateConfig({
                  maskawaTestScenario: e.target.value as 'success' | 'pending' | 'failed',
                })
              }
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[10px] font-bold text-slate-200 disabled:opacity-40"
            >
              <option value="success">Simulate: Success</option>
              <option value="pending">Simulate: Pending (1-15m)</option>
              <option value="failed">Simulate: Failed (refund)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 bg-slate-900 border border-slate-800 rounded-2xl p-1.5">
        <button
          type="button"
          onClick={() => setSubTab('catalog')}
          className={`flex-1 min-w-[140px] px-3 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
            subTab === 'catalog'
              ? 'bg-amber-600 text-white'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          Maskawa Catalog ({plans.length}) • {enabledCount} Active
        </button>
        <button
          type="button"
          onClick={() => setSubTab('mapping')}
          className={`flex-1 min-w-[140px] px-3 py-2 rounded-xl text-xs font-black transition inline-flex items-center justify-center gap-1.5 cursor-pointer ${
            subTab === 'mapping'
              ? 'bg-amber-600 text-white'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Link2 className="w-3.5 h-3.5" />
          <span>Plan Mapping ({confirmedCount}/{mappingRows.length} Confirmed)</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('logs')}
          className={`flex-1 min-w-[120px] px-3 py-2 rounded-xl text-xs font-black transition inline-flex items-center justify-center gap-1.5 cursor-pointer ${
            subTab === 'logs'
              ? 'bg-amber-600 text-white'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Terminal className="w-3.5 h-3.5" />
          <span>Failover Logs ({logs.length})</span>
        </button>
      </div>

      {loading ? (
        <div className="p-12 rounded-3xl bg-slate-900 border border-slate-800 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading MaskawaSub data...</span>
        </div>
      ) : subTab === 'catalog' ? (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 space-y-4">
          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search plan name, ID, validity..."
                className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-amber-400"
              />
            </div>

            <select
              value={networkFilter}
              onChange={(e) => setNetworkFilter(e.target.value)}
              className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-slate-200"
            >
              {['All', 'MTN', 'Airtel', 'Glo', '9mobile'].map((n) => (
                <option key={n} value={n}>
                  Network: {n}
                </option>
              ))}
            </select>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-slate-200"
            >
              {availableTypes.map((t) => (
                <option key={t} value={t}>
                  Type: {t}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setHideJunk((v) => !v)}
              className={`px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                hideJunk
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-rose-500/15 text-rose-300 border-rose-500/40'
              }`}
            >
              {hideJunk ? `Hiding Junk (${junkCount})` : `Showing All (${junkCount} Junk)`}
            </button>
          </div>

          {/* Plans Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                  <th className="py-2.5 px-2">Network</th>
                  <th className="py-2.5 px-2">Plan ID / Net ID</th>
                  <th className="py-2.5 px-2">Plan Name</th>
                  <th className="py-2.5 px-2">Type</th>
                  <th className="py-2.5 px-2">Size / Validity</th>
                  <th className="py-2.5 px-2 text-right">Provider Cost</th>
                  <th className="py-2.5 px-2 text-right">Selling Price</th>
                  <th className="py-2.5 px-2 text-right">Profit</th>
                  <th className="py-2.5 px-2">Status</th>
                  <th className="py-2.5 px-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredPlans.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-10 text-center text-slate-400">
                      {plans.length === 0
                        ? 'No Maskawa plans synced yet. Add MASKAWA_API_TOKEN and click "Sync Maskawa Plans".'
                        : 'No plans match your filters.'}
                    </td>
                  </tr>
                ) : (
                  filteredPlans.map((p) => {
                    const profit = Math.round((p.sellingPrice - p.providerCost) * 100) / 100;
                    return (
                      <tr key={p.id} className="hover:bg-slate-800/40">
                        <td className="py-2.5 px-2 font-black text-white">{p.network}</td>
                        <td className="py-2.5 px-2 font-mono text-[11px] text-amber-300">
                          #{p.providerPlanId} <span className="text-slate-500">/ net:{p.networkId}</span>
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="font-bold text-white">{p.name}</div>
                          {p.isJunk && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[9px] font-black mt-0.5">
                              <AlertTriangle className="w-2.5 h-2.5" />
                              <span>JUNK: {p.junkReason || 'Flagged'}</span>
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-slate-300">{p.planType}</td>
                        <td className="py-2.5 px-2 text-slate-300">
                          {p.sizeLabel} • {p.validityLabel}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-200">
                          ₦{p.providerCost.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-white font-bold">
                          ₦{p.sellingPrice.toLocaleString()}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right font-mono font-bold ${
                            profit < 0 ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                        >
                          ₦{profit.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-2">
                          <button
                            type="button"
                            disabled={!canEdit || busyPlanId === p.id}
                            onClick={() => handleTogglePlan(p)}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black border cursor-pointer disabled:opacity-50 ${
                              p.isActive
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                : 'bg-slate-800 text-slate-400 border-slate-700'
                            }`}
                          >
                            {p.isActive ? 'Enabled' : 'Disabled'}
                          </button>
                        </td>
                        <td className="py-2.5 px-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={!canEdit}
                              onClick={() => openEditModal(p)}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer disabled:opacity-50"
                              title="Edit cost / price / network ID"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={!canEdit || busyPlanId === p.id}
                              onClick={() => handleDeletePlan(p)}
                              className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 cursor-pointer disabled:opacity-50"
                              title="Delete plan"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : subTab === 'mapping' ? (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={mapSearch}
                  onChange={(e) => setMapSearch(e.target.value)}
                  placeholder="Search customer plan..."
                  className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-amber-400"
                />
              </div>
              <select
                value={mapNetworkFilter}
                onChange={(e) => setMapNetworkFilter(e.target.value)}
                className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-slate-200"
              >
                {['All', 'MTN', 'Airtel', 'Glo', '9mobile'].map((n) => (
                  <option key={n} value={n}>
                    Network: {n}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleAutoSuggest}
              disabled={suggesting || !canEdit}
              className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {suggesting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>Auto-Suggest Exact Matches</span>
            </button>
          </div>

          <p className="text-[11px] text-slate-400">
            Strict exact match only: <span className="text-slate-200 font-bold">same network + same size + same validity</span>. Every fallback stays <span className="text-amber-300 font-bold">NONE</span> until you click <span className="text-emerald-300 font-bold">Confirm</span>. If Maskawa cost exceeds your selling price, automatic failover is blocked and the customer is refunded.
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                  <th className="py-2.5 px-2">Customer Plan (PlusOne)</th>
                  <th className="py-2.5 px-2 text-right">Sell / P1 Cost</th>
                  <th className="py-2.5 px-2">Confirmed Fallback</th>
                  <th className="py-2.5 px-2">Select Exact Maskawa Match</th>
                  <th className="py-2.5 px-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredMappings.map((row) => {
                  const cp = row.customerPlan;
                  const p1Profit = Math.round((cp.sellingPrice - cp.providerCost) * 100) / 100;
                  const selectedId = selectedMatchByCp[cp.id] || '';
                  const isConfirmed = Boolean(row.mapping?.confirmed && row.confirmedPlan);
                  return (
                    <tr key={cp.id} className="hover:bg-slate-800/40">
                      <td className="py-2.5 px-2">
                        <div className="font-bold text-white">
                          {cp.network} {cp.name}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {cp.type} • {cp.validityLabel}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono">
                        <div className="text-white font-bold">₦{cp.sellingPrice.toLocaleString()}</div>
                        <div className="text-[10px] text-slate-400">
                          P1: ₦{cp.providerCost.toLocaleString()} (
                          <span className={p1Profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                            +₦{p1Profit.toLocaleString()}
                          </span>
                          )
                        </div>
                      </td>
                      <td className="py-2.5 px-2">
                        {isConfirmed && row.confirmedPlan ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>
                                #{row.confirmedPlan.providerPlanId} {row.confirmedPlan.name}
                              </span>
                            </span>
                            <div className="text-[10px] font-mono text-slate-300">
                              Cost ₦{row.confirmedPlan.providerCost.toLocaleString()} • Profit{' '}
                              <span
                                className={
                                  row.costTooHigh ? 'text-rose-400 font-black' : 'text-emerald-400 font-bold'
                                }
                              >
                                ₦{(cp.sellingPrice - row.confirmedPlan.providerCost).toLocaleString()}
                              </span>
                            </div>
                            {row.costTooHigh && (
                              <div className="text-[10px] font-bold text-rose-400 flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" />
                                <span>Blocked: Maskawa cost exceeds selling price!</span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-800 text-slate-400 border border-slate-700">
                            NONE
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 min-w-[230px]">
                        {row.eligibleMatches.length === 0 ? (
                          <span className="text-[10px] text-slate-500">
                            No enabled exact match (enable matching Maskawa plan first)
                          </span>
                        ) : (
                          <select
                            value={selectedId}
                            onChange={(e) =>
                              setSelectedMatchByCp((prev) => ({
                                ...prev,
                                [cp.id]: e.target.value,
                              }))
                            }
                            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-[11px] text-white"
                          >
                            <option value="">-- Choose Maskawa Plan --</option>
                            {row.eligibleMatches.map((mp) => (
                              <option key={mp.id} value={mp.id}>
                                #{mp.providerPlanId} {mp.name} ({mp.validityLabel}) — ₦{mp.providerCost}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!canEdit || !selectedId || busyMapId === cp.id}
                            onClick={() => handleConfirmMapping(row)}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black cursor-pointer disabled:opacity-40"
                          >
                            Confirm
                          </button>
                          {isConfirmed && (
                            <button
                              type="button"
                              disabled={!canEdit || busyMapId === cp.id}
                              onClick={() => handleClearMapping(row)}
                              className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-bold cursor-pointer disabled:opacity-40"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-black text-white uppercase tracking-wide">
              Recent Maskawa & Failover Activity
            </h3>
            <button
              type="button"
              onClick={() => adminFetchMaskawaLogs().then(setLogs)}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-slate-200 cursor-pointer"
            >
              Refresh Logs
            </button>
          </div>
          {logs.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">No Maskawa logs yet.</div>
          ) : (
            <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
              {logs.map((l) => (
                <div
                  key={l.id}
                  className="p-3 rounded-2xl bg-slate-950/70 border border-slate-800 text-[11px] space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                          l.ok
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {l.action}
                      </span>
                      <span className="font-mono text-amber-300">{l.reference}</span>
                      <span className="text-slate-500 font-mono">
                        {l.method} {l.endpoint}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono">
                      HTTP {l.httpStatus ?? '—'} • {l.durationMs}ms •{' '}
                      {new Date(l.timestamp).toLocaleString('en-NG')}
                    </div>
                  </div>
                  {l.message && <div className="text-slate-200">{l.message}</div>}
                  {l.details?.fallbackAttempted !== undefined && (
                    <div className="text-[10px] text-slate-400 flex flex-wrap gap-3">
                      <span>Provider: {l.details.providerUsed}</span>
                      <span>Fallback: {l.details.fallbackAttempted ? 'yes' : 'no'}</span>
                      {l.details.primaryFailureReason && (
                        <span>Primary Reason: {l.details.primaryFailureReason}</span>
                      )}
                      {l.details.fallbackBlockedReason && (
                        <span className="text-rose-300">
                          Blocked: {l.details.fallbackBlockedReason}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Edit Modal */}
      {editingPlan && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-3xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">Edit Maskawa Plan</h3>
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-300">
              {editingPlan.network} • {editingPlan.name} (#{editingPlan.providerPlanId})
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Provider Cost (₦)
                </label>
                <input
                  type="number"
                  value={editCost}
                  onChange={(e) => setEditCost(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Selling Price (₦)
                </label>
                <input
                  type="number"
                  value={editPrice}
                  onChange={(e) => setEditPrice(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Maskawa Network ID
                </label>
                <input
                  type="number"
                  value={editNetworkId}
                  onChange={(e) => setEditNetworkId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="px-3 py-2 rounded-xl bg-slate-800 text-xs font-bold text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                disabled={busyPlanId === editingPlan.id}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-black text-white cursor-pointer disabled:opacity-50"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
