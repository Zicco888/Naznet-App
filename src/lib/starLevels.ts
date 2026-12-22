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

export async function fetchStarLevels(options?: { force?: boolean }): Promise<{
  starLevels: StarLevelConfigItem[];
  updatedAt?: string;
  updatedBy?: string;
}> {
  if (!options?.force) {
    // Still refresh in background via caller, return network result
  }
  try {
    const res = await fetch('/api/settings/star-levels', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success && Array.isArray(data?.starLevels)) {
      const normalized = applyStarLevelsCache(data.starLevels);
      return {
        starLevels: normalized,
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
        updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
      };
    }
  } catch {
    // Fallback to cached/default levels
  }
  return {
    starLevels: getCachedStarLevels(),
  };
}

export async function saveAdminStarLevels(levels: StarLevelConfigItem[]): Promise<{
  success: boolean;
  starLevels?: StarLevelConfigItem[];
  message?: string;
  syncStats?: { totalUsers: number; updatedCount: number; upgradedCount: number } | null;
}> {
  try {
    const res = await fetch('/api/admin/settings/star-levels', {
      method: 'PUT',
      headers: buildStaffAuthHeaders({
        'Content-Type': 'application/json',
        Accept: 'application/json',
      }),
      body: JSON.stringify({ starLevels: levels }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success && Array.isArray(data?.starLevels)) {
      const normalized = applyStarLevelsCache(data.starLevels);
      return {
        success: true,
        starLevels: normalized,
        message: String(data.message || 'Star Levels updated successfully!'),
        syncStats: data.syncStats || null,
      };
    }
    return {
      success: false,
      message: String(data?.message || 'Could not save Star Levels settings.'),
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
    setStarLevels(res.starLevels);
    setLoading(false);
    return res;
  };

  useEffect(() => {
    let active = true;
    fetchStarLevels().then((res) => {
      if (active) setStarLevels(res.starLevels);
    });

    const handleUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (Array.isArray(detail?.starLevels)) {
        setStarLevels(normalizeStarLevels(detail.starLevels));
      } else {
        setStarLevels(getCachedStarLevels());
      }
    };

    window.addEventListener(STAR_LEVELS_EVENT, handleUpdated);
    window.addEventListener('storage', handleUpdated);
    return () => {
      active = false;
      window.removeEventListener(STAR_LEVELS_EVENT, handleUpdated);
      window.removeEventListener('storage', handleUpdated);
    };
  }, []);

  return { starLevels: starLevels.length === 5 ? starLevels : DEFAULT_STAR_LEVELS, loading, refresh };
}
