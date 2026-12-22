import { pbDb as supabase } from './pocketbaseClient';

export const FREEZE_REASONS = [
  'Fraud',
  'Fake Payment',
  'Abusing Referral',
  'Multiple Accounts',
  'Insult',
  'Scam',
  'Other',
] as const;

export interface UserFreezeStatus {
  found: boolean;
  isFrozen: boolean;
  accountStatus: string;
  frozenReason?: string | null;
  frozenAt?: string | null;
  frozenBy?: string | null;
  columnsMissing?: boolean;
}

const UUID_REGEX = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i;

export function isFreezeColumnMissingError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('is_frozen') ||
    msg.includes('frozen_reason') ||
    msg.includes('account_status') ||
    (msg.includes('column') && msg.includes('does not exist')) ||
    msg.includes('schema cache')
  );
}

export function isUserRowFrozen(row: any): boolean {
  if (!row || typeof row !== 'object') return false;
  return (
    row.is_frozen === true ||
    row.isFrozen === true ||
    String(row.account_status || row.accountStatus || '')
      .trim()
      .toLowerCase() === 'frozen'
  );
}

/**
 * Fetches live freeze status directly from Supabase `public.users`.
 * NEVER reads LocalStorage.
 */
export async function fetchUserFreezeStatusFromSupabase(
  userIdOrIdentifier?: string
): Promise<UserFreezeStatus> {
  const clean = String(userIdOrIdentifier || '').trim();
  if (!clean) {
    return { found: false, isFrozen: false, accountStatus: 'active' };
  }

  try {
    const selectCols = 'id, is_frozen, account_status, frozen_reason, frozen_at, frozen_by';
    let query = supabase.from('users').select(selectCols);

    if (UUID_REGEX.test(clean)) {
      query = query.eq('id', clean);
    } else if (clean.includes('@')) {
      query = query.eq('email', clean.toLowerCase());
    } else {
      query = query.eq('phone', clean);
    }

    const { data, error } = await query.maybeSingle();

    if (error && isFreezeColumnMissingError(error)) {
      return {
        found: false,
        isFrozen: false,
        accountStatus: 'active',
        columnsMissing: true,
      };
    }

    if (error || !data) {
      return { found: false, isFrozen: false, accountStatus: 'active' };
    }

    const frozen = isUserRowFrozen(data);
    return {
      found: true,
      isFrozen: frozen,
      accountStatus: String(data.account_status || (frozen ? 'frozen' : 'active')).toLowerCase(),
      frozenReason: data.frozen_reason || null,
      frozenAt: data.frozen_at || null,
      frozenBy: data.frozen_by || null,
      columnsMissing: false,
    };
  } catch (err) {
    console.warn('fetchUserFreezeStatusFromSupabase warning:', err);
    return { found: false, isFrozen: false, accountStatus: 'active' };
  }
}

/**
 * Checks whether a phone number or email belongs to an existing FROZEN account in Supabase.
 * Used to block frozen users from registering a new account with the same phone or email.
 */
export async function checkFrozenAccountForSignup(
  phone: string,
  email: string
): Promise<{ isFrozen: boolean; frozenReason?: string | null; columnsMissing?: boolean }> {
  const cleanPhone = (phone || '').trim();
  const cleanEmail = (email || '').trim().toLowerCase();

  if (!cleanPhone && !cleanEmail) {
    return { isFrozen: false };
  }

  try {
    const filters: string[] = [];
    if (cleanPhone) filters.push(`phone.eq.${cleanPhone}`);
    if (cleanEmail) filters.push(`email.eq.${cleanEmail}`);

    const { data, error } = await supabase
      .from('users')
      .select('id, phone, email, is_frozen, account_status, frozen_reason')
      .or(filters.join(','));

    if (error && isFreezeColumnMissingError(error)) {
      return { isFrozen: false, columnsMissing: true };
    }

    if (error || !Array.isArray(data) || data.length === 0) {
      return { isFrozen: false };
    }

    const frozenMatch = data.find((row) => isUserRowFrozen(row));
    if (frozenMatch) {
      return {
        isFrozen: true,
        frozenReason: frozenMatch.frozen_reason || 'Policy violation',
      };
    }

    return { isFrozen: false };
  } catch (err) {
    console.warn('checkFrozenAccountForSignup warning:', err);
    return { isFrozen: false };
  }
}

/**
 * Freezes a user account in Supabase `public.users`.
 * Does NOT delete or alter wallet balance, transactions, or referrals.
 */
export async function freezeUserAccountInSupabase(params: {
  userId: string;
  reason: string;
  adminName: string;
}): Promise<{ success: boolean; error?: string; columnsMissing?: boolean }> {
  const userId = String(params.userId || '').trim();
  const reason = String(params.reason || '').trim() || 'Policy violation';
  const adminName = String(params.adminName || '').trim() || 'Admin';

  if (!userId) {
    return { success: false, error: 'Missing user ID' };
  }

  try {
    const { data, error } = await supabase
      .from('users')
      .update({
        is_frozen: true,
        account_status: 'frozen',
        frozen_reason: reason,
        frozen_at: new Date().toISOString(),
        frozen_by: adminName,
      })
      .eq('id', userId)
      .select('id, is_frozen, account_status, frozen_reason, frozen_at, frozen_by')
      .maybeSingle();

    if (error) {
      const missing = isFreezeColumnMissingError(error);
      return {
        success: false,
        columnsMissing: missing,
        error: missing
          ? 'Freeze fields are missing on users collection.'
          : error.message,
      };
    }

    if (!data) {
      return { success: false, error: 'User not found in database.' };
    }

    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Failed to freeze account',
    };
  }
}

/**
 * Unfreezes a user account in Supabase `public.users`.
 * Restores full access with all wallet balances, transactions, and referrals intact.
 */
export async function unfreezeUserAccountInSupabase(params: {
  userId: string;
}): Promise<{ success: boolean; error?: string; columnsMissing?: boolean }> {
  const userId = String(params.userId || '').trim();
  if (!userId) {
    return { success: false, error: 'Missing user ID' };
  }

  try {
    const { data, error } = await supabase
      .from('users')
      .update({
        is_frozen: false,
        account_status: 'active',
        frozen_reason: null,
      })
      .eq('id', userId)
      .select('id, is_frozen, account_status')
      .maybeSingle();

    if (error) {
      const missing = isFreezeColumnMissingError(error);
      return {
        success: false,
        columnsMissing: missing,
        error: missing
          ? 'Freeze fields are missing on users collection.'
          : error.message,
      };
    }

    if (!data) {
      return { success: false, error: 'User not found in database.' };
    }

    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Failed to unfreeze account',
    };
  }
}
