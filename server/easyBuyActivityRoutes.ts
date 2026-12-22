import type { Express, Request, Response } from 'express';

const ACTIVITY_SETTING_KEY = 'naznet_easybuy_user_activity_v1';
const MAX_SEARCH_HISTORY = 20;
const MAX_CLICKED_PRODUCTS = 50;
const MAX_TRACKED_USERS = 2000;

export interface UserActivityRecord {
  userId: string;
  categoryViews: Record<string, number>;
  searchHistory: string[];
  clickedProducts: string[];
  purchasedCategories: Record<string, number>;
  updatedAt: string;
}

interface ActivityStorePayload {
  users: Record<string, UserActivityRecord>;
  productClicks: Record<string, number>;
}

export interface EasyBuyActivityRoutesDeps {
  pocketbaseUpstream: string;
  resolveServerPbSuperuserToken: (req: Request, allowIncomingHeader?: boolean) => Promise<string | null>;
  resolveAuthenticatedPbUser: (
    req: Request
  ) => Promise<{ id: string; record?: any; token?: string } | null>;
}

function createEmptyActivity(userId: string): UserActivityRecord {
  return {
    userId,
    categoryViews: {},
    searchHistory: [],
    clickedProducts: [],
    purchasedCategories: {},
    updatedAt: new Date().toISOString(),
  };
}

function sanitizeCountMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = String(k || '').trim().slice(0, 48);
    if (!key) continue;
    const n = Math.floor(Number(v));
    if (Number.isFinite(n) && n > 0) {
      out[key] = Math.min(100000, n);
    }
  }
  return out;
}

function normalizeUserActivity(userId: string, raw: unknown): UserActivityRecord {
  if (!raw || typeof raw !== 'object') return createEmptyActivity(userId);
  const src = raw as any;
  const searchHistory = Array.isArray(src.searchHistory)
    ? src.searchHistory
        .map((s: any) => String(s || '').trim().slice(0, 60))
        .filter(Boolean)
        .slice(0, MAX_SEARCH_HISTORY)
    : [];
  const clickedProducts = Array.isArray(src.clickedProducts)
    ? src.clickedProducts
        .map((id: any) => String(id || '').trim().slice(0, 64))
        .filter(Boolean)
        .slice(0, MAX_CLICKED_PRODUCTS)
    : [];

  return {
    userId,
    categoryViews: sanitizeCountMap(src.categoryViews),
    searchHistory,
    clickedProducts,
    purchasedCategories: sanitizeCountMap(src.purchasedCategories),
    updatedAt: String(src.updatedAt || new Date().toISOString()),
  };
}

export function registerEasyBuyActivityRoutes(
  app: Express,
  deps: EasyBuyActivityRoutesDeps
): void {
  const pbBase = String(deps.pocketbaseUpstream || '').replace(/\/+$/, '');
  let store: ActivityStorePayload = { users: {}, productClicks: {} };
  let storeLoaded = false;
  let pbRecordId = '';
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let trendingOrdersCache: { counts: Record<string, number>; fetchedAt: number } = {
    counts: {},
    fetchedAt: 0,
  };

  async function loadStoreFromPb(suToken: string | null): Promise<void> {
    if (storeLoaded) return;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (suToken) headers.Authorization = `Bearer ${suToken}`;
    try {
      const filter = encodeURIComponent(`settingKey="${ACTIVITY_SETTING_KEY}"`);
      const res = await fetch(
        `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
        { method: 'GET', headers }
      );
      if (res.ok) {
        const data = (await res.json()) as any;
        const rec = Array.isArray(data?.items) ? data.items[0] : null;
        if (rec) {
          pbRecordId = String(rec.id || '');
          const raw = rec.payloadJson ?? rec.payload;
          const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
          if (parsed && typeof parsed === 'object') {
            const usersMap: Record<string, UserActivityRecord> = {};
            if (parsed.users && typeof parsed.users === 'object') {
              for (const [uid, val] of Object.entries(parsed.users)) {
                if (uid) usersMap[uid] = normalizeUserActivity(uid, val);
              }
            }
            store = {
              users: usersMap,
              productClicks: sanitizeCountMap(parsed.productClicks),
            };
          }
        }
        storeLoaded = true;
      }
    } catch {
      // Keep in-memory fallback
    }
  }

  async function flushStoreToPb(suToken: string | null): Promise<void> {
    if (!suToken) return;
    // Keep store bounded to most recently active users
    const entries = Object.entries(store.users);
    if (entries.length > MAX_TRACKED_USERS) {
      entries.sort(
        (a, b) => new Date(b[1].updatedAt).getTime() - new Date(a[1].updatedAt).getTime()
      );
      store.users = Object.fromEntries(entries.slice(0, MAX_TRACKED_USERS));
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${suToken}`,
    };
    const body = JSON.stringify({
      settingKey: ACTIVITY_SETTING_KEY,
      payloadJson: JSON.stringify(store),
      updatedBy: 'user_activity',
      updatedAt: new Date().toISOString(),
    });

    try {
      if (!pbRecordId) {
        const filter = encodeURIComponent(`settingKey="${ACTIVITY_SETTING_KEY}"`);
        const checkRes = await fetch(
          `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
          { method: 'GET', headers }
        );
        if (checkRes.ok) {
          const data = (await checkRes.json()) as any;
          if (Array.isArray(data?.items) && data.items[0]?.id) {
            pbRecordId = String(data.items[0].id);
          }
        }
      }
      if (pbRecordId) {
        await fetch(
          `${pbBase}/api/collections/easybuy_settings/records/${encodeURIComponent(pbRecordId)}`,
          { method: 'PATCH', headers, body }
        );
      } else {
        const createRes = await fetch(`${pbBase}/api/collections/easybuy_settings/records`, {
          method: 'POST',
          headers,
          body,
        });
        if (createRes.ok) {
          const created = (await createRes.json()) as any;
          if (created?.id) pbRecordId = String(created.id);
        }
      }
    } catch {
      // non-fatal background sync
    }
  }

  function scheduleSave(suToken: string | null): void {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flushStoreToPb(suToken).catch(() => {});
    }, 1500);
  }

  async function getTrendingCounts(suToken: string | null): Promise<Record<string, number>> {
    const now = Date.now();
    if (now - trendingOrdersCache.fetchedAt < 5 * 60 * 1000) {
      return mergeTrendingCounts(trendingOrdersCache.counts, store.productClicks);
    }
    const orderCounts: Record<string, number> = {};
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      const res = await fetch(
        `${pbBase}/api/collections/easybuy_orders/records?perPage=200&sort=-created&fields=id,product_id,productId,cart_items,cartItems`,
        { method: 'GET', headers }
      );
      if (res.ok) {
        const data = (await res.json()) as any;
        const items = Array.isArray(data?.items) ? data.items : [];
        for (const row of items) {
          const directId = String(row?.product_id || row?.productId || '').trim();
          if (directId) {
            orderCounts[directId] = (orderCounts[directId] || 0) + 3; // Orders weigh 3x more than clicks
          }
          const rawCart = row?.cart_items ?? row?.cartItems;
          const cartArr =
            typeof rawCart === 'string'
              ? (() => {
                  try {
                    return JSON.parse(rawCart);
                  } catch {
                    return [];
                  }
                })()
              : Array.isArray(rawCart)
              ? rawCart
              : [];
          for (const ci of cartArr) {
            const cid = String(ci?.productId || ci?.id || '').trim();
            if (cid) {
              orderCounts[cid] = (orderCounts[cid] || 0) + 3;
            }
          }
        }
        trendingOrdersCache = { counts: orderCounts, fetchedAt: now };
      }
    } catch {
      // non-fatal
    }
    return mergeTrendingCounts(trendingOrdersCache.counts, store.productClicks);
  }

  function mergeTrendingCounts(
    orderCounts: Record<string, number>,
    clickCounts: Record<string, number>
  ): Record<string, number> {
    const merged: Record<string, number> = { ...orderCounts };
    for (const [id, clicks] of Object.entries(clickCounts)) {
      merged[id] = (merged[id] || 0) + clicks;
    }
    return merged;
  }

  // GET caller's private user_activity + anonymized aggregate trending counts
  app.get('/api/easybuy/activity', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadStoreFromPb(suToken);
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      const trendingCounts = await getTrendingCounts(suToken);

      if (!authUser) {
        res.json({
          success: true,
          authenticated: false,
          activity: createEmptyActivity('guest'),
          trendingCounts,
        });
        return;
      }

      const existing = store.users[authUser.id] || createEmptyActivity(authUser.id);
      res.json({
        success: true,
        authenticated: true,
        activity: existing,
        trendingCounts,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Could not load activity.',
      });
    }
  });

  // POST silent user activity event (view_category | search | click_product | purchase_category)
  app.post('/api/easybuy/activity', async (req: Request, res: Response) => {
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        res.status(401).json({ success: false, message: 'Sign in required to sync activity.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadStoreFromPb(suToken);

      const type = String(req.body?.type || '').trim().toLowerCase();
      const value = String(req.body?.value || '').trim().slice(0, 60);
      const productId = String(req.body?.productId || '').trim().slice(0, 64);
      const category = String(req.body?.category || '').trim().slice(0, 48);

      const current = store.users[authUser.id]
        ? { ...store.users[authUser.id] }
        : createEmptyActivity(authUser.id);

      if (type === 'view_category' && value && value.toLowerCase() !== 'all') {
        current.categoryViews = {
          ...current.categoryViews,
          [value]: (current.categoryViews[value] || 0) + 1,
        };
      } else if (type === 'search' && value.length >= 2) {
        const cleanTerm = value.toLowerCase();
        const deduped = [
          cleanTerm,
          ...current.searchHistory.filter((t) => t.toLowerCase() !== cleanTerm),
        ].slice(0, MAX_SEARCH_HISTORY);
        current.searchHistory = deduped;
      } else if (type === 'click_product' && (productId || value)) {
        const pid = productId || value;
        current.clickedProducts = [
          pid,
          ...current.clickedProducts.filter((id) => id !== pid),
        ].slice(0, MAX_CLICKED_PRODUCTS);
        if (category && category.toLowerCase() !== 'all') {
          current.categoryViews = {
            ...current.categoryViews,
            [category]: (current.categoryViews[category] || 0) + 1,
          };
        }
        store.productClicks[pid] = (store.productClicks[pid] || 0) + 1;
      } else if (type === 'purchase_category' && (category || value)) {
        const cat = category || value;
        if (cat.toLowerCase() !== 'all') {
          current.purchasedCategories = {
            ...current.purchasedCategories,
            [cat]: (current.purchasedCategories[cat] || 0) + 1,
          };
        }
      } else {
        res.status(400).json({ success: false, message: 'Invalid activity event.' });
        return;
      }

      current.updatedAt = new Date().toISOString();
      store.users[authUser.id] = current;
      scheduleSave(suToken);

      res.json({
        success: true,
        activity: current,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Could not record activity.',
      });
    }
  });
}
