import { getActiveStaffBearerToken } from '../lib/staffManagement';
import { pb, getActiveAdminPbToken } from '../lib/pocketbaseClient';

export type StarTier = 1 | 2 | 3 | 4 | 5;

export interface StarLevelConfigItem {
  star: StarTier;
  name: string;
  minTx: number;
}

export const DEFAULT_STAR_LEVELS: StarLevelConfigItem[] = [
  { star: 1, name: 'BEGINNER', minTx: 0 },
  { star: 2, name: 'BRONZE', minTx: 10 },
  { star: 3, name: 'SILVER', minTx: 50 },
  { star: 4, name: 'GOLD', minTx: 100 },
  { star: 5, name: 'DIAMOND', minTx: 200 },
];

const LEGACY_STAR_LEVELS_STORAGE_KEY = 'naznet_star_levels_cache_v1';

// Display-only name map updated from live server responses (never persisted to localStorage)
export const STAR_LEVEL_BY_RATING: Record<StarTier, string> = {
  1: 'BEGINNER',
  2: 'BRONZE',
  3: 'SILVER',
  4: 'GOLD',
  5: 'DIAMOND',
};

let memoryStarLevels: StarLevelConfigItem[] = DEFAULT_STAR_LEVELS.map((l) => ({ ...l }));

export function normalizeStarLevels(raw: unknown): StarLevelConfigItem[] {
  if (!Array.isArray(raw) || raw.length !== 5) {
    return DEFAULT_STAR_LEVELS.map((l) => ({ ...l }));
  }
  const byStar = new Map<number, StarLevelConfigItem>();
  for (const item of raw) {
    const s = Math.floor(Number((item as any)?.star));
    if (s < 1 || s > 5) continue;
    const def = DEFAULT_STAR_LEVELS[s - 1];
    const name = String((item as any)?.name || '').trim().slice(0, 32);
    const minTxNum = Math.floor(Number((item as any)?.minTx));
    byStar.set(s, {
      star: s as StarTier,
      name: (name || def.name).toUpperCase(),
      minTx: s === 1 ? 0 : Number.isFinite(minTxNum) && minTxNum >= 0 ? minTxNum : def.minTx,
    });
  }
  const out: StarLevelConfigItem[] = [];
  for (let s = 1; s <= 5; s++) {
    const entry = byStar.get(s) || { ...DEFAULT_STAR_LEVELS[s - 1] };
    if (s === 1) {
      entry.minTx = 0;
    } else if (entry.minTx <= out[s - 2].minTx) {
      entry.minTx = out[s - 2].minTx + 1;
    }
    out.push(entry);
  }
  return out;
}

// Purge any legacy localStorage star threshold cache so browsers/apps never display stale thresholds
if (typeof window !== 'undefined') {
  try {
    window.localStorage.removeItem(LEGACY_STAR_LEVELS_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getCachedStarLevels(): StarLevelConfigItem[] {
  return memoryStarLevels.map((l) => ({ ...l }));
}

export function applyStarLevelsCache(levels: StarLevelConfigItem[]): StarLevelConfigItem[] {
  const normalized = normalizeStarLevels(levels);
  memoryStarLevels = normalized;
  for (const lvl of normalized) {
    STAR_LEVEL_BY_RATING[lvl.star] = lvl.name;
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(LEGACY_STAR_LEVELS_STORAGE_KEY);
      window.dispatchEvent(
        new CustomEvent('naznet_star_levels_updated', {
          detail: { starLevels: normalized },
        })
      );
    } catch {
      // ignore storage errors
    }
  }
  return normalized;
}

export interface UserStarInput {
  id?: string;
  stars?: number | string | null;
  star_rating?: number | string | null;
  totalTransactions?: number | string | null;
  total_transactions?: number | string | null;
  txCount?: number | string | null;
  transactions?: unknown[] | null;
  totalReferrals?: number | string | null;
  total_referrals?: number | string | null;
  referralsCount?: number | string | null;
}

export interface UserStarResult {
  stars: StarTier;
  level: string;
  totalTransactions: number;
  totalReferrals: number;
}

export interface StarProgressResult extends UserStarResult {
  currentTier: StarLevelConfigItem;
  nextTier: StarLevelConfigItem | null;
  remainingToNext: number;
  progressPercent: number;
  isMaxLevel: boolean;
}

/**
 * Checks whether a transaction counts toward Star Levels.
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
    combined.includes('refund')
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

export function countSuccessfulStarTransactions(transactions: unknown[] | null | undefined): number {
  if (!Array.isArray(transactions)) return 0;
  let count = 0;
  for (const tx of transactions) {
    if (isQualifyingSuccessfulStarTransaction(tx)) count++;
  }
  return count;
}

/**
 * Single Source of Truth star calculation using live Admin-configured starLevels.
 */
export function calculateStarsFromStats(
  totalTransactions: number,
  totalReferrals = 0,
  customLevels?: StarLevelConfigItem[]
): UserStarResult {
  const levels = customLevels ? normalizeStarLevels(customLevels) : memoryStarLevels;
  const tx = Math.max(0, Math.floor(Number(totalTransactions) || 0));
  const refs = Math.max(0, Math.floor(Number(totalReferrals) || 0));

  let chosen = levels[0];
  for (const lvl of levels) {
    if (tx >= lvl.minTx) {
      chosen = lvl;
    }
  }

  return {
    stars: chosen.star,
    level: chosen.name,
    totalTransactions: tx,
    totalReferrals: refs,
  };
}

/**
 * Full Star Level progress helper for Home Page, Profile Page, and Upgrade Celebration.
 */
export function getStarProgress(
  totalTransactions: number,
  customLevels?: StarLevelConfigItem[],
  totalReferrals = 0
): StarProgressResult {
  const levels = customLevels ? normalizeStarLevels(customLevels) : memoryStarLevels;
  const tx = Math.max(0, Math.floor(Number(totalTransactions) || 0));
  const refs = Math.max(0, Math.floor(Number(totalReferrals) || 0));

  let currentIdx = 0;
  for (let i = 0; i < levels.length; i++) {
    if (tx >= levels[i].minTx) {
      currentIdx = i;
    }
  }

  const currentTier = levels[currentIdx];
  const nextTier = currentIdx < levels.length - 1 ? levels[currentIdx + 1] : null;

  if (!nextTier) {
    return {
      stars: currentTier.star,
      level: currentTier.name,
      totalTransactions: tx,
      totalReferrals: refs,
      currentTier,
      nextTier: null,
      remainingToNext: 0,
      progressPercent: 100,
      isMaxLevel: true,
    };
  }

  const span = Math.max(1, nextTier.minTx - currentTier.minTx);
  const doneInTier = Math.max(0, tx - currentTier.minTx);
  const progressPercent = Math.min(100, Math.max(0, Math.round((doneInTier / span) * 100)));
  const remainingToNext = Math.max(0, nextTier.minTx - tx);

  return {
    stars: currentTier.star,
    level: currentTier.name,
    totalTransactions: tx,
    totalReferrals: refs,
    currentTier,
    nextTier,
    remainingToNext,
    progressPercent,
    isMaxLevel: false,
  };
}

/**
 * Single Source of Truth: getUserStars(userOrStats)
 * Used across Home Page, EasyBuy, Create Union Find Member, Loan Apply, Profile, Referral, and Admin Users.
 */
export function getUserStars(
  userOrCount?: UserStarInput | number | null,
  overrideTransactionCount?: number,
  overrideReferralCount?: number,
  customLevels?: StarLevelConfigItem[]
): UserStarResult {
  const levels = customLevels ? normalizeStarLevels(customLevels) : memoryStarLevels;

  if (typeof userOrCount === 'number') {
    return calculateStarsFromStats(userOrCount, overrideReferralCount ?? 0, levels);
  }

  const u = userOrCount || {};

  const txCandidates = [
    overrideTransactionCount,
    Array.isArray(u.transactions) ? countSuccessfulStarTransactions(u.transactions) : undefined,
    u.totalTransactions,
    u.total_transactions,
    u.txCount,
  ];
  let resolvedTx = 0;
  let hasTxSignal = false;
  for (const val of txCandidates) {
    if (val !== undefined && val !== null && val !== '') {
      const n = Number(val);
      if (Number.isFinite(n) && n >= 0) {
        resolvedTx = Math.max(resolvedTx, Math.floor(n));
        hasTxSignal = true;
      }
    }
  }

  const refCandidates = [
    overrideReferralCount,
    u.totalReferrals,
    u.total_referrals,
    u.referralsCount,
  ];
  let resolvedRefs = 0;
  for (const val of refCandidates) {
    if (val !== undefined && val !== null && val !== '') {
      const n = Number(val);
      if (Number.isFinite(n) && n >= 0) {
        resolvedRefs = Math.max(resolvedRefs, Math.floor(n));
      }
    }
  }

  const calculated = calculateStarsFromStats(resolvedTx, resolvedRefs, levels);

  // Always trust live calculation from transaction count when available so admin threshold changes reflect immediately.
  if (hasTxSignal) {
    return calculated;
  }

  const rawStored = u.stars ?? u.star_rating;
  const parsedStored =
    rawStored !== undefined && rawStored !== null && rawStored !== ''
      ? Math.floor(Number(rawStored))
      : NaN;
  const validStored =
    Number.isFinite(parsedStored) && parsedStored >= 1 && parsedStored <= 5
      ? (parsedStored as StarTier)
      : null;

  const finalStars: StarTier = validStored !== null ? validStored : calculated.stars;
  const matchedTier = levels.find((l) => l.star === finalStars) || levels[0];

  return {
    stars: finalStars,
    level: matchedTier.name,
    totalTransactions: resolvedTx,
    totalReferrals: resolvedRefs,
  };
}

const syncedSessionUsers = new Map<string, number>();

export interface SyncUserStarsResponse extends UserStarResult {
  userId?: string;
  upgraded?: boolean;
  lastCelebratedStar?: number;
  previousStars?: number;
  previousLevel?: string;
  starProgress?: import('../types').StarProgressData;
  settingsVersion?: number;
  settingsUpdatedAt?: string;
  settingsUpdatedBy?: string;
}

/**
 * Fetches & syncs a user's authoritative stars and progress strictly from the SERVER.
 * Never trusts client/localStorage thresholds or counts.
 */
export async function syncUserStars(
  userIdOrUid: string,
  options?: { force?: boolean; txCountHint?: number }
): Promise<SyncUserStarsResponse | null> {
  const key = String(userIdOrUid || '').trim();
  if (!key || key === 'guest') return null;
  const hint = typeof options?.txCountHint === 'number' ? options.txCountHint : -1;
  if (!options?.force && syncedSessionUsers.get(key) === hint) return null;
  syncedSessionUsers.set(key, hint);

  try {
    const res = await fetch('/api/users/sync-stars', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      cache: 'no-store',
      body: JSON.stringify({ userId: key }),
    });
    if (!res.ok) {
      syncedSessionUsers.delete(key);
      return null;
    }
    const data = await res.json().catch(() => null);
    if (!data?.success) return null;

    if (Array.isArray(data.starLevels)) {
      applyStarLevelsCache(data.starLevels);
    }

    const sp = data.starProgress && typeof data.starProgress === 'object' ? data.starProgress : undefined;
    const serverStars = Math.max(1, Math.min(5, Math.floor(Number(sp?.stars ?? data.stars ?? 1)))) as StarTier;
    const serverLevel = String(sp?.level || data.level || STAR_LEVEL_BY_RATING[serverStars] || 'BEGINNER').trim();
    const serverTx = Math.max(0, Math.floor(Number(sp?.totalTransactions ?? data.totalTransactions ?? 0)));
    const serverRefs = Math.max(0, Math.floor(Number(data.totalReferrals ?? 0)));

    const response: SyncUserStarsResponse = {
      userId: typeof data.userId === 'string' ? data.userId : key,
      stars: serverStars,
      level: serverLevel,
      totalTransactions: serverTx,
      totalReferrals: serverRefs,
      upgraded: Boolean(data.upgraded),
      lastCelebratedStar: typeof data.lastCelebratedStar === 'number' ? data.lastCelebratedStar : undefined,
      previousStars: typeof data.previousStars === 'number' ? data.previousStars : undefined,
      previousLevel: typeof data.previousLevel === 'string' ? data.previousLevel : undefined,
      starProgress: sp,
      settingsVersion: typeof data.settingsVersion === 'number' ? data.settingsVersion : undefined,
      settingsUpdatedAt: typeof data.settingsUpdatedAt === 'string' ? data.settingsUpdatedAt : undefined,
      settingsUpdatedBy: typeof data.settingsUpdatedBy === 'string' ? data.settingsUpdatedBy : undefined,
    };

    return response;
  } catch {
    syncedSessionUsers.delete(key);
    return null;
  }
}

/**
 * Records on the server that the user has seen the LEVEL UP popup for `stars`,
 * so it will never reappear on reload, app reopen, or recalculation.
 */
export async function acknowledgeStarUpgrade(userId: string, stars: number): Promise<void> {
  const cleanId = String(userId || '').trim();
  const s = Math.floor(Number(stars) || 0);
  if (!cleanId || cleanId === 'guest' || s < 1 || s > 5) return;
  try {
    await fetch('/api/users/acknowledge-star-upgrade', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ userId: cleanId, stars: s }),
    });
  } catch {
    // non-fatal
  }
}

/**
 * Admin-only action: recalculates and persists star ratings for EVERY user in PocketBase `users`.
 */
export async function recalculateAllUsersStars(): Promise<{
  success: boolean;
  totalUsers?: number;
  updatedCount?: number;
  message?: string;
}> {
  try {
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

    const res = await fetch('/api/admin/recalculate-all-stars', {
      method: 'POST',
      headers,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        success: false,
        message: data?.message || 'Failed to recalculate all user stars.',
      };
    }
    return {
      success: true,
      totalUsers: Number(data.totalUsers || 0),
      updatedCount: Number(data.updatedCount || 0),
      message:
        data.message ||
        `Recalculated stars for ${Number(data.totalUsers || 0)} users (${Number(data.updatedCount || 0)} updated).`,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error while recalculating stars.',
    };
  }
}
