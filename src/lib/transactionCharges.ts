import { runPbRequest, pbDb } from './pocketbaseClient';
import { buildStaffAuthHeaders } from './staffManagement';

export interface SellerFeeTier {
  id: string;
  min: number;
  max: number;
  fee: number;
}

export interface TransactionChargeSettings {
  buyerFee: number;
  sellerTiers: SellerFeeTier[];
  updatedAt?: string;
}

export interface SellerFeeCalculationResult {
  subtotal: number;
  sellerFee: number;
  netSellerReceives: number;
  matchedTier: SellerFeeTier | null;
}

export interface TransactionChargeEarningRow {
  id: string;
  orderRef: string;
  shopName: string;
  customerName: string;
  subtotal: number;
  buyerFee: number;
  sellerFee: number;
  naznetEarnings: number;
  status: string;
  createdAt: string;
}

export const DEFAULT_BUYER_FEE = 50;

export const DEFAULT_SELLER_FEE_TIERS: SellerFeeTier[] = [
  { id: 'tier_1', min: 1000, max: 20000, fee: 100 },
  { id: 'tier_2', min: 20001, max: 50000, fee: 150 },
  { id: 'tier_3', min: 50001, max: 150000, fee: 200 },
  { id: 'tier_4', min: 150001, max: 300000, fee: 250 },
  { id: 'tier_5', min: 300001, max: 500000, fee: 300 },
  { id: 'tier_6', min: 500001, max: 1000000, fee: 400 },
];

export const TRANSACTION_CHARGES_STORAGE_KEY = 'naznet_transaction_charges_v1';
export const TRANSACTION_CHARGES_UPDATED_EVENT = 'naznet_transaction_charges_updated';

function sanitizeNonNegInt(val: unknown, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.round(n);
}

export function cloneDefaultTransactionChargeSettings(): TransactionChargeSettings {
  return {
    buyerFee: DEFAULT_BUYER_FEE,
    sellerTiers: DEFAULT_SELLER_FEE_TIERS.map((t) => ({ ...t })),
  };
}

export function normalizeSellerFeeTiers(raw: unknown): SellerFeeTier[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_SELLER_FEE_TIERS.map((t) => ({ ...t }));
  }

  const normalized: SellerFeeTier[] = [];
  raw.forEach((item: any, idx: number) => {
    if (!item || typeof item !== 'object') return;
    const min = sanitizeNonNegInt(item.min ?? item.minAmount ?? item.from, 0);
    const maxRaw = sanitizeNonNegInt(item.max ?? item.maxAmount ?? item.to, min);
    const max = Math.max(min, maxRaw);
    const fee = sanitizeNonNegInt(item.fee ?? item.charge ?? item.amount, 0);
    normalized.push({
      id: String(item.id || `tier_${idx + 1}`),
      min,
      max,
      fee,
    });
  });

  if (normalized.length === 0) {
    return DEFAULT_SELLER_FEE_TIERS.map((t) => ({ ...t }));
  }

  return normalized.sort((a, b) => a.min - b.min || a.max - b.max);
}

export function normalizeTransactionChargeSettings(raw?: any): TransactionChargeSettings {
  if (!raw || typeof raw !== 'object') {
    return cloneDefaultTransactionChargeSettings();
  }

  const buyerFee = sanitizeNonNegInt(
    raw.buyerFee ?? raw.buyer_fee,
    DEFAULT_BUYER_FEE
  );
  const sellerTiers = normalizeSellerFeeTiers(
    raw.sellerTiers ?? raw.seller_tiers ?? raw.tiers
  );

  return {
    buyerFee,
    sellerTiers,
    updatedAt: raw.updatedAt || raw.updated_at || raw.updated || undefined,
  };
}

export function getCachedTransactionChargeSettings(): TransactionChargeSettings {
  if (typeof window === 'undefined') return cloneDefaultTransactionChargeSettings();
  try {
    const raw = localStorage.getItem(TRANSACTION_CHARGES_STORAGE_KEY);
    if (!raw) return cloneDefaultTransactionChargeSettings();
    return normalizeTransactionChargeSettings(JSON.parse(raw));
  } catch {
    return cloneDefaultTransactionChargeSettings();
  }
}

export function cacheTransactionChargeSettings(settings: TransactionChargeSettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(TRANSACTION_CHARGES_STORAGE_KEY, JSON.stringify(settings));
    window.dispatchEvent(
      new CustomEvent(TRANSACTION_CHARGES_UPDATED_EVENT, { detail: settings })
    );
  } catch {
    // ignore storage errors
  }
}

/**
 * Get the configured Buyer Fee ("Per Invoice / Per Cart", default ₦50).
 */
export function getBuyerTransactionFee(
  settings?: TransactionChargeSettings | null
): number {
  const cfg = settings || getCachedTransactionChargeSettings();
  return sanitizeNonNegInt(cfg?.buyerFee, DEFAULT_BUYER_FEE);
}

/**
 * Calculate Seller Transaction Charge strictly from Product Subtotal
 * (WITHOUT Delivery Fee and WITHOUT Buyer Fee).
 * Deducted ONLY when Seller enters Escrow Code and clicks Claim Funds.
 */
export function calculateSellerFee(
  productSubtotal: number,
  settings?: TransactionChargeSettings | null
): SellerFeeCalculationResult {
  const cleanSubtotal = Math.max(0, Number(productSubtotal) || 0);
  if (cleanSubtotal <= 0) {
    return {
      subtotal: 0,
      sellerFee: 0,
      netSellerReceives: 0,
      matchedTier: null,
    };
  }

  const cfg = settings || getCachedTransactionChargeSettings();
  const tiers = normalizeSellerFeeTiers(cfg.sellerTiers);

  let matchedTier: SellerFeeTier | null = null;
  for (const tier of tiers) {
    if (cleanSubtotal >= tier.min && cleanSubtotal <= tier.max) {
      matchedTier = tier;
      break;
    }
  }

  // If subtotal exceeds the top configured tier max (e.g. > ₦1,000,000), apply the highest tier fee
  if (!matchedTier && tiers.length > 0) {
    const highestTier = tiers[tiers.length - 1];
    if (cleanSubtotal > highestTier.max) {
      matchedTier = highestTier;
    }
  }

  // Clamp fee so seller payout can never go negative
  const rawFee = matchedTier ? Math.max(0, Math.round(matchedTier.fee)) : 0;
  const sellerFee = Math.min(rawFee, Math.floor(cleanSubtotal));
  const netSellerReceives = Math.max(0, Number((cleanSubtotal - sellerFee).toFixed(2)));

  return {
    subtotal: cleanSubtotal,
    sellerFee,
    netSellerReceives,
    matchedTier,
  };
}

/**
 * Resolve Buyer Fee stored on an order or invoice record (checks top-level + items[0] metadata).
 */
export function resolveRecordBuyerFee(record: any): number {
  if (!record || typeof record !== 'object') return 0;
  const firstIt = Array.isArray(record.items) && record.items.length > 0 ? record.items[0] : null;
  const raw =
    record.buyerFee ??
    record.buyer_fee ??
    firstIt?.buyerFee ??
    firstIt?.buyer_fee ??
    0;
  return sanitizeNonNegInt(raw, 0);
}

/**
 * Resolve Seller Fee stored on an order or invoice record (checks top-level + items[0] metadata).
 */
export function resolveRecordSellerFee(record: any): number {
  if (!record || typeof record !== 'object') return 0;
  const firstIt = Array.isArray(record.items) && record.items.length > 0 ? record.items[0] : null;
  const raw =
    record.sellerFee ??
    record.seller_fee ??
    firstIt?.sellerFee ??
    firstIt?.seller_fee ??
    0;
  return sanitizeNonNegInt(raw, 0);
}

/**
 * Resolve total Naznet Transaction Charges Earnings (buyerFee + sellerFee) on a record.
 */
export function resolveRecordNaznetTransactionEarnings(record: any): number {
  if (!record || typeof record !== 'object') return 0;
  const firstIt = Array.isArray(record.items) && record.items.length > 0 ? record.items[0] : null;
  const explicit =
    record.naznetEarnings ??
    record.naznet_earnings ??
    firstIt?.naznetEarnings ??
    firstIt?.naznet_earnings;
  const buyerFee = resolveRecordBuyerFee(record);
  const sellerFee = resolveRecordSellerFee(record);
  if (explicit !== undefined && explicit !== null && Number(explicit) > 0) {
    return Math.max(sanitizeNonNegInt(explicit, 0), buyerFee + sellerFee);
  }
  return buyerFee + sellerFee;
}

/**
 * Fetch live Transaction Charge Settings from backend API (backed by PocketBase)
 * with PocketBase direct fallback and local cache fallback.
 */
export async function fetchTransactionChargeSettings(): Promise<{
  settings: TransactionChargeSettings;
  loadedFromServer: boolean;
}> {
  try {
    const res = await fetch('/api/transaction-charges/settings', {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.settings) {
        const normalized = normalizeTransactionChargeSettings(data.settings);
        cacheTransactionChargeSettings(normalized);
        return { settings: normalized, loadedFromServer: true };
      }
    }
  } catch {
    // fallback below
  }

  try {
    const list: any[] = await runPbRequest((client) =>
      client.collection('transaction_charge_settings').getFullList({ sort: '-updated' })
    );
    if (Array.isArray(list) && list.length > 0) {
      const normalized = normalizeTransactionChargeSettings(list[0]);
      cacheTransactionChargeSettings(normalized);
      return { settings: normalized, loadedFromServer: true };
    }
  } catch {
    // fallback to local cache
  }

  return {
    settings: getCachedTransactionChargeSettings(),
    loadedFromServer: false,
  };
}

/**
 * Save Admin Transaction Charges Settings to server + PocketBase and immediately broadcast live update.
 */
export async function saveTransactionChargeSettings(
  input: TransactionChargeSettings
): Promise<{
  success: boolean;
  settings: TransactionChargeSettings;
  savedToServer: boolean;
  error?: string;
}> {
  const normalized = normalizeTransactionChargeSettings(input);

  // Validate tiers before submitting
  for (const t of normalized.sellerTiers) {
    if (t.max < t.min) {
      return {
        success: false,
        settings: normalized,
        savedToServer: false,
        error: `Invalid tier range: Max (₦${t.max.toLocaleString('en-NG')}) cannot be less than Min (₦${t.min.toLocaleString('en-NG')}).`,
      };
    }
  }

  try {
    const res = await fetch('/api/transaction-charges/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...buildStaffAuthHeaders(),
      },
      body: JSON.stringify({
        buyerFee: normalized.buyerFee,
        sellerTiers: normalized.sellerTiers,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        success: false,
        settings: normalized,
        savedToServer: false,
        error: data?.message || 'Could not save Transaction Charges Settings.',
      };
    }

    const saved = normalizeTransactionChargeSettings(data?.settings || normalized);
    cacheTransactionChargeSettings(saved);
    return {
      success: true,
      settings: saved,
      savedToServer: true,
    };
  } catch (err: any) {
    return {
      success: false,
      settings: normalized,
      savedToServer: false,
      error: err?.message || 'Network error saving Transaction Charges Settings.',
    };
  }
}

/**
 * Fetch live Buyer & Seller Transaction Charges Earnings from PocketBase `orders`.
 */
export async function fetchTransactionChargeEarnings(): Promise<{
  rows: TransactionChargeEarningRow[];
  totalBuyerFees: number;
  totalSellerFees: number;
  totalNaznetChargeEarnings: number;
}> {
  try {
    const { data } = await pbDb
      .from('orders')
      .select('*')
      .order('created_at', { ascending: false })
      .range(0, 199);

    const list = Array.isArray(data) ? data : [];
    const rows: TransactionChargeEarningRow[] = [];
    let totalBuyerFees = 0;
    let totalSellerFees = 0;

    for (const o of list) {
      const statusLower = String(o?.status || '').toLowerCase();
      if (statusLower.includes('cancel') || statusLower === 'refunded') continue;

      const buyerFee = resolveRecordBuyerFee(o);
      const sellerFee = resolveRecordSellerFee(o);
      const naznetEarnings = Math.max(
        resolveRecordNaznetTransactionEarnings(o),
        buyerFee + sellerFee
      );

      if (buyerFee <= 0 && sellerFee <= 0 && naznetEarnings <= 0) continue;

      totalBuyerFees += buyerFee;
      totalSellerFees += sellerFee;

      rows.push({
        id: String(o.id || ''),
        orderRef: String(o.invoice_number || o.order_number || `#${String(o.id || '').slice(0, 8)}`),
        shopName: String(o.store_name || 'Naznet Shop'),
        customerName: String(o.customer_name || o.buyer_name || 'Customer'),
        subtotal: sanitizeNonNegInt(o.items_subtotal ?? o.shop_earnings ?? o.subtotal, 0),
        buyerFee,
        sellerFee,
        naznetEarnings,
        status: String(o.status || 'pending'),
        createdAt: String(o.created_at || o.created || new Date().toISOString()),
      });
    }

    return {
      rows,
      totalBuyerFees,
      totalSellerFees,
      totalNaznetChargeEarnings: totalBuyerFees + totalSellerFees,
    };
  } catch {
    return {
      rows: [],
      totalBuyerFees: 0,
      totalSellerFees: 0,
      totalNaznetChargeEarnings: 0,
    };
  }
}
