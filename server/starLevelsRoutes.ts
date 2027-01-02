import type { Express, Request, Response } from 'express';

export type StarTier = 1 | 2 | 3 | 4 | 5;

export interface StarLevelConfigItem {
  star: StarTier;
  name: string;
  minTx: number;
}

export interface StarLevelsStorePayload {
  version: number;
  starLevels: StarLevelConfigItem[];
  updatedAt: string;
  updatedBy: string;
  recordId?: string;
}

export interface ServerStarProgress {
  stars: StarTier;
  level: string;
  totalTransactions: number;
  currentTier: StarLevelConfigItem;
  nextTier: StarLevelConfigItem | null;
  remainingToNext: number;
  progressPercent: number;
  isMaxLevel: boolean;
  settingsVersion: number;
  settingsUpdatedAt: string;
  settingsUpdatedBy: string;
}

export const STAR_LEVELS_SETTING_KEY = 'naznet_star_levels_v1';

// Used ONLY to initialize PocketBase when NO star settings record exists yet (or legacy record has empty settingsJson).
// Never used to overwrite existing saved settings.
export const INITIAL_SEED_STAR_LEVELS: StarLevelConfigItem[] = [
  { star: 1, name: 'BEGINNER', minTx: 0 },
  { star: 2, name: 'BRONZE', minTx: 10 },
  { star: 3, name: 'SILVER', minTx: 50 },
  { star: 4, name: 'GOLD', minTx: 100 },
  { star: 5, name: 'DIAMOND', minTx: 200 },
];

// Backward-compatible export alias for server imports
export const DEFAULT_STAR_LEVELS = INITIAL_SEED_STAR_LEVELS;

export interface StarLevelsRoutesDeps {
  pocketbaseUpstream: string;
  resolveServerPbSuperuserToken: (req: Request, allowIncomingHeader?: boolean) => Promise<string | null>;
  resolveAdminCaller: (req: Request) => Promise<{
    staffId: string;
    staffName: string;
    role: string;
    isPbSuperAdmin: boolean;
  } | null>;
  onStarLevelsUpdated?: (
    levels: StarLevelConfigItem[],
    suToken: string | null,
    expectedVersion: number
  ) => Promise<{
    totalUsers: number;
    updatedCount: number;
    upgradedCount: number;
    aborted?: boolean;
    reason?: string;
  }>;
}

// Last-known verified snapshot strictly for emergency transient network fallback ONLY.
// Normal reads and recalculations ALWAYS fetch fresh from PocketBase singleton record.
let lastVerifiedStore: StarLevelsStorePayload | null = null;
let pbRecordId = '';

// Process-wide mutex so admin saves & recalculations are strictly serialized and never race.
let starSaveQueue: Promise<any> = Promise.resolve();

function withStarSettingsLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = starSaveQueue.catch(() => {}).then(fn);
  starSaveQueue = next.catch(() => {});
  return next;
}

export function normalizeStarLevels(raw: unknown): StarLevelConfigItem[] {
  if (!Array.isArray(raw) || raw.length !== 5) {
    return INITIAL_SEED_STAR_LEVELS.map((l) => ({ ...l }));
  }

  const byStar = new Map<number, StarLevelConfigItem>();
  for (const item of raw) {
    const s = Math.floor(Number((item as any)?.star));
    if (s < 1 || s > 5) continue;
    const rawName = String((item as any)?.name || '').trim().slice(0, 32);
    const defaultItem = INITIAL_SEED_STAR_LEVELS[s - 1];
    const minTxNum = Math.floor(Number((item as any)?.minTx));
    byStar.set(s, {
      star: s as StarTier,
      name: (rawName || defaultItem.name).toUpperCase(),
      minTx: s === 1 ? 0 : Number.isFinite(minTxNum) && minTxNum >= 0 ? minTxNum : defaultItem.minTx,
    });
  }

  const result: StarLevelConfigItem[] = [];
  for (let s = 1; s <= 5; s++) {
    const entry = byStar.get(s) || { ...INITIAL_SEED_STAR_LEVELS[s - 1] };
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

export function starLevelsEqual(a: StarLevelConfigItem[], b: StarLevelConfigItem[]): boolean {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== 5 || b.length !== 5) return false;
  for (let i = 0; i < 5; i++) {
    if (
      a[i].star !== b[i].star ||
      String(a[i].name).trim().toUpperCase() !== String(b[i].name).trim().toUpperCase() ||
      Math.floor(Number(a[i].minTx)) !== Math.floor(Number(b[i].minTx))
    ) {
      return false;
    }
  }
  return true;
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

  if (
    combined.includes('withdraw') ||
    combined.includes('referral') ||
    combined.includes('escrow refund') ||
    combined.includes('reversal') ||
    combined.includes('refund') ||
    combined.includes('adjustment')
  ) {
    return false;
  }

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
  const safeLevels = normalizeStarLevels(levels || lastVerifiedStore?.starLevels);
  const n = Math.max(0, Math.floor(Number(txCount) || 0));
  let chosen = safeLevels[0];
  for (const lvl of safeLevels) {
    if (n >= lvl.minTx) {
      chosen = lvl;
    }
  }
  return { stars: chosen.star, level: chosen.name };
}

/**
 * Single authoritative server progress calculation.
 * Current tier, next tier, remaining count, and percentage are ALL derived together
 * from the exact same transaction count and database star settings record.
 */
export function buildServerStarProgress(
  txCount: number,
  store?: StarLevelsStorePayload | null
): ServerStarProgress {
  const activeStore = store || lastVerifiedStore;
  const levels = normalizeStarLevels(activeStore?.starLevels);
  const n = Math.max(0, Math.floor(Number(txCount) || 0));

  let currentIdx = 0;
  for (let i = 0; i < levels.length; i++) {
    if (n >= levels[i].minTx) {
      currentIdx = i;
    }
  }

  const currentTier = levels[currentIdx];
  const nextTier = currentIdx < levels.length - 1 ? levels[currentIdx + 1] : null;

  if (!nextTier) {
    return {
      stars: currentTier.star,
      level: currentTier.name,
      totalTransactions: n,
      currentTier,
      nextTier: null,
      remainingToNext: 0,
      progressPercent: 100,
      isMaxLevel: true,
      settingsVersion: Number(activeStore?.version || 1),
      settingsUpdatedAt: String(activeStore?.updatedAt || ''),
      settingsUpdatedBy: String(activeStore?.updatedBy || 'System'),
    };
  }

  const span = Math.max(1, nextTier.minTx - currentTier.minTx);
  const doneInTier = Math.max(0, n - currentTier.minTx);
  const progressPercent = Math.min(100, Math.max(0, Math.round((doneInTier / span) * 100)));
  const remainingToNext = Math.max(0, nextTier.minTx - n);

  return {
    stars: currentTier.star,
    level: currentTier.name,
    totalTransactions: n,
    currentTier,
    nextTier,
    remainingToNext,
    progressPercent,
    isMaxLevel: false,
    settingsVersion: Number(activeStore?.version || 1),
    settingsUpdatedAt: String(activeStore?.updatedAt || ''),
    settingsUpdatedBy: String(activeStore?.updatedBy || 'System'),
  };
}

export function getCachedStarLevels(): StarLevelConfigItem[] {
  return (lastVerifiedStore?.starLevels || INITIAL_SEED_STAR_LEVELS).map((l) => ({ ...l }));
}

export function getCachedStarStore(): StarLevelsStorePayload | null {
  return lastVerifiedStore
    ? {
        ...lastVerifiedStore,
        starLevels: lastVerifiedStore.starLevels.map((l) => ({ ...l })),
      }
    : null;
}

function parseSettingsRecord(rec: any): {
  valid: boolean;
  version: number;
  starLevels: StarLevelConfigItem[];
  updatedAt: string;
  updatedBy: string;
  rawJson: string;
} {
  const rawJson = String(rec?.settingsJson || '').trim();
  if (!rawJson) {
    return {
      valid: false,
      version: 0,
      starLevels: INITIAL_SEED_STAR_LEVELS.map((l) => ({ ...l })),
      updatedAt: String(rec?.updated || ''),
      updatedBy: String(rec?.updatedBy || 'System'),
      rawJson: '',
    };
  }
  try {
    const parsed = JSON.parse(rawJson);
    const arr = Array.isArray(parsed) ? parsed : parsed?.starLevels;
    if (!Array.isArray(arr) || arr.length !== 5) {
      return {
        valid: false,
        version: 0,
        starLevels: INITIAL_SEED_STAR_LEVELS.map((l) => ({ ...l })),
        updatedAt: String(rec?.updated || ''),
        updatedBy: String(rec?.updatedBy || 'System'),
        rawJson,
      };
    }
    const versionNum = Math.floor(Number(parsed?.version));
    const updatedAt = String(parsed?.updatedAt || rec?.updated || '');
    const updatedBy = String(parsed?.updatedBy || rec?.updatedBy || 'Admin');
    return {
      valid: true,
      version: Number.isFinite(versionNum) && versionNum >= 1 ? versionNum : 1,
      starLevels: normalizeStarLevels(arr),
      updatedAt,
      updatedBy,
      rawJson,
    };
  } catch {
    return {
      valid: false,
      version: 0,
      starLevels: INITIAL_SEED_STAR_LEVELS.map((l) => ({ ...l })),
      updatedAt: String(rec?.updated || ''),
      updatedBy: String(rec?.updatedBy || 'System'),
      rawJson,
    };
  }
}

async function listAllStarSettingsRecords(
  pbBase: string,
  headers: Record<string, string>
): Promise<any[]> {
  const filter = encodeURIComponent(`settingKey="${STAR_LEVELS_SETTING_KEY}"`);
  const res = await fetch(
    `${pbBase}/api/collections/easybuy_settings/records?perPage=50&filter=${filter}`,
    { method: 'GET', headers, cache: 'no-store' }
  );
  if (!res.ok) {
    throw new Error(`Failed to query easybuy_settings (${res.status})`);
  }
  const data = (await res.json()) as any;
  return Array.isArray(data?.items) ? data.items : [];
}

/**
 * Picks the canonical singleton record from `easybuy_settings` (settingKey="naznet_star_levels_v1").
 * If duplicates exist, picks the one with valid settingsJson, highest version, then latest updatedAt,
 * and deletes duplicate records (only when superuser token is available).
 */
async function resolveSingletonRecord(
  pbBase: string,
  suToken: string | null
): Promise<{
  record: any | null;
  parsed: ReturnType<typeof parseSettingsRecord> | null;
  duplicatesRemoved: number;
}> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (suToken) headers.Authorization = `Bearer ${suToken}`;

  const items = await listAllStarSettingsRecords(pbBase, headers);
  if (items.length === 0) {
    return { record: null, parsed: null, duplicatesRemoved: 0 };
  }

  const scored = items.map((rec) => {
    const parsed = parseSettingsRecord(rec);
    const ts = Date.parse(parsed.updatedAt || String(rec?.updated || rec?.created || '')) || 0;
    return { rec, parsed, ts };
  });

  scored.sort((a, b) => {
    if (a.parsed.valid !== b.parsed.valid) return a.parsed.valid ? -1 : 1;
    if (a.parsed.version !== b.parsed.version) return b.parsed.version - a.parsed.version;
    return b.ts - a.ts;
  });

  const winner = scored[0];
  let duplicatesRemoved = 0;

  if (suToken && scored.length > 1) {
    for (let i = 1; i < scored.length; i++) {
      const dupId = String(scored[i].rec?.id || '').trim();
      if (!dupId || dupId === String(winner.rec?.id || '')) continue;
      try {
        const delRes = await fetch(
          `${pbBase}/api/collections/easybuy_settings/records/${encodeURIComponent(dupId)}`,
          { method: 'DELETE', headers }
        );
        if (delRes.ok) duplicatesRemoved++;
      } catch {
        // non-fatal
      }
    }
  }

  return { record: winner.rec, parsed: winner.parsed, duplicatesRemoved };
}

/**
 * Loads the single authoritative star settings record from PocketBase.
 * NEVER overwrites existing valid settings.
 * Seeds defaults ONLY if NO record exists OR if the legacy record has completely empty settingsJson.
 */
export async function loadStarLevelsFromPb(
  pocketbaseUpstream: string,
  suToken: string | null,
  _forceReload = true
): Promise<StarLevelsStorePayload> {
  const pbBase = String(pocketbaseUpstream || '').replace(/\/+$/, '');

  try {
    const { record, parsed } = await resolveSingletonRecord(pbBase, suToken);

    if (record && parsed && parsed.valid) {
      pbRecordId = String(record.id || '');
      const store: StarLevelsStorePayload = {
        version: parsed.version,
        starLevels: parsed.starLevels,
        updatedAt: parsed.updatedAt || String(record.updated || ''),
        updatedBy: parsed.updatedBy || 'Admin',
        recordId: pbRecordId,
      };
      lastVerifiedStore = store;
      return store;
    }

    // Seed ONCE only when no record exists or existing record's settingsJson is completely empty
    if (suToken && (!record || !parsed?.rawJson)) {
      const nowIso = new Date().toISOString();
      const seedPayload: StarLevelsStorePayload = {
        version: 1,
        starLevels: INITIAL_SEED_STAR_LEVELS.map((l) => ({ ...l })),
        updatedAt: nowIso,
        updatedBy: 'System (Initial Seed)',
      };
      const writeHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken}`,
      };
      const body = JSON.stringify({
        settingKey: STAR_LEVELS_SETTING_KEY,
        settingsJson: JSON.stringify(seedPayload),
        updatedBy: seedPayload.updatedBy,
      });

      let savedId = record?.id ? String(record.id) : '';
      const writeRes = savedId
        ? await fetch(
            `${pbBase}/api/collections/easybuy_settings/records/${encodeURIComponent(savedId)}`,
            { method: 'PATCH', headers: writeHeaders, body }
          )
        : await fetch(`${pbBase}/api/collections/easybuy_settings/records`, {
            method: 'POST',
            headers: writeHeaders,
            body,
          });

      if (writeRes.ok) {
        const savedJson = (await writeRes.json().catch(() => ({}))) as any;
        savedId = String(savedJson?.id || savedId);
        pbRecordId = savedId;
        const seededStore: StarLevelsStorePayload = { ...seedPayload, recordId: savedId };
        lastVerifiedStore = seededStore;
        return seededStore;
      }
    }
  } catch {
    // Transient PocketBase failure: return lastVerifiedStore if available
  }

  if (lastVerifiedStore) {
    return lastVerifiedStore;
  }

  return {
    version: 0,
    starLevels: INITIAL_SEED_STAR_LEVELS.map((l) => ({ ...l })),
    updatedAt: '',
    updatedBy: 'Unavailable',
    recordId: pbRecordId || undefined,
  };
}

/**
 * Atomically saves star levels to the singleton PocketBase `easybuy_settings.settingsJson` column,
 * checks optimistic-lock `expectedVersion`, then READS BACK from PocketBase and verifies exact equality.
 */
async function saveAndVerifyStarLevelsToPb(
  pocketbaseUpstream: string,
  levels: StarLevelConfigItem[],
  updatedBy: string,
  suToken: string,
  expectedVersion?: number
): Promise<{
  ok: boolean;
  status: number;
  message?: string;
  store?: StarLevelsStorePayload;
}> {
  const pbBase = String(pocketbaseUpstream || '').replace(/\/+$/, '');
  const normalized = normalizeStarLevels(levels);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${suToken}`,
  };

  // 1. Always inspect the live singleton record first (prevents stale overwrites & cleans duplicates)
  const { record: existingRecord, parsed: existingParsed } = await resolveSingletonRecord(
    pbBase,
    suToken
  );
  const currentVersion = existingParsed?.valid ? existingParsed.version : 0;

  if (
    expectedVersion !== undefined &&
    Number.isFinite(expectedVersion) &&
    currentVersion > expectedVersion
  ) {
    return {
      ok: false,
      status: 409,
      message: `These Star Level settings were already updated by ${existingParsed?.updatedBy || 'another admin'} (version ${currentVersion}). Please refresh and try again.`,
    };
  }

  const nextVersion = currentVersion + 1;
  const nowIso = new Date().toISOString();
  const payloadToWrite = {
    version: nextVersion,
    starLevels: normalized,
    updatedAt: nowIso,
    updatedBy,
  };
  const body = JSON.stringify({
    settingKey: STAR_LEVELS_SETTING_KEY,
    settingsJson: JSON.stringify(payloadToWrite),
    updatedBy,
  });

  // 2. Write to the REAL `settingsJson` column in PocketBase
  const targetId = existingRecord?.id ? String(existingRecord.id) : '';
  const writeRes = targetId
    ? await fetch(
        `${pbBase}/api/collections/easybuy_settings/records/${encodeURIComponent(targetId)}`,
        { method: 'PATCH', headers, body }
      )
    : await fetch(`${pbBase}/api/collections/easybuy_settings/records`, {
        method: 'POST',
        headers,
        body,
      });

  if (!writeRes.ok) {
    const errText = await writeRes.text().catch(() => '');
    return {
      ok: false,
      status: 500,
      message: `Database failed to save Star Levels (HTTP ${writeRes.status}): ${errText.slice(0, 160)}`,
    };
  }

  const writtenRec = (await writeRes.json().catch(() => null)) as any;
  const recordId = String(writtenRec?.id || targetId || '').trim();
  if (!recordId) {
    return {
      ok: false,
      status: 500,
      message: 'Database did not return a valid settings record ID after saving.',
    };
  }

  // 3. READ BACK directly from PocketBase and verify EVERY tier and version match!
  const verifyRes = await fetch(
    `${pbBase}/api/collections/easybuy_settings/records/${encodeURIComponent(recordId)}`,
    { method: 'GET', headers: { Authorization: `Bearer ${suToken}`, Accept: 'application/json' }, cache: 'no-store' }
  );
  if (!verifyRes.ok) {
    return {
      ok: false,
      status: 500,
      message: `Could not verify saved Star Levels from database (HTTP ${verifyRes.status}).`,
    };
  }
  const verifyRec = (await verifyRes.json().catch(() => null)) as any;
  const verifiedParsed = parseSettingsRecord(verifyRec);

  if (
    !verifiedParsed.valid ||
    verifiedParsed.version !== nextVersion ||
    !starLevelsEqual(verifiedParsed.starLevels, normalized)
  ) {
    return {
      ok: false,
      status: 500,
      message: 'Database read-back verification failed: stored Star Levels do not match what was submitted. Settings were NOT marked saved.',
    };
  }

  pbRecordId = recordId;
  const verifiedStore: StarLevelsStorePayload = {
    version: verifiedParsed.version,
    starLevels: verifiedParsed.starLevels,
    updatedAt: verifiedParsed.updatedAt || nowIso,
    updatedBy: verifiedParsed.updatedBy || updatedBy,
    recordId,
  };

  // Only update fallback snapshot AFTER PocketBase write AND read-back succeed!
  lastVerifiedStore = verifiedStore;

  return { ok: true, status: 200, store: verifiedStore };
}

export function registerStarLevelsRoutes(app: Express, deps: StarLevelsRoutesDeps): void {
  // Public read: always loads fresh from the single PocketBase singleton record (no stale cache)
  app.get('/api/settings/star-levels', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const store = await loadStarLevelsFromPb(deps.pocketbaseUpstream, suToken, true);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.json({
        success: true,
        starLevels: store.starLevels,
        version: store.version,
        updatedAt: store.updatedAt,
        updatedBy: store.updatedBy,
        recordId: store.recordId || pbRecordId || undefined,
      });
    } catch (err: any) {
      res.status(503).json({
        success: false,
        message: err?.message || 'Unable to load Star Levels from database.',
      });
    }
  });

  // Admin write: serialized save with optimistic lock, PB read-back verification, and single synchronous recalculation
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
      if (!suToken) {
        res.status(503).json({
          success: false,
          message: 'Database admin connection unavailable. Star Levels were NOT saved.',
        });
        return;
      }

      const rawExpected = req.body?.expectedVersion;
      const expectedVersion =
        rawExpected !== undefined && rawExpected !== null && rawExpected !== ''
          ? Math.floor(Number(rawExpected))
          : undefined;

      const result = await withStarSettingsLock(async () => {
        const saveRes = await saveAndVerifyStarLevelsToPb(
          deps.pocketbaseUpstream,
          validation.levels!,
          admin.staffName || admin.role || 'Admin',
          suToken,
          expectedVersion
        );

        if (!saveRes.ok || !saveRes.store) {
          return {
            ok: false as const,
            status: saveRes.status || 500,
            message: saveRes.message || 'Failed to save Star Levels settings.',
          };
        }

        // Run recalculation ONCE, synchronously, strictly against the verified version BEFORE responding!
        let syncStats: {
          totalUsers: number;
          updatedCount: number;
          upgradedCount: number;
          aborted?: boolean;
          reason?: string;
        } | null = null;
        if (deps.onStarLevelsUpdated) {
          syncStats = await deps.onStarLevelsUpdated(
            saveRes.store.starLevels,
            suToken,
            saveRes.store.version
          );
        }

        return { ok: true as const, status: 200, store: saveRes.store, syncStats };
      });

      if (!result.ok) {
        res.status(result.status).json({
          success: false,
          message: result.message,
        });
        return;
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        starLevels: result.store.starLevels,
        version: result.store.version,
        updatedAt: result.store.updatedAt,
        updatedBy: result.store.updatedBy,
        recordId: result.store.recordId,
        syncStats: result.syncStats || null,
        verified: true,
        message: result.syncStats
          ? `Star Levels saved & verified (v${result.store.version}). Recalculated ${result.syncStats.updatedCount} of ${result.syncStats.totalUsers} users.`
          : `Star Levels saved & verified (v${result.store.version}).`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to save Star Levels settings.',
      });
    }
  });
}
