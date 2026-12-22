import type { EasyBuyProduct } from './easyBuyStorage';
import { pb } from '../lib/pocketbaseClient';

export interface EasyBuyUserActivity {
  userId: string;
  categoryViews: Record<string, number>;
  searchHistory: string[];
  clickedProducts: string[];
  purchasedCategories: Record<string, number>;
  updatedAt: string;
}

const MAX_SEARCH_HISTORY = 20;
const MAX_CLICKED_PRODUCTS = 50;

function storageKeyForUser(userId?: string | null): string {
  const clean = String(userId || 'guest').trim() || 'guest';
  return `naznet_easybuy_activity_v1_${clean}`;
}

export function createEmptyUserActivity(userId = 'guest'): EasyBuyUserActivity {
  return {
    userId,
    categoryViews: {},
    searchHistory: [],
    clickedProducts: [],
    purchasedCategories: {},
    updatedAt: new Date().toISOString(),
  };
}

export function loadLocalUserActivity(userId?: string | null): EasyBuyUserActivity {
  const uid = String(userId || 'guest').trim() || 'guest';
  if (typeof window === 'undefined') return createEmptyUserActivity(uid);
  try {
    const raw = window.localStorage.getItem(storageKeyForUser(uid));
    if (!raw) return createEmptyUserActivity(uid);
    const parsed = JSON.parse(raw);
    return {
      userId: uid,
      categoryViews:
        parsed?.categoryViews && typeof parsed.categoryViews === 'object'
          ? parsed.categoryViews
          : {},
      searchHistory: Array.isArray(parsed?.searchHistory)
        ? parsed.searchHistory.map((s: any) => String(s || '').trim()).filter(Boolean).slice(0, MAX_SEARCH_HISTORY)
        : [],
      clickedProducts: Array.isArray(parsed?.clickedProducts)
        ? parsed.clickedProducts.map((id: any) => String(id || '').trim()).filter(Boolean).slice(0, MAX_CLICKED_PRODUCTS)
        : [],
      purchasedCategories:
        parsed?.purchasedCategories && typeof parsed.purchasedCategories === 'object'
          ? parsed.purchasedCategories
          : {},
      updatedAt: String(parsed?.updatedAt || new Date().toISOString()),
    };
  } catch {
    return createEmptyUserActivity(uid);
  }
}

export function saveLocalUserActivity(activity: EasyBuyUserActivity): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKeyForUser(activity.userId), JSON.stringify(activity));
  } catch {
    // ignore storage quota errors
  }
}

function mergeActivities(local: EasyBuyUserActivity, remote: EasyBuyUserActivity): EasyBuyUserActivity {
  const mergedCatViews: Record<string, number> = { ...local.categoryViews };
  for (const [k, v] of Object.entries(remote.categoryViews || {})) {
    mergedCatViews[k] = Math.max(mergedCatViews[k] || 0, Number(v) || 0);
  }
  const mergedPurchases: Record<string, number> = { ...local.purchasedCategories };
  for (const [k, v] of Object.entries(remote.purchasedCategories || {})) {
    mergedPurchases[k] = Math.max(mergedPurchases[k] || 0, Number(v) || 0);
  }
  const seenSearch = new Set<string>();
  const searchHistory: string[] = [];
  for (const term of [...(local.searchHistory || []), ...(remote.searchHistory || [])]) {
    const clean = String(term || '').trim().toLowerCase();
    if (!clean || seenSearch.has(clean)) continue;
    seenSearch.add(clean);
    searchHistory.push(clean);
    if (searchHistory.length >= MAX_SEARCH_HISTORY) break;
  }
  const seenClicks = new Set<string>();
  const clickedProducts: string[] = [];
  for (const id of [...(local.clickedProducts || []), ...(remote.clickedProducts || [])]) {
    const clean = String(id || '').trim();
    if (!clean || seenClicks.has(clean)) continue;
    seenClicks.add(clean);
    clickedProducts.push(clean);
    if (clickedProducts.length >= MAX_CLICKED_PRODUCTS) break;
  }

  return {
    userId: remote.userId || local.userId,
    categoryViews: mergedCatViews,
    searchHistory,
    clickedProducts,
    purchasedCategories: mergedPurchases,
    updatedAt: new Date().toISOString(),
  };
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  try {
    const token = String(pb?.authStore?.token || '').trim();
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch {
    // guest
  }
  return headers;
}

export async function fetchEasyBuyActivityAndTrending(userId?: string | null): Promise<{
  activity: EasyBuyUserActivity;
  trendingCounts: Record<string, number>;
}> {
  const local = loadLocalUserActivity(userId);
  try {
    const res = await fetch('/api/easybuy/activity', {
      method: 'GET',
      headers: authHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success) {
      const merged =
        data.authenticated && data.activity ? mergeActivities(local, data.activity) : local;
      saveLocalUserActivity(merged);
      return {
        activity: merged,
        trendingCounts:
          data.trendingCounts && typeof data.trendingCounts === 'object' ? data.trendingCounts : {},
      };
    }
  } catch {
    // silent fallback to local activity
  }
  return { activity: local, trendingCounts: {} };
}

export function trackEasyBuyActivity(
  userId: string | null | undefined,
  event:
    | { type: 'view_category'; value: string }
    | { type: 'search'; value: string }
    | { type: 'click_product'; productId: string; category?: string }
    | { type: 'purchase_category'; category: string }
): EasyBuyUserActivity {
  const current = loadLocalUserActivity(userId);
  const next: EasyBuyUserActivity = {
    ...current,
    categoryViews: { ...current.categoryViews },
    searchHistory: [...current.searchHistory],
    clickedProducts: [...current.clickedProducts],
    purchasedCategories: { ...current.purchasedCategories },
    updatedAt: new Date().toISOString(),
  };

  if (event.type === 'view_category') {
    const cat = String(event.value || '').trim();
    if (!cat || cat.toLowerCase() === 'all') return current;
    next.categoryViews[cat] = (next.categoryViews[cat] || 0) + 1;
  } else if (event.type === 'search') {
    const term = String(event.value || '').trim().toLowerCase();
    if (term.length < 2) return current;
    next.searchHistory = [term, ...next.searchHistory.filter((t) => t !== term)].slice(
      0,
      MAX_SEARCH_HISTORY
    );
  } else if (event.type === 'click_product') {
    const pid = String(event.productId || '').trim();
    if (!pid) return current;
    next.clickedProducts = [pid, ...next.clickedProducts.filter((id) => id !== pid)].slice(
      0,
      MAX_CLICKED_PRODUCTS
    );
    const cat = String(event.category || '').trim();
    if (cat && cat.toLowerCase() !== 'all') {
      next.categoryViews[cat] = (next.categoryViews[cat] || 0) + 1;
    }
  } else if (event.type === 'purchase_category') {
    const cat = String(event.category || '').trim();
    if (!cat || cat.toLowerCase() === 'all') return current;
    next.purchasedCategories[cat] = (next.purchasedCategories[cat] || 0) + 1;
  }

  saveLocalUserActivity(next);

  // Sync silently to PocketBase server when authenticated
  const hasToken = (() => {
    try {
      return Boolean(String(pb?.authStore?.token || '').trim());
    } catch {
      return false;
    }
  })();

  if (hasToken) {
    fetch('/api/easybuy/activity', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(
        event.type === 'click_product'
          ? { type: 'click_product', productId: event.productId, category: event.category }
          : event.type === 'purchase_category'
          ? { type: 'purchase_category', category: event.category }
          : { type: event.type, value: event.value }
      ),
    }).catch(() => {
      // Silent background sync — never interrupt user
    });
  }

  return next;
}

// ==================== SEEDED PRNG & FISHER-YATES SHUFFLE ====================

function hashSeedString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createSeededRandom(seedInput: string | number): () => number {
  let a = typeof seedInput === 'number' ? seedInput >>> 0 : hashSeedString(seedInput);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededFisherYatesShuffle<T>(items: T[], seed: string | number): T[] {
  const arr = [...items];
  const rand = createSeededRandom(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ==================== PERSONALIZED RECOMMENDATION SCORING ====================

function isProductNewWithin7Days(product: EasyBuyProduct): boolean {
  const rawDate = (product as any)?.createdAt || (product as any)?.created;
  if (!rawDate) return false;
  const ms = new Date(String(rawDate)).getTime();
  if (!Number.isFinite(ms)) return false;
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  return Date.now() - ms <= sevenDaysMs;
}

function normalizeCategoryKey(cat?: string): string {
  return String(cat || '').trim().toLowerCase();
}

function computeProductSearchAffinity(product: EasyBuyProduct, searchHistory: string[]): number {
  if (!Array.isArray(searchHistory) || searchHistory.length === 0) return 0;
  const haystack = `${String(product.name || '')} ${String(product.category || '')} ${String(
    product.description || ''
  )}`.toLowerCase();
  let score = 0;
  for (let i = 0; i < searchHistory.length; i++) {
    const term = String(searchHistory[i] || '').trim().toLowerCase();
    if (!term || term.length < 2) continue;
    const recencyWeight = Math.max(0.25, 1 - i * 0.05);
    if (haystack.includes(term)) {
      score += 1.0 * recencyWeight;
    } else {
      // Partial token match (e.g. "power bank" matches "power" or "bank")
      const tokens = term.split(/\s+/).filter((t) => t.length >= 3);
      for (const tok of tokens) {
        if (haystack.includes(tok)) {
          score += 0.45 * recencyWeight;
        }
      }
    }
  }
  return Math.min(1, score);
}

/**
 * Exact formula:
 * Score = (Category Interest Score x 50) + (Random Shuffle Score x 30) + (New Product Boost x 10) + (Low Stock Boost x 10)
 */
export function rankEasyBuyProducts(
  products: EasyBuyProduct[],
  activity: EasyBuyUserActivity,
  visitSeed: string
): EasyBuyProduct[] {
  if (products.length <= 1) return [...products];

  // Build normalized category interest map (category views + clicked products' categories + purchases)
  const rawCatPoints: Record<string, number> = {};
  for (const [cat, count] of Object.entries(activity.categoryViews || {})) {
    const key = normalizeCategoryKey(cat);
    if (!key) continue;
    rawCatPoints[key] = (rawCatPoints[key] || 0) + Number(count || 0);
  }
  for (const [cat, count] of Object.entries(activity.purchasedCategories || {})) {
    const key = normalizeCategoryKey(cat);
    if (!key) continue;
    rawCatPoints[key] = (rawCatPoints[key] || 0) + Number(count || 0) * 3;
  }

  const clickedSet = new Set(activity.clickedProducts || []);
  for (const p of products) {
    if (clickedSet.has(String(p.id))) {
      const key = normalizeCategoryKey(p.category);
      if (key) rawCatPoints[key] = (rawCatPoints[key] || 0) + 2;
    }
  }

  const maxCatPoint = Math.max(1, ...Object.values(rawCatPoints));
  const hasPersonalSignals =
    Object.values(rawCatPoints).some((v) => v > 0) ||
    (activity.searchHistory && activity.searchHistory.length > 0) ||
    (activity.clickedProducts && activity.clickedProducts.length > 0);

  // Pre-shuffle array with Fisher-Yates seed so identical scores ALWAYS vary every visit
  const baseShuffled = seededFisherYatesShuffle(products, `${visitSeed}:fy`);
  const rand = createSeededRandom(`${visitSeed}:score`);

  const scored = baseShuffled.map((product) => {
    const catKey = normalizeCategoryKey(product.category);
    const catRatio = hasPersonalSignals ? (rawCatPoints[catKey] || 0) / maxCatPoint : 0;
    const searchRatio = computeProductSearchAffinity(product, activity.searchHistory || []);
    const categoryInterestScore = Math.min(1, Math.max(catRatio, searchRatio));

    const randomShuffleScore = rand(); // 0..1 -> multiplied by 30 gives 0..30
    const newProductBoost = isProductNewWithin7Days(product) ? 1 : 0;
    const lowStockBoost = product.stock > 0 && product.stock < 10 ? 1 : 0;

    const totalScore =
      categoryInterestScore * 50 +
      randomShuffleScore * 30 +
      newProductBoost * 10 +
      lowStockBoost * 10;

    return { product, totalScore };
  });

  // Sort by Score DESC
  scored.sort((a, b) => b.totalScore - a.totalScore);

  // Slight shuffle within same score range (bands of 8 points) so order stays fresh every visit
  const result: EasyBuyProduct[] = [];
  let i = 0;
  while (i < scored.length) {
    const bandStart = scored[i].totalScore;
    let j = i + 1;
    while (j < scored.length && bandStart - scored[j].totalScore < 8) {
      j++;
    }
    const band = scored.slice(i, j).map((x) => x.product);
    result.push(...seededFisherYatesShuffle(band, `${visitSeed}:band:${i}`));
    i = j;
  }

  return result;
}

export function getForYouRecommendations(
  products: EasyBuyProduct[],
  activity: EasyBuyUserActivity,
  visitSeed: string,
  limit = 6
): { items: EasyBuyProduct[]; topLabel: string } {
  if (products.length === 0) return { items: [], topLabel: '' };
  const inStock = products.filter((p) => p.stock > 0);
  const pool = inStock.length >= 2 ? inStock : products;

  const hasSearches = (activity.searchHistory || []).length > 0;
  const hasClicksOrViews =
    (activity.clickedProducts || []).length > 0 ||
    Object.values(activity.categoryViews || {}).some((v) => v > 0);

  if (!hasSearches && !hasClicksOrViews) {
    return {
      items: seededFisherYatesShuffle(pool, `${visitSeed}:foryou:new`).slice(0, limit),
      topLabel: 'Based on your visit',
    };
  }

  // Score heavily toward search keywords and most-viewed/clicked category
  const ranked = rankEasyBuyProducts(pool, activity, `${visitSeed}:foryou`);

  let topLabel = 'Based on your activity';
  if (hasSearches) {
    topLabel = 'Based on your search';
  } else {
    const topCat = Object.entries(activity.categoryViews || {}).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (topCat) topLabel = `Top picks in ${topCat}`;
  }

  return {
    items: ranked.slice(0, limit),
    topLabel,
  };
}

export function getTrendingProducts(
  products: EasyBuyProduct[],
  trendingCounts: Record<string, number>,
  visitSeed: string,
  limit = 6
): EasyBuyProduct[] {
  if (products.length === 0) return [];
  const inStock = products.filter((p) => p.stock > 0);
  const pool = inStock.length >= 2 ? inStock : products;

  const baseShuffled = seededFisherYatesShuffle(pool, `${visitSeed}:trending:tie`);
  const scored = baseShuffled.map((product) => {
    const realPop = Number(trendingCounts[String(product.id)] || 0);
    const lowStockSignal = product.stock > 0 && product.stock < 10 ? 2 : 0;
    return { product, pop: realPop + lowStockSignal };
  });

  scored.sort((a, b) => b.pop - a.pop);
  return scored.slice(0, limit).map((s) => s.product);
}
