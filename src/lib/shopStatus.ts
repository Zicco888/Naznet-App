import { pb, pbDb } from './pocketbaseClient';
import { invalidateCachePrefix } from './imageOptimization';
import { buildStaffAuthHeaders } from './staffManagement';

export const SHOP_CLOSE_REASONS = [
  'Out of stock',
  'On break',
  'Travelling',
] as const;

export interface ShopOpenMeta {
  isOpen: boolean;
  closedAt: string | null;
  closedReason: string | null;
}

/**
 * Determine whether a shop is currently OPEN to buyers.
 * Default is OPEN (true) so existing shops without the field remain visible.
 */
export function isShopOpen(shop: any): boolean {
  if (!shop || typeof shop !== 'object') return true;

  const explicitState = String(
    shop.shop_open_state ?? shop.shopOpenState ?? ''
  )
    .trim()
    .toLowerCase();
  if (explicitState === 'closed') return false;
  if (explicitState === 'open') return true;

  if (typeof shop.isOpen === 'boolean') {
    return shop.isOpen;
  }
  if (typeof shop.is_open === 'boolean') {
    return shop.is_open;
  }

  const rawClosedAt = String(shop.closedAt ?? shop.closed_at ?? '').trim();
  if (rawClosedAt) {
    return false;
  }

  return true;
}

export function getShopClosedMeta(shop: any): ShopOpenMeta {
  const open = isShopOpen(shop);
  const closedAt = open
    ? null
    : String(shop?.closedAt ?? shop?.closed_at ?? '').trim() || null;
  const closedReason = open
    ? null
    : String(shop?.closedReason ?? shop?.closed_reason ?? '').trim() || null;
  return {
    isOpen: open,
    closedAt,
    closedReason,
  };
}

export function invalidateAllShopVisibilityCaches(): void {
  invalidateCachePrefix('market_');
  invalidateCachePrefix('shop_');
  invalidateCachePrefix('directory_');
  invalidateCachePrefix('explore_');
  invalidateCachePrefix('merchant_products_');
}

export function broadcastShopStatusChange(detail: {
  shopId: string;
  isOpen: boolean;
  closedAt: string | null;
  closedReason: string | null;
}): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('naznet_shop_status_updated', { detail }));
    window.dispatchEvent(new CustomEvent('naznet_merchants_updated', { detail }));
  } catch {
    // non-fatal
  }
}

/**
 * Toggle a shop between OPEN and CLOSED (Locked) in PocketBase.
 * Works for both the authenticated Shop Owner and authenticated Admin/Staff.
 */
export async function toggleShopOpenStatus(params: {
  shopId: string;
  isOpen: boolean;
  closedReason?: string;
  isAdmin?: boolean;
}): Promise<{
  success: boolean;
  isOpen: boolean;
  closedAt: string | null;
  closedReason: string | null;
  message: string;
}> {
  const { shopId, isOpen, closedReason, isAdmin } = params;
  const cleanShopId = String(shopId || '').trim();
  if (!cleanShopId) {
    return {
      success: false,
      isOpen: true,
      closedAt: null,
      closedReason: null,
      message: 'Invalid shop ID.',
    };
  }

  const cleanReason = isOpen ? '' : String(closedReason || '').trim().slice(0, 120);
  const nowIso = isOpen ? '' : new Date().toISOString();

  // 1. Primary path: Server-side verified endpoint (ensures PocketBase schema fields & updates atomically)
  try {
    const baseHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    const pbUserToken = pb.authStore.token ? String(pb.authStore.token).trim() : '';
    if (pbUserToken) {
      baseHeaders['Authorization'] = `Bearer ${pbUserToken}`;
    }

    const headers = isAdmin
      ? buildStaffAuthHeaders(baseHeaders)
      : {
          ...buildStaffAuthHeaders(baseHeaders),
          ...(pbUserToken ? { Authorization: `Bearer ${pbUserToken}` } : {}),
        };

    const res = await fetch(`/api/shops/${encodeURIComponent(cleanShopId)}/status`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        isOpen,
        closedReason: cleanReason,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok) {
      const nextIsOpen = Boolean(data.isOpen);
      const nextClosedAt = nextIsOpen ? null : String(data.closedAt || nowIso) || null;
      const nextClosedReason = nextIsOpen
        ? null
        : String(data.closedReason || cleanReason).trim() || null;

      invalidateAllShopVisibilityCaches();
      broadcastShopStatusChange({
        shopId: cleanShopId,
        isOpen: nextIsOpen,
        closedAt: nextClosedAt,
        closedReason: nextClosedReason,
      });

      return {
        success: true,
        isOpen: nextIsOpen,
        closedAt: nextClosedAt,
        closedReason: nextClosedReason,
        message: nextIsOpen
          ? 'Shop is now OPEN — your products are visible in Market again.'
          : 'Shop is now CLOSED — your products are hidden from Market until you reopen.',
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        success: false,
        isOpen: !isOpen,
        closedAt: null,
        closedReason: null,
        message: data?.message || 'You are not authorized to update this shop status.',
      };
    }
  } catch (err) {
    console.warn('[ShopStatus] Server toggle note, trying direct PocketBase fallback:', err);
  }

  // 2. Fallback: direct PocketBase record update
  try {
    const updatePayload: Record<string, any> = {
      isOpen,
      shop_open_state: isOpen ? 'open' : 'closed',
      closedAt: nowIso,
      closedReason: cleanReason,
    };

    const { error } = await pbDb
      .from('shops')
      .update(updatePayload)
      .eq('id', cleanShopId);

    if (error) {
      return {
        success: false,
        isOpen: !isOpen,
        closedAt: null,
        closedReason: null,
        message: error.message || 'Could not update shop status.',
      };
    }

    invalidateAllShopVisibilityCaches();
    broadcastShopStatusChange({
      shopId: cleanShopId,
      isOpen,
      closedAt: isOpen ? null : nowIso,
      closedReason: isOpen ? null : cleanReason || null,
    });

    return {
      success: true,
      isOpen,
      closedAt: isOpen ? null : nowIso,
      closedReason: isOpen ? null : cleanReason || null,
      message: isOpen
        ? 'Shop is now OPEN — your products are visible in Market again.'
        : 'Shop is now CLOSED — your products are hidden from Market until you reopen.',
    };
  } catch (err: any) {
    return {
      success: false,
      isOpen: !isOpen,
      closedAt: null,
      closedReason: null,
      message: err?.message || 'Failed to update shop status.',
    };
  }
}
