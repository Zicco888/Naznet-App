import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import {
  ArrowLeft,
  Clock,
  Contact,
  Phone,
  CheckCircle2,
  Loader2,
  AlertTriangle,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { NetworkType, DataPlan } from '../../types';
import { NETWORKS } from '../../data/mockData';
import {
  PocketBaseDataPlan,
  subscribeToPocketBaseDataPlans,
  sortValidities,
} from '../../lib/dataPlansPocketBase';
import { TransactionPinModal } from '../common/TransactionPinModal';
import { hasUserPin } from '../../utils/pinStorage';
import {
  fetchServerDataPlans,
  generateDataPurchaseReference,
  fetchVtuServicesStatus,
} from '../../lib/plusOneData';
import {
  VtugateClientPlan,
  ProvidersStatusResponse,
  fetchProvidersStatus,
  fetchVtugateDataPlans,
  purchaseVtugateData,
  generateVtugateReference,
} from '../../lib/vtugate';

const BUY_DATA_CACHE_KEY = 'naznet_cached_buy_data_plans_v1';

function readCachedBuyDataPlans(): PocketBaseDataPlan[] {
  try {
    const raw = localStorage.getItem(BUY_DATA_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed?.plans) ? parsed.plans : Array.isArray(parsed) ? parsed : [];
    return list.filter((p: any) => p && p.isActive !== false && Number(p.sellingPrice) > 0);
  } catch {
    return [];
  }
}

function writeCachedBuyDataPlans(plans: PocketBaseDataPlan[]) {
  try {
    if (plans.length > 0) {
      localStorage.setItem(
        BUY_DATA_CACHE_KEY,
        JSON.stringify({ updatedAt: new Date().toISOString(), plans })
      );
    }
  } catch {
    // ignore storage quota error
  }
}

function detectNigerianNetwork(rawPhone: string): NetworkType | null {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length < 4) return null;
  const p4 = digits.slice(0, 4);
  const p5 = digits.slice(0, 5);
  if (
    [
      '0803',
      '0806',
      '0703',
      '0706',
      '0813',
      '0816',
      '0810',
      '0814',
      '0903',
      '0906',
      '0913',
      '0916',
      '0704',
    ].includes(p4) ||
    ['07025', '07026'].includes(p5)
  ) {
    return 'MTN';
  }
  if (
    ['0802', '0808', '0708', '0812', '0701', '0902', '0901', '0904', '0907', '0912', '0911'].includes(
      p4
    )
  ) {
    return 'Airtel';
  }
  if (['0805', '0807', '0705', '0815', '0811', '0905', '0915'].includes(p4)) {
    return 'Glo';
  }
  if (['0809', '0818', '0817', '0909', '0908'].includes(p4)) {
    return '9mobile';
  }
  return null;
}

function sortDataTypes(types: string[], preferredOrder: string[]): string[] {
  const found = new Map<string, string>();
  for (const t of types) {
    const clean = String(t || 'SME').trim() || 'SME';
    const key = clean.toLowerCase();
    if (!found.has(key)) found.set(key, clean);
  }
  return Array.from(found.values()).sort((a, b) => {
    const ia = preferredOrder.indexOf(a.toLowerCase());
    const ib = preferredOrder.indexOf(b.toLowerCase());
    const ra = ia === -1 ? 50 : ia;
    const rb = ib === -1 ? 50 : ib;
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b);
  });
}

function getReliabilityStyle(color: 'green' | 'orange' | 'red') {
  if (color === 'red') {
    return {
      dot: 'bg-rose-500',
      text: 'text-rose-700',
      bg: 'bg-rose-50 border-rose-200',
    };
  }
  if (color === 'orange') {
    return {
      dot: 'bg-amber-500',
      text: 'text-amber-700',
      bg: 'bg-amber-50 border-amber-200',
    };
  }
  return {
    dot: 'bg-emerald-500',
    text: 'text-emerald-700',
    bg: 'bg-emerald-50 border-emerald-200',
  };
}

export const BuyDataScreen: React.FC = () => {
  const { user, goBack, navigateTo, purchaseData, fetchUserTransactionsFromSupabase } = useApp();

  // ========== COMMON TOP INPUTS (shared by BOTH widgets) ==========
  const [selectedNetwork, setSelectedNetwork] = useState<NetworkType>('MTN');
  const [phoneNumber, setPhoneNumber] = useState(
    () => user.phoneNumber || (user as any).phone || ''
  );
  const [isDataServiceLive, setIsDataServiceLive] = useState(true);
  const [providerStatus, setProviderStatus] = useState<ProvidersStatusResponse | null>(null);

  // ========== WIDGET 1: PLUSONEDATA STATE (SEPARATE) ==========
  const [p1Plans, setP1Plans] = useState<PocketBaseDataPlan[]>(() => readCachedBuyDataPlans());
  const [p1Loading, setP1Loading] = useState(() => readCachedBuyDataPlans().length === 0);
  const [p1DataType, setP1DataType] = useState<string>('SME');
  const [p1Validity, setP1Validity] = useState<string>('All');
  const [p1SelectedPlanId, setP1SelectedPlanId] = useState<string>('');
  const [p1Processing, setP1Processing] = useState(false);
  const [p1ErrorMsg, setP1ErrorMsg] = useState<string | null>(null);
  const [p1RefundNotice, setP1RefundNotice] = useState<string | null>(null);
  const [p1PendingRef, setP1PendingRef] = useState<string | null>(null);

  // ========== WIDGET 2: VTUGATE MANAGED MODE STATE (SEPARATE) ==========
  const [vgPlans, setVgPlans] = useState<VtugateClientPlan[]>([]);
  const [vgLoading, setVgLoading] = useState(true);
  const [vgDataType, setVgDataType] = useState<string>('SME');
  const [vgValidity, setVgValidity] = useState<string>('All');
  const [vgSelectedPlanId, setVgSelectedPlanId] = useState<string>('');
  const [vgProcessing, setVgProcessing] = useState(false);
  const [vgErrorMsg, setVgErrorMsg] = useState<string | null>(null);
  const [vgSuccessMsg, setVgSuccessMsg] = useState<string | null>(null);
  const [vgPendingRef, setVgPendingRef] = useState<string | null>(null);

  // ========== SHARED PIN CONFIRMATION MODAL STATE ==========
  const [showPinModal, setShowPinModal] = useState(false);
  const [pendingOrder, setPendingOrder] = useState<{
    provider: 'plusonedata' | 'vtugate';
    network: NetworkType;
    planLabel: string;
    dataType: string;
    validity: string;
    phone: string;
    amount: number;
    reference: string;
    plusonePayload?: DataPlan;
    vtugatePlan?: VtugateClientPlan;
  } | null>(null);

  const loadAllProviderData = useCallback(async () => {
    try {
      const [statusRes, p1Res, vgRes] = await Promise.all([
        fetchProvidersStatus(),
        fetchServerDataPlans(),
        fetchVtugateDataPlans(),
      ]);

      if (statusRes) {
        setProviderStatus(statusRes);
      }

      if (p1Res && p1Res.plans.length > 0) {
        const activeDbPlans: PocketBaseDataPlan[] = p1Res.plans
          .filter((p) => p.isActive !== false && Number(p.sellingPrice) > 0)
          .map((p) => {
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
            };
          });
        setP1Plans(activeDbPlans);
        writeCachedBuyDataPlans(activeDbPlans);
      } else if (p1Res && p1Res.success && p1Res.lastSyncedCount > 0) {
        setP1Plans([]);
      }

      if (vgRes) {
        setVgPlans(vgRes.plans.filter((p) => p.provider === 'vtugate' && p.isActive !== false));
      }
    } finally {
      setP1Loading(false);
      setVgLoading(false);
    }
  }, []);

  // Retry prefill support
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('naznet_retry_data_tx');
      if (!raw) return;
      sessionStorage.removeItem('naznet_retry_data_tx');
      const parsed = JSON.parse(raw);
      if (parsed?.network && ['MTN', 'Airtel', 'Glo', '9mobile'].includes(parsed.network)) {
        setSelectedNetwork(parsed.network as NetworkType);
      }
      if (parsed?.planType && typeof parsed.planType === 'string') {
        setP1DataType(parsed.planType);
        setVgDataType(parsed.planType);
      }
      if (parsed?.phone && typeof parsed.phone === 'string') {
        setPhoneNumber(parsed.phone.replace(/\D/g, ''));
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadAllProviderData();
    fetchVtuServicesStatus().then((st) => {
      setIsDataServiceLive(st.services.data !== false);
    });

    const handleUpdate = () => {
      try {
        localStorage.removeItem(BUY_DATA_CACHE_KEY);
      } catch {
        // ignore
      }
      loadAllProviderData();
    };
    window.addEventListener('naznet_data_plans_updated', handleUpdate);
    window.addEventListener('naznet_pricing_updated', handleUpdate);
    const unsubscribe = subscribeToPocketBaseDataPlans(() => {
      loadAllProviderData();
    });

    return () => {
      window.removeEventListener('naznet_data_plans_updated', handleUpdate);
      window.removeEventListener('naznet_pricing_updated', handleUpdate);
      unsubscribe();
    };
  }, [loadAllProviderData]);

  // Phone auto-detect & validation (shared)
  const cleanPhoneDigits = useMemo(() => phoneNumber.replace(/\D/g, ''), [phoneNumber]);
  const detectedNetwork = useMemo(() => detectNigerianNetwork(phoneNumber), [phoneNumber]);
  const isPhoneValid = /^0[789][01]\d{8}$/.test(cleanPhoneDigits);
  const showPhoneError = cleanPhoneDigits.length > 0 && !isPhoneValid;

  const handlePhoneChange = useCallback((value: string) => {
    setPhoneNumber(value);
    const detected = detectNigerianNetwork(value);
    if (detected) {
      setSelectedNetwork(detected);
    }
  }, []);

  // ========== WIDGET 1 (PLUSONEDATA) DERIVED FILTERS ==========
  const p1Enabled = providerStatus ? providerStatus.plusonedata.enabled : true;
  const p1Online = providerStatus ? providerStatus.plusonedata.online : true;

  const p1AvailableTypes = useMemo(() => {
    const types = p1Plans
      .filter((p) => p.network.toUpperCase() === selectedNetwork.toUpperCase())
      .map((p) => p.type || 'SME');
    const sorted = sortDataTypes(types, [
      'sme',
      'sme2',
      'gifting',
      'corporate',
      'awoof',
      'cg',
      'cg lite',
      'data coupon',
      'data share',
    ]);
    return sorted.length > 0 ? sorted : ['SME', 'Gifting', 'Data Share'];
  }, [p1Plans, selectedNetwork]);

  useEffect(() => {
    if (
      p1AvailableTypes.length > 0 &&
      !p1AvailableTypes.some((t) => t.toLowerCase() === p1DataType.toLowerCase())
    ) {
      setP1DataType(p1AvailableTypes[0]);
    }
  }, [p1AvailableTypes, p1DataType]);

  const p1TypePlans = useMemo(
    () =>
      p1Plans.filter(
        (p) =>
          p.network.toUpperCase() === selectedNetwork.toUpperCase() &&
          p.type.toUpperCase() === p1DataType.toUpperCase()
      ),
    [p1Plans, selectedNetwork, p1DataType]
  );

  const p1Validities = useMemo(
    () => ['All', ...sortValidities(p1TypePlans.map((p) => p.validity || '30 Days'))],
    [p1TypePlans]
  );

  useEffect(() => {
    setP1Validity('All');
  }, [selectedNetwork, p1DataType]);

  const p1FilteredPlans = useMemo(() => {
    if (p1Validity === 'All') return p1TypePlans;
    const clean = p1Validity.trim().toLowerCase();
    return p1TypePlans.filter((p) => (p.validity || '30 Days').trim().toLowerCase() === clean);
  }, [p1TypePlans, p1Validity]);

  useEffect(() => {
    if (p1FilteredPlans.length > 0) {
      if (!p1FilteredPlans.some((p) => String(p.id) === String(p1SelectedPlanId))) {
        const pref =
          p1FilteredPlans.find((p) => p.size.toUpperCase() === '2GB') || p1FilteredPlans[0];
        setP1SelectedPlanId(pref.id);
      }
    }
  }, [p1FilteredPlans, p1SelectedPlanId]);

  const p1ActivePlan = useMemo(
    () =>
      p1FilteredPlans.find((p) => String(p.id) === String(p1SelectedPlanId)) || p1FilteredPlans[0],
    [p1FilteredPlans, p1SelectedPlanId]
  );

  const p1InsufficientBalance =
    !p1ActivePlan
      ? false
      : user.walletBalance <= 0 || user.walletBalance < p1ActivePlan.sellingPrice;

  // ========== WIDGET 2 (VTUGATE MANAGED MODE) DERIVED FILTERS ==========
  const vgEnabled = providerStatus ? providerStatus.vtugate.enabled : true;
  const vgConfigured = providerStatus ? providerStatus.vtugate.configured : false;
  const vgBalance = providerStatus ? providerStatus.vtugate.balance : null;
  const vgBalanceHealthy = providerStatus ? providerStatus.vtugate.balanceHealthy : false;

  const vgAvailableTypes = useMemo(() => {
    const types = vgPlans
      .filter((p) => p.network.toUpperCase() === selectedNetwork.toUpperCase())
      .map((p) => p.type || 'SME');
    const sorted = sortDataTypes(types, ['sme', 'sme2', 'gifting', 'dg', 'cg', 'awoof']);
    return sorted.length > 0 ? sorted : ['SME', 'SME2', 'Gifting', 'DG', 'Awoof'];
  }, [vgPlans, selectedNetwork]);

  useEffect(() => {
    if (
      vgAvailableTypes.length > 0 &&
      !vgAvailableTypes.some((t) => t.toLowerCase() === vgDataType.toLowerCase())
    ) {
      setVgDataType(vgAvailableTypes[0]);
    }
  }, [vgAvailableTypes, vgDataType]);

  const vgTypePlans = useMemo(
    () =>
      vgPlans.filter(
        (p) =>
          p.network.toUpperCase() === selectedNetwork.toUpperCase() &&
          p.type.toUpperCase() === vgDataType.toUpperCase()
      ),
    [vgPlans, selectedNetwork, vgDataType]
  );

  const vgValidities = useMemo(
    () => ['All', ...sortValidities(vgTypePlans.map((p) => p.validity || '30 Days'))],
    [vgTypePlans]
  );

  useEffect(() => {
    setVgValidity('All');
  }, [selectedNetwork, vgDataType]);

  const vgFilteredPlans = useMemo(() => {
    if (vgValidity === 'All') return vgTypePlans;
    const clean = vgValidity.trim().toLowerCase();
    return vgTypePlans.filter((p) => (p.validity || '30 Days').trim().toLowerCase() === clean);
  }, [vgTypePlans, vgValidity]);

  useEffect(() => {
    if (vgFilteredPlans.length > 0) {
      if (!vgFilteredPlans.some((p) => String(p.id) === String(vgSelectedPlanId))) {
        setVgSelectedPlanId(vgFilteredPlans[0].id);
      }
    }
  }, [vgFilteredPlans, vgSelectedPlanId]);

  const vgActivePlan = useMemo(
    () =>
      vgFilteredPlans.find((p) => String(p.id) === String(vgSelectedPlanId)) || vgFilteredPlans[0],
    [vgFilteredPlans, vgSelectedPlanId]
  );

  const vgInsufficientBalance =
    !vgActivePlan
      ? false
      : user.walletBalance <= 0 || user.walletBalance < vgActivePlan.vtugatePrice;

  // ========== HANDLERS: STRICTLY SEPARATE, ZERO AUTO-FAILOVER ==========
  const handleBuyViaPlusOne = () => {
    setP1ErrorMsg(null);
    setP1RefundNotice(null);
    if (!p1ActivePlan) {
      setP1ErrorMsg('Select a PlusOneData plan first.');
      return;
    }
    if (!isPhoneValid) {
      setP1ErrorMsg('Enter valid 11-digit number.');
      return;
    }
    if (user.walletBalance <= 0 || user.walletBalance < p1ActivePlan.sellingPrice) {
      setP1ErrorMsg('Insufficient Funds');
      return;
    }
    const userPhone = user.phoneNumber || user.id || '08160334590';
    if (!user.pin && !hasUserPin(userPhone)) {
      navigateTo('set_pin');
      return;
    }
    const orderRef =
      p1PendingRef &&
      pendingOrder?.provider === 'plusonedata' &&
      pendingOrder?.plusonePayload?.id === String(p1ActivePlan.id) &&
      pendingOrder?.phone === cleanPhoneDigits
        ? p1PendingRef
        : generateDataPurchaseReference();
    setP1PendingRef(orderRef);

    const displayLabel = p1ActivePlan.displayName || p1ActivePlan.size;
    setPendingOrder({
      provider: 'plusonedata',
      network: selectedNetwork,
      planLabel: displayLabel,
      dataType: p1DataType,
      validity: p1ActivePlan.validity || '30 Days',
      phone: cleanPhoneDigits,
      amount: p1ActivePlan.sellingPrice,
      reference: orderRef,
      plusonePayload: {
        id: String(p1ActivePlan.id),
        network: selectedNetwork,
        planType: p1DataType,
        type: p1DataType,
        size: displayLabel,
        price: p1ActivePlan.sellingPrice,
        providerCost: p1ActivePlan.providerCost,
        validity: p1ActivePlan.validity || '30 Days',
      },
    });
    setShowPinModal(true);
  };

  const handleBuyViaVtugate = () => {
    setVgErrorMsg(null);
    setVgSuccessMsg(null);
    if (!vgActivePlan) {
      setVgErrorMsg('Select a VTUGate plan first.');
      return;
    }
    if (!vgConfigured) {
      setVgErrorMsg('VTUGate API key is not configured on the server yet.');
      return;
    }
    if (!isPhoneValid) {
      setVgErrorMsg('Enter valid 11-digit number.');
      return;
    }
    if (user.walletBalance <= 0 || user.walletBalance < vgActivePlan.vtugatePrice) {
      setVgErrorMsg('Insufficient Funds');
      return;
    }
    const userPhone = user.phoneNumber || user.id || '08160334590';
    if (!user.pin && !hasUserPin(userPhone)) {
      navigateTo('set_pin');
      return;
    }
    const orderRef =
      vgPendingRef &&
      pendingOrder?.provider === 'vtugate' &&
      pendingOrder?.vtugatePlan?.id === vgActivePlan.id &&
      pendingOrder?.phone === cleanPhoneDigits
        ? vgPendingRef
        : generateVtugateReference();
    setVgPendingRef(orderRef);

    setPendingOrder({
      provider: 'vtugate',
      network: selectedNetwork,
      planLabel: vgActivePlan.displayName || vgActivePlan.size,
      dataType: vgDataType,
      validity: vgActivePlan.validity || '30 Days',
      phone: cleanPhoneDigits,
      amount: vgActivePlan.vtugatePrice,
      reference: orderRef,
      vtugatePlan: vgActivePlan,
    });
    setShowPinModal(true);
  };

  const executePendingOrder = async () => {
    setShowPinModal(false);
    if (!pendingOrder) return;

    if (pendingOrder.provider === 'plusonedata' && pendingOrder.plusonePayload) {
      setP1Processing(true);
      setP1ErrorMsg(null);
      setP1RefundNotice(null);
      try {
        const result = await purchaseData(
          pendingOrder.network,
          pendingOrder.plusonePayload,
          pendingOrder.phone,
          pendingOrder.reference
        );
        if (result.success) {
          setP1PendingRef(null);
          return;
        }
        if (result.refunded || result.status === 'failed' || result.code === 'INSUFFICIENT_FUNDS') {
          setP1PendingRef(null);
        }
        // NEVER auto-try VTUGate! Show error strictly inside Widget 1.
        const detail = result.message || 'Provider rejected order';
        if (result.refunded) {
          setP1RefundNotice(
            `PlusOneData failed, try VTUGate below. (${detail})`
          );
        } else {
          setP1ErrorMsg(`PlusOneData failed, try VTUGate below. (${detail})`);
        }
      } catch {
        setP1ErrorMsg(
          'PlusOneData failed, try VTUGate below. (Network error — tap Buy Now to retry safely.)'
        );
      } finally {
        setP1Processing(false);
      }
      return;
    }

    if (pendingOrder.provider === 'vtugate' && pendingOrder.vtugatePlan) {
      setVgProcessing(true);
      setVgErrorMsg(null);
      setVgSuccessMsg(null);
      try {
        const result = await purchaseVtugateData({
          planId: pendingOrder.vtugatePlan.id,
          providerPlanId: pendingOrder.vtugatePlan.providerPlanId,
          phone: pendingOrder.phone,
          reference: pendingOrder.reference,
        });
        if (user.id) {
          fetchUserTransactionsFromSupabase(user.id, user.phoneNumber, { force: true });
        }
        if (typeof result.newBalance === 'number') {
          try {
            window.dispatchEvent(
              new CustomEvent('naznet_wallet_credited', {
                detail: { newBalance: result.newBalance },
              })
            );
          } catch {
            // ignore
          }
        }
        if (result.success) {
          setVgPendingRef(null);
          setVgSuccessMsg(result.message || 'Delivered via VTUGate');
          return;
        }
        setVgPendingRef(null);
        setVgErrorMsg(result.message || 'VTUGate purchase failed.');
      } catch {
        setVgErrorMsg('Network error while calling VTUGate Managed Mode.');
      } finally {
        setVgProcessing(false);
      }
    }
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Top Header Bar */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button
          onClick={goBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Buy Data</h1>
        <button
          onClick={() => navigateTo('transactions')}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition cursor-pointer"
          title="History"
        >
          <Clock className="w-5 h-5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 pb-8">
        {/* ==================== TOP COMMON SECTION (SHARED BY BOTH WIDGETS) ==================== */}
        <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs space-y-4">
          {/* Select Network */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-bold text-slate-800">Select Network</label>
              <span className="text-[11px] font-bold text-[#4F2EBF] flex items-center gap-1">
                <Wallet className="w-3.5 h-3.5" />
                <span>
                  ₦{user.walletBalance.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
                </span>
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2.5">
              {NETWORKS.map((net) => {
                const isSelected = selectedNetwork === net.id;
                return (
                  <button
                    key={net.id}
                    type="button"
                    onClick={() => setSelectedNetwork(net.id)}
                    className={`relative flex flex-col items-center justify-center py-3 px-1 rounded-2xl transition-all shadow-xs cursor-pointer ${
                      isSelected
                        ? 'ring-2 ring-[#4F2EBF] ring-offset-2 scale-[1.03] shadow-md'
                        : 'opacity-90 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: net.bg }}
                  >
                    <div className="w-8 h-8 rounded-full flex items-center justify-center mb-1">
                      {net.id === 'MTN' && (
                        <div className="w-7 h-7 rounded-full bg-black text-[#FFCC00] flex items-center justify-center font-black text-[9px] tracking-tighter border border-black">
                          MTN
                        </div>
                      )}
                      {net.id === 'Airtel' && (
                        <div className="w-7 h-7 rounded-full bg-white text-[#ED1C24] flex items-center justify-center font-black text-[10px]">
                          airtel
                        </div>
                      )}
                      {net.id === 'Glo' && (
                        <div className="w-7 h-7 rounded-full bg-white text-[#23A849] flex items-center justify-center font-black text-[11px]">
                          glo
                        </div>
                      )}
                      {net.id === '9mobile' && (
                        <div className="w-7 h-7 rounded-full bg-white text-[#006937] flex items-center justify-center font-black text-[9px]">
                          9mob
                        </div>
                      )}
                    </div>
                    <span className="text-[11px] font-black tracking-tight" style={{ color: net.color }}>
                      {net.name}
                    </span>
                    {isSelected && (
                      <div className="absolute -top-1.5 -right-1 bg-[#4F2EBF] text-white rounded-full p-0.5 shadow">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Phone Number (directly below Select Network, controls BOTH widgets) */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-bold text-slate-800">Phone Number</label>
              {detectedNetwork && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>{detectedNetwork}</span>
                </span>
              )}
            </div>
            <div className="relative flex items-center">
              <div className="absolute left-3.5 flex items-center gap-1 text-slate-400">
                <Phone className="w-4 h-4" />
              </div>
              <input
                type="tel"
                placeholder="08012345678"
                value={phoneNumber}
                onChange={(e) => handlePhoneChange(e.target.value)}
                className="w-full pl-10 pr-11 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:bg-white focus:border-[#4F2EBF] focus:ring-1 focus:ring-[#4F2EBF]"
              />
              <button
                type="button"
                onClick={() => handlePhoneChange('08012345678')}
                className="absolute right-3 text-slate-400 hover:text-[#4F2EBF] p-1 cursor-pointer"
                title="Recent Contacts"
              >
                <Contact className="w-4 h-4" />
              </button>
            </div>
            {showPhoneError && (
              <p className="text-[11px] font-bold text-rose-600 mt-1">
                Enter valid 11-digit number
              </p>
            )}
            <div className="flex items-center gap-2 mt-1.5">
              <span className="text-[10px] text-slate-400 font-medium">Quick:</span>
              {['08012345678', '08034567890', '08123456789'].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => handlePhoneChange(num)}
                  className="text-[10px] font-mono font-semibold text-[#4F2EBF] bg-purple-50 hover:bg-purple-100 px-2 py-0.5 rounded-md cursor-pointer"
                >
                  {num.slice(-4)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {!isDataServiceLive && (
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold text-center">
            Buy Data is temporarily turned OFF by Admin. Please check back shortly.
          </div>
        )}

        {!p1Enabled && !vgEnabled && (
          <div className="p-5 rounded-3xl bg-slate-100 border border-slate-200 text-center text-xs font-bold text-slate-600">
            All data providers are currently disabled by Admin. Please check back shortly.
          </div>
        )}

        {/* ==================== WIDGET 1: PLUSONEDATA (PRIMARY — SEPARATE) ==================== */}
        {p1Enabled && (
          <section className="rounded-3xl bg-white border-2 border-purple-200 shadow-sm overflow-hidden">
            {/* Purple Title Bar */}
            <div className="bg-gradient-to-r from-[#5B21B6] via-[#7C3AED] to-[#AF2EBF] px-4 py-3 flex items-center justify-between gap-2 text-white">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/50 ${
                    p1Online ? 'bg-emerald-400' : 'bg-rose-500'
                  }`}
                  title={p1Online ? 'PlusOneData API Online' : 'PlusOneData API Offline'}
                />
                <h2 className="text-xs font-black tracking-tight truncate">
                  PlusOneData - Fast Delivery
                </h2>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-white/20 text-[9px] font-black tracking-wider uppercase shrink-0">
                PRIMARY
              </span>
            </div>

            <div className="p-4 space-y-3.5">
              {/* PlusOneData Data Type Tabs */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Select Data Type
                </label>
                <div className="flex items-center gap-1.5 bg-purple-50/80 p-1 rounded-2xl overflow-x-auto no-scrollbar">
                  {p1AvailableTypes.map((type) => {
                    const isActive = p1DataType.toLowerCase() === type.toLowerCase();
                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setP1DataType(type)}
                        className={`flex-1 min-w-[78px] px-2.5 py-2 rounded-xl text-[11px] font-bold transition whitespace-nowrap cursor-pointer ${
                          isActive
                            ? 'bg-[#7C3AED] text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {type}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* PlusOneData Validity */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[11px] font-bold text-slate-700">Validity</label>
                  <span className="text-[10px] font-bold text-[#7C3AED]">
                    {p1Loading ? 'Loading...' : `${p1FilteredPlans.length} Plans`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  {p1Validities.map((val) => {
                    const isActive = p1Validity.toLowerCase() === val.toLowerCase();
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setP1Validity(val)}
                        className={`shrink-0 px-2.5 py-1 rounded-xl text-[10px] font-bold border transition cursor-pointer ${
                          isActive
                            ? 'bg-[#7C3AED] text-white border-[#7C3AED]'
                            : 'bg-white text-slate-600 border-slate-200 hover:border-purple-300'
                        }`}
                      >
                        {val}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* PlusOneData Plan Cards */}
              {p1FilteredPlans.length === 0 ? (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 text-center text-[11px] text-slate-500">
                  No active PlusOneData {selectedNetwork} {p1DataType} plans found.
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {p1FilteredPlans.map((plan) => {
                    const isSelected = String(p1ActivePlan?.id) === String(plan.id);
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => {
                          setP1SelectedPlanId(plan.id);
                          setP1ErrorMsg(null);
                          setP1RefundNotice(null);
                        }}
                        className={`flex flex-col items-center justify-center py-3 px-1.5 rounded-2xl border transition text-center cursor-pointer ${
                          isSelected
                            ? 'bg-[#7C3AED] text-white border-[#7C3AED] shadow-md shadow-purple-600/25 scale-[1.02]'
                            : 'bg-white text-slate-800 border-slate-200 hover:border-purple-300 hover:bg-purple-50/30'
                        }`}
                      >
                        <span
                          className={`text-xs font-black ${
                            isSelected ? 'text-white' : 'text-slate-900'
                          }`}
                        >
                          {plan.displayName || plan.size}
                        </span>
                        <span
                          className={`text-[11px] font-extrabold mt-0.5 tabular-nums ${
                            isSelected ? 'text-purple-100' : 'text-[#7C3AED]'
                          }`}
                        >
                          ₦{plan.sellingPrice.toLocaleString()}
                        </span>
                        <span
                          className={`inline-flex items-center gap-0.5 text-[9px] mt-0.5 font-medium ${
                            isSelected ? 'text-purple-100/90' : 'text-slate-400'
                          }`}
                        >
                          <Clock className="w-2.5 h-2.5 shrink-0" />
                          <span>{plan.validity || '30 Days'}</span>
                        </span>
                        <span
                          className={`mt-1 px-1.5 py-0.5 rounded text-[8px] font-black uppercase ${
                            isSelected
                              ? 'bg-white/20 text-white'
                              : 'bg-purple-100 text-purple-700'
                          }`}
                        >
                          PlusOneData
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Widget 1 Error / Refund Alerts (NEVER auto-tries VTUGate!) */}
              {p1RefundNotice && (
                <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 space-y-1">
                  <p className="text-[11px] font-black text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>PlusOneData failed, try VTUGate below</span>
                  </p>
                  <p className="text-[11px] font-medium text-amber-800">{p1RefundNotice}</p>
                </div>
              )}

              {(p1ErrorMsg || p1InsufficientBalance) && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 space-y-2">
                  <p className="text-[11px] font-bold text-rose-700">
                    {p1InsufficientBalance
                      ? 'Insufficient Funds — Fund Wallet'
                      : p1ErrorMsg}
                  </p>
                  {p1InsufficientBalance && (
                    <button
                      type="button"
                      onClick={() => navigateTo('fund_wallet')}
                      className="w-full py-2 rounded-xl bg-[#7C3AED] text-white font-bold text-[11px] cursor-pointer"
                    >
                      Fund Wallet Now
                    </button>
                  )}
                </div>
              )}

              {/* Widget 1 Buy Now Button */}
              <button
                type="button"
                onClick={handleBuyViaPlusOne}
                disabled={
                  p1Processing ||
                  !p1ActivePlan ||
                  p1InsufficientBalance ||
                  !isDataServiceLive ||
                  !isPhoneValid
                }
                className="w-full h-[48px] rounded-2xl bg-gradient-to-r from-[#6D28D9] to-[#AF2EBF] hover:opacity-95 text-white font-bold text-xs shadow-md shadow-purple-600/25 active:scale-[0.99] transition flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {p1Processing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Buying via PlusOneData...</span>
                  </>
                ) : (
                  <span>
                    Buy Now via PlusOneData
                    {p1ActivePlan ? ` - ₦${p1ActivePlan.sellingPrice.toLocaleString()}` : ''}
                  </span>
                )}
              </button>
            </div>
          </section>
        )}

        {/* ==================== WIDGET 2: VTUGATE MANAGED MODE (BACKUP — SEPARATE) ==================== */}
        {vgEnabled && (
          <section className="rounded-3xl bg-white border-2 border-slate-800/80 shadow-sm overflow-hidden">
            {/* Dark Blue / Black Title Bar */}
            <div className="bg-gradient-to-r from-[#0B1220] via-[#0F172A] to-[#1E3A8A] px-4 py-3 text-white space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white/40 ${
                      vgBalanceHealthy ? 'bg-emerald-400' : 'bg-rose-500'
                    }`}
                    title={
                      vgBalanceHealthy
                        ? 'VTUGate balance above ₦5,000'
                        : 'VTUGate balance low or offline'
                    }
                  />
                  <h2 className="text-xs font-black tracking-tight truncate">
                    VTUGate - Managed Mode
                  </h2>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-blue-500/30 border border-blue-400/50 text-[9px] font-black tracking-wider uppercase shrink-0">
                  BACKUP
                </span>
              </div>
              <div className="flex items-center justify-between text-[10px] text-blue-100/90">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-blue-300" />
                  <span>
                    VTUGate Balance:{' '}
                    {vgBalance !== null
                      ? `₦${vgBalance.toLocaleString('en-NG', { minimumFractionDigits: 2 })}`
                      : vgConfigured
                      ? 'Unavailable'
                      : 'Not configured'}
                  </span>
                </span>
                <span className={vgBalanceHealthy ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                  {!vgConfigured
                    ? 'Setup needed'
                    : vgBalanceHealthy
                    ? 'Healthy (>₦5k)'
                    : 'Low / Offline'}
                </span>
              </div>
            </div>

            <div className="p-4 space-y-3.5">
              {/* VTUGate Data Type Tabs */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Select Data Type
                </label>
                <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-2xl overflow-x-auto no-scrollbar">
                  {vgAvailableTypes.map((type) => {
                    const isActive = vgDataType.toLowerCase() === type.toLowerCase();
                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setVgDataType(type)}
                        className={`flex-1 min-w-[72px] px-2.5 py-2 rounded-xl text-[11px] font-bold transition whitespace-nowrap cursor-pointer ${
                          isActive
                            ? 'bg-[#1E3A8A] text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {type}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* VTUGate Validity */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[11px] font-bold text-slate-700">Validity</label>
                  <span className="text-[10px] font-bold text-[#1E3A8A]">
                    {vgLoading ? 'Loading...' : `${vgFilteredPlans.length} Plans`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  {vgValidities.map((val) => {
                    const isActive = vgValidity.toLowerCase() === val.toLowerCase();
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setVgValidity(val)}
                        className={`shrink-0 px-2.5 py-1 rounded-xl text-[10px] font-bold border transition cursor-pointer ${
                          isActive
                            ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                            : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
                        }`}
                      >
                        {val}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* VTUGate Plan Cards with Reliability Tags */}
              {vgFilteredPlans.length === 0 ? (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 text-center space-y-1">
                  <p className="text-[11px] font-bold text-slate-600">
                    No VTUGate {selectedNetwork} {vgDataType} plans synced yet.
                  </p>
                  <p className="text-[10px] text-slate-400">
                    {vgConfigured
                      ? 'Admin can click Sync Now on the VTUGate card to load plans.'
                      : 'VTUGate Managed Mode activates once Admin configures VTUGATE_API_KEY.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  {vgFilteredPlans.map((plan) => {
                    const isSelected = String(vgActivePlan?.id) === String(plan.id);
                    const relStyle = getReliabilityStyle(plan.reliabilityColor);
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => {
                          setVgSelectedPlanId(plan.id);
                          setVgErrorMsg(null);
                          setVgSuccessMsg(null);
                        }}
                        className={`flex flex-col items-start justify-between p-3 rounded-2xl border transition text-left cursor-pointer ${
                          isSelected
                            ? 'bg-[#0F172A] text-white border-[#1E3A8A] shadow-md'
                            : 'bg-white text-slate-800 border-slate-200 hover:border-blue-300 hover:bg-blue-50/20'
                        }`}
                      >
                        <div className="w-full flex items-start justify-between gap-1">
                          <span
                            className={`text-xs font-black ${
                              isSelected ? 'text-white' : 'text-slate-900'
                            }`}
                          >
                            {plan.displayName || plan.size}
                          </span>
                          <span
                            className={`text-xs font-black tabular-nums ${
                              isSelected ? 'text-blue-200' : 'text-[#1E3A8A]'
                            }`}
                          >
                            ₦{plan.vtugatePrice.toLocaleString()}
                          </span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 text-[9.5px] mt-1 font-medium ${
                            isSelected ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          <Clock className="w-2.5 h-2.5 shrink-0" />
                          <span>{plan.validity || '30 Days'}</span>
                        </span>
                        <span
                          className={`mt-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[9px] font-bold ${
                            isSelected
                              ? 'bg-white/15 border-white/25 text-white'
                              : `${relStyle.bg} ${relStyle.text}`
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${relStyle.dot}`} />
                          <span className="truncate">{plan.reliabilityLabel}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Reliability Warning for Selected Frequent-Issues Plan */}
              {vgActivePlan?.vtugateReliability === 'frequent_issues' && (
                <div className="p-2.5 rounded-2xl bg-rose-50 border border-rose-300 text-[11px] font-bold text-rose-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>
                    Warning: This plan currently has frequent delivery issues. Consider another
                    plan or PlusOneData above.
                  </span>
                </div>
              )}

              {vgSuccessMsg && (
                <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{vgSuccessMsg}</span>
                </div>
              )}

              {(vgErrorMsg || vgInsufficientBalance) && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 space-y-2">
                  <p className="text-[11px] font-bold text-rose-700">
                    {vgInsufficientBalance ? 'Insufficient Funds — Fund Wallet' : vgErrorMsg}
                  </p>
                  {vgInsufficientBalance && (
                    <button
                      type="button"
                      onClick={() => navigateTo('fund_wallet')}
                      className="w-full py-2 rounded-xl bg-[#1E3A8A] text-white font-bold text-[11px] cursor-pointer"
                    >
                      Fund Wallet Now
                    </button>
                  )}
                </div>
              )}

              {/* Widget 2 Buy Now Button */}
              <button
                type="button"
                onClick={handleBuyViaVtugate}
                disabled={
                  vgProcessing ||
                  !vgActivePlan ||
                  !vgConfigured ||
                  vgInsufficientBalance ||
                  !isDataServiceLive ||
                  !isPhoneValid
                }
                className="w-full h-[48px] rounded-2xl bg-gradient-to-r from-[#0F172A] to-[#1E3A8A] hover:opacity-95 text-white font-bold text-xs shadow-md active:scale-[0.99] transition flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {vgProcessing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Buying via VTUGate...</span>
                  </>
                ) : (
                  <span>
                    Buy Now via VTUGate
                    {vgActivePlan ? ` - ₦${vgActivePlan.vtugatePrice.toLocaleString()}` : ''}
                  </span>
                )}
              </button>
            </div>
          </section>
        )}
      </div>

      {/* Shared Transaction PIN Modal (routes strictly to the selected widget's provider) */}
      {pendingOrder && (
        <TransactionPinModal
          isOpen={showPinModal}
          onClose={() => setShowPinModal(false)}
          onSuccess={executePendingOrder}
          title={
            pendingOrder.provider === 'vtugate'
              ? 'Confirm VTUGate Purchase'
              : 'Confirm PlusOneData Purchase'
          }
          details={`${pendingOrder.network} ${pendingOrder.planLabel} (${pendingOrder.dataType}) • ${pendingOrder.validity} • Via ${
            pendingOrder.provider === 'vtugate' ? 'VTUGate (Managed)' : 'PlusOneData'
          }`}
          amount={pendingOrder.amount}
          recipient={pendingOrder.phone}
          network={pendingOrder.network}
        />
      )}
    </div>
  );
};
