import { buildStaffAuthHeaders } from './staffManagement';
import { getActiveEasyBuyStaffSession } from './easyBuyStaffApi';

export type CanonicalNetwork = 'MTN' | 'Airtel' | 'Glo' | '9mobile';
export type FailoverPriority = 'plusonedata_first' | 'maskawa_first';
export type MaskawaTestScenario = 'success' | 'pending' | 'failed';

export interface MaskawaFailoverConfig {
  plusonedataEnabled: boolean;
  maskawaEnabled: boolean;
  priority: FailoverPriority;
  maskawaTestMode: boolean;
  maskawaTestScenario: MaskawaTestScenario;
  updatedAt: string;
  updatedBy: string;
}

export interface MaskawaPlan {
  id: string;
  pbRecordId?: string;
  provider: 'maskawa';
  providerPlanId: string;
  network: CanonicalNetwork;
  networkId: number;
  planType: string;
  name: string;
  sizeLabel: string;
  sizeMb: number;
  validityLabel: string;
  validityDays: number;
  providerCost: number;
  sellingPrice: number;
  isActive: boolean;
  isJunk: boolean;
  junkReason?: string;
  updatedAt: string;
}

export interface CustomerPlanSummary {
  id: string;
  pbRecordId?: string;
  network: CanonicalNetwork;
  type: string;
  name: string;
  sizeMb: number;
  validityLabel: string;
  validityDays: number;
  providerCost: number;
  sellingPrice: number;
}

export interface PlanFallbackMapping {
  customerPlanId: string;
  maskawaPlanId: string | null;
  maskawaPlanCode?: string;
  maskawaNetworkId?: number;
  maskawaCost?: number;
  confirmed: boolean;
  confirmedAt?: string;
  confirmedBy?: string;
  suggestedMaskawaPlanId?: string | null;
  suggestedAt?: string;
  updatedAt: string;
}

export interface MappingRow {
  customerPlan: CustomerPlanSummary;
  mapping: PlanFallbackMapping | null;
  confirmedPlan: MaskawaPlan | null;
  suggestedPlan: MaskawaPlan | null;
  costTooHigh: boolean;
  eligibleMatches: MaskawaPlan[];
}

export interface MaskawaLogEntry {
  id: string;
  timestamp: string;
  action: string;
  method: string;
  endpoint: string;
  reference: string;
  httpStatus: number | null;
  ok: boolean;
  durationMs: number;
  message?: string;
  details?: any;
}

export interface MaskawaConfigResponse {
  success: boolean;
  config: MaskawaFailoverConfig;
  baseUrl: string;
  tokenConfigured: boolean;
  maskedToken: string;
  balance: number | null;
  online: boolean;
  balanceMessage: string;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  stats: {
    totalPlans: number;
    enabledPlans: number;
    junkPlans: number;
    confirmedMappings: number;
  };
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

export async function adminFetchMaskawaConfig(): Promise<MaskawaConfigResponse | null> {
  try {
    const res = await fetch('/api/admin/maskawa/config', {
      method: 'GET',
      headers: getAdminAuthHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as MaskawaConfigResponse | null;
    return data && data.success ? data : null;
  } catch {
    return null;
  }
}

export async function adminUpdateMaskawaConfig(
  patch: Partial<
    Pick<
      MaskawaFailoverConfig,
      'plusonedataEnabled' | 'maskawaEnabled' | 'priority' | 'maskawaTestMode' | 'maskawaTestScenario'
    >
  >
): Promise<{ success: boolean; config?: MaskawaFailoverConfig; message: string }> {
  try {
    const res = await fetch('/api/admin/maskawa/config', {
      method: 'PATCH',
      headers: getAdminAuthHeaders(),
      body: JSON.stringify(patch),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      config: data?.config,
      message: data?.message || (res.ok ? 'Saved.' : 'Could not update failover settings.'),
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error updating settings.' };
  }
}

export async function adminFetchMaskawaBalance(): Promise<{
  success: boolean;
  configured: boolean;
  online: boolean;
  balance: number | null;
  username?: string;
  email?: string;
  message: string;
}> {
  try {
    const res = await fetch('/api/admin/maskawa/balance', {
      method: 'GET',
      headers: getAdminAuthHeaders(),
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(data?.online),
      configured: Boolean(data?.configured),
      online: Boolean(data?.online),
      balance: typeof data?.balance === 'number' ? data.balance : null,
      username: data?.username,
      email: data?.email,
      message: data?.message || '',
    };
  } catch (err: any) {
    return {
      success: false,
      configured: false,
      online: false,
      balance: null,
      message: err?.message || 'Network error checking Maskawa balance.',
    };
  }
}

export async function adminFetchMaskawaPlans(refresh = false): Promise<{
  success: boolean;
  config?: MaskawaFailoverConfig;
  baseUrl?: string;
  tokenConfigured?: boolean;
  maskedToken?: string;
  lastSyncedAt?: string | null;
  lastSyncError?: string | null;
  plans: MaskawaPlan[];
  stats?: { totalPlans: number; enabledPlans: number; junkPlans: number };
} | null> {
  try {
    const res = await fetch(`/api/admin/maskawa/plans${refresh ? '?refresh=1' : ''}`, {
      method: 'GET',
      headers: getAdminAuthHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as any;
    return data && data.success ? data : null;
  } catch {
    return null;
  }
}

export async function adminSyncMaskawaPlans(): Promise<{
  success: boolean;
  plansCount?: number;
  inserted?: number;
  updated?: number;
  junkCount?: number;
  syncedAt?: string;
  balance?: number | null;
  plans?: MaskawaPlan[];
  message: string;
}> {
  try {
    const res = await fetch('/api/admin/maskawa/sync-plans', {
      method: 'POST',
      headers: getAdminAuthHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      plansCount: data?.plansCount,
      inserted: data?.inserted,
      updated: data?.updated,
      junkCount: data?.junkCount,
      syncedAt: data?.syncedAt,
      balance: typeof data?.balance === 'number' ? data.balance : null,
      plans: data?.plans,
      message: data?.message || (res.ok ? 'Synced.' : 'Sync failed.'),
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error syncing Maskawa plans.' };
  }
}

export async function adminUpdateMaskawaPlan(
  id: string,
  patch: { isActive?: boolean; sellingPrice?: number; providerCost?: number; networkId?: number }
): Promise<{ success: boolean; plans?: MaskawaPlan[]; message: string }> {
  try {
    const res = await fetch(`/api/admin/maskawa/plans/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: getAdminAuthHeaders(),
      body: JSON.stringify(patch),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      plans: data?.plans,
      message: data?.message || (res.ok ? 'Updated.' : 'Update failed.'),
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function adminDeleteMaskawaPlan(
  id: string
): Promise<{ success: boolean; plans?: MaskawaPlan[]; message: string }> {
  try {
    const res = await fetch(`/api/admin/maskawa/plans/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAdminAuthHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      plans: data?.plans,
      message: data?.message || (res.ok ? 'Deleted.' : 'Delete failed.'),
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function adminFetchMaskawaMappings(): Promise<{
  success: boolean;
  rows: MappingRow[];
  maskawaEnabledPlans: MaskawaPlan[];
} | null> {
  try {
    const res = await fetch('/api/admin/maskawa/mappings', {
      method: 'GET',
      headers: getAdminAuthHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as any;
    return data && data.success ? data : null;
  } catch {
    return null;
  }
}

export async function adminAutoSuggestMaskawaMappings(): Promise<{
  success: boolean;
  suggestedCount?: number;
  message: string;
}> {
  try {
    const res = await fetch('/api/admin/maskawa/mappings/auto-suggest', {
      method: 'POST',
      headers: getAdminAuthHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      suggestedCount: data?.suggestedCount,
      message: data?.message || 'Could not compute suggestions.',
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function adminConfirmMaskawaMapping(
  customerPlanId: string,
  maskawaPlanId: string
): Promise<{ success: boolean; mapping?: PlanFallbackMapping; message: string }> {
  try {
    const res = await fetch('/api/admin/maskawa/mappings/confirm', {
      method: 'POST',
      headers: getAdminAuthHeaders(),
      body: JSON.stringify({ customerPlanId, maskawaPlanId }),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      mapping: data?.mapping,
      message: data?.message || 'Could not confirm mapping.',
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function adminDeleteMaskawaMapping(
  customerPlanId: string
): Promise<{ success: boolean; message: string }> {
  try {
    const res = await fetch(
      `/api/admin/maskawa/mappings/${encodeURIComponent(customerPlanId)}`,
      {
        method: 'DELETE',
        headers: getAdminAuthHeaders(),
      }
    );
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      message: data?.message || 'Could not clear mapping.',
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function adminFetchMaskawaLogs(): Promise<MaskawaLogEntry[]> {
  try {
    const res = await fetch('/api/admin/maskawa/logs', {
      method: 'GET',
      headers: getAdminAuthHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => null)) as any;
    return Array.isArray(data?.logs) ? data.logs : [];
  } catch {
    return [];
  }
}

export async function adminPollPendingMaskawa(): Promise<{
  success: boolean;
  checked?: number;
  completed?: number;
  refunded?: number;
  stillPending?: number;
  message: string;
}> {
  try {
    const res = await fetch('/api/admin/maskawa/poll-pending', {
      method: 'POST',
      headers: getAdminAuthHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      checked: data?.checked,
      completed: data?.completed,
      refunded: data?.refunded,
      stillPending: data?.stillPending,
      message: data?.message || 'Could not poll pending orders.',
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}
