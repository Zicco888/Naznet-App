import {
  pb,
  runPbRequest,
  getAdminPocketBase,
  pbEnsureDataPlansCollection,
} from './pocketbaseClient';
import { DEFAULT_DATA_PLANS } from '../utils/dataPlanStorage';
import { DataPlan } from '../types';

export interface PocketBaseDataPlan {
  id: string;
  network: 'MTN' | 'Airtel' | 'Glo' | '9mobile' | string;
  type: string;
  subtype?: string;
  providerPlanId?: string;
  size: string;
  displayName?: string;
  providerOriginalName?: string;
  isCustomName?: boolean;
  sizeMb: number;
  validity: string;
  providerCost: number;
  sellingPrice: number;
  isActive: boolean;
  consecutiveInvalidFailures?: number;
  lastFailureError?: string;
  lastSuccessAt?: string | null;
  succeededIn24h?: boolean;
  autoDisabled?: boolean;
  autoDisabledReason?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface FetchPocketBaseDataPlansResult {
  plans: PocketBaseDataPlan[];
  loadedFromPocketBase: boolean;
  collectionMissing: boolean;
  autoSeeded?: boolean;
  error?: string;
}

export const VALIDITY_PRESETS = [
  '1 Day',
  '2 Days',
  '7 Days',
  '14 Days',
  '30 Days',
  '90 Days',
  '365 Days',
  'No Expiry',
] as const;

export function parseSizeToMb(size: string): number {
  const clean = String(size || '').trim().toUpperCase();
  const match = clean.match(/^([\d.]+)\s*(TB|GB|MB|KB)?/);
  if (!match) return 0;
  const val = parseFloat(match[1]);
  if (isNaN(val)) return 0;
  const unit = match[2] || 'MB';
  if (unit === 'TB') return Math.round(val * 1024 * 1024);
  if (unit === 'GB') return Math.round(val * 1024);
  if (unit === 'KB') return Number((val / 1024).toFixed(2));
  return Math.round(val);
}

export function parseValidityToDays(validity: string): number {
  const clean = String(validity || '').trim().toLowerCase();
  if (!clean) return 30;
  if (clean.includes('no expiry') || clean.includes('unlimited') || clean.includes('never')) {
    return 999999;
  }
  const rangeMatch = clean.match(/(\d+)\s*[-–]\s*(\d+)\s*day/);
  if (rangeMatch) {
    return parseInt(rangeMatch[2], 10);
  }
  const numMatch = clean.match(/([\d.]+)/);
  if (!numMatch) return 99999;
  const num = parseFloat(numMatch[1]);
  if (clean.includes('hour') || clean.includes('hr')) return num / 24;
  if (clean.includes('week') || clean.includes('wk')) return num * 7;
  if (clean.includes('month') || clean.includes('mo')) return num * 30;
  if (clean.includes('year') || clean.includes('yr')) return num * 365;
  return num;
}

export function sortValidities(validities: string[]): string[] {
  const seen = new Map<string, string>();
  for (const raw of validities) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, trimmed);
    }
  }
  return Array.from(seen.values()).sort((a, b) => {
    const da = parseValidityToDays(a);
    const db = parseValidityToDays(b);
    if (da !== db) return da - db;
    return a.localeCompare(b);
  });
}

const NETWORK_ORDER: Record<string, number> = {
  mtn: 1,
  airtel: 2,
  glo: 3,
  '9mobile': 4,
};

const TYPE_ORDER: Record<string, number> = {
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

export function normalizeDataPlanRecord(row: any): PocketBaseDataPlan {
  const rawSize = String(row?.size || row?.plan || '1GB').trim();
  const displayName = String(row?.display_name || row?.displayName || rawSize).trim() || rawSize;
  const providerOriginalName = String(
    row?.provider_original_name || row?.providerOriginalName || rawSize
  ).trim();
  const isCustomName = Boolean(row?.is_custom_name ?? row?.isCustomName ?? false);
  const rawSizeMb = Number(row?.size_mb ?? row?.sizeMb);
  const sizeMb = !isNaN(rawSizeMb) && rawSizeMb > 0 ? rawSizeMb : parseSizeToMb(displayName);

  return {
    id: String(row?.id ?? ''),
    network: String(row?.network || 'MTN').trim(),
    type: String(row?.type || row?.data_type || 'SME').trim(),
    subtype: row?.subtype ? String(row.subtype).trim() : undefined,
    providerPlanId:
      row?.provider_plan_id || row?.providerPlanId
        ? String(row?.provider_plan_id ?? row?.providerPlanId).trim()
        : undefined,
    size: displayName,
    displayName,
    providerOriginalName,
    isCustomName,
    sizeMb,
    validity: String(row?.validity || '30 Days').trim() || '30 Days',
    providerCost: Math.max(0, Number(row?.provider_cost ?? row?.providerCost ?? 0)),
    sellingPrice: Math.max(0, Number(row?.selling_price ?? row?.sellingPrice ?? row?.price ?? 0)),
    isActive: row?.is_active !== false && row?.isActive !== false,
    createdAt: row?.created_at || row?.created || undefined,
    updatedAt: row?.updated_at || row?.updated || undefined,
  };
}

export function sortDataPlans(plans: PocketBaseDataPlan[]): PocketBaseDataPlan[] {
  return [...plans].sort((a, b) => {
    const na = NETWORK_ORDER[a.network.toLowerCase()] ?? 99;
    const nb = NETWORK_ORDER[b.network.toLowerCase()] ?? 99;
    if (na !== nb) return na - nb;

    const ta = TYPE_ORDER[a.type.toLowerCase()] ?? 99;
    const tb = TYPE_ORDER[b.type.toLowerCase()] ?? 99;
    if (ta !== tb) return ta - tb;

    const sa = a.sizeMb || parseSizeToMb(a.size);
    const sb = b.sizeMb || parseSizeToMb(b.size);
    if (sa !== sb) return sa - sb;

    const va = parseValidityToDays(a.validity);
    const vb = parseValidityToDays(b.validity);
    if (va !== vb) return va - vb;

    if (a.sellingPrice !== b.sellingPrice) return a.sellingPrice - b.sellingPrice;
    return a.id.localeCompare(b.id);
  });
}

export function broadcastDataPlansUpdated(detail?: any) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('naznet_data_plans_updated', { detail }));
  window.dispatchEvent(new CustomEvent('naznet_pricing_updated', { detail }));
}

export function toDataPlanModel(plan: PocketBaseDataPlan): DataPlan {
  return {
    id: plan.id,
    network: plan.network as any,
    planType: plan.type as any,
    type: plan.type,
    size: plan.displayName || plan.size,
    price: plan.sellingPrice,
    providerCost: plan.providerCost,
    validity: plan.validity || '30 Days',
  };
}

function isMissingCollectionError(err: any): boolean {
  const status = Number(err?.status ?? err?.response?.code ?? 0);
  const msg = String(err?.message || err?.response?.message || '').toLowerCase();
  return status === 404 || msg.includes('missing collection') || msg.includes('collection context');
}

function isAuthRuleError(err: any): boolean {
  const status = Number(err?.status ?? err?.response?.code ?? 0);
  return status === 401 || status === 403;
}

async function createRecordInPocketBase(payload: Record<string, any>): Promise<any> {
  try {
    return await runPbRequest((client) => client.collection('data_plans').create(payload));
  } catch (err) {
    if (isAuthRuleError(err)) {
      const adminPb = await getAdminPocketBase();
      if (adminPb) {
        return await adminPb.collection('data_plans').create(payload);
      }
    }
    throw err;
  }
}

async function updateRecordInPocketBase(id: string, payload: Record<string, any>): Promise<any> {
  try {
    return await runPbRequest((client) => client.collection('data_plans').update(id, payload));
  } catch (err) {
    if (isAuthRuleError(err)) {
      const adminPb = await getAdminPocketBase();
      if (adminPb) {
        return await adminPb.collection('data_plans').update(id, payload);
      }
    }
    throw err;
  }
}

async function getFullListFromPocketBase(): Promise<any[]> {
  try {
    return await runPbRequest((client) =>
      client.collection('data_plans').getFullList({ sort: 'created', requestKey: null })
    );
  } catch (err) {
    if (isAuthRuleError(err)) {
      const adminPb = await getAdminPocketBase();
      if (adminPb) {
        return await adminPb
          .collection('data_plans')
          .getFullList({ sort: 'created', requestKey: null });
      }
    }
    throw err;
  }
}

function planKey(p: { network: string; type: string; size: string; validity?: string }): string {
  return [
    String(p.network || '').trim().toLowerCase(),
    String(p.type || 'SME').trim().toLowerCase(),
    String(p.size || '').trim().toLowerCase().replace(/\s+/g, ''),
    String(p.validity || '30 Days').trim().toLowerCase(),
  ].join('|');
}

let autoSeedAttemptedInSession = false;

/**
 * Seeds the 39 default data plans into PocketBase `data_plans` collection (idempotent: skips existing).
 */
export async function seedDefaultDataPlansToPocketBase(): Promise<{
  success: boolean;
  seededCount: number;
  plans: PocketBaseDataPlan[];
  collectionMissing?: boolean;
  error?: string;
}> {
  try {
    const ensure = await pbEnsureDataPlansCollection();
    if (!ensure.ready) {
      return {
        success: false,
        seededCount: 0,
        plans: [],
        collectionMissing: true,
        error:
          ensure.error ||
          'PocketBase "data_plans" collection is missing. Auto-create it or import pocketbase-collections.json in PocketBase Admin.',
      };
    }

    const existingRows = await getFullListFromPocketBase();
    const existingKeys = new Set(existingRows.map((r) => planKey(normalizeDataPlanRecord(r))));

    const nowIso = new Date().toISOString();
    let seededCount = 0;

    for (const def of DEFAULT_DATA_PLANS) {
      const key = planKey({
        network: def.network,
        type: def.type,
        size: def.size,
        validity: def.validity || '30 Days',
      });
      if (existingKeys.has(key)) continue;

      const payload = {
        network: def.network,
        size: def.size,
        size_mb: parseSizeToMb(def.size),
        type: def.type,
        validity: def.validity || '30 Days',
        provider_cost: Number(def.providerCost) || 0,
        selling_price: Number(def.price) || 0,
        is_active: true,
        created_at: nowIso,
        updated_at: nowIso,
      };
      await createRecordInPocketBase(payload);
      seededCount += 1;
      existingKeys.add(key);
    }

    const refreshedRows = await getFullListFromPocketBase();
    const plans = sortDataPlans(refreshedRows.map(normalizeDataPlanRecord));
    broadcastDataPlansUpdated({ action: 'seeded', count: seededCount });

    return {
      success: true,
      seededCount,
      plans,
      collectionMissing: false,
    };
  } catch (err: any) {
    return {
      success: false,
      seededCount: 0,
      plans: [],
      collectionMissing: isMissingCollectionError(err),
      error: err?.message || 'Failed to import default plans to PocketBase.',
    };
  }
}

/**
 * Fetches all data plans directly from PocketBase `data_plans` collection.
 * On first load when the collection exists and is empty, auto-seeds the 39 default plans
 * directly into PocketBase and re-reads from PocketBase.
 * NEVER falls back to fake in-memory defaults if PocketBase is empty or unreachable.
 */
export async function fetchDataPlansFromPocketBase(options?: {
  includeInactive?: boolean;
  autoSeedIfEmpty?: boolean;
}): Promise<FetchPocketBaseDataPlansResult> {
  const includeInactive = Boolean(options?.includeInactive);
  const autoSeedIfEmpty = options?.autoSeedIfEmpty === true;

  try {
    const ensure = await pbEnsureDataPlansCollection();
    if (!ensure.ready) {
      return {
        plans: [],
        loadedFromPocketBase: false,
        collectionMissing: true,
        error:
          ensure.error ||
          'PocketBase "data_plans" collection is missing. Please create it in PocketBase Admin.',
      };
    }

    let rows = await getFullListFromPocketBase();
    let autoSeeded = false;

    if (rows.length === 0 && autoSeedIfEmpty && !autoSeedAttemptedInSession) {
      autoSeedAttemptedInSession = true;
      const seedRes = await seedDefaultDataPlansToPocketBase();
      if (seedRes.success && seedRes.plans.length > 0) {
        autoSeeded = true;
        const filtered = includeInactive
          ? seedRes.plans
          : seedRes.plans.filter((p) => p.isActive);
        return {
          plans: filtered,
          loadedFromPocketBase: true,
          collectionMissing: false,
          autoSeeded,
        };
      }
      // Re-fetch to reflect real PocketBase state (still empty if seed failed)
      rows = await getFullListFromPocketBase();
    }

    const normalized = rows
      .map(normalizeDataPlanRecord)
      .filter((p) => (includeInactive ? true : p.isActive));

    return {
      plans: sortDataPlans(normalized),
      loadedFromPocketBase: true,
      collectionMissing: false,
      autoSeeded,
    };
  } catch (err: any) {
    const missing = isMissingCollectionError(err);
    return {
      plans: [],
      loadedFromPocketBase: false,
      collectionMissing: missing,
      error: missing
        ? 'PocketBase "data_plans" collection does not exist yet.'
        : err?.message || 'Failed to load data plans from PocketBase.',
    };
  }
}

/**
 * Creates a new data plan record in PocketBase `data_plans`.
 */
export async function createDataPlanInPocketBase(input: {
  network: string;
  type: string;
  size: string;
  validity: string;
  providerCost: number;
  sellingPrice: number;
  isActive: boolean;
}): Promise<{
  success: boolean;
  plan?: PocketBaseDataPlan;
  collectionMissing?: boolean;
  error?: string;
}> {
  const network = String(input.network || '').trim();
  const type = String(input.type || '').trim();
  const size = String(input.size || '').trim();
  const validity = String(input.validity || '').trim();
  const providerCost = Math.max(0, Number(input.providerCost) || 0);
  const sellingPrice = Math.max(0, Number(input.sellingPrice) || 0);
  const isActive = Boolean(input.isActive);

  if (!network || !type || !size || !validity) {
    return { success: false, error: 'Network, Data Type, Plan Size, and Validity are required.' };
  }
  if (sellingPrice <= 0) {
    return { success: false, error: 'Selling price must be greater than zero.' };
  }

  try {
    const ensure = await pbEnsureDataPlansCollection();
    if (!ensure.ready) {
      return {
        success: false,
        collectionMissing: true,
        error: ensure.error || 'PocketBase "data_plans" collection does not exist yet.',
      };
    }

    const nowIso = new Date().toISOString();
    const created = await createRecordInPocketBase({
      network,
      size,
      size_mb: parseSizeToMb(size),
      type,
      validity,
      provider_cost: providerCost,
      selling_price: sellingPrice,
      is_active: isActive,
      created_at: nowIso,
      updated_at: nowIso,
    });

    const plan = normalizeDataPlanRecord(created);
    broadcastDataPlansUpdated({ action: 'created', plan });
    return { success: true, plan };
  } catch (err: any) {
    return {
      success: false,
      collectionMissing: isMissingCollectionError(err),
      error: err?.message || 'Failed to save new data plan in PocketBase.',
    };
  }
}

/**
 * Updates an existing data plan record in PocketBase `data_plans`.
 */
export async function updateDataPlanInPocketBase(
  id: string,
  updates: {
    network?: string;
    size?: string;
    type?: string;
    validity?: string;
    providerCost?: number;
    sellingPrice?: number;
    isActive?: boolean;
  }
): Promise<{
  success: boolean;
  plan?: PocketBaseDataPlan;
  profit: number;
  collectionMissing?: boolean;
  error?: string;
}> {
  const cleanId = String(id || '').trim();
  if (!cleanId) {
    return { success: false, profit: 0, error: 'Invalid PocketBase plan record ID.' };
  }

  const payload: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };

  if (updates.network !== undefined) payload.network = String(updates.network).trim();
  if (updates.size !== undefined) {
    const cleanSize = String(updates.size).trim();
    payload.size = cleanSize;
    payload.size_mb = parseSizeToMb(cleanSize);
  }
  if (updates.type !== undefined) payload.type = String(updates.type).trim();
  if (updates.validity !== undefined) payload.validity = String(updates.validity).trim() || '30 Days';
  if (updates.providerCost !== undefined) {
    payload.provider_cost = Math.max(0, Number(updates.providerCost) || 0);
  }
  if (updates.sellingPrice !== undefined) {
    const cleanPrice = Math.max(0, Number(updates.sellingPrice) || 0);
    if (cleanPrice <= 0) {
      return { success: false, profit: 0, error: 'Selling price must be greater than zero.' };
    }
    payload.selling_price = cleanPrice;
  }
  if (updates.isActive !== undefined) {
    payload.is_active = Boolean(updates.isActive);
  }

  try {
    const updated = await updateRecordInPocketBase(cleanId, payload);
    const plan = normalizeDataPlanRecord(updated);
    const profit = plan.sellingPrice - plan.providerCost;
    broadcastDataPlansUpdated({ action: 'updated', plan, profit });
    return { success: true, plan, profit };
  } catch (err: any) {
    return {
      success: false,
      profit: 0,
      collectionMissing: isMissingCollectionError(err),
      error: err?.message || 'Failed to update data plan in PocketBase.',
    };
  }
}

/**
 * Soft-disables or enables a data plan (`is_active = false/true`) in PocketBase `data_plans`.
 */
export async function toggleDataPlanStatusInPocketBase(
  id: string,
  isActive: boolean
): Promise<{
  success: boolean;
  plan?: PocketBaseDataPlan;
  collectionMissing?: boolean;
  error?: string;
}> {
  const res = await updateDataPlanInPocketBase(id, { isActive });
  return {
    success: res.success,
    plan: res.plan,
    collectionMissing: res.collectionMissing,
    error: res.error,
  };
}

/**
 * Subscribe to real-time changes on PocketBase `data_plans` collection (safe no-op if SSE unavailable).
 */
export function subscribeToPocketBaseDataPlans(onChange: () => void): () => void {
  let active = true;
  let unsubFn: (() => Promise<void> | void) | null = null;

  pb.collection('data_plans')
    .subscribe('*', () => {
      if (active) onChange();
    })
    .then((unsub) => {
      if (!active) {
        try {
          unsub();
        } catch {}
      } else {
        unsubFn = unsub;
      }
    })
    .catch(() => {
      // Realtime SSE optional; custom window events still sync immediately
    });

  return () => {
    active = false;
    if (unsubFn) {
      try {
        unsubFn();
      } catch {}
    }
  };
}
