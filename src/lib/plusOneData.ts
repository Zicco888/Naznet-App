import { pb } from './pocketbaseClient';
import { buildStaffAuthHeaders } from './staffManagement';

export type ActiveDataProvider = 'plusonedata' | 'manual';
export type PlusOneMarkupMode = 'percent' | 'fixed';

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
  providerNetworkId?: number;
  providerSynced?: boolean;
  consecutiveInvalidFailures?: number;
  lastFailureError?: string;
  lastSuccessAt?: string | null;
  succeededIn24h?: boolean;
  autoDisabled?: boolean;
  autoDisabledReason?: string;
}

export interface PlusOneProbeResult {
  queryType: string;
  endpoint: string;
  status: number | null;
  returnedPlans: number;
  newPlansAdded: number;
}

export interface PlusOnePlansResponse {
  success: boolean;
  activeProvider: ActiveDataProvider;
  backupProvider: 'manual';
  providerConfigured: boolean;
  liveSynced: boolean;
  lastSyncedAt: string | null;
  lastSyncedCount: number;
  lastSyncStatus?: 'success' | 'failed' | 'aborted';
  lastSyncError: string | null;
  invalidKey: boolean;
  cachedAt: string | null;
  autoSyncIntervalHours?: number;
  nextAutoSyncAt?: string | null;
  providerPlansCount: number;
  discoveredDataTypes: string[];
  dataTypesByNetwork: Record<string, Record<string, number>>;
  sme2Found: boolean;
  strict24hOnly?: boolean;
  plans: ServerMergedDataPlan[];
}

export interface PlusOneBalanceResponse {
  success: boolean;
  configured: boolean;
  invalidKey?: boolean;
  source?: 'admin_vault' | 'env' | 'none';
  maskedKey?: string;
  baseUrl?: string;
  balance: number | null;
  username?: string;
  accountName?: string;
  cachedPlansCount?: number;
  lastSyncedAt?: string | null;
  lastSyncedCount?: number;
  fetchedAt?: string | null;
  lowBalanceAlert?: {
    timestamp: string;
    available: number;
    required: number;
    planLabel: string;
    message: string;
  } | null;
  stalePlanAlert?: {
    timestamp: string;
    planId: string;
    planLabel: string;
    message: string;
  } | null;
  lowBalanceThreshold?: number;
  isLowBalance?: boolean;
  lastSyncIdsCount?: number;
  lastSyncIdsTimestamp?: string | null;
  message?: string;
}

export interface PlusOneProviderConfigState {
  activeProvider: ActiveDataProvider;
  backupProvider: 'manual';
  markupMode: PlusOneMarkupMode;
  markupPercent: number;
  markupFixed: number;
  liveSynced: boolean;
  lastSyncedAt: string | null;
  lastSyncedCount: number;
  lastSyncStatus?: 'success' | 'failed' | 'aborted';
  lastSyncError: string | null;
  discoveredDataTypes?: string[];
  dataTypesByNetwork?: Record<string, Record<string, number>>;
  sme2Found?: boolean;
  updatedAt: string;
  updatedBy: string;
  planMappings: Record<
    string,
    {
      providerPlanId?: string;
      providerNetworkId?: number;
      providerCost?: number;
      sellingPrice?: number;
      isActive?: boolean;
      validity?: string;
      type?: string;
      subtype?: string;
      updatedAt?: string;
    }
  >;
}

export interface PlusOneApiLogEntry {
  id: string;
  timestamp: string;
  action:
    | 'get_balance'
    | 'fetch_plans'
    | 'sync_plans'
    | 'buy_data'
    | 'test_buy'
    | 'check_status'
    | 'save_key'
    | 'delete_plan'
    | 'buy_airtime'
    | 'verify_meter'
    | 'buy_electricity'
    | 'fetch_electricity_providers'
    | 'fetch_cable_plans'
    | 'verify_smartcard'
    | 'buy_cable'
    | 'fetch_exam_plans'
    | 'buy_exam_pin'
    | 'vtu_services_toggle';
  method: 'GET' | 'POST' | 'DELETE';
  endpoint: string;
  fullUrl?: string;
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

export interface LiveIdComparisonEntry {
  planId: string;
  variationIdSent: string;
  plusOneVariationId: string | null;
  plusOneName: string | null;
  plusOneCost: number | null;
  status: 'matched' | 'mismatch' | 'missing_live';
}

export interface TestBuyResponse {
  success: boolean;
  reference?: string;
  httpStatus?: number | null;
  durationMs?: number;
  planSent?: {
    id: string;
    network: string;
    type: string;
    size: string;
    variationId: string;
    providerCost: number;
    sellingPrice: number;
  };
  phoneRaw?: string;
  phoneSent?: string;
  requestPayload?: Record<string, any>;
  rawResponse?: string;
  parsedResponse?: any;
  providerMessage?: string;
  isInvalidPlan?: boolean;
  message?: string;
}

export interface BuyDataApiResult {
  success: boolean;
  duplicate?: boolean;
  refunded?: boolean;
  code?: string;
  provider?: ActiveDataProvider;
  status?: 'success' | 'pending' | 'failed';
  reference?: string;
  providerRef?: string;
  providerTxId?: string;
  transactionId?: string;
  network?: string;
  planSize?: string;
  planType?: string;
  validity?: string;
  phone?: string;
  amount?: number;
  providerCost?: number;
  profit?: number;
  previousBalance?: number;
  newBalance?: number;
  providerResponse?: string;
  message?: string;
}

export interface DataStatusResult {
  success: boolean;
  reference?: string;
  transactionId?: string;
  status?: 'success' | 'pending' | 'failed';
  refunded?: boolean;
  amount?: number;
  service?: string;
  details?: string;
  createdAt?: string;
  message?: string;
}

function getUserAuthHeaders(): Record<string, string> {
  const token = String(pb?.authStore?.token || '').trim();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function getAdminHeaders(): Record<string, string> {
  return buildStaffAuthHeaders({
    'Content-Type': 'application/json',
    Accept: 'application/json',
  });
}

export function generateNaznetVtuTransactionId(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `NZ-VTU-${yyyy}${mm}${dd}-${suffix}`;
}

export function generateDataPurchaseReference(): string {
  return generateNaznetVtuTransactionId();
}

export async function fetchServerDataPlans(
  network?: string,
  options?: { includeInactive?: boolean }
): Promise<PlusOnePlansResponse | null> {
  try {
    const qs = new URLSearchParams();
    if (network) qs.set('network', network);
    if (options?.includeInactive) qs.set('includeInactive', '1');
    qs.set('_t', String(Date.now()));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const res = await fetch(`/api/data/plans${query}`, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.success) return null;
    return {
      success: true,
      activeProvider: data.activeProvider === 'manual' ? 'manual' : 'plusonedata',
      backupProvider: 'manual',
      providerConfigured: Boolean(data.providerConfigured),
      liveSynced: Boolean(data.liveSynced),
      lastSyncedAt: data.lastSyncedAt || null,
      lastSyncedCount: Number(data.lastSyncedCount || 0),
      lastSyncStatus:
        data.lastSyncStatus === 'success' ||
        data.lastSyncStatus === 'failed' ||
        data.lastSyncStatus === 'aborted'
          ? data.lastSyncStatus
          : undefined,
      lastSyncError: data.lastSyncError || null,
      invalidKey: Boolean(data.invalidKey),
      cachedAt: data.cachedAt || null,
      autoSyncIntervalHours: Number(data.autoSyncIntervalHours || 6),
      nextAutoSyncAt: data.nextAutoSyncAt || null,
      providerPlansCount: Number(data.providerPlansCount || 0),
      discoveredDataTypes: Array.isArray(data.discoveredDataTypes) ? data.discoveredDataTypes : [],
      dataTypesByNetwork:
        data.dataTypesByNetwork && typeof data.dataTypesByNetwork === 'object'
          ? data.dataTypesByNetwork
          : {},
      sme2Found: Boolean(data.sme2Found),
      strict24hOnly: Boolean(data.strict24hOnly),
      plans: Array.isArray(data.plans) ? data.plans : [],
    };
  } catch {
    return null;
  }
}

export async function executeServerBuyData(params: {
  planId: string;
  network: string;
  planType?: string;
  phone: string;
  reference: string;
}): Promise<BuyDataApiResult> {
  const token = String(pb?.authStore?.token || '').trim();
  if (!token) {
    return { success: false, message: 'Please sign in to buy data.' };
  }
  try {
    const res = await fetch('/api/data/buy', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify({
        plan_id: params.planId,
        network: params.network,
        plan_type: params.planType,
        phone_number: params.phone,
        reference: params.reference,
      }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      duplicate: Boolean(data?.duplicate),
      refunded: Boolean(data?.refunded),
      code: data?.code,
      provider: data?.provider,
      status: data?.status,
      reference: data?.reference || params.reference,
      providerRef: data?.providerRef,
      providerTxId: data?.providerTxId,
      transactionId: data?.transactionId,
      network: data?.network,
      planSize: data?.planSize,
      planType: data?.planType,
      validity: data?.validity,
      phone: data?.phone,
      amount: typeof data?.amount === 'number' ? data.amount : undefined,
      providerCost: typeof data?.providerCost === 'number' ? data.providerCost : undefined,
      profit: typeof data?.profit === 'number' ? data.profit : undefined,
      previousBalance: typeof data?.previousBalance === 'number' ? data.previousBalance : undefined,
      newBalance: typeof data?.newBalance === 'number' ? data.newBalance : undefined,
      providerResponse: typeof data?.providerResponse === 'string' ? data.providerResponse : undefined,
      message: String(
        data?.message ||
          (res.ok ? 'Data purchase completed.' : 'Data purchase failed. Please try again.')
      ),
    };
  } catch (err: any) {
    return {
      success: false,
      reference: params.reference,
      message:
        err?.message ||
        'Network error while purchasing data. You can safely retry with the same reference.',
    };
  }
}

export async function checkServerDataStatus(
  reference: string,
  refresh = false
): Promise<DataStatusResult> {
  try {
    const res = await fetch(
      `/api/data/status/${encodeURIComponent(reference)}${refresh ? '?refresh=1' : ''}`,
      {
        method: 'GET',
        headers: getUserAuthHeaders(),
      }
    );
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      reference: data?.reference || reference,
      transactionId: data?.transactionId,
      status: data?.status,
      refunded: Boolean(data?.refunded),
      amount: typeof data?.amount === 'number' ? data.amount : undefined,
      service: data?.service,
      details: data?.details,
      createdAt: data?.createdAt,
      message: data?.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Unable to verify status.' };
  }
}

export async function adminSavePlusOneApiKey(apiKey: string): Promise<{
  success: boolean;
  invalidKey?: boolean;
  configured?: boolean;
  maskedKey?: string;
  balance?: number | null;
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/plusone/key', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({ apiKey: apiKey.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      invalidKey: Boolean(data?.invalidKey),
      configured: Boolean(data?.configured),
      maskedKey: data?.maskedKey || '',
      balance: typeof data?.balance === 'number' ? data.balance : null,
      message: data?.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to save API Key.' };
  }
}

export async function adminClearPlusOneApiKey(): Promise<{
  success: boolean;
  configured?: boolean;
  maskedKey?: string;
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/plusone/key', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({ clear: true }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      configured: Boolean(data?.configured),
      maskedKey: data?.maskedKey || '',
      message: data?.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to clear API Key.' };
  }
}

export async function adminFetchPlusOneBalance(): Promise<PlusOneBalanceResponse> {
  try {
    const res = await fetch('/api/admin/plusone/balance', {
      method: 'GET',
      headers: getAdminHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      configured: Boolean(data?.configured),
      invalidKey: Boolean(data?.invalidKey),
      source: data?.source,
      maskedKey: data?.maskedKey || '',
      baseUrl: data?.baseUrl,
      balance: typeof data?.balance === 'number' ? data.balance : null,
      username: data?.username,
      accountName: data?.accountName,
      cachedPlansCount: Number(data?.cachedPlansCount || 0),
      lastSyncedAt: data?.lastSyncedAt || null,
      lastSyncedCount: Number(data?.lastSyncedCount || 0),
      fetchedAt: data?.fetchedAt || null,
      lowBalanceAlert: data?.lowBalanceAlert || null,
      message: data?.message,
    };
  } catch (err: any) {
    return {
      success: false,
      configured: false,
      balance: null,
      message: err?.message || 'Failed to fetch PlusOneData balance.',
    };
  }
}

export async function adminFetchPlusOneConfig(): Promise<{
  success: boolean;
  configured: boolean;
  source?: 'admin_vault' | 'env' | 'none';
  maskedKey?: string;
  baseUrl?: string;
  config?: PlusOneProviderConfigState;
  cachedPlansCount?: number;
  cachedAt?: string | null;
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/plusone/config', {
      method: 'GET',
      headers: getAdminHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      configured: Boolean(data?.configured),
      source: data?.source,
      maskedKey: data?.maskedKey || '',
      baseUrl: data?.baseUrl,
      config: data?.config,
      cachedPlansCount: Number(data?.cachedPlansCount || 0),
      cachedAt: data?.cachedAt || null,
      message: data?.message,
    };
  } catch (err: any) {
    return { success: false, configured: false, message: err?.message || 'Failed to load config.' };
  }
}

export async function adminUpdatePlusOneConfig(payload: {
  activeProvider?: ActiveDataProvider;
  markupMode?: PlusOneMarkupMode;
  markupPercent?: number;
  markupFixed?: number;
  applyMarkupNow?: boolean;
  planId?: string;
  displayName?: string;
  isCustomName?: boolean;
  providerPlanId?: string;
  providerNetworkId?: number;
  providerCost?: number;
  sellingPrice?: number;
  isActive?: boolean;
  validity?: string;
  type?: string;
  subtype?: string;
}): Promise<{
  success: boolean;
  config?: PlusOneProviderConfigState;
  plans?: ServerMergedDataPlan[];
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/plusone/config', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      config: data?.config,
      plans: Array.isArray(data?.plans) ? data.plans : undefined,
      message: data?.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to update provider settings.' };
  }
}

export async function adminSyncPlusOnePlans(options?: {
  markupMode?: PlusOneMarkupMode;
  markupPercent?: number;
  markupFixed?: number;
  recalculateAllPrices?: boolean;
  resyncVariationIds?: boolean;
  hardSync?: boolean;
  silent?: boolean;
  force?: boolean;
}): Promise<{
  success: boolean;
  hardSync?: boolean;
  pbRateLimited?: boolean;
  invalidKey?: boolean;
  aborted?: boolean;
  skipped?: boolean;
  keptOldPlans?: boolean;
  oldCount?: number;
  newCount?: number;
  insertedCount?: number;
  updatedCount?: number;
  deletedCount?: number;
  lastSyncIdsCount?: number;
  deactivatedStaleCount?: number;
  staleDeactivatedLabels?: string[];
  failedTypes?: string[];
  retainedTypeNotes?: string[];
  autoFixedNames?: string[];
  plansCount?: number;
  parseSummary?: string;
  foundDataTypes?: string;
  discoveredDataTypes?: string[];
  dataTypesByNetwork?: Record<string, Record<string, number>>;
  sme2Found?: boolean;
  probeResults?: PlusOneProbeResult[];
  networksCount?: number;
  typesCount?: number;
  skippedZeroCost?: number;
  deletedTestPlansCount?: number;
  pbSyncedCount?: number;
  balance?: number | null;
  lastSyncedAt?: string;
  nextAutoSyncAt?: string;
  fullUrl?: string;
  httpStatus?: number | null;
  rawResponse?: string;
  config?: PlusOneProviderConfigState;
  plans?: ServerMergedDataPlan[];
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/plusone/sync-plans', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify(options || {}),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      invalidKey: Boolean(data?.invalidKey),
      aborted: Boolean(data?.aborted),
      skipped: Boolean(data?.skipped),
      keptOldPlans: Boolean(data?.keptOldPlans),
      oldCount: typeof data?.oldCount === 'number' ? data.oldCount : undefined,
      newCount: typeof data?.newCount === 'number' ? data.newCount : undefined,
      insertedCount: typeof data?.insertedCount === 'number' ? data.insertedCount : undefined,
      updatedCount: typeof data?.updatedCount === 'number' ? data.updatedCount : undefined,
      deactivatedStaleCount:
        typeof data?.deactivatedStaleCount === 'number' ? data.deactivatedStaleCount : undefined,
      staleDeactivatedLabels: Array.isArray(data?.staleDeactivatedLabels)
        ? data.staleDeactivatedLabels
        : undefined,
      failedTypes: Array.isArray(data?.failedTypes) ? data.failedTypes : undefined,
      retainedTypeNotes: Array.isArray(data?.retainedTypeNotes) ? data.retainedTypeNotes : undefined,
      autoFixedNames: Array.isArray(data?.autoFixedNames) ? data.autoFixedNames : undefined,
      plansCount: Number(data?.plansCount || 0),
      parseSummary: typeof data?.parseSummary === 'string' ? data.parseSummary : undefined,
      foundDataTypes: typeof data?.foundDataTypes === 'string' ? data.foundDataTypes : undefined,
      discoveredDataTypes: Array.isArray(data?.discoveredDataTypes) ? data.discoveredDataTypes : undefined,
      dataTypesByNetwork:
        data?.dataTypesByNetwork && typeof data.dataTypesByNetwork === 'object'
          ? data.dataTypesByNetwork
          : undefined,
      sme2Found: typeof data?.sme2Found === 'boolean' ? data.sme2Found : undefined,
      probeResults: Array.isArray(data?.probeResults) ? data.probeResults : undefined,
      networksCount: typeof data?.networksCount === 'number' ? data.networksCount : undefined,
      typesCount: typeof data?.typesCount === 'number' ? data.typesCount : undefined,
      skippedZeroCost: typeof data?.skippedZeroCost === 'number' ? data.skippedZeroCost : undefined,
      deletedTestPlansCount: Number(data?.deletedTestPlansCount || 0),
      pbSyncedCount: Number(data?.pbSyncedCount || 0),
      balance: typeof data?.balance === 'number' ? data.balance : null,
      lastSyncedAt: data?.lastSyncedAt,
      nextAutoSyncAt: data?.nextAutoSyncAt,
      fullUrl: data?.fullUrl,
      httpStatus: typeof data?.httpStatus === 'number' ? data.httpStatus : res.status,
      rawResponse: typeof data?.rawResponse === 'string' ? data.rawResponse : undefined,
      config: data?.config,
      plans: Array.isArray(data?.plans) ? data.plans : undefined,
      message: data?.message,
    };
  } catch (err: any) {
    return {
      success: false,
      keptOldPlans: true,
      message: `Sync failed, showing last saved plans (${err?.message || 'Network error'})`,
    };
  }
}

export async function adminDeleteDataPlan(planId: string): Promise<{
  success: boolean;
  deletedId?: string;
  plansCount?: number;
  message?: string;
}> {
  try {
    const res = await fetch(`/api/admin/plusone/plans/${encodeURIComponent(planId)}`, {
      method: 'DELETE',
      headers: getAdminHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      deletedId: data?.deletedId,
      plansCount: typeof data?.plansCount === 'number' ? data.plansCount : undefined,
      message: data?.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to delete plan.' };
  }
}

export async function triggerAutoRefundDataTx(reference: string): Promise<{
  success: boolean;
  refunded?: boolean;
  alreadyRefunded?: boolean;
  newBalance?: number;
  message?: string;
}> {
  try {
    const res = await fetch(`/api/data/auto-refund/${encodeURIComponent(reference)}`, {
      method: 'POST',
      headers: getUserAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      refunded: Boolean(data?.refunded),
      alreadyRefunded: Boolean(data?.alreadyRefunded),
      newBalance: typeof data?.newBalance === 'number' ? data.newBalance : undefined,
      message: data?.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Unable to process auto-refund.' };
  }
}

export async function adminFetchPlusOneLogs(
  limit = 120,
  filters?: { action?: string; status?: string; q?: string }
): Promise<{
  success: boolean;
  lowBalanceAlert?: {
    timestamp: string;
    available: number;
    required: number;
    planLabel: string;
    message: string;
  } | null;
  logs: PlusOneApiLogEntry[];
  message?: string;
}> {
  try {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (filters?.action && filters.action !== 'all') qs.set('action', filters.action);
    if (filters?.status && filters.status !== 'all') qs.set('status', filters.status);
    if (filters?.q?.trim()) qs.set('q', filters.q.trim());
    const res = await fetch(`/api/admin/plusone/logs?${qs.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: getAdminHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      lowBalanceAlert: data?.lowBalanceAlert || null,
      logs: Array.isArray(data?.logs) ? data.logs : [],
      message: data?.message,
    };
  } catch (err: any) {
    return { success: false, logs: [], message: err?.message || 'Failed to load API logs.' };
  }
}

export async function adminComparePlusOneIds(): Promise<{
  success: boolean;
  checkedAt?: string;
  liveCatalogCount?: number;
  matchedCount?: number;
  mismatchCount?: number;
  missingCount?: number;
  comparisons: Record<string, LiveIdComparisonEntry>;
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/plusone/compare-ids', {
      method: 'GET',
      cache: 'no-store',
      headers: getAdminHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      checkedAt: data?.checkedAt,
      liveCatalogCount: data?.liveCatalogCount,
      matchedCount: data?.matchedCount,
      mismatchCount: data?.mismatchCount,
      missingCount: data?.missingCount,
      comparisons: data?.comparisons || {},
      message: data?.message,
    };
  } catch (err: any) {
    return {
      success: false,
      comparisons: {},
      message: err?.message || 'Failed to compare live variation IDs.',
    };
  }
}

export async function adminFixMismatchedIds(): Promise<{
  success: boolean;
  fixedCount?: number;
  deactivatedStaleCount?: number;
  fixedPlans?: Array<{ label: string; oldId: string; newId: string }>;
  deactivatedStale?: string[];
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/plusone/fix-mismatched-ids', {
      method: 'POST',
      headers: getAdminHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      fixedCount: data?.fixedCount,
      deactivatedStaleCount: data?.deactivatedStaleCount,
      fixedPlans: data?.fixedPlans,
      deactivatedStale: data?.deactivatedStale,
      message: data?.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to fix mismatched IDs.' };
  }
}

export async function adminDeleteInvalidPlans(): Promise<{
  success: boolean;
  deletedCount?: number;
  deletedLabels?: string[];
  remainingPlansCount?: number;
  plans?: ServerMergedDataPlan[];
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/plusone/delete-invalid-plans', {
      method: 'POST',
      headers: getAdminHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      deletedCount: Number(data?.deletedCount || 0),
      deletedLabels: Array.isArray(data?.deletedLabels) ? data.deletedLabels : [],
      remainingPlansCount: Number(data?.remainingPlansCount || 0),
      plans: Array.isArray(data?.plans) ? data.plans : undefined,
      message: data?.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to delete invalid plans.' };
  }
}

export async function adminSetStrict24hFilter(enabled: boolean): Promise<{
  success: boolean;
  strict24hOnly?: boolean;
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/plusone/strict-24h-filter', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify({ enabled }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      strict24hOnly: Boolean(data?.strict24hOnly),
      message: data?.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to update strict 24h filter.' };
  }
}

export async function adminTestBuyDataPlan(params: {
  planId: string;
  phone: string;
  mode: 'selected' | 'smallest';
}): Promise<TestBuyResponse> {
  try {
    const res = await fetch('/api/admin/plusone/test-buy', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(data?.success),
      reference: data?.reference,
      httpStatus: data?.httpStatus ?? res.status,
      durationMs: data?.durationMs,
      planSent: data?.planSent,
      phoneRaw: data?.phoneRaw,
      phoneSent: data?.phoneSent,
      requestPayload: data?.requestPayload,
      rawResponse: data?.rawResponse,
      parsedResponse: data?.parsedResponse,
      providerMessage: data?.providerMessage || data?.message,
      isInvalidPlan: Boolean(data?.isInvalidPlan),
      message: data?.message,
    };
  } catch (err: any) {
    return {
      success: false,
      httpStatus: null,
      providerMessage: err?.message || 'No response from provider - Timeout after 30s',
      message: err?.message || 'Network error executing Test Buy.',
    };
  }
}

export interface Debug500MbLivePlan {
  livePlanId: string;
  name: string;
  size: string;
  type: string;
  price: string;
  displayPrice: string;
  validityDays: string;
  priceType: string;
  networkId: number | string;
  networkName: string;
  rawFields: Record<string, any>;
}

export interface Debug500MbComparisonRow {
  type: string;
  localRecordId: string;
  localPlanId: string;
  livePlanId: string;
  isSame: boolean;
  statusLabel: string;
  liveNetworkId: number | string;
  localNetworkId: number | string;
  livePrice: string;
  liveDisplayPrice: string;
  localCost: number | null;
  localSell: number | null;
  localIsActive: boolean | null;
  liveRaw: Record<string, any> | null;
}

export interface Debug500MbResponse {
  success: boolean;
  checkedAt?: string;
  endpointUsed?: string;
  httpStatus?: number | null;
  error?: string | null;
  balance?: number | null;
  balanceError?: string | null;
  networkMapping?: Array<{
    network: string;
    liveId: number | string;
    configuredId: number | null;
    match: boolean;
  }>;
  configuredNetworkToId?: Record<string, number>;
  liveMtn500Plans?: Debug500MbLivePlan[];
  localMtn500Plans?: ServerMergedDataPlan[];
  comparisonRows?: Debug500MbComparisonRow[];
  message?: string;
}

export type Debug500MbStrategy =
  | 'standard'
  | 'network_string'
  | 'plan_and_variation_id'
  | 'all_id_fields'
  | 'auto_probe';

export interface Debug500MbTestAttempt {
  strategy: string;
  label: string;
  reference: string;
  requestPayload: Record<string, any>;
  httpStatus: number | null;
  durationMs: number;
  succeeded: boolean;
  extractedError: string;
  rawResponse: string;
  parsedResponse: any;
}

export interface Debug500MbTestResponse {
  success: boolean;
  source?: string;
  phoneSent?: string;
  livePlanUsed?: Debug500MbLivePlan;
  attempts?: Debug500MbTestAttempt[];
  message?: string;
}

export async function adminFetchDebug500Mb(): Promise<Debug500MbResponse> {
  try {
    const res = await fetch('/api/admin/plusone/debug-500mb', {
      method: 'GET',
      headers: getAdminHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      checkedAt: data?.checkedAt,
      endpointUsed: data?.endpointUsed,
      httpStatus: data?.httpStatus ?? res.status,
      error: data?.error || data?.message || null,
      balance: typeof data?.balance === 'number' ? data.balance : null,
      balanceError: data?.balanceError || null,
      networkMapping: Array.isArray(data?.networkMapping) ? data.networkMapping : [],
      configuredNetworkToId: data?.configuredNetworkToId || {},
      liveMtn500Plans: Array.isArray(data?.liveMtn500Plans) ? data.liveMtn500Plans : [],
      localMtn500Plans: Array.isArray(data?.localMtn500Plans) ? data.localMtn500Plans : [],
      comparisonRows: Array.isArray(data?.comparisonRows) ? data.comparisonRows : [],
      message: data?.message,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Failed to fetch live Debug 500MB comparison.',
    };
  }
}

export async function adminRunDebug500MbTestBuy(params: {
  phone: string;
  livePlanId?: string;
  livePlanType?: string;
  strategy: Debug500MbStrategy;
}): Promise<Debug500MbTestResponse> {
  try {
    const res = await fetch('/api/admin/plusone/debug-500mb/test-buy', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      source: data?.source,
      phoneSent: data?.phoneSent,
      livePlanUsed: data?.livePlanUsed,
      attempts: Array.isArray(data?.attempts) ? data.attempts : [],
      message: data?.message,
    };
  } catch (err: any) {
    return {
      success: false,
      attempts: [],
      message: err?.message || 'Network error running Debug 500MB live test buy.',
    };
  }
}

// ==================== LIVE VTU SERVICES (AIRTIME, ELECTRICITY, CABLE TV, EXAM PIN & ADMIN TOGGLES) ====================

export interface VtuServicesStatus {
  data: boolean;
  airtime: boolean;
  electricity: boolean;
  cable: boolean;
  exam: boolean;
  updatedAt?: string;
  updatedBy?: string;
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
  providerDiscounts: { MTN: 3, Airtel: 3, Glo: 3, '9mobile': 3 },
  showDiscountToCustomer: true,
  minAmount: 50,
  maxAmount: 50000,
};

export function calculateAirtimePricing(
  rawAmount: number,
  discountPercent: number
): {
  faceAmount: number;
  discountPercent: number;
  youPay: number;
  youSave: number;
} {
  const faceAmount = Number.isFinite(rawAmount) && rawAmount > 0 ? Math.round(rawAmount) : 0;
  const pct =
    Number.isFinite(discountPercent) && discountPercent > 0
      ? Math.min(20, Math.round(discountPercent * 100) / 100)
      : 0;
  if (faceAmount <= 0) {
    return { faceAmount: 0, discountPercent: pct, youPay: 0, youSave: 0 };
  }
  const youPay = Math.max(1, Math.round(faceAmount - (faceAmount * pct) / 100));
  const youSave = Math.max(0, faceAmount - youPay);
  return { faceAmount, discountPercent: pct, youPay, youSave };
}

export interface VtuPurchaseApiResult {
  success: boolean;
  duplicate?: boolean;
  refunded?: boolean;
  code?: string;
  provider?: string;
  status?: 'success' | 'pending' | 'failed';
  reference?: string;
  providerRef?: string;
  providerTxId?: string;
  transactionId?: string;
  amount?: number;
  faceAmount?: number;
  discountPercent?: number;
  discountSaved?: number;
  providerCost?: number;
  profit?: number;
  previousBalance?: number;
  newBalance?: number;
  token?: string;
  units?: string;
  pins?: Array<{ pin: string; serial: string }>;
  customerName?: string;
  message?: string;
}

export interface ElectricityProviderItem {
  id: string;
  code: string;
  name: string;
  shortName: string;
  minAmount: number;
}

export interface CablePlanItem {
  id: string;
  providerId: string;
  provider: 'DSTV' | 'GOTV' | 'STARTIMES' | string;
  name: string;
  price: number;
  providerCost: number;
  validity?: string;
}

export interface ExamPlanItem {
  id: string;
  code: string;
  name: string;
  description: string;
  price: number;
  providerCost: number;
}

export function generateVtuReference(_prefix?: 'NAZAIR' | 'NAZELEC' | 'NAZCAB' | 'NAZEXAM'): string {
  return generateNaznetVtuTransactionId();
}

export async function fetchVtuServicesStatus(): Promise<{
  success: boolean;
  providerConfigured: boolean;
  services: VtuServicesStatus;
}> {
  const fallback: VtuServicesStatus = {
    data: true,
    airtime: true,
    electricity: true,
    cable: true,
    exam: true,
  };
  try {
    const res = await fetch('/api/vtu/services-status', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success || !data?.services) {
      return { success: false, providerConfigured: true, services: fallback };
    }
    return {
      success: true,
      providerConfigured: Boolean(data.providerConfigured),
      services: {
        data: data.services.data !== false,
        airtime: data.services.airtime !== false,
        electricity: data.services.electricity !== false,
        cable: data.services.cable !== false,
        exam: data.services.exam !== false,
        updatedAt: data.services.updatedAt,
        updatedBy: data.services.updatedBy,
      },
    };
  } catch {
    return { success: false, providerConfigured: true, services: fallback };
  }
}

export async function adminUpdateVtuServicesStatus(
  patch: Partial<Pick<VtuServicesStatus, 'data' | 'airtime' | 'electricity' | 'cable' | 'exam'>>
): Promise<{
  success: boolean;
  services?: VtuServicesStatus;
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/vtu/services-status', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify(patch),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      services: data?.services,
      message: data?.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to update VTU service toggle.' };
  }
}

export async function fetchAirtimeDiscountSettings(): Promise<{
  success: boolean;
  settings: AirtimeDiscountSettings;
}> {
  try {
    const res = await fetch('/api/vtu/airtime-settings', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success || !data?.settings) {
      return { success: false, settings: DEFAULT_AIRTIME_DISCOUNT_SETTINGS };
    }
    const s = data.settings;
    return {
      success: true,
      settings: {
        discounts: {
          MTN: Number.isFinite(Number(s.discounts?.MTN)) ? Number(s.discounts.MTN) : 2,
          Airtel: Number.isFinite(Number(s.discounts?.Airtel)) ? Number(s.discounts.Airtel) : 2,
          Glo: Number.isFinite(Number(s.discounts?.Glo)) ? Number(s.discounts.Glo) : 2,
          '9mobile': Number.isFinite(Number(s.discounts?.['9mobile']))
            ? Number(s.discounts['9mobile'])
            : 2,
        },
        showDiscountToCustomer: s.showDiscountToCustomer !== false,
        minAmount: Number(s.minAmount) || 50,
        maxAmount: Number(s.maxAmount) || 50000,
        updatedAt: s.updatedAt,
      },
    };
  } catch {
    return { success: false, settings: DEFAULT_AIRTIME_DISCOUNT_SETTINGS };
  }
}

export async function adminFetchAirtimeDiscountSettings(): Promise<{
  success: boolean;
  settings: AirtimeDiscountSettings;
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/vtu/airtime-settings', {
      method: 'GET',
      headers: getAdminHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success || !data?.settings) {
      return {
        success: false,
        settings: DEFAULT_AIRTIME_DISCOUNT_SETTINGS,
        message: data?.message,
      };
    }
    return { success: true, settings: data.settings };
  } catch (err: any) {
    return {
      success: false,
      settings: DEFAULT_AIRTIME_DISCOUNT_SETTINGS,
      message: err?.message || 'Failed to load airtime settings.',
    };
  }
}

export async function adminSaveAirtimeDiscountSettings(payload: {
  discounts: AirtimeNetworkRateMap;
  providerDiscounts?: AirtimeNetworkRateMap;
  showDiscountToCustomer: boolean;
}): Promise<{
  success: boolean;
  settings?: AirtimeDiscountSettings;
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/vtu/airtime-settings', {
      method: 'POST',
      headers: getAdminHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      settings: data?.settings,
      message: data?.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to save airtime settings.' };
  }
}

async function parseVtuPurchaseResponse(
  res: Response,
  fallbackRef: string,
  serviceLabel: string
): Promise<VtuPurchaseApiResult> {
  const data = await res.json().catch(() => ({}));
  return {
    success: Boolean(res.ok && data?.success),
    duplicate: Boolean(data?.duplicate),
    refunded: Boolean(data?.refunded),
    code: data?.code,
    provider: data?.provider,
    status: data?.status,
    reference: data?.reference || fallbackRef,
    providerRef: data?.providerRef,
    providerTxId: data?.providerTxId,
    transactionId: data?.transactionId,
    amount: typeof data?.amount === 'number' ? data.amount : undefined,
    faceAmount: typeof data?.faceAmount === 'number' ? data.faceAmount : undefined,
    discountPercent: typeof data?.discountPercent === 'number' ? data.discountPercent : undefined,
    discountSaved: typeof data?.discountSaved === 'number' ? data.discountSaved : undefined,
    providerCost: typeof data?.providerCost === 'number' ? data.providerCost : undefined,
    profit: typeof data?.profit === 'number' ? data.profit : undefined,
    previousBalance: typeof data?.previousBalance === 'number' ? data.previousBalance : undefined,
    newBalance: typeof data?.newBalance === 'number' ? data.newBalance : undefined,
    token: typeof data?.token === 'string' ? data.token : undefined,
    units: typeof data?.units === 'string' ? data.units : undefined,
    pins: Array.isArray(data?.pins) ? data.pins : undefined,
    customerName: typeof data?.customerName === 'string' ? data.customerName : undefined,
    message: String(
      data?.message || (res.ok ? `${serviceLabel} completed.` : `${serviceLabel} failed. Please try again.`)
    ),
  };
}

export async function executeServerBuyAirtime(params: {
  network: string;
  phone: string;
  amount: number;
  reference: string;
}): Promise<VtuPurchaseApiResult> {
  const token = String(pb?.authStore?.token || '').trim();
  if (!token) return { success: false, message: 'Please sign in to buy airtime.' };
  try {
    const res = await fetch('/api/vtu/airtime', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify({
        network: params.network,
        phone_number: params.phone,
        amount: params.amount,
        reference: params.reference,
      }),
    });
    return await parseVtuPurchaseResponse(res, params.reference, 'Airtime purchase');
  } catch (err: any) {
    return {
      success: false,
      reference: params.reference,
      message: err?.message || 'Network error while purchasing airtime. You can safely retry.',
    };
  }
}

export async function fetchServerElectricityProviders(): Promise<{
  success: boolean;
  live: boolean;
  providers: ElectricityProviderItem[];
}> {
  try {
    const res = await fetch('/api/vtu/electricity/providers', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      live: Boolean(data?.live),
      providers: Array.isArray(data?.providers) ? data.providers : [],
    };
  } catch {
    return { success: false, live: false, providers: [] };
  }
}

export async function verifyServerElectricityMeter(params: {
  provider: string;
  disco?: string;
  meterType?: 'prepaid' | 'postpaid' | 'Prepaid' | 'Postpaid' | '';
  meterNumber: string;
}): Promise<{
  success: boolean;
  verified: boolean;
  customerName?: string;
  address?: string;
  meterNumber?: string;
  meterType?: string;
  minAmount?: number;
  message?: string;
}> {
  const token = String(pb?.authStore?.token || '').trim();
  if (!token) return { success: false, verified: false, message: 'Please sign in to verify a meter.' };
  const normalizedMeterType: 'prepaid' | 'postpaid' =
    String(params.meterType || '').trim().toLowerCase() === 'postpaid' ? 'postpaid' : 'prepaid';
  const cleanMeter = String(params.meterNumber || '').replace(/\s+/g, '');
  try {
    const res = await fetch('/api/vtu/electricity/verify', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify({
        provider: params.provider,
        disco: params.disco || params.provider,
        meter_number: cleanMeter,
        meterNumber: cleanMeter,
        meter_type: normalizedMeterType,
        meterType: normalizedMeterType,
      }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      verified: Boolean(res.ok && data?.verified),
      customerName: data?.customerName,
      address: data?.address,
      meterNumber: data?.meterNumber || cleanMeter,
      meterType: data?.meterType || normalizedMeterType,
      minAmount: typeof data?.minAmount === 'number' ? data.minAmount : undefined,
      message: data?.message,
    };
  } catch (err: any) {
    return {
      success: false,
      verified: false,
      message: err?.message || 'Network error verifying meter number.',
    };
  }
}

export async function executeServerBuyElectricity(params: {
  provider: string;
  disco?: string;
  meterType?: 'prepaid' | 'postpaid' | 'Prepaid' | 'Postpaid' | '';
  meterNumber: string;
  amount: number;
  phone?: string;
  customerName?: string;
  reference: string;
}): Promise<VtuPurchaseApiResult> {
  const token = String(pb?.authStore?.token || '').trim();
  if (!token) return { success: false, message: 'Please sign in to pay electricity bills.' };
  const normalizedMeterType: 'prepaid' | 'postpaid' =
    String(params.meterType || '').trim().toLowerCase() === 'postpaid' ? 'postpaid' : 'prepaid';
  const cleanMeter = String(params.meterNumber || '').replace(/\s+/g, '');
  try {
    const res = await fetch('/api/vtu/electricity/buy', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify({
        ...params,
        disco: params.disco || params.provider,
        meter_number: cleanMeter,
        meterNumber: cleanMeter,
        meter_type: normalizedMeterType,
        meterType: normalizedMeterType,
      }),
    });
    return await parseVtuPurchaseResponse(res, params.reference, 'Electricity payment');
  } catch (err: any) {
    return {
      success: false,
      reference: params.reference,
      message: err?.message || 'Network error while paying electricity bill. You can safely retry.',
    };
  }
}

export async function fetchServerCablePlans(provider?: string): Promise<{
  success: boolean;
  live: boolean;
  plans: CablePlanItem[];
}> {
  try {
    const qs = provider ? `?provider=${encodeURIComponent(provider)}` : '';
    const res = await fetch(`/api/vtu/cable/plans${qs}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      live: Boolean(data?.live),
      plans: Array.isArray(data?.plans) ? data.plans : [],
    };
  } catch {
    return { success: false, live: false, plans: [] };
  }
}

export async function verifyServerCableSmartcard(params: {
  provider: string;
  smartcardNumber: string;
}): Promise<{
  success: boolean;
  verified: boolean;
  customerName?: string;
  currentBouquet?: string;
  status?: string;
  message?: string;
}> {
  const token = String(pb?.authStore?.token || '').trim();
  if (!token) return { success: false, verified: false, message: 'Please sign in to verify a smartcard.' };
  try {
    const res = await fetch('/api/vtu/cable/verify', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      verified: Boolean(res.ok && data?.verified),
      customerName: data?.customerName,
      currentBouquet: data?.currentBouquet,
      status: data?.status,
      message: data?.message,
    };
  } catch (err: any) {
    return {
      success: false,
      verified: false,
      message: err?.message || 'Network error verifying smartcard number.',
    };
  }
}

export async function executeServerBuyCable(params: {
  provider: string;
  planId: string;
  smartcardNumber: string;
  phone?: string;
  customerName?: string;
  reference: string;
}): Promise<VtuPurchaseApiResult> {
  const token = String(pb?.authStore?.token || '').trim();
  if (!token) return { success: false, message: 'Please sign in to subscribe Cable TV.' };
  try {
    const res = await fetch('/api/vtu/cable/buy', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify(params),
    });
    return await parseVtuPurchaseResponse(res, params.reference, 'Cable TV subscription');
  } catch (err: any) {
    return {
      success: false,
      reference: params.reference,
      message: err?.message || 'Network error while processing Cable TV subscription.',
    };
  }
}

export async function fetchServerExamPlans(): Promise<{
  success: boolean;
  live: boolean;
  plans: ExamPlanItem[];
}> {
  try {
    const res = await fetch('/api/vtu/exam/plans', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      live: Boolean(data?.live),
      plans: Array.isArray(data?.plans) ? data.plans : [],
    };
  } catch {
    return { success: false, live: false, plans: [] };
  }
}

export async function executeServerBuyExamPin(params: {
  examType: string;
  quantity: number;
  reference: string;
}): Promise<VtuPurchaseApiResult> {
  const token = String(pb?.authStore?.token || '').trim();
  if (!token) return { success: false, message: 'Please sign in to buy Exam PINs.' };
  try {
    const res = await fetch('/api/vtu/exam/buy', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify(params),
    });
    return await parseVtuPurchaseResponse(res, params.reference, 'Exam PIN purchase');
  } catch (err: any) {
    return {
      success: false,
      reference: params.reference,
      message: err?.message || 'Network error while purchasing Exam PIN.',
    };
  }
}

