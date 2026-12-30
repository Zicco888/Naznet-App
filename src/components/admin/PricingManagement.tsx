import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Tag,
  RefreshCw,
  ShieldCheck,
  Eye,
  EyeOff,
  Search,
  Layers,
  Plus,
  X,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Database,
  Edit2,
  Zap,
  Terminal,
  Wallet,
  ToggleLeft,
  ToggleRight,
  KeyRound,
  Percent,
  Trash2,
} from 'lucide-react';
import {
  PocketBaseDataPlan,
  VALIDITY_PRESETS,
  createDataPlanInPocketBase,
  subscribeToPocketBaseDataPlans,
  sortDataPlans,
} from '../../lib/dataPlansPocketBase';
import { pbEnsureDataPlansCollection, getAdminPocketBase } from '../../lib/pocketbaseClient';
import { PbAdminPinSetupModal } from '../modals/PbAdminPinSetupModal';
import { AirtimeSettingsCard } from './AirtimeSettingsCard';
import { MaskawaPricingLedger } from './MaskawaPricingLedger';
import {
  ActiveDataProvider,
  PlusOneMarkupMode,
  PlusOneApiLogEntry,
  PlusOneBalanceResponse,
  PlusOneProviderConfigState,
  PlusOneProbeResult,
  fetchServerDataPlans,
  adminSavePlusOneApiKey,
  adminClearPlusOneApiKey,
  adminFetchPlusOneBalance,
  adminFetchPlusOneConfig,
  adminUpdatePlusOneConfig,
  adminSyncPlusOnePlans,
  adminDeleteDataPlan,
  adminFetchPlusOneLogs,
  adminComparePlusOneIds,
  adminFixMismatchedIds,
  adminDeleteInvalidPlans,
  adminTestBuyDataPlan,
  adminSetStrict24hFilter,
  LiveIdComparisonEntry,
  TestBuyResponse,
  VtuServicesStatus,
  fetchVtuServicesStatus,
  adminUpdateVtuServicesStatus,
} from '../../lib/plusOneData';

const DATA_TYPE_RANK: Record<string, number> = {
  sme: 1,
  sme2: 2,
  gifting: 3,
  corporate: 4,
  awoof: 5,
  cg: 6,
  'cg lite': 7,
  'data coupon': 8,
  'data share': 9,
};

function sortDataTypesList(types: string[]): string[] {
  const dedup = new Map<string, string>();
  for (const t of types) {
    const clean = String(t || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!dedup.has(key)) dedup.set(key, clean);
  }
  return Array.from(dedup.values()).sort((a, b) => {
    const ra = DATA_TYPE_RANK[a.toLowerCase()] ?? 50;
    const rb = DATA_TYPE_RANK[b.toLowerCase()] ?? 50;
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b);
  });
}

function getTypeDotColor(type: string): string {
  const t = String(type || '').trim().toLowerCase();
  if (t === 'sme') return 'bg-emerald-400';
  if (t === 'sme2') return 'bg-cyan-400';
  if (t === 'gifting') return 'bg-amber-400';
  if (t === 'corporate') return 'bg-[#AF2EBF]';
  if (t === 'awoof') return 'bg-pink-400';
  if (t === 'cg' || t === 'cg lite') return 'bg-indigo-400';
  return 'bg-sky-400';
}

const LEDGER_NETWORK_RANK: Record<string, number> = {
  mtn: 1,
  airtel: 2,
  glo: 3,
  '9mobile': 4,
};

function parseLedgerSizeMb(item: PocketBaseDataPlan): number {
  const fromField = Number(item.sizeMb || 0);
  if (Number.isFinite(fromField) && fromField > 0) return fromField;
  const raw = String(item.displayName || item.size || '')
    .toUpperCase()
    .replace(/(\d+)\s*\.\s*(\d+)/g, '$1.$2')
    .trim();
  const match = raw.match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB)\b/i);
  if (!match) return Number.POSITIVE_INFINITY;
  const val = parseFloat(match[1]);
  const unit = match[2].toUpperCase();
  if (!Number.isFinite(val) || val <= 0) return Number.POSITIVE_INFINITY;
  if (unit === 'TB') return Math.round(val * 1024 * 1024);
  if (unit === 'GB') return Math.round(val * 1024);
  return Math.round(val);
}

function parseLedgerValidityDays(validityRaw: string, fallbackText?: string): number {
  const parseStr = (txt: string): number => {
    const s = String(txt || '').trim().toLowerCase();
    if (!s) return 0;
    let m = s.match(/(\d+)\s*(?:day|days|d)\b/);
    if (m) return Number(m[1]);
    m = s.match(/(\d+)\s*(?:week|weeks|wk|wks)\b/);
    if (m) return Number(m[1]) * 7;
    m = s.match(/(\d+)\s*(?:month|months|mo|mos)\b/);
    if (m) return Number(m[1]) * 30;
    m = s.match(/(\d+)\s*(?:year|years|yr|yrs)\b/);
    if (m) return Number(m[1]) * 365;
    m = s.match(/(\d+)\s*(?:hour|hours|hr|hrs)\b/);
    if (m) return Number(m[1]) <= 24 ? 1 : Math.ceil(Number(m[1]) / 24);
    if (/\bdaily\b/.test(s)) return 1;
    if (/\bweekly\b/.test(s)) return 7;
    if (/\bmonthly\b/.test(s)) return 30;
    if (/^\d+$/.test(s)) return Number(s);
    return 0;
  };
  return parseStr(validityRaw) || parseStr(fallbackText || '') || Number.POSITIVE_INFINITY;
}

function sortPricingLedgerPlans(plans: PocketBaseDataPlan[]): PocketBaseDataPlan[] {
  return [...plans].sort((a, b) => {
    // 1. All Active plans first, all Hidden/inactive plans below them
    const activeDiff = (a.isActive ? 0 : 1) - (b.isActive ? 0 : 1);
    if (activeDiff !== 0) return activeDiff;

    // 2. Network
    const netA = String(a.network || '').trim().toLowerCase();
    const netB = String(b.network || '').trim().toLowerCase();
    const rankA = LEDGER_NETWORK_RANK[netA] ?? 99;
    const rankB = LEDGER_NETWORK_RANK[netB] ?? 99;
    if (rankA !== rankB) return rankA - rankB;
    if (netA !== netB) return netA.localeCompare(netB);

    // 3. Plan size ascending (e.g. 500MB, 1GB, 2GB...)
    const sizeA = parseLedgerSizeMb(a);
    const sizeB = parseLedgerSizeMb(b);
    if (sizeA !== sizeB) return sizeA - sizeB;

    // 4. Validity ascending
    const valA = parseLedgerValidityDays(a.validity, a.displayName || a.size);
    const valB = parseLedgerValidityDays(b.validity, b.displayName || b.size);
    if (valA !== valB) return valA - valB;
    const valCmp = String(a.validity || '').localeCompare(String(b.validity || ''));
    if (valCmp !== 0) return valCmp;

    // Deterministic tie-breakers
    const typeCmp = String(a.type || '').localeCompare(String(b.type || ''));
    if (typeCmp !== 0) return typeCmp;
    if (a.sellingPrice !== b.sellingPrice) return a.sellingPrice - b.sellingPrice;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

interface PricingManagementProps {
  currentRole: string;
  showToast: (msg: string) => void;
  onOpenApiLogs?: () => void;
  onOpenDebug500Mb?: () => void;
}

function formatLastSyncedTimestamp(iso: string | null | undefined, count: number): string {
  if (!iso) return 'Not synced yet — save API key & click Sync Plans';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return 'Not synced yet';
    const datePart = d.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    const timePart = d.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    return `Last synced: ${datePart}, ${timePart} - ${count} plans`;
  } catch {
    return 'Not synced yet';
  }
}

export const PricingManagement: React.FC<PricingManagementProps> = ({
  currentRole,
  showToast,
  onOpenApiLogs,
  onOpenDebug500Mb,
}) => {
  const [pricingList, setPricingList] = useState<PocketBaseDataPlan[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [collectionMissing, setCollectionMissing] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [editedPrices, setEditedPrices] = useState<Record<string, number>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [togglingStatusId, setTogglingStatusId] = useState<string | null>(null);
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [showPbAdminModal, setShowPbAdminModal] = useState(false);

  // Provider Switch Tab: PlusOneData (default) | Maskawa | All Providers
  const [providerTab, setProviderTab] = useState<'plusonedata' | 'maskawa' | 'all'>('plusonedata');

  // Two-level Filter States
  const [selectedNetwork, setSelectedNetwork] = useState<string>('All');
  const [selectedDataType, setSelectedDataType] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Add New Data Plan Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [newNetwork, setNewNetwork] = useState<'MTN' | 'Airtel' | 'Glo' | '9mobile'>('MTN');
  const [newDataType, setNewDataType] = useState<string>('SME');
  const [newPlanSize, setNewPlanSize] = useState('');
  const [newValidityChoice, setNewValidityChoice] = useState<string>('30 Days');
  const [customValidityInput, setCustomValidityInput] = useState('');
  const [newProviderCost, setNewProviderCost] = useState('');
  const [newSellingPrice, setNewSellingPrice] = useState('');
  const [newIsActive, setNewIsActive] = useState(true);
  const [isSavingNew, setIsSavingNew] = useState(false);
  const [addFormError, setAddFormError] = useState<string | null>(null);

  // Edit Existing Plan Modal State
  const [editingPlan, setEditingPlan] = useState<PocketBaseDataPlan | null>(null);
  const [editDisplayName, setEditDisplayName] = useState<string>('');
  const [editValidity, setEditValidity] = useState('30 Days');
  const [editSellingPrice, setEditSellingPrice] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editFormError, setEditFormError] = useState<string | null>(null);

  // PlusOneData Provider State
  const [plusOneBalance, setPlusOneBalance] = useState<PlusOneBalanceResponse | null>(null);
  const [isLoadingBalance, setIsLoadingBalance] = useState(false);
  const [providerConfig, setProviderConfig] = useState<PlusOneProviderConfigState | null>(null);
  const [isSwitchingProvider, setIsSwitchingProvider] = useState(false);
  const [isSyncingProviderPlans, setIsSyncingProviderPlans] = useState(false);
  const [cachedProviderPlansCount, setCachedProviderPlansCount] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastSyncedCount, setLastSyncedCount] = useState<number>(0);
  const [invalidKeyError, setInvalidKeyError] = useState<string | null>(null);
  const [liveSyncedFlag, setLiveSyncedFlag] = useState(false);
  const [discoveredDataTypes, setDiscoveredDataTypes] = useState<string[]>([]);
  const [dataTypesByNetwork, setDataTypesByNetwork] = useState<Record<string, Record<string, number>>>({});
  const [sme2Found, setSme2Found] = useState<boolean>(false);
  const [lastProbeResults, setLastProbeResults] = useState<PlusOneProbeResult[]>([]);

  // Secure write-only PLUSONE_API_KEY input state (cleared immediately after save; NEVER stored in browser)
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [isSavingKey, setIsSavingKey] = useState(false);
  const [savedMaskedKey, setSavedMaskedKey] = useState('');

  // Auto-Markup Settings State (Default: 20% OR +₦50)
  const [markupMode, setMarkupMode] = useState<PlusOneMarkupMode>('percent');
  const [markupPercent, setMarkupPercent] = useState<string>('20');
  const [markupFixed, setMarkupFixed] = useState<string>('50');
  const [isApplyingMarkup, setIsApplyingMarkup] = useState(false);

  const [showLogsModal, setShowLogsModal] = useState(false);
  const [apiLogs, setApiLogs] = useState<PlusOneApiLogEntry[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [expandedRawLogIds, setExpandedRawLogIds] = useState<Record<string, boolean>>({});
  const [syncErrorBanner, setSyncErrorBanner] = useState<string | null>(null);
  const [lowBalanceAlertMsg, setLowBalanceAlertMsg] = useState<string | null>(null);
  const [stalePlanAlertMsg, setStalePlanAlertMsg] = useState<string | null>(null);
  const [lastSyncStatus, setLastSyncStatus] = useState<'success' | 'failed' | 'aborted' | undefined>(
    undefined
  );
  const [planToDelete, setPlanToDelete] = useState<PocketBaseDataPlan | null>(null);
  const [isDeletingPlan, setIsDeletingPlan] = useState(false);

  // Live Variation ID Comparison & Fix Mismatched IDs State
  const [idComparisons, setIdComparisons] = useState<Record<string, LiveIdComparisonEntry>>({});
  const [idCompareStats, setIdCompareStats] = useState<{
    checkedAt: string;
    matchedCount: number;
    mismatchCount: number;
    missingCount: number;
  } | null>(null);
  const [isComparingIds, setIsComparingIds] = useState(false);
  const [isFixingIds, setIsFixingIds] = useState(false);
  const [isDeletingInvalidPlans, setIsDeletingInvalidPlans] = useState(false);
  const [strict24hOnly, setStrict24hOnly] = useState(false);
  const [isTogglingStrict24h, setIsTogglingStrict24h] = useState(false);

  // Test Buy Modal State
  const [testBuyPlan, setTestBuyPlan] = useState<PocketBaseDataPlan | null>(null);
  const [testBuyPhone, setTestBuyPhone] = useState('08160832064');
  const [testBuyMode, setTestBuyMode] = useState<'smallest' | 'selected'>('smallest');
  const [isRunningTestBuy, setIsRunningTestBuy] = useState(false);
  const [testBuyResult, setTestBuyResult] = useState<TestBuyResponse | null>(null);

  // Per-service VTU Live / OFF toggles (VTU ONLY — NO Paystack toggle)
  const [vtuServices, setVtuServices] = useState<VtuServicesStatus>({
    data: true,
    airtime: true,
    electricity: true,
    cable: true,
    exam: true,
  });
  const [togglingVtuKey, setTogglingVtuKey] = useState<string | null>(null);

  const isSuperAdmin = currentRole === 'super_admin' || currentRole === 'admin';
  const isManager = currentRole === 'manager';
  const canEdit = isSuperAdmin || isManager;

  const broadcastPlansUpdated = () => {
    try {
      window.dispatchEvent(new CustomEvent('naznet_data_plans_updated'));
      window.dispatchEvent(new CustomEvent('naznet_pricing_updated'));
    } catch {
      // ignore
    }
  };

  const loadPlans = useCallback(async () => {
    setIsLoading(true);
    try {
      const serverRes = await fetchServerDataPlans(undefined, { includeInactive: true });
      if (!serverRes) {
        setPricingList([]);
        setDbError('Could not load live data plans from backend.');
        return;
      }

      setDbError(null);
      setLiveSyncedFlag(Boolean(serverRes.liveSynced || serverRes.plans.length > 0));
      setLastSyncedAt(serverRes.lastSyncedAt || null);
      setLastSyncedCount(serverRes.lastSyncedCount || serverRes.plans.length);
      setLastSyncStatus(serverRes.lastSyncStatus);
      setCachedProviderPlansCount(serverRes.providerPlansCount || serverRes.plans.length);
      setDiscoveredDataTypes(
        Array.isArray(serverRes.discoveredDataTypes) ? serverRes.discoveredDataTypes : []
      );
      setDataTypesByNetwork(serverRes.dataTypesByNetwork || {});
      setSme2Found(Boolean(serverRes.sme2Found));
      setStrict24hOnly(Boolean(serverRes.strict24hOnly));

      if (serverRes.lastSyncStatus === 'failed' || serverRes.lastSyncStatus === 'aborted') {
        setSyncErrorBanner(serverRes.lastSyncError || 'Sync failed, showing last saved plans');
      } else if (!serverRes.lastSyncError) {
        setSyncErrorBanner(null);
      }

      if (serverRes.invalidKey) {
        setInvalidKeyError('Invalid PlusOneData API Key - Check key and try again');
      } else {
        setInvalidKeyError(null);
      }

      // ALWAYS show saved database plans (Single Source of Truth) — NEVER hide them if sync fails!
      if (serverRes.plans.length > 0) {
        const liveRows: PocketBaseDataPlan[] = serverRes.plans.map((p) => {
          const shownName = p.displayName || p.size;
          return {
            id: p.id,
            network: p.network,
            type: p.type,
            subtype: p.subtype || p.type,
            providerPlanId: p.providerPlanId,
            size: shownName,
            displayName: shownName,
            providerOriginalName: p.providerOriginalName || p.size,
            isCustomName: Boolean(p.isCustomName),
            sizeMb: p.sizeMb,
            validity: p.validity,
            providerCost: p.providerCost,
            sellingPrice: p.sellingPrice,
            isActive: p.isActive,
            consecutiveInvalidFailures: p.consecutiveInvalidFailures,
            lastFailureError: p.lastFailureError,
            lastSuccessAt: p.lastSuccessAt,
            succeededIn24h: p.succeededIn24h,
            autoDisabled: p.autoDisabled,
            autoDisabledReason: p.autoDisabledReason,
          };
        });
        setPricingList(sortDataPlans(liveRows));
      } else {
        setPricingList([]);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadPlusOneStatus = useCallback(async () => {
    setIsLoadingBalance(true);
    try {
      // Ensure isolated PocketBase Superuser admin token is hydrated before hitting /api/admin/plusone/*
      await getAdminPocketBase().catch(() => null);
      const [balRes, cfgRes, vtuRes] = await Promise.all([
        adminFetchPlusOneBalance(),
        adminFetchPlusOneConfig(),
        fetchVtuServicesStatus(),
      ]);
      setPlusOneBalance(balRes);
      if (vtuRes?.services) {
        setVtuServices(vtuRes.services);
      }

      const masked = balRes.maskedKey || cfgRes.maskedKey || '';
      setSavedMaskedKey(masked);

      if (balRes.invalidKey) {
        setInvalidKeyError('Invalid PlusOneData API Key - Check key and try again');
      } else if (balRes.success) {
        setInvalidKeyError(null);
      }

      if (cfgRes.success && cfgRes.config) {
        setProviderConfig(cfgRes.config);
        setMarkupMode(cfgRes.config.markupMode || 'percent');
        setMarkupPercent(String(cfgRes.config.markupPercent ?? 20));
        setMarkupFixed(String(cfgRes.config.markupFixed ?? 50));
        setLastSyncedAt(cfgRes.config.lastSyncedAt || balRes.lastSyncedAt || null);
        setLastSyncedCount(cfgRes.config.lastSyncedCount || balRes.lastSyncedCount || 0);
        setLiveSyncedFlag(Boolean(cfgRes.config.liveSynced));
      }
      setCachedProviderPlansCount(
        cfgRes.cachedPlansCount || balRes.cachedPlansCount || 0
      );
      setLowBalanceAlertMsg(balRes.lowBalanceAlert?.message || null);
      setStalePlanAlertMsg(balRes.stalePlanAlert?.message || null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('naznet_plusone_balance_updated', { detail: balRes }));
      }
    } finally {
      setIsLoadingBalance(false);
    }
  }, []);

  const handleToggleVtuService = async (
    key: 'data' | 'airtime' | 'electricity' | 'cable' | 'exam',
    label: string
  ) => {
    if (!canEdit) {
      showToast('Permission Denied: Read-only access');
      return;
    }
    const nextVal = !vtuServices[key];
    setTogglingVtuKey(key);
    try {
      const res = await adminUpdateVtuServicesStatus({ [key]: nextVal });
      if (!res.success || !res.services) {
        showToast(res.message || `Failed to update ${label} status`);
        return;
      }
      setVtuServices(res.services);
      showToast(`${label} is now ${nextVal ? 'LIVE (PlusOneData)' : 'OFF'}`);
    } finally {
      setTogglingVtuKey(null);
    }
  };

  const handleSaveApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) {
      showToast('Permission Denied: Read-only access');
      return;
    }
    const clean = apiKeyInput.trim();
    if (clean.length < 8) {
      showToast('Please paste a valid PlusOneData API Key');
      return;
    }
    setIsSavingKey(true);
    setInvalidKeyError(null);
    try {
      const res = await adminSavePlusOneApiKey(clean);
      // Immediately clear plaintext input from React memory
      setApiKeyInput('');
      if (!res.success) {
        if (res.invalidKey) {
          setInvalidKeyError('Invalid PlusOneData API Key - Check key and try again');
        }
        showToast(res.message || 'Invalid PlusOneData API Key - Check key and try again');
        return;
      }
      setSavedMaskedKey(res.maskedKey || '');
      setShowKeyForm(false);
      showToast(res.message || `API Key (${res.maskedKey}) saved securely`);
      await loadPlusOneStatus();
    } finally {
      setIsSavingKey(false);
    }
  };

  const handleClearApiKey = async () => {
    if (!canEdit) return;
    setIsSavingKey(true);
    try {
      const res = await adminClearPlusOneApiKey();
      setSavedMaskedKey(res.maskedKey || '');
      setInvalidKeyError(null);
      showToast(res.message || 'Saved API Key cleared');
      await loadPlusOneStatus();
    } finally {
      setIsSavingKey(false);
    }
  };

  const handleSwitchProvider = async (nextProvider: ActiveDataProvider) => {
    if (!canEdit) {
      showToast('Permission Denied: Read-only access');
      return;
    }
    setIsSwitchingProvider(true);
    try {
      const res = await adminUpdatePlusOneConfig({ activeProvider: nextProvider });
      if (res.success && res.config) {
        setProviderConfig(res.config);
        showToast(
          nextProvider === 'plusonedata'
            ? 'Active Data Provider switched to PlusOneData (Live)'
            : 'Active Data Provider switched to Manual Backup'
        );
      } else {
        showToast(res.message || 'Failed to switch provider');
      }
    } finally {
      setIsSwitchingProvider(false);
    }
  };

  const handleApplyMarkup = async (applyNow: boolean) => {
    if (!canEdit) {
      showToast('Permission Denied: Read-only access');
      return;
    }
    const pct = Math.max(0, Number(markupPercent) || 0);
    const fixed = Math.max(0, Number(markupFixed) || 0);
    setIsApplyingMarkup(true);
    try {
      const res = await adminUpdatePlusOneConfig({
        markupMode,
        markupPercent: pct,
        markupFixed: fixed,
        applyMarkupNow: applyNow,
      });
      if (res.success && res.config) {
        setProviderConfig(res.config);
        if (applyNow) {
          await loadPlans();
          broadcastPlansUpdated();
          showToast(
            markupMode === 'percent'
              ? `Applied +${pct}% markup to all live plans`
              : `Applied +₦${fixed} markup to all live plans`
          );
        } else {
          showToast('Default markup setting saved');
        }
      } else {
        showToast(res.message || 'Failed to update markup');
      }
    } finally {
      setIsApplyingMarkup(false);
    }
  };

  const handleSyncPlusOnePlans = async (
    recalculateAllPrices = false,
    resyncVariationIds = false
  ) => {
    if (!canEdit) {
      showToast('Permission Denied: Read-only access');
      return;
    }
    setIsSyncingProviderPlans(true);
    setInvalidKeyError(null);
    setSyncErrorBanner(null);
    try {
      const pct = Math.max(0, Number(markupPercent) || 0);
      const fixed = Math.max(0, Number(markupFixed) || 0);
      const res = await adminSyncPlusOnePlans({
        markupMode,
        markupPercent: pct,
        markupFixed: fixed,
        recalculateAllPrices,
        resyncVariationIds,
        hardSync: resyncVariationIds,
        force: resyncVariationIds,
      });
      if (res.success) {
        const count = res.plansCount || 0;
        setCachedProviderPlansCount(count);
        setLastSyncedAt(res.lastSyncedAt || new Date().toISOString());
        setLastSyncedCount(count);
        setLastSyncStatus('success');
        setLiveSyncedFlag(true);
        setInvalidKeyError(null);
        setSyncErrorBanner(null);
        if (res.hardSync) {
          setStalePlanAlertMsg(null);
        }
        if (Array.isArray(res.discoveredDataTypes)) {
          setDiscoveredDataTypes(res.discoveredDataTypes);
        }
        if (res.dataTypesByNetwork) {
          setDataTypesByNetwork(res.dataTypesByNetwork);
        }
        if (typeof res.sme2Found === 'boolean') {
          setSme2Found(res.sme2Found);
        }
        if (Array.isArray(res.probeResults)) {
          setLastProbeResults(res.probeResults);
        }
        await Promise.all([loadPlans(), loadPlusOneStatus()]);
        broadcastPlansUpdated();
        const staleMsg =
          res.deactivatedStaleCount && res.deactivatedStaleCount > 0
            ? ` • ${res.deactivatedStaleCount} stale plan(s) removed`
            : '';
        const rateLimitMsg = res.pbRateLimited
          ? ' • DB busy (updated local cache & ID whitelist)'
          : '';
        const retainedMsg =
          res.retainedTypeNotes && res.retainedTypeNotes.length > 0
            ? ` • ${res.retainedTypeNotes.join('; ')}`
            : '';
        showToast(
          `${res.hardSync ? 'Hard Sync' : 'Sync'} Complete: ${count} plans (${
            res.insertedCount || 0
          } added, ${res.updatedCount || 0} updated${
            res.deletedCount ? `, ${res.deletedCount} cleared` : ''
          })${staleMsg}${rateLimitMsg}${retainedMsg}`
        );
      } else {
        const rawMsg = res.message || 'Sync failed, showing last saved plans';
        const formattedErr = res.aborted
          ? rawMsg
          : res.keptOldPlans
          ? rawMsg.startsWith('Sync failed')
            ? rawMsg
            : `Sync failed, showing last saved plans (${rawMsg})`
          : rawMsg.startsWith('PlusOneData Error:')
          ? rawMsg
          : `PlusOneData Error: ${rawMsg}`;
        setLastSyncStatus(res.aborted ? 'aborted' : 'failed');
        if (res.invalidKey) {
          setInvalidKeyError('Invalid PlusOneData API Key - Check key and try again');
        }
        // NEVER clear pricingList when sync fails or aborts — keep showing last saved plans!
        setSyncErrorBanner(formattedErr);
        showToast(formattedErr);
      }
    } finally {
      setIsSyncingProviderPlans(false);
    }
  };

  const handleConfirmDeletePlan = async () => {
    if (!planToDelete || !canEdit) return;
    setIsDeletingPlan(true);
    try {
      const res = await adminDeleteDataPlan(planToDelete.id);
      if (res.success) {
        setPricingList((prev) => prev.filter((p) => p.id !== planToDelete.id));
        if (typeof res.plansCount === 'number') {
          setLastSyncedCount(res.plansCount);
          setCachedProviderPlansCount(res.plansCount);
        }
        broadcastPlansUpdated();
        showToast(`Deleted ${planToDelete.network} ${planToDelete.size} (${planToDelete.type})`);
        setPlanToDelete(null);
      } else {
        showToast(res.message || 'Failed to delete plan');
      }
    } finally {
      setIsDeletingPlan(false);
    }
  };

  const handleOpenLogsModal = async () => {
    if (onOpenApiLogs) {
      onOpenApiLogs();
      return;
    }
    setShowLogsModal(true);
    setIsLoadingLogs(true);
    try {
      const res = await adminFetchPlusOneLogs(120);
      setApiLogs(res.logs || []);
    } finally {
      setIsLoadingLogs(false);
    }
  };

  const handleCompareLiveIds = async () => {
    if (!canEdit) return;
    setIsComparingIds(true);
    try {
      const res = await adminComparePlusOneIds();
      if (!res.success) {
        showToast(res.message || 'Could not compare live variation IDs.');
        return;
      }
      setIdComparisons(res.comparisons || {});
      setIdCompareStats({
        checkedAt: res.checkedAt || new Date().toISOString(),
        matchedCount: res.matchedCount || 0,
        mismatchCount: res.mismatchCount || 0,
        missingCount: res.missingCount || 0,
      });
      showToast(
        `ID Check: ${res.matchedCount || 0} matched, ${res.mismatchCount || 0} mismatched, ${
          res.missingCount || 0
        } missing on PlusOneData`
      );
    } finally {
      setIsComparingIds(false);
    }
  };

  const handleFixMismatchedIds = async () => {
    if (!canEdit) return;
    setIsFixingIds(true);
    try {
      const res = await adminFixMismatchedIds();
      if (!res.success) {
        showToast(res.message || 'Failed to fix mismatched IDs.');
        return;
      }
      showToast(res.message || 'Mismatched IDs fixed.');
      await loadPlans();
      await handleCompareLiveIds();
      broadcastPlansUpdated();
    } finally {
      setIsFixingIds(false);
    }
  };

  const handleDeleteInvalidPlans = async () => {
    if (!canEdit) return;
    setIsDeletingInvalidPlans(true);
    try {
      const res = await adminDeleteInvalidPlans();
      if (!res.success) {
        showToast(res.message || 'Failed to delete invalid plans.');
        return;
      }
      showToast(res.message || `Deleted ${res.deletedCount || 0} invalid plan(s).`);
      setStalePlanAlertMsg(null);
      await Promise.all([loadPlans(), loadPlusOneStatus()]);
      broadcastPlansUpdated();
    } finally {
      setIsDeletingInvalidPlans(false);
    }
  };

  const handleToggleStrict24h = async () => {
    if (!canEdit) return;
    setIsTogglingStrict24h(true);
    try {
      const next = !strict24hOnly;
      const res = await adminSetStrict24hFilter(next);
      if (!res.success) {
        showToast(res.message || 'Failed to update strict 24h setting.');
        return;
      }
      setStrict24hOnly(Boolean(res.strict24hOnly));
      showToast(res.message || 'Updated strict 24h plan visibility.');
      broadcastPlansUpdated();
    } finally {
      setIsTogglingStrict24h(false);
    }
  };

  const handleRunTestBuy = async () => {
    if (!testBuyPlan || isRunningTestBuy) return;
    setIsRunningTestBuy(true);
    setTestBuyResult(null);
    try {
      const res = await adminTestBuyDataPlan({
        planId: testBuyPlan.id,
        phone: testBuyPhone.trim() || '08160832064',
        mode: testBuyMode,
      });
      setTestBuyResult(res);
      loadPlans();
      loadPlusOneStatus();
    } finally {
      setIsRunningTestBuy(false);
    }
  };

  // Fetch live PlusOneData balance & live synced plans every time Admin opens Pricing Management
  useEffect(() => {
    loadPlans();
    loadPlusOneStatus();

    const handleSync = () => {
      loadPlans();
    };
    window.addEventListener('naznet_pricing_updated', handleSync);
    window.addEventListener('naznet_data_plans_updated', handleSync);

    const unsubscribe = subscribeToPocketBaseDataPlans(() => {
      loadPlans();
    });

    return () => {
      window.removeEventListener('naznet_pricing_updated', handleSync);
      window.removeEventListener('naznet_data_plans_updated', handleSync);
      unsubscribe();
    };
  }, [loadPlans, loadPlusOneStatus]);

  const handleAutoCreateCollection = async () => {
    setIsProvisioning(true);
    try {
      const res = await pbEnsureDataPlansCollection({ forceCheck: true });
      if (res.ready) {
        setCollectionMissing(false);
        showToast(
          res.created
            ? 'Created data_plans collection in PocketBase'
            : 'PocketBase data_plans collection connected'
        );
        await loadPlans();
      } else if (res.needsAdminAuth) {
        setShowPbAdminModal(true);
      } else {
        setDbError(res.error || 'Could not create data_plans collection in PocketBase.');
      }
    } finally {
      setIsProvisioning(false);
    }
  };

  const handlePriceChange = (id: string, val: string) => {
    const num = val === '' ? 0 : Math.round(parseFloat(val) * 100) / 100;
    setEditedPrices((prev) => ({
      ...prev,
      [id]: isNaN(num) ? 0 : num,
    }));
  };

  const handleUpdate = async (item: PocketBaseDataPlan) => {
    if (!canEdit) {
      showToast('Permission Denied: Finance role has read-only access');
      return;
    }

    const currentEntered =
      editedPrices[item.id] !== undefined ? editedPrices[item.id] : item.sellingPrice;
    if (currentEntered <= 0) {
      showToast('Selling price must be greater than zero');
      return;
    }

    setUpdatingId(item.id);
    try {
      const cfgRes = await adminUpdatePlusOneConfig({
        planId: item.id,
        sellingPrice: currentEntered,
      });
      if (cfgRes.success) {
        if (cfgRes.config) setProviderConfig(cfgRes.config);
        const updatedPlan: PocketBaseDataPlan = {
          ...item,
          sellingPrice: currentEntered,
        };
        setPricingList((prev) =>
          sortDataPlans(prev.map((p) => (p.id === item.id ? updatedPlan : p)))
        );
        setEditedPrices((prev) => {
          const next = { ...prev };
          delete next[item.id];
          return next;
        });
        broadcastPlansUpdated();
        const profit = currentEntered - item.providerCost;
        showToast(
          `Selling price updated — Profit ₦${profit.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`
        );
      } else {
        showToast(cfgRes.message || 'Failed to update selling price');
      }
    } finally {
      setUpdatingId(null);
    }
  };

  const openEditModal = (item: PocketBaseDataPlan) => {
    setEditingPlan(item);
    setEditDisplayName(item.displayName || item.size || '');
    setEditValidity(item.validity || '30 Days');
    setEditSellingPrice(
      String(editedPrices[item.id] !== undefined ? editedPrices[item.id] : item.sellingPrice)
    );
    setEditIsActive(item.isActive);
    setEditFormError(null);
  };

  const handleSaveEditPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan || !canEdit) return;
    setEditFormError(null);

    const cleanDisplayName = editDisplayName.trim();
    if (!cleanDisplayName) {
      setEditFormError('Display Name cannot be empty.');
      return;
    }

    const parsedSell = Math.max(0, Math.round((Number(editSellingPrice) || 0) * 100) / 100);
    if (parsedSell <= 0) {
      setEditFormError('Selling Price must be greater than zero.');
      return;
    }
    if (!editValidity.trim()) {
      setEditFormError('Validity is required.');
      return;
    }

    setIsSavingEdit(true);
    try {
      const cfgRes = await adminUpdatePlusOneConfig({
        planId: editingPlan.id,
        displayName: cleanDisplayName,
        isCustomName: true,
        sellingPrice: parsedSell,
        validity: editValidity.trim(),
        isActive: editIsActive,
      });

      if (!cfgRes.success) {
        setEditFormError(cfgRes.message || 'Failed to save changes.');
        return;
      }

      if (cfgRes.config) setProviderConfig(cfgRes.config);

      const updatedPlan: PocketBaseDataPlan = {
        ...editingPlan,
        size: cleanDisplayName,
        displayName: cleanDisplayName,
        providerOriginalName: editingPlan.providerOriginalName || editingPlan.size,
        isCustomName: true,
        validity: editValidity.trim(),
        sellingPrice: parsedSell,
        isActive: editIsActive,
      };

      setPricingList((prev) =>
        sortDataPlans(prev.map((p) => (p.id === editingPlan.id ? updatedPlan : p)))
      );
      setEditedPrices((prev) => {
        const next = { ...prev };
        delete next[editingPlan.id];
        return next;
      });
      setEditingPlan(null);
      broadcastPlansUpdated();
      showToast(
        `Saved ${updatedPlan.network} "${cleanDisplayName}" (₦${updatedPlan.sellingPrice.toLocaleString()} • ${updatedPlan.validity}) — Protected from Sync`
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleToggleStatus = async (item: PocketBaseDataPlan) => {
    if (!canEdit) {
      showToast('Permission Denied: Finance role has read-only access');
      return;
    }
    setTogglingStatusId(item.id);
    try {
      const nextActive = !item.isActive;
      const cfgRes = await adminUpdatePlusOneConfig({
        planId: item.id,
        isActive: nextActive,
      });
      if (cfgRes.success) {
        if (cfgRes.config) setProviderConfig(cfgRes.config);
        const updatedPlan: PocketBaseDataPlan = { ...item, isActive: nextActive };
        setPricingList((prev) =>
          sortDataPlans(prev.map((p) => (p.id === item.id ? updatedPlan : p)))
        );
        broadcastPlansUpdated();
        const label = updatedPlan.displayName || updatedPlan.size;
        showToast(
          nextActive
            ? `${updatedPlan.network} ${label} unhidden (now visible in Buy Data)`
            : `${updatedPlan.network} ${label} hidden from Buy Data`
        );
      } else {
        showToast(cfgRes.message || 'Failed to update plan status');
      }
    } finally {
      setTogglingStatusId(null);
    }
  };

  const resolvedNewValidity = (() => {
    if (newValidityChoice !== 'Custom') return newValidityChoice;
    const raw = customValidityInput.trim();
    if (!raw) return '';
    if (/^\d+$/.test(raw)) {
      const n = parseInt(raw, 10);
      return `${n} ${n === 1 ? 'Day' : 'Days'}`;
    }
    return raw;
  })();

  const parsedNewProviderCost = Math.max(0, Number(newProviderCost) || 0);
  const parsedNewSellingPrice = Math.max(0, Number(newSellingPrice) || 0);
  const liveNewProfitMargin = parsedNewSellingPrice - parsedNewProviderCost;

  const resetAddForm = () => {
    setNewNetwork('MTN');
    setNewDataType('SME');
    setNewPlanSize('');
    setNewValidityChoice('30 Days');
    setCustomValidityInput('');
    setNewProviderCost('');
    setNewSellingPrice('');
    setNewIsActive(true);
    setAddFormError(null);
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) {
      showToast('Permission Denied: Finance role has read-only access');
      return;
    }
    setAddFormError(null);

    const cleanSize = newPlanSize.trim();
    if (!cleanSize) {
      setAddFormError('Please enter Plan Size / Data Amount (e.g. 3GB, 10GB, 500MB).');
      return;
    }
    if (!resolvedNewValidity) {
      setAddFormError('Please select or enter a valid plan validity.');
      return;
    }
    if (newProviderCost === '' || Number(newProviderCost) < 0) {
      setAddFormError('Please enter a valid Provider Cost (₦0 or higher).');
      return;
    }
    if (parsedNewSellingPrice <= 0) {
      setAddFormError('Selling Price must be greater than zero.');
      return;
    }

    setIsSavingNew(true);
    try {
      const res = await createDataPlanInPocketBase({
        network: newNetwork,
        type: newDataType,
        size: cleanSize,
        validity: resolvedNewValidity,
        providerCost: parsedNewProviderCost,
        sellingPrice: parsedNewSellingPrice,
        isActive: newIsActive,
      });

      if (!res.success || !res.plan) {
        if (res.collectionMissing) setCollectionMissing(true);
        setAddFormError(res.error || 'Could not save plan to PocketBase.');
        return;
      }

      setPricingList((prev) => sortDataPlans([...prev, res.plan!]));
      setShowAddModal(false);
      resetAddForm();
      showToast(
        `New Plan Added to PocketBase: ${res.plan.network} ${res.plan.size} ${res.plan.type} ₦${res.plan.sellingPrice.toLocaleString()}`
      );
    } finally {
      setIsSavingNew(false);
    }
  };

  const getNetworkBadge = (network: string) => {
    const net = network.toUpperCase();
    if (net.includes('MTN')) {
      return (
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-full bg-[#FFCC00] text-black font-black text-[9px] flex items-center justify-center shrink-0 border border-yellow-400">
            MTN
          </span>
          <span className="font-bold text-white">MTN Nigeria</span>
        </div>
      );
    }
    if (net.includes('AIRTEL')) {
      return (
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-full bg-[#ED1C24] text-white font-black text-[9px] flex items-center justify-center shrink-0 border border-red-500">
            AIR
          </span>
          <span className="font-bold text-white">Airtel</span>
        </div>
      );
    }
    if (net.includes('GLO')) {
      return (
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-full bg-[#23A849] text-white font-black text-[9px] flex items-center justify-center shrink-0 border border-emerald-500">
            GLO
          </span>
          <span className="font-bold text-white">Glo Mobile</span>
        </div>
      );
    }
    if (net.includes('9MOBILE')) {
      return (
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-full bg-[#006937] text-white font-black text-[9px] flex items-center justify-center shrink-0 border border-green-600">
            9M
          </span>
          <span className="font-bold text-white">9mobile</span>
        </div>
      );
    }
    return <span className="font-bold text-white">{network}</span>;
  };

  const getTypeBadge = (type: string) => {
    const label = String(type || 'SME').trim();
    const t = label.toLowerCase();
    if (t === 'sme') {
      return (
        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 inline-flex items-center gap-1 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
          <span>SME</span>
        </span>
      );
    }
    if (t === 'sme2') {
      return (
        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/40 inline-flex items-center gap-1 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400"></span>
          <span>SME2</span>
        </span>
      );
    }
    if (t === 'gifting') {
      return (
        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-300 border border-amber-500/30 inline-flex items-center gap-1 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
          <span>Gifting</span>
        </span>
      );
    }
    if (t === 'corporate') {
      return (
        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#AF2EBF]/20 text-purple-300 border border-[#AF2EBF]/50 inline-flex items-center gap-1 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-[#AF2EBF]"></span>
          <span>Corporate</span>
        </span>
      );
    }
    if (t === 'awoof') {
      return (
        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-pink-500/15 text-pink-300 border border-pink-500/40 inline-flex items-center gap-1 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-pink-400"></span>
          <span>Awoof</span>
        </span>
      );
    }
    if (t === 'cg' || t === 'cg lite') {
      return (
        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/40 inline-flex items-center gap-1 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-400"></span>
          <span>{label}</span>
        </span>
      );
    }
    return (
      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/30 inline-flex items-center gap-1 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-sky-400"></span>
        <span>{label}</span>
      </span>
    );
  };

  // Dynamic data types discovered from synced plans (NEVER hardcoded to 3 types)
  const { dynamicDataTypes, typeCountsMap, perNetworkBreakdown, effectiveSme2Found } = useMemo(() => {
    const counts = new Map<string, number>();
    const canonicalLabels = new Map<string, string>();
    const byNet: Record<string, Record<string, number>> = {
      MTN: {},
      Airtel: {},
      Glo: {},
      '9mobile': {},
    };

    for (const t of discoveredDataTypes) {
      const clean = String(t || '').trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!canonicalLabels.has(key)) canonicalLabels.set(key, clean);
      if (!counts.has(key)) counts.set(key, 0);
    }

    for (const item of pricingList) {
      const t = String(item.type || 'SME').trim() || 'SME';
      const key = t.toLowerCase();
      if (!canonicalLabels.has(key)) canonicalLabels.set(key, t);
      counts.set(key, (counts.get(key) || 0) + 1);

      const netKey = ['MTN', 'Airtel', 'Glo', '9mobile'].find(
        (n) => n.toLowerCase() === String(item.network || '').toLowerCase()
      ) || String(item.network || 'MTN');
      if (!byNet[netKey]) byNet[netKey] = {};
      const label = canonicalLabels.get(key) || t;
      byNet[netKey][label] = (byNet[netKey][label] || 0) + 1;
    }

    // Merge server-reported dataTypesByNetwork if pricingList is empty
    if (pricingList.length === 0 && dataTypesByNetwork) {
      for (const [net, map] of Object.entries(dataTypesByNetwork)) {
        if (!byNet[net]) byNet[net] = {};
        for (const [t, c] of Object.entries(map || {})) {
          byNet[net][t] = Number(c || 0);
        }
      }
    }

    const sortedTypes = sortDataTypesList(Array.from(canonicalLabels.values()));
    const hasSme2 =
      sme2Found ||
      pricingList.some(
        (p) =>
          String(p.type || '').trim().toLowerCase() === 'sme2' ||
          String(p.subtype || '').trim().toLowerCase() === 'sme2'
      );

    return {
      dynamicDataTypes: sortedTypes,
      typeCountsMap: counts,
      perNetworkBreakdown: byNet,
      effectiveSme2Found: hasSme2,
    };
  }, [pricingList, discoveredDataTypes, dataTypesByNetwork, sme2Found]);

  useEffect(() => {
    if (
      selectedDataType !== 'All' &&
      dynamicDataTypes.length > 0 &&
      !dynamicDataTypes.some((t) => t.toLowerCase() === selectedDataType.toLowerCase())
    ) {
      setSelectedDataType('All');
    }
  }, [dynamicDataTypes, selectedDataType]);

  const liveActiveCount = useMemo(
    () => pricingList.filter((item) => item.isActive).length,
    [pricingList]
  );
  const liveHiddenCount = pricingList.length - liveActiveCount;

  const filteredList = useMemo(() => {
    const matched = pricingList.filter((item) => {
      if (selectedNetwork !== 'All' && item.network.toLowerCase() !== selectedNetwork.toLowerCase()) {
        return false;
      }
      if (selectedDataType !== 'All' && (item.type || 'SME').toLowerCase() !== selectedDataType.toLowerCase()) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const qCompact = q.replace(/\s+/g, '');
        const displayLower = String(item.displayName || item.size || '').toLowerCase();
        const displayCompact = displayLower.replace(/\s+/g, '');
        const origLower = String(item.providerOriginalName || '').toLowerCase();
        const statusText = item.isActive ? 'active' : 'hidden';
        const planIdStr = String(
          item.providerPlanId || providerConfig?.planMappings?.[item.id]?.providerPlanId || ''
        ).toLowerCase();
        return (
          item.network.toLowerCase().includes(q) ||
          displayLower.includes(q) ||
          displayCompact.includes(qCompact) ||
          (origLower && origLower.includes(q)) ||
          (item.type && item.type.toLowerCase().includes(q)) ||
          (item.subtype && item.subtype.toLowerCase().includes(q)) ||
          (planIdStr && planIdStr.includes(q)) ||
          (item.validity && item.validity.toLowerCase().includes(q)) ||
          statusText === q ||
          (!item.isActive && q === 'inactive') ||
          String(item.sellingPrice).includes(q) ||
          String(item.providerCost).includes(q)
        );
      }
      return true;
    });
    return sortPricingLedgerPlans(matched);
  }, [pricingList, selectedNetwork, selectedDataType, searchQuery, providerConfig]);

  const providerSwitchTabs = (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-2 flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => setProviderTab('plusonedata')}
        className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-xl text-xs font-black transition inline-flex items-center justify-center gap-2 cursor-pointer border ${
          providerTab === 'plusonedata'
            ? 'bg-gradient-to-r from-[#AF2EBF] to-purple-700 text-white border-purple-400/50 shadow-lg shadow-purple-900/40'
            : 'bg-slate-950/60 text-slate-300 border-slate-800 hover:border-purple-500/40 hover:text-white'
        }`}
      >
        <Zap className="w-3.5 h-3.5" />
        <span>PlusOneData</span>
        <span className="px-1.5 py-0.5 rounded-md text-[9px] font-black bg-white/15 uppercase">
          Primary
        </span>
      </button>

      <button
        type="button"
        onClick={() => setProviderTab('maskawa')}
        className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-xl text-xs font-black transition inline-flex items-center justify-center gap-2 cursor-pointer border ${
          providerTab === 'maskawa'
            ? 'bg-gradient-to-r from-amber-600 to-orange-700 text-white border-amber-400/50 shadow-lg shadow-amber-900/40'
            : 'bg-slate-950/60 text-slate-300 border-slate-800 hover:border-amber-500/40 hover:text-white'
        }`}
      >
        <ShieldCheck className="w-3.5 h-3.5" />
        <span>Maskawa</span>
        <span className="px-1.5 py-0.5 rounded-md text-[9px] font-black bg-white/15 uppercase">
          Backup
        </span>
      </button>

      <button
        type="button"
        onClick={() => setProviderTab('all')}
        className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-xl text-xs font-black transition inline-flex items-center justify-center gap-2 cursor-pointer border ${
          providerTab === 'all'
            ? 'bg-gradient-to-r from-emerald-600 to-teal-700 text-white border-emerald-400/50 shadow-lg shadow-emerald-900/40'
            : 'bg-slate-950/60 text-slate-300 border-slate-800 hover:border-emerald-500/40 hover:text-white'
        }`}
      >
        <Layers className="w-3.5 h-3.5" />
        <span>All Providers</span>
      </button>
    </div>
  );

  if (providerTab === 'maskawa') {
    return (
      <div className="space-y-6 mt-6 animate-in fade-in duration-200">
        {providerSwitchTabs}
        <MaskawaPricingLedger canEdit={canEdit} showToast={showToast} />
      </div>
    );
  }

  return (
    <div className="space-y-6 mt-6 animate-in fade-in duration-200">
      {providerSwitchTabs}
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-[#180A2E] to-slate-900 border border-purple-900/40 rounded-3xl p-6 shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 w-64 h-64 bg-[#AF2EBF]/10 rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-[#AF2EBF]/20 border border-[#AF2EBF]/40 flex items-center justify-center text-[#AF2EBF]">
                <Tag className="w-4 h-4" />
              </div>
              <h2 className="text-xl font-black text-white tracking-tight">Pricing Management</h2>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#AF2EBF]/20 text-purple-300 border border-[#AF2EBF]/30">
                {dynamicDataTypes.length > 0 ? dynamicDataTypes.join(' • ') : 'SME • SME2 • Gifting • Corporate • Awoof • CG'}
              </span>
              {!collectionMissing && !isLoading && (
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>PocketBase Synced</span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
              Configure wholesale provider costs, consumer selling prices, validities, and new custom data bundles in PocketBase. Changes sync instantly to the mobile app.
            </p>
          </div>

          <div className="shrink-0 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                loadPlans();
                loadPlusOneStatus();
              }}
              disabled={isLoading || isLoadingBalance}
              className="px-3.5 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoading || isLoadingBalance ? 'animate-spin' : ''}`}
              />
              <span>Refresh Live Data</span>
            </button>
            {canEdit ? (
              <div className="flex items-center gap-2 bg-emerald-950/60 border border-emerald-500/40 px-3.5 py-2 rounded-2xl">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <div className="text-left">
                  <span className="text-[10px] uppercase font-bold text-emerald-400 block tracking-wider">
                    Access Level
                  </span>
                  <span className="text-xs font-semibold text-white">Editor (Super Admin / Manager)</span>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 bg-sky-950/60 border border-sky-500/40 px-3.5 py-2 rounded-2xl">
                <Eye className="w-4 h-4 text-sky-400" />
                <div className="text-left">
                  <span className="text-[10px] uppercase font-bold text-sky-400 block tracking-wider">
                    Access Level
                  </span>
                  <span className="text-xs font-semibold text-white">Read Only (Finance View)</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* PLUSONEDATA LIVE VTU PROVIDER CONTROL BAR */}
        <div className="mt-5 pt-4 border-t border-slate-800/80 grid grid-cols-1 lg:grid-cols-3 gap-3 relative z-10">
          {/* Card 1: PlusOneData Live Wallet Balance + Secure API Key Input */}
          <div className="bg-slate-950/75 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                  <Wallet className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400">
                      PlusOneData Balance
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                        invalidKeyError
                          ? 'bg-rose-500/20 text-rose-300'
                          : plusOneBalance?.configured || savedMaskedKey
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {invalidKeyError
                        ? 'INVALID KEY'
                        : savedMaskedKey
                        ? `KEY ${savedMaskedKey}`
                        : plusOneBalance?.configured
                        ? 'KEY SET'
                        : 'NO KEY'}
                    </span>
                  </div>
                  <p className="text-base font-mono font-black text-white truncate">
                    {isLoadingBalance
                      ? 'Fetching live...'
                      : plusOneBalance?.balance !== null && plusOneBalance?.balance !== undefined
                      ? `₦${plusOneBalance.balance.toLocaleString('en-NG', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}`
                      : invalidKeyError
                      ? 'Invalid API Key'
                      : plusOneBalance?.configured
                      ? 'Unavailable'
                      : 'Paste API Key below'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={loadPlusOneStatus}
                disabled={isLoadingBalance}
                title="Refresh PlusOneData Wallet Balance"
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition cursor-pointer shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingBalance ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {/* Secure Write-Only PLUSONE_API_KEY Input (saved encrypted on backend — NEVER shown again) */}
            {canEdit && (!savedMaskedKey || showKeyForm) ? (
              <form onSubmit={handleSaveApiKey} className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    autoComplete="off"
                    placeholder="Paste PLUSONE_API_KEY..."
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-[11px] font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#AF2EBF]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSavingKey || !apiKeyInput.trim()}
                  className="px-2.5 py-1.5 rounded-xl bg-[#AF2EBF] hover:bg-[#9625A4] text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {isSavingKey ? 'Saving...' : 'Save Key'}
                </button>
                {showKeyForm && savedMaskedKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowKeyForm(false);
                      setApiKeyInput('');
                    }}
                    className="p-1.5 rounded-xl bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </form>
            ) : (
              <div className="flex items-center justify-between gap-2 text-[10px] pt-0.5">
                <span className="text-slate-400 font-mono">
                  Saved securely ({savedMaskedKey || '****'})
                </span>
                {canEdit && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowKeyForm(true)}
                      className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold cursor-pointer"
                    >
                      Change Key
                    </button>
                    <button
                      type="button"
                      onClick={handleClearApiKey}
                      disabled={isSavingKey}
                      className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-rose-950/60 text-rose-300 border border-slate-800 font-bold cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Card 2: Auto-Markup Settings & Provider Switch */}
          <div className="bg-slate-950/75 border border-slate-800 rounded-2xl p-3.5 flex flex-col justify-between gap-2.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Percent className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Auto Selling Markup</span>
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => setMarkupMode('percent')}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                      markupMode === 'percent'
                        ? 'bg-[#AF2EBF]/25 text-purple-200 border-[#AF2EBF]/50'
                        : 'bg-slate-900 text-slate-400 border-slate-800'
                    }`}
                  >
                    % Markup
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => setMarkupMode('fixed')}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                      markupMode === 'fixed'
                        ? 'bg-[#AF2EBF]/25 text-purple-200 border-[#AF2EBF]/50'
                        : 'bg-slate-900 text-slate-400 border-slate-800'
                    }`}
                  >
                    +₦ Fixed
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-mono text-slate-400">
                    {markupMode === 'percent' ? '+' : '+₦'}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    disabled={!canEdit}
                    value={markupMode === 'percent' ? markupPercent : markupFixed}
                    onChange={(e) =>
                      markupMode === 'percent'
                        ? setMarkupPercent(e.target.value)
                        : setMarkupFixed(e.target.value)
                    }
                    className="w-full pl-7 pr-7 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                  />
                  {markupMode === 'percent' && (
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-mono text-slate-400">
                      %
                    </span>
                  )}
                </div>
                {canEdit && (
                  <button
                    type="button"
                    disabled={isApplyingMarkup}
                    onClick={() => handleApplyMarkup(true)}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-[#AF2EBF] text-slate-200 hover:text-white border border-slate-700 text-[10px] font-bold transition cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    {isApplyingMarkup ? 'Applying...' : 'Apply All'}
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
              <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                <Zap className="w-3 h-3 text-[#AF2EBF]" />
                <span>Provider</span>
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!canEdit || isSwitchingProvider}
                  onClick={() => handleSwitchProvider('plusonedata')}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 ${
                    (providerConfig?.activeProvider || 'plusonedata') === 'plusonedata'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                      : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                  }`}
                >
                  <ToggleRight className="w-3 h-3" />
                  <span>PlusOneData</span>
                </button>
                <button
                  type="button"
                  disabled={!canEdit || isSwitchingProvider}
                  onClick={() => handleSwitchProvider('manual')}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 ${
                    providerConfig?.activeProvider === 'manual'
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                      : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                  }`}
                >
                  <ToggleLeft className="w-3 h-3" />
                  <span>Manual</span>
                </button>
              </div>
            </div>
          </div>

          {/* Card 3: Live Sync Plans, Last Synced Timestamp & API Debug Logs */}
          <div className="bg-slate-950/75 border border-slate-800 rounded-2xl p-3.5 flex flex-col justify-between gap-2.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400">
                  PlusOneData Live Catalog
                </span>
                <span
                  className={`text-[10px] font-mono font-bold ${
                    cachedProviderPlansCount > 0 ? 'text-emerald-300' : 'text-amber-300'
                  }`}
                >
                  {cachedProviderPlansCount} live plans
                </span>
              </div>
              <p className="text-[11px] text-slate-300 font-medium leading-snug">
                {formatLastSyncedTimestamp(lastSyncedAt, lastSyncedCount)}
              </p>
              <p className="text-[10px] text-slate-400">
                {lastSyncStatus === 'failed' || lastSyncStatus === 'aborted'
                  ? 'Sync failed, showing last saved plans • Auto-sync every 6h'
                  : 'Safe Upsert Only (never deletes) • Auto-sync every 6h & on Admin login'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canEdit || isSyncingProviderPlans}
                onClick={() => handleSyncPlusOnePlans(false, false)}
                className="flex-1 px-2.5 py-2 rounded-xl bg-[#AF2EBF] hover:bg-[#9625A4] text-white text-[11px] font-black shadow-md shadow-purple-900/30 transition inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingProviderPlans ? 'animate-spin' : ''}`} />
                <span>{isSyncingProviderPlans ? 'Syncing...' : 'Sync Plans'}</span>
              </button>
              <button
                type="button"
                disabled={!canEdit || isSyncingProviderPlans}
                onClick={() => handleSyncPlusOnePlans(false, true)}
                title="Re-fetch all live plans, overwrite variation IDs, and disable removed plan IDs"
                className="px-2.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-black transition inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
              >
                <RefreshCw className={`w-3 h-3 ${isSyncingProviderPlans ? 'animate-spin' : ''}`} />
                <span>Re-Sync Variation IDs</span>
              </button>
              <button
                type="button"
                onClick={handleOpenLogsModal}
                className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-bold transition inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                <span>API Logs</span>
              </button>
              {onOpenDebug500Mb && (
                <button
                  type="button"
                  onClick={onOpenDebug500Mb}
                  className="px-2.5 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/60 text-rose-200 text-[11px] font-black transition inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Zap className="w-3.5 h-3.5 text-rose-400" />
                  <span>Debug 500MB</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* STALE PLAN ID ALERT */}
        {stalePlanAlertMsg && (
          <div className="mt-3 p-3 rounded-2xl bg-amber-950/80 border border-amber-500/60 text-amber-100 text-xs flex items-center justify-between gap-3 relative z-10">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="font-bold break-words">{stalePlanAlertMsg}</span>
            </div>
            <button
              type="button"
              disabled={!canEdit || isSyncingProviderPlans}
              onClick={() => handleSyncPlusOnePlans(false, true)}
              className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-bold cursor-pointer shrink-0 disabled:opacity-50"
            >
              Hard Sync Now
            </button>
          </div>
        )}

        {/* LOW PLUSONEDATA BALANCE ALERT */}
        {lowBalanceAlertMsg && (
          <div className="mt-3 p-3 rounded-2xl bg-rose-950/75 border border-rose-500/60 text-rose-100 text-xs flex items-center justify-between gap-3 relative z-10">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="font-bold break-words">{lowBalanceAlertMsg}</span>
            </div>
            <button
              type="button"
              onClick={loadPlusOneStatus}
              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold cursor-pointer shrink-0"
            >
              Recheck
            </button>
          </div>
        )}

        {/* VTU SERVICES LIVE / OFF CONTROL BAR (VTU ONLY — DOES NOT AFFECT PAYSTACK) */}
        <div className="mt-3 bg-slate-950/75 border border-slate-800 rounded-2xl p-3.5 relative z-10">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2">
              <Zap className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-[11px] uppercase font-black tracking-wider text-slate-200">
                PlusOneData VTU Live Services
              </span>
              <span className="text-[10px] text-slate-400">
                Toggle individual VTU services LIVE or OFF (Water Bill hidden)
              </span>
            </div>
            {vtuServices.updatedBy && (
              <span className="text-[10px] text-slate-500">
                Updated by {vtuServices.updatedBy}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {(
              [
                { key: 'data', label: 'Buy Data' },
                { key: 'airtime', label: 'Buy Airtime' },
                { key: 'electricity', label: 'Electricity' },
                { key: 'cable', label: 'Cable TV' },
                { key: 'exam', label: 'Exam PIN' },
              ] as const
            ).map((svc) => {
              const isLive = vtuServices[svc.key] !== false;
              const isBusy = togglingVtuKey === svc.key;
              return (
                <button
                  key={svc.key}
                  type="button"
                  disabled={!canEdit || isBusy}
                  onClick={() => handleToggleVtuService(svc.key, svc.label)}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition cursor-pointer disabled:opacity-60 ${
                    isLive
                      ? 'bg-emerald-950/40 border-emerald-500/40 hover:border-emerald-400'
                      : 'bg-slate-900/90 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="block text-[11px] font-bold text-white truncate">
                      {svc.label}
                    </span>
                    <span
                      className={`text-[9px] font-black uppercase tracking-wider ${
                        isLive ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {isBusy ? 'Saving...' : isLive ? 'LIVE' : 'OFF'}
                    </span>
                  </div>
                  {isLive ? (
                    <ToggleRight className="w-5 h-5 text-emerald-400 shrink-0" />
                  ) : (
                    <ToggleLeft className="w-5 h-5 text-slate-500 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* AIRTIME SETTINGS (PER-NETWORK DISCOUNT % + CUSTOMER DISPLAY TOGGLE) */}
        <div className="mt-3">
          <AirtimeSettingsCard canEdit={canEdit} showToast={showToast} />
        </div>

        {/* INVALID API KEY BANNER (never show test plans when key is invalid) */}
        {invalidKeyError && (
          <div className="mt-4 p-3.5 rounded-2xl bg-rose-950/70 border border-rose-500/50 text-rose-100 text-xs flex items-center justify-between gap-3 relative z-10">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="font-bold">{invalidKeyError}</span>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => setShowKeyForm(true)}
                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer shrink-0"
              >
                Update API Key
              </button>
            )}
          </div>
        )}

        {/* EXACT PLUSONEDATA SYNC ERROR BANNER */}
        {syncErrorBanner && !invalidKeyError && (
          <div className="mt-4 p-3.5 rounded-2xl bg-amber-950/70 border border-amber-500/50 text-amber-100 text-xs flex flex-wrap items-center justify-between gap-3 relative z-10">
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="font-bold break-words">{syncErrorBanner}</span>
            </div>
            <button
              type="button"
              onClick={handleOpenLogsModal}
              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold cursor-pointer shrink-0 inline-flex items-center gap-1.5"
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>View Raw Response in API Logs</span>
            </button>
          </div>
        )}

        {/* SME2 MISSING WARNING BANNER */}
        {liveSyncedFlag && pricingList.length > 0 && !effectiveSme2Found && !invalidKeyError && (
          <div className="mt-4 p-3.5 rounded-2xl bg-amber-950/60 border border-amber-500/45 text-amber-100 text-xs flex flex-wrap items-center justify-between gap-3 relative z-10">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold text-amber-200">
                  PlusOneData API did not return SME2 plans - SME2 may be website-only or needs different endpoint. Contact PlusOneData support for SME2 API endpoint.
                </p>
                {lastProbeResults.length > 0 && (
                  <p className="text-[11px] font-mono text-amber-300/80">
                    Endpoint probes checked:{' '}
                    {lastProbeResults
                      .map((pr) => `${pr.endpoint} (HTTP ${pr.status ?? 'ERR'}, +${pr.newPlansAdded} new)`)
                      .join(' • ')}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={handleOpenLogsModal}
              className="px-3 py-1.5 rounded-xl bg-amber-600/90 hover:bg-amber-500 text-white text-[11px] font-bold cursor-pointer shrink-0 inline-flex items-center gap-1.5"
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>Inspect API Logs</span>
            </button>
          </div>
        )}

        {/* DATA TYPES FOUND SUMMARY CARD (Per-network counts & missing visibility) */}
        {liveSyncedFlag && pricingList.length > 0 && (
          <div className="mt-4 p-4 rounded-2xl bg-slate-950/75 border border-slate-800 space-y-2.5 relative z-10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] uppercase font-black tracking-wider text-purple-300">
                  Data Types Found
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-800 text-slate-200 border border-slate-700">
                  {dynamicDataTypes.length} {dynamicDataTypes.length === 1 ? 'type' : 'types'} • {pricingList.length} total plans
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {dynamicDataTypes.map((dt) => {
                  const count = typeCountsMap.get(dt.toLowerCase()) || 0;
                  return (
                    <span
                      key={dt}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-900 border border-slate-700/80 text-slate-200"
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${getTypeDotColor(dt)}`} />
                      <span>{dt} ({count})</span>
                    </span>
                  );
                })}
                {!effectiveSme2Found && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-950/70 border border-amber-500/40 text-amber-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                    <span>SME2 (0)</span>
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
              {(['MTN', 'Airtel', 'Glo', '9mobile'] as const).map((net) => {
                const netMap = perNetworkBreakdown[net] || {};
                const totalNet = Object.values(netMap).reduce((sum, n) => sum + Number(n || 0), 0);
                const typesToShow = sortDataTypesList([
                  ...Object.keys(netMap),
                  ...dynamicDataTypes,
                  'SME2',
                ]);
                return (
                  <div
                    key={net}
                    className="px-3 py-2 rounded-xl bg-slate-900/80 border border-slate-800/90 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 text-slate-200">
                      <span className="font-black text-white">{net}:</span>
                      {typesToShow.map((t, idx) => {
                        const cnt = Number(netMap[t] || 0);
                        return (
                          <span
                            key={`${net}-${t}`}
                            className={`font-mono ${
                              cnt === 0 ? 'text-slate-500' : 'text-emerald-300 font-bold'
                            }`}
                          >
                            {t} ({cnt}){idx < typesToShow.length - 1 ? ',' : ''}
                          </span>
                        );
                      })}
                    </div>
                    <span className="font-mono font-bold text-purple-300 shrink-0">
                      Total {totalNet}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TWO FILTER ROWS */}
        <div className="mt-6 pt-5 border-t border-slate-800/80 space-y-3.5">
          {/* Row 1 - Network Filter + Search */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider w-20 shrink-0">
                Network:
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {['All', 'MTN', 'Airtel', 'Glo', '9mobile'].map((net) => (
                  <button
                    key={net}
                    onClick={() => setSelectedNetwork(net)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                      selectedNetwork === net
                        ? 'bg-[#AF2EBF] text-white shadow-md shadow-purple-900/30'
                        : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-700/60'
                    }`}
                  >
                    {net}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative w-full sm:w-80">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search size, Plan ID, subtype, validity..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-slate-800/90 border border-slate-700 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-[#AF2EBF]"
              />
            </div>
          </div>

          {/* Row 2 - Dynamic Data Type Filter (built from ALL types returned by PlusOneData) */}
          <div className="flex items-start sm:items-center gap-2">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider w-20 shrink-0 pt-1.5 sm:pt-0">
              Data Type:
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedDataType('All')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  selectedDataType === 'All'
                    ? 'bg-[#AF2EBF] text-white shadow-md shadow-purple-900/30'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-700/60'
                }`}
              >
                <span>All Types ({pricingList.length})</span>
              </button>
              {dynamicDataTypes.map((dt) => {
                const count = typeCountsMap.get(dt.toLowerCase()) || 0;
                const isActive = selectedDataType.toLowerCase() === dt.toLowerCase();
                return (
                  <button
                    key={dt}
                    type="button"
                    onClick={() => setSelectedDataType(dt)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      isActive
                        ? 'bg-[#AF2EBF] text-white shadow-md shadow-purple-900/30'
                        : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-700/60'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${getTypeDotColor(dt)}`} />
                    <span>
                      {dt} ({count})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* PocketBase Collection Missing Notice (PocketBase ONLY — zero SQL) */}
      {collectionMissing && (
        <div className="p-4 bg-amber-950/40 border border-amber-700/60 text-amber-100 rounded-3xl text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Database className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              PocketBase collection <code className="font-mono text-white">data_plans</code> is not initialized yet. Create it automatically in PocketBase or import <code className="font-mono text-white">pocketbase-collections.json</code>.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleAutoCreateCollection}
              disabled={isProvisioning}
              className="px-3.5 py-2 bg-[#AF2EBF] hover:bg-[#9625A4] text-white rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {isProvisioning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Database className="w-3.5 h-3.5" />
              )}
              <span>Auto-Create Collection in PocketBase</span>
            </button>
            <button
              type="button"
              onClick={() => loadPlans()}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reload</span>
            </button>
          </div>
        </div>
      )}

      {dbError && !collectionMissing && (
        <div className="p-3.5 bg-amber-950/50 border border-amber-800/60 text-amber-200 rounded-2xl text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Notice: {dbError}</span>
          </div>
          <button
            type="button"
            onClick={() => loadPlans()}
            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-[11px] font-bold shrink-0 cursor-pointer"
          >
            Reload
          </button>
        </div>
      )}

      {/* Pricing Table Card */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="w-4 h-4 text-[#AF2EBF]" />
            <h3 className="text-sm font-bold text-white">
              Live PlusOneData Pricing Ledger ({filteredList.length} Plans)
            </h3>
            <span
              className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-800 text-slate-200 border border-slate-700"
              title="Live catalog active vs hidden plan count"
            >
              <span className="text-emerald-300">{liveActiveCount} Active</span>
              <span className="text-slate-500"> / </span>
              <span className="text-slate-400">{liveHiddenCount} Hidden</span>
            </span>
            {providerTab === 'all' && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#AF2EBF]/25 text-purple-200 border border-[#AF2EBF]/40 uppercase">
                PlusOneData
              </span>
            )}
            {liveSyncedFlag && pricingList.length > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                LIVE SYNCED
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs text-slate-400">
              Showing {selectedNetwork === 'All' ? 'All Networks' : selectedNetwork} •{' '}
              {selectedDataType === 'All' ? 'All Types' : selectedDataType}
            </span>
            {canEdit && (
              <>
                <button
                  type="button"
                  disabled={isComparingIds}
                  onClick={handleCompareLiveIds}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Search className={`w-3.5 h-3.5 ${isComparingIds ? 'animate-pulse text-amber-400' : 'text-sky-400'}`} />
                  <span>{isComparingIds ? 'Checking...' : 'Check Live IDs'}</span>
                </button>
                <button
                  type="button"
                  disabled={isFixingIds}
                  onClick={handleFixMismatchedIds}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isFixingIds ? 'animate-spin' : ''}`} />
                  <span>{isFixingIds ? 'Fixing IDs...' : 'Fix Mismatched IDs'}</span>
                </button>
                <button
                  type="button"
                  disabled={isDeletingInvalidPlans}
                  onClick={handleDeleteInvalidPlans}
                  title="Delete plan #224 and all plans that returned invalid in the last 24 hours"
                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Trash2 className={`w-3.5 h-3.5 ${isDeletingInvalidPlans ? 'animate-spin' : ''}`} />
                  <span>{isDeletingInvalidPlans ? 'Deleting...' : 'Delete Invalid Plans'}</span>
                </button>
                <button
                  type="button"
                  disabled={isTogglingStrict24h}
                  onClick={handleToggleStrict24h}
                  title="When ON, Buy Data hides plans without a successful delivery in the last 24 hours"
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                    strict24hOnly
                      ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/50'
                      : 'bg-slate-800 text-slate-300 border-slate-700 hover:text-white'
                  }`}
                >
                  <span>{strict24hOnly ? '24h Verified Only: ON' : '24h Verified Only: OFF'}</span>
                </button>
                <button
                  type="button"
                  disabled={isSyncingProviderPlans}
                  onClick={() => handleSyncPlusOnePlans(false)}
                  className="px-3 py-1.5 rounded-xl bg-[#AF2EBF] hover:bg-[#9625A4] text-white text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingProviderPlans ? 'animate-spin' : ''}`} />
                  <span>{isSyncingProviderPlans ? 'Syncing...' : 'Sync Live Plans'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {idCompareStats && (
          <div className="mb-3 px-3.5 py-2 rounded-2xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3 font-mono font-bold">
              <span className="text-emerald-400">Matched: {idCompareStats.matchedCount}</span>
              <span className={idCompareStats.mismatchCount > 0 ? 'text-rose-400' : 'text-slate-400'}>
                Mismatched: {idCompareStats.mismatchCount}
              </span>
              <span className={idCompareStats.missingCount > 0 ? 'text-amber-400' : 'text-slate-400'}>
                Missing Live: {idCompareStats.missingCount}
              </span>
            </div>
            <span className="text-[10px] text-slate-500">
              Checked {new Date(idCompareStats.checkedAt).toLocaleTimeString()}
            </span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/60 text-slate-400 uppercase text-[10px] tracking-wider">
              <tr>
                <th className="py-3 px-3 rounded-l-xl">Network</th>
                <th className="py-3 px-3">Local Plan ID</th>
                <th className="py-3 px-3">Provider Plan ID</th>
                <th className="py-3 px-3">Plan</th>
                <th className="py-3 px-3">Type</th>
                <th className="py-3 px-3">Subtype</th>
                <th className="py-3 px-3">Validity</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3">Provider Cost</th>
                <th className="py-3 px-3">Selling Price</th>
                <th className="py-3 px-3">Profit Margin</th>
                <th className="py-3 px-3 rounded-r-xl text-right">ACTIONS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {isLoading && pricingList.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-slate-400">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#AF2EBF]" />
                      Loading live PlusOneData plans...
                    </span>
                  </td>
                </tr>
              ) : invalidKeyError && pricingList.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center space-y-2.5">
                    <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-rose-950/60 border border-rose-700/60 text-rose-200 font-bold text-xs">
                      <AlertTriangle className="w-4 h-4 text-rose-400" />
                      <span>{invalidKeyError}</span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Test plans are disabled. Save a valid PlusOneData API Key above and click Sync Plans.
                    </p>
                  </td>
                </tr>
              ) : pricingList.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center space-y-3">
                    <p className="text-slate-200 font-bold text-sm">
                      No live PlusOneData plans synced yet
                    </p>
                    <p className="text-slate-400 text-xs max-w-md mx-auto">
                      All hardcoded test plans have been removed. Paste your PlusOneData API Key in the card above and click{' '}
                      <span className="text-purple-300 font-bold">Sync Plans</span> to load real live data bundles and costs.
                    </p>
                    {canEdit && (
                      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() => handleSyncPlusOnePlans(false)}
                          disabled={isSyncingProviderPlans}
                          className="px-4 py-2 rounded-xl bg-[#AF2EBF] hover:bg-[#9625A4] text-white text-xs font-black inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${isSyncingProviderPlans ? 'animate-spin' : ''}`}
                          />
                          <span>{isSyncingProviderPlans ? 'Syncing Live Plans...' : 'Sync Live PlusOneData Plans'}</span>
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : filteredList.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-slate-500">
                    No pricing plans found matching current filters.
                  </td>
                </tr>
              ) : (
                filteredList.map((item) => {
                  const currentVal =
                    editedPrices[item.id] !== undefined ? editedPrices[item.id] : item.sellingPrice;
                  const dynamicProfit = currentVal - item.providerCost;
                  const isModified =
                    editedPrices[item.id] !== undefined && editedPrices[item.id] !== item.sellingPrice;
                  const resolvedPlanId =
                    item.providerPlanId || providerConfig?.planMappings?.[item.id]?.providerPlanId || '';
                  const resolvedSubtype =
                    item.subtype ||
                    providerConfig?.planMappings?.[item.id]?.subtype ||
                    item.type ||
                    'SME';

                  const shownDisplayName = item.displayName || item.size;
                  const origName = item.providerOriginalName || item.size;
                  const showOrigHint =
                    Boolean(origName) &&
                    origName.trim().toLowerCase() !== shownDisplayName.trim().toLowerCase();

                  const idCmp = idComparisons[item.id];
                  const isIdMismatch = idCmp?.status === 'mismatch' || idCmp?.status === 'missing_live';
                  return (
                    <tr
                      key={item.id}
                      className={`transition ${
                        isIdMismatch
                          ? 'bg-rose-950/35 hover:bg-rose-950/55 border-l-2 border-l-rose-500'
                          : !item.isActive
                          ? 'bg-slate-900/50 text-slate-400 opacity-75 hover:opacity-95'
                          : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-3.5 px-3">{getNetworkBadge(item.network)}</td>

                      <td className="py-3.5 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-lg border text-[11px] font-mono font-bold whitespace-nowrap ${
                            isIdMismatch
                              ? 'bg-rose-500/20 border-rose-500 text-rose-200'
                              : 'bg-purple-500/15 border-purple-500/30 text-purple-200'
                          }`}
                        >
                          {resolvedPlanId ? `#${resolvedPlanId}` : '—'}
                        </span>
                      </td>

                      <td className="py-3.5 px-3">
                        {!idCmp ? (
                          <span className="text-[10px] text-slate-500 italic">Click Check Live IDs</span>
                        ) : idCmp.status === 'matched' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-[11px] font-mono font-bold text-emerald-300 whitespace-nowrap">
                            #{idCmp.plusOneVariationId} ✓
                          </span>
                        ) : idCmp.status === 'mismatch' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-500/25 border border-rose-500 text-[11px] font-mono font-black text-rose-200 whitespace-nowrap">
                            #{idCmp.plusOneVariationId} MISMATCH
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-950 border border-rose-500 text-[10px] font-black text-rose-300 whitespace-nowrap">
                            MISSING ON LIVE
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <div className="flex flex-col">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`font-mono font-bold text-sm ${
                                !item.isActive ? 'text-slate-400 line-through' : 'text-white'
                              }`}
                            >
                              {shownDisplayName}
                            </span>
                            {item.isCustomName && (
                              <span
                                title="Custom Display Name — preserved during Sync"
                                className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30"
                              >
                                Custom
                              </span>
                            )}
                          </div>
                          {showOrigHint && (
                            <span className="text-[10px] font-mono text-slate-500">
                              Orig: {origName}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-3">{getTypeBadge(item.type || 'SME')}</td>

                      <td className="py-3.5 px-3">
                        <span className="text-[11px] font-mono font-semibold text-slate-300 whitespace-nowrap">
                          {resolvedSubtype}
                        </span>
                      </td>

                      <td className="py-3.5 px-3">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-200 border border-slate-700 whitespace-nowrap">
                          <Clock className="w-3 h-3 text-purple-300" />
                          <span>{item.validity || '30 Days'}</span>
                        </span>
                      </td>

                      <td className="py-3.5 px-3">
                        {item.autoDisabled ? (
                          <span
                            title={item.lastFailureError || 'Disabled automatically due to invalid plan ID errors'}
                            className="inline-block px-2.5 py-1 rounded-full text-[10px] font-black border bg-rose-500/20 text-rose-200 border-rose-500/60 whitespace-nowrap"
                          >
                            {item.autoDisabledReason || 'Disabled - Invalid ID'}
                          </span>
                        ) : (
                          <div className="flex flex-col gap-0.5 items-start">
                            <span
                              className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                                item.isActive
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                                  : 'bg-slate-800 text-slate-400 border-slate-700'
                              }`}
                            >
                              {item.isActive ? 'Active' : 'Hidden'}
                            </span>
                            {item.succeededIn24h && (
                              <span className="text-[9px] font-bold text-emerald-400">
                                Verified 24h ✓
                              </span>
                            )}
                            {Boolean(item.consecutiveInvalidFailures && item.consecutiveInvalidFailures > 0) && (
                              <span className="text-[9px] font-bold text-rose-400">
                                {item.consecutiveInvalidFailures}/3 invalid fails
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-3 font-mono font-semibold text-slate-400">
                        ₦{item.providerCost.toLocaleString('en-NG', { maximumFractionDigits: 2 })}
                      </td>

                      <td className="py-3.5 px-3">
                        {canEdit ? (
                          <div className="relative inline-flex items-center">
                            <span className="absolute left-2.5 text-slate-400 font-mono text-xs">₦</span>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={currentVal}
                              onChange={(e) => handlePriceChange(item.id, e.target.value)}
                              className={`w-28 pl-6 pr-2.5 py-1.5 rounded-xl font-mono font-bold text-xs bg-slate-800 text-white focus:outline-none transition ${
                                isModified
                                  ? 'border border-[#AF2EBF] bg-purple-950/30 ring-1 ring-[#AF2EBF]'
                                  : 'border border-slate-700 hover:border-slate-600'
                              }`}
                            />
                          </div>
                        ) : (
                          <span className="font-mono font-bold text-white text-xs">
                            ₦{item.sellingPrice.toLocaleString('en-NG', { maximumFractionDigits: 2 })}
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-mono font-bold ${
                            dynamicProfit >= 0
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                              : 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                          }`}
                        >
                          {dynamicProfit >= 0
                            ? `+₦${dynamicProfit.toLocaleString()}`
                            : `-₦${Math.abs(dynamicProfit).toLocaleString()}`}
                        </span>
                      </td>

                      <td className="py-3.5 px-3 text-right whitespace-nowrap">
                        {canEdit ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {isModified && (
                              <button
                                type="button"
                                onClick={() => handleUpdate(item)}
                                disabled={updatingId === item.id}
                                className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-[#AF2EBF] hover:bg-[#9625A4] text-white transition inline-flex items-center gap-1 shadow-sm cursor-pointer disabled:opacity-60"
                              >
                                <RefreshCw
                                  className={`w-3 h-3 ${updatingId === item.id ? 'animate-spin' : ''}`}
                                />
                                <span>Save</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setTestBuyPlan(item);
                                setTestBuyPhone('08160832064');
                                setTestBuyMode('smallest');
                                setTestBuyResult(null);
                              }}
                              title="Send a live test purchase and inspect the raw PlusOneData response"
                              className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500 text-amber-200 hover:text-slate-950 border border-amber-500/50 text-[11px] font-black transition inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Zap className="w-3 h-3" />
                              <span>Test Buy</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              title="Edit Display Name, Selling Price, and Validity"
                              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-[#AF2EBF] text-slate-200 hover:text-white border border-slate-700 hover:border-[#AF2EBF] text-[11px] font-bold transition inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit2 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              disabled={togglingStatusId === item.id}
                              onClick={() => handleToggleStatus(item)}
                              title={
                                item.isActive
                                  ? 'Hide this plan from Buy Data without deleting'
                                  : 'Unhide this plan to show in Buy Data'
                              }
                              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 ${
                                item.isActive
                                  ? 'bg-slate-800 hover:bg-amber-950/70 text-slate-300 hover:text-amber-200 border-slate-700 hover:border-amber-600/60'
                                  : 'bg-emerald-950/60 hover:bg-emerald-700 text-emerald-300 hover:text-white border-emerald-600/50'
                              }`}
                            >
                              {item.isActive ? (
                                <>
                                  <EyeOff className="w-3 h-3" />
                                  <span>{togglingStatusId === item.id ? '...' : 'Hide'}</span>
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3 h-3" />
                                  <span>{togglingStatusId === item.id ? '...' : 'Unhide'}</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPlanToDelete(item)}
                              title="Manually delete this plan from database"
                              className="p-1.5 rounded-xl bg-slate-900 hover:bg-rose-950/80 text-slate-400 hover:text-rose-300 border border-slate-700/80 hover:border-rose-600/60 transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500 italic">View Only</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add New Data Plan Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-700/80 rounded-3xl p-6 shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-[#AF2EBF]/20 border border-[#AF2EBF]/40 flex items-center justify-center text-[#AF2EBF]">
                  <Plus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">Add New Data Plan</h3>
                  <p className="text-[11px] text-slate-400">
                    Saves directly to PocketBase and syncs live to Buy Data
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {addFormError && (
              <div className="p-3 bg-rose-950/60 border border-rose-800/70 rounded-2xl text-xs text-rose-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{addFormError}</span>
              </div>
            )}

            <form onSubmit={handleCreatePlan} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Network
                  </label>
                  <select
                    value={newNetwork}
                    onChange={(e) => setNewNetwork(e.target.value as any)}
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                  >
                    <option value="MTN">MTN</option>
                    <option value="Airtel">Airtel</option>
                    <option value="Glo">Glo</option>
                    <option value="9mobile">9mobile</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Data Type
                  </label>
                  <input
                    type="text"
                    list="naznet-add-data-types"
                    value={newDataType}
                    onChange={(e) => setNewDataType(e.target.value)}
                    placeholder="SME, SME2, Gifting, Corporate, Awoof, CG"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                  />
                  <datalist id="naznet-add-data-types">
                    {sortDataTypesList(['SME', 'SME2', 'Gifting', 'Corporate', 'Awoof', 'CG', ...dynamicDataTypes]).map(
                      (t) => (
                        <option key={t} value={t} />
                      )
                    )}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Plan Size / Data Amount
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 3GB, 10GB, 40GB, 75GB"
                    value={newPlanSize}
                    onChange={(e) => setNewPlanSize(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Validity
                  </label>
                  <select
                    value={newValidityChoice}
                    onChange={(e) => setNewValidityChoice(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                  >
                    {VALIDITY_PRESETS.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                    <option value="Custom">Custom (Enter days)</option>
                  </select>
                </div>
              </div>

              {newValidityChoice === 'Custom' && (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Custom Validity (days or label, e.g. 5 or 1-2 Days)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 5 or 1-2 Days or 45 Days"
                    value={customValidityInput}
                    onChange={(e) => setCustomValidityInput(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Provider Cost / Buy Price (₦)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="e.g. 253.50"
                    value={newProviderCost}
                    onChange={(e) => setNewProviderCost(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Selling Price (₦)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    placeholder="e.g. 350"
                    value={newSellingPrice}
                    onChange={(e) => setNewSellingPrice(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                  />
                </div>
              </div>

              {/* Live Profit Margin + Status Toggle */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800">
                <div>
                  <span className="block text-[10px] uppercase font-bold tracking-wider text-slate-400">
                    Profit Margin (Auto-Calculated)
                  </span>
                  <span
                    className={`text-sm font-mono font-black ${
                      liveNewProfitMargin >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {liveNewProfitMargin >= 0
                      ? `+₦${liveNewProfitMargin.toLocaleString()}`
                      : `-₦${Math.abs(liveNewProfitMargin).toLocaleString()}`}
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-bold text-slate-300">Status:</span>
                  <button
                    type="button"
                    onClick={() => setNewIsActive((v) => !v)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      newIsActive
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                  >
                    {newIsActive ? 'Active (Visible)' : 'Inactive (Hidden)'}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingNew}
                  className="px-5 py-2.5 rounded-xl bg-[#AF2EBF] hover:bg-[#9625A4] text-white text-xs font-black shadow-lg shadow-purple-900/40 transition inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {isSavingNew ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving to PocketBase...</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" />
                      <span>Save Plan to PocketBase</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Plan Display Name & Pricing Modal */}
      {editingPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700/80 rounded-3xl p-6 shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-base font-black text-white">
                  Edit Plan Display Name & Pricing
                </h3>
                <p className="text-[11px] text-slate-400">
                  {editingPlan.network} • {editingPlan.type} — Custom display name survives Sync
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editFormError && (
              <div className="p-3 bg-rose-950/60 border border-rose-800/70 rounded-2xl text-xs text-rose-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{editFormError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEditPlan} className="space-y-4">
              {/* Read-only Reference Fields: Plan ID & Provider Original Name */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Plan ID (Read-Only)
                  </label>
                  <div className="w-full px-3 py-2.5 bg-slate-950/70 border border-slate-800 rounded-xl text-xs font-mono font-bold text-purple-300 select-all">
                    {editingPlan.providerPlanId ? `#${editingPlan.providerPlanId}` : `#${editingPlan.id}`}
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Provider Original Name
                  </label>
                  <div className="w-full px-3 py-2.5 bg-slate-950/70 border border-slate-800 rounded-xl text-xs font-mono font-semibold text-slate-400 truncate">
                    &ldquo;{editingPlan.providerOriginalName || editingPlan.size}&rdquo;
                  </div>
                </div>
              </div>

              {/* Editable Display Name */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-purple-300 mb-1.5">
                  Display Name (Editable)
                </label>
                <input
                  type="text"
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  placeholder="e.g. 20GB, 500MB, 10GB"
                  required
                  autoFocus
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-[#AF2EBF]/60 rounded-xl text-sm font-mono font-black text-white focus:outline-none focus:border-[#AF2EBF] focus:ring-1 focus:ring-[#AF2EBF]"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Shown in Buy Data &amp; Admin Ledger. Protected from being overwritten on Sync.
                </p>
              </div>

              {/* Provider Cost (Read-Only) & Selling Price (Editable) */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    Provider Cost (Read-Only)
                  </label>
                  <div className="w-full px-3 py-2.5 bg-slate-950/70 border border-slate-800 rounded-xl text-xs font-mono font-bold text-slate-400">
                    ₦{editingPlan.providerCost.toLocaleString('en-NG', { maximumFractionDigits: 2 })}
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                    Selling Price (₦)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={editSellingPrice}
                    onChange={(e) => setEditSellingPrice(e.target.value)}
                    required
                    className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                  />
                </div>
              </div>

              {/* Editable Validity Dropdown */}
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
                  Validity
                </label>
                <select
                  value={editValidity}
                  onChange={(e) => setEditValidity(e.target.value)}
                  className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                >
                  {Array.from(
                    new Set([
                      '1 Day',
                      '2 Days',
                      '7 Days',
                      '14 Days',
                      '30 Days',
                      ...(editValidity &&
                      !['1 Day', '2 Days', '7 Days', '14 Days', '30 Days'].includes(editValidity)
                        ? [editValidity]
                        : []),
                    ])
                  ).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingPlan(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-5 py-2.5 rounded-xl bg-[#AF2EBF] hover:bg-[#9625A4] text-white text-xs font-black shadow-lg shadow-purple-900/40 transition inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {isSavingEdit ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Changes</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PlusOneData API Debug Logs Modal */}
      {showLogsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-3xl max-h-[85vh] bg-slate-900 border border-slate-700/80 rounded-3xl p-6 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <Terminal className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">PlusOneData API Debug Logs</h3>
                  <p className="text-[11px] text-slate-400">
                    All outbound requests, responses, references & timestamps (API keys always redacted)
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenLogsModal}
                  disabled={isLoadingLogs}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingLogs ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowLogsModal(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {isLoadingLogs ? (
                <div className="py-12 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#AF2EBF]" />
                  <span>Loading PlusOneData API call logs...</span>
                </div>
              ) : apiLogs.length === 0 ? (
                <div className="py-12 text-center text-slate-500 text-xs">
                  No PlusOneData API calls logged yet. Click Refresh Balance or Sync Plans to test connectivity.
                </div>
              ) : (
                apiLogs.map((log) => {
                  const isRawExpanded = Boolean(expandedRawLogIds[log.id]);
                  const rawDisplayText =
                    log.rawResponse ||
                    (typeof log.response === 'string'
                      ? log.response
                      : JSON.stringify(log.response, null, 2));
                  return (
                    <div
                      key={log.id}
                      className="p-3.5 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span
                            className={`px-2 py-0.5 rounded-md font-mono font-bold text-[10px] ${
                              log.ok
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                            }`}
                          >
                            HTTP {log.responseStatus ?? 'ERR'}
                          </span>
                          <span className="font-mono font-bold text-purple-300 break-all">
                            {log.method} {log.fullUrl || log.endpoint}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-semibold uppercase">
                            {log.action}
                          </span>
                          {log.plansCount !== undefined && (
                            <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono font-bold">
                              {log.plansCount} plans
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRawLogIds((prev) => ({
                                ...prev,
                                [log.id]: !prev[log.id],
                              }))
                            }
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition cursor-pointer ${
                              isRawExpanded
                                ? 'bg-purple-600 text-white'
                                : 'bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30'
                            }`}
                          >
                            <Eye className="w-3 h-3" />
                            <span>{isRawExpanded ? 'Hide Raw Response' : 'View Raw Response'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="text-[10px] font-mono text-slate-400">
                        Ref: {log.reference} • {log.durationMs}ms •{' '}
                        {new Date(log.timestamp).toLocaleString()}
                      </div>

                      {typeof log.response?.foundDataTypes === 'string' && (
                        <div className="text-[11px] font-mono font-bold text-cyan-200 bg-cyan-950/50 border border-cyan-500/35 rounded-xl px-2.5 py-1.5">
                          {log.response.foundDataTypes}
                        </div>
                      )}

                      {typeof log.response?.oldCount === 'number' && (
                        <div className="text-[11px] font-mono text-purple-200 bg-purple-950/40 border border-purple-500/30 rounded-xl px-2.5 py-1.5 space-y-0.5">
                          <div>
                            Sync Audit: Old {log.response.oldCount} → New {log.response.newCount ?? log.plansCount ?? 0}
                            {typeof log.response.insertedCount === 'number'
                              ? ` (+${log.response.insertedCount} inserted, ${log.response.updatedCount ?? 0} updated, 0 deleted)`
                              : ''}
                          </div>
                          {Array.isArray(log.response.retainedTypeNotes) &&
                            log.response.retainedTypeNotes.length > 0 && (
                              <div className="text-amber-300">
                                {log.response.retainedTypeNotes.join(' • ')}
                              </div>
                            )}
                          {Array.isArray(log.response.failedTypes) &&
                            log.response.failedTypes.length > 0 && (
                              <div className="text-amber-300">
                                Failed/Partial Types: {log.response.failedTypes.join(', ')}
                              </div>
                            )}
                          {Array.isArray(log.response.autoFixedNames) &&
                            log.response.autoFixedNames.length > 0 && (
                              <div className="text-emerald-300">
                                {log.response.autoFixedNames.join(' • ')}
                              </div>
                            )}
                        </div>
                      )}

                      {log.error && (
                        <div className="text-[11px] font-semibold text-rose-300 bg-rose-950/40 border border-rose-900/50 rounded-xl px-2.5 py-1.5 break-words">
                          {log.error}
                        </div>
                      )}

                      {isRawExpanded && (
                        <div className="bg-black/80 border border-emerald-500/40 rounded-xl p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] uppercase font-black text-emerald-400 tracking-wider">
                              Raw PlusOneData Response (first 2000 chars) • Status {log.responseStatus ?? 'ERR'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                try {
                                  navigator.clipboard?.writeText(rawDisplayText || '');
                                  showToast('Raw response copied');
                                } catch {
                                  showToast('Could not copy response');
                                }
                              }}
                              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-slate-200 cursor-pointer"
                            >
                              Copy Raw
                            </button>
                          </div>
                          <div className="text-[10px] font-mono text-purple-300 break-all">
                            URL: {log.fullUrl || log.endpoint}
                          </div>
                          <pre className="text-[11px] font-mono text-emerald-200 whitespace-pre-wrap break-all max-h-72 overflow-y-auto bg-slate-950/90 p-2.5 rounded-lg border border-slate-800">
                            {rawDisplayText || '(empty response body)'}
                          </pre>
                        </div>
                      )}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {log.request && (
                          <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-2">
                            <span className="block text-[9px] uppercase font-bold text-slate-500 mb-1">
                              Request Payload
                            </span>
                            <pre className="text-[10px] font-mono text-slate-300 whitespace-pre-wrap break-all max-h-32 overflow-y-auto">
                              {JSON.stringify(log.request, null, 2)}
                            </pre>
                          </div>
                        )}
                        <div
                          className={`bg-slate-900/90 border border-slate-800 rounded-xl p-2 ${
                            log.request ? '' : 'md:col-span-2'
                          }`}
                        >
                          <span className="block text-[9px] uppercase font-bold text-slate-500 mb-1">
                            Parsed Summary
                          </span>
                          <pre className="text-[10px] font-mono text-slate-300 whitespace-pre-wrap break-all max-h-32 overflow-y-auto">
                            {typeof log.response === 'string'
                              ? log.response
                              : JSON.stringify(log.response, null, 2)}
                          </pre>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Manual Admin Delete Plan Confirmation Modal (Sync NEVER deletes automatically) */}
      {planToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-slate-900 border border-rose-700/60 rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">Delete Data Plan?</h3>
                  <p className="text-[11px] text-slate-400">
                    Plans are only deleted when you manually confirm here.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPlanToDelete(null)}
                disabled={isDeletingPlan}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800 text-xs space-y-1">
              <p className="font-bold text-white">
                {planToDelete.network} {planToDelete.size} ({planToDelete.type})
              </p>
              <p className="text-slate-400 font-mono text-[11px]">
                Validity: {planToDelete.validity} • Cost: ₦{planToDelete.providerCost.toLocaleString()} • Sell: ₦
                {planToDelete.sellingPrice.toLocaleString()}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPlanToDelete(null)}
                disabled={isDeletingPlan}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeletePlan}
                disabled={isDeletingPlan}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {isDeletingPlan ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Plan</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Test Buy Modal */}
      {testBuyPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-slate-900 border border-amber-500/50 rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-black text-white flex items-center gap-2">
                  <Zap className="w-4 h-4 text-amber-400" />
                  Live Test Buy — Raw Provider Response
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {testBuyPlan.network} {testBuyPlan.displayName || testBuyPlan.size} ({testBuyPlan.type}) • ID #{testBuyPlan.providerPlanId || '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTestBuyPlan(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Target Phone Number
                </label>
                <input
                  type="text"
                  value={testBuyPhone}
                  onChange={(e) => setTestBuyPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 font-mono font-bold text-white focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTestBuyMode('smallest')}
                  className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                    testBuyMode === 'smallest'
                      ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  <span className="block font-black text-[11px]">Smallest Test Plan</span>
                  <span className="text-[10px] opacity-80">Lowest cost on {testBuyPlan.network} {testBuyPlan.type}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTestBuyMode('selected')}
                  className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                    testBuyMode === 'selected'
                      ? 'bg-purple-500/20 border-purple-400 text-purple-100'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  <span className="block font-black text-[11px]">Exact Selected Plan</span>
                  <span className="text-[10px] opacity-80">Cost ₦{testBuyPlan.providerCost.toLocaleString()}</span>
                </button>
              </div>

              <div className="p-2.5 rounded-xl bg-amber-950/50 border border-amber-600/40 text-[11px] text-amber-200">
                Calls PlusOneData live API without charging any Naznet user wallet. If it succeeds, real data is delivered from your PlusOneData wallet balance.
              </div>

              <button
                type="button"
                onClick={handleRunTestBuy}
                disabled={isRunningTestBuy}
                className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {isRunningTestBuy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Sending Live Request to PlusOneData...</span>
                  </>
                ) : (
                  <>
                    <Zap className="w-4 h-4" />
                    <span>Run Live Test Buy</span>
                  </>
                )}
              </button>
            </div>

            {testBuyResult && (
              <div className="space-y-3 pt-2 border-t border-slate-800">
                <div
                  className={`p-3 rounded-2xl border text-xs font-bold ${
                    testBuyResult.success
                      ? 'bg-emerald-950/70 border-emerald-500 text-emerald-200'
                      : 'bg-rose-950/80 border-rose-500 text-rose-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="uppercase font-mono text-[10px]">
                      HTTP {testBuyResult.httpStatus ?? 'TIMEOUT'} • {testBuyResult.durationMs ?? 0}ms
                    </span>
                    <span className="font-mono text-[10px]">{testBuyResult.reference}</span>
                  </div>
                  <p className="break-words">
                    Provider Message: {testBuyResult.providerMessage || 'No message'}
                  </p>
                </div>

                <div className="bg-black/70 border border-slate-800 rounded-2xl p-3 space-y-1">
                  <span className="block text-[10px] uppercase font-black text-purple-300">
                    Request JSON Sent (Phone: {testBuyResult.phoneSent})
                  </span>
                  <pre className="text-[11px] font-mono text-slate-200 whitespace-pre-wrap break-all">
                    {JSON.stringify(testBuyResult.requestPayload, null, 2)}
                  </pre>
                </div>

                <div className="bg-black/70 border border-emerald-900/60 rounded-2xl p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-black text-emerald-400">
                      Raw PlusOneData Response
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(testBuyResult.rawResponse || '');
                        showToast('Raw response copied');
                      }}
                      className="text-[10px] font-bold text-slate-300 hover:text-white cursor-pointer"
                    >
                      Copy
                    </button>
                  </div>
                  <pre className="text-[11px] font-mono text-emerald-200 whitespace-pre-wrap break-all max-h-56 overflow-y-auto">
                    {testBuyResult.rawResponse || '(empty body)'}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {providerTab === 'all' && (
        <div className="pt-2 border-t border-slate-800/80">
          <MaskawaPricingLedger canEdit={canEdit} showToast={showToast} />
        </div>
      )}

      {/* PocketBase Admin Setup Modal (only if collection creation needs superuser auth) */}
      <PbAdminPinSetupModal
        isOpen={showPbAdminModal}
        onClose={() => setShowPbAdminModal(false)}
        onSuccess={async () => {
          setShowPbAdminModal(false);
          const res = await pbEnsureDataPlansCollection({ forceCheck: true });
          if (res.ready) {
            setCollectionMissing(false);
            await loadPlans();
          }
        }}
      />
    </div>
  );
};
