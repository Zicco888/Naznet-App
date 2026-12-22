import { pbDb as supabase } from './pocketbaseClient';
import {
  extractMissingColumnName,
  saveProductMetaSupplement,
} from './nigeriaDirectory';
import { invalidateCachePrefix } from './imageOptimization';
import { isServiceCategory } from '../data/productCategories';

export interface StockHistoryEntry {
  id: string;
  product_id: string;
  shop_id?: string;
  old_stock: number;
  added_qty: number;
  new_stock: number;
  cost_price?: number | null;
  note?: string | null;
  created_at: string;
}

export interface SaleStockLineItem {
  productId?: string | number | null;
  product_id?: string | number | null;
  name?: string | null;
  product_name?: string | null;
  qty?: number | null;
  quantity?: number | null;
}

export interface ProductStockMetrics {
  /** Total physical stock stored in DB (`products.stock`) */
  stock: number;
  /** Stock currently locked by pending / paid escrow orders not yet completed (`products.reserved_stock`) */
  reservedStock: number;
  /** Calculated live buyable stock (`max(0, stock - reservedStock)`). Never stored manually. */
  availableStock: number;
  /** True when the live DB row includes the `reserved_stock` column */
  hasDbReservedColumn: boolean;
}

export interface StockReservationItemResult {
  productId: string;
  productName: string;
  qtyReserved: number;
  physicalStock: number;
  oldReserved: number;
  newReserved: number;
  availableStock: number;
  dbBacked: boolean;
}

export interface ReserveStockResult {
  success: boolean;
  alreadyReserved?: boolean;
  reservedItems: StockReservationItemResult[];
  missingReservedColumn?: boolean;
  skippedReason?: string;
}

export interface StockDeductionItemResult {
  productId: string;
  productName: string;
  qtySold: number;
  oldStock: number;
  newStock: number;
  newReserved: number;
  availableStock: number;
  outOfStock: boolean;
}

export interface DeductStockSaleResult {
  success: boolean;
  alreadyDeducted?: boolean;
  deductedItems: StockDeductionItemResult[];
  skippedReason?: string;
}

export interface ReleaseReservationResult {
  success: boolean;
  alreadyReleased?: boolean;
  releasedCount: number;
  restoredCount?: number;
}

export const RESERVED_STOCK_MIGRATION_SQL = `
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS reserved_stock INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS out_of_stock BOOLEAN DEFAULT false;
UPDATE public.products SET reserved_stock = 0 WHERE reserved_stock IS NULL;
NOTIFY pgrst, 'reload schema';
`.trim();

export const STOCK_HISTORY_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS public.product_stock_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL,
  shop_id UUID,
  old_stock INTEGER NOT NULL DEFAULT 0,
  added_qty INTEGER NOT NULL DEFAULT 0,
  new_stock INTEGER NOT NULL DEFAULT 0,
  cost_price NUMERIC,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_product_stock_history_product_id ON public.product_stock_history(product_id, created_at DESC);
ALTER TABLE public.product_stock_history ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'product_stock_history' AND policyname = 'allow_all_stock_history'
  ) THEN
    CREATE POLICY allow_all_stock_history ON public.product_stock_history FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;
${RESERVED_STOCK_MIGRATION_SQL}
`.trim();

const LOCAL_STOCK_HISTORY_KEY = 'naznet_stock_history_v1';
const LOCAL_DEDUCTED_REFS_KEY = 'naznet_stock_deducted_refs_v1';
const LOCAL_RESERVATIONS_KEY = 'naznet_stock_reservations_v1';
const LOCAL_RELEASED_REFS_KEY = 'naznet_stock_released_refs_v1';

interface LocalReservationRecord {
  refKey: string;
  altKeys: string[];
  dbBacked: boolean;
  items: Array<{ productId: string; qty: number }>;
  createdAt: string;
}

let stockHistoryTableMissing = false;
let reservedStockColumnMissingInDb = false;
const inFlightDeductionRefs = new Set<string>();
const inFlightReserveRefs = new Set<string>();
const inFlightReleaseRefs = new Set<string>();

export function isReservedStockColumnMissingInDb(): boolean {
  return reservedStockColumnMissingInDb;
}

function readLocalStockHistory(): StockHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_STOCK_HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalStockHistoryEntry(entry: StockHistoryEntry): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = readLocalStockHistory();
    const deduped = [entry, ...existing.filter((e) => e.id !== entry.id)].slice(0, 300);
    localStorage.setItem(LOCAL_STOCK_HISTORY_KEY, JSON.stringify(deduped));
  } catch {
    // ignore storage quota errors
  }
}

function normalizeRefKey(ref: string): string {
  return String(ref || '')
    .trim()
    .toUpperCase()
    .replace(/^#/, '');
}

function collectNormalizedRefKeys(reference: string, altReferences?: Array<string | null | undefined>): string[] {
  const keys = new Set<string>();
  const add = (r?: string | null) => {
    const norm = normalizeRefKey(r || '');
    if (!norm) return;
    keys.add(norm);
    // Link ORD-NW-12345 <-> INV-ORD-NW-12345 automatically so checkout + linked invoice share one reservation
    if (norm.startsWith('INV-ORD-')) {
      keys.add(norm.slice(4));
    } else if (norm.startsWith('ORD-')) {
      keys.add(`INV-${norm}`);
    }
  };
  add(reference);
  (altReferences || []).forEach(add);
  return Array.from(keys);
}

function readDeductedRefsMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LOCAL_DEDUCTED_REFS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function markRefsAsDeductedLocally(refKeys: string[], isoTime: string): void {
  if (typeof window === 'undefined' || refKeys.length === 0) return;
  try {
    const map = readDeductedRefsMap();
    refKeys.forEach((k) => {
      if (k) map[k] = isoTime;
    });
    const entries = Object.entries(map).slice(-400);
    localStorage.setItem(LOCAL_DEDUCTED_REFS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage quota errors
  }
}

function unmarkRefsAsDeductedLocally(refKeys: string[]): void {
  if (typeof window === 'undefined' || refKeys.length === 0) return;
  try {
    const map = readDeductedRefsMap();
    let changed = false;
    refKeys.forEach((k) => {
      if (Object.prototype.hasOwnProperty.call(map, k)) {
        delete map[k];
        changed = true;
      }
    });
    if (changed) {
      localStorage.setItem(LOCAL_DEDUCTED_REFS_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore
  }
}

function readReleasedRefsMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LOCAL_RELEASED_REFS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function markRefsAsReleasedLocally(refKeys: string[], isoTime: string): void {
  if (typeof window === 'undefined' || refKeys.length === 0) return;
  try {
    const map = readReleasedRefsMap();
    refKeys.forEach((k) => {
      if (k) map[k] = isoTime;
    });
    const entries = Object.entries(map).slice(-400);
    localStorage.setItem(LOCAL_RELEASED_REFS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore
  }
}

function readLocalReservations(): LocalReservationRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_RESERVATIONS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalReservations(records: LocalReservationRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_RESERVATIONS_KEY, JSON.stringify(records.slice(-400)));
  } catch {
    // ignore
  }
}

function findMatchingLocalReservation(refKeys: string[]): LocalReservationRecord | null {
  if (refKeys.length === 0) return null;
  const keySet = new Set(refKeys);
  const all = readLocalReservations();
  return (
    all.find(
      (rec) =>
        keySet.has(rec.refKey) ||
        (Array.isArray(rec.altKeys) && rec.altKeys.some((ak) => keySet.has(ak)))
    ) || null
  );
}

function removeLocalReservationByKeys(refKeys: string[]): LocalReservationRecord | null {
  if (refKeys.length === 0) return null;
  const keySet = new Set(refKeys);
  const all = readLocalReservations();
  let removed: LocalReservationRecord | null = null;
  const remaining = all.filter((rec) => {
    const matches =
      keySet.has(rec.refKey) ||
      (Array.isArray(rec.altKeys) && rec.altKeys.some((ak) => keySet.has(ak)));
    if (matches && !removed) removed = rec;
    return !matches;
  });
  if (removed) {
    writeLocalReservations(remaining);
  }
  return removed;
}

/**
 * Sum local (non-DB-backed) reservations for a product when `products.reserved_stock` column
 * has not yet been migrated in Postgres.
 */
export function getLocalFallbackReservedQtyForProduct(productId: string | number): number {
  const pid = String(productId || '').trim();
  if (!pid) return 0;
  const records = readLocalReservations();
  let sum = 0;
  for (const rec of records) {
    if (rec.dbBacked) continue;
    for (const it of rec.items || []) {
      if (String(it.productId) === pid) {
        sum += Math.max(0, Math.round(Number(it.qty) || 0));
      }
    }
  }
  return sum;
}

/**
 * Resolve total physical stock from a DB product row.
 * ALWAYS prefers live `row.stock` over legacy `row.stock_units` so a default `stock_units = 0`
 * never hides real physical stock (fixes `In Stock (0)` filter bug).
 */
export function resolvePhysicalStockFromRow(row: any): number {
  if (!row || typeof row !== 'object') return 0;
  if (
    row.stock !== undefined &&
    row.stock !== null &&
    row.stock !== '' &&
    Number.isFinite(Number(row.stock))
  ) {
    return Math.max(0, Math.round(Number(row.stock)));
  }
  if (
    row.stock_units !== undefined &&
    row.stock_units !== null &&
    row.stock_units !== '' &&
    Number.isFinite(Number(row.stock_units))
  ) {
    return Math.max(0, Math.round(Number(row.stock_units)));
  }
  return 0;
}

/**
 * Compute the 3 authoritative stock numbers for EVERY product:
 *   1. `stock` = Total physical stock
 *   2. `reservedStock` = Stock locked by Pending / Paid Escrow orders not yet completed
 *   3. `availableStock` = max(0, stock - reservedStock) — ALWAYS calculated, never stored manually.
 */
export function computeProductStockMetrics(
  row: any,
  fallbackPendingReservedQty = 0
): ProductStockMetrics {
  const physicalStock = resolvePhysicalStockFromRow(row);
  const hasDbReservedColumn = Boolean(
    row &&
      typeof row === 'object' &&
      Object.prototype.hasOwnProperty.call(row, 'reserved_stock') &&
      row.reserved_stock !== undefined &&
      row.reserved_stock !== null &&
      row.reserved_stock !== '' &&
      Number.isFinite(Number(row.reserved_stock))
  );

  let reservedStock = 0;
  if (hasDbReservedColumn) {
    reservedStock = Math.max(0, Math.round(Number(row.reserved_stock)));
    // If DB reserved_stock is 0 while Seller's live pending orders or local non-DB reservations exist
    // (e.g. legacy pending orders created before this feature), take max so pre-existing pending orders are protected too
    if (reservedStock === 0 && fallbackPendingReservedQty > 0) {
      reservedStock = Math.max(0, Math.round(fallbackPendingReservedQty));
    }
  } else {
    const localFallback = row?.id ? getLocalFallbackReservedQtyForProduct(row.id) : 0;
    reservedStock = Math.max(localFallback, Math.max(0, Math.round(fallbackPendingReservedQty)));
  }

  const availableStock = Math.max(0, physicalStock - reservedStock);
  return {
    stock: physicalStock,
    reservedStock,
    availableStock,
    hasDbReservedColumn,
  };
}

/**
 * Consistent oversell / out-of-stock message that clearly tells Buyers how many units are left
 * and how many are already reserved for other buyers.
 */
export function buildOversellErrorMessage(
  productName: string,
  availableStock: number,
  reservedStock: number,
  requestedQty?: number
): string {
  const safeAvail = Math.max(0, Math.round(availableStock));
  const safeRes = Math.max(0, Math.round(reservedStock));
  if (safeAvail <= 0) {
    if (safeRes > 0) {
      return `"${productName}" is Out of Stock (${safeRes} already reserved for other buyers).`;
    }
    return `"${productName}" is Out of Stock.`;
  }
  if (safeRes > 0) {
    return `Only ${safeAvail} left. ${safeRes} already reserved for other buyers.`;
  }
  if (requestedQty && requestedQty > safeAvail) {
    return `Only ${safeAvail} left in stock for "${productName}". You cannot buy ${requestedQty}.`;
  }
  return `Only ${safeAvail} left in stock for "${productName}".`;
}

function formatDateDDMMYYYY(dateInput?: string | Date): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const dd = String(valid.getDate()).padStart(2, '0');
  const mm = String(valid.getMonth() + 1).padStart(2, '0');
  const yyyy = valid.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function invalidateAllProductCaches(productId?: string): void {
  invalidateCachePrefix('market_');
  invalidateCachePrefix('shop_profile_');
  invalidateCachePrefix('shop_products_');
  invalidateCachePrefix('explore_market_products_');
  if (productId) {
    invalidateCachePrefix(`product_detail_${productId}`);
  } else {
    invalidateCachePrefix('product_detail_');
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('naznet_market_updated'));
    window.dispatchEvent(
      new CustomEvent('naznet_shop_products_updated', {
        detail: { productId: productId || null },
      })
    );
  }
}

/**
 * Record a stock change entry to Supabase (`product_stock_history`) with automatic localStorage mirror/fallback.
 */
export async function recordStockHistoryEntry(params: {
  productId: string;
  shopId?: string;
  oldStock: number;
  addedQty: number;
  newStock: number;
  costPrice?: number | null;
  note?: string | null;
}): Promise<StockHistoryEntry> {
  const nowIso = new Date().toISOString();
  const localEntry: StockHistoryEntry = {
    id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    product_id: String(params.productId),
    shop_id: params.shopId ? String(params.shopId) : undefined,
    old_stock: Math.max(0, Math.round(params.oldStock)),
    added_qty: Math.round(params.addedQty),
    new_stock: Math.max(0, Math.round(params.newStock)),
    cost_price:
      typeof params.costPrice === 'number' && !Number.isNaN(params.costPrice) && params.costPrice > 0
        ? params.costPrice
        : null,
    note: params.note || null,
    created_at: nowIso,
  };

  saveLocalStockHistoryEntry(localEntry);

  if (stockHistoryTableMissing) {
    return localEntry;
  }

  try {
    const insertPayload: Record<string, any> = {
      product_id: localEntry.product_id,
      shop_id: localEntry.shop_id || null,
      old_stock: localEntry.old_stock,
      added_qty: localEntry.added_qty,
      new_stock: localEntry.new_stock,
      cost_price: localEntry.cost_price,
      note: localEntry.note,
      created_at: nowIso,
    };

    const { data, error } = await supabase
      .from('product_stock_history')
      .insert(insertPayload)
      .select('id, product_id, shop_id, old_stock, added_qty, new_stock, cost_price, note, created_at')
      .single();

    if (error) {
      const code = String((error as any)?.code || '');
      const msg = String(error.message || '').toLowerCase();
      if (
        code === '42P01' ||
        code === 'PGRST205' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the table')
      ) {
        stockHistoryTableMissing = true;
      }
      return localEntry;
    }

    if (data) {
      const saved: StockHistoryEntry = {
        id: String(data.id),
        product_id: String(data.product_id),
        shop_id: data.shop_id ? String(data.shop_id) : undefined,
        old_stock: Number(data.old_stock ?? localEntry.old_stock),
        added_qty: Number(data.added_qty ?? localEntry.added_qty),
        new_stock: Number(data.new_stock ?? localEntry.new_stock),
        cost_price:
          data.cost_price !== undefined && data.cost_price !== null
            ? Number(data.cost_price)
            : localEntry.cost_price,
        note: data.note || localEntry.note,
        created_at: data.created_at || nowIso,
      };
      saveLocalStockHistoryEntry(saved);
      return saved;
    }
  } catch {
    // fallback already persisted locally
  }

  return localEntry;
}

/**
 * Fetch stock history entries for a specific product (Supabase + local fallback merged, newest first).
 */
export async function fetchStockHistoryForProduct(
  productId: string,
  limit = 20
): Promise<StockHistoryEntry[]> {
  const pid = String(productId || '').trim();
  if (!pid) return [];

  const localEntries = readLocalStockHistory().filter((e) => String(e.product_id) === pid);

  if (stockHistoryTableMissing) {
    return localEntries.slice(0, limit);
  }

  try {
    const { data, error } = await supabase
      .from('product_stock_history')
      .select('id, product_id, shop_id, old_stock, added_qty, new_stock, cost_price, note, created_at')
      .eq('product_id', pid)
      .order('created_at', { ascending: false })
      .range(0, Math.max(1, limit) - 1);

    if (error) {
      const code = String((error as any)?.code || '');
      const msg = String(error.message || '').toLowerCase();
      if (
        code === '42P01' ||
        code === 'PGRST205' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the table')
      ) {
        stockHistoryTableMissing = true;
      }
      return localEntries.slice(0, limit);
    }

    const dbEntries: StockHistoryEntry[] = Array.isArray(data)
      ? data.map((row: any) => ({
          id: String(row.id),
          product_id: String(row.product_id),
          shop_id: row.shop_id ? String(row.shop_id) : undefined,
          old_stock: Number(row.old_stock ?? 0),
          added_qty: Number(row.added_qty ?? 0),
          new_stock: Number(row.new_stock ?? 0),
          cost_price:
            row.cost_price !== undefined && row.cost_price !== null
              ? Number(row.cost_price)
              : null,
          note: row.note || null,
          created_at: row.created_at || new Date().toISOString(),
        }))
      : [];

    const dbFingerprints = new Set(
      dbEntries.map(
        (d) =>
          `${d.old_stock}:${d.new_stock}:${d.added_qty}:${String(d.created_at).slice(0, 16)}`
      )
    );
    const merged = [...dbEntries];
    for (const loc of localEntries) {
      const fp = `${loc.old_stock}:${loc.new_stock}:${loc.added_qty}:${String(loc.created_at).slice(0, 16)}`;
      if (!dbFingerprints.has(fp) && !merged.some((m) => m.id === loc.id)) {
        merged.push(loc);
      }
    }

    return merged
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, limit);
  } catch {
    return localEntries.slice(0, limit);
  }
}

async function updateProductStockRowSchemaAdaptive(
  productId: string,
  shopId: string | null | undefined,
  fields: {
    stock?: number;
    reserved_stock?: number;
    out_of_stock?: boolean;
    unlimited_stock?: boolean;
  }
): Promise<{ success: boolean; updatedReservedColumn: boolean; error?: string }> {
  const payload: Record<string, any> = {};

  if (fields.stock !== undefined) {
    const safeStock = Math.max(0, Math.round(Number(fields.stock) || 0));
    payload.stock = safeStock;
    payload.stock_units = safeStock;
  }
  if (fields.reserved_stock !== undefined) {
    payload.reserved_stock = Math.max(0, Math.round(Number(fields.reserved_stock) || 0));
  }
  if (fields.out_of_stock !== undefined) {
    payload.out_of_stock = Boolean(fields.out_of_stock);
  }
  if (fields.unlimited_stock !== undefined) {
    payload.unlimited_stock = Boolean(fields.unlimited_stock);
  }

  let reservedWasStripped = false;
  let lastError: string | null = null;
  let updated = false;

  for (let attempt = 0; attempt < 8; attempt++) {
    if (Object.keys(payload).length === 0) {
      return { success: true, updatedReservedColumn: false };
    }
    let query = supabase.from('products').update(payload).eq('id', productId);
    if (shopId) {
      query = query.eq('shop_id', shopId);
    }
    const { error } = await query;

    if (!error) {
      updated = true;
      lastError = null;
      break;
    }

    const missingCol = extractMissingColumnName(String(error.message || ''));
    if (missingCol && Object.prototype.hasOwnProperty.call(payload, missingCol)) {
      if (missingCol === 'reserved_stock') {
        reservedStockColumnMissingInDb = true;
        reservedWasStripped = true;
      }
      delete payload[missingCol];
      if (Object.keys(payload).length === 0) {
        // Only optional columns (e.g. reserved_stock) were requested and not yet migrated
        updated = reservedWasStripped;
        lastError = null;
        break;
      }
      continue;
    }

    lastError = error.message || 'Failed to update product stock.';
    break;
  }

  return updated
    ? {
        success: true,
        updatedReservedColumn:
          fields.reserved_stock !== undefined && !reservedWasStripped,
      }
    : {
        success: false,
        updatedReservedColumn: false,
        error: lastError || 'Failed to update stock.',
      };
}

/**
 * Update a product's physical stock count atomically in Supabase (schema-adaptive across `stock`, `stock_units`, `out_of_stock`),
 * preserving any active `reserved_stock`, logging Stock History, and invalidating caches immediately.
 */
export async function updateProductStockInSupabase(params: {
  productId: string;
  shopId: string;
  oldStock: number;
  newStock: number;
  reservedStock?: number;
  costPrice?: number | null;
  note?: string | null;
}): Promise<{
  success: boolean;
  newStock?: number;
  historyEntry?: StockHistoryEntry;
  error?: string;
}> {
  const safeOldStock = Math.max(0, Math.round(Number(params.oldStock) || 0));
  const safeReserved = Math.max(0, Math.round(Number(params.reservedStock) || 0));
  const safeNewStock = Math.max(safeReserved, Math.round(Number(params.newStock) || 0));
  const addedQty = safeNewStock - safeOldStock;
  const nextAvailable = Math.max(0, safeNewStock - safeReserved);

  const updRes = await updateProductStockRowSchemaAdaptive(params.productId, params.shopId, {
    stock: safeNewStock,
    out_of_stock: nextAvailable <= 0,
    unlimited_stock: false,
  });

  if (!updRes.success) {
    return { success: false, error: updRes.error || 'Failed to update stock.' };
  }

  saveProductMetaSupplement(params.productId, {
    stock_units: safeNewStock,
    unlimited_stock: false,
  });

  const historyEntry =
    addedQty !== 0
      ? await recordStockHistoryEntry({
          productId: params.productId,
          shopId: params.shopId,
          oldStock: safeOldStock,
          addedQty,
          newStock: safeNewStock,
          costPrice: params.costPrice,
          note:
            params.note ||
            (addedQty > 0 ? `Restocked +${addedQty}` : `Reduced stock by ${Math.abs(addedQty)}`),
        })
      : undefined;

  invalidateAllProductCaches(params.productId);

  return {
    success: true,
    newStock: safeNewStock,
    historyEntry,
  };
}

async function resolveProductRowForSaleItem(
  item: SaleStockLineItem,
  shopId?: string | null
): Promise<any | null> {
  const rawId = item.productId ?? item.product_id ?? null;
  const strId = rawId !== null && rawId !== undefined ? String(rawId).trim() : '';

  if (strId) {
    try {
      const { data } = await supabase
        .from('products')
        .select('*')
        .eq('id', strId)
        .maybeSingle();
      if (data) return data;
    } catch {
      // fall through to name lookup
    }
  }

  const rawName = String(item.name || item.product_name || '').trim();
  if (rawName && shopId) {
    try {
      const { data: rows } = await supabase
        .from('products')
        .select('*')
        .eq('shop_id', shopId)
        .ilike('name', rawName)
        .limit(1);
      if (Array.isArray(rows) && rows.length > 0) {
        return rows[0];
      }
    } catch {
      // ignore fallback errors
    }
  }

  return null;
}

async function aggregateTrackedProductsForItems(
  rawItems: SaleStockLineItem[],
  shopId?: string | null
): Promise<Map<string, { row: any; qty: number }>> {
  const aggregated = new Map<string, { row: any; qty: number }>();

  for (const item of rawItems) {
    const qty = Math.max(0, Math.round(Number(item.qty ?? item.quantity ?? 0)));
    if (qty <= 0) continue;

    const row = await resolveProductRowForSaleItem(item, shopId);
    if (!row || !row.id) continue;

    if (Boolean(row.unlimited_stock) || isServiceCategory(row.category)) {
      continue;
    }

    const pid = String(row.id);
    const prev = aggregated.get(pid);
    if (prev) {
      prev.qty += qty;
    } else {
      aggregated.set(pid, { row, qty });
    }
  }

  return aggregated;
}

async function hasReferenceAlreadyBeenDeductedInDb(
  productId: string,
  refDisplay: string
): Promise<boolean> {
  if (!refDisplay) return false;
  const localHits = readLocalStockHistory().some(
    (e) =>
      String(e.product_id) === String(productId) &&
      e.added_qty < 0 &&
      String(e.note || '').toUpperCase().includes(refDisplay.toUpperCase())
  );
  if (localHits) return true;

  if (stockHistoryTableMissing) return false;

  try {
    const { data, error } = await supabase
      .from('product_stock_history')
      .select('id')
      .eq('product_id', productId)
      .lt('added_qty', 0)
      .ilike('note', `%${refDisplay}%`)
      .limit(1);

    if (error) {
      const code = String((error as any)?.code || '');
      const msg = String(error.message || '').toLowerCase();
      if (
        code === '42P01' ||
        code === 'PGRST205' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the table')
      ) {
        stockHistoryTableMissing = true;
      }
      return false;
    }

    return Array.isArray(data) && data.length > 0;
  } catch {
    return false;
  }
}

/**
 * 1. RESERVE STOCK INSTANTLY WHEN BUYER CREATES / PAYS AN ESCROW ORDER OR INVOICE:
 *    UPDATE products SET reserved_stock = reserved_stock + item.qty WHERE id = product_id
 *    - `stock` (physical stock) stays unchanged until Seller claims funds / Escrow releases.
 *    - `available_stock` (= stock - reserved_stock) drops immediately across Market, Store, Cart, Invoice & My Factory.
 *    - Idempotent across order_number, invoice_number, and order UUID so double-reservation never occurs.
 */
export async function reserveStockForPendingOrder(params: {
  shopId?: string | null;
  reference: string;
  altReferences?: Array<string | null | undefined>;
  referenceType: 'invoice' | 'order';
  items: SaleStockLineItem[];
}): Promise<ReserveStockResult> {
  const cleanRef = String(params.reference || '').trim();
  const refKeys = collectNormalizedRefKeys(cleanRef, params.altReferences);
  const primaryKey = refKeys[0] || '';
  const rawItems = Array.isArray(params.items) ? params.items : [];

  if (!primaryKey || rawItems.length === 0) {
    return {
      success: true,
      reservedItems: [],
      skippedReason: 'No items or reference to reserve.',
    };
  }

  // Idempotency guard: already reserving or already reserved for this reference/alias
  if (refKeys.some((k) => inFlightReserveRefs.has(k))) {
    return { success: true, alreadyReserved: true, reservedItems: [] };
  }
  const existingRes = findMatchingLocalReservation(refKeys);
  if (existingRes) {
    return { success: true, alreadyReserved: true, reservedItems: [] };
  }
  const deductedMap = readDeductedRefsMap();
  if (refKeys.some((k) => Boolean(deductedMap[k]))) {
    return { success: true, alreadyReserved: true, reservedItems: [] };
  }

  refKeys.forEach((k) => inFlightReserveRefs.add(k));
  const dateLabel = formatDateDDMMYYYY();
  const refDisplay =
    params.referenceType === 'invoice'
      ? `Invoice ${cleanRef}`
      : `Order ${cleanRef.startsWith('#') ? cleanRef : `#${cleanRef}`}`;

  try {
    const aggregated = await aggregateTrackedProductsForItems(rawItems, params.shopId);
    if (aggregated.size === 0) {
      return {
        success: true,
        reservedItems: [],
        skippedReason: 'No tracked physical products matched.',
      };
    }

    const reservedItems: StockReservationItemResult[] = [];
    let allDbBacked = true;
    const localRecordItems: Array<{ productId: string; qty: number }> = [];

    for (const [pid, { row, qty }] of aggregated.entries()) {
      const physicalStock = resolvePhysicalStockFromRow(row);
      const oldReserved = Math.max(0, Math.round(Number(row.reserved_stock ?? 0)));
      const newReserved = oldReserved + qty;
      const newAvailable = Math.max(0, physicalStock - newReserved);
      const effectiveShopId = row.shop_id ? String(row.shop_id) : params.shopId || undefined;

      const updRes = await updateProductStockRowSchemaAdaptive(pid, effectiveShopId, {
        reserved_stock: newReserved,
        out_of_stock: newAvailable <= 0,
      });

      if (!updRes.updatedReservedColumn) {
        allDbBacked = false;
      }

      localRecordItems.push({ productId: pid, qty });

      await recordStockHistoryEntry({
        productId: pid,
        shopId: effectiveShopId,
        oldStock: physicalStock,
        addedQty: 0,
        newStock: physicalStock,
        note: `Reserved ${qty} on ${dateLabel} - Pending ${refDisplay}`,
      });

      reservedItems.push({
        productId: pid,
        productName: String(row.name || 'Product'),
        qtyReserved: qty,
        physicalStock,
        oldReserved,
        newReserved,
        availableStock: newAvailable,
        dbBacked: updRes.updatedReservedColumn,
      });
    }

    // Store active reservation entry (tracks both DB-backed and local-fallback reservations cleanly)
    const prevRecords = readLocalReservations();
    writeLocalReservations([
      ...prevRecords,
      {
        refKey: primaryKey,
        altKeys: refKeys,
        dbBacked: allDbBacked,
        items: localRecordItems,
        createdAt: new Date().toISOString(),
      },
    ]);

    invalidateAllProductCaches();

    return {
      success: true,
      reservedItems,
      missingReservedColumn: !allDbBacked,
    };
  } finally {
    refKeys.forEach((k) => inFlightReserveRefs.delete(k));
  }
}

/**
 * 2. PERMANENTLY DEDUCT STOCK & CLEAR RESERVATION ON ESCROW COMPLETION / SELLER CLAIMS FUNDS:
 *    UPDATE products SET stock = GREATEST(0, stock - item.qty), reserved_stock = GREATEST(0, reserved_stock - item.qty)
 *    - Example: Lace stock=100, reserved=5, available=95 -> Claimed => stock=95, reserved=0, available=95.
 *    - Idempotent across invoice_number, order_number, and order UUID so stock is NEVER deducted twice.
 */
export async function deductStockForCompletedSale(params: {
  shopId?: string | null;
  reference: string;
  altReferences?: Array<string | null | undefined>;
  referenceType: 'invoice' | 'order';
  items: SaleStockLineItem[];
  completedAt?: string;
}): Promise<DeductStockSaleResult> {
  const cleanRef = String(params.reference || '').trim();
  const refKeys = collectNormalizedRefKeys(cleanRef, params.altReferences);
  const primaryKey = refKeys[0] || '';
  const rawItems = Array.isArray(params.items) ? params.items : [];

  if (!primaryKey || rawItems.length === 0) {
    return {
      success: true,
      deductedItems: [],
      skippedReason: 'No items or reference to deduct.',
    };
  }

  // Idempotency Guard 1: In-flight or already completed locally for this exact reference or alias
  if (refKeys.some((k) => inFlightDeductionRefs.has(k))) {
    return { success: true, alreadyDeducted: true, deductedItems: [] };
  }
  const existingMap = readDeductedRefsMap();
  if (refKeys.some((k) => Boolean(existingMap[k]))) {
    // Also make sure any stale local reservation entry for this ref is cleaned up
    removeLocalReservationByKeys(refKeys);
    return { success: true, alreadyDeducted: true, deductedItems: [] };
  }

  refKeys.forEach((k) => inFlightDeductionRefs.add(k));
  const dateLabel = formatDateDDMMYYYY(params.completedAt);
  const refDisplay =
    params.referenceType === 'invoice'
      ? `Invoice ${cleanRef}`
      : `Order ${cleanRef.startsWith('#') ? cleanRef : `#${cleanRef}`}`;

  // Look up active reservation record before deducting (so we release exact reserved qty)
  const matchedReservation = findMatchingLocalReservation(refKeys);

  try {
    const aggregated = await aggregateTrackedProductsForItems(rawItems, params.shopId);

    if (aggregated.size === 0) {
      markRefsAsDeductedLocally(refKeys, params.completedAt || new Date().toISOString());
      removeLocalReservationByKeys(refKeys);
      return {
        success: true,
        deductedItems: [],
        skippedReason: 'No tracked physical shop products matched.',
      };
    }

    const deductedItems: StockDeductionItemResult[] = [];

    for (const [pid, { row, qty }] of aggregated.entries()) {
      const alreadyLogged = await hasReferenceAlreadyBeenDeductedInDb(pid, cleanRef);
      if (alreadyLogged) {
        continue;
      }

      const oldStock = resolvePhysicalStockFromRow(row);
      const oldReserved = Math.max(0, Math.round(Number(row.reserved_stock ?? 0)));
      const newStock = Math.max(0, oldStock - qty);

      // Subtract this order's qty from reserved_stock (clamped at 0 so legacy pre-reservation orders never go negative)
      const reservedQtyForProduct =
        matchedReservation?.items
          .filter((it) => String(it.productId) === pid)
          .reduce((s, it) => s + Math.max(0, Math.round(Number(it.qty) || 0)), 0) || qty;
      const newReserved = Math.max(0, oldReserved - reservedQtyForProduct);
      const newAvailable = Math.max(0, newStock - newReserved);
      const effectiveShopId = row.shop_id ? String(row.shop_id) : params.shopId || undefined;

      const updRes = await updateProductStockRowSchemaAdaptive(pid, effectiveShopId, {
        stock: newStock,
        reserved_stock: newReserved,
        out_of_stock: newAvailable <= 0,
        unlimited_stock: false,
      });
      if (!updRes.success) {
        console.warn(`Stock deduction failed for product ${pid}:`, updRes.error);
        continue;
      }

      saveProductMetaSupplement(pid, {
        stock_units: newStock,
        unlimited_stock: false,
      });

      const actualDelta = newStock - oldStock;
      await recordStockHistoryEntry({
        productId: pid,
        shopId: effectiveShopId,
        oldStock,
        addedQty: actualDelta !== 0 ? actualDelta : -qty,
        newStock,
        note: `Sold ${qty} on ${dateLabel} - ${refDisplay}`,
      });

      deductedItems.push({
        productId: pid,
        productName: String(row.name || 'Product'),
        qtySold: qty,
        oldStock,
        newStock,
        newReserved,
        availableStock: newAvailable,
        outOfStock: newAvailable <= 0,
      });
    }

    markRefsAsDeductedLocally(refKeys, params.completedAt || new Date().toISOString());
    removeLocalReservationByKeys(refKeys);
    invalidateAllProductCaches();

    return {
      success: true,
      deductedItems,
    };
  } finally {
    refKeys.forEach((k) => inFlightDeductionRefs.delete(k));
  }
}

/**
 * 3. RELEASE RESERVED STOCK WHEN AN ORDER OR INVOICE IS CANCELLED / REJECTED / REFUNDED / EXPIRED:
 *    UPDATE products SET reserved_stock = GREATEST(0, reserved_stock - item.qty) WHERE id = product_id
 *    - Example: Buyer cancels Lace x5 => stock=100, reserved=0, available=100 instantly.
 *    - If the sale had ALREADY completed & deducted physical stock, restores physical stock instead.
 */
export async function releaseReservedStockForCancelledOrder(params: {
  shopId?: string | null;
  reference: string;
  altReferences?: Array<string | null | undefined>;
  referenceType: 'invoice' | 'order';
  items: SaleStockLineItem[];
  wasCompleted?: boolean;
}): Promise<ReleaseReservationResult> {
  const cleanRef = String(params.reference || '').trim();
  const refKeys = collectNormalizedRefKeys(cleanRef, params.altReferences);
  const primaryKey = refKeys[0] || '';
  const rawItems = Array.isArray(params.items) ? params.items : [];

  if (!primaryKey || rawItems.length === 0) {
    return { success: true, releasedCount: 0 };
  }

  // If this sale was already completed/deducted, restore physical stock instead
  const deductedMap = readDeductedRefsMap();
  if (params.wasCompleted || refKeys.some((k) => Boolean(deductedMap[k]))) {
    const restRes = await restoreStockForCancelledSale({
      shopId: params.shopId,
      reference: cleanRef,
      altReferences: params.altReferences,
      referenceType: params.referenceType,
      items: rawItems,
    });
    removeLocalReservationByKeys(refKeys);
    return {
      success: true,
      releasedCount: 0,
      restoredCount: restRes.restoredCount,
    };
  }

  if (refKeys.some((k) => inFlightReleaseRefs.has(k))) {
    return { success: true, alreadyReleased: true, releasedCount: 0 };
  }
  const releasedMap = readReleasedRefsMap();
  if (refKeys.some((k) => Boolean(releasedMap[k]))) {
    removeLocalReservationByKeys(refKeys);
    return { success: true, alreadyReleased: true, releasedCount: 0 };
  }

  refKeys.forEach((k) => inFlightReleaseRefs.add(k));
  const dateLabel = formatDateDDMMYYYY();
  const refDisplay =
    params.referenceType === 'invoice'
      ? `Invoice ${cleanRef}`
      : `Order ${cleanRef.startsWith('#') ? cleanRef : `#${cleanRef}`}`;

  try {
    const aggregated = await aggregateTrackedProductsForItems(rawItems, params.shopId);
    let releasedCount = 0;

    for (const [pid, { row, qty }] of aggregated.entries()) {
      const physicalStock = resolvePhysicalStockFromRow(row);
      const oldReserved = Math.max(0, Math.round(Number(row.reserved_stock ?? 0)));
      const newReserved = Math.max(0, oldReserved - qty);
      const newAvailable = Math.max(0, physicalStock - newReserved);
      const effectiveShopId = row.shop_id ? String(row.shop_id) : params.shopId || undefined;

      await updateProductStockRowSchemaAdaptive(pid, effectiveShopId, {
        reserved_stock: newReserved,
        out_of_stock: newAvailable <= 0,
      });

      await recordStockHistoryEntry({
        productId: pid,
        shopId: effectiveShopId,
        oldStock: physicalStock,
        addedQty: 0,
        newStock: physicalStock,
        note: `Released ${qty} reserved on ${dateLabel} - Cancelled ${refDisplay}`,
      });

      releasedCount += 1;
    }

    removeLocalReservationByKeys(refKeys);
    markRefsAsReleasedLocally(refKeys, new Date().toISOString());
    invalidateAllProductCaches();

    return { success: true, releasedCount };
  } finally {
    refKeys.forEach((k) => inFlightReleaseRefs.delete(k));
  }
}

/**
 * Restore physical stock ONLY if a sale reference was previously deducted and is subsequently cancelled/refunded.
 * Safe no-op for Draft/Pending invoices that were never deducted.
 */
export async function restoreStockForCancelledSale(params: {
  shopId?: string | null;
  reference: string;
  altReferences?: Array<string | null | undefined>;
  referenceType: 'invoice' | 'order';
  items: SaleStockLineItem[];
}): Promise<{ restoredCount: number }> {
  const cleanRef = String(params.reference || '').trim();
  const refKeys = collectNormalizedRefKeys(cleanRef, params.altReferences);
  if (refKeys.length === 0) return { restoredCount: 0 };

  const existingMap = readDeductedRefsMap();
  if (!refKeys.some((k) => Boolean(existingMap[k]))) {
    return { restoredCount: 0 };
  }

  const rawItems = Array.isArray(params.items) ? params.items : [];
  const dateLabel = formatDateDDMMYYYY();
  let restoredCount = 0;

  for (const item of rawItems) {
    const qty = Math.max(0, Math.round(Number(item.qty ?? item.quantity ?? 0)));
    if (qty <= 0) continue;

    const row = await resolveProductRowForSaleItem(item, params.shopId);
    if (!row || !row.id) continue;
    if (Boolean(row.unlimited_stock) || isServiceCategory(row.category)) continue;

    const pid = String(row.id);
    const oldStock = resolvePhysicalStockFromRow(row);
    const oldReserved = Math.max(0, Math.round(Number(row.reserved_stock ?? 0)));
    const newStock = oldStock + qty;
    const newAvailable = Math.max(0, newStock - oldReserved);
    const effectiveShopId = row.shop_id ? String(row.shop_id) : params.shopId || undefined;

    const updRes = await updateProductStockRowSchemaAdaptive(pid, effectiveShopId, {
      stock: newStock,
      out_of_stock: newAvailable <= 0,
      unlimited_stock: false,
    });
    if (updRes.success) {
      saveProductMetaSupplement(pid, {
        stock_units: newStock,
        unlimited_stock: false,
      });
      await recordStockHistoryEntry({
        productId: pid,
        shopId: effectiveShopId,
        oldStock,
        addedQty: qty,
        newStock,
        note: `Restored +${qty} on ${dateLabel} - Cancelled ${
          params.referenceType === 'invoice' ? `Invoice ${cleanRef}` : `Order ${cleanRef}`
        }`,
      });
      restoredCount += 1;
    }
  }

  unmarkRefsAsDeductedLocally(refKeys);
  if (restoredCount > 0) {
    invalidateAllProductCaches();
  }
  return { restoredCount };
}

/**
 * 4. LIVE SUPABASE AVAILABLE STOCK CHECK BEFORE ORDER / INVOICE PAYMENT:
 *    Checks `available_stock = stock - reserved_stock` and BLOCKS overselling with:
 *    "Only 95 left. 5 already reserved for other buyers."
 */
export async function checkLiveProductsStockAvailability(
  items: Array<{ productId?: string | number | null; name: string; qty: number }>
): Promise<{ ok: boolean; errorMessage?: string }> {
  const trackedById = new Map<string, { name: string; requestedQty: number }>();
  for (const it of items) {
    const pid = it.productId !== null && it.productId !== undefined ? String(it.productId).trim() : '';
    const qty = Math.max(0, Math.round(Number(it.qty) || 0));
    if (!pid || qty <= 0) continue;
    const prev = trackedById.get(pid);
    if (prev) {
      prev.requestedQty += qty;
    } else {
      trackedById.set(pid, { name: it.name, requestedQty: qty });
    }
  }

  if (trackedById.size === 0) return { ok: true };

  try {
    const ids = Array.from(trackedById.keys());
    let rows: any[] | null = null;

    const primaryRes = await supabase
      .from('products')
      .select('id, name, category, stock, stock_units, reserved_stock, unlimited_stock')
      .in('id', ids);

    if (!primaryRes.error && Array.isArray(primaryRes.data)) {
      rows = primaryRes.data;
    } else {
      const fb1 = await supabase
        .from('products')
        .select('id, name, category, stock, stock_units, unlimited_stock')
        .in('id', ids);
      if (!fb1.error && Array.isArray(fb1.data)) {
        rows = fb1.data;
      } else {
        const fb2 = await supabase
          .from('products')
          .select('id, name, category, stock')
          .in('id', ids);
        rows = Array.isArray(fb2.data) ? fb2.data : null;
      }
    }

    if (!Array.isArray(rows)) return { ok: true };

    for (const row of rows) {
      if (Boolean((row as any).unlimited_stock) || isServiceCategory((row as any).category)) {
        continue;
      }
      const req = trackedById.get(String(row.id));
      if (!req) continue;

      const metrics = computeProductStockMetrics(row);
      if (metrics.availableStock <= 0 || req.requestedQty > metrics.availableStock) {
        return {
          ok: false,
          errorMessage: buildOversellErrorMessage(
            String(row.name || req.name),
            metrics.availableStock,
            metrics.reservedStock,
            req.requestedQty
          ),
        };
      }
    }
  } catch {
    // Non-blocking if transient network issue; client-side available_stock checks already ran
  }

  return { ok: true };
}

/**
 * Delete a product owned by this shop from Supabase `products` and invalidate Market/Shop caches.
 */
export async function deleteProductFromSupabase(
  productId: string,
  shopId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from('products')
      .delete()
      .eq('id', productId)
      .eq('shop_id', shopId);

    if (error) {
      return { success: false, error: error.message || 'Failed to delete product.' };
    }

    invalidateAllProductCaches(productId);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to delete product.' };
  }
}

/**
 * Resolve consistent color badge metadata for inventory stock levels based on `available_stock`:
 * - Green if > 5
 * - Orange if 1 - 5 (Low Stock)
 * - Red if 0 ("Out of Stock")
 */
export function getInventoryStockBadge(
  availableStock: number,
  options?: { isService?: boolean; isUnlimited?: boolean; reservedStock?: number }
): {
  label: string;
  badgeClass: string;
  tier: 'service' | 'unlimited' | 'healthy' | 'low' | 'out';
} {
  if (options?.isService) {
    return {
      label: 'Service',
      badgeClass: 'bg-purple-600 text-white',
      tier: 'service',
    };
  }
  if (options?.isUnlimited) {
    return {
      label: 'Unlimited',
      badgeClass: 'bg-indigo-600 text-white',
      tier: 'unlimited',
    };
  }
  const avail = Math.max(0, Math.round(Number(availableStock) || 0));
  const reserved = Math.max(0, Math.round(Number(options?.reservedStock) || 0));
  if (avail <= 0) {
    return {
      label: reserved > 0 ? `0 Avail (${reserved} Res.)` : 'Out of Stock',
      badgeClass: 'bg-rose-600 text-white',
      tier: 'out',
    };
  }
  if (avail <= 5) {
    return {
      label: reserved > 0 ? `${avail} Avail • ${reserved} Res.` : `Low: ${avail}`,
      badgeClass: 'bg-orange-500 text-white',
      tier: 'low',
    };
  }
  return {
    label: reserved > 0 ? `${avail} Avail • ${reserved} Res.` : `Avail: ${avail}`,
    badgeClass: 'bg-emerald-600 text-white',
    tier: 'healthy',
  };
}
