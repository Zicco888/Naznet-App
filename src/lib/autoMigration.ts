import {
  POCKETBASE_URL,
  getSavedPbSuperuserToken,
  savePbSuperuserToken,
} from './pocketbaseClient';
import { invalidateCachePrefix } from './imageOptimization';

export const SUPABASE_MIGRATION_URL = 'https://kugfsbjgafpvdqdsmslo.supabase.co';
export const POCKETBASE_MIGRATION_URL = POCKETBASE_URL;

export type MigrationTableName =
  | 'vendors'
  | 'products'
  | 'orders'
  | 'order_items'
  | 'profiles'
  | 'categories';

export const MIGRATION_TABLES: ReadonlyArray<{
  name: MigrationTableName;
  optional?: boolean;
  fallbackSupabaseTable?: string;
}> = [
  { name: 'vendors', fallbackSupabaseTable: 'shops' },
  { name: 'products' },
  { name: 'orders' },
  { name: 'order_items' },
  { name: 'profiles', optional: true },
  { name: 'categories', optional: true },
];

export type MigrationLogLevel = 'info' | 'success' | 'skip' | 'warn' | 'error';

export interface MigrationLogEntry {
  id: string;
  time: string;
  level: MigrationLogLevel;
  message: string;
}

export interface MigrationProgressState {
  currentTable: string;
  currentIndex: number;
  currentTotal: number;
  overallPercent: number;
  statusText: string;
}

export interface MigrationTableStats {
  fetched: number;
  moved: number;
  skipped: number;
  errors: number;
  collectionCreated: boolean;
  notFoundInSupabase: boolean;
}

export interface MigrationSummary {
  vendors: number;
  products: number;
  orders: number;
  order_items: number;
  profiles: number;
  categories: number;
  totalMoved: number;
  totalSkipped: number;
  totalErrors: number;
  needsPbAdminAuth: boolean;
  perTable: Record<MigrationTableName, MigrationTableStats>;
  summaryMessage: string;
}

export interface RunAutoMigrationOptions {
  supabaseKey: string;
  pbAdminEmail?: string;
  pbAdminPassword?: string;
  onLog: (entry: MigrationLogEntry) => void;
  onProgress: (progress: MigrationProgressState) => void;
}

function makeLog(level: MigrationLogLevel, message: string): MigrationLogEntry {
  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    time: new Date().toLocaleTimeString(),
    level,
    message,
  };
}

/**
 * Call PocketBase REST API directly, falling back to same-origin `/api/pb` proxy on CORS/network failure.
 */
async function pbApiFetch(
  apiPath: string,
  init: RequestInit = {},
  pbToken?: string | null
): Promise<{ ok: boolean; status: number; data: any; rawText: string }> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (init.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (pbToken) {
    headers.Authorization = `Bearer ${pbToken}`;
  }

  const doFetch = async (baseUrl: string) => {
    const res = await fetch(`${baseUrl}${apiPath}`, {
      ...init,
      headers,
    });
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
    return await doFetch(POCKETBASE_MIGRATION_URL);
  } catch {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return await doFetch(`${window.location.origin}/api/pb`);
    }
    throw new Error(`Cannot reach PocketBase at ${POCKETBASE_MIGRATION_URL}`);
  }
}

/**
 * Authenticate as PocketBase Superuser (supports PB v0.23+ `_superusers` and legacy `admins` endpoints).
 */
async function authenticatePocketBaseAdmin(
  email: string,
  password: string
): Promise<{ token: string | null; error?: string }> {
  const identity = email.trim();
  const pwd = password.trim();
  if (!identity || !pwd) return { token: null };

  const endpoints = [
    '/api/collections/_superusers/auth-with-password',
    '/api/admins/auth-with-password',
  ];

  let lastError = 'Invalid PocketBase Admin credentials.';
  for (const ep of endpoints) {
    try {
      const res = await pbApiFetch(ep, {
        method: 'POST',
        body: JSON.stringify({ identity, password: pwd }),
      });
      if (res.ok && res.data?.token) {
        const token = String(res.data.token);
        savePbSuperuserToken(token);
        return { token };
      }
      if (res.data?.message) {
        lastError = String(res.data.message);
      }
    } catch (err: any) {
      lastError = err?.message || lastError;
    }
  }
  return { token: null, error: lastError };
}

/**
 * Fetch ALL rows from a Supabase REST table (`GET /rest/v1/{table}?select=*`)
 * with exact headers `apikey` and `Authorization: Bearer {key}`, paginating if >1000 rows,
 * and falling back to same-origin proxy on CORS failure.
 */
async function fetchSupabaseTableRows(
  table: string,
  supabaseKey: string
): Promise<{ status: number; rows: any[]; error?: string }> {
  const cleanKey = supabaseKey.trim();
  const allRows: any[] = [];
  const pageSize = 1000;
  let offset = 0;

  const fetchPage = async (from: number, to: number) => {
    const headers: Record<string, string> = {
      apikey: cleanKey,
      Authorization: `Bearer ${cleanKey}`,
      Accept: 'application/json',
      Range: `${from}-${to}`,
    };

    const directUrl = `${SUPABASE_MIGRATION_URL}/rest/v1/${encodeURIComponent(table)}?select=*`;
    try {
      const res = await fetch(directUrl, { method: 'GET', headers });
      const text = await res.text();
      let data: any = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      return { ok: res.ok, status: res.status, data, text };
    } catch {
      // Fallback to same-origin Express proxy if iframe blocks cross-origin fetch
      if (typeof window !== 'undefined' && window.location?.origin) {
        const proxyUrl = `${window.location.origin}/api/migrate/supabase/${encodeURIComponent(table)}`;
        const res = await fetch(proxyUrl, { method: 'GET', headers });
        const text = await res.text();
        let data: any = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          data = null;
        }
        return { ok: res.ok, status: res.status, data, text };
      }
      throw new Error(`Network error fetching Supabase table "${table}"`);
    }
  };

  for (let page = 0; page < 20; page++) {
    const res = await fetchPage(offset, offset + pageSize - 1);

    if (res.status === 404 || res.data?.code === 'PGRST205') {
      return { status: 404, rows: [] };
    }

    if (!res.ok) {
      const errMsg =
        res.data?.message ||
        res.data?.hint ||
        res.data?.error_description ||
        `Supabase HTTP ${res.status}: ${res.text?.slice(0, 180) || 'Request failed'}`;
      return { status: res.status, rows: [], error: errMsg };
    }

    if (!Array.isArray(res.data)) {
      return { status: res.status, rows: [] };
    }

    allRows.push(...res.data);
    if (res.data.length < pageSize) {
      break;
    }
    offset += pageSize;
  }

  return { status: 200, rows: allRows };
}

/**
 * Infer PocketBase v0.23+ field definitions from sample Supabase rows.
 * Always includes `old_id` (text) and `created`/`updated` autodate fields.
 */
function inferPocketBaseFieldsFromRows(
  tableName: MigrationTableName,
  rows: Record<string, any>[]
): Array<Record<string, any>> {
  const fieldTypeVotes = new Map<string, Set<'text' | 'number' | 'bool' | 'json'>>();

  const addVote = (key: string, value: unknown) => {
    const cleanKey = sanitizePbFieldName(key);
    if (!cleanKey || RESERVED_PB_FIELDS.has(cleanKey)) return;
    if (!fieldTypeVotes.has(cleanKey)) {
      fieldTypeVotes.set(cleanKey, new Set());
    }
    const votes = fieldTypeVotes.get(cleanKey)!;
    if (value === null || value === undefined) return;
    if (typeof value === 'boolean') votes.add('bool');
    else if (typeof value === 'number' && Number.isFinite(value)) votes.add('number');
    else if (typeof value === 'object') votes.add('json');
    else votes.add('text');
  };

  // Ensure canonical helper fields always exist
  addVote('old_id', 'str');
  if (tableName === 'vendors') {
    addVote('shop_name', 'str');
    addVote('name', 'str');
    addVote('location', 'str');
    addVote('phone', 'str');
    addVote('status', 'str');
    addVote('owner_id', 'str');
  } else if (tableName === 'products') {
    addVote('name', 'str');
    addVote('description', 'str');
    addVote('price', 0);
    addVote('stock', 0);
    addVote('image', 'str');
    addVote('image_url', 'str');
    addVote('category', 'str');
    addVote('vendor_id', 'str');
  } else if (tableName === 'orders') {
    addVote('buyer_id', 'str');
    addVote('vendor_id', 'str');
    addVote('total_amount', 0);
    addVote('status', 'str');
    addVote('items', []);
  } else if (tableName === 'order_items') {
    addVote('order_id', 'str');
    addVote('product_id', 'str');
    addVote('quantity', 1);
    addVote('price', 0);
  }

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    for (const [k, v] of Object.entries(row)) {
      addVote(k, v);
    }
  }

  const fields: Array<Record<string, any>> = [];
  for (const [name, votes] of fieldTypeVotes.entries()) {
    let type: 'text' | 'number' | 'bool' | 'json' = 'text';
    if (votes.has('json')) {
      type = 'json';
    } else if (votes.size === 1) {
      type = Array.from(votes)[0];
    } else {
      type = 'text';
    }
    fields.push({ name, type, required: false });
  }

  fields.push({ name: 'created', type: 'autodate', onCreate: true, onUpdate: false });
  fields.push({ name: 'updated', type: 'autodate', onCreate: true, onUpdate: true });

  return fields;
}

const RESERVED_PB_FIELDS = new Set([
  'id',
  'collectionId',
  'collectionName',
  'created',
  'updated',
  'expand',
]);

function sanitizePbFieldName(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, '_');
  if (!cleaned) return '';
  if (/^[0-9]/.test(cleaned)) return `f_${cleaned}`;
  return cleaned;
}

/**
 * Ensure the PocketBase collection exists and (if Superuser token is provided) has `old_id`
 * and all inferred fields from Supabase.
 */
async function ensurePocketBaseCollection(
  tableName: MigrationTableName,
  sampleRows: Record<string, any>[],
  pbToken: string | null,
  onLog: (entry: MigrationLogEntry) => void
): Promise<{
  exists: boolean;
  created: boolean;
  needsAdminAuth: boolean;
  schemaFields: Map<string, string>;
}> {
  const schemaFields = new Map<string, string>();
  const inferredFields = inferPocketBaseFieldsFromRows(tableName, sampleRows);

  // 1. Check if collection already exists (via records list probe)
  const probe = await pbApiFetch(
    `/api/collections/${encodeURIComponent(tableName)}/records?perPage=1`,
    { method: 'GET' },
    pbToken
  );

  // If superuser token is available, read full collection schema so we know exact field types & can add missing fields
  if (pbToken) {
    const metaRes = await pbApiFetch(
      `/api/collections/${encodeURIComponent(tableName)}`,
      { method: 'GET' },
      pbToken
    );

    if (metaRes.ok && metaRes.data) {
      const existingFields: any[] = Array.isArray(metaRes.data.fields)
        ? metaRes.data.fields
        : Array.isArray(metaRes.data.schema)
        ? metaRes.data.schema
        : [];
      const existingNames = new Set(existingFields.map((f: any) => String(f?.name || '')));
      existingFields.forEach((f: any) => {
        if (f?.name) schemaFields.set(String(f.name), String(f.type || 'text'));
      });

      const missingFields = inferredFields.filter(
        (f) => f.type !== 'autodate' && !existingNames.has(f.name)
      );

      if (missingFields.length > 0) {
        const mergedFields = [...existingFields, ...missingFields];
        const patchRes = await pbApiFetch(
          `/api/collections/${encodeURIComponent(metaRes.data.id || tableName)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              fields: mergedFields,
              listRule: metaRes.data.listRule ?? '',
              viewRule: metaRes.data.viewRule ?? '',
              createRule: metaRes.data.createRule ?? '',
              updateRule: metaRes.data.updateRule ?? '',
            }),
          },
          pbToken
        );
        if (patchRes.ok) {
          missingFields.forEach((f) => schemaFields.set(f.name, f.type));
          onLog(
            makeLog(
              'info',
              `Updated PocketBase "${tableName}" schema with ${missingFields.length} missing field(s) (including old_id).`
            )
          );
        } else {
          onLog(
            makeLog(
              'warn',
              `Could not add extra fields to "${tableName}" (HTTP ${patchRes.status}): ${patchRes.data?.message || 'continuing with existing fields'}`
            )
          );
        }
      }

      return { exists: true, created: false, needsAdminAuth: false, schemaFields };
    }
  }

  // If collection already exists (200) without superuser token, inspect fields from first item if any
  if (probe.ok) {
    const sampleItem = probe.data?.items?.[0];
    if (sampleItem && typeof sampleItem === 'object') {
      Object.keys(sampleItem).forEach((k) => {
        if (!RESERVED_PB_FIELDS.has(k)) schemaFields.set(k, typeof sampleItem[k]);
      });
    }
    return { exists: true, created: false, needsAdminAuth: false, schemaFields };
  }

  // 2. Collection does NOT exist (404) -> attempt to auto-create it in PocketBase!
  if (probe.status === 404) {
    onLog(makeLog('info', `Collection "${tableName}" not found in PocketBase. Creating it automatically...`));

    const createPayload = {
      name: tableName,
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '',
      updateRule: '',
      deleteRule: '',
      fields: inferredFields,
    };

    const createRes = await pbApiFetch(
      '/api/collections',
      {
        method: 'POST',
        body: JSON.stringify(createPayload),
      },
      pbToken
    );

    if (createRes.ok) {
      inferredFields.forEach((f) => schemaFields.set(f.name, f.type));
      onLog(
        makeLog(
          'success',
          `Created PocketBase collection "${tableName}" automatically with ${inferredFields.length} fields.`
        )
      );
      return { exists: true, created: true, needsAdminAuth: false, schemaFields };
    }

    const isAuthBlocked = createRes.status === 401 || createRes.status === 403;
    onLog(
      makeLog(
        'error',
        isAuthBlocked
          ? `PocketBase blocked auto-creating "${tableName}" (HTTP ${createRes.status}). Enter your PocketBase Admin Email & Password above so this tool can create "${tableName}" automatically.`
          : `Failed to create PocketBase collection "${tableName}" (HTTP ${createRes.status}): ${createRes.data?.message || createRes.rawText}`
      )
    );
    return {
      exists: false,
      created: false,
      needsAdminAuth: isAuthBlocked,
      schemaFields,
    };
  }

  onLog(
    makeLog(
      'error',
      `Could not access PocketBase collection "${tableName}" (HTTP ${probe.status}): ${probe.data?.message || 'Check API Rules'}`
    )
  );
  return {
    exists: false,
    created: false,
    needsAdminAuth: probe.status === 401 || probe.status === 403,
    schemaFields,
  };
}

/**
 * Load all existing PocketBase records for a collection so we can check `old_id`
 * duplicates reliably even if `old_id` was not indexed or doesn't exist yet on the schema.
 */
async function fetchExistingPocketBaseRecords(
  tableName: MigrationTableName,
  pbToken: string | null
): Promise<any[]> {
  const all: any[] = [];
  for (let page = 1; page <= 20; page++) {
    const res = await pbApiFetch(
      `/api/collections/${encodeURIComponent(tableName)}/records?page=${page}&perPage=200`,
      { method: 'GET' },
      pbToken
    );
    if (!res.ok || !Array.isArray(res.data?.items)) break;
    all.push(...res.data.items);
    if (page >= Number(res.data?.totalPages || 1)) break;
  }
  return all;
}

/**
 * Check PocketBase directly for an existing record with the same `old_id`.
 */
async function checkOldIdExistsInPocketBase(
  tableName: MigrationTableName,
  oldId: string,
  pbToken: string | null,
  knownOldIdMap: Map<string, string>,
  canFilterByOldId: { value: boolean }
): Promise<string | null> {
  if (knownOldIdMap.has(oldId)) {
    return knownOldIdMap.get(oldId) || null;
  }
  if (!canFilterByOldId.value) return null;

  const escaped = oldId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const filterParam = encodeURIComponent(`old_id="${escaped}"`);
  const res = await pbApiFetch(
    `/api/collections/${encodeURIComponent(tableName)}/records?perPage=1&filter=${filterParam}`,
    { method: 'GET' },
    pbToken
  );
  if (res.ok && Array.isArray(res.data?.items) && res.data.items.length > 0) {
    const existingId = String(res.data.items[0].id);
    knownOldIdMap.set(oldId, existingId);
    return existingId;
  }
  // If PocketBase rejects filter because `old_id` column does not exist on collection yet, stop retrying filter
  if (res.status === 400) {
    canFilterByOldId.value = false;
  }
  return null;
}

/**
 * Build a clean PocketBase POST payload from a Supabase row:
 * - NEVER sends Supabase `id` as `id` (PocketBase generates a new 15-char ID)
 * - Always saves Supabase `id` as `old_id` (string)
 * - Remaps foreign keys (`vendor_id`/`shop_id`, `order_id`, `product_id`) to new PocketBase IDs when known
 * - Maps common Naznet field aliases (`shop_name`/`name`, `image`/`image_url`) so Market displays migrated items immediately
 */
function buildPocketBaseInsertPayload(
  tableName: MigrationTableName,
  row: Record<string, any>,
  idMaps: Record<MigrationTableName, Map<string, string>>,
  schemaFields: Map<string, string>
): Record<string, any> {
  const payload: Record<string, any> = {};

  for (const [rawKey, rawVal] of Object.entries(row || {})) {
    const key = sanitizePbFieldName(rawKey);
    if (!key || RESERVED_PB_FIELDS.has(key)) continue;
    if (rawVal === undefined || rawVal === null) continue;

    // Respect PocketBase file fields: never send a non-File URL into a `file` field type
    if (schemaFields.get(key) === 'file') {
      continue;
    }

    payload[key] = rawVal;
  }

  // Save Supabase ID into `old_id` (NEVER as `id`)
  if (row?.id !== undefined && row?.id !== null && String(row.id).trim() !== '') {
    payload.old_id = String(row.id).trim();
  }

  if (tableName === 'vendors') {
    const shopName = String(row.shop_name || row.name || row.business_name || 'Vendor Shop').trim();
    payload.shop_name = shopName;
    payload.name = String(row.name || shopName).trim();
    if (!payload.location) {
      payload.location = String(
        row.location || [row.market_name || row.market, row.state].filter(Boolean).join(', ') || row.address || ''
      ).trim();
    }
    if (!payload.status) {
      payload.status = row.is_approved === true ? 'approved' : 'active';
    }
  }

  if (tableName === 'products') {
    const prodName = String(row.name || row.title || 'Unnamed Product').trim();
    payload.name = prodName;
    payload.price = Number(row.price ?? 0) || 0;
    payload.stock = Number(row.stock ?? row.stock_units ?? 0) || 0;
    const imgUrl =
      (typeof row.image_url === 'string' && row.image_url.trim()) ||
      (typeof row.image === 'string' && row.image.trim()) ||
      (Array.isArray(row.images) && typeof row.images[0] === 'string' ? row.images[0].trim() : '') ||
      '';
    if (imgUrl) {
      if (schemaFields.get('image') !== 'file') {
        payload.image = imgUrl;
      }
      payload.image_url = imgUrl;
    }
    if (!payload.category) {
      payload.category = 'Others';
    }

    // Remap Supabase vendor/shop UUID -> newly migrated PocketBase vendor ID
    const rawVendorRef = String(row.vendor_id || row.shop_id || row.vendor || '').trim();
    if (rawVendorRef) {
      const mappedVendorId = idMaps.vendors.get(rawVendorRef);
      if (mappedVendorId) {
        payload.vendor_id = mappedVendorId;
        payload.shop_id = mappedVendorId;
      } else if (schemaFields.get('vendor_id') === 'relation') {
        // Avoid failing PocketBase relation validation if referenced vendor was not found
        delete payload.vendor_id;
      }
    }
  }

  if (tableName === 'orders') {
    const rawVendorRef = String(row.vendor_id || row.shop_id || '').trim();
    if (rawVendorRef && idMaps.vendors.has(rawVendorRef)) {
      const mapped = idMaps.vendors.get(rawVendorRef)!;
      payload.vendor_id = mapped;
      payload.shop_id = mapped;
    }
  }

  if (tableName === 'order_items') {
    const rawOrderRef = String(row.order_id || '').trim();
    if (rawOrderRef && idMaps.orders.has(rawOrderRef)) {
      payload.order_id = idMaps.orders.get(rawOrderRef)!;
    }
    const rawProdRef = String(row.product_id || '').trim();
    if (rawProdRef && idMaps.products.has(rawProdRef)) {
      payload.product_id = idMaps.products.get(rawProdRef)!;
    }
  }

  // Strictly guarantee `id` is NEVER sent
  delete payload.id;

  return payload;
}

/**
 * Fallback duplicate fingerprint when a PocketBase collection does not yet have an `old_id` field.
 */
function getFallbackRecordFingerprint(tableName: MigrationTableName, row: Record<string, any>): string | null {
  if (!row || typeof row !== 'object') return null;
  if (tableName === 'vendors') {
    const name = String(row.shop_name || row.name || '').trim().toLowerCase();
    const phone = String(row.phone || '').trim().toLowerCase();
    return name ? `vendor:${name}|${phone}` : null;
  }
  if (tableName === 'products') {
    const name = String(row.name || row.title || '').trim().toLowerCase();
    const price = Number(row.price ?? 0) || 0;
    const desc = String(row.description || '').trim().toLowerCase().slice(0, 40);
    return name ? `product:${name}|${price}|${desc}` : null;
  }
  if (tableName === 'categories') {
    const name = String(row.name || row.title || '').trim().toLowerCase();
    return name ? `cat:${name}` : null;
  }
  return null;
}

/**
 * Run complete 1-click Auto Migration from Supabase REST API to PocketBase Cloud.
 */
export async function runSupabaseToPocketBaseAutoMigration(
  options: RunAutoMigrationOptions
): Promise<MigrationSummary> {
  const { supabaseKey, pbAdminEmail, pbAdminPassword, onLog, onProgress } = options;

  const perTable: Record<MigrationTableName, MigrationTableStats> = {
    vendors: { fetched: 0, moved: 0, skipped: 0, errors: 0, collectionCreated: false, notFoundInSupabase: false },
    products: { fetched: 0, moved: 0, skipped: 0, errors: 0, collectionCreated: false, notFoundInSupabase: false },
    orders: { fetched: 0, moved: 0, skipped: 0, errors: 0, collectionCreated: false, notFoundInSupabase: false },
    order_items: { fetched: 0, moved: 0, skipped: 0, errors: 0, collectionCreated: false, notFoundInSupabase: false },
    profiles: { fetched: 0, moved: 0, skipped: 0, errors: 0, collectionCreated: false, notFoundInSupabase: false },
    categories: { fetched: 0, moved: 0, skipped: 0, errors: 0, collectionCreated: false, notFoundInSupabase: false },
  };

  const idMaps: Record<MigrationTableName, Map<string, string>> = {
    vendors: new Map(),
    products: new Map(),
    orders: new Map(),
    order_items: new Map(),
    profiles: new Map(),
    categories: new Map(),
  };

  let needsPbAdminAuth = false;
  let pbToken: string | null = getSavedPbSuperuserToken();

  onLog(makeLog('info', `Starting Auto Migration: ${SUPABASE_MIGRATION_URL} → ${POCKETBASE_MIGRATION_URL}`));

  // Optional PocketBase Superuser auth (enables auto-creating missing collections & adding old_id fields)
  if (pbAdminEmail?.trim() && pbAdminPassword?.trim()) {
    onLog(makeLog('info', 'Authenticating with PocketBase Admin to manage collections & fields...'));
    const authRes = await authenticatePocketBaseAdmin(pbAdminEmail, pbAdminPassword);
    if (authRes.token) {
      pbToken = authRes.token;
      onLog(makeLog('success', 'PocketBase Admin authenticated — missing tables & fields will be created automatically.'));
    } else {
      onLog(makeLog('warn', `PocketBase Admin login failed (${authRes.error}). Continuing with public API rules.`));
    }
  }

  const totalTables = MIGRATION_TABLES.length;

  for (let tIdx = 0; tIdx < totalTables; tIdx++) {
    const tableCfg = MIGRATION_TABLES[tIdx];
    const tableName = tableCfg.name;
    const basePercent = Math.round((tIdx / totalTables) * 100);

    onProgress({
      currentTable: tableName,
      currentIndex: 0,
      currentTotal: 0,
      overallPercent: basePercent,
      statusText: `Fetching ${tableName} from Supabase...`,
    });

    onLog(makeLog('info', `Fetching Supabase table: GET /rest/v1/${tableName}?select=*`));

    let fetchRes = await fetchSupabaseTableRows(tableName, supabaseKey);

    // If `vendors` returns 404 on Supabase, automatically check legacy `shops` table too
    if (fetchRes.status === 404 && tableCfg.fallbackSupabaseTable) {
      onLog(
        makeLog(
          'info',
          `Supabase table "${tableName}" returned 404. Checking fallback table "${tableCfg.fallbackSupabaseTable}"...`
        )
      );
      const fbRes = await fetchSupabaseTableRows(tableCfg.fallbackSupabaseTable, supabaseKey);
      if (fbRes.status === 200) {
        fetchRes = fbRes;
        onLog(
          makeLog(
            'success',
            `Found ${fbRes.rows.length} record(s) in Supabase "${tableCfg.fallbackSupabaseTable}" → migrating into PocketBase "${tableName}".`
          )
        );
      }
    }

    if (fetchRes.status === 404) {
      perTable[tableName].notFoundInSupabase = true;
      onLog(makeLog('skip', `Skipped "${tableName}" (404 — table does not exist in Supabase).`));
      continue;
    }

    if (fetchRes.error) {
      perTable[tableName].errors += 1;
      onLog(makeLog('error', `Error fetching "${tableName}" from Supabase: ${fetchRes.error}`));
      continue;
    }

    const rows = fetchRes.rows;
    perTable[tableName].fetched = rows.length;
    onLog(makeLog('info', `Fetched ${rows.length} record(s) from Supabase "${tableName}".`));

    if (rows.length === 0) {
      onLog(makeLog('skip', `No records in Supabase "${tableName}" to migrate.`));
      continue;
    }

    // Ensure collection exists in PocketBase (create automatically if 404)
    const colStatus = await ensurePocketBaseCollection(tableName, rows, pbToken, onLog);
    perTable[tableName].collectionCreated = colStatus.created;
    if (colStatus.needsAdminAuth) {
      needsPbAdminAuth = true;
    }
    if (!colStatus.exists) {
      perTable[tableName].errors += rows.length;
      continue;
    }

    // Load existing PocketBase records once for fast `old_id` + fingerprint deduplication
    const existingRecords = await fetchExistingPocketBaseRecords(tableName, pbToken);
    const existingFingerprints = new Map<string, string>();
    for (const rec of existingRecords) {
      if (rec?.old_id) {
        idMaps[tableName].set(String(rec.old_id), String(rec.id));
      }
      const fp = getFallbackRecordFingerprint(tableName, rec);
      if (fp) existingFingerprints.set(fp, String(rec.id));
    }

    const canFilterByOldId = { value: true };

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const stepNum = i + 1;
      const tableProgressFraction = stepNum / rows.length;
      const overallPercent = Math.min(
        99,
        Math.round(((tIdx + tableProgressFraction) / totalTables) * 100)
      );

      onProgress({
        currentTable: tableName,
        currentIndex: stepNum,
        currentTotal: rows.length,
        overallPercent,
        statusText: `Migrating ${tableName}: ${stepNum}/${rows.length}...`,
      });

      const oldId = row?.id !== undefined && row?.id !== null ? String(row.id).trim() : '';

      try {
        // 1. Check duplicate by `old_id`
        if (oldId) {
          const existingId = await checkOldIdExistsInPocketBase(
            tableName,
            oldId,
            pbToken,
            idMaps[tableName],
            canFilterByOldId
          );
          if (existingId) {
            perTable[tableName].skipped += 1;
            onLog(makeLog('skip', `[${tableName} ${stepNum}/${rows.length}] Skipped old_id=${oldId} (already exists).`));
            continue;
          }
        }

        // Secondary duplicate guard when `old_id` column does not exist on PocketBase schema yet
        if (!canFilterByOldId.value) {
          const fp = getFallbackRecordFingerprint(tableName, row);
          if (fp && existingFingerprints.has(fp)) {
            const matchedPbId = existingFingerprints.get(fp)!;
            if (oldId) idMaps[tableName].set(oldId, matchedPbId);
            perTable[tableName].skipped += 1;
            onLog(makeLog('skip', `[${tableName} ${stepNum}/${rows.length}] Skipped duplicate record (already in PocketBase).`));
            continue;
          }
        }

        // 2. Build payload (Supabase id -> old_id, never send id)
        const payload = buildPocketBaseInsertPayload(tableName, row, idMaps, colStatus.schemaFields);

        // 3. POST to PocketBase
        let postRes = await pbApiFetch(
          `/api/collections/${encodeURIComponent(tableName)}/records`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          },
          pbToken
        );

        // If a relation field (like vendor_id) failed validation because it held a non-PocketBase ID, retry cleanly without it
        if (!postRes.ok && postRes.status === 400 && postRes.data?.data) {
          const invalidKeys = Object.keys(postRes.data.data);
          const retryPayload = { ...payload };
          let trimmed = false;
          for (const k of invalidKeys) {
            if (k === 'vendor_id' || k === 'shop_id' || k === 'image' || k === 'owner_id') {
              delete retryPayload[k];
              trimmed = true;
            }
          }
          if (trimmed) {
            postRes = await pbApiFetch(
              `/api/collections/${encodeURIComponent(tableName)}/records`,
              {
                method: 'POST',
                body: JSON.stringify(retryPayload),
              },
              pbToken
            );
          }
        }

        if (postRes.ok && postRes.data?.id) {
          const newPbId = String(postRes.data.id);
          if (oldId) {
            idMaps[tableName].set(oldId, newPbId);
          }
          const fp = getFallbackRecordFingerprint(tableName, payload);
          if (fp) existingFingerprints.set(fp, newPbId);
          perTable[tableName].moved += 1;
          const label = payload.name || payload.shop_name || payload.order_number || oldId || newPbId;
          onLog(
            makeLog(
              'success',
              `[${tableName} ${stepNum}/${rows.length}] Migrated "${label}" → PocketBase id=${newPbId}`
            )
          );
        } else {
          perTable[tableName].errors += 1;
          const fieldErrs =
            postRes.data?.data && typeof postRes.data.data === 'object'
              ? Object.entries(postRes.data.data)
                  .map(([f, d]: [string, any]) => `${f}: ${d?.message || 'invalid'}`)
                  .join(', ')
              : '';
          const reason = fieldErrs || postRes.data?.message || `HTTP ${postRes.status}`;
          if (postRes.status === 401 || postRes.status === 403) {
            needsPbAdminAuth = true;
          }
          onLog(
            makeLog(
              'error',
              `[${tableName} ${stepNum}/${rows.length}] Failed (old_id=${oldId || 'n/a'}): ${reason}`
            )
          );
        }
      } catch (recErr: any) {
        perTable[tableName].errors += 1;
        onLog(
          makeLog(
            'error',
            `[${tableName} ${stepNum}/${rows.length}] Error (old_id=${oldId || 'n/a'}): ${recErr?.message || 'Unexpected error'}`
          )
        );
      }
    }
  }

  const totalMoved =
    perTable.vendors.moved +
    perTable.products.moved +
    perTable.orders.moved +
    perTable.order_items.moved +
    perTable.profiles.moved +
    perTable.categories.moved;

  const totalSkipped =
    perTable.vendors.skipped +
    perTable.products.skipped +
    perTable.orders.skipped +
    perTable.order_items.skipped +
    perTable.profiles.skipped +
    perTable.categories.skipped;

  const totalErrors =
    perTable.vendors.errors +
    perTable.products.errors +
    perTable.orders.errors +
    perTable.order_items.errors +
    perTable.profiles.errors +
    perTable.categories.errors;

  const summaryMessage = `Migration Complete! ${perTable.vendors.moved} vendors, ${perTable.products.moved} products, ${perTable.orders.moved} orders, ${perTable.order_items.moved} order_items moved.`;

  onProgress({
    currentTable: 'done',
    currentIndex: totalMoved,
    currentTotal: totalMoved,
    overallPercent: 100,
    statusText: summaryMessage,
  });

  onLog(makeLog('success', summaryMessage));

  // Immediately invalidate Market / Shop / Directory / Markets caches and notify all live screens (no browser refresh needed!)
  invalidateCachePrefix('market_');
  invalidateCachePrefix('markets_');
  invalidateCachePrefix('shop_');
  invalidateCachePrefix('directory_');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('naznet_market_updated'));
    window.dispatchEvent(new Event('naznet_merchants_updated'));
    window.dispatchEvent(new Event('naznet_market_orders_updated'));
  }

  return {
    vendors: perTable.vendors.moved,
    products: perTable.products.moved,
    orders: perTable.orders.moved,
    order_items: perTable.order_items.moved,
    profiles: perTable.profiles.moved,
    categories: perTable.categories.moved,
    totalMoved,
    totalSkipped,
    totalErrors,
    needsPbAdminAuth,
    perTable,
    summaryMessage,
  };
}

export const TEMPORARY_MIGRATED_USER_PASSWORD = 'Naznet123!';

export interface UsersMigrationSummary {
  fetched: number;
  moved: number;
  skipped: number;
  errors: number;
  needsPbAdminAuth: boolean;
  summaryMessage: string;
}

export interface RunUsersMigrationOptions {
  serviceRoleKey: string;
  pbAdminEmail?: string;
  pbAdminPassword?: string;
  onLog: (entry: MigrationLogEntry) => void;
  onProgress: (progress: MigrationProgressState) => void;
}

/**
 * Fetch ALL users from Supabase Auth Admin API:
 * GET /auth/v1/admin/users?page=1&perPage=1000
 * Uses exact headers `apikey` and `Authorization: Bearer {service_key}`,
 * with automatic same-origin proxy fallback on CORS/network errors.
 */
async function fetchAllSupabaseAuthUsers(
  serviceRoleKey: string,
  onLog: (entry: MigrationLogEntry) => void
): Promise<{ ok: boolean; users: any[]; error?: string }> {
  const cleanKey = serviceRoleKey.trim();
  const allUsers: any[] = [];
  const perPage = 1000;

  const fetchAuthPage = async (page: number) => {
    const headers: Record<string, string> = {
      apikey: cleanKey,
      Authorization: `Bearer ${cleanKey}`,
      Accept: 'application/json',
    };

    const directUrl = `${SUPABASE_MIGRATION_URL}/auth/v1/admin/users?page=${page}&perPage=${perPage}&per_page=${perPage}`;
    try {
      const res = await fetch(directUrl, { method: 'GET', headers });
      const text = await res.text();
      let data: any = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      return { ok: res.ok, status: res.status, data, text };
    } catch {
      // Fallback to same-origin Express proxy if iframe blocks cross-origin Auth Admin request
      if (typeof window !== 'undefined' && window.location?.origin) {
        const proxyUrl = `${window.location.origin}/api/migrate/supabase-auth-users?page=${page}&perPage=${perPage}`;
        const res = await fetch(proxyUrl, { method: 'GET', headers });
        const text = await res.text();
        let data: any = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          data = null;
        }
        return { ok: res.ok, status: res.status, data, text };
      }
      throw new Error('Network error fetching Supabase Auth Admin users');
    }
  };

  for (let page = 1; page <= 50; page++) {
    onLog(
      makeLog(
        'info',
        `Fetching Supabase Auth users: GET /auth/v1/admin/users?page=${page}&perPage=${perPage}`
      )
    );
    const res = await fetchAuthPage(page);

    if (!res.ok) {
      const errMsg =
        res.data?.msg ||
        res.data?.message ||
        res.data?.error_description ||
        res.data?.error ||
        `Supabase Auth Admin HTTP ${res.status}`;
      return { ok: false, users: allUsers, error: errMsg };
    }

    const batch: any[] = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data?.users)
      ? res.data.users
      : [];

    allUsers.push(...batch);

    if (batch.length < perPage) {
      break;
    }
  }

  return { ok: true, users: allUsers };
}

/**
 * Load all existing PocketBase `users` records (paginated) for duplicate detection by `old_id` and `email`.
 */
async function fetchExistingPocketBaseUsers(pbToken: string | null): Promise<any[]> {
  const all: any[] = [];
  for (let page = 1; page <= 50; page++) {
    const res = await pbApiFetch(
      `/api/collections/users/records?page=${page}&perPage=200`,
      { method: 'GET' },
      pbToken
    );
    if (!res.ok || !Array.isArray(res.data?.items)) break;
    all.push(...res.data.items);
    if (page >= Number(res.data?.totalPages || 1)) break;
  }
  return all;
}

/**
 * If PocketBase Superuser token is available, ensure `old_id`, `phone`, and `full_name`
 * exist on the `users` auth collection so migrated fields persist cleanly.
 */
async function ensurePocketBaseUsersFields(
  pbToken: string | null,
  onLog: (entry: MigrationLogEntry) => void
): Promise<void> {
  if (!pbToken) return;
  const metaRes = await pbApiFetch('/api/collections/users', { method: 'GET' }, pbToken);
  if (!metaRes.ok || !metaRes.data) return;

  const existingFields: any[] = Array.isArray(metaRes.data.fields)
    ? metaRes.data.fields
    : Array.isArray(metaRes.data.schema)
    ? metaRes.data.schema
    : [];
  const existingNames = new Set(existingFields.map((f: any) => String(f?.name || '')));

  const desiredFields = [
    { name: 'old_id', type: 'text', required: false },
    { name: 'phone', type: 'text', required: false },
    { name: 'full_name', type: 'text', required: false },
    { name: 'name', type: 'text', required: false },
  ];

  const missingFields = desiredFields.filter((f) => !existingNames.has(f.name));
  if (missingFields.length === 0) return;

  const patchRes = await pbApiFetch(
    `/api/collections/${encodeURIComponent(metaRes.data.id || 'users')}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        fields: [...existingFields, ...missingFields],
      }),
    },
    pbToken
  );

  if (patchRes.ok) {
    onLog(
      makeLog(
        'info',
        `Updated PocketBase "users" collection schema with ${missingFields.map((f) => f.name).join(', ')}.`
      )
    );
  }
}

/**
 * Migrate users from Supabase Auth Admin API into PocketBase `users` collection.
 * NEVER migrates hashed Supabase passwords — sets temporary password `Naznet123!`.
 */
export async function runSupabaseUsersMigration(
  options: RunUsersMigrationOptions
): Promise<UsersMigrationSummary> {
  const { serviceRoleKey, pbAdminEmail, pbAdminPassword, onLog, onProgress } = options;

  let fetched = 0;
  let moved = 0;
  let skipped = 0;
  let errors = 0;
  let needsPbAdminAuth = false;
  let pbToken: string | null = null;

  onLog(
    makeLog(
      'info',
      `Starting Users Migration: ${SUPABASE_MIGRATION_URL}/auth/v1/admin/users → ${POCKETBASE_MIGRATION_URL}/api/collections/users/records`
    )
  );

  onProgress({
    currentTable: 'users',
    currentIndex: 0,
    currentTotal: 0,
    overallPercent: 5,
    statusText: 'Connecting to Supabase Auth Admin API...',
  });

  // Optional PocketBase Superuser auth (allows setting `verified: true` & adding `old_id`/`phone` fields if missing)
  if (pbAdminEmail?.trim() && pbAdminPassword?.trim()) {
    onLog(makeLog('info', 'Authenticating with PocketBase Admin...'));
    const authRes = await authenticatePocketBaseAdmin(pbAdminEmail, pbAdminPassword);
    if (authRes.token) {
      pbToken = authRes.token;
      onLog(makeLog('success', 'PocketBase Admin authenticated.'));
      await ensurePocketBaseUsersFields(pbToken, onLog);
    } else {
      onLog(makeLog('warn', `PocketBase Admin login failed (${authRes.error}). Continuing with public rules.`));
    }
  } else {
    const savedSu = getSavedPbSuperuserToken();
    if (savedSu) {
      pbToken = savedSu;
      await ensurePocketBaseUsersFields(pbToken, onLog);
    }
  }

  // 1. Fetch all Supabase Auth users
  const authUsersRes = await fetchAllSupabaseAuthUsers(serviceRoleKey, onLog);
  if (!authUsersRes.ok) {
    const errMsg = authUsersRes.error || 'Failed to fetch Supabase Auth users.';
    onLog(makeLog('error', `Supabase Auth Admin error: ${errMsg}`));
    const summaryMessage = `Users Migration failed: ${errMsg}`;
    onProgress({
      currentTable: 'users',
      currentIndex: 0,
      currentTotal: 0,
      overallPercent: 100,
      statusText: summaryMessage,
    });
    return { fetched: 0, moved: 0, skipped: 0, errors: 1, needsPbAdminAuth, summaryMessage };
  }

  const supabaseUsers = authUsersRes.users;
  fetched = supabaseUsers.length;
  onLog(makeLog('info', `Fetched ${fetched} user(s) from Supabase Auth.`));

  if (fetched === 0) {
    const summaryMessage = 'Users Migration Complete! 0 users found in Supabase Auth.';
    onProgress({
      currentTable: 'users',
      currentIndex: 0,
      currentTotal: 0,
      overallPercent: 100,
      statusText: summaryMessage,
    });
    onLog(makeLog('info', summaryMessage));
    return { fetched: 0, moved: 0, skipped: 0, errors: 0, needsPbAdminAuth, summaryMessage };
  }

  // 2. Load existing PocketBase users for duplicate detection (by old_id OR email)
  const existingPbUsers = await fetchExistingPocketBaseUsers(pbToken);
  const existingOldIds = new Set<string>();
  const existingEmails = new Set<string>();
  for (const u of existingPbUsers) {
    if (u?.old_id) existingOldIds.add(String(u.old_id).trim());
    if (u?.email) existingEmails.add(String(u.email).trim().toLowerCase());
  }
  onLog(
    makeLog(
      'info',
      `Found ${existingPbUsers.length} existing user(s) in PocketBase (duplicates by old_id or email will be skipped).`
    )
  );

  // 3. Migrate each user to PocketBase `users` collection
  for (let i = 0; i < supabaseUsers.length; i++) {
    const sbUser = supabaseUsers[i];
    const stepNum = i + 1;
    const pct = Math.min(99, Math.max(10, Math.round((stepNum / supabaseUsers.length) * 100)));

    onProgress({
      currentTable: 'users',
      currentIndex: stepNum,
      currentTotal: supabaseUsers.length,
      overallPercent: pct,
      statusText: `Migrating users: ${stepNum}/${supabaseUsers.length}...`,
    });

    const oldId = String(sbUser?.id || '').trim();
    const rawEmail = String(sbUser?.email || '').trim().toLowerCase();
    const meta = (sbUser?.user_metadata && typeof sbUser.user_metadata === 'object'
      ? sbUser.user_metadata
      : {}) as Record<string, any>;

    if (!rawEmail) {
      skipped += 1;
      onLog(makeLog('skip', `[${stepNum}/${fetched}] Skipped user (old_id=${oldId || 'n/a'}): missing email.`));
      continue;
    }

    if ((oldId && existingOldIds.has(oldId)) || existingEmails.has(rawEmail)) {
      skipped += 1;
      onLog(makeLog('skip', `Skipped existing user: ${rawEmail}`));
      continue;
    }

    const displayName = String(
      meta.full_name ||
        meta.display_name ||
        meta.name ||
        rawEmail.split('@')[0] ||
        'Naznet User'
    ).trim();

    const phone = String(meta.phone || sbUser?.phone || '').trim();

    // NEVER copy hashed Supabase password; assign temporary password `Naznet123!`
    const payload: Record<string, any> = {
      email: rawEmail,
      name: displayName,
      full_name: displayName,
      phone,
      old_id: oldId,
      emailVisibility: true,
      verified: true,
      password: TEMPORARY_MIGRATED_USER_PASSWORD,
      passwordConfirm: TEMPORARY_MIGRATED_USER_PASSWORD,
    };

    try {
      let postRes = await pbApiFetch(
        '/api/collections/users/records',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        pbToken
      );

      // PocketBase non-superuser create requests may reject `verified: true` — retry cleanly without `verified`
      if (!postRes.ok && (postRes.status === 400 || postRes.status === 403)) {
        const emailErrCode = String(postRes.data?.data?.email?.code || '').toLowerCase();
        const emailErrMsg = String(postRes.data?.data?.email?.message || '').toLowerCase();
        if (
          emailErrCode.includes('not_unique') ||
          emailErrMsg.includes('unique') ||
          emailErrMsg.includes('already')
        ) {
          existingEmails.add(rawEmail);
          if (oldId) existingOldIds.add(oldId);
          skipped += 1;
          onLog(makeLog('skip', `Skipped existing user: ${rawEmail}`));
          continue;
        }

        const retryPayload = { ...payload };
        delete retryPayload.verified;
        postRes = await pbApiFetch(
          '/api/collections/users/records',
          {
            method: 'POST',
            body: JSON.stringify(retryPayload),
          },
          pbToken
        );
      }

      if (postRes.ok && postRes.data?.id) {
        moved += 1;
        existingEmails.add(rawEmail);
        if (oldId) existingOldIds.add(oldId);
        onLog(makeLog('success', `Migrated user: ${rawEmail}`));
      } else {
        const emailErrCode = String(postRes.data?.data?.email?.code || '').toLowerCase();
        const emailErrMsg = String(postRes.data?.data?.email?.message || '').toLowerCase();
        if (
          emailErrCode.includes('not_unique') ||
          emailErrMsg.includes('unique') ||
          emailErrMsg.includes('already')
        ) {
          existingEmails.add(rawEmail);
          if (oldId) existingOldIds.add(oldId);
          skipped += 1;
          onLog(makeLog('skip', `Skipped existing user: ${rawEmail}`));
        } else {
          errors += 1;
          if (postRes.status === 401 || postRes.status === 403) {
            needsPbAdminAuth = true;
          }
          const fieldErrs =
            postRes.data?.data && typeof postRes.data.data === 'object'
              ? Object.entries(postRes.data.data)
                  .map(([f, d]: [string, any]) => `${f}: ${d?.message || 'invalid'}`)
                  .join(', ')
              : '';
          const reason = fieldErrs || postRes.data?.message || `HTTP ${postRes.status}`;
          onLog(makeLog('error', `Failed user ${rawEmail}: ${reason}`));
        }
      }
    } catch (err: any) {
      errors += 1;
      onLog(makeLog('error', `Error migrating ${rawEmail}: ${err?.message || 'Unexpected error'}`));
    }
  }

  const summaryMessage = `Users Migration Complete! ${moved} user(s) migrated, ${skipped} skipped, ${errors} error(s) out of ${fetched} Supabase user(s).`;

  onProgress({
    currentTable: 'users',
    currentIndex: fetched,
    currentTotal: fetched,
    overallPercent: 100,
    statusText: summaryMessage,
  });

  onLog(makeLog('success', summaryMessage));

  // Notify Users Overview & live screens to immediately reload from PocketBase `users` collection
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('naznet_users_updated'));
  }

  return {
    fetched,
    moved,
    skipped,
    errors,
    needsPbAdminAuth,
    summaryMessage,
  };
}
