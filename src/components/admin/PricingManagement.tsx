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
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Edit2,
  Zap,
  Terminal,
  Wallet,
  ToggleLeft,
  ToggleRight,
  KeyRound,
  Percent,
  Trash2,
  Copy,
  Save,
  Webhook,
  Check,
} from 'lucide-react';
import {
  PocketBaseDataPlan,
  VALIDITY_PRESETS,
  createDataPlanInPocketBase,
} from '../../lib/dataPlansPocketBase';
import { getAdminPocketBase } from '../../lib/pocketbaseClient';
import { AirtimeSettingsCard } from './AirtimeSettingsCard';
import { MaskawaPricingLedger } from './MaskawaPricingLedger';
import {
  ActiveDataProvider,
  InlomaxEnvironment,
  InlomaxMarkupMode,
  InlomaxBalanceResponse,
  InlomaxProviderConfigState,
  InlomaxServicesCatalog,
  InlomaxApiLogEntry,
  InlomaxSyncSuggestion,
  InlomaxMappingReport,
  VtuServicesStatus,
  fetchServerDataPlans,
  adminSaveInlomaxCredentials,
  adminClearInlomaxApiKey,
  adminFetchInlomaxBalance,
  adminFetchInlomaxConfig,
  adminUpdateInlomaxConfig,
  adminFetchInlomaxServices,
  adminSyncInlomaxServices,
  adminResyncInlomaxPlans,
  adminDownloadPlansBackup,
  adminClearInlomaxMappings,
  adminDeleteDataPlan,
  adminFetchInlomaxLogs,
  fetchVtuServicesStatus,
  adminUpdateVtuServicesStatus,
} from '../../lib/inlomax';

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
  const num = Number(match[1]);
  const unit = match[2].toUpperCase();
  if (!Number.isFinite(num)) return Number.POSITIVE_INFINITY;
  if (unit === 'TB') return num * 1024 * 1024;
  if (unit === 'GB') return num * 1024;
  return num;
}

function parseLedgerValidityDays(validity?: string): number {
  const s = String(validity || '').trim().toLowerCase();
  if (!s) return 9999;
  const m = s.match(/(\d+)\s*(month|week|day|yr|year|hr|hour)/i);
  if (!m) {
    const numOnly = s.match(/(\d+)/);
    return numOnly ? Number(numOnly[1]) : 9999;
  }
  const n = Number(m[1]);
  const u = m[2].toLowerCase();
  if (u.startsWith('yr') || u.startsWith('year')) return n * 365;
  if (u.startsWith('month')) return n * 30;
  if (u.startsWith('week')) return n * 7;
  if (u.startsWith('hr') || u.startsWith('hour')) return n / 24;
  return n;
}

// Active plans ALWAYS at top, Hidden below; within each group sort by network -> size ascending -> validity ascending
function sortPricingLedgerPlans(plans: PocketBaseDataPlan[]): PocketBaseDataPlan[] {
  return [...plans].sort((a, b) => {
    const actA = a.isActive !== false ? 0 : 1;
    const actB = b.isActive !== false ? 0 : 1;
    if (actA !== actB) return actA - actB;

    const netA = LEDGER_NETWORK_RANK[String(a.network || '').toLowerCase()] ?? 99;
    const netB = LEDGER_NETWORK_RANK[String(b.network || '').toLowerCase()] ?? 99;
    if (netA !== netB) return netA - netB;

    const sizeA = parseLedgerSizeMb(a);
    const sizeB = parseLedgerSizeMb(b);
    if (sizeA !== sizeB) return sizeA - sizeB;

    const valA = parseLedgerValidityDays(a.validity);
    const valB = parseLedgerValidityDays(b.validity);
    if (valA !== valB) return valA - valB;

    return Number(a.sellingPrice || 0) - Number(b.sellingPrice || 0);
  });
}

interface PricingManagementProps {
  canEdit?: boolean;
  currentRole?: string;
  showToast: (msg: string) => void;
  onOpenApiLogs?: () => void;
  onOpenDebug500Mb?: () => void;
}

export const PricingManagement: React.FC<PricingManagementProps> = ({
  canEdit: canEditProp,
  currentRole,
  showToast,
}) => {
  const canEdit =
    canEditProp !== undefined
      ? canEditProp
      : !currentRole ||
        ['owner', 'admin', 'super_admin', 'easybuy_ceo', 'ceo'].includes(
          String(currentRole).toLowerCase()
        );
  const [providerTab, setProviderTab] = useState<'inlomax' | 'maskawa' | 'all'>('inlomax');

  // Plans state
  const [pricingList, setPricingList] = useState<PocketBaseDataPlan[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedNetwork, setSelectedNetwork] = useState<'All' | 'MTN' | 'Airtel' | 'Glo' | '9mobile'>('All');
  const [selectedDataType, setSelectedDataType] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');

  // Inlomax credentials & config state
  const [balanceInfo, setBalanceInfo] = useState<InlomaxBalanceResponse | null>(null);
  const [isCheckingBalance, setIsCheckingBalance] = useState(false);
  const [providerConfig, setProviderConfig] = useState<InlomaxProviderConfigState | null>(null);
  const [environment, setEnvironment] = useState<InlomaxEnvironment>('live');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [webhookSecretInput, setWebhookSecretInput] = useState('');
  const [showCredForm, setShowCredForm] = useState(false);
  const [isSavingCreds, setIsSavingCreds] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Synced Inlomax /services catalog
  const [servicesCatalog, setServicesCatalog] = useState<InlomaxServicesCatalog | null>(null);
  const [isSyncingServices, setIsSyncingServices] = useState(false);
  const [isResyncingPlans, setIsResyncingPlans] = useState(false);
  const [resyncBelowCost, setResyncBelowCost] = useState<
    Array<{ planId: string; serviceID: string; network: string; planName: string; newCost: number; sellingPrice: number }>
  >([]);
  const [isClearingMappings, setIsClearingMappings] = useState(false);
  const [syncSuggestions, setSyncSuggestions] = useState<InlomaxSyncSuggestion[]>([]);
  const [mappingReport, setMappingReport] = useState<InlomaxMappingReport | null>(null);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportTab, setReportTab] = useState<'matched' | 'unmatched' | 'ambiguous'>('matched');
  const [reportOnlyActive, setReportOnlyActive] = useState(true);
  const [manualPickIds, setManualPickIds] = useState<Record<string, string>>({});
  const [savingPickId, setSavingPickId] = useState<string | null>(null);
  const [showCatalogModal, setShowCatalogModal] = useState(false);
  const [catalogTab, setCatalogTab] = useState<'dataPlans' | 'airtime' | 'cablePlans' | 'electricity' | 'education'>('dataPlans');

  // Markup state
  const [markupMode, setMarkupMode] = useState<InlomaxMarkupMode>('fixed');
  const [markupPercent, setMarkupPercent] = useState('0');
  const [markupFixed, setMarkupFixed] = useState('50');
  const [isApplyingMarkup, setIsApplyingMarkup] = useState(false);

  // VTU services on/off toggles
  const [vtuServices, setVtuServices] = useState<VtuServicesStatus>({
    data: true,
    airtime: true,
    electricity: true,
    cable: true,
    exam: true,
    updatedAt: '',
    updatedBy: '',
  });
  const [togglingService, setTogglingService] = useState<string | null>(null);

  // Inline edits (sellingPrice & inlomaxServiceId)
  const [editedPrices, setEditedPrices] = useState<Record<string, number>>({});
  const [editedServiceIds, setEditedServiceIds] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [togglingStatusId, setTogglingStatusId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Edit plan modal
  const [editingPlan, setEditingPlan] = useState<PocketBaseDataPlan | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editServiceId, setEditServiceId] = useState('');
  const [editValidity, setEditValidity] = useState('30 Days');
  const [editSellingPrice, setEditSellingPrice] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Add custom plan modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [newNet, setNewNet] = useState<'MTN' | 'Airtel' | 'Glo' | '9mobile'>('MTN');
  const [newType, setNewType] = useState('SME');
  const [newSize, setNewSize] = useState('');
  const [newValidity, setNewValidity] = useState('30 Days');
  const [newCost, setNewCost] = useState('');
  const [newSell, setNewSell] = useState('');
  const [newServiceId, setNewServiceId] = useState('');
  const [isAddingPlan, setIsAddingPlan] = useState(false);

  // Logs modal
  const [showLogsModal, setShowLogsModal] = useState(false);
  const [apiLogs, setApiLogs] = useState<InlomaxApiLogEntry[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);

  const broadcastPlansUpdated = () => {
    window.dispatchEvent(new CustomEvent('naznet_data_plans_updated'));
    window.dispatchEvent(new CustomEvent('naznet_pricing_updated'));
  };

  const loadPlans = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetchServerDataPlans({ includeInactive: true });
      const mapped: PocketBaseDataPlan[] = (res.plans || []).map((p) => ({
        id: p.pbRecordId || p.id,
        network: p.network,
        size: p.displayName || p.size,
        displayName: p.displayName || p.size,
        providerOriginalName: p.providerOriginalName || p.size,
        isCustomName: Boolean(p.isCustomName),
        sizeMb: p.sizeMb || 0,
        type: p.type,
        subtype: p.subtype || p.type,
        validity: p.validity || '30 Days',
        providerCost: Number(p.providerCost) || 0,
        sellingPrice: Number(p.sellingPrice || p.price) || 0,
        isActive: p.isActive !== false,
        providerPlanId: p.inlomaxServiceId || '',
        providerNetworkId: p.providerNetworkId,
      }));
      setPricingList(sortPricingLedgerPlans(mapped));
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadInlomaxStatus = useCallback(async (checkLiveBalance = false) => {
    try {
      await getAdminPocketBase().catch(() => null);
      const [cfgRes, svcRes, vtuRes] = await Promise.all([
        adminFetchInlomaxConfig(),
        adminFetchInlomaxServices(),
        fetchVtuServicesStatus(),
      ]);
      if (cfgRes.success && cfgRes.config) {
        setProviderConfig(cfgRes.config);
        const cfgEnv = cfgRes.config.environment || 'sandbox';
        setEnvironment(cfgEnv);
        window.dispatchEvent(new CustomEvent('naznet_inlomax_env_updated', { detail: cfgEnv }));
        setMarkupMode(cfgRes.config.markupMode || 'fixed');
        setMarkupPercent(String(cfgRes.config.markupPercent ?? 0));
        setMarkupFixed(String(cfgRes.config.markupFixed ?? 50));
      }
      if (svcRes.success && svcRes.services) {
        setServicesCatalog(svcRes.services);
      }
      if (vtuRes.success && vtuRes.services) {
        setVtuServices(vtuRes.services);
      }
      if (checkLiveBalance) {
        setIsCheckingBalance(true);
        try {
          const bal = await adminFetchInlomaxBalance();
          setBalanceInfo(bal);
          window.dispatchEvent(new CustomEvent('naznet_inlomax_balance_updated', { detail: bal }));
          if (bal.success) {
            showToast(
              `Inlomax connected (${bal.environment === 'sandbox' ? 'Sandbox' : 'Live'}) — Balance: ₦${Number(bal.balance ?? 0).toLocaleString('en-NG')}`
            );
          } else {
            showToast(bal.message || 'Could not reach Inlomax balance endpoint.');
          }
        } finally {
          setIsCheckingBalance(false);
        }
      }
    } catch {
      // non-fatal
    }
  }, [showToast]);

  useEffect(() => {
    void loadPlans();
    void loadInlomaxStatus(false);
  }, [loadPlans, loadInlomaxStatus]);

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setIsSavingCreds(true);
    try {
      const res = await adminSaveInlomaxCredentials({
        apiKey: apiKeyInput.trim() || undefined,
        webhookSecret: webhookSecretInput.trim() || undefined,
        environment,
      });
      if (res.success) {
        setApiKeyInput('');
        setWebhookSecretInput('');
        setShowCredForm(false);
        showToast(res.message || 'Inlomax settings saved securely.');
        await loadInlomaxStatus(Boolean(res.configured));
      } else {
        showToast(res.message || 'Failed to save Inlomax credentials.');
      }
    } finally {
      setIsSavingCreds(false);
    }
  };

  const handleClearKey = async () => {
    if (!canEdit) return;
    setIsSavingCreds(true);
    try {
      const res = await adminClearInlomaxApiKey();
      showToast(res.message || 'API key cleared.');
      setBalanceInfo(null);
      await loadInlomaxStatus(false);
    } finally {
      setIsSavingCreds(false);
    }
  };

  const handleEnvironmentSwitch = async (nextEnv: InlomaxEnvironment) => {
    if (!canEdit) return;
    setEnvironment(nextEnv);
    const res = await adminUpdateInlomaxConfig({ environment: nextEnv });
    if (res.success && res.config) {
      setProviderConfig(res.config);
      window.dispatchEvent(new CustomEvent('naznet_inlomax_env_updated', { detail: nextEnv }));
      showToast(
        `Switched Inlomax to ${nextEnv === 'sandbox' ? 'Sandbox (https://inlomax.com/sandbox)' : 'Live (https://inlomax.com/api)'}`
      );
      await loadInlomaxStatus(false);
    } else {
      showToast(res.message || 'Failed to update environment.');
    }
  };

  const handleSwitchProvider = async (nextProvider: ActiveDataProvider) => {
    if (!canEdit) return;
    const res = await adminUpdateInlomaxConfig({ activeProvider: nextProvider });
    if (res.success && res.config) {
      setProviderConfig(res.config);
      showToast(
        nextProvider === 'inlomax'
          ? 'Active primary provider set to Inlomax'
          : 'Active provider set to Manual'
      );
    }
  };

  const handleSyncServices = async (applyAutoMap = false) => {
    if (!canEdit || isSyncingServices) return;
    setIsSyncingServices(true);
    try {
      const res = await adminSyncInlomaxServices({ applyAutoMap });
      if (res.success) {
        if (res.services) setServicesCatalog(res.services);
        if (res.report) {
          setMappingReport(res.report);
          setShowReportModal(true);
          setReportTab(res.report.matched.length > 0 ? 'matched' : 'unmatched');
        }
        setSyncSuggestions(res.suggestions || []);
        showToast(res.message);
        await Promise.all([loadPlans(), loadInlomaxStatus(false)]);
        if (applyAutoMap) broadcastPlansUpdated();
      } else {
        showToast(res.message || 'Failed to sync Inlomax services.');
      }
    } finally {
      setIsSyncingServices(false);
    }
  };

  const handleResyncPlans = async () => {
    if (!canEdit || isResyncingPlans) return;
    setIsResyncingPlans(true);
    try {
      const res = await adminResyncInlomaxPlans();
      if (res.success) {
        if (res.services) setServicesCatalog(res.services);
        setResyncBelowCost(res.belowCostWarnings || []);
        await Promise.all([loadPlans(), loadInlomaxStatus(false)]);
        broadcastPlansUpdated();
      }
      showToast(res.message);
    } finally {
      setIsResyncingPlans(false);
    }
  };

  const handleDownloadBackup = async () => {
    const res = await adminDownloadPlansBackup();
    showToast(res.message);
  };

  const handleClearAllMappings = async () => {
    if (!canEdit || isClearingMappings) return;
    setIsClearingMappings(true);
    try {
      const res = await adminClearInlomaxMappings();
      showToast(res.message);
      setEditedServiceIds({});
      setManualPickIds({});
      await loadPlans();
      broadcastPlansUpdated();
    } finally {
      setIsClearingMappings(false);
    }
  };

  const handleManualPickSave = async (planId: string, serviceID: string) => {
    if (!canEdit) return;
    setSavingPickId(planId);
    try {
      const res = await adminUpdateInlomaxConfig({
        planId,
        inlomaxServiceId: serviceID.trim(),
        updateCostFromCatalog: Boolean(serviceID.trim()),
      });
      if (res.success) {
        const pickedSvc = (servicesCatalog?.dataPlans || []).find(
          (s) => String(s.serviceID) === serviceID.trim()
        );
        showToast(
          pickedSvc
            ? `Mapped to #${pickedSvc.serviceID} (${pickedSvc.dataPlan} @ ₦${pickedSvc.amount})`
            : 'Cleared mapping — plan marked Unmatched'
        );
        await loadPlans();
        broadcastPlansUpdated();
        if (mappingReport) {
          setMappingReport((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              unmatched: prev.unmatched.map((u) =>
                u.planId === planId
                  ? {
                      ...u,
                      currentServiceId: serviceID.trim(),
                      currentCost: pickedSvc ? pickedSvc.amount : u.currentCost,
                    }
                  : u
              ),
            };
          });
        }
      } else {
        showToast(res.message || 'Failed to save manual mapping.');
      }
    } finally {
      setSavingPickId(null);
    }
  };

  const handleApplyMarkup = async () => {
    if (!canEdit) return;
    setIsApplyingMarkup(true);
    try {
      const res = await adminUpdateInlomaxConfig({
        markupMode,
        markupPercent: Number(markupPercent) || 0,
        markupFixed: Number(markupFixed) || 0,
        applyMarkupToAll: true,
      });
      if (res.success) {
        showToast('Markup applied to all data plans.');
        await loadPlans();
        broadcastPlansUpdated();
      } else {
        showToast(res.message || 'Failed to apply markup.');
      }
    } finally {
      setIsApplyingMarkup(false);
    }
  };

  const handleToggleVtuService = async (key: keyof Pick<VtuServicesStatus, 'data' | 'airtime' | 'electricity' | 'cable' | 'exam'>) => {
    if (!canEdit) return;
    setTogglingService(key);
    try {
      const nextVal = !vtuServices[key];
      const res = await adminUpdateVtuServicesStatus({ [key]: nextVal });
      if (res.success && res.services) {
        setVtuServices(res.services);
        showToast(`${key.toUpperCase()} service is now ${nextVal ? 'ON' : 'OFF'}`);
      }
    } finally {
      setTogglingService(null);
    }
  };

  const handleSaveRow = async (item: PocketBaseDataPlan) => {
    if (!canEdit) return;
    const nextSell = editedPrices[item.id] !== undefined ? editedPrices[item.id] : item.sellingPrice;
    const nextSvcId =
      editedServiceIds[item.id] !== undefined ? editedServiceIds[item.id] : item.providerPlanId || '';
    if (nextSell <= 0) {
      showToast('Selling price must be greater than zero.');
      return;
    }
    setSavingId(item.id);
    try {
      const res = await adminUpdateInlomaxConfig({
        planId: item.id,
        sellingPrice: nextSell,
        inlomaxServiceId: nextSvcId.trim(),
      });
      if (res.success) {
        setPricingList((prev) =>
          sortPricingLedgerPlans(
            prev.map((p) =>
              p.id === item.id
                ? { ...p, sellingPrice: nextSell, providerPlanId: nextSvcId.trim() }
                : p
            )
          )
        );
        setEditedPrices((prev) => {
          const n = { ...prev };
          delete n[item.id];
          return n;
        });
        setEditedServiceIds((prev) => {
          const n = { ...prev };
          delete n[item.id];
          return n;
        });
        broadcastPlansUpdated();
        showToast(`Saved ${item.network} ${item.displayName || item.size}`);
      } else {
        showToast(res.message || 'Failed to save plan.');
      }
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleActive = async (item: PocketBaseDataPlan) => {
    if (!canEdit) return;
    setTogglingStatusId(item.id);
    try {
      const nextActive = !item.isActive;
      const res = await adminUpdateInlomaxConfig({ planId: item.id, isActive: nextActive });
      if (res.success) {
        setPricingList((prev) =>
          sortPricingLedgerPlans(
            prev.map((p) => (p.id === item.id ? { ...p, isActive: nextActive } : p))
          )
        );
        broadcastPlansUpdated();
        showToast(
          nextActive
            ? `${item.network} ${item.displayName || item.size} is now Active`
            : `${item.network} ${item.displayName || item.size} hidden from Buy Data`
        );
      }
    } finally {
      setTogglingStatusId(null);
    }
  };

  const handleDeletePlan = async (item: PocketBaseDataPlan) => {
    if (!canEdit) return;
    setDeletingId(item.id);
    try {
      const res = await adminDeleteDataPlan(item.id);
      if (res.success) {
        setPricingList((prev) => prev.filter((p) => p.id !== item.id));
        broadcastPlansUpdated();
        showToast('Plan deleted.');
      } else {
        showToast(res.message || 'Delete failed.');
      }
    } finally {
      setDeletingId(null);
    }
  };

  const openEditModal = (item: PocketBaseDataPlan) => {
    setEditingPlan(item);
    setEditDisplayName(item.displayName || item.size || '');
    setEditServiceId(
      editedServiceIds[item.id] !== undefined ? editedServiceIds[item.id] : item.providerPlanId || ''
    );
    setEditValidity(item.validity || '30 Days');
    setEditSellingPrice(
      String(editedPrices[item.id] !== undefined ? editedPrices[item.id] : item.sellingPrice)
    );
    setEditIsActive(item.isActive);
  };

  const handleSaveEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan || !canEdit) return;
    const sell = Number(editSellingPrice);
    if (!editDisplayName.trim() || !Number.isFinite(sell) || sell <= 0) {
      showToast('Enter a valid display name and selling price.');
      return;
    }
    setIsSavingEdit(true);
    try {
      const res = await adminUpdateInlomaxConfig({
        planId: editingPlan.id,
        displayName: editDisplayName.trim(),
        inlomaxServiceId: editServiceId.trim(),
        validity: editValidity.trim() || '30 Days',
        sellingPrice: sell,
        isActive: editIsActive,
      });
      if (res.success) {
        setPricingList((prev) =>
          sortPricingLedgerPlans(
            prev.map((p) =>
              p.id === editingPlan.id
                ? {
                    ...p,
                    size: editDisplayName.trim(),
                    displayName: editDisplayName.trim(),
                    providerPlanId: editServiceId.trim(),
                    validity: editValidity.trim() || '30 Days',
                    sellingPrice: sell,
                    isActive: editIsActive,
                  }
                : p
            )
          )
        );
        setEditingPlan(null);
        broadcastPlansUpdated();
        showToast('Plan updated.');
      } else {
        showToast(res.message || 'Update failed.');
      }
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleAddPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const cost = Number(newCost);
    const sell = Number(newSell);
    if (!newSize.trim() || !Number.isFinite(cost) || cost <= 0 || !Number.isFinite(sell) || sell <= 0) {
      showToast('Enter valid size, cost, and selling price.');
      return;
    }
    setIsAddingPlan(true);
    try {
      const created = await createDataPlanInPocketBase({
        network: newNet,
        type: newType,
        size: newSize.trim(),
        validity: newValidity.trim() || '30 Days',
        providerCost: cost,
        sellingPrice: sell,
        isActive: true,
      });
      if (created.success && created.plan?.id && newServiceId.trim()) {
        await adminUpdateInlomaxConfig({
          planId: created.plan.id,
          inlomaxServiceId: newServiceId.trim(),
        });
      }
      setShowAddModal(false);
      setNewSize('');
      setNewCost('');
      setNewSell('');
      setNewServiceId('');
      await loadPlans();
      broadcastPlansUpdated();
      showToast('Data plan created.');
    } finally {
      setIsAddingPlan(false);
    }
  };

  const handleOpenLogs = async () => {
    setShowLogsModal(true);
    setIsLoadingLogs(true);
    try {
      const res = await adminFetchInlomaxLogs({ limit: 100 });
      setApiLogs(res.logs || []);
    } finally {
      setIsLoadingLogs(false);
    }
  };

  const copyWebhookUrl = () => {
    const url = providerConfig?.webhookUrl || `${window.location.origin}/api/webhooks/inlomax`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedWebhook(true);
    showToast('Webhook URL copied.');
    setTimeout(() => setCopiedWebhook(false), 2000);
  };

  const dynamicDataTypes = useMemo(() => {
    const set = new Set<string>();
    pricingList.forEach((p) => {
      if (p.type) set.add(p.type);
    });
    return Array.from(set).sort();
  }, [pricingList]);

  const activeCount = useMemo(
    () => pricingList.filter((p) => p.isActive !== false).length,
    [pricingList]
  );
  const hiddenCount = pricingList.length - activeCount;

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = pricingList.filter((item) => {
      if (selectedNetwork !== 'All' && item.network !== selectedNetwork) return false;
      if (selectedDataType !== 'All' && item.type.toLowerCase() !== selectedDataType.toLowerCase()) {
        return false;
      }
      if (q) {
        const hay = `${item.network} ${item.displayName || item.size} ${item.type} ${item.validity} ${item.providerPlanId || ''} ${item.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return sortPricingLedgerPlans(matched);
  }, [pricingList, selectedNetwork, selectedDataType, searchQuery]);

  const activeBaseUrl =
    environment === 'sandbox' ? 'https://inlomax.com/sandbox' : 'https://inlomax.com/api';
  const webhookUrl =
    providerConfig?.webhookUrl ||
    (typeof window !== 'undefined' ? `${window.location.origin}/api/webhooks/inlomax` : '/api/webhooks/inlomax');

  const providerSwitchTabs = (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-2 flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => setProviderTab('inlomax')}
        className={`flex-1 min-w-[140px] px-4 py-2.5 rounded-xl text-xs font-black transition inline-flex items-center justify-center gap-2 cursor-pointer border ${
          providerTab === 'inlomax'
            ? 'bg-gradient-to-r from-[#AF2EBF] to-purple-700 text-white border-purple-400/50 shadow-lg shadow-purple-900/40'
            : 'bg-slate-950/60 text-slate-300 border-slate-800 hover:border-purple-500/40 hover:text-white'
        }`}
      >
        <Zap className="w-3.5 h-3.5" />
        <span>Inlomax</span>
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
        <span>MaskawaSub</span>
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
      <div className="space-y-6 mt-6">
        {providerSwitchTabs}
        <MaskawaPricingLedger canEdit={canEdit} showToast={showToast} />
      </div>
    );
  }

  return (
    <div className="space-y-6 mt-6">
      {providerSwitchTabs}

      {/* Inlomax Provider Settings Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-[#180A2E] to-slate-900 border border-purple-900/40 rounded-3xl p-6 shadow-xl space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-[#AF2EBF]/20 border border-[#AF2EBF]/40 flex items-center justify-center text-[#AF2EBF]">
                <Tag className="w-4 h-4" />
              </div>
              <h2 className="text-xl font-black text-white tracking-tight">Inlomax VTU &amp; Pricing Management</h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                  environment === 'sandbox'
                    ? 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                }`}
              >
                {environment === 'sandbox' ? 'SANDBOX' : 'LIVE'}
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1">
              Base URL: <span className="font-mono text-purple-200">{activeBaseUrl}</span> • Auth:{' '}
              <span className="font-mono text-slate-200">Authorization: Token &lt;API_KEY&gt;</span>
            </p>
            {environment === 'sandbox' && (
              <p className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-[11px] font-bold text-amber-200">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>SANDBOX MODE ACTIVE — All purchases route to https://inlomax.com/sandbox for safe testing. Switch to Live when ready.</span>
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void loadPlans();
                void loadInlomaxStatus(true);
              }}
              disabled={isCheckingBalance}
              className="px-3.5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingBalance ? 'animate-spin' : ''}`} />
              <span>{isCheckingBalance ? 'Checking...' : 'Test Connection / Check Balance'}</span>
            </button>
            <button
              type="button"
              onClick={handleOpenLogs}
              className="px-3 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5 text-emerald-400" />
              <span>API Logs</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {/* Card 1: Credentials + Environment */}
          <div className="bg-slate-950/75 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                  <Wallet className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] uppercase font-bold text-slate-400">Inlomax Balance</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                        providerConfig?.configured
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {providerConfig?.configured
                        ? `KEY ${providerConfig.maskedKey || 'SET'}`
                        : 'NO KEY'}
                    </span>
                  </div>
                  <p className="text-base font-mono font-black text-white">
                    {isCheckingBalance
                      ? 'Checking...'
                      : typeof balanceInfo?.balance === 'number'
                      ? `₦${balanceInfo.balance.toLocaleString('en-NG', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}`
                      : providerConfig?.configured
                      ? 'Click Check Balance'
                      : 'Enter API Key below'}
                  </p>
                </div>
              </div>
            </div>

            {/* Environment Toggle */}
            <div className="flex items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => handleEnvironmentSwitch('live')}
                className={`flex-1 py-1.5 rounded-lg text-[11px] font-black cursor-pointer transition ${
                  environment === 'live'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Live
              </button>
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => handleEnvironmentSwitch('sandbox')}
                className={`flex-1 py-1.5 rounded-lg text-[11px] font-black cursor-pointer transition ${
                  environment === 'sandbox'
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Sandbox
              </button>
            </div>

            {/* API Key & Webhook Secret Form */}
            {canEdit && (!providerConfig?.configured || showCredForm) ? (
              <form onSubmit={handleSaveCredentials} className="space-y-2">
                <div className="relative">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    autoComplete="off"
                    placeholder="Inlomax API Key (leave blank to keep)"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    className="w-full pl-8 pr-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-[11px] font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#AF2EBF]"
                  />
                </div>
                <div className="relative">
                  <Webhook className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    autoComplete="off"
                    placeholder="Webhook Secret (optional HMAC-SHA256)"
                    value={webhookSecretInput}
                    onChange={(e) => setWebhookSecretInput(e.target.value)}
                    className="w-full pl-8 pr-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-[11px] font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#AF2EBF]"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={isSavingCreds || (!apiKeyInput.trim() && !webhookSecretInput.trim())}
                    className="flex-1 py-2 rounded-xl bg-[#AF2EBF] hover:bg-[#9625A4] text-white text-[11px] font-black cursor-pointer disabled:opacity-50"
                  >
                    {isSavingCreds ? 'Saving...' : 'Save Securely'}
                  </button>
                  {providerConfig?.configured && (
                    <button
                      type="button"
                      onClick={() => setShowCredForm(false)}
                      className="px-3 py-2 rounded-xl bg-slate-800 text-slate-300 text-[11px] font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            ) : (
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="text-slate-400 font-mono truncate">
                  API: {providerConfig?.maskedKey || 'Set'} • WH:{' '}
                  {providerConfig?.webhookSecretConfigured
                    ? providerConfig.webhookSecretMasked || 'Set'
                    : 'Off'}
                </span>
                {canEdit && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowCredForm(true)}
                      className="px-2 py-1 rounded-lg bg-slate-800 text-slate-200 font-bold cursor-pointer"
                    >
                      Update
                    </button>
                    <button
                      type="button"
                      onClick={handleClearKey}
                      disabled={isSavingCreds}
                      className="px-2 py-1 rounded-lg bg-slate-900 text-rose-300 border border-slate-800 font-bold cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Card 2: Webhook URL + Routing + Markup */}
          <div className="bg-slate-950/75 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="space-y-1.5">
              <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                <Webhook className="w-3.5 h-3.5 text-sky-400" />
                Inlomax Webhook URL
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  readOnly
                  value={webhookUrl}
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-[10px] font-mono text-sky-200"
                />
                <button
                  type="button"
                  onClick={copyWebhookUrl}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copiedWebhook ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>Copy</span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                  <Percent className="w-3 h-3 text-emerald-400" />
                  Auto Selling Markup
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setMarkupMode('percent')}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                      markupMode === 'percent' ? 'bg-[#AF2EBF]/30 text-purple-200' : 'text-slate-400'
                    }`}
                  >
                    %
                  </button>
                  <button
                    type="button"
                    onClick={() => setMarkupMode('fixed')}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                      markupMode === 'fixed' ? 'bg-[#AF2EBF]/30 text-purple-200' : 'text-slate-400'
                    }`}
                  >
                    +₦
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min="0"
                  disabled={!canEdit}
                  value={markupMode === 'percent' ? markupPercent : markupFixed}
                  onChange={(e) =>
                    markupMode === 'percent'
                      ? setMarkupPercent(e.target.value)
                      : setMarkupFixed(e.target.value)
                  }
                  className="flex-1 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-white"
                />
                {canEdit && (
                  <button
                    type="button"
                    disabled={isApplyingMarkup}
                    onClick={handleApplyMarkup}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-[#AF2EBF] text-white text-[10px] font-bold cursor-pointer"
                  >
                    {isApplyingMarkup ? 'Applying...' : 'Apply All'}
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-800">
              <span className="text-[10px] uppercase font-bold text-slate-400">Active Mode</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => handleSwitchProvider('inlomax')}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                    (providerConfig?.activeProvider || 'inlomax') === 'inlomax'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                      : 'bg-slate-900 text-slate-400 border-slate-800'
                  }`}
                >
                  Inlomax
                </button>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => handleSwitchProvider('manual')}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                    providerConfig?.activeProvider === 'manual'
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                      : 'bg-slate-900 text-slate-400 border-slate-800'
                  }`}
                >
                  Manual
                </button>
              </div>
            </div>
          </div>

          {/* Card 3: Sync Inlomax Services */}
          <div className="bg-slate-950/75 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase font-bold text-slate-400">Inlomax Services Catalog</span>
                <span className="text-[10px] font-mono font-bold text-emerald-300">
                  {servicesCatalog?.dataPlans?.length ?? 0} data plans
                </span>
              </div>
              <p className="text-[11px] text-slate-300">
                Airtime: {servicesCatalog?.airtime?.length ?? 0} • Cable:{' '}
                {servicesCatalog?.cablePlans?.length ?? 0} • Electric:{' '}
                {servicesCatalog?.electricity?.length ?? 0} • Exam:{' '}
                {servicesCatalog?.education?.length ?? 0}
              </p>
              <p className="text-[10px] text-slate-500">
                {servicesCatalog?.syncedAt
                  ? `Last synced: ${new Date(servicesCatalog.syncedAt).toLocaleString()}`
                  : 'Not synced yet — click Sync Inlomax Services'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canEdit || isResyncingPlans}
                onClick={handleResyncPlans}
                title="Update costs by serviceID, add new Inlomax plans, hide removed ones — never overwrites edited selling prices"
                className="flex-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isResyncingPlans ? 'animate-spin' : ''}`} />
                <span>{isResyncingPlans ? 'Re-syncing...' : 'Re-sync Inlomax Plans'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadBackup}
                title="Download backup of previous data plans list"
                className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 text-[10px] font-bold cursor-pointer"
              >
                Backup
              </button>
              <button
                type="button"
                disabled={!canEdit || isSyncingServices}
                onClick={() => handleSyncServices(false)}
                className="px-2.5 py-2 rounded-xl bg-[#AF2EBF] hover:bg-[#9625A4] text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
              >
                {isSyncingServices ? 'Syncing...' : 'Sync Report'}
              </button>
              <button
                type="button"
                onClick={() => setShowCatalogModal(true)}
                className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-bold cursor-pointer"
              >
                Browse
              </button>
            </div>
          </div>
        </div>

        {/* VTU Services ON/OFF Toggles */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-800/80">
          {(['data', 'airtime', 'electricity', 'cable', 'exam'] as const).map((svc) => (
            <button
              key={svc}
              type="button"
              disabled={!canEdit || togglingService === svc}
              onClick={() => handleToggleVtuService(svc)}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between cursor-pointer transition ${
                vtuServices[svc]
                  ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-950 border-slate-800 text-slate-500'
              }`}
            >
              <span className="capitalize">{svc}</span>
              {vtuServices[svc] ? (
                <ToggleRight className="w-4 h-4 text-emerald-400" />
              ) : (
                <ToggleLeft className="w-4 h-4 text-slate-500" />
              )}
            </button>
          ))}
        </div>

        {/* Verify path reminder */}
        <div className="text-[11px] text-amber-200/90 bg-amber-950/40 border border-amber-500/30 rounded-xl px-3.5 py-2 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            Before going live with Cable &amp; Electricity verification, confirm endpoint constants{' '}
            <code className="font-mono text-amber-100">INLOMAX_VERIFY_CABLE_PATH = &quot;{providerConfig?.verifyCablePath || 'verifycable'}&quot;</code>{' '}
            and{' '}
            <code className="font-mono text-amber-100">INLOMAX_VERIFY_ELECTRIC_PATH = &quot;{providerConfig?.verifyElectricPath || 'verifyelectric'}&quot;</code>{' '}
            against your Inlomax docs.
          </span>
        </div>

        {/* Airtime Settings Card */}
        <AirtimeSettingsCard canEdit={canEdit} showToast={showToast} />
      </div>

      {resyncBelowCost.length > 0 && (
        <div className="bg-rose-950/50 border border-rose-500/50 rounded-2xl p-4 text-xs text-rose-100 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-black flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              {resyncBelowCost.length} plan(s) have a selling price at or below the new Inlomax cost:
            </span>
            <button
              type="button"
              onClick={() => setResyncBelowCost([])}
              className="text-rose-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="text-[11px] font-mono text-rose-200/90 space-y-0.5">
            {resyncBelowCost.map((w) => (
              <div key={w.planId}>
                #{w.serviceID} {w.network} {w.planName}: new cost ₦{w.newCost.toLocaleString()} vs sell ₦{w.sellingPrice.toLocaleString()}
              </div>
            ))}
          </div>
        </div>
      )}

      {syncSuggestions.length > 0 && (
        <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-2xl p-4 text-xs text-emerald-100 flex items-center justify-between gap-3">
          <span>
            Found <strong>{syncSuggestions.length}</strong> suggested Inlomax serviceID matches for your data plans. Manual overrides are preserved.
          </span>
          <button
            type="button"
            onClick={() => setSyncSuggestions([])}
            className="text-emerald-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Live Inlomax Pricing Ledger */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-black text-white">Live Inlomax Pricing Ledger</h3>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
                {activeCount} Active / {hiddenCount} Hidden
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Sorted: Active first, then Hidden • Network → Size ascending → Validity ascending.
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="px-3.5 py-2 rounded-xl bg-[#AF2EBF] hover:bg-[#9625A4] text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer self-start"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Plan</span>
            </button>
          )}
        </div>

        {/* Filters */}
        <div className="flex flex-col md:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search plan size, network, type, or Inlomax Service ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
            />
          </div>
          <select
            value={selectedNetwork}
            onChange={(e) => setSelectedNetwork(e.target.value as any)}
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-slate-200"
          >
            <option value="All">All Networks</option>
            <option value="MTN">MTN</option>
            <option value="Airtel">Airtel</option>
            <option value="Glo">Glo</option>
            <option value="9mobile">9mobile</option>
          </select>
          <select
            value={selectedDataType}
            onChange={(e) => setSelectedDataType(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-slate-200"
          >
            <option value="All">All Types</option>
            {dynamicDataTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950 text-slate-400 uppercase text-[10px] tracking-wider border-b border-slate-800">
              <tr>
                <th className="py-2.5 px-2.5">Status</th>
                <th className="py-2.5 px-2.5">Network</th>
                <th className="py-2.5 px-2.5">Plan</th>
                <th className="py-2.5 px-2.5">Type / Validity</th>
                <th className="py-2.5 px-2.5">Inlomax Service ID</th>
                <th className="py-2.5 px-2.5 text-right">Cost</th>
                <th className="py-2.5 px-2.5 text-right">Selling Price</th>
                <th className="py-2.5 px-2.5 text-right">Profit</th>
                <th className="py-2.5 px-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {isLoading ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-[#AF2EBF]" />
                    Loading data plans...
                  </td>
                </tr>
              ) : filteredList.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    No matching data plans found.
                  </td>
                </tr>
              ) : (
                filteredList.map((item) => {
                  const sellVal =
                    editedPrices[item.id] !== undefined ? editedPrices[item.id] : item.sellingPrice;
                  const svcVal =
                    editedServiceIds[item.id] !== undefined
                      ? editedServiceIds[item.id]
                      : item.providerPlanId || '';
                  const isDirty =
                    editedPrices[item.id] !== undefined || editedServiceIds[item.id] !== undefined;
                  const profit = sellVal - item.providerCost;

                  return (
                    <tr
                      key={item.id}
                      className={`${
                        item.isActive ? 'bg-slate-900/40' : 'bg-slate-950/60 opacity-75'
                      } hover:bg-slate-800/40 transition`}
                    >
                      <td className="py-2.5 px-2.5">
                        <button
                          type="button"
                          disabled={!canEdit || togglingStatusId === item.id}
                          onClick={() => handleToggleActive(item)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border cursor-pointer ${
                            item.isActive
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                              : 'bg-slate-800 text-slate-400 border-slate-700'
                          }`}
                        >
                          {item.isActive ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                          <span>{item.isActive ? 'Active' : 'Hidden'}</span>
                        </button>
                      </td>
                      <td className="py-2.5 px-2.5 font-black text-white">{item.network}</td>
                      <td className="py-2.5 px-2.5 font-bold text-slate-100">
                        {item.displayName || item.size}
                      </td>
                      <td className="py-2.5 px-2.5 text-slate-300 whitespace-nowrap">
                        {item.type} • {item.validity}
                      </td>
                      <td className="py-2.5 px-2.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            disabled={!canEdit}
                            value={svcVal}
                            placeholder="Unmatched"
                            onChange={(e) =>
                              setEditedServiceIds((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            className={`w-20 px-2 py-1 rounded-lg bg-slate-950 border font-mono text-[11px] focus:outline-none ${
                              svcVal
                                ? 'border-emerald-600/60 text-emerald-200 focus:border-emerald-400'
                                : 'border-amber-500/60 text-amber-200 placeholder-amber-400/70 focus:border-[#AF2EBF]'
                            }`}
                          />
                          {!svcVal && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[9px] font-black uppercase text-amber-300 whitespace-nowrap">
                              Unmatched
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono text-slate-300">
                        ₦{item.providerCost.toLocaleString('en-NG')}
                      </td>
                      <td className="py-2.5 px-2.5 text-right">
                        <input
                          type="number"
                          disabled={!canEdit}
                          value={sellVal}
                          onChange={(e) =>
                            setEditedPrices((prev) => ({
                              ...prev,
                              [item.id]: Number(e.target.value) || 0,
                            }))
                          }
                          className="w-24 px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 font-mono text-[11px] text-white text-right focus:outline-none focus:border-emerald-400"
                        />
                      </td>
                      <td
                        className={`py-2.5 px-2.5 text-right font-mono font-bold ${
                          profit > 0
                            ? 'text-emerald-400'
                            : profit === 0
                            ? 'text-amber-300'
                            : 'text-rose-400'
                        }`}
                      >
                        ₦{profit.toLocaleString('en-NG')}
                      </td>
                      <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {canEdit && isDirty && (
                            <button
                              type="button"
                              disabled={savingId === item.id}
                              onClick={() => handleSaveRow(item)}
                              className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                              title="Save changes"
                            >
                              <Save className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                              title="Edit plan"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              disabled={deletingId === item.id}
                              onClick={() => handleDeletePlan(item)}
                              className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-950 text-rose-400 cursor-pointer"
                              title="Delete plan"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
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

      {/* Show Maskawa below when "All Providers" tab selected */}
      {providerTab === 'all' && <MaskawaPricingLedger canEdit={canEdit} showToast={showToast} />}

      {/* Edit Plan Modal (with synced Inlomax serviceID picker + manual override) */}
      {editingPlan && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditModal}
            className="bg-slate-900 border border-slate-700 rounded-3xl p-5 w-full max-w-md space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">
                Edit {editingPlan.network} Plan
              </h3>
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  Inlomax Service ID (Manual Override)
                </label>
                <input
                  type="text"
                  value={editServiceId}
                  onChange={(e) => setEditServiceId(e.target.value)}
                  placeholder="e.g. 1"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 font-mono text-purple-200"
                />
                {servicesCatalog?.dataPlans && servicesCatalog.dataPlans.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) setEditServiceId(e.target.value);
                    }}
                    className="w-full mt-1.5 px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-slate-300"
                  >
                    <option value="">Pick from synced Inlomax catalog...</option>
                    {servicesCatalog.dataPlans
                      .filter((d) =>
                        d.network.toLowerCase().includes(editingPlan.network.toLowerCase())
                      )
                      .map((d) => (
                        <option key={d.serviceID} value={d.serviceID}>
                          #{d.serviceID} — {d.network} {d.dataPlan} ({d.dataType} · {d.validity}) ₦{d.amount}
                        </option>
                      ))}
                  </select>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Selling Price (₦)
                  </label>
                  <input
                    type="number"
                    value={editSellingPrice}
                    onChange={(e) => setEditSellingPrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Validity
                  </label>
                  <input
                    type="text"
                    value={editValidity}
                    onChange={(e) => setEditValidity(e.target.value)}
                    list="validity-presets"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
                  />
                  <datalist id="validity-presets">
                    {VALIDITY_PRESETS.map((v) => (
                      <option key={v} value={v} />
                    ))}
                  </datalist>
                </div>
              </div>
              <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editIsActive}
                  onChange={(e) => setEditIsActive(e.target.checked)}
                />
                <span>Active (visible on Customer Buy Data)</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="px-4 py-2 rounded-xl bg-[#AF2EBF] hover:bg-[#9625A4] text-white text-xs font-black cursor-pointer"
              >
                {isSavingEdit ? 'Saving...' : 'Save Plan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Plan Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleAddPlan}
            className="bg-slate-900 border border-slate-700 rounded-3xl p-5 w-full max-w-md space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">Add Data Plan</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={newNet}
                onChange={(e) => setNewNet(e.target.value as any)}
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
              >
                <option value="MTN">MTN</option>
                <option value="Airtel">Airtel</option>
                <option value="Glo">Glo</option>
                <option value="9mobile">9mobile</option>
              </select>
              <input
                type="text"
                placeholder="Type (e.g. SME)"
                value={newType}
                onChange={(e) => setNewType(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
              />
            </div>
            <input
              type="text"
              placeholder="Size (e.g. 1GB)"
              value={newSize}
              onChange={(e) => setNewSize(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="number"
                placeholder="Cost (₦)"
                value={newCost}
                onChange={(e) => setNewCost(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
              />
              <input
                type="number"
                placeholder="Selling Price (₦)"
                value={newSell}
                onChange={(e) => setNewSell(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                placeholder="Validity (e.g. 30 Days)"
                value={newValidity}
                onChange={(e) => setNewValidity(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
              />
              <input
                type="text"
                placeholder="Inlomax Service ID"
                value={newServiceId}
                onChange={(e) => setNewServiceId(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 font-mono text-purple-200"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isAddingPlan}
                className="px-4 py-2 rounded-xl bg-[#AF2EBF] text-white font-black cursor-pointer"
              >
                {isAddingPlan ? 'Adding...' : 'Create Plan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Synced Inlomax Services Browser Modal */}
      {showCatalogModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-5 w-full max-w-3xl max-h-[80vh] flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">Synced Inlomax Services Catalog</h3>
              <button
                type="button"
                onClick={() => setShowCatalogModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['dataPlans', 'Data'],
                  ['airtime', 'Airtime'],
                  ['cablePlans', 'Cable'],
                  ['electricity', 'Electricity'],
                  ['education', 'Education'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setCatalogTab(k)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                    catalogTab === k
                      ? 'bg-[#AF2EBF] text-white'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {label} ({servicesCatalog?.[k]?.length ?? 0})
                </button>
              ))}
            </div>
            <div className="overflow-auto flex-1 rounded-xl border border-slate-800">
              <pre className="p-3 text-[11px] font-mono text-emerald-200 whitespace-pre-wrap break-all">
                {JSON.stringify(servicesCatalog?.[catalogTab] || [], null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* API Logs Modal */}
      {showLogsModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-5 w-full max-w-3xl max-h-[80vh] flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">Inlomax API Logs</h3>
              <button
                type="button"
                onClick={() => setShowLogsModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-auto flex-1 space-y-2">
              {isLoadingLogs ? (
                <p className="text-xs text-slate-400 p-4 text-center">Loading logs...</p>
              ) : apiLogs.length === 0 ? (
                <p className="text-xs text-slate-400 p-4 text-center">No Inlomax API logs yet.</p>
              ) : (
                apiLogs.map((log) => (
                  <div
                    key={log.id}
                    className={`p-3 rounded-xl border text-[11px] font-mono ${
                      log.ok
                        ? 'bg-slate-950 border-slate-800 text-slate-200'
                        : 'bg-rose-950/40 border-rose-700/60 text-rose-100'
                    }`}
                  >
                    <div className="flex justify-between gap-2 font-bold">
                      <span>
                        {log.method} {log.endpoint} • {log.action} ({log.responseStatus ?? 'TIMEOUT'})
                      </span>
                      <span>{log.durationMs}ms</span>
                    </div>
                    {log.error && <div className="text-rose-300 mt-1">{log.error}</div>}
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      {log.reference} • {new Date(log.timestamp).toLocaleString()}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sync & Exact-Match Mapping Report Modal */}
      {showReportModal && mappingReport && (() => {
        const matchList = reportOnlyActive
          ? mappingReport.matched.filter((m) => m.isActive)
          : mappingReport.matched;
        const unmatchedList = reportOnlyActive
          ? mappingReport.unmatched.filter((u) => u.isActive)
          : mappingReport.unmatched;
        const ambigList = reportOnlyActive
          ? mappingReport.ambiguous.filter((a) => a.isActive)
          : mappingReport.ambiguous;

        const normNetUi = (raw: string) => {
          const s = String(raw || '').trim().toLowerCase();
          if (s.includes('mtn')) return 'MTN';
          if (s.includes('airtel')) return 'Airtel';
          if (s.includes('glo')) return 'Glo';
          if (s.includes('9mob') || s.includes('etisalat') || s === 't2') return '9mobile';
          return raw;
        };

        return (
          <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-700 rounded-3xl p-5 w-full max-w-5xl max-h-[88vh] flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-black text-white">
                    Inlomax /services Sync &amp; Exact-Match Report
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {mappingReport.environment.toUpperCase()} • {mappingReport.baseUrl}/services •{' '}
                    {new Date(mappingReport.syncedAt).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowReportModal(false)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Raw category counts returned by GET /services */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {([
                  ['airtime', mappingReport.rawCounts.airtime],
                  ['dataPlans', mappingReport.rawCounts.dataPlans],
                  ['cablePlans', mappingReport.rawCounts.cablePlans],
                  ['electricity', mappingReport.rawCounts.electricity],
                  ['education', mappingReport.rawCounts.education],
                ] as const).map(([label, count]) => (
                  <div key={label} className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2">
                    <div className="text-[10px] uppercase font-bold text-slate-400">{label}</div>
                    <div className="text-base font-black font-mono text-white">{count}</div>
                  </div>
                ))}
              </div>

              {/* Filter + Tabs + Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setReportTab('matched')}
                    className={`px-3 py-1 rounded-lg text-[11px] font-black cursor-pointer ${
                      reportTab === 'matched'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-950 text-slate-400 border border-slate-800'
                    }`}
                  >
                    Exact Matched ({matchList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportTab('unmatched')}
                    className={`px-3 py-1 rounded-lg text-[11px] font-black cursor-pointer ${
                      reportTab === 'unmatched'
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-950 text-slate-400 border border-slate-800'
                    }`}
                  >
                    Unmatched ({unmatchedList.length})
                  </button>
                  {ambigList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setReportTab('ambiguous')}
                      className={`px-3 py-1 rounded-lg text-[11px] font-black cursor-pointer ${
                        reportTab === 'ambiguous'
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-950 text-slate-400 border border-slate-800'
                      }`}
                    >
                      Ambiguous ({ambigList.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setReportOnlyActive((v) => !v)}
                    className="ml-2 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-slate-800 text-slate-200 cursor-pointer"
                  >
                    {reportOnlyActive ? 'Showing: Active Only' : 'Showing: All Plans'}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {canEdit && (
                    <button
                      type="button"
                      disabled={isSyncingServices || mappingReport.matched.length === 0}
                      onClick={() => handleSyncServices(true)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black cursor-pointer disabled:opacity-50"
                    >
                      Apply Exact Matches Only (IDs + Cost)
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-auto flex-1">
                {reportTab === 'matched' && (
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-950 text-slate-400 uppercase text-[10px] sticky top-0">
                      <tr>
                        <th className="p-2">App Plan</th>
                        <th className="p-2">Inlomax ID</th>
                        <th className="p-2">Inlomax Match</th>
                        <th className="p-2 text-right">Old Cost</th>
                        <th className="p-2 text-right">Inlomax Cost</th>
                        <th className="p-2 text-right">Sell Price</th>
                        <th className="p-2">Check</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {matchList.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-6 text-center text-slate-500">
                            No exact matches found for network + size + dataType + validity.
                          </td>
                        </tr>
                      ) : (
                        matchList.map((m) => (
                          <tr key={m.planId} className="hover:bg-slate-800/40">
                            <td className="p-2 font-bold text-white">
                              {m.network} {m.planName} ({m.dataType} • {m.validity})
                              {!m.isActive && <span className="ml-1 text-[9px] text-slate-500">[Hidden]</span>}
                            </td>
                            <td className="p-2 font-mono font-black text-emerald-300">#{m.inlomaxServiceId}</td>
                            <td className="p-2 text-slate-300">
                              {m.inlomaxName} • {m.inlomaxDataType} • {m.inlomaxValidity}
                            </td>
                            <td className="p-2 text-right font-mono text-slate-400">₦{m.currentCost.toLocaleString()}</td>
                            <td className="p-2 text-right font-mono font-bold text-white">₦{m.inlomaxAmount.toLocaleString()}</td>
                            <td className="p-2 text-right font-mono text-sky-300">₦{m.sellingPrice.toLocaleString()}</td>
                            <td className="p-2">
                              {m.belowCost ? (
                                <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 font-black text-[9px]">
                                  BELOW COST
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-bold text-[9px]">
                                  OK
                                </span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                )}

                {reportTab === 'unmatched' && (
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-950 text-slate-400 uppercase text-[10px] sticky top-0">
                      <tr>
                        <th className="p-2">App Plan</th>
                        <th className="p-2">Reason</th>
                        <th className="p-2">Pick Synced Inlomax Service</th>
                        <th className="p-2 text-right">Save</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {unmatchedList.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="p-6 text-center text-slate-500">
                            No unmatched plans.
                          </td>
                        </tr>
                      ) : (
                        unmatchedList.map((u) => {
                          const netOptions = (servicesCatalog?.dataPlans || []).filter(
                            (s) => normNetUi(s.network) === u.network
                          );
                          const selected =
                            manualPickIds[u.planId] !== undefined
                              ? manualPickIds[u.planId]
                              : u.currentServiceId || '';
                          return (
                            <tr key={u.planId} className="hover:bg-slate-800/40">
                              <td className="p-2 font-bold text-white whitespace-nowrap">
                                {u.network} {u.planName} ({u.dataType} • {u.validity})
                                <div className="text-[10px] font-mono text-slate-400">
                                  Sell: ₦{u.sellingPrice.toLocaleString()}
                                </div>
                              </td>
                              <td className="p-2 text-amber-300 text-[10px]">{u.reason}</td>
                              <td className="p-2">
                                <select
                                  value={selected}
                                  onChange={(e) =>
                                    setManualPickIds((prev) => ({ ...prev, [u.planId]: e.target.value }))
                                  }
                                  className="w-full max-w-sm px-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-[10px] text-white"
                                >
                                  <option value="">-- Leave Unmatched (blank) --</option>
                                  {netOptions.map((opt) => (
                                    <option key={opt.serviceID} value={opt.serviceID}>
                                      #{opt.serviceID} — {opt.dataPlan} ({opt.dataType} • {opt.validity}) @ ₦{opt.amount}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-2 text-right">
                                <button
                                  type="button"
                                  disabled={!canEdit || savingPickId === u.planId}
                                  onClick={() => handleManualPickSave(u.planId, selected)}
                                  className="px-2.5 py-1 rounded-lg bg-[#AF2EBF] hover:bg-[#9625A4] text-white text-[10px] font-black cursor-pointer disabled:opacity-50"
                                >
                                  {savingPickId === u.planId ? 'Saving...' : 'Save'}
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                )}

                {reportTab === 'ambiguous' && (
                  <div className="space-y-2 p-2">
                    {ambigList.map((a) => (
                      <div key={a.planId} className="p-3 rounded-xl bg-slate-950 border border-rose-500/40 text-xs">
                        <div className="font-bold text-white">
                          {a.network} {a.planName} ({a.dataType} • {a.validity})
                        </div>
                        <div className="text-[10px] text-slate-400 mt-1">
                          Multiple exact matches — pick manually:
                        </div>
                        <div className="flex flex-wrap gap-2 mt-2">
                          {a.candidates.map((c) => (
                            <button
                              key={c.serviceID}
                              type="button"
                              onClick={() => handleManualPickSave(a.planId, c.serviceID)}
                              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-emerald-700 text-white text-[10px] font-mono cursor-pointer"
                            >
                              #{c.serviceID} {c.dataPlan} @ ₦{c.amount}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
