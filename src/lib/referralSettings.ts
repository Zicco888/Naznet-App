import {
  pb,
  pbDb,
  runPbRequest,
  getAdminPocketBase,
  pbAdminUpdateRecord,
  pbFetchUserRecord,
  pbPatchUserRecordResilient,
  pbInsertTransactionResilient,
  pbEnsureUniqueReferralCode,
  pbEnsureReferralSettingsCollection,
  pbEnsureReferralsCollection,
  formatPocketBaseError,
} from './pocketbaseClient';
import { ReferralCommission, UnifiedReferral } from '../types';

export const NAZNET_REFERRALS_STORAGE_KEY = 'naznet_referrals';
export const REFERRAL_ADDED_EVENT = 'naznet_referral_added';
export const REFERRAL_PAID_EVENT = 'naznet_referral_paid';

export interface ReferralSettings {
  id: number | string;
  recordId?: string;
  amount_per_referral: number;
  min_withdrawal: number;
  is_active: boolean;
  updated_at?: string;
  updated_by?: string;
}

export const DEFAULT_REFERRAL_SETTINGS: ReferralSettings = {
  id: 1,
  amount_per_referral: 50,
  min_withdrawal: 1000,
  is_active: true,
  updated_at: undefined,
  updated_by: 'System',
};

export interface FetchReferralSettingsResult {
  settings: ReferralSettings;
  loadedFromPocketBase: boolean;
  loadedFromSupabase: boolean;
  collectionMissing: boolean;
  tableMissing: boolean;
  needsAdminAuth?: boolean;
  error?: string;
}

const REFERRAL_SETTINGS_EVENT = 'naznet_referral_settings_updated';

function normalizeSettingsRow(row: any): ReferralSettings {
  const rawAmount = row?.amount_per_referral;
  const rawMinW = row?.min_withdrawal;
  return {
    id: row?.id || 1,
    recordId: row?.id ? String(row.id) : undefined,
    amount_per_referral:
      rawAmount !== undefined && rawAmount !== null && !Number.isNaN(Number(rawAmount))
        ? Math.max(0, Number(rawAmount))
        : 50,
    min_withdrawal:
      rawMinW !== undefined && rawMinW !== null && !Number.isNaN(Number(rawMinW))
        ? Math.max(0, Number(rawMinW))
        : 1000,
    is_active: row?.is_active !== false,
    updated_at: row?.updated_at || row?.updated || undefined,
    updated_by: row?.updated_by || 'System',
  };
}

function isMissingCollectionError(err: any): boolean {
  const status = Number(err?.status ?? err?.response?.code ?? 0);
  const msg = String(err?.response?.message || err?.message || '').toLowerCase();
  return (
    status === 404 &&
    (msg.includes('missing') ||
      msg.includes('collection') ||
      msg.includes('not found') ||
      msg.includes('wasn\'t found'))
  );
}

/**
 * Helper: find the single referral_settings record in PocketBase.
 * Tries record ID "1" first, then falls back to the first record in `referral_settings`.
 */
async function findReferralSettingsRecordInPocketBase(): Promise<{
  record: any | null;
  collectionMissing: boolean;
  error?: any;
}> {
  const adminClient = await getAdminPocketBase().catch(() => null);

  const tryFetchWithClient = async (useAdmin: boolean) => {
    const exec = async <T,>(fn: (client: typeof pb) => Promise<T>): Promise<T> => {
      if (useAdmin && adminClient) return fn(adminClient);
      return runPbRequest(fn);
    };

    // Attempt 1: getOne("1")
    try {
      const rec = await exec((c) => c.collection('referral_settings').getOne('1'));
      if (rec) return { record: rec, collectionMissing: false };
    } catch (err: any) {
      const status = Number(err?.status ?? err?.response?.code ?? 0);
      const msg = String(err?.response?.message || err?.message || '').toLowerCase();
      // If the collection itself is missing, stop immediately
      if (status === 404 && msg.includes('collection')) {
        return { record: null, collectionMissing: true, error: err };
      }
      // Otherwise record "1" simply doesn't exist — check getList(1, 1)
    }

    // Attempt 2: getList(1, 1) (gets first record regardless of auto-generated 15-char PocketBase id)
    try {
      const list = await exec((c) => c.collection('referral_settings').getList(1, 1));
      const first = Array.isArray(list?.items) && list.items.length > 0 ? list.items[0] : null;
      return { record: first, collectionMissing: false };
    } catch (err: any) {
      return {
        record: null,
        collectionMissing: isMissingCollectionError(err),
        error: err,
      };
    }
  };

  if (adminClient) {
    const res = await tryFetchWithClient(true);
    if (!res.error || res.collectionMissing) return res;
  }

  return tryFetchWithClient(false);
}

/**
 * Auto-create the default referral_settings record in PocketBase (50 / 1000 / true).
 * Lets PocketBase auto-generate its 15-char id to satisfy PocketBase ID validation.
 */
async function createDefaultReferralSettingsRecord(
  overrides?: Partial<{
    amount_per_referral: number;
    min_withdrawal: number;
    is_active: boolean;
    updated_at: string;
    updated_by: string;
  }>
): Promise<any | null> {
  const payload = {
    amount_per_referral: overrides?.amount_per_referral ?? 50,
    min_withdrawal: overrides?.min_withdrawal ?? 1000,
    is_active: overrides?.is_active ?? true,
    updated_at: overrides?.updated_at ?? new Date().toISOString(),
    updated_by: overrides?.updated_by ?? 'System',
  };

  const adminClient = await getAdminPocketBase().catch(() => null);
  if (adminClient) {
    try {
      return await adminClient.collection('referral_settings').create(payload);
    } catch {
      // fall through to standard client
    }
  }

  try {
    return await runPbRequest((c) => c.collection('referral_settings').create(payload));
  } catch {
    return null;
  }
}

/**
 * Fetch Referral Settings directly from PocketBase `referral_settings` collection.
 * - If the collection does not exist, attempts to auto-create it in PocketBase.
 * - If no record exists yet, automatically creates ONE default record (50 / 1000 / true).
 */
export async function fetchReferralSettings(): Promise<FetchReferralSettingsResult> {
  try {
    let lookup = await findReferralSettingsRecordInPocketBase();

    // If collection is missing, try auto-creating it in PocketBase first
    if (lookup.collectionMissing) {
      const ensured = await pbEnsureReferralSettingsCollection({ forceCheck: true });
      if (ensured.ready) {
        lookup = await findReferralSettingsRecordInPocketBase();
      } else {
        return {
          settings: DEFAULT_REFERRAL_SETTINGS,
          loadedFromPocketBase: false,
          loadedFromSupabase: false,
          collectionMissing: true,
          tableMissing: true,
          needsAdminAuth: ensured.needsAdminAuth,
          error:
            ensured.error ||
            'PocketBase "referral_settings" collection does not exist yet. Click "Auto-Create Collection in PocketBase" or import pocketbase-collections.json in PocketBase Admin.',
        };
      }
    }

    if (lookup.error && !lookup.record) {
      return {
        settings: DEFAULT_REFERRAL_SETTINGS,
        loadedFromPocketBase: false,
        loadedFromSupabase: false,
        collectionMissing: lookup.collectionMissing,
        tableMissing: lookup.collectionMissing,
        error: formatPocketBaseError(lookup.error, 'Load referral settings'),
      };
    }

    // Collection exists but has no record yet -> auto-create default (50 / 1000 / true)
    if (!lookup.record) {
      const created = await createDefaultReferralSettingsRecord();
      if (created) {
        return {
          settings: normalizeSettingsRow(created),
          loadedFromPocketBase: true,
          loadedFromSupabase: true,
          collectionMissing: false,
          tableMissing: false,
        };
      }
      return {
        settings: DEFAULT_REFERRAL_SETTINGS,
        loadedFromPocketBase: false,
        loadedFromSupabase: false,
        collectionMissing: false,
        tableMissing: false,
        error: 'Could not auto-create default record in PocketBase referral_settings.',
      };
    }

    return {
      settings: normalizeSettingsRow(lookup.record),
      loadedFromPocketBase: true,
      loadedFromSupabase: true,
      collectionMissing: false,
      tableMissing: false,
    };
  } catch (err: any) {
    const missing = isMissingCollectionError(err);
    return {
      settings: DEFAULT_REFERRAL_SETTINGS,
      loadedFromPocketBase: false,
      loadedFromSupabase: false,
      collectionMissing: missing,
      tableMissing: missing,
      error: formatPocketBaseError(err, 'Load referral settings'),
    };
  }
}

/**
 * Update Referral Settings directly in PocketBase `referral_settings` collection.
 * Auto-creates the collection and/or default record if missing.
 * Broadcasts an immediate update event so all screens (including User Refer & Earn) reflect changes right away.
 */
export async function updateReferralSettings(params: {
  amount_per_referral: number;
  min_withdrawal: number;
  is_active: boolean;
  updated_by: string;
  admin_email?: string;
}): Promise<{
  success: boolean;
  settings?: ReferralSettings;
  error?: string;
  collectionMissing?: boolean;
  tableMissing?: boolean;
  needsAdminAuth?: boolean;
}> {
  const amount = Math.max(0, Math.round(Number(params.amount_per_referral) || 0));
  const minW = Math.max(0, Math.round(Number(params.min_withdrawal) || 0));
  const active = Boolean(params.is_active);
  const updatedBy = (params.updated_by || params.admin_email || 'Admin').trim();
  const updatedAt = new Date().toISOString();

  const payload = {
    amount_per_referral: amount,
    min_withdrawal: minW,
    is_active: active,
    updated_at: updatedAt,
    updated_by: updatedBy,
  };

  try {
    let lookup = await findReferralSettingsRecordInPocketBase();

    if (lookup.collectionMissing) {
      const ensured = await pbEnsureReferralSettingsCollection({ forceCheck: true });
      if (!ensured.ready) {
        return {
          success: false,
          collectionMissing: true,
          tableMissing: true,
          needsAdminAuth: ensured.needsAdminAuth,
          error:
            ensured.error ||
            'PocketBase "referral_settings" collection does not exist yet. Click "Auto-Create Collection in PocketBase" or import pocketbase-collections.json in PocketBase Admin.',
        };
      }
      lookup = await findReferralSettingsRecordInPocketBase();
    }

    const adminClient = await getAdminPocketBase().catch(() => null);
    let savedRecord: any = null;

    if (lookup.record?.id) {
      const targetId = String(lookup.record.id);
      if (adminClient) {
        try {
          savedRecord = await adminClient.collection('referral_settings').update(targetId, payload);
        } catch {
          // fallback to standard client
        }
      }
      if (!savedRecord) {
        savedRecord = await runPbRequest((c) =>
          c.collection('referral_settings').update(targetId, payload)
        );
      }
    } else {
      savedRecord = await createDefaultReferralSettingsRecord(payload);
    }

    if (!savedRecord) {
      return {
        success: false,
        error: 'Failed to save referral settings to PocketBase referral_settings collection.',
      };
    }

    const normalized = normalizeSettingsRow(savedRecord);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(REFERRAL_SETTINGS_EVENT, { detail: normalized }));
    }

    return {
      success: true,
      settings: normalized,
    };
  } catch (err: any) {
    const missing = isMissingCollectionError(err);
    return {
      success: false,
      collectionMissing: missing,
      tableMissing: missing,
      error: formatPocketBaseError(err, 'Save referral settings'),
    };
  }
}

/**
 * Subscribe to real-time changes on PocketBase `referral_settings` collection
 * plus instant in-app custom event broadcasts so changes apply immediately for all users.
 */
export function subscribeToReferralSettings(onChange: (settings: ReferralSettings) => void): () => void {
  let unsubscribed = false;

  const handleLocalEvent = (ev: Event) => {
    const detail = (ev as CustomEvent<ReferralSettings>)?.detail;
    if (detail) {
      onChange(detail);
    } else {
      fetchReferralSettings().then((res) => {
        if (!unsubscribed && res.loadedFromPocketBase) onChange(res.settings);
      });
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(REFERRAL_SETTINGS_EVENT, handleLocalEvent);
  }

  // Live PocketBase SSE subscription (non-blocking if collection hasn't been created yet)
  let pbUnsubPromise: Promise<(() => Promise<void>) | void> | null = null;
  try {
    pbUnsubPromise = pb
      .collection('referral_settings')
      .subscribe('*', (e: any) => {
        if (unsubscribed) return;
        if (e?.record) {
          onChange(normalizeSettingsRow(e.record));
        } else {
          fetchReferralSettings().then((res) => {
            if (!unsubscribed && res.loadedFromPocketBase) onChange(res.settings);
          });
        }
      })
      .catch(() => undefined);
  } catch {
    pbUnsubPromise = null;
  }

  return () => {
    unsubscribed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener(REFERRAL_SETTINGS_EVENT, handleLocalEvent);
    }
    if (pbUnsubPromise) {
      pbUnsubPromise
        .then((unsubFn) => {
          if (typeof unsubFn === 'function') {
            return unsubFn().catch(() => {});
          }
          return pb.collection('referral_settings').unsubscribe('*').catch(() => {});
        })
        .catch(() => {});
    }
  };
}

/**
 * Helper to resolve upline user from a `referred_by` string (e.g. "NAZ-483920", "483920", "NAZ-1920", or user ID).
 */
export function matchUplineFromList(
  referredByRaw: string | null | undefined,
  users: any[],
  excludeUserId?: string
): any | null {
  if (!referredByRaw) return null;
  const clean = String(referredByRaw).trim().toUpperCase();
  if (!clean) return null;

  const digitsSuffix = clean.replace(/^NAZ-/, '');
  const normalizedCode = clean.startsWith('NAZ-')
    ? clean
    : /^\d{4,6}$/.test(clean)
    ? `NAZ-${clean}`
    : clean;

  return (
    users.find((u: any) => {
      if (excludeUserId && String(u.id) === String(excludeUserId)) return false;
      const uId = String(u.id || '').toUpperCase();
      const uCode = String(u.referral_code || '').trim().toUpperCase();
      return (
        uId === clean ||
        (uCode !== '' &&
          (uCode === clean ||
            uCode === normalizedCode ||
            (digitsSuffix.length >= 4 && uCode === `NAZ-${digitsSuffix}`)))
      );
    }) || null
  );
}

function escapePbStr(val: string): string {
  return String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function normalizeReferralCode(raw: string | null | undefined): string {
  const clean = String(raw || '').trim().toUpperCase();
  if (!clean) return '';
  if (clean.startsWith('NAZ-')) return clean;
  if (/^\d{4,6}$/.test(clean)) return `NAZ-${clean}`;
  return clean;
}

function readUserReferralEarnings(row: any): number {
  if (!row || typeof row !== 'object') return 0;
  const e = Number(row.referral_earnings ?? 0);
  const b = Number(row.referral_balance ?? 0);
  const safeE = Number.isFinite(e) ? Math.max(0, e) : 0;
  const safeB = Number.isFinite(b) ? Math.max(0, b) : 0;
  return Math.max(safeE, safeB);
}

function isDepositTransactionType(rawType: string): boolean {
  const t = String(rawType || '').trim().toLowerCase();
  return (
    t === 'deposit' ||
    t === 'fund_wallet' ||
    t === 'wallet_funding' ||
    t === 'credit' ||
    t === 'inflow' ||
    t === 'paystack' ||
    t === 'transfer' ||
    t === 'bank_transfer' ||
    t === 'bank transfer' ||
    t === 'p2p_transfer' ||
    t === 'naznet p2p' ||
    t === 'referral_bonus' ||
    t === 'referral_signup' ||
    t === 'referral_withdrawal' ||
    t === 'shop_withdraw' ||
    t === 'shop_withdraw_credit' ||
    t === 'escrow_refund' ||
    t === 'refund' ||
    t.includes('deposit') ||
    t.includes('fund') ||
    t.includes('transfer')
  );
}

export function isQualifyingPurchaseType(rawType: string, rawService?: string): boolean {
  const t = String(rawType || '').trim().toLowerCase();
  const s = String(rawService || '').trim().toLowerCase();
  if (!t && !s) return false;
  if (isDepositTransactionType(t) || isDepositTransactionType(s)) return false;
  return (
    t === 'sale' ||
    t === 'vtu' ||
    t === 'bill' ||
    t === 'data' ||
    t === 'data_purchase' ||
    t === 'airtime' ||
    t === 'electricity' ||
    t === 'water' ||
    t === 'water_bill' ||
    t === 'exam' ||
    t === 'exam_pin' ||
    t === 'cable' ||
    t === 'cable_tv' ||
    t === 'tv' ||
    t === 'purchase' ||
    t === 'order' ||
    t === 'shop_order' ||
    t.includes('data') ||
    t.includes('airtime') ||
    t.includes('electric') ||
    t.includes('water') ||
    t.includes('exam') ||
    t.includes('cable') ||
    t.includes('vtu') ||
    s.includes('data') ||
    s.includes('airtime') ||
    s.includes('electric') ||
    s.includes('water') ||
    s.includes('exam') ||
    s.includes('cable') ||
    s.includes('dstv') ||
    s.includes('gotv') ||
    s.includes('startimes')
  );
}

function isCompletedSaleTransaction(tx: any): boolean {
  if (!tx || typeof tx !== 'object') return false;
  const refStr = String(tx.reference || '').trim().toUpperCase();
  if (
    refStr.startsWith('REFSIGNUP-') ||
    refStr.startsWith('REFBONUS-') ||
    refStr.startsWith('REFW') ||
    refStr.startsWith('DEP-') ||
    refStr.startsWith('TRF-') ||
    refStr.startsWith('P2P-') ||
    refStr.startsWith('BANK-')
  ) {
    return false;
  }
  const txType = String(tx.type || '').trim().toLowerCase();
  const txService = String(tx.service || '').trim().toLowerCase();
  const txStatus = String(tx.status || '').trim().toLowerCase();
  if (isDepositTransactionType(txType) || isDepositTransactionType(txService)) return false;
  if (
    txStatus !== 'completed' &&
    txStatus !== 'success' &&
    txStatus !== 'successful' &&
    txStatus !== 'delivered'
  ) {
    return false;
  }
  return isQualifyingPurchaseType(txType, txService);
}

function isCompletedOrderRecord(order: any): boolean {
  const st = String(order?.status || '').trim().toLowerCase();
  return (
    order?.is_claimed === true ||
    order?.escrow_claimed === true ||
    st === 'completed' ||
    st === 'claimed' ||
    st === 'delivered'
  );
}

function parseMetaObj(raw: any): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw as Record<string, any>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function isPbRecordId(val: string | null | undefined): boolean {
  return /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i.test(
    String(val || '').trim()
  );
}

/**
 * Safe PocketBase list helper that NEVER sends `sort: '-created'`
 * (collections in PocketBase v0.23+ without an autodate `created` field reject `sort: '-created'` with HTTP 400).
 */
async function pbListWithoutSortSafe(
  exec: <T>(fn: (c: typeof pb) => Promise<T>) => Promise<T>,
  collection: string,
  filter: string,
  perPage = 200
): Promise<any[]> {
  try {
    const res = await exec((c) =>
      c.collection(collection).getList(1, perPage, filter ? { filter } : undefined)
    );
    return Array.isArray(res?.items) ? res.items : [];
  } catch {
    return [];
  }
}

/**
 * Safe helper to create a record in PocketBase `referrals` collection.
 * Retries without `referrer_id` if PocketBase rejects a relation field value.
 */
async function createReferralRecordSafe(
  exec: <T>(fn: (c: typeof pb) => Promise<T>) => Promise<T>,
  payload: Record<string, any>
): Promise<any | null> {
  const cleanPayload: Record<string, any> = { ...payload };
  if (cleanPayload.referrer_id && !isPbRecordId(cleanPayload.referrer_id)) {
    delete cleanPayload.referrer_id;
  }
  if (cleanPayload.referred_user_id && !isPbRecordId(cleanPayload.referred_user_id)) {
    delete cleanPayload.referred_user_id;
  }
  try {
    return await exec((c) => c.collection('referrals').create(cleanPayload));
  } catch {
    if (cleanPayload.referrer_id) {
      try {
        const { referrer_id: _omit, ...withoutReferrerId } = cleanPayload;
        return await exec((c) => c.collection('referrals').create(withoutReferrerId));
      } catch {
        // try without referred_user_id if relation validation rejected it
      }
    }
    if (cleanPayload.referred_user_id) {
      try {
        const { referrer_id: _omitA, referred_user_id: _omitB, ...minimalPayload } = cleanPayload;
        return await exec((c) => c.collection('referrals').create(minimalPayload));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Record a PENDING referral immediately on user Registration in PocketBase.
 * - Reads live `amount_per_referral` from PocketBase `referral_settings` (never hardcoded).
 * - Creates a record in PocketBase `referrals` collection (`status = "pending"`).
 * - ALSO creates a transaction record in PocketBase `transactions`
 *   (`type = "REFERRAL_BONUS"`, `status = "pending"`, `reference = "REFSIGNUP-<userId>"`,
 *   `details = "Referral Signup - [referred name]"`).
 */
export async function recordReferralOnRegisterInPocketBase(params: {
  referrerCode: string | null | undefined;
  referrerId?: string | null;
  referredUserId: string;
  referredUserName: string;
  referredUserPhone: string;
  ownReferralCode?: string | null;
}): Promise<{ recorded: boolean; status: 'pending' | 'skipped'; amount: number }> {
  const cleanCode = normalizeReferralCode(params.referrerCode);
  const cleanOwnCode = normalizeReferralCode(params.ownReferralCode);
  const cleanReferredId = String(params.referredUserId || '').trim();
  const cleanReferrerId = String(params.referrerId || '').trim();

  if (!cleanReferredId || (!cleanCode && !cleanReferrerId)) {
    return { recorded: false, status: 'skipped', amount: 0 };
  }
  // Strictly block self-referrals
  if (
    (cleanOwnCode && cleanCode && cleanCode === cleanOwnCode) ||
    (cleanReferrerId && cleanReferrerId === cleanReferredId)
  ) {
    return { recorded: false, status: 'skipped', amount: 0 };
  }

  try {
    const { settings } = await fetchReferralSettings();
    const rewardAmount = Math.max(0, Number(settings.amount_per_referral ?? 50));
    const nowIso = new Date().toISOString();
    const cleanName = String(params.referredUserName || 'Naznet Member').trim();
    const cleanPhone = String(params.referredUserPhone || '').trim();

    let resolvedReferrerId = isPbRecordId(cleanReferrerId) ? cleanReferrerId : '';
    if (!resolvedReferrerId && cleanCode) {
      const foundUpline = await findUplineInSupabase(cleanCode, cleanReferredId).catch(() => null);
      if (foundUpline?.id && String(foundUpline.id) !== cleanReferredId) {
        resolvedReferrerId = String(foundUpline.id);
      }
    }

    // Fallback 2: resolve referrer_id via backend helper when guest cannot list PocketBase `users`
    if (!resolvedReferrerId && cleanCode && typeof window !== 'undefined') {
      try {
        const res = await fetch(
          `${window.location.origin}/api/pb-referrals/resolve-referrer?code=${encodeURIComponent(cleanCode)}`
        );
        if (res.ok) {
          const data = await res.json();
          if (data?.referrerId && isPbRecordId(data.referrerId) && String(data.referrerId) !== cleanReferredId) {
            resolvedReferrerId = String(data.referrerId);
          }
        }
      } catch {
        // non-blocking
      }
    }

    const adminClient = await getAdminPocketBase().catch(() => null);
    const execRef = async <T,>(fn: (c: typeof pb) => Promise<T>): Promise<T> =>
      adminClient ? fn(adminClient) : runPbRequest(fn);

    // Fallback 3: check existing `referrals` records for this code that already carry `referrer_id`
    if (!resolvedReferrerId && cleanCode) {
      const existingByCode = await pbListWithoutSortSafe(
        execRef,
        'referrals',
        `referrer_code="${escapePbStr(cleanCode)}" && referrer_id!=""`,
        1
      );
      const foundId = String(existingByCode[0]?.referrer_id || '').trim();
      if (foundId && isPbRecordId(foundId) && foundId !== cleanReferredId) {
        resolvedReferrerId = foundId;
      }
    }

    let recordedAny = false;

    // 1. Primary write: PocketBase `referrals` collection (save BOTH referrer_code AND referrer_id)
    try {
      await pbEnsureReferralsCollection().catch(() => null);
      const existing = await pbListWithoutSortSafe(
        execRef,
        'referrals',
        `referred_user_id="${escapePbStr(cleanReferredId)}"`,
        1
      );

      if (existing.length === 0) {
        const refPayload: Record<string, any> = {
          referrer_code: cleanCode,
          referred_user_id: cleanReferredId,
          referred_user_name: cleanName,
          referred_user_phone: cleanPhone,
          status: 'pending',
          amount: rewardAmount,
          created_at: nowIso,
          qualified_at: '',
        };
        if (resolvedReferrerId) {
          refPayload.referrer_id = resolvedReferrerId;
        }
        const created = await createReferralRecordSafe(execRef, refPayload);
        if (created) recordedAny = true;
      } else {
        recordedAny = true;
      }
    } catch {
      // non-blocking
    }

    // 2. PocketBase `transactions` record (save BOTH referrer_code AND user_id = referrer's ID, NEVER referred user's ID)
    const signupRef = `REFSIGNUP-${cleanReferredId}`;
    try {
      const existingTx = await pbListWithoutSortSafe(
        execRef,
        'transactions',
        `reference="${escapePbStr(signupRef)}"`,
        1
      );
      if (existingTx.length === 0) {
        const res = await pbInsertTransactionResilient({
          preferAdmin: Boolean(adminClient),
          fallbackType: 'referral_bonus',
          payload: {
            user_id: resolvedReferrerId || cleanCode,
            referrer_code: cleanCode,
            user_phone: cleanPhone || null,
            type: 'REFERRAL_BONUS',
            service: cleanCode || resolvedReferrerId,
            details: `Referral Signup - ${cleanName}${cleanPhone ? ` (${cleanPhone})` : ''}`,
            amount: rewardAmount,
            profit: 0,
            provider_cost: 0,
            status: 'pending',
            reference: signupRef,
            order_id: cleanReferredId,
            metadata: {
              kind: 'referral_record',
              referrer_code: cleanCode,
              referrer_id: resolvedReferrerId || '',
              referred_user_id: cleanReferredId,
              referred_user_name: cleanName,
              referred_user_phone: cleanPhone,
              status: 'pending',
              amount: rewardAmount,
              created_at: nowIso,
              qualified_at: '',
            },
            created_at: nowIso,
          },
        });
        if (res.ok) recordedAny = true;
      } else {
        recordedAny = true;
      }
    } catch {
      // non-blocking
    }

    // 3. Immediately persist & broadcast to SINGLE top-level `allReferrals` state (NO refresh needed!)
    const newUnifiedReferral: UnifiedReferral = {
      id: `ref_${cleanReferredId}`,
      referrer_code: cleanCode,
      referrer_id: resolvedReferrerId || '',
      referred_user_id: cleanReferredId,
      referred_name: cleanName || 'Naznet Member',
      referred_phone: cleanPhone,
      status: 'pending',
      amount: rewardAmount,
      date: formatReferralDisplayDate(nowIso),
      created_at: nowIso,
      qualified_at: '',
    };
    try {
      const mergedLocal = mergeUnifiedReferrals(readLocalUnifiedReferrals(), [newUnifiedReferral]);
      writeLocalUnifiedReferrals(mergedLocal);
    } catch {
      // ignore storage errors
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(REFERRAL_ADDED_EVENT, { detail: newUnifiedReferral }));
      window.dispatchEvent(new CustomEvent('naznet_users_updated'));
    }

    return { recorded: true, status: 'pending', amount: rewardAmount };
  } catch (err) {
    console.warn('recordReferralOnRegisterInPocketBase warning:', err);
    return { recorded: false, status: 'skipped', amount: 0 };
  }
}

/**
 * Helper to resolve upline user directly from PocketBase `users` collection.
 * Uses Admin PocketBase client fallback so cross-user lookup succeeds even when users listRule is private.
 */
export async function findUplineInSupabase(
  referredByRaw: string | null | undefined,
  excludeUserId?: string
): Promise<any | null> {
  if (!referredByRaw) return null;
  const rawTrim = String(referredByRaw).trim();
  const clean = rawTrim.toUpperCase();
  if (!clean) return null;

  const isUuid = isPbRecordId(rawTrim);
  const candidateCode = clean.startsWith('NAZ-')
    ? clean
    : /^\d{4,6}$/.test(clean)
    ? `NAZ-${clean}`
    : clean;

  // Attempt 1: Admin client (reliable cross-user lookup in PocketBase)
  try {
    const adminClient = await getAdminPocketBase();
    if (adminClient) {
      if (isUuid) {
        try {
          const rec = await adminClient.collection('users').getOne(rawTrim);
          if (rec && (!excludeUserId || String(rec.id) !== String(excludeUserId))) {
            return rec;
          }
        } catch {
          // fall through to referral_code filter
        }
      }
      const filterParts = [
        `referral_code="${escapePbStr(candidateCode)}"`,
        ...(candidateCode !== clean ? [`referral_code="${escapePbStr(clean)}"`] : []),
      ];
      const list = await adminClient.collection('users').getList(1, 5, {
        filter: filterParts.join(' || '),
      });
      const matched = (list?.items || []).find(
        (item: any) => !excludeUserId || String(item.id) !== String(excludeUserId)
      );
      if (matched) return matched;
    }
  } catch {
    // fallback to normal client
  }

  // Attempt 2: Currently authenticated PocketBase user (e.g. when referrer themselves triggers backfill)
  try {
    const authRec: any = pb.authStore.isValid ? pb.authStore.record : null;
    if (authRec?.id && (!excludeUserId || String(authRec.id) !== String(excludeUserId))) {
      const authCode = normalizeReferralCode(authRec.referral_code);
      if (
        (isUuid && String(authRec.id) === rawTrim) ||
        (authCode && (authCode === candidateCode || authCode === clean))
      ) {
        const freshSelf = await pbFetchUserRecord(String(authRec.id)).catch(() => null);
        return freshSelf || authRec;
      }
    }
  } catch {
    // continue
  }

  // Attempt 3: Normal authenticated PocketBase client
  try {
    let query = pbDb
      .from('users')
      .select('id, full_name, name, phone, email, referral_code, referral_balance, referral_earnings');
    if (isUuid) {
      query = query.eq('id', rawTrim);
    } else if (candidateCode !== clean) {
      query = query.or(`referral_code.eq.${clean},referral_code.eq.${candidateCode}`);
    } else {
      query = query.eq('referral_code', candidateCode);
    }

    const { data } = await query.maybeSingle();
    if (data && excludeUserId && String(data.id) === String(excludeUserId)) {
      return null;
    }
    return data || null;
  } catch {
    return null;
  }
}

/**
 * Qualify a buyer's referral after their FIRST completed qualifying purchase in PocketBase:
 *  - Completed VTU SALE transaction (Data, Airtime, Exam PIN, Electricity, Water, Cable), OR
 *  - Completed Market / Escrow Order (`status = 'COMPLETED' | 'claimed' | 'completed'` or `is_claimed = true`).
 * - NEVER triggers on Fund Wallet / Deposit / Transfer transactions.
 * - Strictly idempotent per referred user (checks `referrals.status`, `REFSIGNUP-<buyerId>`, and `REFBONUS-<buyerId>`).
 * - Updates `referrals` -> `status = 'paid'`, `qualified_at = now`.
 * - Updates existing pending signup transaction (`REFSIGNUP-<buyerId>`) -> `status = 'completed'`.
 * - Credits referrer (`referral_earnings += rewardAmount`, `referral_balance += rewardAmount`) using live `referral_settings`.
 * - Creates transaction in PocketBase `transactions`: `type = 'REFERRAL_BONUS'`, `status = 'completed'`,
 *   "Referral Bonus ₦XX - [Name] first purchase".
 */
export async function qualifyReferralAfterSaleInSupabase(
  buyerId: string,
  options?: {
    forceOrderCompleted?: boolean;
    orderId?: string;
    transactionType?: string;
    referrerIdHint?: string;
    referrerCodeHint?: string;
    referredNameHint?: string;
    referredPhoneHint?: string;
  }
): Promise<{
  qualified: boolean;
  uplineId?: string;
  amount?: number;
  reason?: string;
}> {
  if (!buyerId) return { qualified: false, reason: 'Missing buyerId' };
  if (!isPbRecordId(buyerId)) return { qualified: false, reason: 'Non-UUID user' };

  // Strictly block deposits / wallet funding / transfers from qualifying a referral
  if (options?.transactionType && !isQualifyingPurchaseType(options.transactionType)) {
    return { qualified: false, reason: 'Non-qualifying transaction type' };
  }

  try {
    // 1. Fetch live referral settings directly from PocketBase (NEVER hardcoded)
    const { settings } = await fetchReferralSettings();
    if (!settings.is_active) {
      return { qualified: false, reason: 'Referral paused by Admin' };
    }
    const liveRewardAmount = Math.max(0, Number(settings.amount_per_referral ?? 50));
    if (liveRewardAmount <= 0) {
      return { qualified: false, reason: 'Reward amount is 0' };
    }

    const adminClient = await getAdminPocketBase().catch(() => null);
    const execPb = async <T,>(fn: (c: typeof pb) => Promise<T>): Promise<T> =>
      adminClient ? fn(adminClient) : runPbRequest(fn);

    // 2. Fetch buyer from PocketBase `users`
    let buyer: any = null;
    if (adminClient) {
      try {
        buyer = await adminClient.collection('users').getOne(buyerId);
      } catch {
        buyer = null;
      }
    }
    if (!buyer) {
      buyer = await pbFetchUserRecord(buyerId).catch(() => null);
    }
    if (!buyer) {
      const { data: buyerData } = await pbDb
        .from('users')
        .select('id, full_name, name, phone, referral_code, referred_by, referred_by_code, referred_by_id')
        .eq('id', buyerId)
        .maybeSingle();
      buyer = buyerData;
    }

    // 2b. Check PocketBase `referrals` & `transactions` (REFSIGNUP-<buyerId>)
    const refItems = await pbListWithoutSortSafe(
      execPb,
      'referrals',
      `referred_user_id="${escapePbStr(buyerId)}"`,
      1
    );
    const referralRow: any = refItems[0] || null;

    const signupRef = `REFSIGNUP-${buyerId}`;
    const signupItems = await pbListWithoutSortSafe(
      execPb,
      'transactions',
      `reference="${escapePbStr(signupRef)}"`,
      1
    );
    const signupTxRow: any = signupItems[0] || null;
    const signupMeta = parseMetaObj(signupTxRow?.metadata);

    const rawReferrerCode =
      buyer?.referred_by_code ||
      buyer?.referred_by ||
      referralRow?.referrer_code ||
      signupMeta.referrer_code ||
      signupTxRow?.service ||
      options?.referrerCodeHint ||
      '';
    const referrerCode = normalizeReferralCode(rawReferrerCode);
    const rawReferrerId = String(
      buyer?.referred_by_id ||
        referralRow?.referrer_id ||
        signupMeta.referrer_id ||
        options?.referrerIdHint ||
        ''
    ).trim();

    if (!referrerCode && !rawReferrerId) {
      return { qualified: false, reason: 'Buyer has no referrer' };
    }

    // Block self-referral
    const buyerOwnCode = normalizeReferralCode(buyer?.referral_code);
    if (
      (buyerOwnCode && referrerCode && buyerOwnCode === referrerCode) ||
      (rawReferrerId && rawReferrerId === buyerId)
    ) {
      return { qualified: false, reason: 'Self-referral blocked' };
    }

    // 3. Resolve upline (referrer) user in PocketBase
    const upline =
      (await findUplineInSupabase(rawReferrerId || referrerCode, buyerId).catch(() => null)) ||
      (referrerCode && rawReferrerId
        ? await findUplineInSupabase(referrerCode, buyerId).catch(() => null)
        : null);

    const resolvedReferrerId = String(upline?.id || (isPbRecordId(rawReferrerId) ? rawReferrerId : '') || '').trim();
    const resolvedReferrerCode = normalizeReferralCode(upline?.referral_code || referrerCode);

    if (!resolvedReferrerCode && !resolvedReferrerId) {
      return { qualified: false, reason: 'Upline not found' };
    }

    // 4. Verify buyer has at least 1 completed qualifying purchase (VTU Sale OR Completed/Claimed Market Order)
    let hasCompletedPurchase = Boolean(options?.forceOrderCompleted);

    if (!hasCompletedPurchase) {
      const buyerTxs = await pbListWithoutSortSafe(
        execPb,
        'transactions',
        `user_id="${escapePbStr(buyerId)}"`,
        50
      );
      if (buyerTxs.some(isCompletedSaleTransaction)) {
        hasCompletedPurchase = true;
      }
    }

    if (!hasCompletedPurchase) {
      const ordersList = await pbListWithoutSortSafe(
        execPb,
        'orders',
        `buyer_id="${escapePbStr(buyerId)}" || user_id="${escapePbStr(buyerId)}"`,
        20
      );
      if (ordersList.some(isCompletedOrderRecord)) {
        hasCompletedPurchase = true;
      }
    }

    if (!hasCompletedPurchase) {
      return { qualified: false, reason: 'No completed purchase yet' };
    }

    // 5. Strict Idempotency (Prevent Double Pay): ONLY the FIRST qualifying purchase pays
    const bonusRef = `REFBONUS-${buyerId}`;
    let alreadyCredited = false;
    let existingComm: any = null;

    const refRowStatus = String(referralRow?.status || '').toLowerCase();
    const signupStatus = String(signupTxRow?.status || signupMeta.status || '').toLowerCase();
    if (
      refRowStatus === 'paid' ||
      refRowStatus === 'qualified' ||
      signupStatus === 'paid' ||
      signupStatus === 'qualified' ||
      signupStatus === 'completed'
    ) {
      alreadyCredited = true;
    }

    if (!alreadyCredited) {
      const existingBonusList = await pbListWithoutSortSafe(
        execPb,
        'transactions',
        `reference="${escapePbStr(bonusRef)}"`,
        1
      );
      if (existingBonusList.length > 0) {
        alreadyCredited = true;
      }
    }

    if (!alreadyCredited) {
      try {
        const { data: commRow } = await pbDb
          .from('referral_commissions')
          .select('*')
          .eq('referred_id', buyerId)
          .maybeSingle();
        existingComm = commRow || null;
        const commStatus = String(existingComm?.status || '').toLowerCase();
        if (commStatus === 'qualified' || commStatus === 'credited' || commStatus === 'paid') {
          alreadyCredited = true;
        }
      } catch {
        // optional collection
      }
    }

    if (alreadyCredited) {
      // Ensure pending signup tx is also marked completed if bonus was already paid
      if (signupTxRow?.id && String(signupTxRow.status || '').toLowerCase() === 'pending') {
        execPb((c) =>
          c.collection('transactions').update(String(signupTxRow.id), { status: 'completed' })
        ).catch(() => {});
      }
      if (referralRow?.id && String(referralRow.status || '').toLowerCase() === 'pending') {
        execPb((c) =>
          c.collection('referrals').update(String(referralRow.id), {
            status: 'paid',
            qualified_at: referralRow.qualified_at || new Date().toISOString(),
          })
        ).catch(() => {});
      }
      const alreadyPaidIso = referralRow?.qualified_at || new Date().toISOString();
      const alreadyPaidAmt = Math.max(
        0,
        Number(referralRow?.amount || signupTxRow?.amount || liveRewardAmount)
      );
      markLocalUnifiedReferralPaid({
        buyerId,
        buyerPhone: String(buyer?.phone || referralRow?.referred_user_phone || options?.referredPhoneHint || ''),
        amount: alreadyPaidAmt,
        qualifiedAt: alreadyPaidIso,
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent(REFERRAL_PAID_EVENT, {
            detail: {
              buyerId,
              buyerPhone: String(buyer?.phone || referralRow?.referred_user_phone || options?.referredPhoneHint || ''),
              amount: alreadyPaidAmt,
              qualifiedAt: alreadyPaidIso,
            },
          })
        );
      }
      return { qualified: false, reason: 'Referral already qualified & paid' };
    }

    // Use live referral_settings.amount_per_referral (or locked positive referral amount if set)
    const rewardAmount = liveRewardAmount;
    const nowIso = new Date().toISOString();
    const buyerDisplay = String(
      buyer?.full_name ||
        buyer?.name ||
        referralRow?.referred_user_name ||
        signupMeta.referred_user_name ||
        options?.referredNameHint ||
        buyer?.phone ||
        'Naznet Member'
    ).trim();
    const buyerPhone = String(
      buyer?.phone ||
        referralRow?.referred_user_phone ||
        signupMeta.referred_user_phone ||
        options?.referredPhoneHint ||
        ''
    ).trim();

    // 6a. Update (or create) PocketBase `referrals` record -> status = "paid", qualified_at = now
    try {
      await pbEnsureReferralsCollection().catch(() => null);
      const refUpdatePayload: Record<string, any> = {
        referrer_code: resolvedReferrerCode,
        referred_user_id: buyerId,
        referred_user_name: buyerDisplay,
        referred_user_phone: buyerPhone,
        status: 'paid',
        amount: rewardAmount,
        qualified_at: nowIso,
      };
      if (resolvedReferrerId) {
        refUpdatePayload.referrer_id = resolvedReferrerId;
      }

      if (referralRow?.id) {
        await execPb((c) =>
          c.collection('referrals').update(String(referralRow.id), refUpdatePayload)
        ).catch(async () => {
          const { referrer_id: _omit, ...safeUpd } = refUpdatePayload;
          await execPb((c) => c.collection('referrals').update(String(referralRow.id), safeUpd));
        });
      } else {
        await createReferralRecordSafe(execPb, {
          ...refUpdatePayload,
          created_at: buyer?.created_at || buyer?.created || signupTxRow?.created_at || nowIso,
        });
      }
    } catch {
      // non-blocking
    }

    // 6b. Update existing pending signup transaction (`REFSIGNUP-<buyerId>`) -> status = "completed" (NOT "pending" anymore!)
    try {
      const updatedMeta = {
        ...signupMeta,
        kind: 'referral_record',
        referrer_code: resolvedReferrerCode,
        referrer_id: resolvedReferrerId || signupMeta.referrer_id || '',
        referred_user_id: buyerId,
        referred_user_name: buyerDisplay,
        referred_user_phone: buyerPhone,
        status: 'paid',
        amount: rewardAmount,
        created_at: signupMeta.created_at || buyer?.created_at || buyer?.created || nowIso,
        qualified_at: nowIso,
      };
      if (signupTxRow?.id) {
        await execPb((c) =>
          c.collection('transactions').update(String(signupTxRow.id), {
            user_id: resolvedReferrerId || resolvedReferrerCode || signupTxRow.user_id,
            service: resolvedReferrerCode || signupTxRow.service,
            status: 'completed',
            amount: rewardAmount,
            metadata: updatedMeta,
          })
        );
      }
    } catch {
      // non-blocking
    }

    // 6c. Best-effort update optional `referral_commissions` collection
    if (resolvedReferrerId) {
      try {
        if (existingComm?.id) {
          await pbDb
            .from('referral_commissions')
            .update({
              referrer_id: resolvedReferrerId,
              status: 'paid',
              amount: rewardAmount,
            })
            .eq('id', existingComm.id);
        }
      } catch {
        // optional collection
      }
    }

    // 6d. Create new REFERRAL_BONUS completed transaction in PocketBase `transactions`
    const formattedBonusDetails = `Referral Bonus ₦${rewardAmount.toLocaleString('en-NG')} - ${buyerDisplay} first purchase`;
    await pbInsertTransactionResilient({
      preferAdmin: Boolean(adminClient),
      fallbackType: 'referral_bonus',
      payload: {
        user_id: resolvedReferrerId || resolvedReferrerCode,
        user_phone: upline?.phone || null,
        type: 'REFERRAL_BONUS',
        service: resolvedReferrerCode || 'Referral Bonus',
        details: formattedBonusDetails,
        amount: rewardAmount,
        profit: 0,
        provider_cost: 0,
        status: 'completed',
        reference: bonusRef,
        order_id: buyerId,
        metadata: {
          kind: 'referral_bonus',
          referrer_code: resolvedReferrerCode,
          referrer_id: resolvedReferrerId,
          referred_user_id: buyerId,
          referred_user_name: buyerDisplay,
          referred_user_phone: buyerPhone,
          qualified_at: nowIso,
        },
        created_at: nowIso,
      },
    });

    // 6e. Credit upline `referral_earnings` AND `referral_balance` in PocketBase `users`
    if (upline?.id) {
      const freshUplineBal = readUserReferralEarnings(upline);
      const newUplineBal = freshUplineBal + rewardAmount;
      const balancePatch = {
        referral_balance: newUplineBal,
        referral_earnings: newUplineBal,
      };

      let creditedOk = false;
      if (adminClient) {
        const admUpd = await pbAdminUpdateRecord('users', String(upline.id), balancePatch);
        creditedOk = admUpd.ok;
      }
      if (!creditedOk && pb.authStore.isValid && String(pb.authStore.record?.id || '') === String(upline.id)) {
        const selfUpd = await pbPatchUserRecordResilient(String(upline.id), balancePatch).catch(() => null);
        creditedOk = Boolean(selfUpd);
      }
      if (!creditedOk) {
        const { error: updUserErr } = await pbDb
          .from('users')
          .update(balancePatch)
          .eq('id', upline.id);
        creditedOk = !updUserErr;
      }
    }

    // Immediately update SINGLE top-level `allReferrals` state & localStorage mirror (NO refresh needed!)
    markLocalUnifiedReferralPaid({
      buyerId,
      buyerPhone,
      amount: rewardAmount,
      qualifiedAt: nowIso,
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(REFERRAL_PAID_EVENT, {
          detail: {
            buyerId,
            buyerPhone,
            amount: rewardAmount,
            qualifiedAt: nowIso,
          },
        })
      );
      window.dispatchEvent(new CustomEvent('naznet_users_updated'));
    }

    return {
      qualified: true,
      uplineId: resolvedReferrerId || resolvedReferrerCode,
      amount: rewardAmount,
    };
  } catch (err: any) {
    console.error('qualifyReferralAfterSaleInSupabase error:', err);
    return { qualified: false, reason: err?.message || 'Unexpected error' };
  }
}

/**
 * Admin Backfill ("Fix Pending Referrals / Recheck All") — 100% PocketBase:
 * - Reads PocketBase `users`, `referrals`, `orders`, and `transactions` (completed purchases only, excludes deposits/transfers).
 * - Ensures every referred user has a `referrals` record in PocketBase.
 * - Qualifies eligible pending accounts, marks `referrals` as `paid`, updates pending signup tx to `completed`,
 *   credits uplines with live `referral_settings.amount_per_referral`, and logs `REFERRAL_BONUS` transactions.
 */
export async function fixPendingReferralsInPocketBase(): Promise<{
  success: boolean;
  fixedCount: number;
  totalCredited: number;
  amountPerReferral: number;
  fixedNames: string[];
  error?: string;
}> {
  try {
    const { settings } = await fetchReferralSettings();
    const rewardAmount = Math.max(0, Number(settings.amount_per_referral ?? 50));
    const adminClient = await getAdminPocketBase().catch(() => null);
    const execPb = async <T,>(fn: (c: typeof pb) => Promise<T>): Promise<T> =>
      adminClient ? fn(adminClient) : runPbRequest(fn);

    await pbEnsureReferralsCollection().catch(() => null);

    const fetchCollectionSafe = async (name: string): Promise<any[]> => {
      if (adminClient) {
        try {
          return await adminClient.collection(name).getFullList({ batch: 500 });
        } catch {
          // fallback to standard client
        }
      }
      try {
        return await runPbRequest((c) => c.collection(name).getFullList({ batch: 500 }));
      } catch {
        return [];
      }
    };

    const [allUsers, allOrders, allTxs, allReferrals] = await Promise.all([
      fetchCollectionSafe('users'),
      fetchCollectionSafe('orders'),
      fetchCollectionSafe('transactions'),
      fetchCollectionSafe('referrals'),
    ]);

    const userById = new Map<string, any>();
    allUsers.forEach((u: any) => userById.set(String(u.id), u));

    // Track completed qualifying purchase count per buyer across BOTH `transactions` & `orders`
    const completedPurchaseCount = new Map<string, number>();
    const existingBonusRefs = new Set<string>();
    const signupTxByBuyerId = new Map<string, any>();

    allTxs.forEach((t: any) => {
      if (isCompletedSaleTransaction(t) && t.user_id) {
        const uid = String(t.user_id);
        completedPurchaseCount.set(uid, (completedPurchaseCount.get(uid) || 0) + 1);
      }
      const refStr = String(t.reference || '');
      if (refStr.startsWith('REFBONUS-')) {
        existingBonusRefs.add(refStr);
      }
      if (refStr.startsWith('REFSIGNUP-')) {
        const bid = refStr.slice('REFSIGNUP-'.length);
        if (bid) signupTxByBuyerId.set(bid, t);
      }
    });

    allOrders.forEach((o: any) => {
      if (!isCompletedOrderRecord(o)) return;
      const buyerId = String(o.buyer_id || o.user_id || '').trim();
      if (buyerId) {
        completedPurchaseCount.set(buyerId, (completedPurchaseCount.get(buyerId) || 0) + 1);
      }
    });

    const referralByBuyerId = new Map<string, any>();
    allReferrals.forEach((r: any) => {
      if (r.referred_user_id) referralByBuyerId.set(String(r.referred_user_id), r);
    });

    const candidateBuyerIds = new Set<string>();
    allUsers.forEach((u: any) => {
      if (
        (u.referred_by && String(u.referred_by).trim()) ||
        (u.referred_by_code && String(u.referred_by_code).trim())
      ) {
        candidateBuyerIds.add(String(u.id));
      }
    });
    allReferrals.forEach((r: any) => {
      if (r.referred_user_id) candidateBuyerIds.add(String(r.referred_user_id));
    });
    signupTxByBuyerId.forEach((_tx, bid) => candidateBuyerIds.add(bid));

    let fixedCount = 0;
    let totalCredited = 0;
    const fixedNames: string[] = [];

    for (const buyerId of candidateBuyerIds) {
      const bonusRef = `REFBONUS-${buyerId}`;
      const existingRef = referralByBuyerId.get(buyerId);
      const existingSignup = signupTxByBuyerId.get(buyerId);
      const buyer = userById.get(buyerId);
      const signupMeta = parseMetaObj(existingSignup?.metadata);

      const refCode = normalizeReferralCode(
        buyer?.referred_by_code ||
          buyer?.referred_by ||
          signupMeta.referrer_code ||
          existingSignup?.referrer_code ||
          existingSignup?.service
      );
      const uplineMatch = refCode ? matchUplineFromList(refCode, allUsers, buyerId) : null;

      // Backfill existing pending transaction: set user_id = referrer's real ID + referrer_code
      if (existingSignup?.id && uplineMatch?.id && String(existingSignup.user_id || '') !== String(uplineMatch.id)) {
        const cleanRefCode = refCode || normalizeReferralCode(uplineMatch.referral_code);
        execPb((c) =>
          c.collection('transactions').update(String(existingSignup.id), {
            user_id: String(uplineMatch.id),
            referrer_code: cleanRefCode,
            service: cleanRefCode || existingSignup.service,
          })
        ).catch(() => {});
      }

      // Backfill missing `referrals` record with BOTH referrer_code AND referrer_id
      if (!existingRef && isPbRecordId(buyerId)) {
        if (refCode || uplineMatch?.id) {
          const isAlreadyPaid =
            existingBonusRefs.has(bonusRef) ||
            ['paid', 'qualified', 'completed'].includes(
              String(existingSignup?.status || '').toLowerCase()
            );
          const createdRef = await createReferralRecordSafe(execPb, {
            referrer_code: refCode || normalizeReferralCode(uplineMatch?.referral_code),
            ...(uplineMatch?.id ? { referrer_id: String(uplineMatch.id) } : {}),
            referred_user_id: buyerId,
            referred_user_name: String(
              buyer?.full_name || buyer?.name || signupMeta.referred_user_name || 'Naznet Member'
            ).trim(),
            referred_user_phone: String(
              buyer?.phone || signupMeta.referred_user_phone || existingSignup?.user_phone || ''
            ).trim(),
            status: isAlreadyPaid ? 'paid' : 'pending',
            amount: Math.max(0, Number(existingSignup?.amount || rewardAmount)),
            created_at:
              buyer?.created_at ||
              buyer?.created ||
              existingSignup?.created_at ||
              new Date().toISOString(),
            qualified_at: isAlreadyPaid ? new Date().toISOString() : '',
          });
          if (createdRef) {
            referralByBuyerId.set(buyerId, createdRef);
          }
        }
      } else if (existingRef?.id && !String(existingRef.referrer_id || '').trim() && uplineMatch?.id) {
        execPb((c) =>
          c.collection('referrals').update(String(existingRef.id), { referrer_id: String(uplineMatch.id) })
        ).catch(() => {});
      }

      const stRef = String(referralByBuyerId.get(buyerId)?.status || '').toLowerCase();
      const stSignup = String(existingSignup?.status || '').toLowerCase();

      if (
        existingBonusRefs.has(bonusRef) ||
        stRef === 'paid' ||
        stRef === 'qualified' ||
        stSignup === 'paid' ||
        stSignup === 'qualified' ||
        stSignup === 'completed'
      ) {
        // Ensure pending signup row is marked completed if bonus already exists
        if (existingSignup?.id && stSignup === 'pending') {
          execPb((c) =>
            c.collection('transactions').update(String(existingSignup.id), { status: 'completed' })
          ).catch(() => {});
        }
        continue;
      }

      if ((completedPurchaseCount.get(buyerId) || 0) < 1) {
        continue;
      }

      const res = await qualifyReferralAfterSaleInSupabase(buyerId, { forceOrderCompleted: true });
      if (res.qualified) {
        existingBonusRefs.add(bonusRef);
        fixedCount += 1;
        totalCredited += res.amount || rewardAmount;
        const buyerName =
          buyer?.full_name ||
          buyer?.name ||
          existingRef?.referred_user_name ||
          signupMeta.referred_user_name ||
          buyerId;
        fixedNames.push(String(buyerName));
      }
    }

    if (typeof window !== 'undefined' && fixedCount > 0) {
      window.dispatchEvent(new CustomEvent('naznet_users_updated'));
    }

    return {
      success: true,
      fixedCount,
      totalCredited,
      amountPerReferral: rewardAmount,
      fixedNames,
    };
  } catch (err: any) {
    console.error('fixPendingReferralsInPocketBase error:', err);
    return {
      success: false,
      fixedCount: 0,
      totalCredited: 0,
      amountPerReferral: 0,
      fixedNames: [],
      error: formatPocketBaseError(err, 'Check pending referrals'),
    };
  }
}

// Backwards-compatible alias
export const fixPendingReferralsInSupabase = fixPendingReferralsInPocketBase;

/**
 * Fetch user's live referral code, live referral earnings balance, & referred users directly
 * from PocketBase (`referrals`, `transactions` REFSIGNUP/REFBONUS/REFW, and `users`).
 * - NEVER sends `sort: '-created'` (prevents HTTP 400 on collections without autodate `created`).
 * - Backfills any legacy `REFSIGNUP-*` or `users.referred_by` entries into PocketBase `referrals`.
 * - Auto-converts any PENDING referral whose referred user already has a completed qualifying purchase
 *   (e.g. MTN Data / Airtime / Bills) into PAID, updates pending signup tx to `completed`,
 *   creates the `REFERRAL_BONUS` completed transaction, and credits the referrer's balance!
 */
export async function fetchUserReferralSummaryFromSupabase(
  userId: string,
  referralCode?: string,
  rewardAmount?: number
): Promise<{ referralCode: string; referralBalance: number; referrals: ReferralCommission[] }> {
  const authRecord: any = pb.authStore.isValid ? pb.authStore.record : null;
  const effectiveUserId = isPbRecordId(userId)
    ? String(userId).trim()
    : isPbRecordId(authRecord?.id)
    ? String(authRecord.id).trim()
    : String(userId || '').trim();
  const initialCode = normalizeReferralCode(referralCode || authRecord?.referral_code);

  if (!effectiveUserId && !initialCode) {
    return { referralCode: '', referralBalance: 0, referrals: [] };
  }

  try {
    // 1. Fetch live user record from PocketBase & live reward setting
    const [liveUserRow, liveSettingsRes] = await Promise.all([
      isPbRecordId(effectiveUserId)
        ? pbFetchUserRecord(effectiveUserId).catch(() => null)
        : Promise.resolve(null),
      rewardAmount !== undefined
        ? Promise.resolve(null)
        : fetchReferralSettings().catch(() => null),
    ]);

    const effectiveReward =
      rewardAmount !== undefined
        ? Math.max(0, Number(rewardAmount))
        : Math.max(0, Number(liveSettingsRes?.settings?.amount_per_referral ?? 50));

    let userRow: any = liveUserRow;
    if (!userRow && isPbRecordId(effectiveUserId)) {
      const { data } = await pbDb
        .from('users')
        .select('id, referral_balance, referral_earnings, referral_code')
        .eq('id', effectiveUserId)
        .maybeSingle();
      userRow = data;
    }

    const ensuredCode = userRow
      ? await pbEnsureUniqueReferralCode(userRow)
      : initialCode;

    const cleanCode = normalizeReferralCode(ensuredCode || initialCode);
    const digitsOnly = cleanCode.replace(/^NAZ-/, '');
    const adminClient = await getAdminPocketBase().catch(() => null);
    const execPb = async <T,>(fn: (c: typeof pb) => Promise<T>): Promise<T> =>
      adminClient ? fn(adminClient) : runPbRequest(fn);

    const pbFullListSafe = async (collection: string, filter: string): Promise<any[]> => {
      if (!filter) return [];
      try {
        const items = await execPb((c) =>
          c.collection(collection).getFullList({ filter, batch: 200 })
        );
        return Array.isArray(items) ? items : [];
      } catch {
        return [];
      }
    };

    // 2a. Query PocketBase `referrals` BOTH ways independently and take UNION:
    //     (a) referrer_code = myReferralCode
    //     (b) referrer_id = myUserId
    const [refsByCode, refsById] = await Promise.all([
      cleanCode
        ? pbFullListSafe(
            'referrals',
            digitsOnly && digitsOnly !== cleanCode
              ? `referrer_code = "${escapePbStr(cleanCode)}" || referrer_code = "${escapePbStr(digitsOnly)}"`
              : `referrer_code = "${escapePbStr(cleanCode)}"`
          )
        : Promise.resolve([]),
      isPbRecordId(effectiveUserId)
        ? pbFullListSafe('referrals', `referrer_id = "${escapePbStr(effectiveUserId)}"`)
        : Promise.resolve([]),
    ]);

    const refUnionMap = new Map<string, any>();
    [...refsByCode, ...refsById].forEach((r: any) => {
      if (r?.id) refUnionMap.set(String(r.id), r);
    });
    const pbReferralRows = Array.from(refUnionMap.values());

    // 2b. Query PocketBase `transactions` as fallback via independent queries (never fails if a column is missing):
    //     - referrer_code = myReferralCode && type = REFERRAL_BONUS / REFERRAL_SIGNUP
    //     - service = myReferralCode || user_id = myReferralCode (matches existing Admin pending rows!)
    //     - details ~ myReferralCode
    //     - user_id = myUserId
    const [txByReferrerCode, txByServiceOrCodeUser, txByDetailsCode, txByUserId] = await Promise.all([
      cleanCode
        ? pbFullListSafe(
            'transactions',
            `referrer_code = "${escapePbStr(cleanCode)}" && (type = "REFERRAL_BONUS" || type = "REFERRAL_SIGNUP" || type = "referral_bonus" || type = "referral_signup")`
          )
        : Promise.resolve([]),
      cleanCode
        ? pbFullListSafe(
            'transactions',
            `service = "${escapePbStr(cleanCode)}" || user_id = "${escapePbStr(cleanCode)}"`
          )
        : Promise.resolve([]),
      cleanCode
        ? pbFullListSafe('transactions', `details ~ "${escapePbStr(cleanCode)}"`)
        : Promise.resolve([]),
      isPbRecordId(effectiveUserId)
        ? pbFullListSafe('transactions', `user_id = "${escapePbStr(effectiveUserId)}"`)
        : Promise.resolve([]),
    ]);

    const isReferralTxRow = (tx: any): boolean => {
      const tType = String(tx?.type || '').trim().toUpperCase();
      const refStr = String(tx?.reference || '').trim().toUpperCase();
      const detLower = String(tx?.details || '').trim().toLowerCase();
      const svcUpper = String(tx?.service || '').trim().toUpperCase();
      return (
        tType === 'REFERRAL_SIGNUP' ||
        tType === 'REFERRAL_BONUS' ||
        refStr.startsWith('REFSIGNUP-') ||
        refStr.startsWith('REFBONUS-') ||
        refStr.startsWith('REFW') ||
        detLower.includes('referral signup') ||
        detLower.includes('referral bonus') ||
        (Boolean(cleanCode) && svcUpper === cleanCode)
      );
    };

    const txByCodeUnionMap = new Map<string, any>();
    [...txByReferrerCode, ...txByServiceOrCodeUser, ...txByDetailsCode].forEach((tx: any) => {
      if (tx?.id && isReferralTxRow(tx)) txByCodeUnionMap.set(String(tx.id), tx);
    });
    const txByCodeCount = txByCodeUnionMap.size;

    const allRefTxMap = new Map<string, any>(txByCodeUnionMap);
    txByUserId.forEach((tx: any) => {
      if (tx?.id && isReferralTxRow(tx)) allRefTxMap.set(String(tx.id), tx);
    });
    const pbRefTxs = Array.from(allRefTxMap.values());

    // 2c. PocketBase `users` fallback (isolated clauses so missing optional columns never cause HTTP 400)
    const fetchReferredUsersSafe = async (): Promise<any[]> => {
      const baseFilters: string[] = [];
      if (isPbRecordId(effectiveUserId)) baseFilters.push(`referred_by = "${escapePbStr(effectiveUserId)}"`);
      if (cleanCode) baseFilters.push(`referred_by = "${escapePbStr(cleanCode)}"`);
      if (digitsOnly && digitsOnly !== cleanCode) {
        baseFilters.push(`referred_by = "${escapePbStr(digitsOnly)}"`);
      }

      const [byReferredBy, byReferredByCode, byReferredById] = await Promise.all([
        baseFilters.length > 0
          ? pbFullListSafe(
              'users',
              `(${baseFilters.join(' || ')})${isPbRecordId(effectiveUserId) ? ` && id != "${escapePbStr(effectiveUserId)}"` : ''}`
            )
          : Promise.resolve([]),
        cleanCode
          ? pbFullListSafe(
              'users',
              `referred_by_code = "${escapePbStr(cleanCode)}"${isPbRecordId(effectiveUserId) ? ` && id != "${escapePbStr(effectiveUserId)}"` : ''}`
            )
          : Promise.resolve([]),
        isPbRecordId(effectiveUserId)
          ? pbFullListSafe(
              'users',
              `referred_by_id = "${escapePbStr(effectiveUserId)}" && id != "${escapePbStr(effectiveUserId)}"`
            )
          : Promise.resolve([]),
      ]);

      const byId = new Map<string, any>();
      [...byReferredBy, ...byReferredByCode, ...byReferredById].forEach((u: any) => {
        if (u?.id && String(u.id) !== effectiveUserId) byId.set(String(u.id), u);
      });
      return Array.from(byId.values());
    };

    const referredUsers = await fetchReferredUsersSafe();

    // Required diagnostic log for verifying PocketBase read queries
    console.log(
      `My Code: ${cleanCode || 'NONE'}, My ID: ${effectiveUserId || 'NONE'}, Referrals by code: ${refsByCode.length}, Referrals by ID: ${refsById.length}, Transactions by code: ${txByCodeCount}`
    );

    // Separate REFSIGNUP rows, REFBONUS rows, and REFW (referral withdrawal to main wallet) rows
    const signupRows: any[] = [];
    const bonusRows: any[] = [];
    const withdrawalRows: any[] = [];

    pbRefTxs.forEach((tx: any) => {
      const tType = String(tx.type || '').trim().toUpperCase();
      const refStr = String(tx.reference || '').trim();
      const svcLower = String(tx.service || '').trim().toLowerCase();
      const detLower = String(tx.details || '').trim().toLowerCase();
      const statusLower = String(tx.status || '').trim().toLowerCase();

      if (
        refStr.startsWith('REFW') ||
        svcLower.includes('transfer') ||
        detLower.includes('withdrew referral') ||
        detLower.includes('referral earnings transfer')
      ) {
        if (String(tx.user_id || '') === effectiveUserId) {
          withdrawalRows.push(tx);
        }
        return;
      }

      if (
        tType === 'REFERRAL_SIGNUP' ||
        refStr.startsWith('REFSIGNUP-') ||
        detLower.startsWith('referral signup')
      ) {
        signupRows.push(tx);
        return;
      }

      if (
        refStr.startsWith('REFBONUS-') ||
        (tType === 'REFERRAL_BONUS' &&
          (statusLower === 'completed' ||
            statusLower === 'successful' ||
            statusLower === 'success' ||
            statusLower === 'paid'))
      ) {
        bonusRows.push(tx);
      }
    });

    // Backfill existing pending signup & bonus transactions: set user_id = referrer's real ID + referrer_code
    if (isPbRecordId(effectiveUserId) && cleanCode) {
      signupRows.forEach((tx: any) => {
        if (tx?.id && (String(tx.user_id || '') !== effectiveUserId || String(tx.referrer_code || '') !== cleanCode)) {
          execPb((c) =>
            c.collection('transactions').update(String(tx.id), {
              user_id: effectiveUserId,
              referrer_code: cleanCode,
              service: cleanCode,
            })
          ).catch(() => {});
        }
      });
      bonusRows.forEach((tx: any) => {
        if (
          tx?.id &&
          String(tx.user_id || '') !== effectiveUserId &&
          String(tx.service || '').toUpperCase() === cleanCode
        ) {
          execPb((c) =>
            c.collection('transactions').update(String(tx.id), {
              user_id: effectiveUserId,
              referrer_code: cleanCode,
            })
          ).catch(() => {});
        }
      });
      pbReferralRows.forEach((r: any) => {
        if (
          r?.id &&
          !String(r.referrer_id || '').trim() &&
          normalizeReferralCode(r.referrer_code) === cleanCode
        ) {
          execPb((c) =>
            c.collection('referrals').update(String(r.id), { referrer_id: effectiveUserId })
          ).catch(() => {});
        }
      });
    }

    // 3. Merge all referred users keyed by referred_user_id (no duplicates!)
    interface MergedRefEntry {
      id: string;
      referredUserId: string;
      name: string;
      phone: string;
      status: 'pending' | 'qualified' | 'paid';
      amount: number;
      createdAt: string;
      qualifiedAt?: string;
      inReferralsCollection: boolean;
    }

    const mergedByUserId = new Map<string, MergedRefEntry>();

    const statusRank = (s: string): number => {
      const low = String(s || '').toLowerCase();
      if (low === 'paid') return 3;
      if (low === 'qualified' || low === 'credited' || low === 'earned' || low === 'completed') return 2;
      return 1;
    };

    const normalizeStatus = (s: string): 'pending' | 'qualified' | 'paid' => {
      const low = String(s || '').toLowerCase();
      if (low === 'paid' || low === 'qualified' || low === 'credited' || low === 'earned' || low === 'completed') {
        return 'paid';
      }
      return 'pending';
    };

    const upsertEntry = (candidate: MergedRefEntry) => {
      const rid = String(candidate.referredUserId || '').trim();
      if (!rid || (effectiveUserId && rid === effectiveUserId)) return;
      const existing = mergedByUserId.get(rid);
      if (!existing) {
        mergedByUserId.set(rid, candidate);
        return;
      }
      const nextStatus =
        statusRank(candidate.status) >= statusRank(existing.status)
          ? candidate.status
          : existing.status;
      mergedByUserId.set(rid, {
        id: existing.id || candidate.id,
        referredUserId: rid,
        name:
          existing.name && existing.name !== 'Naznet Member' && existing.name !== 'Referred Member'
            ? existing.name
            : candidate.name || existing.name,
        phone: existing.phone || candidate.phone,
        status: nextStatus,
        amount: Math.max(existing.amount || 0, candidate.amount || 0, effectiveReward),
        createdAt: existing.createdAt || candidate.createdAt,
        qualifiedAt: existing.qualifiedAt || candidate.qualifiedAt,
        inReferralsCollection: existing.inReferralsCollection || candidate.inReferralsCollection,
      });
    };

    // 3a. From PocketBase `referrals` collection
    pbReferralRows.forEach((r: any) => {
      const rid = String(r.referred_user_id || '').trim();
      if (!rid || (effectiveUserId && rid === effectiveUserId)) return;
      const st = normalizeStatus(r.status);
      upsertEntry({
        id: String(r.id || rid),
        referredUserId: rid,
        name: String(r.referred_user_name || 'Naznet Member').trim(),
        phone: String(r.referred_user_phone || '').trim(),
        status: st,
        amount: Math.max(0, Number(r.amount || effectiveReward)),
        createdAt: r.created_at || r.created || new Date().toISOString(),
        qualifiedAt: r.qualified_at || undefined,
        inReferralsCollection: true,
      });
    });

    // 3b. From PocketBase `transactions` REFSIGNUP-* rows
    signupRows.forEach((tx: any) => {
      const meta = parseMetaObj(tx.metadata);
      const refStr = String(tx.reference || '');
      const rid = String(
        meta.referred_user_id ||
          tx.order_id ||
          (refStr.startsWith('REFSIGNUP-') ? refStr.slice('REFSIGNUP-'.length) : '') ||
          tx.id ||
          ''
      ).trim();
      if (!rid || (effectiveUserId && rid === effectiveUserId)) return;
      const parsedNameFromDetails = String(tx.details || '')
        .replace(/^Referral Signup\s*-\s*/i, '')
        .replace(/\s*\([^)]*\)\s*$/, '')
        .trim();
      const st = normalizeStatus(tx.status || meta.status);
      upsertEntry({
        id: String(tx.id || rid),
        referredUserId: rid,
        name: String(meta.referred_user_name || parsedNameFromDetails || 'Naznet Member').trim(),
        phone: String(meta.referred_user_phone || tx.user_phone || '').trim(),
        status: st,
        amount: Math.max(0, Number(tx.amount || meta.amount || effectiveReward)),
        createdAt: meta.created_at || tx.created_at || tx.created || new Date().toISOString(),
        qualifiedAt: meta.qualified_at || undefined,
        inReferralsCollection: false,
      });
    });

    // 3c. From PocketBase `users` fallback
    referredUsers.forEach((u: any) => {
      const rid = String(u.id || '').trim();
      if (!rid || (effectiveUserId && rid === effectiveUserId)) return;
      upsertEntry({
        id: rid,
        referredUserId: rid,
        name: String(u.full_name || u.name || 'Naznet Member').trim(),
        phone: String(u.phone || '').trim(),
        status: 'pending',
        amount: effectiveReward,
        createdAt: u.created_at || u.created || new Date().toISOString(),
        inReferralsCollection: false,
      });
    });

    // 3d. From PocketBase `transactions` REFBONUS-* rows (guarantees PAID status & exact credited amount)
    bonusRows.forEach((tx: any) => {
      const meta = parseMetaObj(tx.metadata);
      const refStr = String(tx.reference || '');
      const rid = String(
        meta.referred_user_id ||
          tx.order_id ||
          (refStr.startsWith('REFBONUS-') ? refStr.slice('REFBONUS-'.length) : '')
      ).trim();
      if (!rid || (effectiveUserId && rid === effectiveUserId)) return;
      const detailsStr = String(tx.details || '');
      const parsedName = detailsStr.includes(' - ')
        ? detailsStr
            .split(' - ')
            .slice(1)
            .join(' - ')
            .replace(/\s+first purchase$/i, '')
            .trim()
        : 'Referred Member';
      upsertEntry({
        id: String(tx.id || rid),
        referredUserId: rid,
        name: String(meta.referred_user_name || parsedName || 'Referred Member').trim(),
        phone: String(meta.referred_user_phone || '').trim(),
        status: 'paid',
        amount: Math.max(0, Number(tx.amount || effectiveReward)),
        createdAt: tx.created_at || tx.created || new Date().toISOString(),
        qualifiedAt: meta.qualified_at || tx.created_at || tx.created || new Date().toISOString(),
        inReferralsCollection: false,
      });
    });

    // 3e. Backfill any referred users missing from PocketBase `referrals` collection
    const missingFromCollection = Array.from(mergedByUserId.values()).filter(
      (entry) => !entry.inReferralsCollection && isPbRecordId(entry.referredUserId)
    );
    if (missingFromCollection.length > 0 && cleanCode) {
      await pbEnsureReferralsCollection().catch(() => null);
      await Promise.all(
        missingFromCollection.map((entry) =>
          createReferralRecordSafe(execPb, {
            referrer_code: cleanCode,
            ...(isPbRecordId(effectiveUserId) ? { referrer_id: effectiveUserId } : {}),
            referred_user_id: entry.referredUserId,
            referred_user_name: entry.name || 'Naznet Member',
            referred_user_phone: entry.phone || '',
            status: entry.status === 'paid' || entry.status === 'qualified' ? 'paid' : 'pending',
            amount: Math.max(0, Number(entry.amount || effectiveReward)),
            created_at: entry.createdAt || new Date().toISOString(),
            qualified_at: entry.qualifiedAt || '',
          })
        )
      ).catch(() => {});
    }

    // 3f. AUTOMATIC BACKFILL: For every PENDING referral, check if referred user already has
    //     a completed qualifying purchase (Data / Airtime / Electricity / Exam / Cable / Water / Order)
    //     and immediately convert Pending -> Paid & credit referrer balance (strictly no double pay!).
    const pendingEntries = Array.from(mergedByUserId.values()).filter(
      (entry) => entry.status === 'pending' && isPbRecordId(entry.referredUserId)
    );

    if (pendingEntries.length > 0) {
      for (const entry of pendingEntries) {
        try {
          let buyerTxs = await pbListWithoutSortSafe(
            execPb,
            'transactions',
            `user_id="${escapePbStr(entry.referredUserId)}"`,
            50
          );
          if (buyerTxs.length === 0 && entry.phone) {
            buyerTxs = await pbListWithoutSortSafe(
              execPb,
              'transactions',
              `user_phone="${escapePbStr(entry.phone)}"`,
              50
            );
          }

          let hasCompletedBuy = buyerTxs.some(isCompletedSaleTransaction);
          if (!hasCompletedBuy) {
            const buyerOrders = await pbListWithoutSortSafe(
              execPb,
              'orders',
              `buyer_id="${escapePbStr(entry.referredUserId)}" || user_id="${escapePbStr(entry.referredUserId)}"`,
              20
            );
            hasCompletedBuy = buyerOrders.some(isCompletedOrderRecord);
          }

          if (hasCompletedBuy) {
            const qRes = await qualifyReferralAfterSaleInSupabase(entry.referredUserId, {
              forceOrderCompleted: true,
              referrerIdHint: effectiveUserId,
              referrerCodeHint: cleanCode,
              referredNameHint: entry.name,
              referredPhoneHint: entry.phone,
            });
            if (qRes.qualified || qRes.reason === 'Referral already qualified & paid') {
              const paidNow = new Date().toISOString();
              mergedByUserId.set(entry.referredUserId, {
                ...entry,
                status: 'paid',
                amount: Math.max(0, Number(qRes.amount || entry.amount || effectiveReward)),
                qualifiedAt: entry.qualifiedAt || paidNow,
              });
            }
          }
        } catch {
          // continue checking other pending referrals
        }
      }
    }

    // 4. Build ReferralCommission[] sorted newest first
    const mapped: ReferralCommission[] = Array.from(mergedByUserId.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((entry) => {
        const isPaid = entry.status === 'paid' || entry.status === 'qualified';
        const displayDate = entry.createdAt
          ? new Date(entry.createdAt).toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })
          : 'Recent';
        const paidAmt = isPaid ? Math.max(0, Number(entry.amount || effectiveReward)) : 0;

        return {
          id: entry.id,
          userId: entry.referredUserId,
          name: entry.name || 'Naznet Member',
          phone: entry.phone || '',
          date: displayDate,
          status: isPaid ? 'paid' : 'pending',
          earning: paidAmt,
          referredUser: entry.name || 'Naznet Member',
          referredUserName: entry.name || 'Naznet Member',
          referredUserPhone: entry.phone || '',
          referredUserId: entry.referredUserId,
          referrerId: effectiveUserId,
          referrerCode: cleanCode,
          isQualified: isPaid,
          commissionAmount: isPaid ? paidAmt : effectiveReward,
          createdAt: entry.createdAt,
          qualifiedAt: entry.qualifiedAt,
        };
      });

    // 5. Compute live Referral Earnings Balance & self-heal PocketBase `users.referral_earnings`
    const totalPaidEarnings = mapped.reduce(
      (sum, item) => sum + (item.isQualified ? Number(item.earning || 0) : 0),
      0
    );
    const totalWithdrawn = withdrawalRows.reduce(
      (sum, tx) => sum + Math.abs(Number(tx.amount || 0)),
      0
    );
    const computedNetBalance = Math.max(0, totalPaidEarnings - totalWithdrawn);
    const userRecordEarnings = readUserReferralEarnings(userRow);

    const liveReferralBalance =
      totalPaidEarnings > 0
        ? totalWithdrawn > 0
          ? computedNetBalance
          : Math.max(computedNetBalance, userRecordEarnings)
        : userRecordEarnings;

    // Self-heal logged-in referrer's own PocketBase `users` record if behind
    if (
      userRow &&
      isPbRecordId(effectiveUserId) &&
      Math.abs(liveReferralBalance - userRecordEarnings) > 0.01 &&
      pb.authStore.isValid &&
      String(pb.authStore.record?.id || '') === effectiveUserId
    ) {
      pbPatchUserRecordResilient(effectiveUserId, {
        referral_balance: liveReferralBalance,
        referral_earnings: liveReferralBalance,
      }).catch(() => {});
    }

    return {
      referralCode: cleanCode,
      referralBalance: liveReferralBalance,
      referrals: mapped,
    };
  } catch (err) {
    console.error('fetchUserReferralSummaryFromSupabase error:', err);
    return {
      referralCode: normalizeReferralCode(referralCode),
      referralBalance: 0,
      referrals: [],
    };
  }
}

// ============================================================================
// SINGLE SOURCE OF TRUTH — UNIFIED GLOBAL REFERRALS ENGINE
// Shared by App.tsx -> BOTH <ReferralScreen /> AND <AdminDashboardScreen />
// ============================================================================

export function formatReferralDisplayDate(rawDate?: string): string {
  if (!rawDate) return 'Recent';
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return String(rawDate);
  const dd = String(parsed.getDate()).padStart(2, '0');
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const yyyy = parsed.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function normalizeUnifiedReferralStatus(raw: any): 'pending' | 'qualified' | 'paid' {
  const low = String(raw || '').trim().toLowerCase();
  if (
    low === 'paid' ||
    low === 'qualified' ||
    low === 'credited' ||
    low === 'earned' ||
    low === 'completed' ||
    low === 'successful' ||
    low === 'success'
  ) {
    return 'paid';
  }
  return 'pending';
}

function unifiedStatusRank(st: string): number {
  const low = String(st || '').toLowerCase();
  if (low === 'paid') return 3;
  if (low === 'qualified') return 2;
  return 1;
}

function normalizePhoneDigits(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function readLocalUnifiedReferrals(): UnifiedReferral[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(NAZNET_REFERRALS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item: any) => item && typeof item === 'object')
      .map((item: any) => {
        const createdIso = String(item.created_at || item.date || new Date().toISOString());
        return {
          id: String(item.id || item.referred_user_id || Math.random().toString(36).slice(2)),
          referrer_code: normalizeReferralCode(item.referrer_code),
          referrer_id: String(item.referrer_id || '').trim(),
          referrer_name: item.referrer_name ? String(item.referrer_name).trim() : undefined,
          referred_user_id: String(item.referred_user_id || '').trim(),
          referred_name: String(item.referred_name || 'Naznet Member').trim(),
          referred_phone: String(item.referred_phone || '').trim(),
          status: normalizeUnifiedReferralStatus(item.status),
          amount: Math.max(0, Number(item.amount || 0)),
          date: item.date ? String(item.date) : formatReferralDisplayDate(createdIso),
          created_at: createdIso,
          qualified_at: item.qualified_at ? String(item.qualified_at) : '',
        };
      });
  } catch {
    return [];
  }
}

export function writeLocalUnifiedReferrals(list: UnifiedReferral[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(NAZNET_REFERRALS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

export function mergeUnifiedReferrals(
  existing: UnifiedReferral[],
  incoming: UnifiedReferral[]
): UnifiedReferral[] {
  const byKey = new Map<string, UnifiedReferral>();
  const phoneToKey = new Map<string, string>();

  const upsert = (rawItem: UnifiedReferral) => {
    if (!rawItem) return;
    const refCode = normalizeReferralCode(rawItem.referrer_code);
    const refId = String(rawItem.referrer_id || '').trim();
    const referredId = String(rawItem.referred_user_id || '').trim();
    const referredPhone = String(rawItem.referred_phone || '').trim();
    const phoneKey = normalizePhoneDigits(referredPhone);

    // Block self-referrals & empty rows without any referrer link
    if (!refCode && !refId) return;
    if (refId && referredId && refId === referredId) return;

    let key = referredId ? `uid:${referredId}` : phoneKey ? `ph:${phoneKey}` : `id:${rawItem.id}`;
    if (!byKey.has(key) && phoneKey && phoneToKey.has(phoneKey)) {
      const existingPhoneKey = phoneToKey.get(phoneKey)!;
      const existingByPhone = byKey.get(existingPhoneKey);
      if (existingByPhone) {
        // Prefer upgrading phone-only key to uid key when real user ID arrives
        if (referredId && existingPhoneKey.startsWith('ph:')) {
          byKey.delete(existingPhoneKey);
          byKey.set(key, existingByPhone);
          phoneToKey.set(phoneKey, key);
        } else {
          key = existingPhoneKey;
        }
      }
    }

    const createdIso = String(rawItem.created_at || new Date().toISOString());
    const cleanIncoming: UnifiedReferral = {
      id: String(rawItem.id || referredId || key),
      referrer_code: refCode,
      referrer_id: refId,
      referrer_name: rawItem.referrer_name ? String(rawItem.referrer_name).trim() : undefined,
      referred_user_id: referredId,
      referred_name: String(rawItem.referred_name || 'Naznet Member').trim(),
      referred_phone: referredPhone,
      status: normalizeUnifiedReferralStatus(rawItem.status),
      amount: Math.max(0, Number(rawItem.amount || 0)),
      date: formatReferralDisplayDate(createdIso),
      created_at: createdIso,
      qualified_at: rawItem.qualified_at ? String(rawItem.qualified_at) : '',
    };

    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, cleanIncoming);
      if (phoneKey) phoneToKey.set(phoneKey, key);
      return;
    }

    const isGenericName = (n: string) => {
      const low = n.trim().toLowerCase();
      return !low || low === 'naznet member' || low === 'referred member' || low === 'unknown user';
    };

    const mergedStatus =
      unifiedStatusRank(cleanIncoming.status) >= unifiedStatusRank(prev.status)
        ? cleanIncoming.status
        : prev.status;

    const prevTs = new Date(prev.created_at).getTime();
    const incTs = new Date(cleanIncoming.created_at).getTime();
    const earliestIso =
      !Number.isNaN(prevTs) && !Number.isNaN(incTs)
        ? prevTs <= incTs
          ? prev.created_at
          : cleanIncoming.created_at
        : prev.created_at || cleanIncoming.created_at;

    const merged: UnifiedReferral = {
      id: isPbRecordId(prev.id) ? prev.id : cleanIncoming.id || prev.id,
      referrer_code: prev.referrer_code || cleanIncoming.referrer_code,
      referrer_id: isPbRecordId(prev.referrer_id)
        ? prev.referrer_id
        : isPbRecordId(cleanIncoming.referrer_id)
        ? cleanIncoming.referrer_id
        : prev.referrer_id || cleanIncoming.referrer_id,
      referrer_name: prev.referrer_name || cleanIncoming.referrer_name,
      referred_user_id: prev.referred_user_id || cleanIncoming.referred_user_id,
      referred_name: !isGenericName(prev.referred_name)
        ? prev.referred_name
        : !isGenericName(cleanIncoming.referred_name)
        ? cleanIncoming.referred_name
        : prev.referred_name || cleanIncoming.referred_name,
      referred_phone: prev.referred_phone || cleanIncoming.referred_phone,
      status: mergedStatus,
      amount: Math.max(prev.amount || 0, cleanIncoming.amount || 0),
      date: formatReferralDisplayDate(earliestIso),
      created_at: earliestIso,
      qualified_at: prev.qualified_at || cleanIncoming.qualified_at || '',
    };

    byKey.set(key, merged);
    if (phoneKey) phoneToKey.set(phoneKey, key);
  };

  existing.forEach(upsert);
  incoming.forEach(upsert);

  return Array.from(byKey.values()).sort((a, b) => {
    const ta = new Date(a.created_at).getTime();
    const tb = new Date(b.created_at).getTime();
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
  });
}

export function markLocalUnifiedReferralPaid(params: {
  buyerId?: string;
  buyerPhone?: string;
  amount?: number;
  qualifiedAt?: string;
}): UnifiedReferral[] {
  const current = readLocalUnifiedReferrals();
  const targetId = String(params.buyerId || '').trim();
  const targetPhone = normalizePhoneDigits(params.buyerPhone);
  const nowIso = params.qualifiedAt || new Date().toISOString();

  let changed = false;
  const updated = current.map((item) => {
    const idMatches = Boolean(targetId && item.referred_user_id && item.referred_user_id === targetId);
    const phoneMatches = Boolean(
      targetPhone && item.referred_phone && normalizePhoneDigits(item.referred_phone) === targetPhone
    );
    if (!idMatches && !phoneMatches) return item;
    if (item.status === 'paid') return item;
    changed = true;
    return {
      ...item,
      status: 'paid' as const,
      amount:
        params.amount !== undefined && Number(params.amount) > 0
          ? Number(params.amount)
          : item.amount,
      qualified_at: item.qualified_at || nowIso,
    };
  });

  if (changed) {
    writeLocalUnifiedReferrals(updated);
  }
  return updated;
}

/**
 * Matches a UnifiedReferral to a specific user (referrer) strictly by referral code
 * (DOES NOT filter by tx.user_id === currentUser.id because transactions may store
 * the referred user's phone/ID in user_id/user_phone).
 */
export function matchesUnifiedReferralOwner(
  ref: UnifiedReferral,
  userId?: string | null,
  referralCode?: string | null
): boolean {
  const cleanUserId = String(userId || '').trim();
  const cleanCode = normalizeReferralCode(referralCode);
  const cleanDigits = cleanCode.replace(/^NAZ-/, '');

  if (!cleanCode) return false;

  // Never show self-referral
  if (cleanUserId && ref.referred_user_id && ref.referred_user_id === cleanUserId) {
    return false;
  }

  const refCodeNorm = normalizeReferralCode(ref.referrer_code);
  const refCodeDigits = refCodeNorm.replace(/^NAZ-/, '');

  if (refCodeNorm && refCodeNorm === cleanCode) {
    return true;
  }
  if (cleanDigits && cleanDigits.length >= 4 && refCodeDigits && refCodeDigits === cleanDigits) {
    return true;
  }
  return false;
}

/**
 * Fetch ALL rows from PocketBase `transactions` collection (the exact same table Admin reads).
 * - NEVER depends on an admin/superuser token (avoids stale-token 401 failures!).
 * - NEVER sends `sort: '-created'`.
 * - Falls back automatically to the same-origin `/api/pb` HTTP endpoint if the SDK call fails.
 */
export async function fetchAllTransactionsFromPocketBase(): Promise<any[]> {
  // Attempt 1: PocketBase SDK via runPbRequest (automatic direct -> /api/pb fallback)
  try {
    const items = await runPbRequest((c) =>
      c.collection('transactions').getFullList({ batch: 500, requestKey: null })
    );
    if (Array.isArray(items)) {
      return items;
    }
  } catch {
    // fall through to direct fetch fallback
  }

  // Attempt 2: Direct same-origin proxy fetch (bypasses any SDK/CORS quirks)
  if (typeof window !== 'undefined' && window.location?.origin) {
    try {
      const all: any[] = [];
      let page = 1;
      while (page <= 10) {
        const res = await fetch(
          `${window.location.origin}/api/pb/api/collections/transactions/records?page=${page}&perPage=200`,
          { headers: { Accept: 'application/json' } }
        );
        if (!res.ok) break;
        const data = await res.json();
        const batch = Array.isArray(data?.items) ? data.items : [];
        all.push(...batch);
        if (batch.length < 200 || page >= Number(data?.totalPages || 1)) break;
        page += 1;
      }
      if (all.length > 0) return all;
    } catch {
      // ignore
    }
  }

  return [];
}

/**
 * Extract a UnifiedReferral entry directly from a PocketBase `transactions` row.
 * Matches by referral code in `service`, `referrer_code`, `details`, or `metadata.referrer_code`.
 * NEVER requires `tx.user_id === currentUser.id`.
 */
export function extractReferralFromTransaction(
  tx: any,
  defaultRewardAmount = 50
): UnifiedReferral | null {
  if (!tx || typeof tx !== 'object') return null;

  const refStr = String(tx.reference || '').trim();
  const refUpper = refStr.toUpperCase();
  const typeUpper = String(tx.type || '').trim().toUpperCase();
  const detailsStr = String(tx.details || '').trim();
  const detailsLower = detailsStr.toLowerCase();
  const serviceStr = String(tx.service || '').trim();
  const serviceLower = serviceStr.toLowerCase();

  // Exclude referral withdrawals to main wallet
  if (
    refUpper.startsWith('REFW') ||
    serviceLower.includes('transfer') ||
    detailsLower.includes('withdrew referral') ||
    detailsLower.includes('referral earnings transfer')
  ) {
    return null;
  }

  const meta = parseMetaObj(tx.metadata);
  const serviceNorm = normalizeReferralCode(serviceStr);
  const referrerCodeFieldNorm = normalizeReferralCode(tx.referrer_code);
  const metaCodeNorm = normalizeReferralCode(meta.referrer_code);
  const userIdNorm = normalizeReferralCode(tx.user_id);
  const detailsCodeMatch = detailsStr.toUpperCase().match(/\bNAZ-\d{4,8}\b/);
  const detailsCodeNorm = detailsCodeMatch ? detailsCodeMatch[0] : '';

  const resolvedRefCode =
    (referrerCodeFieldNorm.startsWith('NAZ-') ? referrerCodeFieldNorm : '') ||
    (serviceNorm.startsWith('NAZ-') ? serviceNorm : '') ||
    (metaCodeNorm.startsWith('NAZ-') ? metaCodeNorm : '') ||
    detailsCodeNorm ||
    (userIdNorm.startsWith('NAZ-') ? userIdNorm : '');

  const isBonus = refUpper.startsWith('REFBONUS-');
  const isSignup =
    refUpper.startsWith('REFSIGNUP-') ||
    typeUpper === 'REFERRAL_SIGNUP' ||
    detailsLower.startsWith('referral signup');
  const isReferralRow =
    Boolean(resolvedRefCode) &&
    (isBonus ||
      isSignup ||
      typeUpper === 'REFERRAL_BONUS' ||
      detailsLower.includes('referral') ||
      serviceNorm.startsWith('NAZ-') ||
      referrerCodeFieldNorm.startsWith('NAZ-'));

  if (!isReferralRow || !resolvedRefCode) {
    return null;
  }

  // Extract referred user ID (from reference REFSIGNUP-<id>, order_id, or metadata)
  const referredUserId = String(
    meta.referred_user_id ||
      tx.order_id ||
      (refUpper.startsWith('REFSIGNUP-') ? refStr.slice('REFSIGNUP-'.length) : '') ||
      (refUpper.startsWith('REFBONUS-') ? refStr.slice('REFBONUS-'.length) : '') ||
      ''
  ).trim();

  // Extract referred user's phone (tx.user_phone -> parenthesized digits in details -> meta -> tx.user)
  const phoneInDetailsMatch = detailsStr.match(/\((\+?\d{7,15})\)/);
  const referredPhone = String(
    tx.user_phone ||
      (phoneInDetailsMatch ? phoneInDetailsMatch[1] : '') ||
      meta.referred_user_phone ||
      tx.user ||
      ''
  ).trim();

  // Extract referred user's name after "Referral Signup - " (or from REFBONUS details)
  let extractedName = '';
  if (/^referral signup\s*-\s*/i.test(detailsStr)) {
    extractedName = detailsStr
      .replace(/^referral signup\s*-\s*/i, '')
      .replace(/\s*\([^)]*\)\s*$/, '')
      .trim();
  } else if (detailsStr.includes(' - ')) {
    extractedName = detailsStr
      .split(' - ')
      .slice(1)
      .join(' - ')
      .replace(/\s+first purchase$/i, '')
      .replace(/\s*\([^)]*\)\s*$/, '')
      .trim();
  }

  const referredName = String(
    extractedName || meta.referred_user_name || referredPhone || 'Naznet Member'
  ).trim();

  const createdIso = String(
    tx.created_at || tx.created || meta.created_at || new Date().toISOString()
  );

  const statusLower = String(tx.status || meta.status || 'pending').trim().toLowerCase();
  const status: 'pending' | 'paid' =
    isBonus ||
    statusLower === 'completed' ||
    statusLower === 'paid' ||
    statusLower === 'qualified' ||
    statusLower === 'successful' ||
    statusLower === 'success'
      ? 'paid'
      : 'pending';

  const amount = Math.max(
    0,
    Number(tx.amount || meta.amount || defaultRewardAmount)
  );

  return {
    id: String(tx.id || `tx_${referredUserId || referredPhone}`),
    referrer_code: resolvedRefCode,
    referrer_id: isPbRecordId(meta.referrer_id)
      ? String(meta.referrer_id)
      : isPbRecordId(tx.user_id)
      ? String(tx.user_id)
      : '',
    referred_user_id: referredUserId,
    referred_name: referredName,
    referred_phone: referredPhone,
    status,
    amount,
    date: formatReferralDisplayDate(createdIso),
    created_at: createdIso,
    qualified_at:
      status === 'paid' ? String(meta.qualified_at || tx.updated || createdIso) : '',
  };
}

/**
 * Kept as a no-op export for backwards compatibility (transactions table is now the single source).
 */
export async function backfillUnifiedReferralsToPocketBase(
  _entries: UnifiedReferral[]
): Promise<void> {
  return;
}

/**
 * SINGLE SOURCE OF TRUTH: Loads ALL referrals directly from PocketBase `transactions` collection
 * (the exact same table Admin reads — ZERO queries to the empty `referrals` collection!).
 * Also auto-converts any pending referral whose referred user has a completed qualifying sale
 * inside that same `transactions` list.
 */
export async function loadAllUnifiedReferralsFromPocketBase(
  defaultRewardAmount?: number
): Promise<UnifiedReferral[]> {
  try {
    const liveReward =
      defaultRewardAmount !== undefined
        ? Math.max(0, Number(defaultRewardAmount))
        : Math.max(
            0,
            Number(
              (await fetchReferralSettings().catch(() => null))?.settings?.amount_per_referral ?? 50
            )
          );

    // Query ONLY PocketBase `transactions` collection — same table Admin uses!
    const allTx = await fetchAllTransactionsFromPocketBase();

    const fromTransactions: UnifiedReferral[] = [];
    const completedSaleBuyerIds = new Set<string>();

    allTx.forEach((tx: any) => {
      // Track buyers with completed qualifying purchases (VTU Data/Airtime/Bills — NEVER Deposit/Transfer)
      if (isCompletedSaleTransaction(tx) && tx.user_id && isPbRecordId(String(tx.user_id))) {
        completedSaleBuyerIds.add(String(tx.user_id));
      }
      const extracted = extractReferralFromTransaction(tx, liveReward);
      if (extracted) {
        fromTransactions.push(extracted);
      }
    });

    // Deduplicate & merge (so REFSIGNUP-<id> + REFBONUS-<id> collapse into 1 PAID referral)
    let merged = mergeUnifiedReferrals([], fromTransactions);

    // If a newly registered referral was added locally seconds ago before hitting PB, preserve it too
    const localExisting = readLocalUnifiedReferrals();
    if (allTx.length === 0 && localExisting.length > 0) {
      merged = localExisting;
    }

    // Auto-qualify any pending referral whose referred_user_id already completed a qualifying sale in `transactions`
    const pendingWithPurchase = merged.filter(
      (entry) =>
        entry.status === 'pending' &&
        isPbRecordId(entry.referred_user_id) &&
        completedSaleBuyerIds.has(entry.referred_user_id)
    );

    if (pendingWithPurchase.length > 0) {
      const paidUpdates: UnifiedReferral[] = [];
      for (const entry of pendingWithPurchase) {
        try {
          const qRes = await qualifyReferralAfterSaleInSupabase(entry.referred_user_id, {
            forceOrderCompleted: true,
            referrerIdHint: entry.referrer_id || undefined,
            referrerCodeHint: entry.referrer_code || undefined,
            referredNameHint: entry.referred_name,
            referredPhoneHint: entry.referred_phone,
          });
          if (qRes.qualified || qRes.reason === 'Referral already qualified & paid') {
            paidUpdates.push({
              ...entry,
              status: 'paid',
              amount: Math.max(0, Number(qRes.amount || entry.amount || liveReward)),
              qualified_at: entry.qualified_at || new Date().toISOString(),
            });
          }
        } catch {
          // continue
        }
      }
      if (paidUpdates.length > 0) {
        merged = mergeUnifiedReferrals(merged, paidUpdates);
      }
    }

    writeLocalUnifiedReferrals(merged);
    return merged;
  } catch (err) {
    console.warn('loadAllUnifiedReferralsFromPocketBase warning:', err);
    return readLocalUnifiedReferrals();
  }
}


