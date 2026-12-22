import { pbDb as supabase } from './pocketbaseClient';
import {
  BusinessCategoryLabel,
  normalizeBusinessCategory,
  resolveShopBusinessCategory,
  resolveShopCacRcNumber,
} from './businessCategories';

export interface UserMerchantStatus {
  isMerchant: boolean;
  hasBusiness: boolean;
  role: string;
  merchantId?: string;
  shopName?: string;
  businessCategory?: BusinessCategoryLabel;
  cacRcNumber?: string;
  columnsMissing?: boolean;
}

const UUID_REGEX = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i;

function isColumnMissingError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('is_merchant') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

/**
 * Resolve merchant status 100% from Supabase (`users.is_merchant`, `users.role`, and `shops.owner_id`).
 * NEVER reads LocalStorage or guesses by name.
 */
export async function fetchUserMerchantStatusFromSupabase(
  userIdOrPhone: string
): Promise<UserMerchantStatus> {
  if (!userIdOrPhone) {
    return { isMerchant: false, hasBusiness: false, role: 'user' };
  }

  let resolvedUserId = userIdOrPhone.trim();
  let columnsMissing = false;
  let userRow: any = null;

  try {
    if (UUID_REGEX.test(resolvedUserId)) {
      const { data, error } = await supabase
        .from('users')
        .select('id, is_merchant, role')
        .eq('id', resolvedUserId)
        .maybeSingle();

      if (error && isColumnMissingError(error)) {
        columnsMissing = true;
        const { data: fallbackRow } = await supabase
          .from('users')
          .select('id')
          .eq('id', resolvedUserId)
          .maybeSingle();
        userRow = fallbackRow;
      } else {
        userRow = data;
      }
    } else {
      // Look up UUID by email or phone first
      const lookupQuery = resolvedUserId.includes('@')
        ? supabase.from('users').select('id, is_merchant, role').eq('email', resolvedUserId.toLowerCase()).maybeSingle()
        : supabase.from('users').select('id, is_merchant, role').eq('phone', resolvedUserId).maybeSingle();

      const { data, error } = await lookupQuery;
      if (error && isColumnMissingError(error)) {
        columnsMissing = true;
        const fallbackQuery = resolvedUserId.includes('@')
          ? supabase.from('users').select('id').eq('email', resolvedUserId.toLowerCase()).maybeSingle()
          : supabase.from('users').select('id').eq('phone', resolvedUserId).maybeSingle();
        const { data: fallbackRow } = await fallbackQuery;
        userRow = fallbackRow;
      } else {
        userRow = data;
      }
      if (userRow?.id) {
        resolvedUserId = String(userRow.id);
      }
    }
  } catch (err) {
    console.warn('fetchUserMerchantStatusFromSupabase users query notice:', err);
  }

  if (!UUID_REGEX.test(resolvedUserId)) {
    const role = String(userRow?.role || 'user').toLowerCase();
    const isMerchant = userRow?.is_merchant === true || role === 'merchant' || role === 'admin';
    return { isMerchant, hasBusiness: isMerchant, role, columnsMissing };
  }

  // Also check Supabase shops table for an active/approved OR registered shop owned by this user
  // Select ONLY lightweight metadata columns (never CAC/Owner/Logo image URLs or descriptions)
  let activeShop: any = null;
  let anyShop: any = null;
  try {
    let shops: any[] | null = null;
    const { data: primaryShops, error: shopSelErr } = await supabase
      .from('shops')
      .select('id, owner_id, name, status, is_approved, business_category, cac_rc_number, created_at')
      .eq('owner_id', resolvedUserId)
      .order('created_at', { ascending: false })
      .limit(5);

    if (!shopSelErr && Array.isArray(primaryShops)) {
      shops = primaryShops;
    } else {
      const { data: fallbackShops } = await supabase
        .from('shops')
        .select('id, owner_id, name, status, is_approved, created_at')
        .eq('owner_id', resolvedUserId)
        .order('created_at', { ascending: false })
        .limit(5);
      shops = Array.isArray(fallbackShops) ? fallbackShops : null;
    }

    if (Array.isArray(shops) && shops.length > 0) {
      activeShop =
        shops.find((s: any) => s.status === 'active' || s.is_approved === true) || null;
      anyShop = activeShop || shops[0] || null;
    }
  } catch (err) {
    console.warn('fetchUserMerchantStatusFromSupabase shops query notice:', err);
  }

  // Also check directory_businesses for business_category fallback if shops.business_category is null
  let dirFallbackCategory: string | null = null;
  if (anyShop && !anyShop.business_category) {
    try {
      const { data: dirRow } = await supabase
        .from('directory_businesses')
        .select('business_category')
        .eq('owner_id', resolvedUserId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (dirRow?.business_category) {
        dirFallbackCategory = String(dirRow.business_category);
      }
    } catch {
      // ignore optional fallback
    }
  }

  const rawRole = userRow?.role ? String(userRow.role).toLowerCase() : '';
  const hasApprovedShop = Boolean(activeShop);
  const hasBusiness = Boolean(anyShop) || rawRole === 'merchant' || rawRole === 'merchant_pending' || userRow?.is_merchant === true;
  const isMerchant =
    userRow?.is_merchant === true ||
    rawRole === 'merchant' ||
    rawRole === 'admin' ||
    hasApprovedShop;

  const resolvedRole =
    rawRole || (hasApprovedShop ? 'merchant' : anyShop ? 'merchant_pending' : 'user');

  const resolvedCategory = anyShop
    ? resolveShopBusinessCategory(anyShop, dirFallbackCategory)
    : isMerchant
    ? normalizeBusinessCategory(dirFallbackCategory)
    : undefined;

  const resolvedRcNumber = anyShop ? resolveShopCacRcNumber(anyShop) : '';

  return {
    isMerchant,
    hasBusiness,
    role: resolvedRole,
    merchantId: anyShop?.id || (isMerchant ? resolvedUserId : undefined),
    shopName: anyShop?.name || undefined,
    businessCategory: resolvedCategory,
    cacRcNumber: resolvedRcNumber || undefined,
    columnsMissing,
  };
}

/**
 * Admin toggle: Set or remove Merchant status directly in Supabase (`users.is_merchant`, `users.role`, and `shops`).
 */
export async function setUserMerchantStatusInSupabase(
  userId: string,
  makeMerchant: boolean
): Promise<{
  success: boolean;
  isMerchant: boolean;
  role: string;
  columnsMissing?: boolean;
  error?: string;
}> {
  if (!userId || !UUID_REGEX.test(userId)) {
    return {
      success: false,
      isMerchant: false,
      role: 'user',
      error: 'Valid user ID is required.',
    };
  }

  const nextRole = makeMerchant ? 'merchant' : 'user';

  try {
    const { error: userErr } = await supabase
      .from('users')
      .update({
        is_merchant: makeMerchant,
        role: nextRole,
      })
      .eq('id', userId);

    if (userErr) {
      const missing = isColumnMissingError(userErr);
      return {
        success: false,
        isMerchant: !makeMerchant,
        role: !makeMerchant ? 'merchant' : 'user',
        columnsMissing: missing,
        error: missing
          ? 'Users collection is missing merchant status fields.'
          : userErr.message,
      };
    }

    // Keep shops table in sync for existing shops owned by this user
    try {
      const { data: existingShops } = await supabase
        .from('shops')
        .select('id, status, is_approved')
        .eq('owner_id', userId);

      if (Array.isArray(existingShops) && existingShops.length > 0) {
        await supabase
          .from('shops')
          .update({
            status: makeMerchant ? 'active' : 'inactive',
            is_approved: makeMerchant,
          })
          .eq('owner_id', userId);
      }
    } catch (shopSyncErr) {
      console.warn('setUserMerchantStatusInSupabase shop sync notice:', shopSyncErr);
    }

    return {
      success: true,
      isMerchant: makeMerchant,
      role: nextRole,
      columnsMissing: false,
    };
  } catch (err: any) {
    return {
      success: false,
      isMerchant: !makeMerchant,
      role: !makeMerchant ? 'merchant' : 'user',
      error: err?.message || 'Failed to update merchant status',
    };
  }
}
