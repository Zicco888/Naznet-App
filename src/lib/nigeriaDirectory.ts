import {
  pb,
  pbDb,
  POCKETBASE_URL,
  runPbRequest,
  pbFetchVendorsCached,
  pbFetchProductsCached,
  getSavedPbSuperuserToken,
  pbAuthenticateSuperuser,
} from './pocketbaseClient';
import {
  DirectoryCategory,
  MarketSeedItem,
  NIGERIA_MARKETS_CATALOG,
  inferLegacyShopDirectoryMeta,
} from '../data/nigeriaDirectoryCatalog';
import { resolveShopPhotoFields } from './shopInvoices';
import {
  BusinessCategoryLabel,
  normalizeBusinessCategory,
  resolveShopBusinessCategory,
  resolveShopCacRcNumber,
  toDirectoryCategoryKey,
} from './businessCategories';
import {
  CACHE_TTL_5_MIN_MS,
  cloneFileToMemory,
  compressImageBeforeUpload,
  compressImageToSmallDataUrl,
  UPLOAD_MAX_WIDTH,
  UPLOAD_JPEG_QUALITY,
  UPLOAD_MAX_BYTES,
  getCachedValue,
  setCachedValue,
  getOrFetchCached,
  invalidateCachePrefix,
} from './imageOptimization';
import {
  uploadImageToCloudinaryDetailed,
  CLOUDINARY_PRODUCTS_FOLDER,
  CLOUDINARY_SHOPS_FOLDER,
} from './cloudinary';
import { isShopOpen } from './shopStatus';

export interface DirectoryBusiness {
  id: string;
  name: string;
  business_category: DirectoryCategory;
  business_category_label?: BusinessCategoryLabel;
  business_type: string;
  state: string;
  city: string;
  market_name?: string | null;
  sellingLocation?: string | null;
  selling_location?: string | null;
  phone?: string | null;
  description?: string | null;
  price_range?: string | null;
  owner_id?: string | null;
  owner_name?: string | null;
  shop_id?: string | null;
  logo_url?: string | null;
  photos?: string[];
  owner_photo_url?: string | null;
  cac_certificate_url?: string | null;
  cac_rc_number?: string | null;
  cac_verified?: boolean;
  stall_number?: string | null;
  rating: number;
  is_verified: boolean;
  is_active: boolean;
  status: 'pending' | 'approved' | 'rejected' | string;
  created_at?: string;
  product_count?: number;
}

export interface DirectoryMarket extends MarketSeedItem {
  id: string;
  is_active: boolean;
  seller_count?: number;
}

// Kept as empty compatibility stubs for legacy merchant/product screens that still reference them
export const SHOP_STORAGE_SETUP_SQL = '';
export const PRODUCTS_MIGRATION_SQL = '';

// In-memory PocketBase Superuser token (never persisted to storage) for auto-creating missing collections
let cachedPbDirectoryAdminToken: string | null = null;

/**
 * Low-level PocketBase REST helper with automatic same-origin `/api/pb` proxy fallback.
 */
async function pbDirectoryFetch(
  apiPath: string,
  init: RequestInit = {},
  tokenOverride?: string | null
): Promise<{ ok: boolean; status: number; data: any; rawText: string }> {
  const token =
    tokenOverride ??
    cachedPbDirectoryAdminToken ??
    getSavedPbSuperuserToken() ??
    pb.authStore.token ??
    null;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (init.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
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
 * Authenticate a PocketBase Superuser (supports PB v0.23+ `_superusers` and legacy `admins`).
 * Keeps token strictly in memory for auto-creating missing PocketBase collections.
 */
export async function authenticatePocketBaseDirectoryAdmin(
  email: string,
  password: string
): Promise<{ success: boolean; token?: string; error?: string }> {
  const res = await pbAuthenticateSuperuser(email, password);
  if (res.success && res.token) {
    cachedPbDirectoryAdminToken = res.token;
    return { success: true, token: res.token };
  }
  return { success: false, error: res.error || 'Invalid PocketBase Admin credentials.' };
}

const DIRECTORY_BUSINESSES_PB_SCHEMA = {
  name: 'directory_businesses',
  type: 'base',
  listRule: '',
  viewRule: '',
  createRule: '',
  updateRule: '',
  deleteRule: '',
  fields: [
    { name: 'name', type: 'text', required: true },
    { name: 'category', type: 'text', required: false },
    { name: 'business_category', type: 'text', required: false },
    { name: 'type', type: 'text', required: false },
    { name: 'business_type', type: 'text', required: false },
    { name: 'state', type: 'text', required: false },
    { name: 'city', type: 'text', required: false },
    { name: 'market', type: 'text', required: false },
    { name: 'market_name', type: 'text', required: false },
    { name: 'sellingLocation', type: 'text', required: false },
    { name: 'selling_location', type: 'text', required: false },
    { name: 'phone', type: 'text', required: false },
    { name: 'cac_number', type: 'text', required: false },
    { name: 'cac_rc_number', type: 'text', required: false },
    { name: 'cac_certificate_url', type: 'text', required: false },
    { name: 'cac_verified', type: 'bool', required: false },
    { name: 'status', type: 'text', required: false },
    { name: 'logo_url', type: 'text', required: false },
    { name: 'photos', type: 'json', required: false },
    { name: 'owner_photo_url', type: 'text', required: false },
    { name: 'owner_id', type: 'text', required: false },
    { name: 'owner_name', type: 'text', required: false },
    { name: 'shop_id', type: 'text', required: false },
    { name: 'description', type: 'text', required: false },
    { name: 'price_range', type: 'text', required: false },
    { name: 'stall_number', type: 'text', required: false },
    { name: 'rating', type: 'number', required: false },
    { name: 'is_verified', type: 'bool', required: false },
    { name: 'is_active', type: 'bool', required: false },
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
  ],
};

const MARKETS_PB_SCHEMA = {
  name: 'markets',
  type: 'base',
  listRule: '',
  viewRule: '',
  createRule: '',
  updateRule: '',
  deleteRule: '',
  fields: [
    { name: 'name', type: 'text', required: true },
    { name: 'state', type: 'text', required: false },
    { name: 'city', type: 'text', required: false },
    { name: 'type', type: 'text', required: false },
    { name: 'is_active', type: 'bool', required: false },
    { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
    { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
  ],
};

/**
 * Check if a PocketBase collection exists; if missing (404), create it automatically.
 */
export async function ensurePocketBaseDirectoryCollection(
  collectionName: 'directory_businesses' | 'markets',
  adminToken?: string | null
): Promise<{
  exists: boolean;
  created: boolean;
  needsPbAdminAuth: boolean;
  error?: string;
}> {
  const probe = await pbDirectoryFetch(
    `/api/collections/${encodeURIComponent(collectionName)}/records?perPage=1`,
    { method: 'GET' },
    adminToken
  );

  if (probe.ok) {
    return { exists: true, created: false, needsPbAdminAuth: false };
  }

  if (probe.status === 404) {
    const schemaPayload =
      collectionName === 'directory_businesses'
        ? DIRECTORY_BUSINESSES_PB_SCHEMA
        : MARKETS_PB_SCHEMA;

    const createRes = await pbDirectoryFetch(
      '/api/collections',
      {
        method: 'POST',
        body: JSON.stringify(schemaPayload),
      },
      adminToken
    );

    if (createRes.ok) {
      return { exists: true, created: true, needsPbAdminAuth: false };
    }

    const needsAuth = createRes.status === 401 || createRes.status === 403;
    return {
      exists: false,
      created: false,
      needsPbAdminAuth: needsAuth,
      error: needsAuth
        ? `PocketBase collection "${collectionName}" does not exist yet. Sign in with PocketBase Admin credentials to create it automatically.`
        : createRes.data?.message || `Could not create PocketBase collection "${collectionName}" (HTTP ${createRes.status}).`,
    };
  }

  return {
    exists: false,
    created: false,
    needsPbAdminAuth: probe.status === 401 || probe.status === 403,
    error: probe.data?.message || `PocketBase error accessing "${collectionName}" (HTTP ${probe.status}).`,
  };
}

/**
 * Ensure BOTH `directory_businesses` and `markets` collections exist in PocketBase.
 */
export async function ensureDirectoryCollectionsInPocketBase(
  adminToken?: string | null
): Promise<{
  success: boolean;
  createdCollections: string[];
  needsPbAdminAuth: boolean;
  error?: string;
}> {
  const createdCollections: string[] = [];
  let needsPbAdminAuth = false;
  let lastError: string | undefined;

  for (const col of ['directory_businesses', 'markets'] as const) {
    const res = await ensurePocketBaseDirectoryCollection(col, adminToken);
    if (res.created) createdCollections.push(col);
    if (res.needsPbAdminAuth) needsPbAdminAuth = true;
    if (!res.exists && res.error) lastError = res.error;
  }

  return {
    success: !needsPbAdminAuth && !lastError,
    createdCollections,
    needsPbAdminAuth,
    error: lastError,
  };
}

/**
 * Paginate ALL records from a PocketBase collection safely (never fails on missing sort fields).
 */
async function listAllPocketBaseRecords(
  collectionName: string,
  adminToken?: string | null
): Promise<{ ok: boolean; status: number; items: any[] }> {
  const items: any[] = [];
  for (let page = 1; page <= 25; page++) {
    const res = await pbDirectoryFetch(
      `/api/collections/${encodeURIComponent(collectionName)}/records?page=${page}&perPage=200`,
      { method: 'GET' },
      adminToken
    );
    if (!res.ok) {
      return { ok: false, status: res.status, items };
    }
    const batch = Array.isArray(res.data?.items) ? res.data.items : [];
    items.push(...batch);
    if (page >= Number(res.data?.totalPages || 1)) break;
  }
  return { ok: true, status: 200, items };
}

function normalizePhotosArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((x) => String(x || '').trim()).filter(Boolean);
      }
    } catch {
      return [raw.trim()];
    }
  }
  return [];
}

function normalizeCategoryKey(raw: unknown): DirectoryCategory {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'company' || s.includes('company')) return 'company';
  if (s === 'factory' || s.includes('factory')) return 'factory';
  if (s === 'farm' || s.includes('farm')) return 'farm';
  return 'market';
}

function mapPocketBaseDirectoryRecord(r: any): DirectoryBusiness {
  const cat = normalizeCategoryKey(r.business_category || r.category);
  const photos = normalizePhotosArray(r.photos);
  const logoUrl = r.logo_url || photos[0] || null;
  const statusStr = String(
    r.status || (r.is_active === false ? 'pending' : 'approved')
  ).toLowerCase();

  return {
    id: String(r.id),
    name: String(r.name || 'Naznet Business').trim(),
    business_category: cat,
    business_category_label: normalizeBusinessCategory(r.business_category || r.category || cat),
    business_type: String(r.business_type || r.type || 'General Merchandise').trim(),
    state: String(r.state || 'FCT Abuja').trim(),
    city: String(r.city || '').trim(),
    market_name: r.market_name || r.market || null,
    sellingLocation: r.sellingLocation || r.selling_location || null,
    selling_location: r.selling_location || r.sellingLocation || null,
    phone: r.phone || null,
    description: r.description || null,
    price_range: r.price_range || null,
    owner_id: r.owner_id ? String(r.owner_id) : null,
    owner_name: r.owner_name || null,
    shop_id: r.shop_id ? String(r.shop_id) : null,
    logo_url: logoUrl,
    photos,
    owner_photo_url: r.owner_photo_url || photos[1] || null,
    cac_certificate_url: r.cac_certificate_url || photos[2] || null,
    cac_rc_number: r.cac_rc_number || r.cac_number || null,
    cac_verified: Boolean(r.cac_verified),
    stall_number: r.stall_number || null,
    rating: Number(r.rating ?? 4.8) || 4.8,
    is_verified: r.is_verified !== undefined ? Boolean(r.is_verified) : statusStr === 'approved',
    is_active: r.is_active !== undefined ? Boolean(r.is_active) : statusStr !== 'rejected',
    status: statusStr,
    created_at: r.created_at || r.created || undefined,
  };
}

export function isDirectoryTableMissingError(error: any): boolean {
  if (!error) return false;
  const status = Number(error?.status || error?.code || 0);
  const msg = String(error?.message || '').toLowerCase();
  return status === 404 || msg.includes('missing collection') || msg.includes('does not exist');
}

/**
 * Fetch directory businesses purely from PocketBase (`directory_businesses` + PocketBase `vendors`/`shops` enrichment).
 */
export async function fetchDirectoryBusinessesFromPocketBase(options?: {
  includePending?: boolean;
  forceRefresh?: boolean;
}): Promise<{
  businesses: DirectoryBusiness[];
  tablesMissing: boolean;
  collectionMissing: boolean;
  error?: string;
}> {
  const includePending = Boolean(options?.includePending);
  const cacheKey = `directory_businesses_${includePending ? 'all' : 'approved'}`;

  return getOrFetchCached(
    cacheKey,
    async () => {
      let collectionMissing = false;
      let rows: DirectoryBusiness[] = [];

      // Fetch directory_businesses, cached vendors, and cached products in parallel (5-min shared cache)
      const [pbRes, vendorsData, productsData] = await Promise.all([
        listAllPocketBaseRecords('directory_businesses').catch(() => ({
          ok: false,
          status: 0,
          items: [] as any[],
        })),
        pbFetchVendorsCached({ forceRefresh: options?.forceRefresh }).catch(() => ({
          vendors: [] as any[],
          source: 'vendors',
          error: null,
        })),
        pbFetchProductsCached({ forceRefresh: options?.forceRefresh }).catch(() => ({
          products: [] as any[],
          sourceCollection: 'products',
          rawProductsResponse: null,
          productsError: null,
        })),
      ]);

      if (!pbRes.ok) {
        if (pbRes.status === 404) {
          collectionMissing = true;
        }
      } else {
        for (const r of pbRes.items) {
          const mapped = mapPocketBaseDirectoryRecord(r);
          if (!includePending && (!mapped.is_active || mapped.status !== 'approved')) {
            continue;
          }
          rows.push(mapped);
        }
      }

      // Merge & enrich from 5-min cached PocketBase vendors/shops
      const shopRows = vendorsData.vendors || [];
      if (shopRows.length > 0) {
        const userNameById = new Map<string, string>();
        try {
          const usersCacheRes = await getOrFetchCached(
            'directory_pb_users_lookup_v1',
            () => listAllPocketBaseRecords('users'),
            { ttlMs: CACHE_TTL_5_MIN_MS, forceRefresh: options?.forceRefresh }
          );
          if (usersCacheRes.ok) {
            usersCacheRes.items.forEach((u: any) => {
              const label = u.full_name || u.name || (u.email ? String(u.email).split('@')[0] : '');
              if (u.id && label) {
                userNameById.set(String(u.id), String(label));
              }
            });
          }
        } catch {
          // users lookup optional
        }

      const shopById = new Map<string, any>();
      const shopByName = new Map<string, any>();
      shopRows.forEach((s: any) => {
        const sName = String(s.name || s.shop_name || s.business_name || '').trim();
        if (s.id) shopById.set(String(s.id), s);
        if (sName) shopByName.set(sName.toLowerCase(), s);
      });

      // Enrich existing directory_businesses rows with matching vendor/shop photos, owner name, CAC, stall_number
      rows.forEach((b) => {
        const matchedShop =
          (b.shop_id && shopById.get(String(b.shop_id))) ||
          shopByName.get(b.name.trim().toLowerCase());
        if (matchedShop) {
          const resolvedPhotos = resolveShopPhotoFields(matchedShop);
          b.shop_id = b.shop_id || String(matchedShop.id);
          b.owner_id = b.owner_id || (matchedShop.owner_id ? String(matchedShop.owner_id) : null);
          b.logo_url = resolvedPhotos.logoUrl || b.logo_url || null;
          b.owner_photo_url = resolvedPhotos.ownerPhotoUrl || b.owner_photo_url || null;
          b.cac_certificate_url = resolvedPhotos.cacCertificateUrl || b.cac_certificate_url || null;
          b.cac_verified = Boolean(matchedShop.cac_verified || b.cac_verified);
          b.cac_rc_number = resolveShopCacRcNumber(matchedShop) || b.cac_rc_number || null;
          if (matchedShop.business_category || matchedShop.category) {
            const rawCat = matchedShop.business_category || matchedShop.category;
            b.business_category = toDirectoryCategoryKey(rawCat);
            b.business_category_label = normalizeBusinessCategory(rawCat);
          } else {
            b.business_category_label = normalizeBusinessCategory(b.business_category);
          }
          b.stall_number = matchedShop.stall_number || b.stall_number || null;
          b.owner_name =
            matchedShop.owner_name ||
            b.owner_name ||
            (matchedShop.owner_id ? userNameById.get(String(matchedShop.owner_id)) : null) ||
            (b.owner_id ? userNameById.get(String(b.owner_id)) : null) ||
            null;
          b.created_at = b.created_at || matchedShop.created_at || matchedShop.created;
          if (!b.market_name && (matchedShop.market_name || matchedShop.market)) {
            b.market_name = matchedShop.market_name || matchedShop.market;
          }
          if (!b.state && matchedShop.state) {
            b.state = matchedShop.state;
          }
          const matchedSellingLoc = matchedShop.sellingLocation || matchedShop.selling_location || null;
          if (matchedSellingLoc && !b.sellingLocation) {
            b.sellingLocation = matchedSellingLoc;
            b.selling_location = matchedSellingLoc;
          }
        } else if (b.owner_id && userNameById.has(String(b.owner_id))) {
          b.owner_name = b.owner_name || userNameById.get(String(b.owner_id)) || null;
        }
      });

      const closedShopIds = new Set<string>();
      const closedShopNames = new Set<string>();
      shopRows.forEach((s: any) => {
        if (!isShopOpen(s)) {
          if (s.id) closedShopIds.add(String(s.id));
          const nm = String(s.name || s.shop_name || s.business_name || '').trim().toLowerCase();
          if (nm) closedShopNames.add(nm);
        }
      });

      const existingShopIds = new Set(rows.map((r) => r.shop_id).filter(Boolean));
      const existingNames = new Set(rows.map((r) => r.name.trim().toLowerCase()));

      for (const s of shopRows) {
        const sid = String(s.id || '');
        const sname = String(s.name || s.shop_name || s.business_name || '').trim();
        if (!sname) continue;
        if (!includePending && !isShopOpen(s)) continue;
        const stLower = String(s.status || '').toLowerCase();
        const isApproved =
          s.is_approved === true ||
          s.is_verified === true ||
          stLower === 'active' ||
          stLower === 'approved' ||
          (!stLower && s.is_approved !== false);
        if (!includePending && !isApproved) continue;
        if ((sid && existingShopIds.has(sid)) || existingNames.has(sname.toLowerCase())) continue;

        const normalizedShop = { ...s, name: sname };
        const inferred = inferLegacyShopDirectoryMeta(normalizedShop);
        const resolvedShopPhotos = resolveShopPhotoFields(normalizedShop);
        const resolvedCategoryLabel = resolveShopBusinessCategory(normalizedShop, inferred.business_category);
        rows.push({
          id: `shop_${sid}`,
          name: sname,
          business_category: toDirectoryCategoryKey(resolvedCategoryLabel),
          business_category_label: resolvedCategoryLabel,
          business_type: inferred.business_type,
          state: s.state || inferred.state,
          city: s.city || inferred.city,
          market_name: s.market_name || s.market || inferred.market_name,
          sellingLocation: s.sellingLocation || s.selling_location || null,
          selling_location: s.selling_location || s.sellingLocation || null,
          phone: s.phone || null,
          description: s.description || null,
          price_range: null,
          owner_id: s.owner_id ? String(s.owner_id) : null,
          owner_name:
            s.owner_name || (s.owner_id ? userNameById.get(String(s.owner_id)) : null) || null,
          shop_id: sid || null,
          logo_url: resolvedShopPhotos.logoUrl,
          photos: [
            resolvedShopPhotos.logoUrl,
            resolvedShopPhotos.ownerPhotoUrl,
            resolvedShopPhotos.cacCertificateUrl,
          ].filter(Boolean) as string[],
          owner_photo_url: resolvedShopPhotos.ownerPhotoUrl,
          cac_certificate_url: resolvedShopPhotos.cacCertificateUrl,
          cac_rc_number: resolveShopCacRcNumber(normalizedShop) || null,
          cac_verified: Boolean(s.cac_verified),
          stall_number: s.stall_number || null,
          rating: 4.9,
          is_verified: isApproved,
          is_active: isApproved,
          status: isApproved ? 'approved' : 'pending',
          created_at: s.created_at || s.created,
        });
      }

      if (!includePending && (closedShopIds.size > 0 || closedShopNames.size > 0)) {
        rows = rows.filter((b) => {
          if (b.shop_id && closedShopIds.has(String(b.shop_id))) return false;
          if (b.name && closedShopNames.has(b.name.trim().toLowerCase())) return false;
          return true;
        });
      }
      }

      // Enrich product counts per vendor/shop from already-cached PocketBase products (ZERO extra requests)
      const cachedProductsList = productsData.products || [];
      if (cachedProductsList.length > 0) {
        const countByShop = new Map<string, number>();
        cachedProductsList.forEach((p: any) => {
          const ref = String(p.shop_id || p.vendor_id || p.vendor || '').trim();
          if (ref) {
            countByShop.set(ref, (countByShop.get(ref) || 0) + 1);
          }
        });
        rows.forEach((b) => {
          if (b.shop_id) {
            b.product_count = countByShop.get(String(b.shop_id)) || 0;
          }
        });
      }

      // Sort newest first safely
      rows.sort((a, b) => {
        const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
        const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
        return tb - ta;
      });

      return {
        businesses: rows,
        tablesMissing: collectionMissing,
        collectionMissing,
      };
    },
    { ttlMs: CACHE_TTL_5_MIN_MS, forceRefresh: options?.forceRefresh }
  );
}

function escapePbFilterLiteral(val: string): string {
  return String(val || '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
}

export interface PaginatedMarketsResult {
  markets: DirectoryMarket[];
  page: number;
  perPage: number;
  totalItems: number;
  totalPages: number;
  tablesMissing: boolean;
  collectionMissing: boolean;
  seededFromCatalog: boolean;
}

/**
 * Fetch ONE paginated page of Nigerian markets (default 20 items per page) from PocketBase `markets`
 * with server-side state/search filtering and 5-minute in-memory caching + request deduplication.
 * Never fetches all 264 markets at once!
 */
export async function fetchMarketsPageFromPocketBase(options?: {
  page?: number;
  perPage?: number;
  state?: string;
  search?: string;
  includeInactive?: boolean;
  forceRefresh?: boolean;
}): Promise<PaginatedMarketsResult> {
  const page = Math.max(1, Number(options?.page || 1));
  const perPage = Math.min(50, Math.max(1, Number(options?.perPage || 20)));
  const stateFilter =
    options?.state && options.state !== 'All States' ? options.state.trim() : '';
  const searchFilter = (options?.search || '').trim();
  const includeInactive = Boolean(options?.includeInactive);

  const cacheKey = `markets_page_p${page}_pp${perPage}_st_${stateFilter.toLowerCase()}_q_${searchFilter.toLowerCase()}_inact_${includeInactive ? '1' : '0'}`;

  return getOrFetchCached<PaginatedMarketsResult>(
    cacheKey,
    async () => {
      let collectionMissing = false;

      const filterParts: string[] = [];
      if (stateFilter) {
        filterParts.push(`state = "${escapePbFilterLiteral(stateFilter)}"`);
      }
      if (!includeInactive) {
        filterParts.push(`is_active != false`);
      }
      if (searchFilter) {
        const escaped = escapePbFilterLiteral(searchFilter);
        filterParts.push(
          `(name ~ "${escaped}" || city ~ "${escaped}" || state ~ "${escaped}" || type ~ "${escaped}")`
        );
      }

      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('perPage', String(perPage));
      if (filterParts.length > 0) {
        params.set('filter', filterParts.join(' && '));
      }

      try {
        // Try sorted first; fall back to unsorted if PocketBase rejects sort field
        let res = await pbDirectoryFetch(
          `/api/collections/markets/records?${params.toString()}&sort=state,name`,
          { method: 'GET' }
        );
        if (!res.ok && res.status === 400) {
          res = await pbDirectoryFetch(
            `/api/collections/markets/records?${params.toString()}`,
            { method: 'GET' }
          );
        }

        if (!res.ok) {
          if (res.status === 404) {
            collectionMissing = true;
          }
        } else {
          const totalItems = Number(res.data?.totalItems ?? 0);
          const totalPages = Math.max(1, Number(res.data?.totalPages ?? Math.ceil(totalItems / perPage)));
          const rawItems = Array.isArray(res.data?.items) ? res.data.items : [];

          // Only use PocketBase data if collection has records (or if filtered query returned 0 matches while collection exists)
          if (totalItems > 0 || filterParts.length > 0) {
            const mapped: DirectoryMarket[] = rawItems
              .map((m: any) => ({
                id: String(m.id),
                name: String(m.name || '').trim(),
                state: String(m.state || '').trim(),
                city: String(m.city || '').trim(),
                type: m.type || 'Major Market',
                is_active: m.is_active !== false,
              }))
              .filter((m: DirectoryMarket) => Boolean(m.name));

            if (totalItems > 0 || !collectionMissing) {
              // If unfiltered page 1 is completely empty, fall back to built-in catalog below
              if (totalItems > 0 || filterParts.length > 0) {
                return {
                  markets: mapped,
                  page,
                  perPage,
                  totalItems,
                  totalPages,
                  tablesMissing: false,
                  collectionMissing: false,
                  seededFromCatalog: false,
                };
              }
            }
          }
        }
      } catch (err) {
        console.warn('[PocketBase] paginated markets fetch warning:', err);
      }

      // Paginated fallback from built-in 264 Nigerian Markets Catalog (20 items per page)
      const qLower = searchFilter.toLowerCase();
      const filteredCatalog = NIGERIA_MARKETS_CATALOG.filter((m) => {
        if (stateFilter && m.state.toLowerCase() !== stateFilter.toLowerCase()) return false;
        if (
          qLower &&
          !m.name.toLowerCase().includes(qLower) &&
          !m.city.toLowerCase().includes(qLower) &&
          !m.state.toLowerCase().includes(qLower)
        ) {
          return false;
        }
        return true;
      });
      const totalItems = filteredCatalog.length;
      const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
      const start = (page - 1) * perPage;
      const pageSlice = filteredCatalog.slice(start, start + perPage).map((m, idx) => ({
        id: `cat_mkt_${start + idx}`,
        name: m.name,
        state: m.state,
        city: m.city,
        type: m.type,
        is_active: true,
      }));

      return {
        markets: pageSlice,
        page,
        perPage,
        totalItems,
        totalPages,
        tablesMissing: collectionMissing,
        collectionMissing,
        seededFromCatalog: true,
      };
    },
    { ttlMs: CACHE_TTL_5_MIN_MS, forceRefresh: options?.forceRefresh }
  );
}

/**
 * Legacy helper preserved for backward compatibility — now defaults to 20-item pagination & 5-minute caching.
 */
export async function fetchMarketsFromPocketBase(options?: {
  includeInactive?: boolean;
  page?: number;
  perPage?: number;
  state?: string;
  search?: string;
  forceRefresh?: boolean;
}): Promise<{
  markets: DirectoryMarket[];
  tablesMissing: boolean;
  collectionMissing: boolean;
  seededFromCatalog: boolean;
  totalItems?: number;
  totalPages?: number;
}> {
  const res = await fetchMarketsPageFromPocketBase({
    page: options?.page ?? 1,
    perPage: options?.perPage ?? 20,
    state: options?.state,
    search: options?.search,
    includeInactive: options?.includeInactive,
    forceRefresh: options?.forceRefresh,
  });
  return res;
}

/**
 * Create a new business in PocketBase `directory_businesses` collection (auto-creates collection if missing).
 */
export async function createDirectoryBusinessInPocketBase(payload: {
  name: string;
  business_category: DirectoryCategory;
  business_type: string;
  state: string;
  city?: string;
  market_name?: string;
  sellingLocation?: string;
  selling_location?: string;
  phone?: string;
  cac_number?: string;
  description?: string;
  price_range?: string;
  owner_id?: string;
  shop_id?: string;
  logo_url?: string;
  photos?: string[];
  is_verified?: boolean;
  is_active?: boolean;
  status?: 'pending' | 'approved' | 'rejected';
}): Promise<{
  success: boolean;
  data?: DirectoryBusiness;
  needsPbAdminAuth?: boolean;
  error?: string;
}> {
  try {
    const colCheck = await ensurePocketBaseDirectoryCollection('directory_businesses');
    if (!colCheck.exists) {
      return {
        success: false,
        needsPbAdminAuth: colCheck.needsPbAdminAuth,
        error: colCheck.error || 'PocketBase collection "directory_businesses" does not exist yet.',
      };
    }

    const cleanName = payload.name.trim();
    const cleanType = payload.business_type.trim();
    const cleanState = payload.state.trim();
    const cleanCity = (payload.city || '').trim();
    const cleanMarket = payload.market_name ? payload.market_name.trim() : '';
    const cleanPhone = payload.phone ? payload.phone.trim() : '';
    const cleanCac = payload.cac_number ? payload.cac_number.trim() : '';
    const cleanLogo = payload.logo_url ? payload.logo_url.trim() : '';
    const photosArr = Array.isArray(payload.photos)
      ? payload.photos
      : cleanLogo
      ? [cleanLogo]
      : [];
    const status = payload.status || 'approved';
    const isActive = payload.is_active !== undefined ? payload.is_active : status === 'approved';

    const insertRow = {
      name: cleanName,
      category: payload.business_category,
      business_category: payload.business_category,
      type: cleanType,
      business_type: cleanType,
      state: cleanState,
      city: cleanCity,
      market: cleanMarket,
      market_name: cleanMarket,
      sellingLocation: (payload.sellingLocation || payload.selling_location || '').trim(),
      selling_location: (payload.selling_location || payload.sellingLocation || '').trim(),
      phone: cleanPhone,
      cac_number: cleanCac,
      cac_rc_number: cleanCac,
      description: payload.description ? payload.description.trim() : '',
      price_range: payload.price_range ? payload.price_range.trim() : '',
      owner_id: payload.owner_id || '',
      shop_id: payload.shop_id || '',
      logo_url: cleanLogo,
      photos: photosArr,
      rating: 4.8,
      is_verified: Boolean(payload.is_verified),
      is_active: isActive,
      status,
    };

    const res = await pbDirectoryFetch('/api/collections/directory_businesses/records', {
      method: 'POST',
      body: JSON.stringify(insertRow),
    });

    if (!res.ok) {
      return {
        success: false,
        needsPbAdminAuth: res.status === 401 || res.status === 403,
        error: res.data?.message || `Failed to create business in PocketBase (HTTP ${res.status}).`,
      };
    }

    invalidateCachePrefix('directory_businesses_');
    return { success: true, data: mapPocketBaseDirectoryRecord(res.data) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to save business to PocketBase.' };
  }
}

/**
 * Update a business in PocketBase `directory_businesses` (and sync linked PocketBase vendor/shop & user role).
 */
export async function updateDirectoryBusinessInPocketBase(
  id: string,
  updates: Partial<{
    name: string;
    business_category: DirectoryCategory;
    business_type: string;
    state: string;
    city: string;
    market_name: string | null;
    phone: string | null;
    cac_number: string | null;
    price_range: string | null;
    logo_url: string | null;
    photos: string[];
    is_verified: boolean;
    is_active: boolean;
    status: 'pending' | 'approved' | 'rejected';
  }>,
  linkedShopId?: string | null,
  linkedOwnerId?: string | null
): Promise<{ success: boolean; needsPbAdminAuth?: boolean; error?: string }> {
  try {
    // Handle virtual `shop_` row that lives in PocketBase `vendors`/`shops` but not yet in `directory_businesses`
    if (id.startsWith('shop_') && linkedShopId) {
      const colCheck = await ensurePocketBaseDirectoryCollection('directory_businesses');
      if (!colCheck.exists) {
        // Still allow updating the underlying vendor/shop record in PocketBase if status changed
        if (updates.status) {
          const approved = updates.status === 'approved';
          await pbDb
            .from('shops')
            .update({
              is_approved: approved,
              is_verified: approved,
              status: approved ? 'active' : updates.status,
            })
            .eq('id', linkedShopId);
          invalidateCachePrefix('directory_businesses_');
          return { success: true };
        }
        return {
          success: false,
          needsPbAdminAuth: colCheck.needsPbAdminAuth,
          error: colCheck.error,
        };
      }

      const { data: s } = await pbDb.from('shops').select('*').eq('id', linkedShopId).maybeSingle();
      if (s) {
        const sName = String(s.name || s.shop_name || s.business_name || 'Naznet Shop').trim();
        const inferred = inferLegacyShopDirectoryMeta({ ...s, name: sName });
        const createRes = await createDirectoryBusinessInPocketBase({
          name: updates.name || sName,
          business_category: updates.business_category || inferred.business_category,
          business_type: updates.business_type || inferred.business_type,
          state: updates.state || s.state || inferred.state,
          city: updates.city ?? s.city ?? inferred.city,
          market_name:
            updates.market_name !== undefined
              ? updates.market_name || undefined
              : s.market_name || s.market || inferred.market_name,
          phone: updates.phone ?? s.phone,
          cac_number: updates.cac_number ?? s.cac_rc_number ?? s.cac_number ?? undefined,
          price_range: updates.price_range ?? undefined,
          owner_id: s.owner_id,
          shop_id: s.id,
          logo_url: s.logo_url || undefined,
          is_verified: updates.is_verified ?? true,
          is_active: updates.is_active ?? true,
          status: updates.status || 'approved',
        });

        if (createRes.success && updates.status) {
          const approved = updates.status === 'approved';
          await pbDb
            .from('shops')
            .update({
              is_approved: approved,
              is_verified: approved,
              status: approved ? 'active' : updates.status,
            })
            .eq('id', linkedShopId);
          if (linkedOwnerId) {
            await pbDb
              .from('users')
              .update({
                is_merchant: approved,
                role: approved ? 'merchant' : 'user',
              })
              .eq('id', linkedOwnerId);
          }
        }

        return {
          success: createRes.success,
          needsPbAdminAuth: createRes.needsPbAdminAuth,
          error: createRes.error,
        };
      }
    }

    const patchBody: Record<string, any> = {};
    if (updates.name !== undefined) patchBody.name = updates.name;
    if (updates.business_category !== undefined) {
      patchBody.category = updates.business_category;
      patchBody.business_category = updates.business_category;
    }
    if (updates.business_type !== undefined) {
      patchBody.type = updates.business_type;
      patchBody.business_type = updates.business_type;
    }
    if (updates.state !== undefined) patchBody.state = updates.state;
    if (updates.city !== undefined) patchBody.city = updates.city;
    if (updates.market_name !== undefined) {
      patchBody.market = updates.market_name || '';
      patchBody.market_name = updates.market_name || '';
    }
    if (updates.phone !== undefined) patchBody.phone = updates.phone || '';
    if (updates.cac_number !== undefined) {
      patchBody.cac_number = updates.cac_number || '';
      patchBody.cac_rc_number = updates.cac_number || '';
    }
    if (updates.price_range !== undefined) patchBody.price_range = updates.price_range || '';
    if (updates.logo_url !== undefined) patchBody.logo_url = updates.logo_url || '';
    if (updates.photos !== undefined) patchBody.photos = updates.photos;
    if (updates.is_verified !== undefined) patchBody.is_verified = updates.is_verified;
    if (updates.is_active !== undefined) patchBody.is_active = updates.is_active;
    if (updates.status !== undefined) patchBody.status = updates.status;

    const res = await pbDirectoryFetch(
      `/api/collections/directory_businesses/records/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patchBody),
      }
    );

    if (!res.ok) {
      return {
        success: false,
        needsPbAdminAuth: res.status === 401 || res.status === 403,
        error: res.data?.message || `Failed to update business in PocketBase (HTTP ${res.status}).`,
      };
    }

    // Sync linked PocketBase vendor/shop & merchant role when Admin approves or rejects
    if (updates.status && linkedShopId) {
      const approved = updates.status === 'approved';
      try {
        await pbDb
          .from('shops')
          .update({
            is_approved: approved,
            is_verified: approved,
            status: approved ? 'active' : updates.status,
          })
          .eq('id', linkedShopId);
      } catch {
        // optional vendor sync
      }

      if (linkedOwnerId) {
        try {
          await pbDb
            .from('users')
            .update({
              is_merchant: approved,
              role: approved ? 'merchant' : 'user',
            })
            .eq('id', linkedOwnerId);
        } catch {
          // optional user sync
        }
      }
    }

    invalidateCachePrefix('directory_businesses_');
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'PocketBase update failed.' };
  }
}

/**
 * Create a market in PocketBase `markets` collection (auto-creates collection if missing).
 */
export async function createMarketInPocketBase(market: {
  name: string;
  state: string;
  city: string;
  type?: string;
}): Promise<{ success: boolean; needsPbAdminAuth?: boolean; error?: string }> {
  try {
    const colCheck = await ensurePocketBaseDirectoryCollection('markets');
    if (!colCheck.exists) {
      return {
        success: false,
        needsPbAdminAuth: colCheck.needsPbAdminAuth,
        error: colCheck.error || 'PocketBase collection "markets" does not exist yet.',
      };
    }

    const res = await pbDirectoryFetch('/api/collections/markets/records', {
      method: 'POST',
      body: JSON.stringify({
        name: market.name.trim(),
        state: market.state.trim(),
        city: market.city.trim(),
        type: market.type || 'Major Market',
        is_active: true,
      }),
    });

    if (!res.ok) {
      return {
        success: false,
        needsPbAdminAuth: res.status === 401 || res.status === 403,
        error: res.data?.message || `Failed to save market to PocketBase (HTTP ${res.status}).`,
      };
    }

    invalidateCachePrefix('markets_');
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to add market to PocketBase.' };
  }
}

/**
 * Toggle market `is_active` in PocketBase `markets` collection.
 */
export async function toggleMarketActiveInPocketBase(
  id: string,
  isActive: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await pbDirectoryFetch(
      `/api/collections/markets/records/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ is_active: isActive }),
      }
    );
    if (!res.ok) {
      return { success: false, error: res.data?.message || `HTTP ${res.status}` };
    }
    invalidateCachePrefix('markets_');
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to toggle market status.' };
  }
}

/**
 * Seed all 264 Nigerian Markets into PocketBase `markets` collection (if empty / missing entries)
 * and seed existing PocketBase `vendors`/`shops` into PocketBase `directory_businesses`.
 */
export async function seedDirectoryAndMarketsInPocketBase(options?: {
  onProgress?: (statusText: string) => void;
  adminToken?: string | null;
}): Promise<{
  success: boolean;
  marketsSeeded: number;
  shopsSeeded: number;
  needsPbAdminAuth?: boolean;
  error?: string;
}> {
  const onProgress = options?.onProgress;
  const adminToken = options?.adminToken;

  try {
    onProgress?.('Checking PocketBase collections...');
    const ensureRes = await ensureDirectoryCollectionsInPocketBase(adminToken);
    if (!ensureRes.success) {
      return {
        success: false,
        marketsSeeded: 0,
        shopsSeeded: 0,
        needsPbAdminAuth: ensureRes.needsPbAdminAuth,
        error: ensureRes.error || 'Could not prepare PocketBase collections.',
      };
    }

    // 1. Seed 264 Nigerian Markets into PocketBase `markets` collection (skip any already present)
    onProgress?.('Checking existing PocketBase markets...');
    const existingMktsRes = await listAllPocketBaseRecords('markets', adminToken);
    const existingMarketKeys = new Set(
      (existingMktsRes.items || []).map(
        (m: any) =>
          `${String(m.name || '').trim().toLowerCase()}|${String(m.state || '').trim().toLowerCase()}`
      )
    );

    const marketsToInsert = NIGERIA_MARKETS_CATALOG.filter(
      (m) => !existingMarketKeys.has(`${m.name.trim().toLowerCase()}|${m.state.trim().toLowerCase()}`)
    );

    let marketsSeeded = 0;
    const BATCH_SIZE = 10;
    for (let i = 0; i < marketsToInsert.length; i += BATCH_SIZE) {
      const batch = marketsToInsert.slice(i, i + BATCH_SIZE);
      onProgress?.(
        `Seeding Nigerian Markets: ${Math.min(i + batch.length, marketsToInsert.length)}/${marketsToInsert.length}...`
      );
      const results = await Promise.all(
        batch.map((m) =>
          pbDirectoryFetch(
            '/api/collections/markets/records',
            {
              method: 'POST',
              body: JSON.stringify({
                name: m.name,
                state: m.state,
                city: m.city,
                type: m.type,
                is_active: true,
              }),
            },
            adminToken
          )
        )
      );
      for (const r of results) {
        if (r.ok) marketsSeeded += 1;
      }
    }

    // 2. Seed existing PocketBase vendors/shops into PocketBase `directory_businesses`
    onProgress?.('Syncing existing PocketBase shops into directory_businesses...');
    const existingBizRes = await listAllPocketBaseRecords('directory_businesses', adminToken);
    const existingShopIds = new Set(
      (existingBizRes.items || []).map((b: any) => String(b.shop_id || '').trim()).filter(Boolean)
    );
    const existingBizNames = new Set(
      (existingBizRes.items || [])
        .map((b: any) => String(b.name || '').trim().toLowerCase())
        .filter(Boolean)
    );

    let shopsList: any[] = [];
    const vendorsRes = await listAllPocketBaseRecords('vendors', adminToken);
    if (vendorsRes.ok) {
      shopsList = vendorsRes.items;
    } else {
      const shopsRes = await listAllPocketBaseRecords('shops', adminToken);
      if (shopsRes.ok) {
        shopsList = shopsRes.items;
      }
    }

    let shopsSeeded = 0;
    for (const s of shopsList) {
      const sid = String(s.id || '').trim();
      const sname = String(s.name || s.shop_name || s.business_name || '').trim();
      if (!sname) continue;
      if ((sid && existingShopIds.has(sid)) || existingBizNames.has(sname.toLowerCase())) continue;

      const meta = inferLegacyShopDirectoryMeta({ ...s, name: sname });
      const stLower = String(s.status || '').toLowerCase();
      const approved =
        s.is_approved === true ||
        s.is_verified === true ||
        stLower === 'active' ||
        stLower === 'approved' ||
        (!stLower && s.is_approved !== false);
      const photosArr = [s.logo_url, s.owner_photo_url, s.cac_certificate_url].filter(Boolean);

      const postRes = await pbDirectoryFetch(
        '/api/collections/directory_businesses/records',
        {
          method: 'POST',
          body: JSON.stringify({
            name: sname,
            category: meta.business_category,
            business_category: meta.business_category,
            type: meta.business_type,
            business_type: meta.business_type,
            state: s.state || meta.state,
            city: s.city || meta.city,
            market: s.market_name || s.market || meta.market_name || '',
            market_name: s.market_name || s.market || meta.market_name || '',
            phone: s.phone || '',
            cac_number: s.cac_rc_number || s.cac_number || '',
            cac_rc_number: s.cac_rc_number || s.cac_number || '',
            cac_verified: Boolean(s.cac_verified),
            description: s.description || '',
            owner_id: s.owner_id ? String(s.owner_id) : '',
            shop_id: sid,
            logo_url: s.logo_url || '',
            photos: photosArr,
            rating: 4.9,
            is_verified: approved,
            is_active: approved,
            status: approved ? 'approved' : 'pending',
          }),
        },
        adminToken
      );

      if (postRes.ok) {
        shopsSeeded += 1;
        if (sid) existingShopIds.add(sid);
        existingBizNames.add(sname.toLowerCase());
      }
    }

    invalidateCachePrefix('directory_businesses_');
    invalidateCachePrefix('markets_');

    return {
      success: true,
      marketsSeeded,
      shopsSeeded,
    };
  } catch (err: any) {
    return {
      success: false,
      marketsSeeded: 0,
      shopsSeeded: 0,
      error: err?.message || 'PocketBase seed error.',
    };
  }
}

/**
 * Update Shop CAC verification status in PocketBase (`vendors`/`shops` and matching `directory_businesses`).
 */
export async function updateShopCacVerificationInPocketBase(
  shopId: string,
  verified: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await pbDb
      .from('shops')
      .update({ cac_verified: verified })
      .eq('id', shopId);

    if (error) {
      return { success: false, error: error.message };
    }

    try {
      await pbDb
        .from('directory_businesses')
        .update({ cac_verified: verified })
        .eq('shop_id', shopId);
    } catch {
      // directory_businesses sync optional
    }

    invalidateCachePrefix('directory_businesses_');
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to update CAC status in PocketBase.' };
  }
}

// Backward-compatible aliases so other screens (ExploreNigeriaScreen, MerchantRegisterScreen, MerchantsManager) keep working seamlessly on PocketBase
export const fetchDirectoryBusinessesFromSupabase = fetchDirectoryBusinessesFromPocketBase;
export const fetchMarketsFromSupabase = fetchMarketsFromPocketBase;
export const createDirectoryBusinessInSupabase = createDirectoryBusinessInPocketBase;
export const updateDirectoryBusinessInSupabase = updateDirectoryBusinessInPocketBase;
export const createMarketInSupabase = createMarketInPocketBase;
export const toggleMarketActiveInSupabase = toggleMarketActiveInPocketBase;
export const seedDirectoryAndMarketsInSupabase = seedDirectoryAndMarketsInPocketBase;
export const updateShopCacVerificationInSupabase = updateShopCacVerificationInPocketBase;

// Compress image file before uploading to Cloudinary (max 800px, JPEG 75% quality, <= 150KB)
export async function compressImageFileForUpload(
  file: File,
  maxDim = UPLOAD_MAX_WIDTH,
  quality = UPLOAD_JPEG_QUALITY,
  maxBytes = UPLOAD_MAX_BYTES
): Promise<File> {
  return compressImageBeforeUpload(file, {
    maxWidth: maxDim,
    quality,
    maxBytes,
  });
}

function fileToCompressedDataUrl(file: File, maxDim = UPLOAD_MAX_WIDTH): Promise<string> {
  return compressImageToSmallDataUrl(file, maxDim, UPLOAD_JPEG_QUALITY, UPLOAD_MAX_BYTES);
}

// Persist single uploaded photo URL directly to PocketBase vendor/shop record
export async function saveShopDocumentUrlToSupabase(
  shopId: string,
  docType: 'logo' | 'owner' | 'cac',
  publicUrl: string
): Promise<{ success: boolean; error?: string }> {
  if (!shopId || !publicUrl) return { success: false, error: 'Missing shopId or image URL.' };
  if (/^(blob:|content:|file:)/i.test(publicUrl.trim())) {
    return { success: false, error: 'Temporary local image path cannot be saved. Please re-upload.' };
  }

  const patch: Record<string, any> =
    docType === 'logo'
      ? { logo_url: publicUrl }
      : docType === 'owner'
      ? { owner_photo_url: publicUrl }
      : { cac_certificate_url: publicUrl, cac_verified: false };

  try {
    const { data: updatedRow, error } = await pbDb
      .from('shops')
      .update(patch)
      .eq('id', shopId)
      .select('id, logo_url, owner_photo_url, cac_certificate_url')
      .maybeSingle();

    if (error) {
      console.warn('[ShopDocs] saveShopDocumentUrl warning:', error.message);
      return { success: false, error: error.message };
    }
    if (!updatedRow) {
      return { success: false, error: 'Shop record not updated in PocketBase.' };
    }

    if (docType === 'logo') {
      try {
        await pbDb
          .from('directory_businesses')
          .update({ logo_url: publicUrl })
          .eq('shop_id', shopId);
      } catch {
        // ignore directory sync note
      }
    }

    invalidateCachePrefix('directory_businesses_');
    return { success: true };
  } catch (err: any) {
    console.warn('[ShopDocs] saveShopDocumentUrl exception:', err);
    return { success: false, error: err?.message || 'Failed to save photo URL to shop.' };
  }
}

export async function swapShopLogoAndOwnerInSupabase(
  shopId: string,
  nextLogoUrl: string | null,
  nextOwnerPhotoUrl: string | null
): Promise<{ success: boolean; error?: string }> {
  if (!shopId) return { success: false, error: 'Missing shopId.' };
  try {
    const { error } = await pbDb
      .from('shops')
      .update({
        logo_url: nextLogoUrl || null,
        owner_photo_url: nextOwnerPhotoUrl || null,
      })
      .eq('id', shopId);
    if (error) return { success: false, error: error.message };

    try {
      await pbDb
        .from('directory_businesses')
        .update({ logo_url: nextLogoUrl || null })
        .eq('shop_id', shopId);
    } catch {
      // ignore directory sync note
    }
    invalidateCachePrefix('directory_businesses_');
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to swap photos.' };
  }
}

// Upload Shop Logo / Owner Photo / CAC Certificate to Cloudinary
export async function uploadShopDocumentToSupabase(
  _ownerOrShopKey: string,
  docType: 'logo' | 'owner' | 'cac',
  file: File,
  options?: { shopId?: string }
): Promise<{
  success: boolean;
  publicUrl?: string;
  bucketUsed?: string;
  isBase64Fallback?: boolean;
  error?: string;
}> {
  try {
    if (!file) return { success: false, error: 'No file selected' };

    const memoryFile = await cloneFileToMemory(file);

    try {
      const uploaded = await uploadImageToCloudinaryDetailed(memoryFile, {
        folder: CLOUDINARY_SHOPS_FOLDER,
        maxWidth: UPLOAD_MAX_WIDTH,
        quality: UPLOAD_JPEG_QUALITY,
        maxBytes: UPLOAD_MAX_BYTES,
      });
      invalidateCachePrefix('shop_profile_');
      invalidateCachePrefix('directory_businesses_');
      return {
        success: true,
        publicUrl: uploaded.url,
        bucketUsed: 'cloudinary',
        isBase64Fallback: false,
      };
    } catch (cloudErr: any) {
      console.warn('[Cloudinary] Shop document upload failed, using compressed fallback:', cloudErr?.message || cloudErr);
    }

    try {
      const dataUrl = await fileToCompressedDataUrl(memoryFile, UPLOAD_MAX_WIDTH);
      if (options?.shopId) {
        const targetShopId = options.shopId;
        setTimeout(async () => {
          try {
            const retryRes = await uploadImageToCloudinaryDetailed(memoryFile, {
              folder: CLOUDINARY_SHOPS_FOLDER,
              maxWidth: UPLOAD_MAX_WIDTH,
              quality: UPLOAD_JPEG_QUALITY,
              maxBytes: UPLOAD_MAX_BYTES,
            });
            if (retryRes.url) {
              await saveShopDocumentUrlToSupabase(targetShopId, docType, retryRes.url);
            }
          } catch {
            // ignore silent retry failure
          }
        }, 8000);
      }
      return {
        success: true,
        publicUrl: dataUrl,
        bucketUsed: 'base64-fallback',
        isBase64Fallback: true,
      };
    } catch (readErr: any) {
      console.warn('[Cloudinary] Upload & compressed fallback failed:', readErr?.message || readErr);
      return {
        success: false,
        error: 'Could not read or upload this image. Please try another photo.',
      };
    }
  } catch (err: any) {
    console.warn('[Cloudinary] Unexpected shop document upload error:', err?.message || err);
    return {
      success: false,
      error: 'Image upload failed. Please try again.',
    };
  }
}

export const uploadShopDocumentToCloudinary = uploadShopDocumentToSupabase;

// Upload Product Image to Cloudinary
export async function uploadProductImageToSupabase(
  _shopId: string,
  file: File,
  _slotIndex = 0
): Promise<{
  success: boolean;
  publicUrl?: string;
  bucketUsed?: string;
  isBase64Fallback?: boolean;
  error?: string;
}> {
  try {
    if (!file) return { success: false, error: 'No file selected' };

    const memoryFile = await cloneFileToMemory(file);

    try {
      const uploaded = await uploadImageToCloudinaryDetailed(memoryFile, {
        folder: CLOUDINARY_PRODUCTS_FOLDER,
        maxWidth: UPLOAD_MAX_WIDTH,
        quality: UPLOAD_JPEG_QUALITY,
        maxBytes: UPLOAD_MAX_BYTES,
      });
      invalidateCachePrefix('market_');
      invalidateCachePrefix('shop_profile_');
      return {
        success: true,
        publicUrl: uploaded.url,
        bucketUsed: 'cloudinary',
        isBase64Fallback: false,
      };
    } catch (cloudErr: any) {
      console.warn('[Cloudinary] Product upload failed, using compressed inline fallback:', cloudErr?.message || cloudErr);
    }

    try {
      const dataUrl = await fileToCompressedDataUrl(memoryFile, UPLOAD_MAX_WIDTH);
      return {
        success: true,
        publicUrl: dataUrl,
        bucketUsed: 'base64-fallback',
        isBase64Fallback: true,
      };
    } catch {
      return {
        success: false,
        error: 'Upload failed. Please check your connection and try again.',
      };
    }
  } catch (err: any) {
    console.warn('[Cloudinary] Product upload exception:', err);
    return {
      success: false,
      error: 'Upload failed. Please try again.',
    };
  }
}

export const uploadProductImageToCloudinary = uploadProductImageToSupabase;

export async function retryInlineProductImageToSupabase(
  _shopId: string,
  dataUrl: string,
  slotIndex = 0
): Promise<{
  success: boolean;
  publicUrl?: string;
  bucketUsed?: string;
}> {
  try {
    if (!dataUrl || !dataUrl.startsWith('data:')) {
      return { success: false };
    }
    const blobRes = await fetch(dataUrl);
    const blob = await blobRes.blob();
    const rawFile = new File([blob], `retry_${Date.now()}_${slotIndex}.jpg`, {
      type: blob.type || 'image/jpeg',
    });
    const uploaded = await uploadImageToCloudinaryDetailed(rawFile, {
      folder: CLOUDINARY_PRODUCTS_FOLDER,
      maxWidth: UPLOAD_MAX_WIDTH,
      quality: UPLOAD_JPEG_QUALITY,
      maxBytes: UPLOAD_MAX_BYTES,
    });
    if (uploaded.url) {
      return {
        success: true,
        publicUrl: uploaded.url,
        bucketUsed: 'cloudinary',
      };
    }
    return { success: false };
  } catch {
    return { success: false };
  }
}

export const retryInlineProductImageToCloudinary = retryInlineProductImageToSupabase;

// Inspect live PocketBase `products` fields safely
export async function fetchProductsTableColumns(): Promise<string[] | null> {
  try {
    const res = await runPbRequest((client) => client.collection('products').getList(1, 1));
    if (Array.isArray(res?.items) && res.items.length > 0 && res.items[0]) {
      return Object.keys(res.items[0]);
    }
    return null;
  } catch {
    return null;
  }
}

export function extractMissingColumnName(errorMessage: string): string | null {
  if (!errorMessage) return null;
  const schemaCacheMatch = errorMessage.match(/Could not find the '([^']+)' column/i);
  if (schemaCacheMatch?.[1]) return schemaCacheMatch[1];
  const pgColMatch = errorMessage.match(/column "([^"]+)" of relation/i);
  if (pgColMatch?.[1]) return pgColMatch[1];
  const genericColMatch = errorMessage.match(/column "([^"]+)" does not exist/i);
  if (genericColMatch?.[1]) return genericColMatch[1];
  return null;
}

const PRODUCT_META_SUPPLEMENT_KEY = 'naznet_product_meta_supplement_v1';

export function saveProductMetaSupplement(productId: string, meta: Record<string, any>): void {
  if (!productId || typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(PRODUCT_META_SUPPLEMENT_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[String(productId)] = meta;
    localStorage.setItem(PRODUCT_META_SUPPLEMENT_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function getProductMetaSupplement(productId: string | number): Record<string, any> {
  if (!productId || typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(PRODUCT_META_SUPPLEMENT_KEY);
    if (!raw) return {};
    const map = JSON.parse(raw);
    return map?.[String(productId)] || {};
  } catch {
    return {};
  }
}

export function mergeProductWithSupplement<T extends Record<string, any>>(row: T): T {
  const supp = getProductMetaSupplement(row?.id);
  if (!supp || Object.keys(supp).length === 0) return row;
  const merged: Record<string, any> = { ...row };
  const hasLiveDbStock =
    row?.stock !== undefined && row?.stock !== null && !Number.isNaN(Number(row.stock));
  for (const [k, v] of Object.entries(supp)) {
    if (k === 'stock_units' && hasLiveDbStock) {
      continue;
    }
    const curr = merged[k];
    const isEmptyArr = Array.isArray(curr) && curr.length === 0;
    if (curr === undefined || curr === null || curr === '' || isEmptyArr) {
      merged[k] = v;
    }
  }
  return merged as T;
}

// Pure in-memory navigation handoff state
export interface DirectoryRegistrationPrefill {
  businessCategory: DirectoryCategory;
  businessType?: string;
  state?: string;
  marketName?: string;
}

export interface DirectoryMarketShopTarget {
  shopId?: string;
  shopName?: string;
  businessName?: string;
  state?: string;
  marketName?: string;
}

export interface SingleShopTarget {
  shopId?: string;
  shopName: string;
  slug?: string;
  ownerId?: string | null;
  ownerName?: string | null;
  ownerPhotoUrl?: string | null;
  logoUrl?: string | null;
  cacCertificateUrl?: string | null;
  cacRcNumber?: string | null;
  cacVerified?: boolean;
  businessCategory?: BusinessCategoryLabel | DirectoryCategory | string | null;
  stallNumber?: string | null;
  marketName?: string | null;
  state?: string | null;
  city?: string | null;
  sellingLocation?: string | null;
  phone?: string | null;
  description?: string | null;
  businessType?: string | null;
  rating?: number;
  isVerified?: boolean;
  createdAt?: string | null;
  returnTo?: 'explore_nigeria' | 'market' | 'merchant_dashboard' | 'home';
}

let inMemoryRegPrefill: DirectoryRegistrationPrefill | null = null;
let inMemoryShopTarget: DirectoryMarketShopTarget | null = null;
let inMemorySingleShopTarget: SingleShopTarget | null = null;
let inMemoryExploreSavedStep: any = null;
let inMemoryMarketInitialView: {
  view: 'shop' | 'cart' | 'orders' | 'wishlist';
  checkoutStep?: 'cart' | 'address';
} | null = null;

export function setDirectoryRegistrationPrefill(prefill: DirectoryRegistrationPrefill | null): void {
  inMemoryRegPrefill = prefill;
}

export function consumeDirectoryRegistrationPrefill(): DirectoryRegistrationPrefill | null {
  const val = inMemoryRegPrefill;
  inMemoryRegPrefill = null;
  return val;
}

export function setDirectoryMarketShopTarget(target: DirectoryMarketShopTarget | null): void {
  inMemoryShopTarget = target;
}

export function getDirectoryMarketShopTarget(): DirectoryMarketShopTarget | null {
  return inMemoryShopTarget;
}

export function setSingleShopTarget(target: SingleShopTarget | null): void {
  inMemorySingleShopTarget = target;
}

export function getSingleShopTarget(): SingleShopTarget | null {
  return inMemorySingleShopTarget;
}

export function setExploreSavedStep(step: any): void {
  inMemoryExploreSavedStep = step;
}

export function consumeExploreSavedStep(): any {
  const val = inMemoryExploreSavedStep;
  inMemoryExploreSavedStep = null;
  return val;
}

export function setMarketInitialView(
  view: 'shop' | 'cart' | 'orders' | 'wishlist',
  checkoutStep?: 'cart' | 'address'
): void {
  inMemoryMarketInitialView = { view, checkoutStep };
}

export function consumeMarketInitialView(): {
  view: 'shop' | 'cart' | 'orders' | 'wishlist';
  checkoutStep?: 'cart' | 'address';
} | null {
  const val = inMemoryMarketInitialView;
  inMemoryMarketInitialView = null;
  return val;
}
