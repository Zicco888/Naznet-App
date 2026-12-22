import type { Express, Request, Response } from 'express';

export type StarTier = 1 | 2 | 3 | 4 | 5;

export interface StarLevelConfigItem {
  star: StarTier;
  name: string;
  minTx: number;
}

export interface StarLevelsStorePayload {
  starLevels: StarLevelConfigItem[];
  updatedAt: string;
  updatedBy: string;
}

export const STAR_LEVELS_SETTING_KEY = 'naznet_star_levels_v1';

export const DEFAULT_STAR_LEVELS: StarLevelConfigItem[] = [
  { star: 1, name: 'BEGINNER', minTx: 0 },
  { star: 2, name: 'BRONZE', minTx: 10 },
  { star: 3, name: 'SILVER', minTx: 50 },
  { star: 4, name: 'GOLD', minTx: 100 },
  { star: 5, name: 'DIAMOND', minTx: 200 },
];

export interface StarLevelsRoutesDeps {
  pocketbaseUpstream: string;
  resolveServerPbSuperuserToken: (req: Request, allowIncomingHeader?: boolean) => Promise<string | null>;
  resolveAdminCaller: (req: Request) => Promise<{
    staffId: string;
    staffName: string;
    role: string;
    isPbSuperAdmin: boolean;
  } | null>;
  onStarLevelsUpdated?: (levels: StarLevelConfigItem[], suToken: string | null) => Promise<{
    totalUsers: number;
    updatedCount: number;
    upgradedCount: number;
  }>;
}

// In-memory cache shared across all server star calculations
let cachedStore: StarLevelsStorePayload = {
  starLevels: DEFAULT_STAR_LEVELS.map((l) => ({ ...l })),
  updatedAt: new Date().toISOString(),
  updatedBy: 'System',
};
let cacheLoadedFromPb = false;
let pbRecordId = '';

export function normalizeStarLevels(raw: unknown): StarLevelConfigItem[] {
  if (!Array.isArray(raw) || raw.length !== 5) {
    return DEFAULT_STAR_LEVELS.map((l) => ({ ...l }));
  }

  const byStar = new Map<number, StarLevelConfigItem>();
  for (const item of raw) {
    const s = Math.floor(Number((item as any)?.star));
    if (s < 1 || s > 5) continue;
    const rawName = String((item as any)?.name || '').trim().slice(0, 32);
    const defaultItem = DEFAULT_STAR_LEVELS[s - 1];
    const minTxNum = Math.floor(Number((item as any)?.minTx));
    byStar.set(s, {
      star: s as StarTier,
      name: (rawName || defaultItem.name).toUpperCase(),
      minTx: s === 1 ? 0 : Number.isFinite(minTxNum) && minTxNum >= 0 ? minTxNum : defaultItem.minTx,
    });
  }

  const result: StarLevelConfigItem[] = [];
  for (let s = 1; s <= 5; s++) {
    const entry = byStar.get(s) || { ...DEFAULT_STAR_LEVELS[s - 1] };
    if (s === 1) {
      entry.minTx = 0;
    } else {
      const prev = result[s - 2];
      if (entry.minTx <= prev.minTx) {
        entry.minTx = prev.minTx + 1;
      }
    }
    result.push(entry);
  }
  return result;
}

export function validateStarLevelsInput(raw: unknown): {
  ok: boolean;
  levels?: StarLevelConfigItem[];
  message?: string;
} {
  if (!Array.isArray(raw) || raw.length !== 5) {
    return { ok: false, message: 'Please provide all 5 star levels (Star 1 to Star 5).' };
  }

  const sorted = [...raw].sort((a: any, b: any) => Number(a?.star || 0) - Number(b?.star || 0));
  const out: StarLevelConfigItem[] = [];

  for (let i = 0; i < 5; i++) {
    const expectedStar = (i + 1) as StarTier;
    const item: any = sorted[i];
    if (Math.floor(Number(item?.star)) !== expectedStar) {
      return { ok: false, message: `Missing or invalid configuration for Star ${expectedStar}.` };
    }
    const name = String(item?.name || '').trim().slice(0, 32);
    if (!name) {
      return { ok: false, message: `Level name for Star ${expectedStar} cannot be empty.` };
    }
    const minTx = Math.floor(Number(item?.minTx));
    if (!Number.isFinite(minTx) || minTx < 0) {
      return {
        ok: false,
        message: `Min transactions for Star ${expectedStar} must be 0 or greater.`,
      };
    }
    if (expectedStar === 1 && minTx !== 0) {
      return { ok: false, message: 'Star 1 minimum transactions must remain 0.' };
    }
    if (i > 0 && minTx <= out[i - 1].minTx) {
      return {
        ok: false,
        message: `Star ${expectedStar} (${name}) must require more transactions than Star ${i} (${out[i - 1].minTx}).`,
      };
    }
    out.push({ star: expectedStar, name: name.toUpperCase(), minTx });
  }

  return { ok: true, levels: out };
}

/**
 * Checks whether a PocketBase transaction record counts toward Star Levels.
 * ONLY successful transactions for:
 * Buy Data, Airtime, Electricity, Exam PIN, Fund Wallet, EasyBuy payment.
 */
export function isQualifyingSuccessfulStarTransaction(tx: any): boolean {
  if (!tx || typeof tx !== 'object') return false;

  const statusRaw = String(tx.status || '').trim().toLowerCase();
  // Must be explicitly successful / completed / paid / verified
  const isSuccess =
    statusRaw === 'success' ||
    statusRaw === 'successful' ||
    statusRaw === 'completed' ||
    statusRaw === 'paid' ||
    statusRaw === 'verified' ||
    statusRaw.includes('success');
  if (
    !isSuccess ||
    statusRaw.includes('fail') ||
    statusRaw.includes('pend') ||
    statusRaw.includes('reject') ||
    statusRaw.includes('cancel') ||
    statusRaw.includes('refund') ||
    statusRaw.includes('void') ||
    statusRaw.includes('rolled') ||
    statusRaw.includes('escrow')
  ) {
    return false;
  }

  const combined = `${String(tx.type || '')} ${String(tx.category || '')} ${String(tx.service || '')} ${String(tx.title || '')}`.toLowerCase();

  // Exclude non-qualifying types explicitly
  if (
    combined.includes('withdraw') ||
    combined.includes('referral') ||
    combined.includes('escrow refund') ||
    combined.includes('reversal') ||
    combined.includes('refund')
  ) {
    return false;
  }

  // Qualifying services requested by admin:
  // Buy Data, Airtime, Electricity, Exam PIN, Fund Wallet, EasyBuy payment
  return (
    combined.includes('data') ||
    combined.includes('airtime') ||
    combined.includes('electric') ||
    combined.includes('nepa') ||
    combined.includes('exam') ||
    combined.includes('waec') ||
    combined.includes('neco') ||
    combined.includes('nabteb') ||
    combined.includes('jamb') ||
    combined.includes('e-pin') ||
    combined.includes('epin') ||
    combined.includes('fund') ||
    combined.includes('deposit') ||
    combined.includes('paystack') ||
    combined.includes('top up') ||
    combined.includes('topup') ||
    combined.includes('easybuy') ||
    combined.includes('easy buy') ||
    combined.includes('monnify') ||
    combined.includes('installment') ||
    combined.includes('repayment')
  );
}

export function computeStarFromLevels(
  txCount: number,
  levels?: StarLevelConfigItem[]
): { stars: StarTier; level: string } {
  const safeLevels = normalizeStarLevels(levels || cachedStore.starLevels);
  const n = Math.max(0, Math.floor(Number(txCount) || 0));
  let chosen = safeLevels[0];
  for (const lvl of safeLevels) {
    if (n >= lvl.minTx) {
      chosen = lvl;
    }
  }
  return { stars: chosen.star, level: chosen.name };
}

export function getCachedStarLevels(): StarLevelConfigItem[] {
  return cachedStore.starLevels.map((l) => ({ ...l }));
}

export async function loadStarLevelsFromPb(
  pocketbaseUpstream: string,
  suToken: string | null,
  forceReload = false
): Promise<StarLevelsStorePayload> {
  if (cacheLoadedFromPb && !forceReload) {
    return cachedStore;
  }
  const pbBase = String(pocketbaseUpstream || '').replace(/\/+$/, '');
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (suToken) headers.Authorization = `Bearer ${suToken}`;

  try {
    const filter = encodeURIComponent(`settingKey="${STAR_LEVELS_SETTING_KEY}"`);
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
        const starLevels = normalizeStarLevels(parsed?.starLevels || parsed);
        cachedStore = {
          starLevels,
          updatedAt: String(rec.updatedAt || parsed?.updatedAt || new Date().toISOString()),
          updatedBy: String(rec.updatedBy || parsed?.updatedBy || 'Admin'),
        };
      }
      cacheLoadedFromPb = true;
    }
  } catch {
    // Keep existing cached / default star levels on transient PB errors
  }
  return cachedStore;
}

async function saveStarLevelsToPb(
  pocketbaseUpstream: string,
  levels: StarLevelConfigItem[],
  updatedBy: string,
  suToken: string | null
): Promise<StarLevelsStorePayload> {
  const pbBase = String(pocketbaseUpstream || '').replace(/\/+$/, '');
  const nowIso = new Date().toISOString();
  const payload: StarLevelsStorePayload = {
    starLevels: normalizeStarLevels(levels),
    updatedAt: nowIso,
    updatedBy,
  };

  cachedStore = payload;
  cacheLoadedFromPb = true;

  if (!suToken) {
    return payload;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${suToken}`,
  };

  const body = JSON.stringify({
    settingKey: STAR_LEVELS_SETTING_KEY,
    payloadJson: JSON.stringify(payload),
    updatedBy,
    updatedAt: nowIso,
  });

  try {
    if (!pbRecordId) {
      const filter = encodeURIComponent(`settingKey="${STAR_LEVELS_SETTING_KEY}"`);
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
    // Cache already updated; DB sync can be retried on next save
  }

  return payload;
}

export function registerStarLevelsRoutes(app: Express, deps: StarLevelsRoutesDeps): void {
  // Public read: all apps/users need the live star thresholds to render stars & progress bars
  app.get('/api/settings/star-levels', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const store = await loadStarLevelsFromPb(deps.pocketbaseUpstream, suToken, false);
      res.json({
        success: true,
        starLevels: store.starLevels,
        updatedAt: store.updatedAt,
        updatedBy: store.updatedBy,
      });
    } catch (err: any) {
      res.json({
        success: true,
        starLevels: getCachedStarLevels(),
        updatedAt: cachedStore.updatedAt,
        updatedBy: cachedStore.updatedBy,
      });
    }
  });

  // Admin write: save custom star level names & minimum transaction thresholds and recalculate all users
  app.put('/api/admin/settings/star-levels', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveAdminCaller(req);
      if (!admin) {
        res.status(401).json({
          success: false,
          message: 'Admin authentication required to update Star Levels.',
        });
        return;
      }

      const validation = validateStarLevelsInput(req.body?.starLevels);
      if (!validation.ok || !validation.levels) {
        res.status(400).json({
          success: false,
          message: validation.message || 'Invalid Star Levels configuration.',
        });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const saved = await saveStarLevelsToPb(
        deps.pocketbaseUpstream,
        validation.levels,
        admin.staffName || admin.role || 'Admin',
        suToken
      );

      let syncStats: { totalUsers: number; updatedCount: number; upgradedCount: number } | null =
        null;
      if (deps.onStarLevelsUpdated) {
        syncStats = await deps.onStarLevelsUpdated(saved.starLevels, suToken).catch(() => null);
      }

      res.json({
        success: true,
        starLevels: saved.starLevels,
        updatedAt: saved.updatedAt,
        updatedBy: saved.updatedBy,
        syncStats,
        message: syncStats
          ? `Star Levels saved! Updated ${syncStats.updatedCount} of ${syncStats.totalUsers} users immediately.`
          : 'Star Levels saved successfully! All users will see the new levels immediately.',
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to save Star Levels settings.',
      });
    }
  });
}
