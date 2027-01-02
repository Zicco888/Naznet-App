import { useEffect, useState } from 'react';
import { buildStaffAuthHeaders } from './staffManagement';
import {
  DEFAULT_STAR_LEVELS,
  applyStarLevelsCache,
  getCachedStarLevels,
  normalizeStarLevels,
  type StarLevelConfigItem,
} from '../utils/starLogic';

export type { StarLevelConfigItem };

const STAR_LEVELS_EVENT = 'naznet_star_levels_updated';

export async function fetchStarLevels(_options?: { force?: boolean }): Promise<{
  success: boolean;
  starLevels: StarLevelConfigItem[];
  version?: number;
  updatedAt?: string;
  updatedBy?: string;
  recordId?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/settings/star-levels', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success && Array.isArray(data?.starLevels)) {
      const normalized = applyStarLevelsCache(data.starLevels);
      return {
        success: true,
        starLevels: normalized,
        version: typeof data.version === 'number' ? data.version : undefined,
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
        updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
        recordId: typeof data.recordId === 'string' ? data.recordId : undefined,
      };
    }
    return {
      success: false,
      starLevels: getCachedStarLevels(),
      error: String(data?.message || `Failed to load Star Levels (${res.status})`),
    };
  } catch (err: any) {
    return {
      success: false,
      starLevels: getCachedStarLevels(),
      error: err?.message || 'Network error loading Star Levels.',
    };
  }
}

export async function saveAdminStarLevels(
  levels: StarLevelConfigItem[],
  expectedVersion?: number
): Promise<{
  success: boolean;
  status?: number;
  starLevels?: StarLevelConfigItem[];
  version?: number;
  updatedAt?: string;
  updatedBy?: string;
  recordId?: string;
  verified?: boolean;
  message?: string;
  syncStats?: {
    totalUsers: number;
    updatedCount: number;
    upgradedCount: number;
    aborted?: boolean;
    reason?: string;
  } | null;
}> {
  try {
    const res = await fetch('/api/admin/settings/star-levels', {
      method: 'PUT',
      headers: buildStaffAuthHeaders({
        'Content-Type': 'application/json',
        Accept: 'application/json',
      }),
      cache: 'no-store',
      body: JSON.stringify({
        starLevels: levels,
        ...(expectedVersion !== undefined ? { expectedVersion } : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success && data?.verified === true && Array.isArray(data?.starLevels)) {
      const normalized = applyStarLevelsCache(data.starLevels);
      return {
        success: true,
        status: res.status,
        starLevels: normalized,
        version: typeof data.version === 'number' ? data.version : undefined,
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
        updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
        recordId: typeof data.recordId === 'string' ? data.recordId : undefined,
        verified: true,
        message: String(data.message || 'Star Levels saved and verified!'),
        syncStats: data.syncStats || null,
      };
    }
    return {
      success: false,
      status: res.status,
      message: String(data?.message || 'Could not save and verify Star Levels settings.'),
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error saving Star Levels.',
    };
  }
}

export function useStarLevels() {
  const [starLevels, setStarLevels] = useState<StarLevelConfigItem[]>(() => getCachedStarLevels());
  const [loading, setLoading] = useState(false);

  const refresh = async () => {
    setLoading(true);
    const res = await fetchStarLevels({ force: true });
    if (res.success) setStarLevels(res.starLevels);
    setLoading(false);
    return res;
  };

  useEffect(() => {
    let active = true;
    fetchStarLevels({ force: true }).then((res) => {
      if (active && res.success) setStarLevels(res.starLevels);
    });

    const handleUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (Array.isArray(detail?.starLevels)) {
        setStarLevels(normalizeStarLevels(detail.starLevels));
      }
    };

    window.addEventListener(STAR_LEVELS_EVENT, handleUpdated);
    return () => {
      active = false;
      window.removeEventListener(STAR_LEVELS_EVENT, handleUpdated);
    };
  }, []);

  return { starLevels: starLevels.length === 5 ? starLevels : DEFAULT_STAR_LEVELS, loading, refresh };
}
