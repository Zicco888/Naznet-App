import { buildStaffAuthHeaders } from './staffManagement';
import { getActiveEasyBuyStaffSession } from './easyBuyStaffApi';
import { pb, runPbRequest } from './pocketbaseClient';

export type ActiveDataProvider = 'inlomax' | 'manual';
export type InlomaxEnvironment = 'live' | 'sandbox';
export type InlomaxMarkupMode = 'percent' | 'fixed';

export interface ServerMergedDataPlan {
  id: string;
  pbRecordId?: string;
  network: 'MTN' | 'Airtel' | 'Glo' | '9mobile';
  size: string;
  displayName?: string;
  providerOriginalName?: string;
  isCustomName?: boolean;
  sizeMb: number;
  type: string;
  subtype?: string;
  validity: string;
  providerCost: number;
  sellingPrice: number;
  price: number;
  isActive: boolean;
  providerPlanId?: string;
  inlomaxServiceId?: string;
  inlomaxMatched?: boolean;
  inlomaxServiceManualOverride?: boolean;
  providerNetworkId?: number;
  providerSynced?: boolean;
}

export interface InlomaxPlansResponse {
  success: boolean;
  activeProvider: ActiveDataProvider;
  backupProvider: 'manual';
  providerConfigured: boolean;
  liveSynced: boolean;
  lastSyncedAt: string | null;
  lastSyncedCount: number;
  lastSyncStatus?: 'success' | 'failed' | 'aborted';
  lastSyncError: string | null;
  invalidKey?: boolean;
  cachedAt: string | null;
  providerPlansCount: number;
  discoveredDataTypes?: string[];
  dataTypesByNetwork?: Record<string, Record<string, number>>;
  sme2Found?: boolean;
  strict24hOnly?: boolean;
  plans: ServerMergedDataPlan[];
  message?: string;
}

export interface InlomaxBalanceResponse {
  success: boolean;
  configured: boolean;
  source: 'admin_vault' | 'env' | 'none';
  maskedKey: string;
  webhookSecretConfigured?: boolean;
  webhookSecretMasked?: string;
  webhookUrl?: string;
  environment?: InlomaxEnvironment;
  baseUrl?: string;
  online: boolean;
  invalidKey?: boolean;
  balance: number | null;
  funds?: number | null;
  lowBalance?: boolean;
  lowBalanceThreshold?: number;
  fetchedAt?: string;
  message?: string;
}

export interface InlomaxAirtimeService {
  serviceID: string;
  network: string;
  discount: number;
}

export interface InlomaxDataPlanService {
  serviceID: string;
  network: string;
  dataPlan: string;
  amount: number;
  validity: string;
  dataType: string;
}

export interface InlomaxCablePlanService {
  serviceID: string;
  cable: string;
  packageName: string;
  amount: number;
}

export interface InlomaxElectricityService {
  serviceID: string;
  disco: string;
}

export interface InlomaxEducationService {
  serviceID: string;
  exam: string;
  amount: number;
}

export interface InlomaxServicesCatalog {
  airtime: InlomaxAirtimeService[];
  dataPlans: InlomaxDataPlanService[];
  cablePlans: InlomaxCablePlanService[];
  electricity: InlomaxElectricityService[];
  education: InlomaxEducationService[];
  syncedAt: string | null;
}

export interface InlomaxSyncSuggestion {
  planId: string;
  planLabel: string;
  currentServiceId: string;
  suggestedServiceId: string;
  suggestedName: string;
  suggestedAmount: number;
  suggestedValidity: string;
  suggestedType: string;
  manualOverride: boolean;
}

export interface InlomaxCategoryCounts {
  airtime: number;
  dataPlans: number;
  cablePlans: number;
  electricity: number;
  education: number;
}

export interface InlomaxMatchedReportItem {
  planId: string;
  network: string;
  planName: string;
  dataType: string;
  validity: string;
  isActive: boolean;
  currentServiceId: string;
  inlomaxServiceId: string;
  inlomaxName: string;
  inlomaxDataType: string;
  inlomaxValidity: string;
  currentCost: number;
  inlomaxAmount: number;
  sellingPrice: number;
  belowCost: boolean;
  manualOverride: boolean;
}

export interface InlomaxAmbiguousReportItem {
  planId: string;
  network: string;
  planName: string;
  dataType: string;
  validity: string;
  isActive: boolean;
  candidates: Array<{
    serviceID: string;
    dataPlan: string;
    dataType: string;
    validity: string;
    amount: number;
  }>;
}

export interface InlomaxUnmatchedReportItem {
  planId: string;
  network: string;
  planName: string;
  dataType: string;
  validity: string;
  isActive: boolean;
  currentServiceId: string;
  currentCost: number;
  sellingPrice: number;
  reason: string;
}

export interface InlomaxMappingReport {
  environment: InlomaxEnvironment;
  baseUrl: string;
  syncedAt: string;
  rawCounts: InlomaxCategoryCounts;
  normalizedCounts: InlomaxCategoryCounts;
  matched: InlomaxMatchedReportItem[];
  ambiguous: InlomaxAmbiguousReportItem[];
  unmatched: InlomaxUnmatchedReportItem[];
  belowCostCount: number;
}

export interface InlomaxProviderConfigState {
  activeProvider: ActiveDataProvider;
  backupProvider: 'manual';
  environment: InlomaxEnvironment;
  baseUrl: string;
  configured: boolean;
  keySource: 'admin_vault' | 'env' | 'none';
  maskedKey: string;
  webhookSecretConfigured: boolean;
  webhookSecretMasked: string;
  webhookUrl: string;
  verifyCablePath: string;
  verifyElectricPath: string;
  markupMode: InlomaxMarkupMode;
  markupPercent: number;
  markupFixed: number;
  liveSynced: boolean;
  lastSyncedAt: string | null;
  lastSyncedCount: number;
  lastSyncError: string | null;
  servicesSyncedAt?: string | null;
  servicesCounts?: {
    airtime: number;
    dataPlans: number;
    cablePlans: number;
    electricity: number;
    education: number;
  };
  discoveredDataTypes?: string[];
  dataTypesByNetwork?: Record<string, Record<string, number>>;
  updatedAt: string;
  updatedBy: string;
}

export interface InlomaxApiLogEntry {
  id: string;
  timestamp: string;
  action: string;
  method: 'GET' | 'POST' | 'DELETE';
  endpoint: string;
  fullUrl?: string;
  environment?: InlomaxEnvironment;
  reference: string;
  userId?: string;
  userName?: string;
  phoneRaw?: string;
  phoneSent?: string;
  planName?: string;
  planIdSent?: string;
  variationIdSent?: string;
  networkSent?: string;
  dataTypeSent?: string;
  amountSent?: number;
  providerCost?: number;
  request: Record<string, any> | null;
  responseStatus: number | null;
  response: any;
  rawResponse?: string;
  durationMs: number;
  ok: boolean;
  plansCount?: number;
  error?: string;
}

export interface BuyDataApiResult {
  success: boolean;
  status: 'success' | 'pending' | 'failed';
  duplicate?: boolean;
  refunded?: boolean;
  reference: string;
  providerRef?: string;
  transactionId?: string;
  network?: string;
  planSize?: string;
  planType?: string;
  validity?: string;
  phone?: string;
  amount?: number;
  provider?: string;
  providerCost?: number;
  profit?: number;
  previousBalance?: number;
  newBalance?: number;
  message: string;
  code?: string;
  environment?: InlomaxEnvironment;
  providerError?: string;
}

export interface DataStatusResult {
  success: boolean;
  status: 'success' | 'pending' | 'failed' | 'not_found';
  reference: string;
  transactionId?: string;
  newBalance?: number;
  refunded?: boolean;
  message: string;
}

export interface VtuServicesStatus {
  data: boolean;
  airtime: boolean;
  electricity: boolean;
  cable: boolean;
  exam: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface AirtimeNetworkRateMap {
  MTN: number;
  Airtel: number;
  Glo: number;
  '9mobile': number;
}

export interface AirtimeDiscountSettings {
  discounts: AirtimeNetworkRateMap;
  providerDiscounts?: AirtimeNetworkRateMap;
  showDiscountToCustomer: boolean;
  minAmount: number;
  maxAmount: number;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_AIRTIME_DISCOUNT_SETTINGS: AirtimeDiscountSettings = {
  discounts: { MTN: 2, Airtel: 2, Glo: 2, '9mobile': 2 },
  providerDiscounts: { MTN: 3, Airtel: 3, Glo: 4, '9mobile': 4 },
  showDiscountToCustomer: true,
  minAmount: 50,
  maxAmount: 50000,
};

export function calculateAirtimePricing(faceAmount: number, discountPercent: number) {
  const cleanAmount = Math.max(0, Math.round(faceAmount));
  const pct = Math.max(0, Math.min(20, Number(discountPercent) || 0));
  const youPay = Math.max(1, Math.round(cleanAmount - (cleanAmount * pct) / 100));
  const youSave = Math.max(0, cleanAmount - youPay);
  return { faceAmount: cleanAmount, discountPercent: pct, youPay, youSave };
}

export interface VtuPurchaseApiResult {
  success: boolean;
  status?: 'success' | 'pending' | 'failed';
  refunded?: boolean;
  reference: string;
  providerRef?: string;
  transactionId?: string;
  amount?: number;
  faceAmount?: number;
  youSave?: number;
  discountSaved?: number;
  discountPercent?: number;
  providerCost?: number;
  profit?: number;
  previousBalance?: number;
  customerName?: string;
  token?: string;
  units?: string;
  pins?: Array<{ pin: string; serial?: string; serialNo?: string }>;
  newBalance?: number;
  message: string;
  code?: string;
}

export interface ElectricityProviderItem {
  id: string;
  serviceID: string;
  name: string;
  shortName: string;
  code: string;
  minAmount?: number;
}

export interface CablePlanItem {
  id: string;
  serviceID: string;
  provider: string;
  cable: string;
  name: string;
  packageName: string;
  amount: number;
  price: number;
}

export interface ExamPlanItem {
  id: string;
  serviceID: string;
  code?: string;
  name: string;
  exam: string;
  description?: string;
  amount: number;
  price: number;
  providerCost?: number;
}

export function generateNaznetVtuTransactionId(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rnd = '';
  for (let i = 0; i < 6; i++) {
    rnd += chars[Math.floor(Math.random() * chars.length)];
  }
  return `NZ-VTU-${yyyy}${mm}${dd}-${rnd}`;
}

export function generateDataPurchaseReference(): string {
  return generateNaznetVtuTransactionId();
}

export function generateVtuReference(
  _prefix?: 'NAZAIR' | 'NAZELEC' | 'NAZCAB' | 'NAZEXAM'
): string {
  return generateNaznetVtuTransactionId();
}

const AUTH_EXPIRED_EVENT = 'naznet_auth_expired';
const TOKEN_REFRESH_SKEW_SECONDS = 5 * 60;
let inFlightCustomerAuthRefresh: Promise<{ ok: boolean; status: number; token: string }> | null = null;
let lastAuthExpiredEmitAt = 0;

function readStoredPbAuthToken(): string {
  const direct = String(pb?.authStore?.token || '').trim();
  if (direct) return direct;
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem('pocketbase_auth');
    if (!raw) return '';
    const parsed = JSON.parse(raw) as { token?: string; record?: any; model?: any };
    const storedToken = String(parsed?.token || '').trim();
    if (!storedToken) return '';
    pb.authStore.save(storedToken, parsed?.record || parsed?.model || null);
    return storedToken;
  } catch {
    return '';
  }
}

function getJwtExpSeconds(token: string): number | null {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const json = typeof atob === 'function' ? atob(padded) : '';
    if (!json) return null;
    const payload = JSON.parse(json) as { exp?: number };
    return typeof payload?.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp : null;
  } catch {
    return null;
  }
}

function isTokenExpiredOrNearExpiry(token: string, skewSeconds = TOKEN_REFRESH_SKEW_SECONDS): boolean {
  const exp = getJwtExpSeconds(token);
  if (exp === null) return !pb?.authStore?.isValid;
  const nowSeconds = Math.floor(Date.now() / 1000);
  return exp <= nowSeconds + skewSeconds;
}

function emitCustomerAuthExpired(reason: 'missing' | 'expired', message: string): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (now - lastAuthExpiredEmitAt < 1500) return;
  lastAuthExpiredEmitAt = now;
  window.dispatchEvent(
    new CustomEvent(AUTH_EXPIRED_EVENT, {
      detail: { reason, message },
    })
  );
}

async function refreshCustomerPbToken(): Promise<{ ok: boolean; status: number; token: string }> {
  if (inFlightCustomerAuthRefresh) return inFlightCustomerAuthRefresh;
  inFlightCustomerAuthRefresh = (async () => {
    try {
      const refreshed = await runPbRequest((client) => client.collection('users').authRefresh());
      const freshToken = String(refreshed?.token || pb?.authStore?.token || '').trim();
      if (freshToken) {
        return { ok: true, status: 200, token: freshToken };
      }
      return { ok: false, status: 401, token: '' };
    } catch (err: any) {
      const status = Number(err?.status ?? 0);
      return { ok: false, status, token: '' };
    } finally {
      inFlightCustomerAuthRefresh = null;
    }
  })();
  return inFlightCustomerAuthRefresh;
}

function getCustomerAuthHeaders(): Record<string, string> {
  const token = readStoredPbAuthToken();
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function getValidCustomerAuthHeaders(options?: {
  required?: boolean;
  forceRefresh?: boolean;
}): Promise<{
  ok: boolean;
  reason?: 'missing' | 'expired';
  message?: string;
  headers: Record<string, string>;
}> {
  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  let token = readStoredPbAuthToken();
  if (!token) {
    const message = 'Your session has expired. Please sign in again to continue.';
    if (options?.required) {
      emitCustomerAuthExpired('missing', message);
    }
    return { ok: false, reason: 'missing', message, headers: baseHeaders };
  }

  const shouldRefresh = Boolean(
    options?.forceRefresh || !pb?.authStore?.isValid || isTokenExpiredOrNearExpiry(token)
  );
  if (shouldRefresh) {
    const refreshed = await refreshCustomerPbToken();
    if (refreshed.ok && refreshed.token) {
      token = refreshed.token;
    } else if (refreshed.status === 401 || refreshed.status === 403) {
      try {
        pb.authStore.clear();
      } catch {
        // ignore
      }
      const message = 'Your session has expired. Please sign in again to continue.';
      if (options?.required) {
        emitCustomerAuthExpired('expired', message);
      }
      return { ok: false, reason: 'expired', message, headers: baseHeaders };
    }
    // On transient network / 5xx error, keep existing token so the server can validate it.
  }

  return {
    ok: true,
    headers: {
      ...baseHeaders,
      Authorization: `Bearer ${token}`,
    },
  };
}

async function fetchWithCustomerAuth(
  url: string,
  init: Omit<RequestInit, 'headers'>,
  actionLabel: string
): Promise<{ res: Response | null; authFailed: boolean; code?: string; message?: string }> {
  const auth = await getValidCustomerAuthHeaders({ required: true });
  if (!auth.ok) {
    return {
      res: null,
      authFailed: true,
      code: auth.reason === 'missing' ? 'AUTH_TOKEN_MISSING' : 'AUTH_TOKEN_INVALID',
      message: auth.message || `Please sign in again to ${actionLabel}.`,
    };
  }

  let res = await fetch(url, { ...init, headers: auth.headers });
  if (res.status !== 401) {
    return { res, authFailed: false };
  }

  // Token may have been rotated/invalidated server-side; attempt one silent refresh and retry.
  const retryAuth = await getValidCustomerAuthHeaders({ required: true, forceRefresh: true });
  if (!retryAuth.ok) {
    return {
      res,
      authFailed: true,
      code: retryAuth.reason === 'missing' ? 'AUTH_TOKEN_MISSING' : 'AUTH_TOKEN_INVALID',
      message: retryAuth.message || `Please sign in again to ${actionLabel}.`,
    };
  }

  res = await fetch(url, { ...init, headers: retryAuth.headers });
  if (res.status === 401) {
    const message = `Your session has expired. Please sign in again to ${actionLabel}.`;
    try {
      pb.authStore.clear();
    } catch {
      // ignore
    }
    emitCustomerAuthExpired('expired', message);
    return {
      res,
      authFailed: true,
      code: 'AUTH_TOKEN_INVALID',
      message,
    };
  }

  return { res, authFailed: false };
}

function getAdminAuthHeaders(): Record<string, string> {
  const ebSession = getActiveEasyBuyStaffSession();
  if (ebSession?.token && ebSession.staff.role === 'easybuy_ceo') {
    return {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${ebSession.token}`,
    };
  }
  return buildStaffAuthHeaders({
    'Content-Type': 'application/json',
    Accept: 'application/json',
  });
}

// ==================== PUBLIC DATA PLANS & PURCHASE ====================

export async function fetchServerDataPlans(options?: {
  includeInactive?: boolean;
  network?: string;
}): Promise<InlomaxPlansResponse> {
  const params = new URLSearchParams();
  if (options?.includeInactive) params.set('includeInactive', '1');
  if (options?.network) params.set('network', options.network);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`/api/data/plans${qs}`, {
    method: 'GET',
    headers: getCustomerAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as InlomaxPlansResponse;
  return {
    success: Boolean(res.ok && data?.success),
    activeProvider: data?.activeProvider || 'inlomax',
    backupProvider: 'manual',
    providerConfigured: Boolean(data?.providerConfigured),
    liveSynced: Boolean(data?.liveSynced),
    lastSyncedAt: data?.lastSyncedAt || null,
    lastSyncedCount: Number(data?.lastSyncedCount) || 0,
    lastSyncStatus: data?.lastSyncStatus,
    lastSyncError: data?.lastSyncError || null,
    invalidKey: Boolean(data?.invalidKey),
    cachedAt: data?.cachedAt || null,
    providerPlansCount: Number(data?.providerPlansCount) || 0,
    discoveredDataTypes: data?.discoveredDataTypes,
    dataTypesByNetwork: data?.dataTypesByNetwork,
    sme2Found: data?.sme2Found,
    strict24hOnly: Boolean(data?.strict24hOnly),
    plans: Array.isArray(data?.plans) ? data.plans : [],
    message: data?.message,
  };
}

export async function executeServerBuyData(params: {
  network: string;
  phone: string;
  planId: string;
  planType?: string;
  reference?: string;
}): Promise<BuyDataApiResult> {
  const ref = params.reference || generateDataPurchaseReference();
  try {
    const authRes = await fetchWithCustomerAuth(
      '/api/data/buy',
      {
        method: 'POST',
        body: JSON.stringify({
          network: params.network,
          phone_number: params.phone,
          plan_id: params.planId,
          plan_type: params.planType,
          reference: ref,
        }),
      },
      'buy data'
    );
    if (!authRes.res) {
      return {
        success: false,
        status: 'failed',
        reference: ref,
        network: params.network,
        phone: params.phone,
        code: authRes.code,
        message: authRes.message || 'Your session has expired. Please sign in again to buy data.',
      };
    }
    const res = authRes.res;
    const data = (await res.json().catch(() => ({}))) as any;
    const status: 'success' | 'pending' | 'failed' =
      data?.status === 'success' || (res.ok && data?.success)
        ? 'success'
        : data?.status === 'pending' || res.status === 202
        ? 'pending'
        : 'failed';
    return {
      success: status === 'success',
      status,
      duplicate: Boolean(data?.duplicate),
      refunded: Boolean(data?.refunded),
      reference: String(data?.reference || ref),
      providerRef: data?.providerRef,
      transactionId: data?.transactionId,
      network: data?.network || params.network,
      planSize: data?.planSize,
      planType: data?.planType,
      validity: data?.validity,
      phone: data?.phone || params.phone,
      amount: data?.amount,
      provider: data?.provider,
      providerCost: data?.providerCost,
      profit: data?.profit,
      previousBalance: data?.previousBalance,
      newBalance: data?.newBalance,
      message: String(data?.message || (status === 'success' ? 'Data delivered!' : 'Request failed.')),
      code: data?.code,
      environment: data?.environment,
      providerError: data?.providerError,
    };
  } catch (err: any) {
    return {
      success: false,
      status: 'pending',
      reference: ref,
      message: err?.message || 'Connection issue. Please check transaction status before retrying.',
    };
  }
}

export async function checkServerDataStatus(reference: string): Promise<DataStatusResult> {
  try {
    const auth = await getValidCustomerAuthHeaders({ required: false });
    const res = await fetch(`/api/data/status/${encodeURIComponent(reference)}`, {
      method: 'GET',
      headers: auth.headers,
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(data?.success),
      status: data?.status || 'pending',
      reference,
      transactionId: data?.transactionId,
      newBalance: data?.newBalance,
      refunded: Boolean(data?.refunded),
      message: String(data?.message || ''),
    };
  } catch {
    return {
      success: false,
      status: 'pending',
      reference,
      message: 'Unable to check status right now.',
    };
  }
}

export async function triggerAutoRefundDataTx(reference: string): Promise<{
  success: boolean;
  refunded: boolean;
  newBalance?: number;
  message: string;
}> {
  try {
    const auth = await getValidCustomerAuthHeaders({ required: false });
    const res = await fetch(`/api/data/auto-refund/${encodeURIComponent(reference)}`, {
      method: 'POST',
      headers: auth.headers,
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(data?.success),
      refunded: Boolean(data?.refunded),
      newBalance: data?.newBalance,
      message: String(data?.message || ''),
    };
  } catch {
    return { success: false, refunded: false, message: 'Unable to check refund status.' };
  }
}

// ==================== ADMIN INLOMAX ENDPOINTS ====================

export async function adminSaveInlomaxCredentials(payload: {
  apiKey?: string;
  webhookSecret?: string;
  clearWebhookSecret?: boolean;
  environment?: InlomaxEnvironment;
}): Promise<{
  success: boolean;
  configured?: boolean;
  maskedKey?: string;
  webhookSecretConfigured?: boolean;
  webhookSecretMasked?: string;
  webhookUrl?: string;
  environment?: InlomaxEnvironment;
  baseUrl?: string;
  message: string;
}> {
  const res = await fetch('/api/admin/inlomax/key', {
    method: 'POST',
    headers: getAdminAuthHeaders(),
    body: JSON.stringify({ action: 'save', ...payload }),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    configured: data?.configured,
    maskedKey: data?.maskedKey,
    webhookSecretConfigured: data?.webhookSecretConfigured,
    webhookSecretMasked: data?.webhookSecretMasked,
    webhookUrl: data?.webhookUrl,
    environment: data?.environment,
    baseUrl: data?.baseUrl,
    message: String(data?.message || (res.ok ? 'Saved.' : 'Failed to save.')),
  };
}

export async function adminClearInlomaxApiKey(): Promise<{
  success: boolean;
  configured?: boolean;
  maskedKey?: string;
  message: string;
}> {
  const res = await fetch('/api/admin/inlomax/key', {
    method: 'POST',
    headers: getAdminAuthHeaders(),
    body: JSON.stringify({ action: 'clear' }),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    configured: data?.configured,
    maskedKey: data?.maskedKey,
    message: String(data?.message || ''),
  };
}

export async function adminFetchInlomaxBalance(): Promise<InlomaxBalanceResponse> {
  const res = await fetch('/api/admin/inlomax/balance', {
    method: 'GET',
    headers: getAdminAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as InlomaxBalanceResponse;
  return {
    success: Boolean(data?.success),
    configured: Boolean(data?.configured),
    source: data?.source || 'none',
    maskedKey: data?.maskedKey || '',
    webhookSecretConfigured: data?.webhookSecretConfigured,
    webhookSecretMasked: data?.webhookSecretMasked,
    webhookUrl: data?.webhookUrl,
    environment: data?.environment,
    baseUrl: data?.baseUrl,
    online: Boolean(data?.online),
    invalidKey: Boolean(data?.invalidKey),
    balance: data?.balance ?? null,
    funds: data?.funds ?? data?.balance ?? null,
    lowBalance: Boolean(data?.lowBalance),
    lowBalanceThreshold: data?.lowBalanceThreshold,
    fetchedAt: data?.fetchedAt,
    message: data?.message,
  };
}

export async function adminFetchInlomaxConfig(): Promise<{
  success: boolean;
  config?: InlomaxProviderConfigState;
  message?: string;
}> {
  const res = await fetch('/api/admin/inlomax/config', {
    method: 'GET',
    headers: getAdminAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    config: data?.config,
    message: data?.message,
  };
}

export async function adminUpdateInlomaxConfig(payload: {
  activeProvider?: ActiveDataProvider;
  environment?: InlomaxEnvironment;
  markupMode?: InlomaxMarkupMode;
  markupPercent?: number;
  markupFixed?: number;
  applyMarkupToAll?: boolean;
  planId?: string;
  inlomaxServiceId?: string;
  providerPlanId?: string;
  updateCostFromCatalog?: boolean;
  providerCost?: number;
  sellingPrice?: number;
  isActive?: boolean;
  displayName?: string;
  validity?: string;
  type?: string;
  subtype?: string;
}): Promise<{ success: boolean; config?: InlomaxProviderConfigState; message: string }> {
  const res = await fetch('/api/admin/inlomax/config', {
    method: 'POST',
    headers: getAdminAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    config: data?.config,
    message: String(data?.message || (res.ok ? 'Updated.' : 'Update failed.')),
  };
}

export async function adminFetchInlomaxServices(): Promise<{
  success: boolean;
  environment?: InlomaxEnvironment;
  baseUrl?: string;
  services?: InlomaxServicesCatalog;
  message?: string;
}> {
  const res = await fetch('/api/admin/inlomax/services', {
    method: 'GET',
    headers: getAdminAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    environment: data?.environment,
    baseUrl: data?.baseUrl,
    services: data?.services,
    message: data?.message,
  };
}

export async function adminClearInlomaxMappings(): Promise<{
  success: boolean;
  clearedCount?: number;
  message: string;
}> {
  const res = await fetch('/api/admin/inlomax/clear-mappings', {
    method: 'POST',
    headers: getAdminAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    clearedCount: data?.clearedCount,
    message: String(data?.message || (res.ok ? 'Cleared.' : 'Failed to clear mappings.')),
  };
}

export async function adminResyncInlomaxPlans(): Promise<{
  success: boolean;
  syncedAt?: string;
  updatedCount?: number;
  addedCount?: number;
  hiddenCount?: number;
  belowCostWarnings?: Array<{
    planId: string;
    serviceID: string;
    network: string;
    planName: string;
    newCost: number;
    sellingPrice: number;
  }>;
  services?: InlomaxServicesCatalog;
  message: string;
}> {
  const res = await fetch('/api/admin/inlomax/resync-plans', {
    method: 'POST',
    headers: getAdminAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    syncedAt: data?.syncedAt,
    updatedCount: data?.updatedCount,
    addedCount: data?.addedCount,
    hiddenCount: data?.hiddenCount,
    belowCostWarnings: Array.isArray(data?.belowCostWarnings) ? data.belowCostWarnings : [],
    services: data?.services,
    message: String(data?.message || (res.ok ? 'Re-synced.' : 'Re-sync failed.')),
  };
}

export async function adminDownloadPlansBackup(): Promise<{ success: boolean; message: string }> {
  const res = await fetch('/api/admin/inlomax/plans-backup', {
    method: 'GET',
    headers: getAdminAuthHeaders(),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as any;
    return { success: false, message: err?.message || 'Backup download failed.' };
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'naznet-data-plans-backup.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { success: true, message: 'Downloaded backup (naznet-data-plans-backup.json).' };
}

export async function adminSyncInlomaxServices(options?: {
  applyAutoMap?: boolean;
}): Promise<{
  success: boolean;
  environment?: InlomaxEnvironment;
  baseUrl?: string;
  syncedAt?: string;
  reportOnly?: boolean;
  rawCounts?: InlomaxCategoryCounts;
  counts?: {
    airtime: number;
    dataPlans: number;
    cablePlans: number;
    electricity: number;
    education: number;
    exactMatches: number;
    ambiguous: number;
    unmatched: number;
    belowCostCount: number;
    autoMapped: number;
  };
  services?: InlomaxServicesCatalog;
  report?: InlomaxMappingReport;
  suggestions?: InlomaxSyncSuggestion[];
  message: string;
}> {
  const res = await fetch('/api/admin/inlomax/sync-services', {
    method: 'POST',
    headers: getAdminAuthHeaders(),
    body: JSON.stringify({ applyAutoMap: Boolean(options?.applyAutoMap) }),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    environment: data?.environment,
    baseUrl: data?.baseUrl,
    syncedAt: data?.syncedAt,
    reportOnly: Boolean(data?.reportOnly),
    rawCounts: data?.rawCounts,
    counts: data?.counts,
    services: data?.services,
    report: data?.report,
    suggestions: Array.isArray(data?.suggestions) ? data.suggestions : [],
    message: String(data?.message || (res.ok ? 'Synced.' : 'Sync failed.')),
  };
}

export async function adminDeleteDataPlan(planId: string): Promise<{ success: boolean; message: string }> {
  const res = await fetch(`/api/admin/inlomax/plans/${encodeURIComponent(planId)}`, {
    method: 'DELETE',
    headers: getAdminAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return { success: Boolean(res.ok && data?.success), message: String(data?.message || '') };
}

export async function adminFetchInlomaxLogs(options?: {
  limit?: number;
  action?: string;
}): Promise<{ success: boolean; total: number; logs: InlomaxApiLogEntry[]; message?: string }> {
  const qs = new URLSearchParams();
  if (options?.limit) qs.set('limit', String(options.limit));
  if (options?.action) qs.set('action', options.action);
  const res = await fetch(`/api/admin/inlomax/logs?${qs.toString()}`, {
    method: 'GET',
    headers: getAdminAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    total: Number(data?.total) || 0,
    logs: Array.isArray(data?.logs) ? data.logs : [],
    message: data?.message,
  };
}

// ==================== VTU SERVICES STATUS ====================

export async function fetchVtuServicesStatus(): Promise<{
  success: boolean;
  services: VtuServicesStatus;
}> {
  const defaults: VtuServicesStatus = {
    data: true,
    airtime: true,
    electricity: true,
    cable: true,
    exam: true,
    updatedAt: new Date().toISOString(),
    updatedBy: 'default',
  };
  try {
    const res = await fetch('/api/vtu/services-status', { method: 'GET' });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      services: data?.services || defaults,
    };
  } catch {
    return { success: false, services: defaults };
  }
}

export async function adminUpdateVtuServicesStatus(
  patch: Partial<Pick<VtuServicesStatus, 'data' | 'airtime' | 'electricity' | 'cable' | 'exam'>>
): Promise<{ success: boolean; services?: VtuServicesStatus; message?: string }> {
  const res = await fetch('/api/admin/vtu/services-status', {
    method: 'POST',
    headers: getAdminAuthHeaders(),
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return { success: Boolean(res.ok && data?.success), services: data?.services, message: data?.message };
}

// ==================== AIRTIME ====================

export async function fetchAirtimeDiscountSettings(): Promise<{
  success: boolean;
  settings: AirtimeDiscountSettings;
}> {
  try {
    const res = await fetch('/api/vtu/airtime-settings', { method: 'GET' });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      settings: data?.settings || DEFAULT_AIRTIME_DISCOUNT_SETTINGS,
    };
  } catch {
    return { success: false, settings: DEFAULT_AIRTIME_DISCOUNT_SETTINGS };
  }
}

export async function adminFetchAirtimeDiscountSettings(): Promise<{
  success: boolean;
  settings: AirtimeDiscountSettings;
}> {
  const res = await fetch('/api/admin/vtu/airtime-settings', {
    method: 'GET',
    headers: getAdminAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    settings: data?.settings || DEFAULT_AIRTIME_DISCOUNT_SETTINGS,
  };
}

export async function adminSaveAirtimeDiscountSettings(payload: Partial<AirtimeDiscountSettings>): Promise<{
  success: boolean;
  settings?: AirtimeDiscountSettings;
  message?: string;
}> {
  const res = await fetch('/api/admin/vtu/airtime-settings', {
    method: 'POST',
    headers: getAdminAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return { success: Boolean(res.ok && data?.success), settings: data?.settings, message: data?.message };
}

export async function executeServerBuyAirtime(params: {
  network: string;
  phone: string;
  amount: number;
  reference?: string;
}): Promise<VtuPurchaseApiResult> {
  const ref = params.reference || generateVtuReference('NAZAIR');
  const authRes = await fetchWithCustomerAuth(
    '/api/vtu/airtime',
    {
      method: 'POST',
      body: JSON.stringify({
        network: params.network,
        phone_number: params.phone,
        amount: params.amount,
        reference: ref,
      }),
    },
    'buy airtime'
  );
  if (!authRes.res) {
    return {
      success: false,
      status: 'failed',
      reference: ref,
      code: authRes.code,
      message: authRes.message || 'Your session has expired. Please sign in again to buy airtime.',
    };
  }
  const res = authRes.res;
  const data = (await res.json().catch(() => ({}))) as any;
  const status: 'success' | 'pending' | 'failed' =
    data?.status === 'success' || (res.ok && data?.success)
      ? 'success'
      : data?.status === 'pending' || res.status === 202
      ? 'pending'
      : 'failed';
  return { ...data, success: status === 'success', status, reference: data?.reference || ref, message: data?.message || '' };
}

// ==================== ELECTRICITY ====================

export async function fetchServerElectricityProviders(): Promise<{
  success: boolean;
  providers: ElectricityProviderItem[];
}> {
  const res = await fetch('/api/vtu/electricity/providers', { method: 'GET' });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    providers: Array.isArray(data?.providers) ? data.providers : [],
  };
}

export async function verifyServerElectricityMeter(params: {
  serviceID?: string;
  provider?: string;
  disco?: string;
  meterNumber: string;
  meterType: 'prepaid' | 'postpaid' | '1' | '2';
}): Promise<{
  success: boolean;
  verified?: boolean;
  meterNumber?: string;
  customerName?: string;
  address?: string;
  message?: string;
}> {
  const authRes = await fetchWithCustomerAuth(
    '/api/vtu/electricity/verify',
    {
      method: 'POST',
      body: JSON.stringify({
        serviceID: params.serviceID || params.provider || params.disco,
        meterNum: params.meterNumber,
        meterType: params.meterType === 'postpaid' || params.meterType === '2' ? '2' : '1',
      }),
    },
    'verify your meter'
  );
  if (!authRes.res) {
    return {
      success: false,
      verified: false,
      meterNumber: params.meterNumber,
      message: authRes.message || 'Your session has expired. Please sign in again.',
    };
  }
  const res = authRes.res;
  const data = (await res.json().catch(() => ({}))) as any;
  const ok = Boolean(res.ok && data?.success);
  return {
    success: ok,
    verified: Boolean(data?.verified ?? (ok && data?.customerName)),
    meterNumber: data?.meterNumber || params.meterNumber,
    customerName: data?.customerName,
    address: data?.address,
    message: data?.message,
  };
}

export async function executeServerBuyElectricity(params: {
  serviceID?: string;
  provider?: string;
  providerName?: string;
  meterNumber: string;
  meterType: 'prepaid' | 'postpaid' | '1' | '2';
  amount: number;
  phone?: string;
  customerName?: string;
  reference?: string;
}): Promise<VtuPurchaseApiResult> {
  const ref = params.reference || generateVtuReference('NAZELEC');
  const authRes = await fetchWithCustomerAuth(
    '/api/vtu/electricity/buy',
    {
      method: 'POST',
      body: JSON.stringify({
        serviceID: params.serviceID || params.provider,
        providerName: params.providerName || params.provider,
        meterNum: params.meterNumber,
        meterType: params.meterType === 'postpaid' || params.meterType === '2' ? '2' : '1',
        amount: params.amount,
        phone: params.phone,
        customerName: params.customerName,
        reference: ref,
      }),
    },
    'pay electricity'
  );
  if (!authRes.res) {
    return {
      success: false,
      status: 'failed',
      reference: ref,
      code: authRes.code,
      message: authRes.message || 'Your session has expired. Please sign in again to pay electricity.',
    };
  }
  const res = authRes.res;
  const data = (await res.json().catch(() => ({}))) as any;
  const status: 'success' | 'pending' | 'failed' =
    data?.status === 'success' || (res.ok && data?.success)
      ? 'success'
      : data?.status === 'pending' || res.status === 202
      ? 'pending'
      : 'failed';
  return { ...data, success: status === 'success', status, reference: data?.reference || ref, message: data?.message || '' };
}

// ==================== CABLE TV ====================

export async function fetchServerCablePlans(provider?: string): Promise<{
  success: boolean;
  plans: CablePlanItem[];
}> {
  const qs = provider ? `?provider=${encodeURIComponent(provider)}` : '';
  const res = await fetch(`/api/vtu/cable/plans${qs}`, { method: 'GET' });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    plans: Array.isArray(data?.plans) ? data.plans : [],
  };
}

export async function verifyServerCableSmartcard(params: {
  serviceID?: string;
  provider?: string;
  smartcardNumber: string;
}): Promise<{
  success: boolean;
  verified?: boolean;
  customerName?: string;
  currentBouquet?: string;
  dueDate?: string;
  status?: string;
  message?: string;
}> {
  const authRes = await fetchWithCustomerAuth(
    '/api/vtu/cable/verify',
    {
      method: 'POST',
      body: JSON.stringify({
        serviceID: params.serviceID || params.provider,
        iucNum: params.smartcardNumber,
      }),
    },
    'verify your smartcard'
  );
  if (!authRes.res) {
    return {
      success: false,
      verified: false,
      message: authRes.message || 'Your session has expired. Please sign in again.',
    };
  }
  const res = authRes.res;
  const data = (await res.json().catch(() => ({}))) as any;
  const ok = Boolean(res.ok && data?.success);
  return {
    success: ok,
    verified: Boolean(data?.verified ?? (ok && data?.customerName)),
    customerName: data?.customerName,
    currentBouquet: data?.currentBouquet,
    dueDate: data?.dueDate,
    status: data?.status,
    message: data?.message,
  };
}

export async function executeServerBuyCable(params: {
  serviceID?: string;
  provider?: string;
  planId?: string;
  planName?: string;
  smartcardNumber: string;
  phone?: string;
  customerName?: string;
  amount?: number;
  reference?: string;
}): Promise<VtuPurchaseApiResult> {
  const ref = params.reference || generateVtuReference('NAZCAB');
  const authRes = await fetchWithCustomerAuth(
    '/api/vtu/cable/buy',
    {
      method: 'POST',
      body: JSON.stringify({
        serviceID: params.serviceID || params.planId || params.provider,
        provider: params.provider,
        planName: params.planName,
        iucNum: params.smartcardNumber,
        phone: params.phone,
        customerName: params.customerName,
        amount: params.amount,
        reference: ref,
      }),
    },
    'pay for cable TV'
  );
  if (!authRes.res) {
    return {
      success: false,
      status: 'failed',
      reference: ref,
      code: authRes.code,
      message: authRes.message || 'Your session has expired. Please sign in again.',
    };
  }
  const res = authRes.res;
  const data = (await res.json().catch(() => ({}))) as any;
  const status: 'success' | 'pending' | 'failed' =
    data?.status === 'success' || (res.ok && data?.success)
      ? 'success'
      : data?.status === 'pending' || res.status === 202
      ? 'pending'
      : 'failed';
  return { ...data, success: status === 'success', status, reference: data?.reference || ref, message: data?.message || '' };
}

// ==================== EDUCATION PINS ====================

export async function fetchServerExamPlans(): Promise<{
  success: boolean;
  plans: ExamPlanItem[];
}> {
  const res = await fetch('/api/vtu/exam/plans', { method: 'GET' });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    plans: Array.isArray(data?.plans) ? data.plans : [],
  };
}

export async function executeServerBuyExamPin(params: {
  serviceID?: string;
  planId?: string;
  exam?: string;
  examType?: string;
  examName?: string;
  quantity: number;
  unitPrice?: number;
  reference?: string;
}): Promise<VtuPurchaseApiResult> {
  const ref = params.reference || generateVtuReference('NAZEXAM');
  const examLabel = params.examName || params.exam || params.examType;
  const authRes = await fetchWithCustomerAuth(
    '/api/vtu/exam/buy',
    {
      method: 'POST',
      body: JSON.stringify({
        serviceID: params.serviceID || params.planId || examLabel,
        examName: examLabel,
        quantity: params.quantity,
        unitPrice: params.unitPrice,
        reference: ref,
      }),
    },
    'buy education PINs'
  );
  if (!authRes.res) {
    return {
      success: false,
      status: 'failed',
      reference: ref,
      code: authRes.code,
      message: authRes.message || 'Your session has expired. Please sign in again.',
    };
  }
  const res = authRes.res;
  const data = (await res.json().catch(() => ({}))) as any;
  const status: 'success' | 'pending' | 'failed' =
    data?.status === 'success' || (res.ok && data?.success)
      ? 'success'
      : data?.status === 'pending' || res.status === 202
      ? 'pending'
      : 'failed';
  return { ...data, success: status === 'success', status, reference: data?.reference || ref, message: data?.message || '' };
}
