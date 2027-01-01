import {
  EasyBuyApplication,
  EasyBuyCartItem,
  EasyBuyLeaderDashboardResponse,
  EasyBuyLoan,
  EasyBuyProduct,
  EasyBuyReceiptData,
  EasyBuySettings,
  EasyBuyUnion,
  LookupMemberResult,
  normalizeEasyBuySettings,
  normalizeEasyBuyProductImages,
  saveEasyBuySettings,
  getEasyBuySettings,
  clearLegacyEasyBuyInventoryCache,
} from '../utils/easyBuyStorage';
import { getActiveStaffBearerToken } from './staffManagement';
import { pb, getActiveAdminPbToken, runPbRequest, formatPocketBaseError } from './pocketbaseClient';
import type { UserSaleCredit } from '../types';

function buildUserAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (pb?.authStore?.token) {
    headers.Authorization = `Bearer ${pb.authStore.token}`;
  }
  return headers;
}

function buildAdminAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  const staffToken = getActiveStaffBearerToken();
  const adminPbToken = getActiveAdminPbToken();
  if (staffToken) {
    headers.Authorization = `Bearer ${staffToken}`;
  } else if (adminPbToken) {
    headers.Authorization = `Bearer ${adminPbToken}`;
  } else if (pb?.authStore?.token) {
    headers.Authorization = `Bearer ${pb.authStore.token}`;
  }
  if (adminPbToken) {
    headers['X-PB-Admin-Token'] = adminPbToken;
  }
  return headers;
}

function mapRawPbEasyBuyProduct(rec: any): EasyBuyProduct {
  let images: string[] = [];
  if (Array.isArray(rec?.images)) {
    images = rec.images.map((u: any) => String(u || '').trim()).filter(Boolean);
  } else if (typeof rec?.images === 'string' && rec.images.trim()) {
    try {
      const parsed = JSON.parse(rec.images);
      if (Array.isArray(parsed)) {
        images = parsed.map((u: any) => String(u || '').trim()).filter(Boolean);
      } else {
        images = [rec.images.trim()];
      }
    } catch {
      images = [rec.images.trim()];
    }
  }
  const mainImg = images[0] || String(rec?.main_image || rec?.mainImage || rec?.image || '').trim();
  if (mainImg && !images.includes(mainImg)) images.unshift(mainImg);
  const status = String(rec?.status || 'active').trim().toLowerCase() || 'active';
  const isVisible = rec?.is_visible !== undefined ? Boolean(rec.is_visible) : rec?.isVisible !== false;
  const starRaw = Number(rec?.star_required ?? rec?.requiredStarsOverride);
  const starReq = [2, 3, 4, 5].includes(starRaw) ? (starRaw as 2 | 3 | 4 | 5) : undefined;

  return normalizeEasyBuyProductImages({
    id: String(rec?.id || ''),
    name: String(rec?.name || '').trim(),
    category: String(rec?.category || 'Clothes').trim(),
    myCost: Number(rec?.buying_cost ?? rec?.myCost ?? 0) || 0,
    sellPrice: Number(rec?.selling_price ?? rec?.sellPrice ?? 0) || 0,
    stock: Number(rec?.stock_quantity ?? rec?.stock ?? 0) || 0,
    image: mainImg,
    mainImage: mainImg,
    images: images.slice(0, 5),
    imageCount: Math.min(5, images.length),
    description: String(rec?.description || '').trim(),
    status,
    isVisible,
    star_required: starReq,
    requiredStarsOverride: starReq,
    defaultDurationWeeks: [4, 6, 8, 12].includes(Number(rec?.default_duration_weeks ?? rec?.defaultDurationWeeks))
      ? (Number(rec?.default_duration_weeks ?? rec?.defaultDurationWeeks) as 4 | 6 | 8 | 12)
      : undefined,
    downPercentOverride:
      Number(rec?.down_percent_override ?? rec?.downPercentOverride) > 0
        ? Number(rec?.down_percent_override ?? rec?.downPercentOverride)
        : undefined,
    createdAt: rec?.createdAt || rec?.created || undefined,
    created: rec?.created || rec?.createdAt || undefined,
  }).product;
}

export async function fetchEasyBuyProductsFromDb(options?: {
  adminAll?: boolean;
}): Promise<{ ok: boolean; products: EasyBuyProduct[]; error?: string }> {
  clearLegacyEasyBuyInventoryCache();
  const adminAll = Boolean(options?.adminAll);
  const qs = new URLSearchParams();
  if (adminAll) qs.set('all', '1');
  qs.set('_t', String(Date.now()));

  // 1. Primary path: Express server PocketBase bridge (auto-provisions collection & reads live from PocketBase `easybuy_products`)
  try {
    const res = await fetch(`/api/easybuy/products?${qs.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: adminAll ? buildAdminAuthHeaders() : { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success && Array.isArray(data?.products)) {
      return {
        ok: true,
        products: data.products.map(mapRawPbEasyBuyProduct),
      };
    }
    // If server returned a real PocketBase error, try direct PocketBase SDK read before failing
    if (res.status !== 404 && data?.message) {
      console.warn('[EasyBuy DB] Server read notice:', data.message);
    }
  } catch (err: any) {
    console.warn('[EasyBuy DB] Server /api/easybuy/products unreachable, trying PocketBase SDK:', err?.message);
  }

  // 2. Direct PocketBase SDK path (used in native APK or direct PocketBase access)
  try {
    const list = await runPbRequest((client) =>
      client.collection('easybuy_products').getFullList({
        sort: '-created',
        ...(adminAll ? {} : { filter: "status = 'active'" }),
      })
    );
    const mapped = list.map(mapRawPbEasyBuyProduct);
    return {
      ok: true,
      products: adminAll ? mapped : mapped.filter((p) => p.isVisible !== false),
    };
  } catch (err: any) {
    const msg = formatPocketBaseError(err, 'Load EasyBuy Products');
    console.error('[EasyBuy DB] Failed to fetch easybuy_products from PocketBase:', err);
    return {
      ok: false,
      products: [],
      error: `DB Read Failed: ${msg}`,
    };
  }
}

export async function createEasyBuyProductInDb(payload: {
  name: string;
  category: string;
  buying_cost: number;
  selling_price: number;
  stock_quantity: number;
  description: string;
  images: string[];
  status?: string;
  is_visible?: boolean;
  star_required?: number;
}): Promise<{ ok: boolean; product?: EasyBuyProduct; id?: string; error?: string }> {
  const body = {
    name: payload.name.trim(),
    category: payload.category,
    buying_cost: Number(payload.buying_cost),
    selling_price: Number(payload.selling_price),
    stock_quantity: Number(payload.stock_quantity),
    description: payload.description.trim(),
    images: payload.images,
    main_image: payload.images[0] || '',
    status: payload.status || 'active',
    is_visible: payload.is_visible !== false,
    star_required: payload.star_required ?? 2,
  };

  // 1. Primary path: Express PocketBase endpoint (handles auto-collection creation + verified admin auth)
  try {
    const res = await fetch('/api/easybuy/products', {
      method: 'POST',
      headers: buildAdminAuthHeaders(),
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success && data?.product?.id) {
      const mapped = mapRawPbEasyBuyProduct(data.product);
      console.log('[EasyBuy DB] Created easybuy_products record ID:', mapped.id, mapped);
      window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
      return { ok: true, id: String(mapped.id), product: mapped };
    }
    const errMsg = data?.message || `HTTP ${res.status}`;
    console.error('[EasyBuy DB] Create failed:', errMsg, data);
    return {
      ok: false,
      error: errMsg.startsWith('DB Save Failed') ? errMsg : `DB Save Failed: ${errMsg}`,
    };
  } catch (serverErr: any) {
    // 2. Fallback to direct PocketBase SDK only if Express server itself is unreachable (e.g., native APK)
    try {
      const record = await runPbRequest((client) =>
        client.collection('easybuy_products').create(body)
      );
      const mapped = mapRawPbEasyBuyProduct(record);
      console.log('[EasyBuy DB] Created easybuy_products record ID (PB SDK):', mapped.id, mapped);
      window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
      return { ok: true, id: String(mapped.id), product: mapped };
    } catch (pbErr: any) {
      const msg = formatPocketBaseError(pbErr || serverErr, 'Save EasyBuy Product');
      console.error('[EasyBuy DB] Direct PocketBase create failed:', pbErr);
      return { ok: false, error: `DB Save Failed: ${msg}` };
    }
  }
}

export async function updateEasyBuyProductInDb(
  productId: string | number,
  payload: Partial<{
    name: string;
    category: string;
    buying_cost: number;
    selling_price: number;
    stock_quantity: number;
    description: string;
    images: string[];
    status: string;
    is_visible: boolean;
    star_required: number;
  }>
): Promise<{ ok: boolean; product?: EasyBuyProduct; error?: string }> {
  const idStr = String(productId);
  try {
    const res = await fetch(`/api/easybuy/products/${encodeURIComponent(idStr)}`, {
      method: 'PATCH',
      headers: buildAdminAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success && data?.product?.id) {
      const mapped = mapRawPbEasyBuyProduct(data.product);
      console.log('[EasyBuy DB] Updated easybuy_products record ID:', mapped.id);
      window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
      return { ok: true, product: mapped };
    }
    const errMsg = data?.message || `HTTP ${res.status}`;
    console.error('[EasyBuy DB] Update failed:', errMsg, data);
    return {
      ok: false,
      error: errMsg.startsWith('DB Save Failed') ? errMsg : `DB Save Failed: ${errMsg}`,
    };
  } catch (serverErr: any) {
    try {
      const record = await runPbRequest((client) =>
        client.collection('easybuy_products').update(idStr, payload)
      );
      const mapped = mapRawPbEasyBuyProduct(record);
      window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
      return { ok: true, product: mapped };
    } catch (pbErr: any) {
      const msg = formatPocketBaseError(pbErr || serverErr, 'Update EasyBuy Product');
      return { ok: false, error: `DB Save Failed: ${msg}` };
    }
  }
}

export async function deleteEasyBuyProductInDb(
  productId: string | number
): Promise<{ ok: boolean; error?: string }> {
  const idStr = String(productId);
  try {
    const res = await fetch(`/api/easybuy/products/${encodeURIComponent(idStr)}`, {
      method: 'DELETE',
      headers: buildAdminAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success) {
      console.log('[EasyBuy DB] Deleted easybuy_products record ID:', idStr);
      window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
      return { ok: true };
    }
    const errMsg = data?.message || `HTTP ${res.status}`;
    console.error('[EasyBuy DB] Delete failed:', errMsg);
    return { ok: false, error: errMsg };
  } catch (serverErr: any) {
    try {
      await runPbRequest((client) => client.collection('easybuy_products').delete(idStr));
      window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
      return { ok: true };
    } catch (pbErr: any) {
      const msg = formatPocketBaseError(pbErr || serverErr, 'Delete EasyBuy Product');
      return { ok: false, error: `DB Delete Failed: ${msg}` };
    }
  }
}

export async function fetchEasyBuySettingsFromServer(): Promise<EasyBuySettings> {
  try {
    const res = await fetch('/api/easybuy/settings', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.settings) {
        const normalized = normalizeEasyBuySettings(data.settings);
        saveEasyBuySettings(normalized);
        return normalized;
      }
    }
  } catch {
    // fallback to cached local settings
  }
  return getEasyBuySettings();
}

export async function saveEasyBuySettingsToServer(
  settings: EasyBuySettings
): Promise<{ success: boolean; settings?: EasyBuySettings; message?: string }> {
  try {
    const res = await fetch('/api/easybuy/settings', {
      method: 'PUT',
      headers: buildAdminAuthHeaders(),
      body: JSON.stringify(settings),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, message: data?.message || 'Failed to save EasyBuy settings.' };
    }
    const normalized = normalizeEasyBuySettings(data.settings || settings);
    saveEasyBuySettings(normalized);
    return { success: true, settings: normalized, message: 'EasyBuy settings saved to PocketBase!' };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error while saving settings.' };
  }
}

export async function lookupUnionMemberByUid(uid: string): Promise<LookupMemberResult> {
  const clean = String(uid || '').trim();
  if (!clean) {
    return {
      found: false,
      userId: '',
      uid: '',
      name: '',
      phone: '',
      stars: 0,
      level: 'BEGINNER',
      txCount: 0,
      totalTransactions: 0,
      totalReferrals: 0,
      eligible: false,
      message: 'Please enter a Member UID (e.g. NAZ-818899).',
    };
  }
  try {
    const res = await fetch(`/api/easybuy/lookup-member/${encodeURIComponent(clean)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.found) {
      return {
        found: false,
        userId: '',
        uid: clean.toUpperCase(),
        name: '',
        phone: '',
        stars: 0,
        level: 'BEGINNER',
        txCount: 0,
        totalTransactions: 0,
        totalReferrals: 0,
        eligible: false,
        message: data?.message || 'No user found with this UID.',
      };
    }
    const txCount = Number(data.totalTransactions ?? data.txCount ?? 0) || 0;
    const totalReferrals = Number(data.totalReferrals ?? 0) || 0;
    return {
      ...(data as LookupMemberResult),
      txCount,
      totalTransactions: txCount,
      totalReferrals,
    };
  } catch {
    return {
      found: false,
      userId: '',
      uid: clean.toUpperCase(),
      name: '',
      phone: '',
      stars: 0,
      level: 'BEGINNER',
      txCount: 0,
      totalTransactions: 0,
      totalReferrals: 0,
      eligible: false,
      message: 'Unable to look up member right now.',
    };
  }
}

export async function fetchEasyBuyUnionsFromServer(params?: {
  userId?: string;
  uid?: string;
  phone?: string;
  adminAll?: boolean;
  status?: string;
}): Promise<EasyBuyUnion[]> {
  try {
    const qs = new URLSearchParams();
    if (params?.adminAll) qs.set('all', '1');
    if (params?.status && params.status !== 'all') qs.set('status', params.status);
    if (params?.userId) qs.set('userId', params.userId);
    if (params?.uid) qs.set('uid', params.uid);
    if (params?.phone) qs.set('phone', params.phone);
    qs.set('_t', String(Date.now()));
    const res = await fetch(`/api/easybuy/unions?${qs.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: params?.adminAll ? buildAdminAuthHeaders() : { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.items)) {
        return data.items as EasyBuyUnion[];
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export async function fetchEasyBuyUnionsAdminWithMeta(): Promise<{
  ok: boolean;
  items: EasyBuyUnion[];
  error?: string;
}> {
  try {
    const res = await fetch(`/api/easybuy/unions?all=1&_t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: buildAdminAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        items: [],
        error: data?.message || `Unable to load unions (HTTP ${res.status}).`,
      };
    }
    return {
      ok: true,
      items: Array.isArray(data?.items) ? (data.items as EasyBuyUnion[]) : [],
    };
  } catch (err: any) {
    return {
      ok: false,
      items: [],
      error: err?.message || 'Network error while fetching unions.',
    };
  }
}

export async function syncRecoverEasyBuyUnionsOnServer(): Promise<{
  success: boolean;
  items?: EasyBuyUnion[];
  message?: string;
}> {
  try {
    // Check if any legacy localStorage union entries exist from older versions and include them for one-time migration
    const legacyUnions: unknown[] = [];
    try {
      for (const key of ['naznet_easybuy_unions', 'easybuy_unions', 'naznet_unions']) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) legacyUnions.push(...parsed);
      }
    } catch {
      // ignore storage errors
    }

    const res = await fetch('/api/easybuy/unions/sync-recover', {
      method: 'POST',
      headers: buildAdminAuthHeaders(),
      body: JSON.stringify({ legacyUnions }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        success: false,
        message: data?.message || 'Could not sync/recover unions.',
      };
    }
    // Clear legacy localStorage union keys after successful PocketBase sync
    try {
      localStorage.removeItem('naznet_easybuy_unions');
      localStorage.removeItem('easybuy_unions');
      localStorage.removeItem('naznet_unions');
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    return {
      success: true,
      items: Array.isArray(data?.items) ? (data.items as EasyBuyUnion[]) : [],
      message: data?.message || 'Unions synced with PocketBase.',
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error while syncing unions.',
    };
  }
}

export async function createEasyBuyUnionOnServer(payload: {
  name: string;
  creator: {
    userId: string;
    uid: string;
    name: string;
    phone: string;
    photo?: string;
    stars: number;
    level: string;
  };
  memberUids: string[];
}): Promise<{ success: boolean; union?: EasyBuyUnion; message?: string }> {
  try {
    const res = await fetch('/api/easybuy/unions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, message: data?.message || 'Could not create union.' };
    }
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    return { success: true, union: data.union, message: data.message };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error while creating union.' };
  }
}

export async function respondToUnionInviteOnServer(
  unionId: string,
  payload: {
    decision: 'approve' | 'reject';
    userId?: string;
    uid?: string;
    phone?: string;
  }
): Promise<{ success: boolean; union?: EasyBuyUnion; message?: string }> {
  try {
    const res = await fetch(`/api/easybuy/unions/${encodeURIComponent(unionId)}/respond`, {
      method: 'POST',
      headers: buildUserAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, message: data?.message || 'Failed to submit response.' };
    }
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    return { success: true, union: data.union, message: data.message };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function addMemberToUnionOnServer(
  unionId: string,
  payload: {
    creatorUserId?: string;
    creatorUid?: string;
    creatorPhone?: string;
    memberUid: string;
  }
): Promise<{ success: boolean; union?: EasyBuyUnion; message?: string }> {
  try {
    const res = await fetch(`/api/easybuy/unions/${encodeURIComponent(unionId)}/add-member`, {
      method: 'POST',
      headers: buildUserAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, message: data?.message || 'Could not add member.' };
    }
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    return { success: true, union: data.union, message: data.message };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function removePendingUnionMemberOnServer(
  unionId: string,
  memberUid: string
): Promise<{ success: boolean; union?: EasyBuyUnion; message?: string }> {
  try {
    const res = await fetch(`/api/easybuy/unions/${encodeURIComponent(unionId)}/remove-member`, {
      method: 'POST',
      headers: buildUserAuthHeaders(),
      body: JSON.stringify({ memberUid }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, message: data?.message || 'Could not remove pending member.' };
    }
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    return { success: true, union: data.union, message: data.message };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function fetchUnionLeaderDashboard(
  unionId: string
): Promise<{ ok: boolean; data?: EasyBuyLeaderDashboardResponse; status?: number; message?: string }> {
  if (!pb?.authStore?.token) {
    return { ok: false, status: 401, message: 'Sign in required.' };
  }
  try {
    const res = await fetch(
      `/api/easybuy/unions/${encodeURIComponent(unionId)}/leader-dashboard?_t=${Date.now()}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: buildUserAuthHeaders(),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        ok: false,
        status: res.status,
        message: data?.message || `Unable to load Leader Dashboard (HTTP ${res.status}).`,
      };
    }
    return { ok: true, status: res.status, data: data as EasyBuyLeaderDashboardResponse };
  } catch (err: any) {
    return { ok: false, message: err?.message || 'Network error loading Leader Dashboard.' };
  }
}

export async function adminReviewUnionOnServer(
  unionId: string,
  decision: 'approve' | 'reject',
  reason?: string
): Promise<{ success: boolean; union?: EasyBuyUnion; message?: string }> {
  try {
    const res = await fetch(`/api/easybuy/unions/${encodeURIComponent(unionId)}/admin-review`, {
      method: 'POST',
      headers: buildAdminAuthHeaders(),
      body: JSON.stringify({ decision, reason: reason || '' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, message: data?.message || 'Failed to review union.' };
    }
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    return { success: true, union: data.union, message: data.message };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

// ==================== EASYBUY APPLICATIONS & ORDERS (USER-SCOPED + ADMIN) ====================

export interface MonnifyEasyBuyAccount {
  userId: string;
  accountNumber: string;
  bankName: string;
  accountName: string;
  accountReference: string;
  status: 'active' | 'pending' | 'not_configured' | 'error';
  error?: string;
  updatedAt?: string;
}

export interface MonnifyEasyBuyLedgerEntry {
  id: string;
  userId: string;
  type: 'monnify_deposit' | 'down_payment' | 'installment_payment' | 'easybuy_refund';
  direction: 'credit' | 'debit';
  amount: number;
  balanceAfter: number;
  reference: string;
  orderId?: string;
  appId?: string;
  description: string;
  sourceBank?: string;
  createdAt: string;
}

export function sanitizeEasyBuyOrderCode(raw: any): string {
  return String(raw || '').replace(/EB-LOAN-/gi, 'EB-ORDER-');
}

export function sanitizeEasyBuyLoanList(rawOrders: any[]): EasyBuyLoan[] {
  if (!Array.isArray(rawOrders)) return [];
  return rawOrders.map((o: any) => ({
    ...o,
    id: sanitizeEasyBuyOrderCode(o?.id || o?.orderCode || ''),
    orderCode: sanitizeEasyBuyOrderCode(o?.orderCode || o?.id || ''),
    staff_code: o?.staff_code ? sanitizeEasyBuyOrderCode(o.staff_code) : undefined,
    receiptData: o?.receiptData
      ? {
          ...o.receiptData,
          orderCode: o.receiptData.orderCode
            ? sanitizeEasyBuyOrderCode(o.receiptData.orderCode)
            : o.receiptData.orderCode,
        }
      : o?.receiptData,
  }));
}

export function normalizeServerSaleCredit(raw: any): UserSaleCredit | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const totalApprovedCredit = Math.max(0, Number(raw.totalApprovedCredit ?? raw.goodsCreditCap ?? 0) || 0);
  const goodsTakenTotal = Math.max(0, Number(raw.goodsTakenTotal ?? raw.goodsTaken ?? 0) || 0);
  const totalPaid = Math.max(0, Number(raw.totalPaid ?? 0) || 0);
  const easyBuyBalance = Math.max(0, Number(raw.easyBuyBalance ?? raw.easybuyBalance ?? 0) || 0);
  const remainingGoodsPayment = Math.max(
    0,
    Number(raw.remainingGoodsPayment ?? Math.max(0, goodsTakenTotal - totalPaid)) || 0
  );
  const goodsCreditAvailable = Math.max(
    0,
    Number(
      raw.goodsCreditAvailable ?? Math.max(0, totalApprovedCredit - goodsTakenTotal + totalPaid)
    ) || 0
  );
  const orders = sanitizeEasyBuyLoanList(Array.isArray(raw.orders) ? raw.orders : []);
  return {
    totalApprovedCredit,
    goodsTakenTotal,
    totalPaid,
    easyBuyBalance,
    remainingGoodsPayment,
    goodsCreditAvailable,
    pendingReservedTotal: Math.max(0, Number(raw.pendingReservedTotal ?? 0) || 0),
    stars: Math.max(1, Math.min(5, Math.floor(Number(raw.stars ?? 1) || 1))),
    starLevel: raw.starLevel ? String(raw.starLevel).trim() : undefined,
    balanceVersion: Number(raw.balanceVersion || 0) || Date.now(),
    eligible: Boolean(raw.eligible),
    activeOrdersCount: Math.max(0, Number(raw.activeOrdersCount ?? 0) || 0),
    pendingAppsCount: Math.max(0, Number(raw.pendingAppsCount ?? 0) || 0),
    totalPaidWeeks: Math.max(0, Number(raw.totalPaidWeeks ?? 0) || 0),
    totalWeeks: Math.max(0, Number(raw.totalWeeks ?? 0) || 0),
    orders,
  };
}

let latestSaleCreditVersion = 0;

function broadcastSaleCreditUpdate(saleCredit?: UserSaleCredit) {
  if (typeof window === 'undefined' || !saleCredit) return;
  const incomingVersion = Number(saleCredit.balanceVersion || 0) || Date.now();
  if (incomingVersion < latestSaleCreditVersion) {
    return; // Discard stale out-of-order server response
  }
  latestSaleCreditVersion = incomingVersion;
  window.dispatchEvent(new CustomEvent('naznet_sale_credit_updated', { detail: { saleCredit } }));
}

export interface EasyBuyWalletSnapshot {
  success: boolean;
  walletName: string;
  paymentProvider: 'Monnify';
  monnifyConfigured: boolean;
  easybuyBalance: number;
  goodsCreditCap: number;
  goodsCreditAvailable: number;
  goodsTaken: number;
  remainingGoodsPayment: number;
  stars: number;
  starLevel?: string;
  balanceVersion?: number;
  updatedAt?: string;
  eligible: boolean;
  activeOrdersCount: number;
  pendingAppsCount: number;
  saleCredit?: UserSaleCredit;
  monnifyAccount: MonnifyEasyBuyAccount | null;
  recentLedger: MonnifyEasyBuyLedgerEntry[];
  message?: string;
}

export async function fetchMyEasyBuyWalletSnapshot(): Promise<EasyBuyWalletSnapshot | null> {
  if (!pb?.authStore?.token) return null;
  try {
    const res = await fetch(`/api/easybuy/wallet/me?_t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: buildUserAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) return null;
    const saleCredit = normalizeServerSaleCredit(data.saleCredit || data);
    if (saleCredit) broadcastSaleCreditUpdate(saleCredit);
    return {
      success: true,
      walletName: String(data.walletName || 'EasyBuy Balance'),
      paymentProvider: 'Monnify',
      monnifyConfigured: Boolean(data.monnifyConfigured),
      easybuyBalance: saleCredit?.easyBuyBalance ?? (Number(data.easybuyBalance ?? 0) || 0),
      goodsCreditCap: saleCredit?.totalApprovedCredit ?? (Number(data.goodsCreditCap ?? 0) || 0),
      goodsCreditAvailable:
        saleCredit?.goodsCreditAvailable ?? (Number(data.goodsCreditAvailable ?? 0) || 0),
      goodsTaken: saleCredit?.goodsTakenTotal ?? (Number(data.goodsTaken ?? 0) || 0),
      remainingGoodsPayment:
        saleCredit?.remainingGoodsPayment ?? (Number(data.remainingGoodsPayment ?? 0) || 0),
      stars: saleCredit?.stars ?? (Number(data.stars ?? 1) || 1),
      starLevel: saleCredit?.starLevel ?? (data.starLevel ? String(data.starLevel) : undefined),
      balanceVersion: saleCredit?.balanceVersion ?? (Number(data.balanceVersion || 0) || Date.now()),
      updatedAt: data.updatedAt ? String(data.updatedAt) : undefined,
      eligible: saleCredit?.eligible ?? Boolean(data.eligible),
      activeOrdersCount: saleCredit?.activeOrdersCount ?? (Number(data.activeOrdersCount ?? 0) || 0),
      pendingAppsCount: saleCredit?.pendingAppsCount ?? (Number(data.pendingAppsCount ?? 0) || 0),
      saleCredit,
      monnifyAccount: (data.monnifyAccount || null) as MonnifyEasyBuyAccount | null,
      recentLedger: Array.isArray(data.recentLedger)
        ? (data.recentLedger as MonnifyEasyBuyLedgerEntry[])
        : [],
    };
  } catch {
    return null;
  }
}

export async function provisionMonnifyEasyBuyAccount(): Promise<{
  success: boolean;
  monnifyConfigured?: boolean;
  monnifyAccount?: MonnifyEasyBuyAccount | null;
  message?: string;
}> {
  if (!pb?.authStore?.token) {
    return { success: false, message: 'Sign in required.' };
  }
  try {
    const res = await fetch('/api/easybuy/wallet/provision', {
      method: 'POST',
      headers: buildUserAuthHeaders(),
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        monnifyConfigured: Boolean(data?.monnifyConfigured),
        monnifyAccount: (data?.monnifyAccount || null) as MonnifyEasyBuyAccount | null,
        message: data?.message || 'Unable to generate Monnify Reserved Account.',
      };
    }
    return {
      success: true,
      monnifyConfigured: true,
      monnifyAccount: (data?.monnifyAccount || null) as MonnifyEasyBuyAccount | null,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function verifyMonnifyEasyBuyTransfer(): Promise<{
  success: boolean;
  creditedCount?: number;
  totalNewCredit?: number;
  easybuyBalance?: number;
  goodsCreditCap?: number;
  goodsCreditAvailable?: number;
  goodsTaken?: number;
  remainingGoodsPayment?: number;
  saleCredit?: UserSaleCredit;
  message?: string;
}> {
  if (!pb?.authStore?.token) {
    return { success: false, message: 'Sign in required.' };
  }
  try {
    const res = await fetch('/api/easybuy/wallet/verify-transfer', {
      method: 'POST',
      headers: buildUserAuthHeaders(),
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        message: data?.message || 'Could not verify Monnify Bank Transfer right now.',
      };
    }
    const saleCredit = normalizeServerSaleCredit(data.saleCredit || data);
    if (saleCredit) broadcastSaleCreditUpdate(saleCredit);
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    return {
      success: true,
      creditedCount: Number(data.creditedCount ?? 0),
      totalNewCredit: Number(data.totalNewCredit ?? 0),
      easybuyBalance:
        saleCredit?.easyBuyBalance ??
        (typeof data.easybuyBalance === 'number' ? data.easybuyBalance : undefined),
      goodsCreditCap:
        saleCredit?.totalApprovedCredit ??
        (typeof data.goodsCreditCap === 'number' ? data.goodsCreditCap : undefined),
      goodsCreditAvailable:
        saleCredit?.goodsCreditAvailable ??
        (typeof data.goodsCreditAvailable === 'number' ? data.goodsCreditAvailable : undefined),
      goodsTaken:
        saleCredit?.goodsTakenTotal ??
        (typeof data.goodsTaken === 'number' ? data.goodsTaken : undefined),
      remainingGoodsPayment:
        saleCredit?.remainingGoodsPayment ??
        (typeof data.remainingGoodsPayment === 'number' ? data.remainingGoodsPayment : undefined),
      saleCredit,
      message: data.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error verifying Monnify transfer.' };
  }
}

export async function fetchMyEasyBuyOrdersFromServer(): Promise<{
  ok: boolean;
  applications: EasyBuyApplication[];
  orders: EasyBuyLoan[];
  easybuyBalance?: number;
  saleCredit?: UserSaleCredit;
  monnifyAccount?: MonnifyEasyBuyAccount | null;
  error?: string;
}> {
  if (!pb?.authStore?.token) {
    return { ok: false, applications: [], orders: [], error: 'Sign in required.' };
  }
  try {
    const res = await fetch(`/api/easybuy/orders?_t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: buildUserAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        applications: [],
        orders: [],
        error: data?.message || `Could not load orders (HTTP ${res.status}).`,
      };
    }
    const saleCredit = normalizeServerSaleCredit(data.saleCredit);
    if (saleCredit) broadcastSaleCreditUpdate(saleCredit);
    return {
      ok: true,
      applications: Array.isArray(data?.applications) ? (data.applications as EasyBuyApplication[]) : [],
      orders: sanitizeEasyBuyLoanList(Array.isArray(data?.orders) ? data.orders : []),
      easybuyBalance:
        saleCredit?.easyBuyBalance ??
        (typeof data?.easybuyBalance === 'number' ? data.easybuyBalance : undefined),
      saleCredit,
      monnifyAccount: (data?.monnifyAccount || null) as MonnifyEasyBuyAccount | null,
    };
  } catch (err: any) {
    return {
      ok: false,
      applications: [],
      orders: [],
      error: err?.message || 'Network error while loading your EasyBuy orders.',
    };
  }
}

export async function fetchAdminEasyBuyOrdersFromServer(): Promise<{
  ok: boolean;
  applications: EasyBuyApplication[];
  orders: EasyBuyLoan[];
  error?: string;
}> {
  try {
    const res = await fetch(`/api/easybuy/orders?all=1&_t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: buildAdminAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        applications: [],
        orders: [],
        error: data?.message || `Unable to load EasyBuy records (HTTP ${res.status}).`,
      };
    }
    return {
      ok: true,
      applications: Array.isArray(data?.applications) ? (data.applications as EasyBuyApplication[]) : [],
      orders: Array.isArray(data?.orders) ? (data.orders as EasyBuyLoan[]) : [],
    };
  } catch (err: any) {
    return {
      ok: false,
      applications: [],
      orders: [],
      error: err?.message || 'Network error loading EasyBuy records.',
    };
  }
}

export interface VerifiedEasyBuyStaffResult {
  found: boolean;
  staff?: {
    id: string;
    staffCode: string;
    personalCode: string;
    name: string;
    role: string;
    roleTitle: string;
    phone: string;
    branch: string;
  };
  message?: string;
}

export async function verifyEasyBuyStaffCode(
  code: string
): Promise<VerifiedEasyBuyStaffResult> {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) {
    return {
      found: false,
      message: 'You must enter the Staff Code of the staff handling you.',
    };
  }
  try {
    const res = await fetch(`/api/easybuy/staff/verify-code/${encodeURIComponent(clean)}`, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.found || !data?.staff) {
      return {
        found: false,
        message:
          data?.message ||
          'Invalid Staff Code. Please ask your handling staff for their Staff Code.',
      };
    }
    return {
      found: true,
      staff: data.staff,
    };
  } catch {
    return {
      found: false,
      message: 'Could not verify Staff Code right now. Please try again.',
    };
  }
}

export async function submitEasyBuyApplicationOnServer(payload: {
  productId: string | number;
  productName: string;
  productImage: string;
  sellPrice: number;
  weeksDuration: number;
  customerName: string;
  customerPhone: string;
  nin: string;
  homeAddress: string;
  occupation?: string;
  guarantorName: string;
  guarantorPhone: string;
  guarantorRelationship?: string;
  loanType?: 'personal' | 'union';
  unionId?: string;
  unionName?: string;
  items?: EasyBuyCartItem[];
  staff_code: string;
  staff_name?: string;
  staff_id?: string;
  staff_role?: string;
  staff_phone?: string;
  face_photo_url: string;
}): Promise<{
  success: boolean;
  code?: string;
  required?: number;
  currentBalance?: number;
  application?: EasyBuyApplication;
  easybuyBalance?: number;
  message?: string;
}> {
  try {
    const res = await fetch('/api/easybuy/applications', {
      method: 'POST',
      headers: buildUserAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        code: data?.code,
        required: typeof data?.required === 'number' ? data.required : undefined,
        currentBalance: typeof data?.currentBalance === 'number' ? data.currentBalance : undefined,
        message: data?.message || 'Could not submit EasyBuy application.',
      };
    }
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    return {
      success: true,
      application: data.application as EasyBuyApplication,
      easybuyBalance:
        typeof data?.easybuyBalance === 'number' ? data.easybuyBalance : undefined,
      message: data.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error submitting application.' };
  }
}

export async function adminReviewEasyBuyApplicationOnServer(
  appId: string,
  decision: 'approve' | 'reject',
  reason?: string
): Promise<{
  success: boolean;
  code?: string;
  required?: number;
  currentBalance?: number;
  userName?: string;
  appId?: string;
  deductedAmount?: number;
  newUserBalance?: number;
  application?: EasyBuyApplication;
  order?: EasyBuyLoan;
  receiptData?: EasyBuyReceiptData;
  refundedAmount?: number;
  message?: string;
}> {
  try {
    const res = await fetch(`/api/easybuy/applications/${encodeURIComponent(appId)}/admin-review`, {
      method: 'POST',
      headers: buildAdminAuthHeaders(),
      body: JSON.stringify({ decision, reason: reason || '' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        code: data?.code,
        required: typeof data?.required === 'number' ? data.required : undefined,
        currentBalance: typeof data?.currentBalance === 'number' ? data.currentBalance : undefined,
        userName: typeof data?.userName === 'string' ? data.userName : undefined,
        appId: typeof data?.appId === 'string' ? data.appId : appId,
        message: data?.message || 'Failed to review EasyBuy application.',
      };
    }
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    return {
      success: true,
      application: data.application as EasyBuyApplication,
      order: data.order as EasyBuyLoan | undefined,
      receiptData: (data.receiptData || data.order?.receiptData || data.application?.receiptData) as
        | EasyBuyReceiptData
        | undefined,
      deductedAmount: typeof data?.deductedAmount === 'number' ? data.deductedAmount : 0,
      newUserBalance: typeof data?.newUserBalance === 'number' ? data.newUserBalance : undefined,
      refundedAmount: typeof data?.refundedAmount === 'number' ? data.refundedAmount : 0,
      message: data.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function notifyEasyBuyUserToFundWallet(
  appId: string
): Promise<{ success: boolean; message?: string }> {
  try {
    const res = await fetch(`/api/easybuy/applications/${encodeURIComponent(appId)}/notify-fund`, {
      method: 'POST',
      headers: buildAdminAuthHeaders(),
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { success: false, message: data?.message || 'Failed to send notification.' };
    }
    return { success: true, message: data?.message || 'Notification sent to user.' };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function runEasyBuyAutoDeductOnServer(): Promise<{
  success: boolean;
  skipped?: boolean;
  checked?: number;
  succeeded?: number;
  failed?: number;
  message?: string;
}> {
  try {
    const res = await fetch('/api/easybuy/auto-deduct/run', {
      method: 'POST',
      headers: buildAdminAuthHeaders(),
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { success: false, message: data?.message || 'Could not run auto-deduct.' };
    }
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    return {
      success: true,
      skipped: Boolean(data?.skipped),
      checked: Number(data?.checked ?? 0),
      succeeded: Number(data?.succeeded ?? 0),
      failed: Number(data?.failed ?? 0),
      message: data?.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export async function payEasyBuyOrderOnServer(
  orderId: string,
  mode: 'weekly' | 'full'
): Promise<{
  success: boolean;
  code?: string;
  paymentMethod?: string;
  required?: number;
  currentBalance?: number;
  monnifyAccount?: MonnifyEasyBuyAccount | null;
  order?: EasyBuyLoan;
  paidAmount?: number;
  newEasyBuyBalance?: number;
  completed?: boolean;
  saleCredit?: UserSaleCredit;
  message?: string;
}> {
  try {
    const res = await fetch(`/api/easybuy/orders/${encodeURIComponent(orderId)}/pay`, {
      method: 'POST',
      headers: buildUserAuthHeaders(),
      body: JSON.stringify({ mode }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        code: data?.code,
        paymentMethod: typeof data?.paymentMethod === 'string' ? data.paymentMethod : undefined,
        required: typeof data?.required === 'number' ? data.required : undefined,
        currentBalance: typeof data?.currentBalance === 'number' ? data.currentBalance : undefined,
        monnifyAccount: (data?.monnifyAccount || null) as MonnifyEasyBuyAccount | null,
        message: data?.message || 'Payment failed.',
      };
    }
    const saleCredit = normalizeServerSaleCredit(data.saleCredit);
    if (saleCredit) broadcastSaleCreditUpdate(saleCredit);
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    return {
      success: true,
      order: sanitizeEasyBuyLoanList([data.order])[0],
      paidAmount: typeof data?.paidAmount === 'number' ? data.paidAmount : undefined,
      newEasyBuyBalance:
        typeof data?.newEasyBuyBalance === 'number' ? data.newEasyBuyBalance : undefined,
      completed: Boolean(data?.completed),
      saleCredit,
      message: data.message,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error while paying.' };
  }
}

export async function adminEasyBuyOrderActionOnServer(
  orderId: string,
  action: 'toggle_overdue' | 'record_payment'
): Promise<{ success: boolean; order?: EasyBuyLoan; message?: string }> {
  try {
    const res = await fetch(`/api/easybuy/orders/${encodeURIComponent(orderId)}/admin-action`, {
      method: 'POST',
      headers: buildAdminAuthHeaders(),
      body: JSON.stringify({ action }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { success: false, message: data?.message || 'Action failed.' };
    }
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    return { success: true, order: data.order as EasyBuyLoan, message: data.message };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}
