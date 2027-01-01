import PocketBase, { BaseAuthStore } from 'pocketbase';
import {
  CACHE_TTL_5_MIN_MS,
  getOrFetchCached,
  setCachedValue,
  invalidateCachePrefix,
} from './imageOptimization';
import { isNativeAPK } from '../utils/platform';
import { normalizeMarketCategory } from '../data/productCategories';

function invalidateCatalogCacheForTable(logicalTable: string): void {
  const t = String(logicalTable || '').toLowerCase();
  if (t === 'products' || t === 'pb_products') {
    invalidateCachePrefix('market_');
    invalidateCachePrefix('explore_market_products_');
    invalidateCachePrefix('directory_businesses_');
  } else if (t === 'vendors' || t === 'pb_vendors' || t === 'shops') {
    invalidateCachePrefix('market_');
    invalidateCachePrefix('directory_businesses_');
  } else if (t === 'markets') {
    invalidateCachePrefix('markets_');
  } else if (t === 'directory_businesses') {
    invalidateCachePrefix('directory_businesses_');
  }
}

export const POCKETBASE_URL =
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_POCKETBASE_URL) ||
  'https://fr7umpmrxb1h59o.pwz5.pocketbasecloud.com';

export const pb = new PocketBase(POCKETBASE_URL);
// Prevent parallel React queries from cancelling each other
pb.autoCancellation(false);

// Same-origin proxy client sharing the exact same authStore (Web fallback only if direct CORS/network fails; skipped in native APK)
let pbProxyInstance: PocketBase | null = null;
function getPbProxy(): PocketBase | null {
  if (typeof window === 'undefined' || !window.location?.origin) return null;
  if (isNativeAPK()) return null;
  if (!/^https?:$/i.test(window.location.protocol)) return null;
  if (!pbProxyInstance) {
    pbProxyInstance = new PocketBase(`${window.location.origin}/api/pb`, pb.authStore);
    pbProxyInstance.autoCancellation(false);
  }
  return pbProxyInstance;
}

// Remember if browser direct calls hit CORS/network block so subsequent calls skip failed direct attempts
let preferProxyMode = false;

/**
 * Execute a PocketBase SDK operation with automatic:
 * 1. Same-origin `/api/pb` fallback if direct browser fetch hits CORS/network failure (status 0)
 * 2. One-time wake-up retry if PocketBase Cloud is cold-starting (502/503/504)
 */
export async function runPbRequest<T>(fn: (client: PocketBase) => Promise<T>): Promise<T> {
  const primaryClient = preferProxyMode ? getPbProxy() || pb : pb;
  try {
    return await fn(primaryClient);
  } catch (err: any) {
    const status = Number(err?.status ?? 0);

    // If direct browser call failed with status 0 (CORS/network), try same-origin Express proxy
    if (!preferProxyMode && status === 0) {
      const proxy = getPbProxy();
      if (proxy) {
        try {
          const res = await fn(proxy);
          preferProxyMode = true;
          return res;
        } catch (proxyErr: any) {
          // If proxy returned a real PocketBase HTTP status (e.g. 400 validation error), surface THAT error!
          if (Number(proxyErr?.status ?? 0) >= 400 && Number(proxyErr?.status ?? 0) < 500) {
            preferProxyMode = true;
            throw proxyErr;
          }
          // Otherwise throw the more informative error
          throw proxyErr || err;
        }
      }
    }

    // Transient PocketBase Cloud wake-up / gateway hiccup: retry once after 1.5s
    if (status === 502 || status === 503 || status === 504) {
      await new Promise((r) => setTimeout(r, 1500));
      return await fn(preferProxyMode ? getPbProxy() || pb : pb);
    }

    throw err;
  }
}

/**
 * Extract the REAL, actionable error message from any PocketBase ClientResponseError.
 * Never returns PocketBase SDK's generic "Something went wrong." placeholder.
 */
export function formatPocketBaseError(err: any, fallbackAction = 'Request'): string {
  if (!err) return `${fallbackAction} failed. Please try again.`;

  const status = Number(err?.status ?? err?.response?.code ?? 0);
  const resp = err?.response && typeof err.response === 'object' ? err.response : err?.data || {};
  const fieldData = resp?.data && typeof resp.data === 'object' ? resp.data : {};

  // 1. Check per-field PocketBase validation errors (most specific & helpful!)
  const fieldEntries = Object.entries(fieldData);
  if (fieldEntries.length > 0) {
    const parts: string[] = [];
    for (const [field, detail] of fieldEntries) {
      const d = detail as any;
      const code = String(d?.code || '');
      const msg = String(d?.message || 'invalid value');

      if (field === 'email' && (code === 'validation_not_unique' || /unique/i.test(msg))) {
        parts.push('This email is already registered. Please Sign In.');
      } else if (field === 'email' && (code === 'validation_is_email' || /valid email/i.test(msg))) {
        parts.push('Please enter a valid email address.');
      } else if (field === 'password' && (code === 'validation_length_out_of_range' || /between/i.test(msg))) {
        parts.push('Password must be at least 8 characters.');
      } else if (field === 'passwordConfirm') {
        parts.push('Passwords do not match.');
      } else if (field === 'phone' && (code === 'validation_not_unique' || /unique/i.test(msg))) {
        parts.push('This phone number is already registered. Please Sign In.');
      } else {
        parts.push(`${field}: ${msg}`);
      }
    }
    if (parts.length > 0) {
      return parts.join(' ');
    }
  }

  // 2. Check PocketBase server message (ignore generic SDK fallback "Something went wrong.")
  const serverMsg = String(resp?.message || '').trim();
  const errMsg = String(err?.message || '').trim();
  const isGenericSdkMsg =
    !serverMsg &&
    (!errMsg ||
      /^something went wrong\.?$/i.test(errMsg) ||
      /^something went wrong while processing your request\.?$/i.test(errMsg));

  if (serverMsg && !/^something went wrong\.?$/i.test(serverMsg)) {
    if (status === 400 && /failed to authenticate/i.test(serverMsg)) {
      return 'Invalid email or password.';
    }
    if (status === 404 && /missing collection/i.test(serverMsg)) {
      return 'PocketBase collection is missing. Please import pocketbase_collections.json in PocketBase Admin.';
    }
    return serverMsg;
  }

  // 3. Explicit diagnostics for network / CORS / HTTP status failures
  if (status === 0) {
    const orig = String(err?.originalError?.message || '').trim();
    return orig
      ? `Cannot reach PocketBase server (${orig}). Please check your internet connection or PocketBase Cloud status.`
      : `Cannot reach PocketBase server (${POCKETBASE_URL}). Please verify your PocketBase Cloud instance is running and try again.`;
  }
  if (status === 403) {
    return 'Permission denied by PocketBase (HTTP 403). Please ensure collection Create/API rules are open in PocketBase Admin.';
  }
  if (status === 404) {
    return 'PocketBase collection or record not found (HTTP 404). Please verify the users/vendors/products/orders collections exist in PocketBase.';
  }
  if (status >= 500) {
    return `PocketBase server error (HTTP ${status}). Your PocketBase Cloud instance may be waking up — please wait a few seconds and try again.`;
  }

  if (!isGenericSdkMsg && errMsg) {
    return errMsg;
  }

  return `${fallbackAction} failed (HTTP ${status || 'network'}). Please verify your PocketBase Cloud instance is online.`;
}

/**
 * Escape values interpolated into PocketBase filter expressions to prevent filter injection.
 */
export function escapePbFilterValue(val: unknown): string {
  return String(val ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
}

export function formatPbFilterLiteral(val: unknown): string {
  if (val === null || val === undefined) return '""';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  return `"${escapePbFilterValue(val)}"`;
}

// Track resolved collection names (`shops` maps to `vendors` by default, with fallback to `shops`)
const resolvedCollectionCache = new Map<string, string>();
const missingCollectionsCache = new Set<string>();

function getCandidateCollections(logicalTable: string): string[] {
  const cached = resolvedCollectionCache.get(logicalTable);
  if (cached) return [cached];
  if (logicalTable === 'shops') {
    return ['vendors', 'shops'];
  }
  return [logicalTable];
}

function mapSortField(col: string): string {
  if (col === 'created_at') return 'created';
  if (col === 'updated_at') return 'updated';
  return col;
}

/**
 * Normalize PocketBase records so both PocketBase conventions (`created`, `updated`, `vendor_id`)
 * and app fields (`created_at`, `updated_at`, `shop_id`, `image_url`) work seamlessly everywhere.
 */
function normalizeRecord(record: any, logicalTable: string): any {
  if (!record || typeof record !== 'object') return record;
  const out: Record<string, any> = { ...record };
  if (out.created && !out.created_at) out.created_at = out.created;
  if (out.updated && !out.updated_at) out.updated_at = out.updated;

  if (logicalTable === 'products') {
    if (!out.name && out.title) out.name = out.title;
    if (!out.title && out.name) out.title = out.name;
    const vendorRef =
      out.shop_id ||
      out.vendor_id ||
      (typeof out.vendor === 'string' ? out.vendor.trim() : '');
    if (vendorRef) {
      if (!out.shop_id) out.shop_id = vendorRef;
      if (!out.vendor_id) out.vendor_id = vendorRef;
    }
    if (typeof out.images === 'string') {
      try {
        const parsed = JSON.parse(out.images);
        if (Array.isArray(parsed)) out.images = parsed;
      } catch {
        // leave as-is
      }
    }
    if (out.expand?.vendor && !out.shops) {
      out.shops = normalizeRecord(out.expand.vendor, 'shops');
    } else if (out.expand?.vendor_id && !out.shops) {
      out.shops = normalizeRecord(out.expand.vendor_id, 'shops');
    } else if (out.expand?.shop_id && !out.shops) {
      out.shops = normalizeRecord(out.expand.shop_id, 'shops');
    }
    const vendorCatHint =
      out.shops?.business_type || out.shops?.category || out.shops?.description || '';
    out.category = normalizeMarketCategory(out.category, out.name || out.title, vendorCatHint);
  }

  if (logicalTable === 'shops' || logicalTable === 'vendors') {
    if (!out.name && (out.shop_name || out.business_name)) {
      out.name = out.shop_name || out.business_name;
    }
  }

  if (logicalTable === 'orders') {
    if (out.vendor_id && !out.shop_id) out.shop_id = out.vendor_id;
    if (out.shop_id && !out.vendor_id) out.vendor_id = out.shop_id;
    if (typeof out.items === 'string') {
      try {
        out.items = JSON.parse(out.items);
      } catch {
        // keep string
      }
    }
  }

  if (logicalTable === 'users') {
    if (out.name && !out.full_name) out.full_name = out.name;
    if (out.full_name && !out.name) out.name = out.full_name;

    // Normalize PIN across transaction_pin, pin_hash, and pin fields
    const resolvedPin = String(out.transaction_pin || out.pin_hash || out.pin || '').trim();
    if (resolvedPin) {
      out.transaction_pin = resolvedPin;
      out.pin_hash = resolvedPin;
      out.pin = resolvedPin;
    }

    // Single Source of Truth: Paystack Dedicated Virtual Account fields (scrub any legacy test DVA)
    const rawPsNum = String(out.paystack_account_number || '').trim();
    const rawPsBank = String(out.paystack_bank_name || '').trim();
    const rawPsName = String(out.paystack_account_name || '').trim();
    const isLegacyPs =
      rawPsNum === '1238611546' ||
      rawPsBank.toLowerCase().includes('test bank') ||
      rawPsBank.toLowerCase() === 'test-bank' ||
      rawPsName.toLowerCase().includes('test-managed') ||
      rawPsName.toLowerCase().includes('test managed');
    const paystackNum = isLegacyPs ? '' : rawPsNum;
    const paystackBank = isLegacyPs ? '' : rawPsBank;
    const paystackName = isLegacyPs ? '' : rawPsName;
    out.paystack_account_number = paystackNum;
    out.paystack_bank_name = paystackBank;
    out.paystack_account_name = paystackName;
    if (paystackNum) {
      out.account_number = paystackNum;
      out.virtual_account_number = paystackNum;
    } else if (isLegacyPs) {
      out.account_number = '';
      out.virtual_account_number = '';
    }
  }

  return out;
}

function preparePayloadForPocketBase(
  payload: Record<string, any>,
  logicalTable: string,
  isInsert: boolean
): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(payload || {})) {
    if (v === undefined) continue;
    // PocketBase manages `created` and `updated` automatically
    if (k === 'created_at' || k === 'updated_at') continue;
    // Never pass a manual `id` (e.g. 36-char UUID) on insert/create — let PocketBase auto-generate its 15-char id
    if (isInsert && k === 'id') continue;
    out[k] = v;
  }

  if (logicalTable === 'products') {
    // Keep vendor_id & shop_id synchronized; ensure image_url is strictly TEXT (Cloudinary URL)
    if (out.shop_id && !out.vendor_id) out.vendor_id = String(out.shop_id);
    if (out.vendor_id && !out.shop_id) out.shop_id = String(out.vendor_id);
    if (out.image_url !== undefined && out.image_url !== null) {
      out.image_url = String(out.image_url);
    }
  }

  if (logicalTable === 'orders') {
    if (out.shop_id && !out.vendor_id) out.vendor_id = String(out.shop_id);
    if (out.vendor_id && !out.shop_id) out.shop_id = String(out.vendor_id);
  }

  if (logicalTable === 'users' && isInsert) {
    if (out.full_name && !out.name) out.name = out.full_name;
    if (out.password !== undefined) {
      const rawPass = String(out.password);
      out.password = rawPass;
      out.passwordConfirm = rawPass;
    }
    if (out.emailVisibility === undefined) out.emailVisibility = true;
  }

  return out;
}

function parseOrClause(clause: string): string {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  for (let i = 0; i < clause.length; i++) {
    const ch = clause[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());

  const translated = parts
    .map((part) => {
      const m = part.match(/^([a-zA-Z0-9_]+)\.(eq|neq|gt|gte|lt|lte|ilike|like|is)\.(.+)$/);
      if (!m) return '';
      const [, rawField, op, rawVal] = m;
      const field = mapSortField(rawField);
      const val = rawVal.replace(/^"|"$/g, '');
      if (op === 'eq') return `${field} = ${formatPbFilterLiteral(val)}`;
      if (op === 'neq') return `${field} != ${formatPbFilterLiteral(val)}`;
      if (op === 'gt') return `${field} > ${formatPbFilterLiteral(val)}`;
      if (op === 'gte') return `${field} >= ${formatPbFilterLiteral(val)}`;
      if (op === 'lt') return `${field} < ${formatPbFilterLiteral(val)}`;
      if (op === 'lte') return `${field} <= ${formatPbFilterLiteral(val)}`;
      if (op === 'ilike' || op === 'like') {
        const cleaned = val.replace(/^%+|%+$/g, '');
        return `${field} ~ ${formatPbFilterLiteral(cleaned)}`;
      }
      if (op === 'is') {
        if (val === 'null') return `${field} = ""`;
        if (val === 'true') return `${field} = true`;
        if (val === 'false') return `${field} = false`;
      }
      return '';
    })
    .filter(Boolean);

  if (translated.length === 0) return '';
  return translated.length === 1 ? translated[0] : `(${translated.join(' || ')})`;
}

export interface DbQueryResult<T = any> {
  data: T;
  error: { message: string; code?: string; status?: number } | null;
  count?: number | null;
}

class PocketBaseQueryBuilder implements PromiseLike<DbQueryResult<any>> {
  private logicalTable: string;
  private operation: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private selectClause = '*';
  private countMode: 'exact' | 'planned' | 'estimated' | null = null;
  private headOnly = false;
  private payload: any = null;
  private filters: string[] = [];
  private idFilter: string | null = null;
  private orderField: string | null = null;
  private orderAsc = true;
  private limitVal: number | null = null;
  private rangeStart: number | null = null;
  private rangeEnd: number | null = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

  constructor(table: string) {
    this.logicalTable = table;
  }

  select(columns = '*', options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }): this {
    this.selectClause = columns || '*';
    if (options?.count) this.countMode = options.count;
    if (options?.head) this.headOnly = true;
    return this;
  }

  insert(rows: Record<string, any> | Array<Record<string, any>>): this {
    this.operation = 'insert';
    this.payload = rows;
    return this;
  }

  update(values: Record<string, any>): this {
    this.operation = 'update';
    this.payload = values;
    return this;
  }

  upsert(
    rows: Record<string, any> | Array<Record<string, any>>,
    _options?: { onConflict?: string; ignoreDuplicates?: boolean }
  ): this {
    this.operation = 'upsert';
    this.payload = rows;
    return this;
  }

  delete(): this {
    this.operation = 'delete';
    return this;
  }

  eq(column: string, value: unknown): this {
    const field = mapSortField(column);
    if (field === 'id' && typeof value === 'string' && value.trim()) {
      this.idFilter = value.trim();
    }
    this.filters.push(`${field} = ${formatPbFilterLiteral(value)}`);
    return this;
  }

  neq(column: string, value: unknown): this {
    const field = mapSortField(column);
    this.filters.push(`${field} != ${formatPbFilterLiteral(value)}`);
    return this;
  }

  gt(column: string, value: unknown): this {
    const field = mapSortField(column);
    this.filters.push(`${field} > ${formatPbFilterLiteral(value)}`);
    return this;
  }

  gte(column: string, value: unknown): this {
    const field = mapSortField(column);
    this.filters.push(`${field} >= ${formatPbFilterLiteral(value)}`);
    return this;
  }

  lt(column: string, value: unknown): this {
    const field = mapSortField(column);
    this.filters.push(`${field} < ${formatPbFilterLiteral(value)}`);
    return this;
  }

  lte(column: string, value: unknown): this {
    const field = mapSortField(column);
    this.filters.push(`${field} <= ${formatPbFilterLiteral(value)}`);
    return this;
  }

  ilike(column: string, pattern: string): this {
    const field = mapSortField(column);
    const cleaned = String(pattern ?? '').replace(/^%+|%+$/g, '');
    this.filters.push(`${field} ~ ${formatPbFilterLiteral(cleaned)}`);
    return this;
  }

  like(column: string, pattern: string): this {
    return this.ilike(column, pattern);
  }

  in(column: string, values: unknown[]): this {
    const field = mapSortField(column);
    const list = Array.isArray(values) ? values.filter((v) => v !== undefined && v !== null && v !== '') : [];
    if (list.length === 0) {
      this.filters.push('id = "__empty_in_list__"');
      return this;
    }
    const expr = list.map((v) => `${field} = ${formatPbFilterLiteral(v)}`).join(' || ');
    this.filters.push(`(${expr})`);
    return this;
  }

  is(column: string, value: null | boolean): this {
    const field = mapSortField(column);
    if (value === null) {
      this.filters.push(`${field} = ""`);
    } else {
      this.filters.push(`${field} = ${value ? 'true' : 'false'}`);
    }
    return this;
  }

  not(column: string, operator: string, value: unknown): this {
    const field = mapSortField(column);
    if (operator === 'is' && value === null) {
      this.filters.push(`${field} != ""`);
    } else if (operator === 'eq') {
      this.filters.push(`${field} != ${formatPbFilterLiteral(value)}`);
    } else if (operator === 'in' && Array.isArray(value) && value.length > 0) {
      const expr = value.map((v) => `${field} != ${formatPbFilterLiteral(v)}`).join(' && ');
      this.filters.push(`(${expr})`);
    }
    return this;
  }

  or(clause: string): this {
    const parsed = parseOrClause(clause);
    if (parsed) this.filters.push(parsed);
    return this;
  }

  order(column: string, options?: { ascending?: boolean }): this {
    this.orderField = mapSortField(column);
    this.orderAsc = options?.ascending !== false;
    return this;
  }

  limit(count: number): this {
    this.limitVal = Math.max(1, count);
    return this;
  }

  range(from: number, to: number): this {
    this.rangeStart = Math.max(0, from);
    this.rangeEnd = Math.max(from, to);
    return this;
  }

  single(): this {
    this.singleMode = 'single';
    return this;
  }

  maybeSingle(): this {
    this.singleMode = 'maybeSingle';
    return this;
  }

  private buildFilterString(): string {
    return this.filters.filter(Boolean).join(' && ');
  }

  private async runWithCollectionFallback<R>(
    fn: (client: PocketBase, collectionName: string) => Promise<R>
  ): Promise<{ ok: true; value: R; collection: string } | { ok: false; error: any }> {
    const candidates = getCandidateCollections(this.logicalTable);
    let lastErr: any = null;
    for (const col of candidates) {
      try {
        const value = await runPbRequest((client) => fn(client, col));
        resolvedCollectionCache.set(this.logicalTable, col);
        missingCollectionsCache.delete(this.logicalTable);
        return { ok: true, value, collection: col };
      } catch (err: any) {
        lastErr = err;
        const status = Number(err?.status || err?.response?.code || 0);
        if (status === 404 && candidates.length > 1) {
          continue;
        }
        break;
      }
    }
    const status = Number(lastErr?.status || lastErr?.response?.code || 0);
    if (status === 404) {
      missingCollectionsCache.add(this.logicalTable);
    }
    return { ok: false, error: lastErr };
  }

  private async execute(): Promise<DbQueryResult<any>> {
    try {
      const filterStr = this.buildFilterString();

      // ---- SELECT ----
      if (this.operation === 'select') {
        const perPage =
          this.rangeStart !== null && this.rangeEnd !== null
            ? Math.max(1, this.rangeEnd - this.rangeStart + 1)
            : this.limitVal ?? (this.singleMode !== 'none' ? 1 : 100);

        const page =
          this.rangeStart !== null && perPage > 0
            ? Math.floor(this.rangeStart / perPage) + 1
            : 1;

        const sortStr = this.orderField
          ? `${this.orderAsc ? '' : '-'}${this.orderField}`
          : undefined;

        const queryParams: Record<string, any> = {};
        if (filterStr) queryParams.filter = filterStr;
        if (sortStr) queryParams.sort = sortStr;

        const res = await this.runWithCollectionFallback(async (client, col) => {
          try {
            return await client.collection(col).getList(page, Math.min(perPage, 200), queryParams);
          } catch (err: any) {
            const status = Number(err?.status || err?.response?.code || 0);
            // PocketBase v0.23+ returns HTTP 400 when sorting by a field (such as `created`)
            // that is not defined on the collection schema. Retry cleanly without `sort`.
            if (status === 400 && queryParams.sort) {
              const retryParams = { ...queryParams };
              delete retryParams.sort;
              return await client
                .collection(col)
                .getList(page, Math.min(perPage, 200), retryParams);
            }
            throw err;
          }
        });

        if (!res.ok) {
          const errStatus = Number(res.error?.status || 0);
          const errMsg = formatPocketBaseError(res.error, 'Query');
          if (errStatus === 404) {
            if (this.singleMode === 'maybeSingle') {
              return { data: null, error: null, count: 0 };
            }
            return {
              data: this.singleMode === 'single' ? null : [],
              error: { message: errMsg, code: 'PGRST205', status: 404 },
              count: 0,
            };
          }
          return {
            data: this.singleMode !== 'none' ? null : [],
            error: { message: errMsg, status: errStatus },
            count: 0,
          };
        }

        const listResult = res.value;
        const normalized = (listResult.items || []).map((r: any) =>
          normalizeRecord(r, this.logicalTable)
        );

        // If products query requested joined shop info `shops(...)`, batch hydrate vendor records once
        if (
          this.logicalTable === 'products' &&
          this.selectClause.includes('shops') &&
          normalized.length > 0
        ) {
          const shopIds = Array.from(
            new Set(
              normalized
                .map((p: any) =>
                  String(
                    p.shop_id || p.vendor_id || (typeof p.vendor === 'string' ? p.vendor : '') || ''
                  ).trim()
                )
                .filter(Boolean)
            )
          );
          if (shopIds.length > 0) {
            const shopFilter = shopIds
              .map((sid) => `id = ${formatPbFilterLiteral(sid)}`)
              .join(' || ');
            const shopLookup = await new PocketBaseQueryBuilder('shops')
              .select('*')
              .limit(shopIds.length)
              .executeWithRawFilter(shopFilter);
            const shopMap = new Map<string, any>();
            if (Array.isArray(shopLookup.data)) {
              shopLookup.data.forEach((s: any) => {
                if (s?.id) shopMap.set(String(s.id), s);
                if (s?.name) shopMap.set(`name:${String(s.name).trim().toLowerCase()}`, s);
              });
            }
            normalized.forEach((p: any) => {
              const sid = String(
                p.shop_id || p.vendor_id || (typeof p.vendor === 'string' ? p.vendor : '') || ''
              ).trim();
              if (sid) {
                const matched = shopMap.get(sid) || shopMap.get(`name:${sid.toLowerCase()}`);
                if (matched) p.shops = matched;
              }
            });
          }
        }

        if (this.headOnly) {
          return {
            data: null,
            error: null,
            count: listResult.totalItems ?? normalized.length,
          };
        }

        if (this.singleMode === 'single') {
          if (normalized.length === 0) {
            return {
              data: null,
              error: { message: 'Record not found', code: 'PGRST116', status: 404 },
              count: 0,
            };
          }
          return { data: normalized[0], error: null, count: listResult.totalItems };
        }

        if (this.singleMode === 'maybeSingle') {
          return {
            data: normalized[0] ?? null,
            error: null,
            count: listResult.totalItems,
          };
        }

        return {
          data: normalized,
          error: null,
          count: this.countMode ? listResult.totalItems : undefined,
        };
      }

      // ---- INSERT / UPSERT ----
      if (this.operation === 'insert' || this.operation === 'upsert') {
        const items = Array.isArray(this.payload) ? this.payload : [this.payload];
        const saved: any[] = [];

        for (const item of items) {
          const rawUpsertId =
            this.operation === 'upsert' && item?.id !== undefined && item?.id !== null
              ? String(item.id).trim()
              : '';
          const canUpdateById = Boolean(rawUpsertId && /^[a-z0-9]{15}$/i.test(rawUpsertId));
          const body = preparePayloadForPocketBase(item, this.logicalTable, true);
          const attemptWrite = () =>
            this.runWithCollectionFallback(async (client, col) => {
              if (this.operation === 'upsert' && canUpdateById) {
                try {
                  return await client.collection(col).update(rawUpsertId, body);
                } catch {
                  return await client.collection(col).create(body);
                }
              }
              return await client.collection(col).create(body);
            });

          let res = await attemptWrite();

          // Auto-create missing PocketBase `transactions` collection on 404 and retry immediately
          if (!res.ok && this.logicalTable === 'transactions' && Number(res.error?.status || 0) === 404) {
            const ensureRes = await pbEnsureTransactionsCollection({ forceCheck: true });
            if (ensureRes.ready) {
              res = await attemptWrite();
            }
          }

          if (!res.ok) {
            const errData = res.error?.response?.data || {};
            const rawMsg = formatPocketBaseError(res.error, 'Save');
            const isDup =
              /unique|already exists|already registered|duplicate/i.test(rawMsg) ||
              Object.values(errData).some((v: any) => v?.code === 'validation_not_unique');
            return {
              data: null,
              error: {
                message: rawMsg,
                code: isDup ? '23505' : String(res.error?.status || ''),
                status: Number(res.error?.status || 400),
              },
            };
          }

          saved.push(normalizeRecord(res.value, this.logicalTable));
        }

        invalidateCatalogCacheForTable(this.logicalTable);

        if (this.singleMode !== 'none' || !Array.isArray(this.payload)) {
          return {
            data: this.singleMode !== 'none' ? saved[0] ?? null : saved,
            error: null,
          };
        }
        return { data: saved, error: null };
      }

      // ---- UPDATE ----
      if (this.operation === 'update') {
        const body = preparePayloadForPocketBase(this.payload, this.logicalTable, false);
        const targetIds: string[] = [];

        if (this.idFilter && this.filters.length === 1) {
          targetIds.push(this.idFilter);
        } else {
          const foundRes = await this.runWithCollectionFallback(async (client, col) =>
            client.collection(col).getList(1, 100, filterStr ? { filter: filterStr } : {})
          );
          if (!foundRes.ok) {
            return {
              data: null,
              error: {
                message: formatPocketBaseError(foundRes.error, 'Lookup'),
                status: Number(foundRes.error?.status || 400),
              },
            };
          }
          (foundRes.value.items || []).forEach((r: any) => {
            if (r?.id) targetIds.push(String(r.id));
          });
        }

        const updated: any[] = [];
        for (const id of targetIds) {
          const updRes = await this.runWithCollectionFallback(async (client, col) =>
            client.collection(col).update(id, body)
          );
          if (!updRes.ok) {
            return {
              data: null,
              error: {
                message: formatPocketBaseError(updRes.error, 'Update'),
                status: Number(updRes.error?.status || 400),
              },
            };
          }
          updated.push(normalizeRecord(updRes.value, this.logicalTable));
        }

        invalidateCatalogCacheForTable(this.logicalTable);

        if (this.singleMode !== 'none') {
          return { data: updated[0] ?? null, error: null };
        }
        return { data: updated, error: null };
      }

      // ---- DELETE ----
      if (this.operation === 'delete') {
        const targetIds: string[] = [];
        if (this.idFilter && this.filters.length === 1) {
          targetIds.push(this.idFilter);
        } else {
          const foundRes = await this.runWithCollectionFallback(async (client, col) =>
            client.collection(col).getList(1, 100, filterStr ? { filter: filterStr } : {})
          );
          if (!foundRes.ok) {
            return {
              data: null,
              error: {
                message: formatPocketBaseError(foundRes.error, 'Lookup'),
                status: Number(foundRes.error?.status || 400),
              },
            };
          }
          (foundRes.value.items || []).forEach((r: any) => {
            if (r?.id) targetIds.push(String(r.id));
          });
        }

        for (const id of targetIds) {
          const delRes = await this.runWithCollectionFallback(async (client, col) =>
            client.collection(col).delete(id)
          );
          if (!delRes.ok) {
            return {
              data: null,
              error: {
                message: formatPocketBaseError(delRes.error, 'Delete'),
                status: Number(delRes.error?.status || 400),
              },
            };
          }
        }

        invalidateCatalogCacheForTable(this.logicalTable);
        return { data: targetIds.map((id) => ({ id })), error: null };
      }

      return { data: null, error: null };
    } catch (err: any) {
      return {
        data: this.singleMode !== 'none' ? null : [],
        error: { message: formatPocketBaseError(err, 'PocketBase request') },
      };
    }
  }

  private async executeWithRawFilter(rawFilter: string): Promise<DbQueryResult<any[]>> {
    this.filters = rawFilter ? [rawFilter] : [];
    return this.execute();
  }

  then<TResult1 = DbQueryResult<any>, TResult2 = never>(
    onfulfilled?: ((value: DbQueryResult<any>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

interface RealtimeSubscriptionHandle {
  table?: string;
  unsubscribe?: () => void;
  on: (
    event: string,
    opts: { event?: string; schema?: string; table?: string; filter?: string },
    callback: (payload: any) => void
  ) => RealtimeSubscriptionHandle;
  subscribe: () => RealtimeSubscriptionHandle;
}

/**
 * PocketBase-backed database client (`db.from(...)`),
 * native PocketBase Auth (`db.auth`), and PocketBase SSE realtime subscriptions (`db.channel`).
 */
export const pbDb = {
  from(table: string): PocketBaseQueryBuilder {
    return new PocketBaseQueryBuilder(table);
  },

  auth: {
    async signInWithPassword(identity: string, password: string) {
      const res = await pbLoginWithPassword(identity, password);
      if (res.success && res.record) {
        return { data: { user: res.record }, error: null };
      }
      return { data: { user: null }, error: { message: res.error || 'Invalid credentials' } };
    },

    async signInWithOtp(_params: { email?: string; options?: Record<string, any> }) {
      // OTP emails are sent via EmailJS; PocketBase handles password updates directly
      return { data: {}, error: null };
    },

    async signOut() {
      pb.authStore.clear();
      return { error: null };
    },

    async updateUser(attrs: { password?: string; email?: string }) {
      const activeId = pb.authStore.record?.id;
      if (!activeId) return { data: null, error: null };
      try {
        const updateBody: Record<string, any> = {};
        if (attrs.password) {
          updateBody.password = attrs.password;
          updateBody.passwordConfirm = attrs.password;
        }
        if (attrs.email) updateBody.email = attrs.email;
        const updated = await runPbRequest((client) =>
          client.collection('users').update(activeId, updateBody)
        );
        return { data: { user: normalizeRecord(updated, 'users') }, error: null };
      } catch (err: any) {
        return { data: null, error: { message: formatPocketBaseError(err, 'Update user') } };
      }
    },
  },

  channel(_channelName: string): RealtimeSubscriptionHandle {
    const subscriptions: Array<{ table: string; callback: (payload: any) => void }> = [];
    const unsubs: Array<() => void> = [];

    const handle: RealtimeSubscriptionHandle = {
      on(_event, opts, callback) {
        if (opts?.table) {
          subscriptions.push({ table: opts.table, callback });
        }
        return handle;
      },
      subscribe() {
        for (const sub of subscriptions) {
          const targetCol = getCandidateCollections(sub.table)[0];
          pb.collection(targetCol)
            .subscribe('*', (e) => {
              sub.callback({
                eventType: e.action?.toUpperCase(),
                new: normalizeRecord(e.record, sub.table),
                old: normalizeRecord(e.record, sub.table),
              });
            })
            .then((unsub) => {
              unsubs.push(() => {
                try {
                  unsub();
                } catch {
                  // ignore cleanup errors
                }
              });
            })
            .catch(() => {
              // Collection may not support realtime or doesn't exist yet
            });
        }
        return handle;
      },
      unsubscribe() {
        unsubs.forEach((fn) => fn());
        unsubs.length = 0;
      },
    };
    return handle;
  },

  removeChannel(channel: RealtimeSubscriptionHandle | null | undefined) {
    try {
      channel?.unsubscribe?.();
    } catch {
      // ignore
    }
  },

  async rpc(_fnName: string, _args?: Record<string, any>): Promise<DbQueryResult<null>> {
    return {
      data: null,
      error: { message: 'RPC not used on PocketBase backend', code: 'PB_NO_RPC' },
    };
  },
};

/**
 * Single source of truth for user wallet balance from PocketBase `users.wallet_balance`
 * and `transactions` ledger (including active `Escrow Held` / `shop_order` / `pending_escrow` debits).
 */
export function calculateBalanceFromTransactions(
  txs: any[],
  dbWalletBal?: number | null
): number {
  const hasDbWallet =
    dbWalletBal !== undefined &&
    dbWalletBal !== null &&
    Number.isFinite(Number(dbWalletBal));
  const safeDbWallet = hasDbWallet ? Math.max(0, Number(dbWalletBal)) : 0;

  if (!Array.isArray(txs) || txs.length === 0) {
    return safeDbWallet;
  }

  const normalizeRefToken = (val: unknown): string =>
    String(val || '')
      .trim()
      .toUpperCase()
      .replace(/^REFUND-(SELLER-)?/, '')
      .replace(/^CANCEL-(SELLER-)?/, '')
      .replace(/^INV-/, '');

  const extractOrderRefTokens = (row: any): string[] => {
    const out: string[] = [];
    const push = (v: unknown) => {
      const tk = normalizeRefToken(v);
      if (tk && tk.length >= 4) out.push(tk);
    };
    push(row?.idempotency_key);
    push(row?.reference);
    push(row?.order_id);
    const det = String(row?.details || '');
    const desc = String(row?.description || '');
    const combinedText = `${det} ${desc}`;
    const matches = combinedText.match(/(?:INV|ORD|MKT|NZ)-[A-Z0-9-]+/gi) || [];
    for (const m of matches) push(m);
    return Array.from(new Set(out));
  };

  const isSellerInfoRow = (row: any): boolean => {
    const txType = String(row?.type || '').trim().toLowerCase();
    const refUpper = String(row?.reference || '').trim().toUpperCase();
    return (
      txType === 'seller_escrow_refund' ||
      txType === 'shop_escrow_released' ||
      txType === 'order_cancelled' ||
      txType === 'order cancelled by you' ||
      refUpper.startsWith('REFUND-SELLER-') ||
      refUpper.startsWith('CANCEL-SELLER-') ||
      refUpper.startsWith('RELEASE-ADMIN-')
    );
  };

  const isBuyerPositiveRefundRow = (row: any): boolean => {
    if (isSellerInfoRow(row)) return false;
    const statusLower = String(row?.status || '').trim().toLowerCase();
    if (
      statusLower === 'failed' ||
      statusLower === 'cancelled' ||
      statusLower === 'canceled' ||
      statusLower === 'rolled_back' ||
      statusLower === 'rejected' ||
      statusLower === 'void'
    ) {
      return false;
    }
    const txType = String(row?.type || '').trim().toLowerCase();
    const service = String(row?.service || '').trim().toLowerCase();
    const refUpper = String(row?.reference || '').trim().toUpperCase();
    const amt = Number(row?.amount || 0);
    return (
      Number.isFinite(amt) &&
      amt > 0 &&
      (txType === 'escrow_refund' ||
        txType === 'refund' ||
        txType.includes('escrow refund') ||
        service.startsWith('escrow refund') ||
        refUpper.startsWith('REFUND-'))
    );
  };

  // Pass 1: Deduplicate Buyer positive escrow refunds by order/reference token so duplicate rows NEVER double-credit
  const countedRefundIndices = new Set<number>();
  const refundedTokens = new Set<string>();
  const refundAmountPool = new Map<number, number>();

  for (let idx = 0; idx < txs.length; idx++) {
    const t = txs[idx];
    if (!isBuyerPositiveRefundRow(t)) continue;
    const amt = Math.abs(Number(t.amount || 0));
    const tokens = extractOrderRefTokens(t);
    const alreadyCounted = tokens.length > 0 && tokens.some((tk) => refundedTokens.has(tk));
    if (alreadyCounted) {
      continue;
    }
    countedRefundIndices.add(idx);
    tokens.forEach((tk) => refundedTokens.add(tk));
    const roundedAmt = Math.round(amt);
    refundAmountPool.set(roundedAmt, (refundAmountPool.get(roundedAmt) || 0) + 1);
  }

  let totalCredits = 0;
  let totalDebits = 0;

  // Pass 2: Sum credits & debits using the canonical ledger equation:
  // Balance = Sum(Fund Wallet) + Sum(Unique Positive Refunds) - Sum(Escrow Held / Paid Orders / Other Debits)
  for (let idx = 0; idx < txs.length; idx++) {
    const t = txs[idx];
    if (isSellerInfoRow(t)) continue;

    const statusLower = String(t.status || '').trim().toLowerCase();
    const txType = String(t.type || '').trim().toLowerCase();
    const service = String(t.service || '').trim().toLowerCase();
    const details = String(t.details || '').trim().toLowerCase();
    const refUpper = String(t.reference || '').trim().toUpperCase();
    const amt = Number(t.amount || 0);
    if (!Number.isFinite(amt) || amt === 0) continue;

    // Never allow a negative or cancelled refund entry to mutate wallet balance
    const isAnyRefundLike =
      txType === 'escrow_refund' ||
      txType === 'refund' ||
      txType.includes('escrow refund') ||
      service.startsWith('escrow refund') ||
      refUpper.startsWith('REFUND-');

    if (isAnyRefundLike) {
      if (countedRefundIndices.has(idx)) {
        totalCredits += Math.abs(amt);
      }
      continue;
    }

    // Cancelled original escrow/order debits: when a matching positive refund credit exists,
    // the original debit MUST remain in totalDebits so (-debit) + (+refund) nets strictly to 0!
    if (
      statusLower === 'cancelled' ||
      statusLower === 'canceled' ||
      statusLower === 'escrow refunded'
    ) {
      const isDepositLike =
        txType === 'deposit' || txType === 'wallet_funding' || txType === 'shop_withdraw_credit' || txType === 'credit';
      if (isDepositLike) continue;

      const tokens = extractOrderRefTokens(t);
      const roundedAmt = Math.round(Math.abs(amt));
      const matchedByToken = tokens.some((tk) => refundedTokens.has(tk));
      const poolCount = refundAmountPool.get(roundedAmt) || 0;
      if (matchedByToken || poolCount > 0) {
        if (poolCount > 0) {
          refundAmountPool.set(roundedAmt, poolCount - 1);
        }
        totalDebits += Math.abs(amt);
      }
      continue;
    }

    const txWallet = String((t as any)?.wallet || t.metadata?.wallet || '').trim().toLowerCase();
    const metaSource = String(t.metadata?.source || '').trim().toLowerCase();
    if (txWallet === 'easybuy' || txWallet === 'bonus' || txWallet === 'commission') {
      continue;
    }

    if (
      statusLower === 'failed' ||
      statusLower === 'rolled_back' ||
      statusLower === 'rejected' ||
      statusLower === 'void'
    ) {
      continue;
    }

    const explicitDir = String(t.direction || '').trim().toUpperCase();
    const metaSwapDir = String(t.metadata?.swap_direction || t.metadata?.direction || '').trim().toLowerCase();

    if (
      txType === 'deposit' ||
      txType === 'wallet_funding' ||
      txType === 'shop_withdraw_credit' ||
      txType === 'credit' ||
      txType === 'transfer_in' ||
      txType === 'wallet_swap_in'
    ) {
      totalCredits += Math.abs(amt);
      continue;
    }

    if (txType === 'wallet_swap') {
      const isCreditSwap =
        explicitDir === 'CREDIT' ||
        metaSwapDir === 'easybuy_to_vtu' ||
        (explicitDir === '' && /easybuy\s*(?:→|->|to)\s*vtu/.test(`${service} ${details}`));
      if (isCreditSwap) totalCredits += Math.abs(amt);
      else totalDebits += Math.abs(amt);
      continue;
    }

    if (txType === 'referral_signup') {
      continue;
    }

    if (txType === 'referral_bonus') {
      if (service.includes('transfer')) {
        totalCredits += Math.abs(amt);
      }
      continue;
    }

    if (txType === 'naznet p2p' || txType === 'p2p_transfer') {
      const isCredit =
        explicitDir === 'CREDIT' ||
        (amt > 0 &&
          (service.includes('received') ||
            service.includes('credit') ||
            details.startsWith('received')));
      if (isCredit) totalCredits += Math.abs(amt);
      else totalDebits += Math.abs(amt);
      continue;
    }

    if (txType === 'adjustment') {
      const isCreditAdj = explicitDir === 'CREDIT' || (explicitDir === '' && amt > 0);
      if (isCreditAdj) totalCredits += Math.abs(amt);
      else totalDebits += Math.abs(amt);
      continue;
    }

    if (txType === 'easybuy_payment') {
      const paidFromEasyBuyWallet =
        txWallet === 'easybuy' ||
        [
          'scheduled_check',
          'monnify_webhook',
          'swap_in',
          'admin_credit',
          'easybuy_wallet',
          'easybuy_auto_deduct',
          'manual_easybuy',
        ].includes(metaSource);
      if (!paidFromEasyBuyWallet) {
        totalDebits += Math.abs(amt);
      }
      continue;
    }

    if (
      txType === 'sale' ||
      txType === 'data' ||
      txType === 'airtime' ||
      txType === 'cable' ||
      txType === 'electricity' ||
      txType === 'exam' ||
      txType === 'exam_pin' ||
      txType === 'water' ||
      txType === 'purchase' ||
      txType === 'transfer' ||
      txType === 'transfer_out' ||
      txType === 'wallet_swap_out' ||
      txType === 'bank transfer' ||
      txType === 'bank_transfer' ||
      txType === 'withdrawal' ||
      txType === 'shop_order' ||
      txType === 'escrow held' ||
      txType === 'escrow_held' ||
      txType === 'escrow' ||
      txType === 'escrow_payment' ||
      txType === 'market_order' ||
      txType === 'invoice' ||
      amt < 0
    ) {
      totalDebits += Math.abs(amt);
      continue;
    }
  }

  // If user has no deposit credits in `transactions` (e.g. balance seeded directly on `users.wallet_balance`),
  // trust the PocketBase `users.wallet_balance` value directly.
  if (totalCredits === 0 && hasDbWallet) {
    return safeDbWallet;
  }

  return Math.max(0, totalCredits - totalDebits);
}

export async function fetchUserCalculatedBalance(userId: string): Promise<number> {
  if (!userId) return 0;

  const currentAuthId = pb.authStore.record?.id ? String(pb.authStore.record.id) : '';
  const isCrossUser = !currentAuthId || currentAuthId !== userId;
  const adminClient = isCrossUser ? await getAdminPocketBase() : null;

  let userRow: any = null;
  let txs: any[] = [];

  if (isCrossUser && adminClient) {
    const [rawUser, rawTxList] = await Promise.all([
      runAdminPbRequest(adminClient, (c) => c.collection('users').getOne(userId)).catch(() => null),
      runAdminPbRequest(adminClient, (c) =>
        c.collection('transactions').getFullList({
          filter: `user_id="${escapePbFilterValue(userId)}"`,
          sort: 'created',
        })
      ).catch(() => []),
    ]);
    userRow = rawUser ? normalizeRecord(rawUser, 'users') : null;
    txs = Array.isArray(rawTxList) ? rawTxList.map((r) => normalizeRecord(r, 'transactions')) : [];
  } else {
    const [uRow, txRes] = await Promise.all([
      pbFetchUserRecord(userId).catch(() => null),
      pbDb
        .from('transactions')
        .select('id, type, service, details, description, amount, status, reference, order_id, idempotency_key, created')
        .eq('user_id', userId),
    ]);
    userRow = uRow;
    txs = !txRes.error && Array.isArray(txRes.data) ? txRes.data : [];
  }

  const rawDbWallet = userRow?.wallet_balance;
  const hasDbWallet =
    rawDbWallet !== undefined &&
    rawDbWallet !== null &&
    rawDbWallet !== '' &&
    Number.isFinite(Number(rawDbWallet));
  const dbWalletBal = hasDbWallet ? Math.max(0, Number(rawDbWallet)) : null;

  return calculateBalanceFromTransactions(txs, dbWalletBal);
}

/**
 * Generate a cryptographically-random 10-digit account number starting with '78'
 * and verify uniqueness against PocketBase `users` collection.
 */
function generateRandom78AccountNumber(): string {
  let digits = '';
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(2);
      crypto.getRandomValues(buf);
      const num = (buf[0] % 90000000) + 10000000;
      digits = String(num).slice(0, 8);
    }
  } catch {
    // fallback below
  }
  if (digits.length !== 8) {
    digits = String(Math.floor(10000000 + Math.random() * 90000000)).slice(0, 8);
  }
  const candidate = `78${digits}`;
  return candidate === '7800000000' ? `78${String(Math.floor(10000001 + Math.random() * 89999998)).slice(0, 8)}` : candidate;
}

export async function generateUniquePocketBaseAccountNumber(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = generateRandom78AccountNumber();
    try {
      const check = await runPbRequest(async (client) => {
        try {
          return await client.collection('users').getList(1, 1, {
            filter: `account_number = ${formatPbFilterLiteral(candidate)} || virtual_account_number = ${formatPbFilterLiteral(candidate)}`,
          });
        } catch (err: any) {
          const status = Number(err?.status ?? 0);
          if (status === 400) {
            return await client.collection('users').getList(1, 1, {
              filter: `account_number = ${formatPbFilterLiteral(candidate)}`,
            });
          }
          throw err;
        }
      });
      if (!check.items || check.items.length === 0) {
        return candidate;
      }
    } catch {
      // If unauthenticated listRule blocks reading users during signup, return the random candidate
      return candidate;
    }
  }
  return generateRandom78AccountNumber();
}

// ============================================================================
// UNIQUE 6-DIGIT REFERRAL CODE GENERATION (`NAZ-100000` - `NAZ-999999`)
// ============================================================================

export function isValidSixDigitReferralCode(code?: string | null): boolean {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean || clean === 'NAZ-0000' || clean === 'NAZ-000000') return false;
  return /^NAZ-[1-9]\d{5}$/.test(clean);
}

export function generateRandom6DigitReferralCode(): string {
  try {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      const num = 100000 + (buf[0] % 900000);
      return `NAZ-${num}`;
    }
  } catch {
    // fallback to Math.random
  }
  const num = Math.floor(100000 + Math.random() * 900000);
  return `NAZ-${num}`;
}

/**
 * Generate a unique 6-digit referral code (`NAZ-XXXXXX`, 100000-999999) verified
 * against the PocketBase `users` collection (using admin client when available,
 * falling back to normal client) so no two users share a code.
 */
export async function generateUniquePocketBaseReferralCode(): Promise<string> {
  const adminClient = await getAdminPocketBase().catch(() => null);

  for (let attempt = 0; attempt < 15; attempt++) {
    const candidate = generateRandom6DigitReferralCode();
    const filterExpr = `referral_code = ${formatPbFilterLiteral(candidate)}`;

    try {
      if (adminClient) {
        const check = await runAdminPbRequest(adminClient, (client) =>
          client.collection('users').getList(1, 1, { filter: filterExpr })
        );
        if (!check.items || check.items.length === 0) {
          return candidate;
        }
        continue;
      }

      const check = await runPbRequest((client) =>
        client.collection('users').getList(1, 1, { filter: filterExpr })
      );
      if (!check.items || check.items.length === 0) {
        return candidate;
      }
    } catch {
      // If unauthenticated listRule blocks reading users during signup, return the random 6-digit candidate
      return candidate;
    }
  }
  return generateRandom6DigitReferralCode();
}

// ============================================================================
// AUTOMATIC POCKETBASE USERS SCHEMA PROVISIONING (`transaction_pin` & `account_number`)
// ============================================================================

export const PB_SUPERUSER_TOKEN_STORAGE_KEY = 'naznet_pb_su_token_v1';
export const PB_USERS_SCHEMA_READY_STORAGE_KEY = 'naznet_pb_users_fields_ready_v1';

let inMemoryPbSuperuserToken: string | null = null;
let usersSchemaVerifiedInSession = false;
let ensureUsersSchemaInFlight: Promise<EnsureUsersSchemaResult> | null = null;

export interface EnsureUsersSchemaResult {
  ready: boolean;
  createdFields: string[];
  needsAdminAuth: boolean;
  retrying?: boolean;
  error?: string;
}

export function getSavedPbSuperuserToken(): string | null {
  if (inMemoryPbSuperuserToken) return inMemoryPbSuperuserToken;
  try {
    const stored =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(PB_SUPERUSER_TOKEN_STORAGE_KEY)
        : null;
    if (stored && stored.trim()) {
      inMemoryPbSuperuserToken = stored.trim();
      return inMemoryPbSuperuserToken;
    }
  } catch {
    // ignore storage access errors
  }
  return null;
}

export function savePbSuperuserToken(token: string): void {
  const clean = String(token || '').trim();
  if (!clean) return;
  inMemoryPbSuperuserToken = clean;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PB_SUPERUSER_TOKEN_STORAGE_KEY, clean);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function clearPbSuperuserToken(): void {
  inMemoryPbSuperuserToken = null;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(PB_SUPERUSER_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

export function isUsersSchemaMarkedReady(): boolean {
  if (usersSchemaVerifiedInSession) return true;
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(PB_USERS_SCHEMA_READY_STORAGE_KEY) === 'true';
    }
  } catch {
    // ignore
  }
  return false;
}

function markUsersSchemaReady(): void {
  usersSchemaVerifiedInSession = true;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PB_USERS_SCHEMA_READY_STORAGE_KEY, 'true');
    }
  } catch {
    // ignore
  }
}

function resetUsersSchemaReadyFlag(): void {
  usersSchemaVerifiedInSession = false;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(PB_USERS_SCHEMA_READY_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

function recordHasRequiredUserFields(rec: any): boolean {
  if (!rec || typeof rec !== 'object') return false;
  return (
    Object.prototype.hasOwnProperty.call(rec, 'transaction_pin') &&
    Object.prototype.hasOwnProperty.call(rec, 'account_number') &&
    Object.prototype.hasOwnProperty.call(rec, 'referral_code') &&
    Object.prototype.hasOwnProperty.call(rec, 'referred_by')
  );
}

/**
 * Low-level PocketBase REST helper with automatic same-origin `/api/pb` proxy fallback.
 */
async function pbRawApiFetch(
  apiPath: string,
  init: RequestInit = {},
  tokenOverride?: string | null
): Promise<{ ok: boolean; status: number; data: any; rawText: string }> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (init.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (tokenOverride) {
    headers.Authorization = `Bearer ${tokenOverride}`;
  }

  const doFetch = async (baseUrl: string) => {
    const res = await fetch(`${baseUrl}${apiPath}`, { ...init, headers });
    const rawText = await res.text();
    let data: any = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data, rawText };
  };

  try {
    return await doFetch(POCKETBASE_URL);
  } catch {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return await doFetch(`${window.location.origin}/api/pb`);
    }
    throw new Error(`Cannot reach PocketBase at ${POCKETBASE_URL}`);
  }
}

/**
 * Authenticate as PocketBase Superuser (supports PB v0.23+ `_superusers` and legacy `admins`).
 * Saves the verified superuser token securely so the user is never prompted again.
 */
export async function pbAuthenticateSuperuser(
  email: string,
  password: string
): Promise<{ success: boolean; token?: string; error?: string }> {
  const identity = email.trim();
  const pwd = password.trim();
  if (!identity || !pwd) {
    return { success: false, error: 'Please enter PocketBase Admin email and password.' };
  }

  const endpoints = [
    '/api/collections/_superusers/auth-with-password',
    '/api/admins/auth-with-password',
  ];

  let lastError = 'Invalid PocketBase Admin email or password.';
  for (const ep of endpoints) {
    try {
      const res = await pbRawApiFetch(
        ep,
        {
          method: 'POST',
          body: JSON.stringify({ identity, password: pwd }),
        },
        null
      );
      if (res.ok && res.data?.token) {
        const token = String(res.data.token);
        savePbSuperuserToken(token);
        return { success: true, token };
      }
      if (res.data?.message) {
        lastError = String(res.data.message);
      }
    } catch (err: any) {
      lastError = err?.message || lastError;
    }
  }
  return { success: false, error: lastError };
}

/**
 * Automatically ensure PocketBase `users` collection has `transaction_pin` (Text)
 * and `account_number` (Text) fields without requiring manual PocketBase Admin visits.
 *
 * Strategy:
 *  1. Fast path: if already verified or current user record already contains both fields, return ready (0 calls).
 *  2. If a PocketBase Superuser token is saved (from Seed Markets, Migration, or one-time PIN allow popup),
 *     call `GET /api/collections/users` and `PATCH /api/collections/users` to add any missing Text fields.
 *  3. Try server-side `/api/pb-setup/ensure-users-fields` (uses server-configured PocketBase Admin env vars if set).
 *  4. Probe a `users` record to see if the fields already exist publicly.
 *  5. If superuser permission is still required, return `{ ready: false, needsAdminAuth: true }` so the
 *     one-time "Allow PocketBase Admin to setup PIN" popup can authorize once.
 */
export async function pbEnsureUsersSchemaFields(options?: {
  superuserToken?: string;
  forceCheck?: boolean;
}): Promise<EnsureUsersSchemaResult> {
  const forceCheck = Boolean(options?.forceCheck);

  if (!forceCheck && usersSchemaVerifiedInSession) {
    return { ready: true, createdFields: [], needsAdminAuth: false };
  }

  // Fast zero-network check: if PocketBase auth record already returns both fields, schema is already ready!
  if (!forceCheck && pb.authStore.record && recordHasRequiredUserFields(pb.authStore.record)) {
    markUsersSchemaReady();
    return { ready: true, createdFields: [], needsAdminAuth: false };
  }

  if (ensureUsersSchemaInFlight && !options?.superuserToken) {
    return ensureUsersSchemaInFlight;
  }

  const run = async (): Promise<EnsureUsersSchemaResult> => {
    const token = (options?.superuserToken || getSavedPbSuperuserToken() || '').trim();

    // 1. If we have a superuser token, inspect & patch `users` collection schema directly
    if (token) {
      try {
        const metaRes = await pbRawApiFetch('/api/collections/users', { method: 'GET' }, token);

        if (metaRes.status === 401 || metaRes.status === 403) {
          // Saved superuser token expired -> clear it and fall through
          if (!options?.superuserToken) {
            clearPbSuperuserToken();
          }
        } else if (metaRes.ok && metaRes.data) {
          const collectionData = metaRes.data;
          const usesModernFields = Array.isArray(collectionData.fields);
          const existingFields: any[] = usesModernFields
            ? collectionData.fields
            : Array.isArray(collectionData.schema)
            ? collectionData.schema
            : [];
          const existingNames = new Set(existingFields.map((f: any) => String(f?.name || '')));

          const neededTextNames = [
            'transaction_pin',
            'account_number',
            'referral_code',
            'referred_by',
            'referred_by_code',
            'referred_by_id',
          ];
          const neededNumberNames = ['referral_balance', 'referral_earnings'];
          const missingFieldDefs = [
            ...neededTextNames
              .filter((name) => !existingNames.has(name))
              .map((name) => ({
                name,
                type: 'text',
                required: false,
                hidden: false,
                presentable: false,
              })),
            ...neededNumberNames
              .filter((name) => !existingNames.has(name))
              .map((name) => ({
                name,
                type: 'number',
                required: false,
                hidden: false,
                presentable: false,
              })),
          ];

          const needsUpdateRuleFix = collectionData.updateRule === null;
          const needsViewRuleFix = collectionData.viewRule === null;

          if (missingFieldDefs.length === 0 && !needsUpdateRuleFix && !needsViewRuleFix) {
            markUsersSchemaReady();
            return { ready: true, createdFields: [], needsAdminAuth: false };
          }

          const mergedFields = [...existingFields, ...missingFieldDefs];
          const patchPayload: Record<string, any> = usesModernFields
            ? { fields: mergedFields }
            : { schema: mergedFields };
          if (needsUpdateRuleFix) {
            patchPayload.updateRule = 'id = @request.auth.id';
          }
          if (needsViewRuleFix) {
            patchPayload.viewRule = 'id = @request.auth.id';
          }

          const colId = encodeURIComponent(String(collectionData.id || 'users'));
          let patchRes = await pbRawApiFetch(
            `/api/collections/${colId}`,
            { method: 'PATCH', body: JSON.stringify(patchPayload) },
            token
          );

          // Legacy PocketBase v0.22 fallback (`schema` instead of `fields`)
          if (!patchRes.ok && usesModernFields && patchRes.status === 400) {
            const legacyPayload: Record<string, any> = { schema: mergedFields };
            if (needsUpdateRuleFix) legacyPayload.updateRule = 'id = @request.auth.id';
            if (needsViewRuleFix) legacyPayload.viewRule = 'id = @request.auth.id';
            patchRes = await pbRawApiFetch(
              `/api/collections/${colId}`,
              { method: 'PATCH', body: JSON.stringify(legacyPayload) },
              token
            );
          }

          if (patchRes.ok) {
            markUsersSchemaReady();
            return {
              ready: true,
              createdFields: missingFieldDefs.map((f) => f.name),
              needsAdminAuth: false,
            };
          }

          if (patchRes.status === 401 || patchRes.status === 403) {
            clearPbSuperuserToken();
          } else {
            return {
              ready: false,
              createdFields: [],
              needsAdminAuth: false,
              retrying: true,
              error: 'Setting up PIN storage...',
            };
          }
        }
      } catch {
        // Fall through to server-side check or retry
      }
    }

    // 2. Try server-side automatic setup (succeeds immediately if PB_ADMIN_EMAIL/PASSWORD are configured on server)
    if (typeof window !== 'undefined' && window.location?.origin) {
      try {
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
        const srvRes = await fetch(`${window.location.origin}/api/pb-setup/ensure-users-fields`, {
          method: 'POST',
          headers,
        });
        if (srvRes.ok) {
          const srvData = await srvRes.json();
          if (srvData?.ready) {
            markUsersSchemaReady();
            return {
              ready: true,
              createdFields: Array.isArray(srvData.createdFields) ? srvData.createdFields : [],
              needsAdminAuth: false,
            };
          }
        }
      } catch {
        // Ignore if backend route unavailable
      }
    }

    // 3. Even without superuser auth, verify whether fields ALREADY exist on a user record
    try {
      if (pb.authStore.isValid && pb.authStore.record?.id) {
        const freshRec = await pbFetchUserRecord(String(pb.authStore.record.id));
        if (freshRec && recordHasRequiredUserFields(freshRec)) {
          markUsersSchemaReady();
          return { ready: true, createdFields: [], needsAdminAuth: false };
        }
      } else {
        const probe = await pbRawApiFetch('/api/collections/users/records?perPage=1', { method: 'GET' }, null);
        const sample = probe.ok && Array.isArray(probe.data?.items) ? probe.data.items[0] : null;
        if (sample && recordHasRequiredUserFields(sample)) {
          markUsersSchemaReady();
          return { ready: true, createdFields: [], needsAdminAuth: false };
        }
      }
    } catch {
      // ignore probe failure
    }

    // 4. Superuser auth is needed once to create `transaction_pin` and `account_number`
    return {
      ready: false,
      createdFields: [],
      needsAdminAuth: true,
      error: 'Setting up PIN storage...',
    };
  };

  const promise = run().finally(() => {
    if (ensureUsersSchemaInFlight === promise) {
      ensureUsersSchemaInFlight = null;
    }
  });

  if (!options?.superuserToken) {
    ensureUsersSchemaInFlight = promise;
  }
  return promise;
}

// ============================================================================
// AUTOMATIC POCKETBASE `transactions` COLLECTION PROVISIONING
// ============================================================================

const TRANSACTIONS_PB_SCHEMA = {
  name: 'transactions',
  type: 'base',
  listRule: '',
  viewRule: '',
  createRule: '',
  updateRule: '',
  deleteRule: '',
  fields: [
    { name: 'user_id', type: 'text', required: false },
    { name: 'user_phone', type: 'text', required: false },
    { name: 'type', type: 'text', required: false },
    { name: 'service', type: 'text', required: false },
    { name: 'details', type: 'text', required: false },
    { name: 'title', type: 'text', required: false },
    { name: 'category', type: 'text', required: false },
    { name: 'amount', type: 'number', required: false },
    { name: 'profit', type: 'number', required: false },
    { name: 'provider_cost', type: 'number', required: false },
    { name: 'status', type: 'text', required: false },
    { name: 'reference', type: 'text', required: false },
    { name: 'network', type: 'text', required: false },
    { name: 'plan', type: 'text', required: false },
    { name: 'phone', type: 'text', required: false },
    { name: 'token', type: 'text', required: false },
    { name: 'shop_id', type: 'text', required: false },
    { name: 'order_id', type: 'text', required: false },
    { name: 'referrer_code', type: 'text', required: false },
    { name: 'metadata', type: 'json', required: false },
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
  ],
};

let transactionsCollectionVerifiedInSession = false;
let ensureTransactionsInFlight: Promise<{
  ready: boolean;
  created: boolean;
  needsAdminAuth: boolean;
  error?: string;
}> | null = null;

/**
 * Automatically ensure PocketBase `transactions` collection exists (for wallet deposits,
 * balance calculations, transfers, and purchases). Uses saved superuser token or server env.
 */
export async function pbEnsureTransactionsCollection(options?: {
  superuserToken?: string;
  forceCheck?: boolean;
}): Promise<{ ready: boolean; created: boolean; needsAdminAuth: boolean; error?: string }> {
  const forceCheck = Boolean(options?.forceCheck);
  if (!forceCheck && transactionsCollectionVerifiedInSession) {
    return { ready: true, created: false, needsAdminAuth: false };
  }

  if (ensureTransactionsInFlight && !options?.superuserToken) {
    return ensureTransactionsInFlight;
  }

  const run = async (): Promise<{
    ready: boolean;
    created: boolean;
    needsAdminAuth: boolean;
    error?: string;
  }> => {
    const token = (options?.superuserToken || getSavedPbSuperuserToken() || '').trim();

    // 1. Probe if `transactions` collection already exists
    try {
      const probe = await pbRawApiFetch(
        '/api/collections/transactions/records?perPage=1',
        { method: 'GET' },
        token || pb.authStore.token || null
      );
      if (probe.ok) {
        // When superuser token is active, also ensure `referrer_code` field and non-blocking rules exist
        if (token) {
          try {
            const meta = await pbRawApiFetch('/api/collections/transactions', { method: 'GET' }, token);
            if (meta.ok && meta.data) {
              const col = meta.data;
              const isModern = Array.isArray(col.fields);
              const existingFields: any[] = isModern ? col.fields : Array.isArray(col.schema) ? col.schema : [];
              const hasReferrerCode = existingFields.some((f: any) => f?.name === 'referrer_code');
              const needsRules =
                col.listRule === null ||
                col.viewRule === null ||
                col.createRule === null ||
                col.updateRule === null;
              if (!hasReferrerCode || needsRules) {
                const patchBody: Record<string, any> = {};
                if (!hasReferrerCode) {
                  if (isModern) {
                    patchBody.fields = [...existingFields, { name: 'referrer_code', type: 'text', required: false }];
                  } else {
                    patchBody.schema = [...existingFields, { name: 'referrer_code', type: 'text', required: false }];
                  }
                }
                if (needsRules) {
                  patchBody.listRule = '';
                  patchBody.viewRule = '';
                  patchBody.createRule = '';
                  patchBody.updateRule = '';
                }
                await pbRawApiFetch(
                  `/api/collections/${col.id || 'transactions'}`,
                  { method: 'PATCH', body: JSON.stringify(patchBody) },
                  token
                ).catch(() => {});
              }
            }
          } catch {
            // non-blocking
          }
        }
        transactionsCollectionVerifiedInSession = true;
        return { ready: true, created: false, needsAdminAuth: false };
      }
    } catch {
      // continue to create
    }

    // 2. If superuser token is available, create `transactions` collection directly
    if (token) {
      try {
        let createRes = await pbRawApiFetch(
          '/api/collections',
          {
            method: 'POST',
            body: JSON.stringify(TRANSACTIONS_PB_SCHEMA),
          },
          token
        );

        // Legacy PB v0.22 fallback (`schema` instead of `fields`)
        if (!createRes.ok && createRes.status === 400) {
          const legacyPayload = {
            name: TRANSACTIONS_PB_SCHEMA.name,
            type: 'base',
            listRule: '',
            viewRule: '',
            createRule: '',
            updateRule: '',
            deleteRule: '',
            schema: TRANSACTIONS_PB_SCHEMA.fields.filter((f) => f.type !== 'autodate'),
          };
          createRes = await pbRawApiFetch(
            '/api/collections',
            {
              method: 'POST',
              body: JSON.stringify(legacyPayload),
            },
            token
          );
        }

        if (createRes.ok) {
          transactionsCollectionVerifiedInSession = true;
          return { ready: true, created: true, needsAdminAuth: false };
        }

        if (createRes.status === 401 || createRes.status === 403) {
          if (!options?.superuserToken) {
            clearPbSuperuserToken();
          }
        } else {
          // Re-probe in case another concurrent request already created it
          const recheck = await pbRawApiFetch(
            '/api/collections/transactions/records?perPage=1',
            { method: 'GET' },
            token
          );
          if (recheck.ok) {
            transactionsCollectionVerifiedInSession = true;
            return { ready: true, created: false, needsAdminAuth: false };
          }
        }
      } catch {
        // fall through to server route
      }
    }

    // 3. Try server-side automatic setup (succeeds automatically if server env has PB Admin credentials)
    if (typeof window !== 'undefined' && window.location?.origin) {
      try {
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        };
        if (token) headers.Authorization = `Bearer ${token}`;
        const srvRes = await fetch(
          `${window.location.origin}/api/pb-setup/ensure-transactions-collection`,
          { method: 'POST', headers }
        );
        if (srvRes.ok) {
          const srvData = await srvRes.json();
          if (srvData?.ready) {
            transactionsCollectionVerifiedInSession = true;
            return {
              ready: true,
              created: Boolean(srvData.created),
              needsAdminAuth: false,
            };
          }
        }
      } catch {
        // ignore
      }
    }

    return {
      ready: false,
      created: false,
      needsAdminAuth: true,
      error: 'Setting up wallet ledger...',
    };
  };

  const promise = run().finally(() => {
    if (ensureTransactionsInFlight === promise) {
      ensureTransactionsInFlight = null;
    }
  });

  if (!options?.superuserToken) {
    ensureTransactionsInFlight = promise;
  }
  return promise;
}

const REFERRAL_SETTINGS_PB_SCHEMA = {
  name: 'referral_settings',
  type: 'base',
  listRule: '',
  viewRule: '',
  createRule: '',
  updateRule: '',
  deleteRule: '',
  fields: [
    { name: 'amount_per_referral', type: 'number', required: false },
    { name: 'min_withdrawal', type: 'number', required: false },
    { name: 'is_active', type: 'bool', required: false },
    { name: 'updated_at', type: 'text', required: false },
    { name: 'updated_by', type: 'text', required: false },
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
  ],
};

let referralSettingsCollectionVerifiedInSession = false;
let ensureReferralSettingsInFlight: Promise<{
  ready: boolean;
  created: boolean;
  needsAdminAuth: boolean;
  error?: string;
}> | null = null;

/**
 * Automatically ensure PocketBase `referral_settings` collection exists.
 * Uses saved superuser token or server-side setup endpoint.
 */
export async function pbEnsureReferralSettingsCollection(options?: {
  superuserToken?: string;
  forceCheck?: boolean;
}): Promise<{ ready: boolean; created: boolean; needsAdminAuth: boolean; error?: string }> {
  const forceCheck = Boolean(options?.forceCheck);
  if (!forceCheck && referralSettingsCollectionVerifiedInSession) {
    return { ready: true, created: false, needsAdminAuth: false };
  }

  if (ensureReferralSettingsInFlight && !options?.superuserToken) {
    return ensureReferralSettingsInFlight;
  }

  const run = async (): Promise<{
    ready: boolean;
    created: boolean;
    needsAdminAuth: boolean;
    error?: string;
  }> => {
    const token = (options?.superuserToken || getSavedPbSuperuserToken() || '').trim();

    // 1. Probe if `referral_settings` collection already exists
    try {
      const probe = await pbRawApiFetch(
        '/api/collections/referral_settings/records?perPage=1',
        { method: 'GET' },
        token || pb.authStore.token || null
      );
      if (probe.ok) {
        referralSettingsCollectionVerifiedInSession = true;
        return { ready: true, created: false, needsAdminAuth: false };
      }
    } catch {
      // continue to create
    }

    // 2. If superuser token is available, create `referral_settings` collection directly
    if (token) {
      try {
        let createRes = await pbRawApiFetch(
          '/api/collections',
          {
            method: 'POST',
            body: JSON.stringify(REFERRAL_SETTINGS_PB_SCHEMA),
          },
          token
        );

        // Legacy PB v0.22 fallback (`schema` instead of `fields`)
        if (!createRes.ok && createRes.status === 400) {
          const legacyPayload = {
            name: REFERRAL_SETTINGS_PB_SCHEMA.name,
            type: 'base',
            listRule: '',
            viewRule: '',
            createRule: '',
            updateRule: '',
            deleteRule: '',
            schema: REFERRAL_SETTINGS_PB_SCHEMA.fields.filter((f) => f.type !== 'autodate'),
          };
          createRes = await pbRawApiFetch(
            '/api/collections',
            {
              method: 'POST',
              body: JSON.stringify(legacyPayload),
            },
            token
          );
        }

        if (createRes.ok) {
          referralSettingsCollectionVerifiedInSession = true;
          return { ready: true, created: true, needsAdminAuth: false };
        }

        if (createRes.status === 401 || createRes.status === 403) {
          if (!options?.superuserToken) {
            clearPbSuperuserToken();
          }
        } else {
          const recheck = await pbRawApiFetch(
            '/api/collections/referral_settings/records?perPage=1',
            { method: 'GET' },
            token
          );
          if (recheck.ok) {
            referralSettingsCollectionVerifiedInSession = true;
            return { ready: true, created: false, needsAdminAuth: false };
          }
        }
      } catch {
        // fall through to server route
      }
    }

    // 3. Try server-side automatic setup (works on Web when server env has PB Admin credentials)
    if (typeof window !== 'undefined' && window.location?.origin && !isNativeAPK()) {
      try {
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        };
        if (token) headers.Authorization = `Bearer ${token}`;
        const srvRes = await fetch(
          `${window.location.origin}/api/pb-setup/ensure-referral-settings-collection`,
          { method: 'POST', headers }
        );
        if (srvRes.ok) {
          const srvData = await srvRes.json();
          if (srvData?.ready) {
            referralSettingsCollectionVerifiedInSession = true;
            return {
              ready: true,
              created: Boolean(srvData.created),
              needsAdminAuth: false,
            };
          }
        }
      } catch {
        // ignore
      }
    }

    return {
      ready: false,
      created: false,
      needsAdminAuth: true,
      error:
        'PocketBase "referral_settings" collection does not exist yet. Click "Auto-Create Collection in PocketBase" or import pocketbase-collections.json in PocketBase Admin.',
    };
  };

  const promise = run().finally(() => {
    if (ensureReferralSettingsInFlight === promise) {
      ensureReferralSettingsInFlight = null;
    }
  });

  if (!options?.superuserToken) {
    ensureReferralSettingsInFlight = promise;
  }
  return promise;
}

// ============================================================================
// AUTOMATIC POCKETBASE `referrals` COLLECTION PROVISIONING
// ============================================================================

let referralsCollectionVerifiedInSession = false;
let ensureReferralsInFlight: Promise<{
  ready: boolean;
  created: boolean;
  needsAdminAuth: boolean;
  error?: string;
}> | null = null;

/**
 * Automatically ensure PocketBase `referrals` collection exists for tracking
 * Register -> PENDING and First Qualifying Purchase -> PAID referral records.
 */
export async function pbEnsureReferralsCollection(options?: {
  superuserToken?: string;
  forceCheck?: boolean;
}): Promise<{
  ready: boolean;
  created: boolean;
  needsAdminAuth: boolean;
  error?: string;
}> {
  if (!options?.forceCheck && referralsCollectionVerifiedInSession) {
    return { ready: true, created: false, needsAdminAuth: false };
  }
  if (ensureReferralsInFlight && !options?.superuserToken) {
    return ensureReferralsInFlight;
  }

  const run = async () => {
    const token = (options?.superuserToken || getSavedPbSuperuserToken() || '').trim();

    // 1. Fast probe
    try {
      const probe = await pbRawApiFetch(
        '/api/collections/referrals/records?perPage=1',
        { method: 'GET' },
        token || null
      );
      if (probe.ok) {
        // When superuser token is available, ensure `referrals` list/view/create/update rules never block referrer_code queries
        if (token) {
          try {
            const meta = await pbRawApiFetch('/api/collections/referrals', { method: 'GET' }, token);
            if (meta.ok && meta.data) {
              const col = meta.data;
              const listRule = col.listRule;
              const needsRuleFix =
                listRule === null ||
                (typeof listRule === 'string' && listRule.includes('referrer_id') && !listRule.includes('referrer_code')) ||
                col.viewRule === null ||
                col.createRule === null ||
                col.updateRule === null;
              if (needsRuleFix) {
                await pbRawApiFetch(
                  `/api/collections/${col.id || 'referrals'}`,
                  {
                    method: 'PATCH',
                    body: JSON.stringify({
                      listRule: '',
                      viewRule: '',
                      createRule: '',
                      updateRule: '',
                    }),
                  },
                  token
                ).catch(() => {});
              }
            }
          } catch {
            // non-blocking
          }
        }
        referralsCollectionVerifiedInSession = true;
        return { ready: true, created: false, needsAdminAuth: false };
      }
    } catch {
      // proceed
    }

    // 2. If superuser token is available, create `referrals` directly
    if (token) {
      try {
        let usersCollectionId = '';
        const usersMeta = await pbRawApiFetch('/api/collections/users', { method: 'GET' }, token);
        if (usersMeta.ok && usersMeta.data?.id) {
          usersCollectionId = String(usersMeta.data.id);
        }

        const buildPayload = (useRelations: boolean) => ({
          name: 'referrals',
          type: 'base',
          listRule: '',
          viewRule: '',
          createRule: '',
          updateRule: '',
          deleteRule: '',
          fields: [
            { name: 'referrer_code', type: 'text', required: false },
            useRelations && usersCollectionId
              ? {
                  name: 'referrer_id',
                  type: 'relation',
                  required: false,
                  collectionId: usersCollectionId,
                  maxSelect: 1,
                }
              : { name: 'referrer_id', type: 'text', required: false },
            useRelations && usersCollectionId
              ? {
                  name: 'referred_user_id',
                  type: 'relation',
                  required: false,
                  collectionId: usersCollectionId,
                  maxSelect: 1,
                }
              : { name: 'referred_user_id', type: 'text', required: false },
            { name: 'referred_user_name', type: 'text', required: false },
            { name: 'referred_user_phone', type: 'text', required: false },
            {
              name: 'status',
              type: 'select',
              required: false,
              maxSelect: 1,
              values: ['pending', 'qualified', 'paid'],
            },
            { name: 'amount', type: 'number', required: false },
            { name: 'created_at', type: 'text', required: false },
            { name: 'qualified_at', type: 'text', required: false },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
        });

        let createRes = await pbRawApiFetch(
          '/api/collections',
          { method: 'POST', body: JSON.stringify(buildPayload(Boolean(usersCollectionId))) },
          token
        );

        if (!createRes.ok && createRes.status === 400 && usersCollectionId) {
          createRes = await pbRawApiFetch(
            '/api/collections',
            { method: 'POST', body: JSON.stringify(buildPayload(false)) },
            token
          );
        }

        if (!createRes.ok && createRes.status === 400) {
          const legacyPayload = {
            name: 'referrals',
            type: 'base',
            listRule: '',
            viewRule: '',
            createRule: '',
            updateRule: '',
            deleteRule: '',
            schema: [
              { name: 'referrer_code', type: 'text', required: false },
              { name: 'referrer_id', type: 'text', required: false },
              { name: 'referred_user_id', type: 'text', required: false },
              { name: 'referred_user_name', type: 'text', required: false },
              { name: 'referred_user_phone', type: 'text', required: false },
              {
                name: 'status',
                type: 'select',
                required: false,
                options: { maxSelect: 1, values: ['pending', 'qualified', 'paid'] },
              },
              { name: 'amount', type: 'number', required: false },
              { name: 'created_at', type: 'text', required: false },
              { name: 'qualified_at', type: 'text', required: false },
            ],
          };
          createRes = await pbRawApiFetch(
            '/api/collections',
            { method: 'POST', body: JSON.stringify(legacyPayload) },
            token
          );
        }

        if (createRes.ok) {
          referralsCollectionVerifiedInSession = true;
          return { ready: true, created: true, needsAdminAuth: false };
        }

        if (createRes.status === 401 || createRes.status === 403) {
          if (!options?.superuserToken) clearPbSuperuserToken();
        } else {
          const recheck = await pbRawApiFetch(
            '/api/collections/referrals/records?perPage=1',
            { method: 'GET' },
            token
          );
          if (recheck.ok) {
            referralsCollectionVerifiedInSession = true;
            return { ready: true, created: false, needsAdminAuth: false };
          }
        }
      } catch {
        // fall through to server route
      }
    }

    // 3. Server-side automatic setup fallback
    if (typeof window !== 'undefined' && window.location?.origin && !isNativeAPK()) {
      try {
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        };
        if (token) headers.Authorization = `Bearer ${token}`;
        const srvRes = await fetch(
          `${window.location.origin}/api/pb-setup/ensure-referrals-collection`,
          { method: 'POST', headers }
        );
        if (srvRes.ok) {
          const srvData = await srvRes.json();
          if (srvData?.ready) {
            referralsCollectionVerifiedInSession = true;
            return {
              ready: true,
              created: Boolean(srvData.created),
              needsAdminAuth: false,
            };
          }
        }
      } catch {
        // ignore
      }
    }

    return {
      ready: false,
      created: false,
      needsAdminAuth: true,
      error: 'PocketBase "referrals" collection requires admin provisioning.',
    };
  };

  const promise = run().finally(() => {
    if (ensureReferralsInFlight === promise) {
      ensureReferralsInFlight = null;
    }
  });

  if (!options?.superuserToken) {
    ensureReferralsInFlight = promise;
  }
  return promise;
}

// ============================================================================
// AUTOMATIC POCKETBASE `data_plans` COLLECTION PROVISIONING
// ============================================================================

export const DATA_PLANS_PB_SCHEMA = {
  name: 'data_plans',
  type: 'base',
  listRule: '',
  viewRule: '',
  createRule: '',
  updateRule: '',
  deleteRule: '',
  fields: [
    { name: 'network', type: 'text', required: false },
    { name: 'size', type: 'text', required: false },
    { name: 'display_name', type: 'text', required: false },
    { name: 'provider_original_name', type: 'text', required: false },
    { name: 'is_custom_name', type: 'bool', required: false },
    { name: 'size_mb', type: 'number', required: false },
    { name: 'type', type: 'text', required: false },
    { name: 'subtype', type: 'text', required: false },
    { name: 'provider_plan_id', type: 'text', required: false },
    { name: 'provider_network_id', type: 'number', required: false },
    { name: 'validity', type: 'text', required: false },
    { name: 'provider_cost', type: 'number', required: false },
    { name: 'selling_price', type: 'number', required: false },
    { name: 'is_active', type: 'bool', required: false },
    { name: 'created_at', type: 'text', required: false },
    { name: 'updated_at', type: 'text', required: false },
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
  ],
};

let dataPlansCollectionVerifiedInSession = false;
let ensureDataPlansInFlight: Promise<{
  ready: boolean;
  created: boolean;
  needsAdminAuth: boolean;
  error?: string;
}> | null = null;

/**
 * Automatically ensures PocketBase `data_plans` collection exists for Pricing Management & Buy Data.
 */
export async function pbEnsureDataPlansCollection(options?: {
  superuserToken?: string;
  forceCheck?: boolean;
}): Promise<{
  ready: boolean;
  created: boolean;
  needsAdminAuth: boolean;
  error?: string;
}> {
  if (!options?.forceCheck && dataPlansCollectionVerifiedInSession) {
    return { ready: true, created: false, needsAdminAuth: false };
  }
  if (ensureDataPlansInFlight && !options?.superuserToken) {
    return ensureDataPlansInFlight;
  }

  const run = async (): Promise<{
    ready: boolean;
    created: boolean;
    needsAdminAuth: boolean;
    error?: string;
  }> => {
    const token = (options?.superuserToken || getSavedPbSuperuserToken() || '').trim();

    // 1. Fast probe if `data_plans` already exists
    try {
      const probe = await pbRawApiFetch(
        '/api/collections/data_plans/records?perPage=1',
        { method: 'GET' },
        token || pb.authStore.token || null
      );
      if (probe.ok) {
        dataPlansCollectionVerifiedInSession = true;
        return { ready: true, created: false, needsAdminAuth: false };
      }
    } catch {
      // proceed to create
    }

    // 2. If superuser token is available, create `data_plans` directly
    if (token) {
      try {
        let createRes = await pbRawApiFetch(
          '/api/collections',
          { method: 'POST', body: JSON.stringify(DATA_PLANS_PB_SCHEMA) },
          token
        );

        if (!createRes.ok && createRes.status === 400) {
          const legacyPayload = {
            name: DATA_PLANS_PB_SCHEMA.name,
            type: 'base',
            listRule: '',
            viewRule: '',
            createRule: '',
            updateRule: '',
            deleteRule: '',
            schema: [
              { name: 'network', type: 'text', required: false },
              { name: 'size', type: 'text', required: false },
              { name: 'size_mb', type: 'number', required: false },
              {
                name: 'type',
                type: 'select',
                required: false,
                options: { maxSelect: 1, values: ['SME', 'Gifting', 'Corporate'] },
              },
              { name: 'validity', type: 'text', required: false },
              { name: 'provider_cost', type: 'number', required: false },
              { name: 'selling_price', type: 'number', required: false },
              { name: 'is_active', type: 'bool', required: false },
              { name: 'created_at', type: 'text', required: false },
              { name: 'updated_at', type: 'text', required: false },
            ],
          };
          createRes = await pbRawApiFetch(
            '/api/collections',
            { method: 'POST', body: JSON.stringify(legacyPayload) },
            token
          );
        }

        if (createRes.ok) {
          dataPlansCollectionVerifiedInSession = true;
          return { ready: true, created: true, needsAdminAuth: false };
        }

        if (createRes.status === 401 || createRes.status === 403) {
          if (!options?.superuserToken) clearPbSuperuserToken();
        } else {
          const recheck = await pbRawApiFetch(
            '/api/collections/data_plans/records?perPage=1',
            { method: 'GET' },
            token
          );
          if (recheck.ok) {
            dataPlansCollectionVerifiedInSession = true;
            return { ready: true, created: false, needsAdminAuth: false };
          }
        }
      } catch {
        // fall through to server route
      }
    }

    // 3. Server-side automatic setup fallback
    if (typeof window !== 'undefined' && window.location?.origin && !isNativeAPK()) {
      try {
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        };
        if (token) headers.Authorization = `Bearer ${token}`;
        const srvRes = await fetch(
          `${window.location.origin}/api/pb-setup/ensure-data-plans-collection`,
          { method: 'POST', headers }
        );
        if (srvRes.ok) {
          const srvData = await srvRes.json();
          if (srvData?.ready) {
            dataPlansCollectionVerifiedInSession = true;
            return {
              ready: true,
              created: Boolean(srvData.created),
              needsAdminAuth: false,
            };
          }
        }
      } catch {
        // ignore
      }
    }

    return {
      ready: false,
      created: false,
      needsAdminAuth: true,
      error:
        'PocketBase "data_plans" collection is not created yet. Click "Auto-Create Collection in PocketBase" or import pocketbase-collections.json in PocketBase Admin.',
    };
  };

  const promise = run().finally(() => {
    if (ensureDataPlansInFlight === promise) {
      ensureDataPlansInFlight = null;
    }
  });

  if (!options?.superuserToken) {
    ensureDataPlansInFlight = promise;
  }
  return promise;
}

// ============================================================================
// ISOLATED ADMIN POCKETBASE CLIENT (`getAdminPocketBase`) — ADMIN DASHBOARD ONLY
// Uses its own in-memory BaseAuthStore so normal user `pb.authStore` (Home, Wallet, Market) is NEVER touched!
// ============================================================================

let adminPbInstance: PocketBase | null = null;
let adminPbProxyInstance: PocketBase | null = null;
let adminPbAuthInFlight: Promise<PocketBase | null> | null = null;

function getOrCreateAdminPbInstance(): PocketBase {
  if (!adminPbInstance) {
    adminPbInstance = new PocketBase(POCKETBASE_URL, new BaseAuthStore());
    adminPbInstance.autoCancellation(false);
  }
  return adminPbInstance;
}

export function getActiveAdminPbToken(): string {
  try {
    const inMem = adminPbInstance?.authStore?.token || '';
    if (inMem) return inMem;
    const saved = getSavedPbSuperuserToken();
    return saved || '';
  } catch {
    return '';
  }
}

function getOrCreateAdminPbProxyInstance(): PocketBase | null {
  if (typeof window === 'undefined' || !window.location?.origin) return null;
  const base = getOrCreateAdminPbInstance();
  if (!adminPbProxyInstance) {
    adminPbProxyInstance = new PocketBase(`${window.location.origin}/api/pb`, base.authStore);
    adminPbProxyInstance.autoCancellation(false);
  }
  return adminPbProxyInstance;
}

/**
 * Returns an isolated PocketBase client authenticated as Superuser / Admin.
 * Strictly for ADMIN DASHBOARD (Dashboard, Users Overview, Wallets, Transactions, Settings).
 * Normal user screens MUST continue using `pb` / `pbDb`.
 */
export async function getAdminPocketBase(options?: {
  email?: string;
  password?: string;
  forceReauth?: boolean;
}): Promise<PocketBase | null> {
  const adminClient = getOrCreateAdminPbInstance();

  // 1. If explicit credentials were supplied, authenticate as Superuser now
  if (options?.email?.trim() && options?.password?.trim()) {
    const authRes = await pbAuthenticateSuperuser(options.email, options.password);
    if (authRes.success && authRes.token) {
      adminClient.authStore.save(authRes.token, null);
      return adminClient;
    }
    return null;
  }

  // 2. Reuse existing valid in-memory admin client token unless forceReauth is requested
  if (!options?.forceReauth && adminClient.authStore.token) {
    return adminClient;
  }

  // 3. Load persisted Superuser token (saved from Seed Markets, Migration, PIN Setup, or Admin unlock)
  if (!options?.forceReauth) {
    const savedToken = getSavedPbSuperuserToken();
    if (savedToken) {
      adminClient.authStore.save(savedToken, null);
      return adminClient;
    }
  }

  // 4. Deduplicate concurrent server-env superuser logins
  if (adminPbAuthInFlight) {
    return adminPbAuthInFlight;
  }

  adminPbAuthInFlight = (async () => {
    // Try server-side configured PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD via `/api/pb-admin/token`
    // Server strictly verifies that the caller holds a valid PocketBase admin user session token
    const userAuthToken = String(pb.authStore.token || '').trim();
    if (userAuthToken && typeof window !== 'undefined' && window.location?.origin) {
      try {
        const res = await fetch(`${window.location.origin}/api/pb-admin/token`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            Authorization: `Bearer ${userAuthToken}`,
          },
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.ok && data?.token) {
            const token = String(data.token);
            savePbSuperuserToken(token);
            adminClient.authStore.save(token, null);
            return adminClient;
          }
        }
      } catch {
        // ignore network errors
      }
    }

    return null;
  })().finally(() => {
    adminPbAuthInFlight = null;
  });

  return adminPbAuthInFlight;
}

/**
 * Execute a PocketBase request with the isolated Admin client (with automatic `/api/pb` proxy fallback).
 */
export async function runAdminPbRequest<T>(
  adminClient: PocketBase,
  fn: (client: PocketBase) => Promise<T>
): Promise<T> {
  const primary = preferProxyMode ? getOrCreateAdminPbProxyInstance() || adminClient : adminClient;
  try {
    return await fn(primary);
  } catch (err: any) {
    const status = Number(err?.status ?? 0);
    if (!preferProxyMode && status === 0) {
      const proxy = getOrCreateAdminPbProxyInstance();
      if (proxy) {
        try {
          const res = await fn(proxy);
          preferProxyMode = true;
          return res;
        } catch (proxyErr: any) {
          if (Number(proxyErr?.status ?? 0) >= 400 && Number(proxyErr?.status ?? 0) < 500) {
            preferProxyMode = true;
            throw proxyErr;
          }
          throw proxyErr || err;
        }
      }
    }
    if (status === 502 || status === 503 || status === 504) {
      await new Promise((r) => setTimeout(r, 1200));
      return await fn(preferProxyMode ? getOrCreateAdminPbProxyInstance() || adminClient : adminClient);
    }
    throw err;
  }
}

/**
 * ADMIN DASHBOARD ONLY: Fetch ALL users via `GET /api/collections/users/records?perPage=100`
 * using the PocketBase Superuser client (bypasses normal user `id = @request.auth.id` list rule).
 */
export async function pbAdminFetchAllUsers(perPage = 100): Promise<{
  users: any[];
  totalItems: number;
  usedAdminClient: boolean;
  needsAdminAuth: boolean;
  error?: string;
}> {
  const adminClient = await getAdminPocketBase();
  if (!adminClient) {
    return {
      users: [],
      totalItems: 0,
      usedAdminClient: false,
      needsAdminAuth: true,
      error: 'PocketBase Admin authentication required to view all users.',
    };
  }

  try {
    const allUsers: any[] = [];
    let totalItems = 0;
    const safePerPage = Math.max(1, Math.min(200, perPage));

    for (let page = 1; page <= 50; page++) {
      const res = await runAdminPbRequest(adminClient, (client) =>
        client.collection('users').getList(page, safePerPage)
      );
      totalItems = Number(res?.totalItems ?? allUsers.length);
      const batch = Array.isArray(res?.items) ? res.items : [];
      allUsers.push(...batch.map((r: any) => normalizeRecord(r, 'users')));
      if (batch.length < safePerPage || page >= Number(res?.totalPages || 1)) {
        break;
      }
    }

    return {
      users: allUsers,
      totalItems: totalItems || allUsers.length,
      usedAdminClient: true,
      needsAdminAuth: false,
    };
  } catch (err: any) {
    const status = Number(err?.status ?? err?.response?.code ?? 0);
    if (status === 401 || status === 403) {
      // Superuser token expired -> clear isolated store and prompt once
      adminClient.authStore.clear();
      clearPbSuperuserToken();
      return {
        users: [],
        totalItems: 0,
        usedAdminClient: false,
        needsAdminAuth: true,
        error: 'PocketBase Admin session expired. Please sign in once.',
      };
    }
    return {
      users: [],
      totalItems: 0,
      usedAdminClient: true,
      needsAdminAuth: false,
      error: formatPocketBaseError(err, 'Fetch all users'),
    };
  }
}

/**
 * ADMIN DASHBOARD ONLY: Fetch records from any PocketBase collection using the Superuser client.
 */
export async function pbAdminFetchCollection(
  collectionName: string,
  options?: {
    perPage?: number;
    maxPages?: number;
    sort?: string;
    filter?: string;
  }
): Promise<{
  items: any[];
  totalItems: number;
  usedAdminClient: boolean;
  needsAdminAuth: boolean;
  error?: string;
}> {
  const adminClient = await getAdminPocketBase();
  if (!adminClient) {
    return {
      items: [],
      totalItems: 0,
      usedAdminClient: false,
      needsAdminAuth: true,
    };
  }

  const safePerPage = Math.max(1, Math.min(200, options?.perPage ?? 200));
  const maxPages = Math.max(1, Math.min(25, options?.maxPages ?? 5));
  const queryParams: Record<string, any> = {};
  if (options?.filter) queryParams.filter = options.filter;
  if (options?.sort) queryParams.sort = options.sort;

  const logicalTable = collectionName;

  try {
    const allItems: any[] = [];
    let totalItems = 0;

    for (let page = 1; page <= maxPages; page++) {
      const res = await runAdminPbRequest(adminClient, async (client) => {
        try {
          return await client.collection(collectionName).getList(page, safePerPage, queryParams);
        } catch (err: any) {
          const st = Number(err?.status || err?.response?.code || 0);
          if (st === 400 && queryParams.sort) {
            const noSort = { ...queryParams };
            delete noSort.sort;
            return await client.collection(collectionName).getList(page, safePerPage, noSort);
          }
          throw err;
        }
      });

      totalItems = Number(res?.totalItems ?? allItems.length);
      const batch = Array.isArray(res?.items) ? res.items : [];
      allItems.push(...batch.map((r: any) => normalizeRecord(r, logicalTable)));
      if (batch.length < safePerPage || page >= Number(res?.totalPages || 1)) {
        break;
      }
    }

    return {
      items: allItems,
      totalItems: totalItems || allItems.length,
      usedAdminClient: true,
      needsAdminAuth: false,
    };
  } catch (err: any) {
    const status = Number(err?.status ?? err?.response?.code ?? 0);
    if (status === 401 || status === 403) {
      adminClient.authStore.clear();
      clearPbSuperuserToken();
      return {
        items: [],
        totalItems: 0,
        usedAdminClient: false,
        needsAdminAuth: true,
      };
    }
    if (status === 404) {
      return {
        items: [],
        totalItems: 0,
        usedAdminClient: true,
        needsAdminAuth: false,
      };
    }
    return {
      items: [],
      totalItems: 0,
      usedAdminClient: true,
      needsAdminAuth: false,
      error: formatPocketBaseError(err, `Fetch ${collectionName}`),
    };
  }
}

/**
 * ADMIN DASHBOARD ONLY: Update a record in any PocketBase collection using the Superuser client.
 */
export async function pbAdminUpdateRecord(
  collectionName: string,
  id: string,
  body: Record<string, any>
): Promise<{ ok: boolean; record?: any; needsAdminAuth?: boolean; error?: string }> {
  const adminClient = await getAdminPocketBase();
  if (!adminClient) {
    return { ok: false, needsAdminAuth: true, error: 'PocketBase Admin authentication required.' };
  }
  try {
    const updated = await runAdminPbRequest(adminClient, (client) =>
      client.collection(collectionName).update(id, body)
    );
    return { ok: true, record: normalizeRecord(updated, collectionName) };
  } catch (err: any) {
    const status = Number(err?.status ?? err?.response?.code ?? 0);
    if (status === 401 || status === 403) {
      adminClient.authStore.clear();
      clearPbSuperuserToken();
      return { ok: false, needsAdminAuth: true, error: 'PocketBase Admin session expired.' };
    }
    return { ok: false, error: formatPocketBaseError(err, `Update ${collectionName}`) };
  }
}

/**
 * Insert a transaction row into PocketBase `transactions` collection using either the normal
 * authenticated client or the PocketBase Superuser client (needed when Seller logs a refund
 * transaction on behalf of a Buyer). Retries with a fallback `type` if PocketBase has a select constraint.
 */
export async function pbInsertTransactionResilient(params: {
  payload: Record<string, any>;
  fallbackType?: string;
  preferAdmin?: boolean;
}): Promise<{ ok: boolean; record?: any; error?: string }> {
  const { payload, fallbackType, preferAdmin = false } = params;
  const cleanPayload: Record<string, any> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v !== undefined) cleanPayload[k] = v;
  }

  const tryCreate = async (
    client: PocketBase,
    body: Record<string, any>,
    isAdmin: boolean
  ): Promise<{ ok: boolean; record?: any; error?: any }> => {
    try {
      const created = isAdmin
        ? await runAdminPbRequest(client, (c) => c.collection('transactions').create(body))
        : await runPbRequest((c) => c.collection('transactions').create(body));
      return { ok: true, record: normalizeRecord(created, 'transactions') };
    } catch (err: any) {
      return { ok: false, error: err };
    }
  };

  const adminClient = preferAdmin ? await getAdminPocketBase() : null;
  const attempts: Array<{ client: PocketBase; isAdmin: boolean }> = [];
  if (adminClient) attempts.push({ client: adminClient, isAdmin: true });
  attempts.push({ client: pb, isAdmin: false });

  let lastErr: any = null;
  for (const att of attempts) {
    const res1 = await tryCreate(att.client, cleanPayload, att.isAdmin);
    if (res1.ok) return { ok: true, record: res1.record };
    lastErr = res1.error;

    if (fallbackType && cleanPayload.type !== fallbackType) {
      const res2 = await tryCreate(
        att.client,
        { ...cleanPayload, type: fallbackType },
        att.isAdmin
      );
      if (res2.ok) return { ok: true, record: res2.record };
      lastErr = res2.error;
    }

    // If normal client failed first and we haven't tried admin yet, try admin now
    if (!att.isAdmin && !adminClient) {
      const lazyAdmin = await getAdminPocketBase();
      if (lazyAdmin) {
        const res3 = await tryCreate(lazyAdmin, cleanPayload, true);
        if (res3.ok) return { ok: true, record: res3.record };
        if (fallbackType && cleanPayload.type !== fallbackType) {
          const res4 = await tryCreate(
            lazyAdmin,
            { ...cleanPayload, type: fallbackType },
            true
          );
          if (res4.ok) return { ok: true, record: res4.record };
        }
      }
    }
  }

  return { ok: false, error: formatPocketBaseError(lastErr, 'Insert transaction') };
}

// Single source of escrow refunds is `refundEscrow()` in `src/lib/shopWallet.ts`.
// No duplicate refund helper exists here.

/**
 * Helper to PATCH a `users` record using the authenticated user's JWT first,
 * falling back to the saved PocketBase Superuser token if `updateRule` blocks user self-update.
 */
export async function pbPatchUserRecordResilient(
  targetId: string,
  payload: Record<string, any>
): Promise<{ ok: boolean; record?: any; status?: number; error?: any }> {
  // Attempt 1: standard authenticated user PATCH via PocketBase SDK
  try {
    const updated = await runPbRequest((client) =>
      client.collection('users').update(targetId, payload)
    );
    if (updated) {
      if (pb.authStore.isValid && pb.authStore.record?.id === targetId) {
        pb.authStore.save(pb.authStore.token, updated);
      }
      return { ok: true, record: updated, status: 200 };
    }
  } catch (userErr: any) {
    const suToken = getSavedPbSuperuserToken();
    if (!suToken) {
      return {
        ok: false,
        status: Number(userErr?.status ?? 0),
        error: userErr,
      };
    }

    // Attempt 2: fallback using saved superuser token (e.g. if user updateRule is restricted)
    try {
      const suRes = await pbRawApiFetch(
        `/api/collections/users/records/${encodeURIComponent(targetId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        },
        suToken
      );
      if (suRes.ok && suRes.data) {
        if (pb.authStore.isValid && pb.authStore.record?.id === targetId) {
          pb.authStore.save(pb.authStore.token, suRes.data);
        }
        return { ok: true, record: suRes.data, status: suRes.status };
      }
      return {
        ok: false,
        status: suRes.status,
        error: suRes.data?.message || userErr,
      };
    } catch (suErr) {
      return {
        ok: false,
        status: Number(userErr?.status ?? 0),
        error: suErr,
      };
    }
  }

  return { ok: false, status: 0, error: 'Failed to update user record' };
}

/**
 * Fetch a single fresh user record directly from PocketBase `/api/collections/users/records/{userId}`.
 */
export async function pbFetchUserRecord(userId: string): Promise<any | null> {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return null;
  try {
    const rec = await runPbRequest((client) => client.collection('users').getOne(cleanId));
    return normalizeRecord(rec, 'users');
  } catch {
    // Fallback to saved superuser token if viewRule restricts self-read
    const suToken = getSavedPbSuperuserToken();
    if (suToken) {
      try {
        const res = await pbRawApiFetch(
          `/api/collections/users/records/${encodeURIComponent(cleanId)}`,
          { method: 'GET' },
          suToken
        );
        if (res.ok && res.data) {
          return normalizeRecord(res.data, 'users');
        }
      } catch {
        // ignore
      }
    }
    return null;
  }
}

/**
 * Single Source of Truth: returns the user's saved Paystack Dedicated Virtual Account number (`paystack_account_number`).
 * Never generates a fake/demo 78XXXXXXXX number.
 */
export async function pbEnsureUniqueAccountNumber(record: any): Promise<string> {
  const acc = String(record?.paystack_account_number || '').trim();
  const bank = String(record?.paystack_bank_name || '').trim().toLowerCase();
  const name = String(record?.paystack_account_name || '').trim().toLowerCase();
  if (
    acc === '1238611546' ||
    bank.includes('test bank') ||
    bank === 'test-bank' ||
    name.includes('test-managed') ||
    name.includes('test managed')
  ) {
    return '';
  }
  return acc;
}

/**
 * Ensure an authenticated user has a real unique 6-digit `referral_code` (`NAZ-100000` - `NAZ-999999`)
 * saved in PocketBase `users`. Auto-replaces empty, `NAZ-0000`, or legacy short codes on login/load.
 */
export async function pbEnsureUniqueReferralCode(record: any): Promise<string> {
  const existing = String(record?.referral_code || '').trim().toUpperCase();
  if (isValidSixDigitReferralCode(existing)) {
    return existing;
  }

  // Silently ensure referral_code field exists on `users` collection first if missing
  if (!recordHasRequiredUserFields(record)) {
    await pbEnsureUsersSchemaFields().catch(() => {});
  }

  const uniqueCode = await generateUniquePocketBaseReferralCode();
  const targetId = String(record?.id || pb.authStore.record?.id || '').trim();
  if (targetId) {
    let saved = false;
    const patchRes = await pbPatchUserRecordResilient(targetId, {
      referral_code: uniqueCode,
    });
    saved = Boolean(patchRes.ok);

    if (!saved) {
      const admRes = await pbAdminUpdateRecord('users', targetId, {
        referral_code: uniqueCode,
      });
      saved = Boolean(admRes.ok);
    }

    if (saved && pb.authStore.isValid && pb.authStore.record?.id === targetId) {
      pb.authStore.save(pb.authStore.token, {
        ...pb.authStore.record,
        referral_code: uniqueCode,
      });
    } else if (!saved) {
      console.warn('[PocketBase] Could not backfill referral_code for user:', targetId);
    }
  }
  return uniqueCode;
}

/**
 * Native PocketBase Auth registration:
 * Creates user record in PocketBase `users` auth collection with a unique 10-digit account_number
 * and immediately signs them in so `pb.authStore` holds their verified session token for PIN Setup.
 */
export async function pbRegisterUser(params: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  virtualAccountNumber?: string;
  referralCode: string;
  referredBy?: string | null;
  referredByCode?: string | null;
  referredById?: string | null;
}): Promise<{ success: boolean; record?: any; error?: string }> {
  const cleanName = params.fullName.trim();
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanPhone = params.phone.trim();
  const cleanPass = params.password.trim();

  if (!cleanName) return { success: false, error: 'Please enter your full name.' };
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { success: false, error: 'Please enter a valid email address.' };
  }
  if (!cleanPhone) return { success: false, error: 'Please enter your phone number.' };
  if (cleanPass.length < 8) {
    return { success: false, error: 'Password must be at least 8 characters.' };
  }

  // Automatically ensure `transaction_pin` & `account_number` exist on `users` collection before registration
  await pbEnsureUsersSchemaFields().catch(() => {});

  const uniqueAccountNumber =
    params.virtualAccountNumber && params.virtualAccountNumber !== '7800000000'
      ? params.virtualAccountNumber
      : await generateUniquePocketBaseAccountNumber();

  const uniqueReferralCode = isValidSixDigitReferralCode(params.referralCode)
    ? params.referralCode.trim().toUpperCase()
    : await generateUniquePocketBaseReferralCode();

  const rawRefCode = String(params.referredByCode || params.referredBy || '').trim().toUpperCase();
  const normalizedRefCode = rawRefCode
    ? rawRefCode.startsWith('NAZ-')
      ? rawRefCode
      : /^\d{4,6}$/.test(rawRefCode)
      ? `NAZ-${rawRefCode}`
      : rawRefCode
    : '';
  const cleanReferredBy = normalizedRefCode && normalizedRefCode !== uniqueReferralCode ? normalizedRefCode : '';
  const cleanReferredById = String(params.referredById || '').trim();

  const createPayload: Record<string, any> = {
    email: cleanEmail,
    emailVisibility: true,
    password: cleanPass,
    passwordConfirm: cleanPass,
    name: cleanName,
    full_name: cleanName,
    phone: cleanPhone,
    paystack_account_number: '',
    paystack_bank_name: '',
    paystack_account_name: '',
    referral_code: uniqueReferralCode,
    referred_by: cleanReferredBy,
    referred_by_code: cleanReferredBy,
    referred_by_id: cleanReferredById,
    wallet_balance: 0,
    referral_balance: 0,
    referral_earnings: 0,
    role: 'user',
    is_merchant: false,
    status: 'active',
    account_status: 'active',
  };

  try {
    const created = await runPbRequest((client) =>
      client.collection('users').create(createPayload)
    );

    // Immediately sign in with PocketBase Auth so authStore has a live JWT for Paystack DVA provisioning & PIN Setup
    try {
      const authRes = await runPbRequest((client) =>
        client.collection('users').authWithPassword(cleanEmail, cleanPass)
      );
      let finalRecord = normalizeRecord(authRes.record || created, 'users');
      // If PocketBase stripped custom fields on create, PATCH them now while authenticated
      const patchMissing: Record<string, any> = {};
      if (!isValidSixDigitReferralCode(finalRecord.referral_code)) {
        patchMissing.referral_code = uniqueReferralCode;
      }
      if (cleanReferredBy && !String(finalRecord.referred_by || '').trim()) {
        patchMissing.referred_by = cleanReferredBy;
      }
      if (cleanReferredBy && !String(finalRecord.referred_by_code || '').trim()) {
        patchMissing.referred_by_code = cleanReferredBy;
      }
      if (cleanReferredById && !String(finalRecord.referred_by_id || '').trim()) {
        patchMissing.referred_by_id = cleanReferredById;
      }
      if (Object.keys(patchMissing).length > 0) {
        const patched = await pbPatchUserRecordResilient(String(finalRecord.id), patchMissing);
        if (patched.ok && patched.record) {
          finalRecord = normalizeRecord(patched.record, 'users');
        }
      }
      if (!isValidSixDigitReferralCode(finalRecord.referral_code)) {
        finalRecord.referral_code = uniqueReferralCode;
      }
      if (cleanReferredBy && !finalRecord.referred_by) {
        finalRecord.referred_by = cleanReferredBy;
      }
      if (cleanReferredBy && !finalRecord.referred_by_code) {
        finalRecord.referred_by_code = cleanReferredBy;
      }
      if (cleanReferredById && !finalRecord.referred_by_id) {
        finalRecord.referred_by_id = cleanReferredById;
      }
      return {
        success: true,
        record: finalRecord,
      };
    } catch {
      const norm = normalizeRecord(created, 'users');
      if (!isValidSixDigitReferralCode(norm.referral_code)) {
        norm.referral_code = uniqueReferralCode;
      }
      if (cleanReferredBy && !norm.referred_by) {
        norm.referred_by = cleanReferredBy;
      }
      if (cleanReferredBy && !norm.referred_by_code) {
        norm.referred_by_code = cleanReferredBy;
      }
      if (cleanReferredById && !norm.referred_by_id) {
        norm.referred_by_id = cleanReferredById;
      }
      return {
        success: true,
        record: norm,
      };
    }
  } catch (err: any) {
    return {
      success: false,
      error: formatPocketBaseError(err, 'Registration'),
    };
  }
}

/**
 * Native PocketBase Auth sign-in for Vendor & Buyer accounts.
 * Supports Email directly, or Phone / 10-digit Account Number via lookup.
 * Always fetches the fresh user record from PocketBase so `transaction_pin` and `account_number` are up to date.
 */
export async function pbLoginWithPassword(
  emailOrPhone: string,
  password: string
): Promise<{ success: boolean; record?: any; error?: string }> {
  const cleanId = emailOrPhone.trim();
  const cleanPass = password.trim();
  if (!cleanId || !cleanPass) {
    return { success: false, error: 'Email/phone and password are required.' };
  }

  const attemptAuth = async (identity: string, pwd: string) => {
    const authRes = await runPbRequest((client) =>
      client.collection('users').authWithPassword(identity, pwd)
    );
    const authRec = normalizeRecord(authRes.record, 'users');

    // Automatically ensure `transaction_pin` & `account_number` exist in PocketBase schema if missing from auth record
    if (!recordHasRequiredUserFields(authRes.record)) {
      await pbEnsureUsersSchemaFields().catch(() => {});
    }

    // Fetch fresh record from PocketBase to guarantee latest transaction_pin & account_number
    if (authRec?.id) {
      const fresh = await pbFetchUserRecord(String(authRec.id));
      if (fresh) {
        const merged = {
          ...authRec,
          ...fresh,
          transaction_pin:
            String(fresh.transaction_pin || authRec.transaction_pin || '').trim(),
          pin_hash: String(fresh.pin_hash || authRec.pin_hash || '').trim(),
          pin: String(fresh.pin || authRec.pin || '').trim(),
          paystack_account_number:
            String(fresh.paystack_account_number || authRec.paystack_account_number || '').trim(),
          paystack_bank_name:
            String(fresh.paystack_bank_name || authRec.paystack_bank_name || '').trim(),
          paystack_account_name:
            String(fresh.paystack_account_name || authRec.paystack_account_name || '').trim(),
          account_number:
            String(
              fresh.paystack_account_number ||
                authRec.paystack_account_number ||
                ''
            ).trim(),
          virtual_account_number:
            String(
              fresh.paystack_account_number ||
                authRec.paystack_account_number ||
                ''
            ).trim(),
          referral_code:
            String(fresh.referral_code || authRec.referral_code || '').trim().toUpperCase(),
          referred_by:
            String(fresh.referred_by || authRec.referred_by || '').trim(),
          referral_balance: Number(
            fresh.referral_balance ?? fresh.referral_earnings ?? authRec.referral_balance ?? authRec.referral_earnings ?? 0
          ),
          referral_earnings: Number(
            fresh.referral_earnings ?? fresh.referral_balance ?? authRec.referral_earnings ?? authRec.referral_balance ?? 0
          ),
        };
        if (pb.authStore.isValid) {
          pb.authStore.save(pb.authStore.token, merged);
        }
        return merged;
      }
    }
    return authRec;
  };

  try {
    const record = await attemptAuth(cleanId.includes('@') ? cleanId.toLowerCase() : cleanId, cleanPass);
    return { success: true, record };
  } catch (primaryErr: any) {
    const status = Number(primaryErr?.status ?? 0);
    // Network / server outages should show the real connection error, not "wrong password"
    if (status === 0 || status >= 500) {
      return { success: false, error: formatPocketBaseError(primaryErr, 'Sign in') };
    }

    // Legacy compatibility if a user registered earlier with <8 char padded password
    if (cleanPass.length < 8 && cleanId.includes('@')) {
      try {
        const record = await attemptAuth(cleanId.toLowerCase(), cleanPass.padEnd(8, '0'));
        return { success: true, record };
      } catch {
        // continue
      }
    }

    // If user entered phone number or 10-digit account number, look up email in users collection
    if (!cleanId.includes('@')) {
      try {
        const isAcc = cleanId.startsWith('78') && cleanId.length === 10;
        const list = await runPbRequest(async (client) => {
          if (isAcc) {
            try {
              return await client.collection('users').getList(1, 1, {
                filter: `account_number = ${formatPbFilterLiteral(cleanId)} || virtual_account_number = ${formatPbFilterLiteral(cleanId)}`,
              });
            } catch {
              return await client.collection('users').getList(1, 1, {
                filter: `account_number = ${formatPbFilterLiteral(cleanId)}`,
              });
            }
          }
          return await client.collection('users').getList(1, 1, {
            filter: `phone = ${formatPbFilterLiteral(cleanId)}`,
          });
        });
        const found = list.items?.[0];
        if (found?.email) {
          const record = await attemptAuth(String(found.email), cleanPass);
          return { success: true, record };
        }
      } catch {
        // fall through to formatted error
      }
    }

    return {
      success: false,
      error: formatPocketBaseError(primaryErr, 'Sign in'),
    };
  }
}

/**
 * Update the authenticated user's 4-digit transaction PIN in PocketBase `users` collection
 * via `PATCH /api/collections/users/records/{userId}`.
 * Automatically ensures `transaction_pin` and `account_number` fields exist on PocketBase first
 * and retries seamlessly — NEVER surfaces raw missing-field admin errors.
 */
export async function pbUpdateUserPin(
  userId: string | undefined,
  pin: string
): Promise<{
  success: boolean;
  record?: any;
  needsAdminAuth?: boolean;
  retrying?: boolean;
  error?: string;
}> {
  const cleanPin = String(pin || '').trim();
  if (!/^\d{4}$/.test(cleanPin)) {
    return { success: false, error: 'Transaction PIN must be exactly 4 digits.' };
  }

  const targetId = String(pb.authStore.record?.id || userId || '').trim();
  if (!targetId) {
    return { success: false, error: 'No signed-in user found. Please sign in again.' };
  }

  // Ensure `transaction_pin` & `account_number` fields exist before patching
  await pbEnsureUsersSchemaFields().catch(() => {});

  // Build payload — also persist a real unique account_number if missing or placeholder 7800000000
  const currentRec = pb.authStore.record;
  const existingAcc = String(
    currentRec?.account_number || currentRec?.virtual_account_number || ''
  ).trim();
  const payload: Record<string, any> = {
    transaction_pin: cleanPin,
    pin_hash: cleanPin,
    pin: cleanPin,
  };
  if (!existingAcc || existingAcc === '7800000000' || existingAcc.length < 10) {
    const uniqueAcc = await generateUniquePocketBaseAccountNumber();
    payload.account_number = uniqueAcc;
    payload.virtual_account_number = uniqueAcc;
  }

  const tryPatchAndVerify = async () => {
    const patchRes = await pbPatchUserRecordResilient(targetId, payload);
    if (!patchRes.ok || !patchRes.record) {
      return { ok: false as const, status: patchRes.status, error: patchRes.error };
    }
    const updated = patchRes.record;
    const savedValue = String(
      updated?.transaction_pin || updated?.pin_hash || updated?.pin || ''
    ).trim();
    if (savedValue === cleanPin) {
      markUsersSchemaReady();
      return { ok: true as const, record: normalizeRecord(updated, 'users') };
    }
    return { ok: false as const, missingField: true as const, record: updated };
  };

  // Attempt 1
  const first = await tryPatchAndVerify();
  if (first.ok) {
    return { success: true, record: first.record };
  }

  // If PATCH succeeded (or failed due to missing schema), force-check & auto-create fields now!
  if ((first as any).missingField) {
    resetUsersSchemaReadyFlag();

    for (let attempt = 0; attempt < 2; attempt++) {
      const schemaRes = await pbEnsureUsersSchemaFields({ forceCheck: true });
      if (schemaRes.ready) {
        const retry = await tryPatchAndVerify();
        if (retry.ok) {
          return { success: true, record: retry.record };
        }
      }
      if (schemaRes.needsAdminAuth) {
        return {
          success: false,
          needsAdminAuth: true,
          error: 'Setting up PIN storage...',
        };
      }
      await new Promise((r) => setTimeout(r, 700));
    }

    return {
      success: false,
      retrying: true,
      error: 'Setting up PIN storage...',
    };
  }

  const status = Number((first as any).status ?? 0);
  if (status === 401 || status === 403 || status === 404) {
    const schemaRes = await pbEnsureUsersSchemaFields({ forceCheck: true });
    if (schemaRes.ready) {
      const retry = await tryPatchAndVerify();
      if (retry.ok) {
        return { success: true, record: retry.record };
      }
    }
    if (schemaRes.needsAdminAuth) {
      return {
        success: false,
        needsAdminAuth: true,
        error: 'Setting up PIN storage...',
      };
    }
  }

  return {
    success: false,
    retrying: true,
    error: 'Setting up PIN storage...',
  };
}

export function pbLogout(): void {
  pb.authStore.clear();
}

export function pbGetCurrentAuthRecord(): any | null {
  return pb.authStore.isValid && pb.authStore.record
    ? normalizeRecord(pb.authStore.record, 'users')
    : null;
}

async function fetchPbCollectionAll(
  collectionName: string,
  withVendorExpand: boolean,
  sort?: string
): Promise<{
  items: any[];
  raw: any;
  error: { status: number; message: string } | null;
}> {
  try {
    let resolvedParams: Record<string, string> = {};
    let shouldReverseFallback = false;

    const buildParams = (includeExpand: boolean, sortExpr?: string): Record<string, string> => {
      const p: Record<string, string> = {};
      if (sortExpr) p.sort = sortExpr;
      if (includeExpand) p.expand = 'vendor,vendor_id';
      return p;
    };

    const firstPage = await runPbRequest(async (client) => {
      const candidateConfigs: Array<{ params: Record<string, string>; reverse?: boolean }> = [];
      if (withVendorExpand && sort) {
        candidateConfigs.push({ params: buildParams(true, sort) });
        candidateConfigs.push({ params: buildParams(false, sort) });
      } else if (sort) {
        candidateConfigs.push({ params: buildParams(false, sort) });
      } else if (withVendorExpand) {
        candidateConfigs.push({ params: buildParams(true) });
        candidateConfigs.push({ params: buildParams(false) });
      } else {
        candidateConfigs.push({ params: {} });
      }

      if (sort === '-created') {
        if (withVendorExpand) {
          candidateConfigs.push({ params: buildParams(true, '-created_at') });
        }
        candidateConfigs.push({ params: buildParams(false, '-created_at') });
        candidateConfigs.push({ params: buildParams(false, '-@rowid') });
        candidateConfigs.push({ params: {}, reverse: true });
      }

      let lastErr: any = null;
      for (const candidate of candidateConfigs) {
        try {
          const res = await client.collection(collectionName).getList(1, 200, candidate.params);
          resolvedParams = candidate.params;
          shouldReverseFallback = Boolean(candidate.reverse);
          return res;
        } catch (err: any) {
          lastErr = err;
          const status = Number(err?.status || err?.response?.code || 0);
          if (status === 400) {
            continue;
          }
          throw err;
        }
      }
      throw lastErr;
    });

    const items = Array.isArray(firstPage?.items) ? [...firstPage.items] : [];
    const totalPages = Number(firstPage?.totalPages || 1);
    for (let p = 2; p <= Math.min(totalPages, 10); p++) {
      try {
        const nextPage = await runPbRequest((client) =>
          client.collection(collectionName).getList(p, 200, resolvedParams)
        );
        if (Array.isArray(nextPage?.items)) {
          items.push(...nextPage.items);
        }
      } catch {
        break;
      }
    }

    if (shouldReverseFallback && items.length > 1) {
      items.reverse();
    }

    const emptyBodyWarning =
      !firstPage || typeof firstPage !== 'object' || !Array.isArray(firstPage.items);

    return {
      items,
      raw: firstPage,
      error: emptyBodyWarning
        ? {
            status: 200,
            message: `PocketBase returned an empty non-JSON response from ${POCKETBASE_URL}/api/collections/${collectionName}/records. Verify your PocketBase Cloud URL and confirm the instance is running.`,
          }
        : null,
    };
  } catch (err: any) {
    return {
      items: [],
      raw: null,
      error: {
        status: Number(err?.status || err?.response?.code || 0),
        message: formatPocketBaseError(err, `Fetch ${collectionName}`),
      },
    };
  }
}

/**
 * Fetch PocketBase `vendors` (falling back to `pb_vendors` / `shops` only if empty),
 * cached in memory for 5 minutes with in-flight request deduplication.
 */
export async function pbFetchVendorsCached(options?: {
  forceRefresh?: boolean;
}): Promise<{ vendors: any[]; source: string; error: { status: number; message: string } | null }> {
  return getOrFetchCached(
    'market_pb_vendors_v1',
    async () => {
      const vendorsRes = await fetchPbCollectionAll('vendors', false);
      if (vendorsRes.items.length > 0) {
        return { vendors: vendorsRes.items, source: 'vendors', error: null };
      }
      const pbVendorsRes = await fetchPbCollectionAll('pb_vendors', false);
      if (pbVendorsRes.items.length > 0) {
        return { vendors: pbVendorsRes.items, source: 'pb_vendors', error: null };
      }
      const shopsRes = await fetchPbCollectionAll('shops', false);
      if (shopsRes.items.length > 0) {
        return { vendors: shopsRes.items, source: 'shops', error: null };
      }
      return { vendors: [], source: 'vendors', error: vendorsRes.error };
    },
    {
      ttlMs: CACHE_TTL_5_MIN_MS,
      forceRefresh: options?.forceRefresh,
      shouldCache: (res) => !res.error || res.vendors.length > 0,
    }
  );
}

/**
 * Fetch PocketBase `products` sorted newest-first (`sort: "-created"`, with `expand: 'vendor,vendor_id'`,
 * falling back to `pb_products` only if empty), cached in memory for 5 minutes with in-flight deduplication.
 */
export async function pbFetchProductsCached(options?: {
  forceRefresh?: boolean;
}): Promise<{
  products: any[];
  sourceCollection: string;
  rawProductsResponse: any;
  productsError: { status: number; message: string } | null;
}> {
  return getOrFetchCached(
    'market_pb_products_v1',
    async () => {
      const productsRes = await fetchPbCollectionAll('products', true, '-created');
      if (productsRes.items.length > 0) {
        return {
          products: productsRes.items,
          sourceCollection: 'products',
          rawProductsResponse: productsRes.raw,
          productsError: null,
        };
      }
      const pbProductsRes = await fetchPbCollectionAll('pb_products', true, '-created');
      if (pbProductsRes.items.length > 0) {
        return {
          products: pbProductsRes.items,
          sourceCollection: 'pb_products',
          rawProductsResponse: pbProductsRes.raw,
          productsError: null,
        };
      }
      return {
        products: [],
        sourceCollection: 'products',
        rawProductsResponse: productsRes.raw,
        productsError: productsRes.error,
      };
    },
    {
      ttlMs: CACHE_TTL_5_MIN_MS,
      forceRefresh: options?.forceRefresh,
      shouldCache: (res) => !res.productsError || res.products.length > 0,
    }
  );
}

/**
 * Fetch products + vendors from PocketBase with 5-minute caching and in-flight deduplication.
 * Does NOT refetch on every page open unless `forceRefresh: true` is passed.
 */
export async function pbFetchAllProductsWithVendors(options?: {
  forceRefresh?: boolean;
}): Promise<{
  products: any[];
  vendors: any[];
  sourceCollection: string;
  rawProductsResponse: any;
  productsError: { status: number; message: string } | null;
}> {
  return getOrFetchCached(
    'market_pb_products_with_vendors_v1',
    async () => {
      const [productsData, vendorsData] = await Promise.all([
        pbFetchProductsCached({ forceRefresh: options?.forceRefresh }),
        pbFetchVendorsCached({ forceRefresh: options?.forceRefresh }),
      ]);

      const result = {
        products: productsData.products,
        vendors: vendorsData.vendors,
        sourceCollection: productsData.sourceCollection,
        rawProductsResponse: productsData.rawProductsResponse,
        productsError: productsData.productsError,
      };

      setCachedValue('market_pb_products_with_vendors_v1', result, CACHE_TTL_5_MIN_MS);
      return result;
    },
    {
      ttlMs: CACHE_TTL_5_MIN_MS,
      forceRefresh: options?.forceRefresh,
      shouldCache: (res) => !res.productsError || res.products.length > 0,
    }
  );
}

