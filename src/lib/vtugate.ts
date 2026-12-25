import { pb } from './pocketbaseClient';
import { buildStaffAuthHeaders } from './staffManagement';
import { getActiveEasyBuyStaffSession } from './easyBuyStaffApi';

export type VtugateReliabilityTier = 'reliable' | 'occasional_delays' | 'frequent_issues';
export type VtugateIdStatus = 'matched' | 'mismatch' | 'invalid' | 'unchecked';

export interface VtugateClientPlan {
  id: string;
  pbRecordId?: string;
  provider: 'vtugate';
  serviceId?: string;
  providerPlanId: string;
  livePlanIdCandidate?: string;
  idStatus?: VtugateIdStatus;
  network: 'MTN' | 'Airtel' | 'Glo' | '9mobile';
  type: string;
  subtype?: string;
  size: string;
  displayName: string;
  sizeMb: number;
  validity: string;
  providerCost: number;
  vtugatePrice: number;
  sellingPrice: number;
  vtugateReliability: VtugateReliabilityTier;
  reliabilityLabel: string;
  reliabilityColor: 'green' | 'orange' | 'red';
  verifiedAt?: string | null;
  verifiedIn24h?: boolean;
  isActive: boolean;
  updatedAt: string;
}

export interface VtuProviderSettings {
  plusonedataEnabled: boolean;
  vtugateEnabled: boolean;
  vtugateHideRiskyPlans: boolean;
  vtugateAllowSales: boolean;
  vtugateAutoSyncEnabled: boolean;
  vtugateStrict24hOnly: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface VtugateLogEntry {
  id: string;
  timestamp: string;
  action: string;
  method: string;
  endpoint: string;
  reference: string;
  request?: any;
  response?: any;
  responseStatus: number | null;
  durationMs: number;
  ok: boolean;
  error?: string;
}

export interface ProvidersStatusResponse {
  success: boolean;
  plusonedata: {
    enabled: boolean;
    online: boolean;
    label: string;
  };
  vtugate: {
    enabled: boolean;
    widgetVisible?: boolean;
    allowSales?: boolean;
    hideRiskyPlans?: boolean;
    autoSyncEnabled?: boolean;
    strict24hOnly?: boolean;
    configured: boolean;
    online: boolean;
    balance: number | null;
    balanceHealthy: boolean;
    balanceThreshold: number;
    label: string;
    lastSyncedAt: string | null;
    isLiveSynced?: boolean;
    lastSyncError?: string | null;
    plansCount: number;
    message?: string;
  };
  updatedAt?: string;
}

export interface VtugatePlansResponse {
  success: boolean;
  provider: 'vtugate';
  mode: 'managed';
  enabled: boolean;
  hideRiskyPlans?: boolean;
  strict24hOnly?: boolean;
  configured: boolean;
  lastSyncedAt: string | null;
  isLiveSynced?: boolean;
  nextAutoSyncAt: string | null;
  autoSyncIntervalMinutes: number;
  plansCount: number;
  typeCounts?: Record<string, number>;
  plans: VtugateClientPlan[];
}

export interface VtugateBuyResult {
  success: boolean;
  duplicate?: boolean;
  refunded?: boolean;
  code?: string;
  provider: 'vtugate';
  providerUsed: 'vtugate';
  status?: 'success' | 'pending' | 'failed';
  reference?: string;
  transactionId?: string;
  network?: string;
  planSize?: string;
  planType?: string;
  validity?: string;
  phone?: string;
  amount?: number;
  previousBalance?: number;
  newBalance?: number;
  providerResponse?: string;
  message: string;
}

export interface AdminProviderSettingsResponse {
  success: boolean;
  settings: VtuProviderSettings;
  vtugate: {
    configured: boolean;
    maskedKey: string;
    rootUrl?: string;
    baseUrl: string;
    balance: number | null;
    businessName?: string;
    email?: string;
    kycStatus?: string;
    virtualAccountsCount?: number;
    online: boolean;
    balanceHealthy: boolean;
    balanceThreshold: number;
    lastSyncedAt: string | null;
    workingPlansEndpoint?: string | null;
    isLiveSynced?: boolean;
    lastSyncError?: string | null;
    plansCount: number;
    typeCounts?: Record<string, number>;
    nextAutoSyncAt?: string | null;
    message?: string;
  };
}

export interface AdminVtugatePlansPayload {
  success: boolean;
  provider: 'vtugate';
  mode: 'managed';
  configured: boolean;
  maskedKey: string;
  rootUrl: string;
  baseUrl: string;
  online: boolean;
  balance: number | null;
  businessName?: string;
  email?: string;
  kycStatus?: string;
  virtualAccountsCount?: number;
  balanceHealthy: boolean;
  balanceMessage: string;
  lastSyncedAt: string | null;
  workingPlansEndpoint?: string | null;
  isLiveSynced: boolean;
  lastSyncError: string | null;
  nextAutoSyncAt: string;
  settings: VtuProviderSettings;
  typeCounts: Record<string, number>;
  plansCount: number;
  plans: VtugateClientPlan[];
  recentLogs: VtugateLogEntry[];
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

export function generateVtugateReference(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000)
    .toString(16)
    .toUpperCase()
    .padStart(3, '0');
  return `NZ-VTU-${yyyy}${mm}${dd}-V${rand}`;
}

export async function fetchProvidersStatus(): Promise<ProvidersStatusResponse | null> {
  try {
    const res = await fetch('/api/providers/status', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as ProvidersStatusResponse | null;
    return data && data.success ? data : null;
  } catch {
    return null;
  }
}

export async function fetchVtugateDataPlans(
  network?: string
): Promise<VtugatePlansResponse | null> {
  try {
    const q = network ? `?network=${encodeURIComponent(network)}` : '';
    const res = await fetch(`/api/vtugate/data/plans${q}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as VtugatePlansResponse | null;
    return data && data.success ? data : null;
  } catch {
    return null;
  }
}

export async function purchaseVtugateData(params: {
  planId: string;
  providerPlanId: string;
  phone: string;
  reference: string;
}): Promise<VtugateBuyResult> {
  try {
    const res = await fetch('/api/vtugate/data/buy', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify(params),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      duplicate: Boolean(data?.duplicate),
      refunded: Boolean(data?.refunded),
      code: data?.code,
      provider: 'vtugate',
      providerUsed: 'vtugate',
      status: data?.status || (res.ok && data?.success ? 'success' : 'failed'),
      reference: data?.reference || params.reference,
      transactionId: data?.transactionId,
      network: data?.network,
      planSize: data?.planSize,
      planType: data?.planType,
      validity: data?.validity,
      phone: data?.phone || params.phone,
      amount: typeof data?.amount === 'number' ? data.amount : undefined,
      previousBalance:
        typeof data?.previousBalance === 'number' ? data.previousBalance : undefined,
      newBalance: typeof data?.newBalance === 'number' ? data.newBalance : undefined,
      providerResponse: data?.providerResponse,
      message:
        data?.message ||
        (res.ok && data?.success ? 'Delivered via VTUGate' : 'VTUGate purchase failed.'),
    };
  } catch {
    return {
      success: false,
      provider: 'vtugate',
      providerUsed: 'vtugate',
      status: 'failed',
      reference: params.reference,
      message: 'Network error contacting VTUGate server route.',
    };
  }
}

export async function adminFetchProviderSettings(): Promise<AdminProviderSettingsResponse | null> {
  try {
    const res = await fetch('/api/admin/providers/settings', {
      method: 'GET',
      headers: getAdminAuthHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as AdminProviderSettingsResponse | null;
    return data && data.success ? data : null;
  } catch {
    return null;
  }
}

export async function adminUpdateProviderSettings(
  payload: Partial<
    Pick<
      VtuProviderSettings,
      | 'plusonedataEnabled'
      | 'vtugateEnabled'
      | 'vtugateHideRiskyPlans'
      | 'vtugateAllowSales'
      | 'vtugateAutoSyncEnabled'
      | 'vtugateStrict24hOnly'
    >
  >
): Promise<{
  success: boolean;
  settings?: VtuProviderSettings;
  message: string;
}> {
  try {
    const res = await fetch('/api/admin/providers/settings', {
      method: 'PATCH',
      headers: getAdminAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      settings: data?.settings,
      message: data?.message || (res.ok ? 'Updated.' : 'Failed to update provider settings.'),
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error updating provider settings.',
    };
  }
}

export async function adminFetchVtugatePlans(
  refresh = false
): Promise<AdminVtugatePlansPayload | null> {
  try {
    const res = await fetch(`/api/admin/vtugate/plans${refresh ? '?refresh=1' : ''}`, {
      method: 'GET',
      headers: getAdminAuthHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as AdminVtugatePlansPayload | null;
    return data && data.success ? data : null;
  } catch {
    return null;
  }
}

export async function adminFetchVtugateBalance(): Promise<{
  success: boolean;
  configured: boolean;
  online: boolean;
  balance: number | null;
  businessName?: string;
  email?: string;
  kycStatus?: string;
  virtualAccountsCount?: number;
  endpoint?: string;
  requestUrl?: string;
  httpStatus?: number | null;
  responseBody?: any;
  durationMs?: number;
  balanceHealthy: boolean;
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/vtugate/balance', {
      method: 'GET',
      headers: getAdminAuthHeaders(),
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(data?.success),
      configured: Boolean(data?.configured),
      online: Boolean(data?.online),
      balance: typeof data?.balance === 'number' ? data.balance : null,
      businessName: typeof data?.businessName === 'string' ? data.businessName : '',
      email: typeof data?.email === 'string' ? data.email : '',
      kycStatus: typeof data?.kycStatus === 'string' ? data.kycStatus : '',
      virtualAccountsCount:
        typeof data?.virtualAccountsCount === 'number' ? data.virtualAccountsCount : undefined,
      endpoint: typeof data?.endpoint === 'string' ? data.endpoint : undefined,
      requestUrl: typeof data?.requestUrl === 'string' ? data.requestUrl : data?.endpoint,
      httpStatus: typeof data?.httpStatus === 'number' ? data.httpStatus : null,
      responseBody: data?.responseBody ?? null,
      durationMs: typeof data?.durationMs === 'number' ? data.durationMs : undefined,
      balanceHealthy: Boolean(data?.balanceHealthy),
      message: data?.message || '',
    };
  } catch (err: any) {
    return {
      success: false,
      configured: false,
      online: false,
      balance: null,
      balanceHealthy: false,
      message: err?.message || 'Network error fetching VTUGate balance.',
    };
  }
}

export async function adminTestVtugateConnection(): Promise<{
  success: boolean;
  configured: boolean;
  online: boolean;
  balance: number | null;
  businessName?: string;
  email?: string;
  kycStatus?: string;
  virtualAccountsCount?: number;
  endpoint?: string;
  requestUrl?: string;
  httpStatus?: number | null;
  responseBody?: any;
  durationMs?: number;
  balanceHealthy: boolean;
  message: string;
}> {
  try {
    const res = await fetch('/api/admin/vtugate/test-connection', {
      method: 'POST',
      headers: getAdminAuthHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      configured: Boolean(data?.configured),
      online: Boolean(data?.online),
      balance: typeof data?.balance === 'number' ? data.balance : null,
      businessName: typeof data?.businessName === 'string' ? data.businessName : '',
      email: typeof data?.email === 'string' ? data.email : '',
      kycStatus: typeof data?.kycStatus === 'string' ? data.kycStatus : '',
      virtualAccountsCount:
        typeof data?.virtualAccountsCount === 'number' ? data.virtualAccountsCount : undefined,
      endpoint: typeof data?.endpoint === 'string' ? data.endpoint : undefined,
      requestUrl: typeof data?.requestUrl === 'string' ? data.requestUrl : data?.endpoint,
      httpStatus: typeof data?.httpStatus === 'number' ? data.httpStatus : null,
      responseBody: data?.responseBody ?? null,
      durationMs: typeof data?.durationMs === 'number' ? data.durationMs : undefined,
      balanceHealthy: Boolean(data?.balanceHealthy),
      message:
        data?.message ||
        (res.ok ? 'Connected to VTUGate.' : 'Could not connect to VTUGate accountdetails.'),
    };
  } catch (err: any) {
    return {
      success: false,
      configured: false,
      online: false,
      balance: null,
      balanceHealthy: false,
      message: err?.message || 'Network error testing VTUGate connection.',
    };
  }
}

export async function adminCheckVtugateTxStatus(reference: string): Promise<{
  success: boolean;
  endpoint?: string;
  data?: any;
  message: string;
}> {
  try {
    const res = await fetch('/api/admin/vtugate/transaction-status', {
      method: 'POST',
      headers: getAdminAuthHeaders(),
      body: JSON.stringify({ reference }),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      endpoint: data?.endpoint,
      data: data?.data,
      message: data?.message || 'Could not fetch transaction status.',
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function adminFetchVtugateTxHistory(): Promise<{
  success: boolean;
  endpoint?: string;
  data?: any;
  message: string;
}> {
  try {
    const res = await fetch('/api/admin/vtugate/transaction-history', {
      method: 'POST',
      headers: getAdminAuthHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      endpoint: data?.endpoint,
      data: data?.data,
      message: data?.message || 'Could not fetch transaction history.',
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function adminSyncVtugatePlans(): Promise<{
  success: boolean;
  configured?: boolean;
  requestUrl?: string;
  httpStatus?: number | null;
  responseBody?: any;
  workingEndpoint?: string | null;
  triedEndpoints?: Array<{
    url: string;
    status: number | null;
    params?: Record<string, string>;
    error?: string;
    responseBody?: any;
  }>;
  plansCount?: number;
  inserted?: number;
  updated?: number;
  syncedAt?: string;
  plans?: VtugateClientPlan[];
  typeCounts?: Record<string, number>;
  message: string;
}> {
  try {
    const res = await fetch('/api/admin/vtugate/sync-plans', {
      method: 'POST',
      headers: getAdminAuthHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    if (data?.workingEndpoint) {
      console.log('[VTUGate] Sync succeeded using endpoint:', data.workingEndpoint);
    } else if (Array.isArray(data?.triedEndpoints) && data.triedEndpoints.length > 0) {
      console.warn('[VTUGate] Sync tried endpoints:', data.triedEndpoints);
    }
    return {
      success: Boolean(res.ok && data?.success),
      configured: data?.configured,
      requestUrl: typeof data?.requestUrl === 'string' ? data.requestUrl : data?.endpoint,
      httpStatus: typeof data?.httpStatus === 'number' ? data.httpStatus : res.status,
      responseBody: data?.responseBody ?? null,
      workingEndpoint: data?.workingEndpoint ?? null,
      triedEndpoints: data?.triedEndpoints,
      plansCount: data?.plansCount,
      inserted: data?.inserted,
      updated: data?.updated,
      syncedAt: data?.syncedAt,
      plans: data?.plans,
      typeCounts: data?.typeCounts,
      message:
        data?.message || (res.ok ? 'VTUGate plans synced.' : 'Failed to sync VTUGate plans.'),
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error syncing VTUGate plans.',
    };
  }
}

export async function adminCheckVtugateLiveIds(): Promise<{
  success: boolean;
  matchedCount?: number;
  mismatchCount?: number;
  invalidCount?: number;
  plans?: VtugateClientPlan[];
  message: string;
}> {
  try {
    const res = await fetch('/api/admin/vtugate/check-live-ids', {
      method: 'POST',
      headers: getAdminAuthHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      matchedCount: data?.matchedCount,
      mismatchCount: data?.mismatchCount,
      invalidCount: data?.invalidCount,
      plans: data?.plans,
      message: data?.message || 'Live ID check failed.',
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error checking live IDs.',
    };
  }
}

export async function adminFixVtugateMismatchedIds(): Promise<{
  success: boolean;
  fixedCount?: number;
  plans?: VtugateClientPlan[];
  message: string;
}> {
  try {
    const res = await fetch('/api/admin/vtugate/fix-mismatched-ids', {
      method: 'POST',
      headers: getAdminAuthHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      fixedCount: data?.fixedCount,
      plans: data?.plans,
      message: data?.message || 'Could not fix mismatched IDs.',
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error fixing mismatched IDs.',
    };
  }
}

export async function adminDeleteVtugateInvalidPlans(): Promise<{
  success: boolean;
  deletedCount?: number;
  plans?: VtugateClientPlan[];
  message: string;
}> {
  try {
    const res = await fetch('/api/admin/vtugate/delete-invalid-plans', {
      method: 'POST',
      headers: getAdminAuthHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      deletedCount: data?.deletedCount,
      plans: data?.plans,
      message: data?.message || 'Could not delete invalid plans.',
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error deleting invalid plans.',
    };
  }
}

export async function adminUpdateVtugatePlan(
  id: string,
  patch: { isActive?: boolean; vtugatePrice?: number; vtugateReliability?: VtugateReliabilityTier }
): Promise<{ success: boolean; plans?: VtugateClientPlan[]; message: string }> {
  try {
    const res = await fetch(`/api/admin/vtugate/plans/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: getAdminAuthHeaders(),
      body: JSON.stringify(patch),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      plans: data?.plans,
      message: data?.message || 'Update failed.',
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function adminDeleteVtugatePlan(
  id: string
): Promise<{ success: boolean; plans?: VtugateClientPlan[]; message: string }> {
  try {
    const res = await fetch(`/api/admin/vtugate/plans/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAdminAuthHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      plans: data?.plans,
      message: data?.message || 'Delete failed.',
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}
