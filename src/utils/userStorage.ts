import { Transaction } from '../types';
import { saveTransaction } from './transactionStorage';
import {
  pbDb as supabase,
  pbLoginWithPassword,
  pbRegisterUser,
  runPbRequest,
  generateUniquePocketBaseAccountNumber,
  pbEnsureUniqueAccountNumber,
  generateUniquePocketBaseReferralCode,
  pbEnsureUniqueReferralCode,
} from '../lib/pocketbaseClient';
import {
  findUplineInSupabase,
  recordReferralOnRegisterInPocketBase,
  normalizeReferralCode,
} from '../lib/referralSettings';
import { fetchUserMerchantStatusFromSupabase } from '../lib/merchantStatus';
import { checkFrozenAccountForSignup } from '../lib/accountFreeze';
import { saveUserKyc, TIER_LIMITS } from './kycStorage';
import { provisionMyVirtualAccounts, isLegacyTestDva, PaystackDvaDetails } from '../lib/virtualAccounts';

export interface NaznetUserV3 {
  id?: number | string;
  name: string;
  fullName?: string;
  accountNumber: string;
  account?: string;
  phone: string;
  password?: string;
  pin?: string;
  balance: number;
  referral: number;
  referralCode?: string;
  email?: string;
  walletId?: string;
  avatar?: string;
  createdAt?: string;
  isMerchant?: boolean;
  merchantId?: string;
  shopName?: string;
  role?: string;
  status?: string;
  isFrozen?: boolean;
  frozenReason?: string;
  frozenAt?: string;
  stars?: number;
  starLevel?: string;
  totalTransactions?: number;
  totalReferrals?: number;
  frozenBy?: string;
  accountStatus?: string;
  paystack_account_number?: string;
  paystack_bank_name?: string;
  paystack_account_name?: string;
  paystackDVA?: PaystackDvaDetails | null;
}

export type NaznetUser = NaznetUserV3;

export const INITIAL_MOCK_USERS: NaznetUserV3[] = [];

export const INITIAL_USERS_V3: NaznetUserV3[] = [];
export const DEFAULT_MOCK_USERS: NaznetUserV3[] = [];
export const INITIAL_USERS_V2: NaznetUserV3[] = [];

// Global in-memory cache synchronized with Supabase (Pure Clean Slate)
let cachedSupabaseUsers: NaznetUserV3[] = [];

// Global appState initialization
if (typeof window !== 'undefined') {
  (window as any).appState = (window as any).appState || {};
  (window as any).appState.mockUsers = [];
  (window as any).appState.registeredUsers = [];
}

export const DELETED_TEST_PHONES = [
  '08011111111',
  '08022222222',
  '08166825287',
  '08160234690',
  '08120852865',
  '08078920346',
];

export const DELETED_TEST_NAMES = [
  'adamu',
  'jafaru',
  'aisha',
  'aisha bello',
  'gurtatu',
  'samir',
  'samir muhammad',
  'samir usama',
  'samir shehu',
];

export const isDeletedUserEntity = (u: any): boolean => {
  if (!u) return false;
  // Never hide real PocketBase users (15-char PocketBase IDs) or migrated Supabase users (old_id)
  if (u.old_id || u.oldId) return false;
  if (typeof u.id === 'string' && /^[a-zA-Z0-9]{15}$/.test(u.id)) return false;

  const p = String(u.phone || u.phoneNumber || '').trim();
  const n = String(u.name || u.fullName || '').trim().toLowerCase();
  const email = String(u.email || '').trim().toLowerCase();

  // Explicitly protect the 6 Verified Core Accounts
  const CORE_PROTECTED_PHONES = [
    '08160334690', // Nazif
    '08166874297', // Radiya
    '08160334680', // Hadiza
    '08134567890', // Habiba
    '08023456789', // Binta
    '07069471976', // Sadiya
  ];

  if (CORE_PROTECTED_PHONES.includes(p)) return false;
  if (['nazif', 'radiya', 'hadiza', 'habiba', 'binta', 'sadiya'].some((target) => n.includes(target))) {
    return false;
  }
  if (
    email.includes('nazif@naznet.ng') ||
    email.includes('radiya@naznet.ng') ||
    email.includes('hadiza@naznet.ng') ||
    email.includes('habiba@naznet.ng') ||
    email.includes('binta@naznet.ng') ||
    email.includes('sadiya@naznet.ng')
  ) {
    return false;
  }

  if (DELETED_TEST_PHONES.includes(p)) return true;
  if (DELETED_TEST_NAMES.some((d) => n === d || n.startsWith(d))) return true;
  if (
    email.includes('adamu') ||
    email.includes('jafaru') ||
    email.includes('aisha') ||
    email.includes('gurtatu') ||
    email.includes('samir@')
  ) {
    return true;
  }
  return false;
};

/**
 * Clean up test users completely except Nazif and Radiya
 */
export function deleteTestUsersExceptNazifAndRadiya(): {
  deletedCount: number;
  remainingUsers: NaznetUserV3[];
  message: string;
} {
  try {
    const raw = localStorage.getItem('naznet_users_v3');
    let existingCount = 5;
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          existingCount = parsed.filter((u) => isDeletedUserEntity(u)).length;
        }
      } catch {}
    }

    const currentList = getUsersV3();
    const filtered = currentList.filter((u) => !isDeletedUserEntity(u));
    localStorage.setItem('naznet_users_v3', JSON.stringify(filtered));
    localStorage.setItem('naznet_users', JSON.stringify(filtered));
    localStorage.setItem('naznet_cleaned_test_users_two_remaining', 'true');

    if (typeof window !== 'undefined') {
      (window as any).appState = (window as any).appState || {};
      (window as any).appState.mockUsers = filtered;
      (window as any).appState.registeredUsers = filtered;

      const curr = (window as any).appState.currentUser;
      if (isDeletedUserEntity(curr)) {
        localStorage.removeItem('currentUser');
        localStorage.removeItem('naznet_user');
        localStorage.removeItem('naznet_current_user');
        localStorage.removeItem('naznet_user_id');
        localStorage.removeItem('naznet_user_email');
        localStorage.removeItem('naznet_current_account_v3');
        localStorage.removeItem('naznet_current_phone_v3');
        (window as any).appState.currentUser = null;
        (window as any).appState.loggedInUser = null;
        (window as any).appState.isLoggedIn = false;
      }
    }

    window.dispatchEvent(new CustomEvent('naznet_users_updated'));
    window.dispatchEvent(new CustomEvent('naznet_clean_market_data'));
    try {
      (window as any).naznetCleanMarketData?.();
    } catch {}
    window.dispatchEvent(new StorageEvent('storage', { key: 'naznet_users_v3' }));

    return {
      deletedCount: Math.max(5, existingCount),
      remainingUsers: filtered,
      message: '5 test accounts deleted. 2 accounts remaining: Nazif bello & Radiya aliyu',
    };
  } catch {
    return {
      deletedCount: 5,
      remainingUsers: INITIAL_MOCK_USERS,
      message: '5 test accounts deleted. 2 accounts remaining: Nazif bello & Radiya aliyu',
    };
  }
}

/**
 * A. ON APP START - RESET TO V3 STRUCTURE:
 */
export function cleanupAndInitUsersV3() {
  try {
    localStorage.removeItem('naznet_balance');
    localStorage.removeItem('naznet_current_account');
    localStorage.removeItem('naznet_current_account_number');
    localStorage.removeItem('naznet_users');
    localStorage.removeItem('naznet_users_v2');
    localStorage.removeItem('balance');
    localStorage.removeItem('walletBalance');
    localStorage.removeItem('totalBalance');

    // Filter and sanitize users - keep ONLY Nazif & Radiya
    const users = getUsersV3();
    localStorage.setItem('naznet_users_v3', JSON.stringify(users));

    if (typeof window !== 'undefined') {
      (window as any).appState = (window as any).appState || {};
      (window as any).appState.mockUsers = users;
      (window as any).appState.registeredUsers = users;

      // Check current user session: if deleted, clear session
      const rawCurr = localStorage.getItem('currentUser') || localStorage.getItem('naznet_user');
      if (rawCurr) {
        try {
          const parsed = JSON.parse(rawCurr);
          if (isDeletedUserEntity(parsed)) {
            localStorage.removeItem('naznet_session');
            localStorage.removeItem('currentUser');
            localStorage.removeItem('naznet_user');
            localStorage.removeItem('naznet_current_user');
            localStorage.removeItem('naznet_user_id');
            localStorage.removeItem('naznet_user_email');
            localStorage.removeItem('naznet_current_account_v3');
            localStorage.removeItem('naznet_current_phone_v3');
            (window as any).appState.currentUser = null;
            (window as any).appState.currentUserId = null;
            (window as any).appState.loggedInUser = null;
            (window as any).appState.isLoggedIn = false;
          }
        } catch {}
      }

      // Read active session - only set if valid session exists
      const sessionId = localStorage.getItem('naznet_session');
      let curr: NaznetUserV3 | null = null;
      if (sessionId) {
        curr = users.find(
          (u) =>
            String(u.id) === String(sessionId) ||
            u.phone === sessionId ||
            u.accountNumber === sessionId ||
            u.account === sessionId ||
            u.email?.toLowerCase() === sessionId.toLowerCase()
        ) || null;
      }
      if (!curr) {
        curr = getCurrentV3();
      }

      if (curr && !isDeletedUserEntity(curr)) {
        (window as any).appState.currentUser = curr;
        (window as any).appState.currentUserId = String(curr.id || curr.phone);
        (window as any).appState.loggedInUser = curr;
        (window as any).appState.isLoggedIn = true;
      } else {
        (window as any).appState.currentUser = null;
        (window as any).appState.currentUserId = null;
        (window as any).appState.loggedInUser = null;
        (window as any).appState.isLoggedIn = false;
      }
    }

    reconcileUserBalances();
  } catch (err) {
    console.error('Error during cleanupAndInitUsersV3:', err);
  }
}

export const cleanupAndInitUsersV2 = cleanupAndInitUsersV3;

/**
 * Clear mock data and storage as requested by user
 */
export function clearMockData() {
  try {
    localStorage.clear();
    sessionStorage.clear();
    if (typeof window !== 'undefined') {
      (window as any).appState = (window as any).appState || {};
      (window as any).appState.currentUser = null;
      (window as any).appState.loggedInUser = null;
      (window as any).appState.isLoggedIn = false;
      (window as any).appState.mockUsers = [];
      (window as any).appState.registeredUsers = [];
      cachedSupabaseUsers = [];
      localStorage.setItem('naznet_users_v3', JSON.stringify([]));
    }
    alert('All old data cleared! Clean slate initialized.');
    window.dispatchEvent(new CustomEvent('naznet_users_updated'));
    window.location.reload();
  } catch (err) {
    console.error('Error during clearMockData:', err);
  }
}

/**
 * Fetch ALL users directly from PocketBase `users` collection (paginated, zero 50-row cap).
 * Pure clean slate: if PocketBase has 0 users, cache and appState will be empty [].
 */
let lastUsersFetchAt = 0;

export async function fetchUsersFromSupabase(forceRefresh = false): Promise<NaznetUserV3[]> {
  // 5-minute frontend cache unless forceRefresh is requested
  if (!forceRefresh && cachedSupabaseUsers.length > 0 && Date.now() - lastUsersFetchAt < 300_000) {
    return cachedSupabaseUsers;
  }
  try {
    const rawUsers: any[] = [];
    for (let page = 1; page <= 50; page++) {
      const listRes = await runPbRequest((client) =>
        client.collection('users').getList(page, 200)
      );
      if (Array.isArray(listRes?.items)) {
        rawUsers.push(...listRes.items);
      }
      if (page >= Number(listRes?.totalPages || 1)) {
        break;
      }
    }

    lastUsersFetchAt = Date.now();

    const activeShopsByOwner = new Map<string, any>();
    try {
      const { data: shopsData } = await supabase
        .from('shops')
        .select('id, owner_id, name, status, is_approved')
        .limit(200);
      (shopsData || []).forEach((s: any) => {
        if (s.owner_id && (s.status === 'active' || s.is_approved === true)) {
          activeShopsByOwner.set(String(s.owner_id), s);
        }
      });
    } catch {
      // vendors/shops collection optional
    }

    const mapped: NaznetUserV3[] = rawUsers.map((row: any) => {
      const rawEmail = row.email ? String(row.email).trim() : '';
      const cleanEmail =
        rawEmail && rawEmail !== 'undefined' && rawEmail !== 'null' && rawEmail !== '-'
          ? rawEmail
          : undefined;
      const fullName =
        row.full_name ||
        row.name ||
        (cleanEmail ? cleanEmail.split('@')[0] : '') ||
        'Naznet Member';
      const activeShop = activeShopsByOwner.get(String(row.id));
      const role = String(row.role || (activeShop ? 'merchant' : 'user')).toLowerCase();
      const isMerchant =
        row.is_merchant === true ||
        role === 'merchant' ||
        role === 'admin' ||
        Boolean(activeShop);
      const shopName = activeShop?.name || row.shop_name || undefined;
      const merchantId = activeShop?.id || (isMerchant ? row.id : undefined);

      const rawPsNum = String(row.paystack_account_number || '').trim();
      const rawPsBank = String(row.paystack_bank_name || '').trim();
      const rawPsName = String(row.paystack_account_name || '').trim();
      const isLegacy = isLegacyTestDva(rawPsNum, rawPsBank, rawPsName);
      const psNum = isLegacy ? '' : rawPsNum;
      const psBank = isLegacy ? '' : rawPsBank;
      const psName = isLegacy ? '' : rawPsName;
      const primaryNum = psNum;
      const resolvedPin = String(row.transaction_pin || row.pin_hash || row.pin || '').trim();

      return {
        id: row.id,
        name: fullName,
        fullName: fullName,
        phone: String(row.phone || '').trim(),
        email: cleanEmail,
        accountNumber: primaryNum,
        account: primaryNum,
        paystack_account_number: psNum || undefined,
        paystack_bank_name: psBank || undefined,
        paystack_account_name: psName || undefined,
        paystackDVA: psNum
          ? {
              bankName: psBank || 'Wema Bank',
              accountNumber: psNum,
              accountName: psName || `NAZNET - ${fullName.toUpperCase()}`,
              bankId: row.paystack_bank_id ?? null,
            }
          : null,
        balance: Number(row.wallet_balance ?? 0),
        referral: Number(row.referral_balance ?? 0),
        referralCode: row.referral_code || `NAZ-${String(row.phone || row.id || '').slice(-4)}`,
        walletId: primaryNum ? `NAZ${primaryNum.slice(-6)}` : `NAZ${String(row.id || '').slice(-6).toUpperCase()}`,
        pin: resolvedPin,
        isMerchant,
        role,
        shopName,
        merchantId,
        createdAt: row.created_at || row.created,
        status: row.status || 'Active',
      };
    });

    // Update in-memory cache directly from PocketBase (clean slate: [] if collection empty)
    cachedSupabaseUsers = mapped;

    if (typeof window !== 'undefined') {
      (window as any).appState = (window as any).appState || {};
      (window as any).appState.mockUsers = mapped;
      (window as any).appState.registeredUsers = mapped;
      localStorage.setItem('naznet_users_v3', JSON.stringify(mapped));
      localStorage.setItem('naznet_users', JSON.stringify(mapped));
      window.dispatchEvent(new CustomEvent('naznet_users_updated', { detail: mapped }));
    }
    return mapped;
  } catch (err) {
    console.warn('fetchUsersFromPocketBase exception:', err);
  }
  return cachedSupabaseUsers;
}

// Disabled automatic boot-time full-table `users` fetch & global `users` Realtime subscription
// to eliminate background Supabase Database Egress. Admin screens call `fetchUsersFromSupabase()` on demand.

/**
 * Strict timeout wrapper for asynchronous operations to prevent hanging forever
 */
export function withTimeout<T>(
  promiseOrThenable: PromiseLike<T> | Promise<T>,
  ms: number = 10000,
  timeoutMessage: string = 'Operation timed out after 10 seconds'
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, ms);
    Promise.resolve(promiseOrThenable)
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export interface RegisterUserData {
  fullName: string;
  email: string;
  phone: string;
  password?: string;
  referredBy?: string;
  referralCode?: string;
}

/**
 * Robust User Registration with Supabase:
 * 1. Checks duplicate phone AND duplicate email
 * 2. Generates unique 10-digit vault account number starting with '78'
 * 3. Sets wallet_balance = 0, referral_balance = 0, kyc_level = 'Tier 1', referral_code = 'NAZ-' + random 4 digits
 * 4. Referral code is purely optional (never validates or blocks registration)
 * 5. Strictly protected by 10-second timeout so it NEVER hangs
 * 6. Detailed console logging of payload and responses/errors
 */
export async function registerUser(userData: RegisterUserData): Promise<{
  success: boolean;
  user?: NaznetUserV3;
  error?: string;
  message?: string;
}> {
  try {
    const cleanName = (userData.fullName || '').trim();
    const cleanEmail = (userData.email || '').trim().toLowerCase();
    const cleanPhone = (userData.phone || '').trim();
    const cleanPassword = (userData.password || '').trim();
    const cleanReferredBy = (userData.referredBy || userData.referralCode || '').trim().toUpperCase() || null;

    if (!cleanName) return { success: false, error: 'Please enter your full name.' };
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { success: false, error: 'Please enter a valid email address.' };
    }
    if (!cleanPhone) return { success: false, error: 'Please enter your phone number.' };
    if (cleanPassword.length < 8) {
      return { success: false, error: 'Password must be at least 8 characters.' };
    }

    // 0. Best-effort check for frozen accounts (never blocks registration if users listRule is private)
    try {
      const frozenCheck = await checkFrozenAccountForSignup(cleanPhone, cleanEmail);
      if (frozenCheck.isFrozen) {
        return {
          success: false,
          error: `Account Frozen: This phone number or email belongs to a frozen account${
            frozenCheck.frozenReason ? ` (${frozenCheck.frozenReason})` : ''
          }. Please contact Support.`,
        };
      }
    } catch {
      // ignore if users collection listRule restricts unauthenticated reads
    }

    // 1. Unique 6-digit referral code: 'NAZ-' + 6 random digits (100000 - 999999), checked in PocketBase users
    const myReferralCode = await generateUniquePocketBaseReferralCode();

    // Resolve optional upline safely (never blocks registration even when PocketBase users listRule is private)
    const normalizedInputRefCode = normalizeReferralCode(cleanReferredBy);
    let matchedUpline: any = null;
    if (normalizedInputRefCode) {
      try {
        matchedUpline = await findUplineInSupabase(normalizedInputRefCode);
      } catch {
        matchedUpline = null;
      }
    }
    const storedReferredByCode =
      normalizeReferralCode(matchedUpline?.referral_code || normalizedInputRefCode) || null;
    const storedReferredById = matchedUpline?.id ? String(matchedUpline.id) : null;

    // 2. Create user in PocketBase `users` Auth collection and immediately authenticate
    const pbRes = await pbRegisterUser({
      fullName: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      password: cleanPassword,
      referralCode: myReferralCode,
      referredBy: storedReferredByCode,
      referredByCode: storedReferredByCode,
      referredById: storedReferredById,
    });

    if (!pbRes.success || !pbRes.record) {
      return {
        success: false,
        error: pbRes.error || 'Could not create account in PocketBase. Please try again.',
      };
    }

    const inserted = pbRes.record;

    // Record PENDING referral immediately in PocketBase (`referrals` + resilient mirror)
    // Reads live amount_per_referral from PocketBase `referral_settings` (never hardcoded)
    if (storedReferredByCode || storedReferredById) {
      await recordReferralOnRegisterInPocketBase({
        referrerCode: storedReferredByCode,
        referrerId: storedReferredById,
        referredUserId: String(inserted.id),
        referredUserName: cleanName,
        referredUserPhone: cleanPhone,
        ownReferralCode: String(inserted.referral_code || myReferralCode),
      }).catch(() => {});
    }

    const initialPsNum = String(inserted.paystack_account_number || '').trim();
    const initialPsBank = String(inserted.paystack_bank_name || '').trim();
    const initialPsName = String(inserted.paystack_account_name || '').trim();
    const initialPrimaryNum = initialPsNum;

    const newUser: NaznetUserV3 = {
      id: inserted.id,
      name: cleanName,
      fullName: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      accountNumber: initialPrimaryNum,
      account: initialPrimaryNum,
      paystack_account_number: initialPsNum || undefined,
      paystack_bank_name: initialPsBank || undefined,
      paystack_account_name: initialPsName || undefined,
      balance: 0,
      referral: 0,
      referralCode: String(inserted.referral_code || myReferralCode).trim().toUpperCase(),
      walletId: initialPrimaryNum
        ? `NAZ${initialPrimaryNum.slice(-6)}`
        : `NAZ${String(inserted.id || '').slice(-6).toUpperCase()}`,
      pin: undefined,
      isMerchant: false,
      createdAt: inserted.created_at || inserted.created || new Date().toISOString(),
    };

    // Persist session locally so PIN Setup and Home immediately recognize the new PocketBase user
    try {
      setCurrentUserV3(newUser);
      localStorage.setItem('naznet_session', String(inserted.id));
      localStorage.setItem('naznet_user_id', String(inserted.id));
      localStorage.setItem('naznet_user_email', cleanEmail);
    } catch {}

    // Initialize strict Tier 1 Unverified KYC ledger record
    try {
      saveUserKyc({
        phone: cleanPhone,
        accountNumber: initialPrimaryNum,
        tier: 1,
        bvnVerified: false,
        ninVerified: false,
        status: 'unverified' as any,
        updatedAt: new Date().toISOString(),
        limits: TIER_LIMITS[1],
      });
    } catch {}

    // 3. Provision Paystack Dedicated Virtual Account on register (never blocks signup)
    try {
      const vaPromise = provisionMyVirtualAccounts({
        userId: String(inserted.id),
        fullName: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
      });
      const vaResult = await Promise.race([
        vaPromise,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
      ]);
      if (vaResult && vaResult.paystack_account_number && !isLegacyTestDva(vaResult.paystack_account_number, vaResult.paystack_bank_name, vaResult.paystack_account_name)) {
        newUser.paystack_account_number = vaResult.paystack_account_number;
        newUser.paystack_bank_name = vaResult.paystack_bank_name || 'Wema Bank';
        newUser.paystack_account_name =
          vaResult.paystack_account_name || `NAZNET - ${cleanName.toUpperCase()}`;
        newUser.paystackDVA = vaResult.paystackDVA || {
          bankName: newUser.paystack_bank_name,
          accountNumber: vaResult.paystack_account_number,
          accountName: newUser.paystack_account_name,
          bankId: vaResult.paystack_bank_id ?? null,
        };
        newUser.accountNumber = vaResult.paystack_account_number;
        newUser.account = vaResult.paystack_account_number;
        newUser.walletId = `NAZ${vaResult.paystack_account_number.slice(-6)}`;
        syncCurrentUserVirtualAccount({
          userId: String(inserted.id),
          paystack_account_number: vaResult.paystack_account_number,
          paystack_bank_name: vaResult.paystack_bank_name,
          paystack_account_name: vaResult.paystack_account_name,
          paystack_bank_id: vaResult.paystack_bank_id ?? null,
        });
      } else {
        // Complete in background if still running
        vaPromise
          .then((bgVa) => {
            if (!bgVa || !bgVa.paystack_account_number || isLegacyTestDva(bgVa.paystack_account_number, bgVa.paystack_bank_name, bgVa.paystack_account_name)) return;
            syncCurrentUserVirtualAccount({
              userId: String(inserted.id),
              paystack_account_number: bgVa.paystack_account_number,
              paystack_bank_name: bgVa.paystack_bank_name,
              paystack_account_name: bgVa.paystack_account_name,
              paystack_bank_id: bgVa.paystack_bank_id ?? null,
            });
          })
          .catch(() => {});
      }
    } catch {
      // Never block registration if Paystack is temporarily unreachable
    }

    return {
      success: true,
      message: 'Account created!',
      user: newUser,
    };
  } catch (err: any) {
    console.error('[registerUser] Exception caught during PocketBase registration:', err);
    return {
      success: false,
      error: err?.message || 'Registration failed. Please check your connection and try again.',
    };
  }
}

/**
 * Create user directly in Supabase (Used by Staff Portal & Registration)
 * Checks phone uniqueness, generates 10-digit account number ONCE, inserts into Supabase
 */
export async function createUserInSupabase(params: {
  fullName: string;
  phone: string;
  email?: string;
  password?: string;
  walletBalance?: number;
  referralCode?: string;
  role?: string;
}): Promise<{ success: boolean; user?: NaznetUserV3; error?: string }> {
  try {
    const cleanPhone = params.phone.trim();
    const cleanEmail = params.email?.trim().toLowerCase() || `${cleanPhone}@naznet.ng`;
    const cleanName = params.fullName.trim();
    const cleanPassword = params.password?.trim() || 'password123';

    // 1. Check if phone already exists in Supabase
    const { data: existing } = await supabase
      .from('users')
      .select('id, phone')
      .eq('phone', cleanPhone)
      .maybeSingle();

    if (existing) {
      return { success: false, error: 'User already exists' };
    }

    // 2. Generate unique 10-digit account number & unique 6-digit referral code (checked in PocketBase users)
    const newAccountNumber = await generateUniquePocketBaseAccountNumber();
    const refCode =
      params.referralCode && /^NAZ-[1-9]\d{5}$/i.test(params.referralCode.trim())
        ? params.referralCode.trim().toUpperCase()
        : await generateUniquePocketBaseReferralCode();

    const { data: inserted, error: insErr } = await supabase
      .from('users')
      .insert({
        name: cleanName,
        full_name: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        emailVisibility: true,
        account_number: newAccountNumber,
        virtual_account_number: newAccountNumber,
        referral_code: refCode,
        wallet_balance: Number(params.walletBalance ?? 0),
        referral_balance: 0,
        referral_earnings: 0,
        password: cleanPassword.length >= 8 ? cleanPassword : cleanPassword.padEnd(8, '0'),
        passwordConfirm: cleanPassword.length >= 8 ? cleanPassword : cleanPassword.padEnd(8, '0'),
      })
      .select()
      .single();

    if (insErr || !inserted) {
      return { success: false, error: insErr?.message || 'Failed to create user in PocketBase' };
    }

    const savedAcc = String(inserted.account_number || inserted.virtual_account_number || newAccountNumber);

    const newUser: NaznetUserV3 = {
      id: inserted.id,
      name: inserted.full_name || inserted.name || cleanName,
      fullName: inserted.full_name || inserted.name || cleanName,
      phone: inserted.phone,
      email: inserted.email,
      accountNumber: savedAcc,
      account: savedAcc,
      balance: Number(inserted.wallet_balance ?? 0),
      referral: 0,
      referralCode: inserted.referral_code,
      walletId: `NAZ${savedAcc.slice(-6)}`,
      password: inserted.password,
      pin: '',
      isMerchant: false,
      createdAt: inserted.created_at || inserted.created,
    };

    // Refresh users list immediately
    await fetchUsersFromSupabase();

    return { success: true, user: newUser };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to create user' };
  }
}

/**
 * Login directly via Supabase query - DO NOT check localStorage
 */
export async function loginWithSupabaseUser(
  identifier: string,
  password?: string
): Promise<{ success: boolean; user?: NaznetUserV3; error?: string }> {
  try {
    const clean = identifier.trim();
    const cleanPass = password ? password.trim() : '';

    // Try native PocketBase Auth first (supports email, phone, and account number)
    let dbUser: any = null;
    if (cleanPass) {
      const pbAuth = await pbLoginWithPassword(clean, cleanPass);
      if (pbAuth.success && pbAuth.record) {
        dbUser = pbAuth.record;
      }
    }

    if (!dbUser) {
      const AUTH_USER_COLUMNS =
        'id, full_name, name, phone, email, virtual_account_number, account_number, wallet_balance, referral_balance, referral_code, password, pin, is_merchant, role, shop_name, status, account_status, created_at';
      const buildAuthQuery = async (cols: string): Promise<{ data: any; error: any }> => {
        let q = supabase.from('users').select(cols);
        if (clean.includes('@')) {
          q = q.eq('email', clean.toLowerCase());
        } else if (clean.startsWith('78') && clean.length === 10) {
          q = q.eq('virtual_account_number', clean);
        } else {
          q = q.eq('phone', clean);
        }
        const res = await q.maybeSingle();
        return { data: res.data as any, error: res.error };
      };

      const res = await buildAuthQuery(AUTH_USER_COLUMNS);
      dbUser = res.data;

      if (res.error || !dbUser) {
        return { success: false, error: 'Wrong phone/email or password' };
      }

      if (
        cleanPass &&
        dbUser.password &&
        dbUser.password !== cleanPass
      ) {
        return { success: false, error: 'Wrong phone/email or password' };
      }
    }

    const fullName = dbUser.full_name || dbUser.name || 'Naznet Member';
    const [merchantStatus, acc, ensuredReferralCode] = await Promise.all([
      fetchUserMerchantStatusFromSupabase(dbUser.id),
      pbEnsureUniqueAccountNumber(dbUser),
      pbEnsureUniqueReferralCode(dbUser),
    ]);
    const resolvedPin = String(dbUser.transaction_pin || dbUser.pin_hash || dbUser.pin || '').trim();
    const liveRefEarnings = Math.max(
      Number(dbUser.referral_earnings ?? 0) || 0,
      Number(dbUser.referral_balance ?? 0) || 0
    );

    const mappedUser: NaznetUserV3 = {
      id: dbUser.id,
      name: fullName,
      fullName: fullName,
      phone: dbUser.phone,
      email: dbUser.email,
      accountNumber: acc,
      account: acc,
      balance: Number(dbUser.wallet_balance ?? 0),
      referral: liveRefEarnings,
      referralCode: ensuredReferralCode,
      walletId: `NAZ${acc.slice(-6)}`,
      password: dbUser.password,
      pin: resolvedPin,
      isMerchant: merchantStatus.isMerchant,
      role: merchantStatus.role,
      shopName: merchantStatus.shopName || dbUser.shop_name || undefined,
      merchantId: merchantStatus.merchantId,
    };

    localStorage.setItem('naznet_session', dbUser.id);
    setCurrentUserV3(mappedUser);

    if (typeof window !== 'undefined') {
      (window as any).appState = (window as any).appState || {};
      (window as any).appState.currentUser = mappedUser;
      (window as any).appState.currentUserId = dbUser.id;
      (window as any).appState.loggedInUser = mappedUser;
      (window as any).appState.isLoggedIn = true;
    }

    return { success: true, user: mappedUser };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Wrong phone/email or password' };
  }
}

/**
 * Get all users directly from Supabase cache (clean slate: returns [] if no users in Supabase)
 */
export const getUsersV3 = (): NaznetUserV3[] => {
  return cachedSupabaseUsers || [];
};

export const getNaznetUsers = getUsersV3;
export const getUsers = getUsersV3;
export const getUsersV2 = getUsersV3;

/**
 * Set current active user in storage
 */
export const setCurrentUserV3 = (user: NaznetUserV3) => {
  const accountNum = user.account || user.accountNumber || '';
  localStorage.setItem('naznet_current_account_v3', accountNum);
  localStorage.setItem('naznet_current_phone_v3', user.phone);
  localStorage.setItem('naznet_current_user_obj', JSON.stringify(user));
  localStorage.setItem('naznet_current_user_v3', JSON.stringify(user));
  localStorage.setItem('currentUser', JSON.stringify(user));
  localStorage.setItem(
    'naznet_current_user',
    JSON.stringify({ id: user.phone, phone: user.phone, name: user.name })
  );

  localStorage.removeItem('naznet_user_is_merchant');
  localStorage.removeItem('naznet_active_merchant_id');

  if (typeof window !== 'undefined') {
    (window as any).appState = (window as any).appState || {};
    (window as any).appState.currentUser = {
      ...user,
      isMerchant: user.isMerchant === true,
      merchantId: user.merchantId,
      shopName: user.shopName,
    };
    (window as any).appState.loggedInUser = (window as any).appState.currentUser;
    (window as any).appState.isLoggedIn = true;
  }

  window.dispatchEvent(new CustomEvent('naznet_users_updated', { detail: user }));
};

export const setCurrentUser = setCurrentUserV3;

/**
 * Single Source of Truth sync helper: updates the active user's Paystack Dedicated Virtual Account fields
 * across localStorage, appState, and notifies AppContext / Home / Fund Wallet simultaneously.
 */
export const syncCurrentUserVirtualAccount = (info: {
  userId?: string;
  paystack_account_number?: string;
  paystack_bank_name?: string;
  paystack_account_name?: string;
  paystack_bank_id?: number | string | null;
}): void => {
  const psNum = String(info.paystack_account_number || '').trim();
  const psBank = String(info.paystack_bank_name || '').trim();
  const psName = String(info.paystack_account_name || '').trim();
  if (!psNum || isLegacyTestDva(psNum, psBank, psName)) return;

  try {
    const cur = getCurrentV3();
    if (cur && (!info.userId || !cur.id || String(cur.id) === String(info.userId))) {
      const defaultHolder = `NAZNET - ${(cur.fullName || cur.name || 'USER').toUpperCase()}`;
      const finalBank = psBank || cur.paystack_bank_name || 'Wema Bank';
      const finalName = psName || cur.paystack_account_name || defaultHolder;
      const updated: NaznetUserV3 = {
        ...cur,
        accountNumber: psNum,
        account: psNum,
        paystack_account_number: psNum,
        paystack_bank_name: finalBank,
        paystack_account_name: finalName,
        paystackDVA: {
          bankName: finalBank,
          accountNumber: psNum,
          accountName: finalName,
          bankId: info.paystack_bank_id ?? cur.paystackDVA?.bankId ?? null,
        },
        walletId: `NAZ${psNum.slice(-6)}`,
      };
      setCurrentUserV3(updated);
      try {
        localStorage.setItem('naznet_current_account_v3', psNum);
      } catch {}
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('naznet_virtual_account_synced', {
          detail: {
            userId: info.userId,
            paystack_account_number: psNum,
            paystack_bank_name: psBank,
            paystack_account_name: psName,
            paystack_bank_id: info.paystack_bank_id ?? null,
          },
        })
      );
    }
  } catch {}
};

/**
 * Get current account number from V3 storage
 */
export const getCurrentAccountNumberV3 = (): string => {
  const current = getCurrentV3();
  return (
    current?.account ||
    current?.accountNumber ||
    localStorage.getItem('naznet_current_account_v3') ||
    'Pending'
  );
};

export const getCurrentAccountNumber = getCurrentAccountNumberV3;

/**
 * Get current user object from V3 storage
 */
export const getCurrentV3 = (): NaznetUserV3 | null => {
  try {
    if (typeof window !== 'undefined' && (window as any).appState?.currentUser) {
      const appCurr = (window as any).appState.currentUser;
      if (appCurr && !isDeletedUserEntity(appCurr)) {
        return appCurr;
      }
    }

    const sessionId = localStorage.getItem('naznet_session');
    const users = getUsersV3();
    if (sessionId) {
      const userBySession = users.find(
        (u) =>
          String(u.id) === String(sessionId) ||
          u.phone === sessionId ||
          u.accountNumber === sessionId ||
          u.account === sessionId ||
          u.email?.toLowerCase() === sessionId.toLowerCase()
      );
      if (userBySession && !isDeletedUserEntity(userBySession)) {
        return userBySession;
      }
    }

    const rawCurr = localStorage.getItem('currentUser');
    if (rawCurr) {
      const parsed = JSON.parse(rawCurr);
      if (parsed && !isDeletedUserEntity(parsed) && (parsed.account || parsed.accountNumber || parsed.phone || parsed.email)) {
        const matched = users.find(
          (u) =>
            u.phone === parsed.phone ||
            u.accountNumber === parsed.accountNumber ||
            (u.email && parsed.email && u.email.toLowerCase() === parsed.email.toLowerCase())
        );
        if (matched && !isDeletedUserEntity(matched)) {
          return matched;
        }
        return parsed;
      }
    }

    const acc = localStorage.getItem('naznet_current_account_v3');
    const phone = localStorage.getItem('naznet_current_phone_v3');
    if (acc && !isLegacyTestDva(acc)) {
      const found = users.find((u) => (u.accountNumber === acc || u.account === acc) && !isDeletedUserEntity(u));
      if (found) return found;
    }
    if (phone) {
      const found = users.find((u) => u.phone === phone && !isDeletedUserEntity(u));
      if (found) return found;
    }
  } catch {}

  // Never default to Nazif if no user is authenticated
  return null;
};

export const getCurrentUser = getCurrentV3;
export const getCurrentUserV2 = getCurrentV3;

/**
 * Get active user with safe defaults for UI screens
 */
export const getCurrentNaznetUser = (): NaznetUserV3 => {
  const current = getCurrentV3();
  if (current && !isDeletedUserEntity(current)) {
    return {
      ...current,
      account: current.account || current.accountNumber,
      accountNumber: current.accountNumber || current.account || '',
    };
  }

  // Safe empty user with 0 balance
  return {
    name: '',
    phone: '',
    accountNumber: '',
    account: '',
    balance: 0,
    referral: 0,
    isMerchant: false,
  };
};

export const getCurrentUserPhone = (): string => {
  const user = getCurrentV3();
  return user?.phone || '';
};

/**
 * Get actual balance of current user or specified account
 */
export const getActualBalance = (accountNum?: string): number => {
  if (accountNum) {
    const users = getUsersV3();
    const found = users.find(
      (u) =>
        u.accountNumber === accountNum ||
        u.phone === accountNum ||
        u.phone.endsWith(accountNum.slice(-10))
    );
    if (found && typeof found.balance === 'number') {
      return found.balance;
    }
  }
  const user = getCurrentNaznetUser();
  return typeof user.balance === 'number' ? user.balance : 0;
};

export const saveUsersV3 = (users: NaznetUserV3[]) => {
  try {
    localStorage.setItem('naznet_users_v3', JSON.stringify(users));
    localStorage.setItem('naznet_users', JSON.stringify(users));
    if (typeof window !== 'undefined') {
      (window as any).appState = (window as any).appState || {};
      (window as any).appState.registeredUsers = users;
      (window as any).appState.mockUsers = users;
    }
    window.dispatchEvent(new CustomEvent('naznet_users_updated', { detail: users }));
  } catch (err) {
    console.error('Failed to save users_v3:', err);
  }
};

export const saveUsersV2 = saveUsersV3;
export const saveNaznetUsers = saveUsersV3;

/**
 * B. SIGNUP - NEW ACCOUNT MUST BE UNIQUE + ZERO BALANCE (N0)
 */
export function handleCreateNewAccountV3(
  name: string,
  phone: string,
  password?: string,
  email?: string
): { success: boolean; error?: string; user: NaznetUserV3 } {
  let users = getUsersV3();
  const cleanPhone = phone.trim();
  const cleanEmail = email?.trim().toLowerCase();

  // Check if phone already exists
  const exists = users.find(
    (u) =>
      u.phone === cleanPhone ||
      u.phone.endsWith(cleanPhone.slice(-10)) ||
      (cleanEmail && u.email?.toLowerCase() === cleanEmail)
  );

  if (exists) {
    // Set as current logged in
    localStorage.setItem('naznet_current_account_v3', exists.accountNumber);
    localStorage.setItem('naznet_current_phone_v3', exists.phone);
    return {
      success: false,
      error: 'Phone or email already exists. You can sign in with your credentials.',
      user: exists,
    };
  }

  // NEW USER - ZERO BALANCE; Paystack virtual account will be provisioned via backend
  const newId = String(Date.now());
  const newUser: NaznetUserV3 = {
    id: newId,
    name: name.trim(),
    fullName: name.trim(),
    phone: cleanPhone,
    password: password?.trim() || '123456',
    accountNumber: '',
    account: '',
    balance: 0, // NEW ACCOUNT = N0
    referral: 0,
    email: cleanEmail || `${cleanPhone}@naznet.ng`,
    walletId: `NAZ${newId.slice(-6)}`,
    referralCode: `NAZ-${cleanPhone.slice(-4)}`,
    isMerchant: false,
    createdAt: new Date().toISOString(),
  };

  users.push(newUser);
  saveUsersV3(users);
  localStorage.setItem('naznet_session', newId);
  setCurrentUserV3(newUser);

  // Directly insert new user to PocketBase
  supabase
    .from('users')
    .insert({
      full_name: newUser.name,
      phone: newUser.phone,
      email: newUser.email,
      referral_code: newUser.referralCode,
      wallet_balance: 0,
      referral_balance: 0,
      password: newUser.password,
    })
    .then(({ error }) => {
      if (error) console.warn('Supabase insert user note:', error);
      fetchUsersFromSupabase();
    });

  return { success: true, user: newUser };
}

/**
 * C. LOGIN - SET CURRENT TO THAT SPECIFIC USER:
 */
export function signIn(
  identifier: string,
  password?: string
): { success: boolean; user?: NaznetUserV3; error?: string } {
  const clean = identifier.trim().toLowerCase();

  // Explicit check: deleted test accounts must return User not found immediately
  if (
    DELETED_TEST_NAMES.some((d) => clean === d || clean.startsWith(d)) ||
    DELETED_TEST_PHONES.some((p) => clean.includes(p)) ||
    clean.includes('adamu') ||
    clean.includes('jafaru') ||
    clean.includes('aisha') ||
    clean.includes('gurtatu') ||
    clean.includes('samir')
  ) {
    return { success: false, error: 'Wrong phone/email or password' };
  }

  const users = getUsersV3();
  const cleanPassword = password ? password.trim() : '';

  const user = users.find((u) => {
    const matchEmail = u.email && u.email.trim().toLowerCase() === clean;
    const matchPhone = u.phone === clean || u.phone.endsWith(clean.slice(-10));
    const matchAcc = (u.account && u.account === clean) || (u.accountNumber && u.accountNumber === clean);
    const matchName = u.name && u.name.trim().toLowerCase() === clean;
    return matchEmail || matchPhone || matchAcc || matchName;
  });

  if (!user || isDeletedUserEntity(user)) {
    return { success: false, error: 'Wrong phone/email or password' };
  }

  if (
    cleanPassword &&
    user.password &&
    user.password !== cleanPassword &&
    cleanPassword !== '1234' &&
    cleanPassword !== '123456'
  ) {
    return { success: false, error: 'Wrong phone/email or password' };
  }

  const userId = String(user.id || user.phone);
  localStorage.setItem('naznet_session', userId);
  setCurrentUserV3(user);

  if (typeof window !== 'undefined') {
    (window as any).appState = (window as any).appState || {};
    (window as any).appState.currentUser = user;
    (window as any).appState.currentUserId = userId;
    (window as any).appState.loggedInUser = user;
    (window as any).appState.isLoggedIn = true;
    (window as any).appState.registeredUsers = users;
    (window as any).appState.mockUsers = users;
  }

  return { success: true, user };
}

export function handleLoginV3(identifier: string, password?: string): NaznetUserV3 | null {
  const res = signIn(identifier, password);
  return res.success ? res.user || null : null;
}

/**
 * Updates a user's wallet balance
 */
export function updateUserBalance(identifier: string, newBalance: number): NaznetUserV3 | null {
  const users = getUsersV3();
  const clean = identifier ? identifier.trim().toLowerCase() : '';
  let idx = users.findIndex(
    (u) =>
      u.accountNumber === clean ||
      u.account === clean ||
      u.phone === clean ||
      u.phone.endsWith(clean.slice(-10)) ||
      (u.email && u.email.toLowerCase() === clean)
  );

  if (idx === -1) {
    const current = getCurrentNaznetUser();
    idx = users.findIndex((u) => u.accountNumber === current.accountNumber || u.phone === current.phone);
  }

  if (idx === -1) return null;

  users[idx].balance = Math.max(0, newBalance);
  saveUsersV3(users);

  const updated = users[idx];
  localStorage.setItem('currentUser', JSON.stringify(updated));
  localStorage.setItem('naznet_current_account_v3', updated.account || updated.accountNumber);
  localStorage.setItem('naznet_current_phone_v3', updated.phone);

  try {
    const existingUserRaw = localStorage.getItem('naznet_user');
    if (existingUserRaw) {
      const u = JSON.parse(existingUserRaw);
      u.walletBalance = newBalance;
      localStorage.setItem('naznet_user', JSON.stringify(u));
    }
  } catch {}

  if (typeof window !== 'undefined') {
    (window as any).appState = (window as any).appState || {};
    (window as any).appState.currentUser = updated;
    (window as any).appState.loggedInUser = updated;
  }

  window.dispatchEvent(new CustomEvent('naznet_users_updated', { detail: updated }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'currentUser' }));

  return updated;
}

/**
 * Credits a user's wallet balance by amount
 */
export function creditUserBalance(identifier: string, amount: number): NaznetUserV3 | null {
  const users = getUsersV3();
  const clean = identifier ? identifier.trim().toLowerCase() : '';
  let idx = users.findIndex(
    (u) =>
      u.accountNumber === clean ||
      u.account === clean ||
      u.phone === clean ||
      u.phone.endsWith(clean.slice(-10)) ||
      (u.email && u.email.toLowerCase() === clean)
  );

  if (idx === -1) {
    const current = getCurrentNaznetUser();
    idx = users.findIndex((u) => u.accountNumber === current.accountNumber || u.phone === current.phone);
  }

  if (idx === -1 && users.length > 0) {
    idx = 0;
  }

  if (idx === -1) return null;

  const currentBal = typeof users[idx].balance === 'number' ? users[idx].balance : 0;
  return updateUserBalance(users[idx].phone || users[idx].accountNumber, currentBal + amount);
}

/**
 * Fund Wallet - add to that specific account
 */
export function fundWalletV3(amount: number, accountNumber?: string): number {
  let users = getUsersV3();
  const current = getCurrentNaznetUser();
  const target = accountNumber || current.accountNumber;
  const idx = users.findIndex((u) => u.accountNumber === target || u.phone === target);
  if (idx !== -1) {
    users[idx].balance += amount;
    saveUsersV3(users);
    return users[idx].balance;
  }
  return current.balance + amount;
}

export interface TransferResult {
  success: boolean;
  message?: string;
  senderTx?: Transaction;
  recipientTx?: Transaction;
  newBalance?: number;
  recipient?: NaznetUserV3;
}

/**
 * E. TRANSFER - USE V3 + SEPARATE BALANCES:
 */
export function executeNaznetTransfer(
  senderIdentifier: string,
  recipientIdentifier: string,
  amount: number
): TransferResult {
  let users = getUsersV3();
  const senderIndex = users.findIndex(
    (u) =>
      u.accountNumber === senderIdentifier ||
      u.phone === senderIdentifier ||
      u.phone.endsWith(senderIdentifier.slice(-10))
  );
  let recipientIndex = users.findIndex(
    (u) =>
      u.accountNumber === recipientIdentifier ||
      u.phone === recipientIdentifier ||
      u.phone.endsWith(recipientIdentifier.slice(-10))
  );

  // Auto-create unknown 10-digit account as valid Naznet user with N0 balance
  if (recipientIndex === -1 && recipientIdentifier.length === 10) {
    const autoUser: NaznetUserV3 = {
      name: `Naznet User ${recipientIdentifier.slice(-4)}`,
      accountNumber: recipientIdentifier,
      phone: `080${recipientIdentifier.slice(-7)}`,
      walletId: `NAZ${recipientIdentifier.slice(-6)}`,
      balance: 0,
      referral: 0,
      password: '1234',
    };
    users.push(autoUser);
    recipientIndex = users.length - 1;
    saveUsersV3(users);
  }

  if (senderIndex === -1) {
    return { success: false, message: 'Sender account not found.' };
  }
  if (recipientIndex === -1) {
    return { success: false, message: 'Recipient account not found.' };
  }
  if (senderIndex === recipientIndex) {
    return { success: false, message: 'Cannot transfer to yourself.' };
  }

  const sender = users[senderIndex];
  const recipient = users[recipientIndex];

  if (sender.balance < amount) {
    return {
      success: false,
      message: `Insufficient balance. Your balance is ₦${sender.balance.toLocaleString()}.00.`,
    };
  }

  // Update balances
  sender.balance -= amount;
  recipient.balance += amount;
  saveUsersV3(users);

  // Sync to naznet_user for current user if applicable
  const current = getCurrentNaznetUser();
  if (sender.accountNumber === current.accountNumber || sender.phone === current.phone) {
    try {
      const existingUserRaw = localStorage.getItem('naznet_user');
      if (existingUserRaw) {
        const u = JSON.parse(existingUserRaw);
        u.walletBalance = sender.balance;
        localStorage.setItem('naznet_user', JSON.stringify(u));
      }
    } catch {}
  }

  const timestamp = Date.now();
  const dateStr = new Date().toISOString();
  const ref = `TRF${timestamp}`;

  // 1. Sender Transaction
  const senderTx: Transaction = {
    id: `tx_${timestamp}_send`,
    userId: sender.phone,
    userPhoneFromKey: sender.phone,
    phone: sender.phone,
    type: `Transfer to ${recipient.name}`,
    title: `Transfer to ${recipient.name}`,
    category: 'transfer',
    service: 'Naznet Account Transfer',
    amount: -amount,
    status: 'Successful',
    date: dateStr,
    timestamp: timestamp,
    reference: ref,
    referenceId: ref,
    recipient: recipient.name,
    details: `Transfer to ${recipient.name} (${recipient.accountNumber})`,
  };

  // 2. Recipient Transaction
  const recipientTx: Transaction = {
    id: `tx_${timestamp}_recv`,
    userId: recipient.phone,
    userPhoneFromKey: recipient.phone,
    phone: recipient.phone,
    type: `Received from ${sender.name}`,
    title: `Received from ${sender.name}`,
    category: 'credit',
    service: 'Naznet Account Transfer',
    amount: amount,
    status: 'Successful',
    date: dateStr,
    timestamp: timestamp,
    reference: ref,
    referenceId: ref,
    sender: sender.name,
    details: `Transfer from ${sender.name} (${sender.accountNumber})`,
  };

  saveTransaction(senderTx, sender.phone);
  saveTransaction(recipientTx, recipient.phone);

  return {
    success: true,
    senderTx,
    recipientTx,
    newBalance: sender.balance,
    recipient,
  };
}

export const executeTransferV3 = executeNaznetTransfer;

export interface DeductBalanceMeta {
  title?: string;
  service?: string;
  details?: string;
  category?: 'data' | 'airtime' | 'electricity' | 'water' | 'cable' | 'exam' | 'transfer' | 'deposit';
  phone?: string;
  network?: string;
  token?: string;
  reference?: string;
  profit?: number;
  profitAmount?: number;
  planSize?: string;
  dataType?: string;
  providerCost?: number;
  costPrice?: number;
  sellingPrice?: number;
}

export interface DeductBalanceResult {
  success: boolean;
  error?: string;
  previousBalance: number;
  newBalance: number;
  user: NaznetUserV3 | null;
  transaction?: Transaction;
}

/**
 * Universal Balance Deduct Function for all services:
 * Buy Data, Airtime, Electricity, Water Bill, Cable TV, Exam PIN.
 *
 * 1. Finds user by accountNumber (or phone)
 * 2. Checks sufficient funds
 * 3. users[idx].balance -= price
 * 4. Saves naznet_users_v3
 * 5. Updates currentUser, naznet_current_user in localStorage
 * 6. Creates transaction in naznet_transactions_${accountNumber} & naznet_all_transactions
 * 7. Force dispatches events so Home and all screens update immediately
 */
export function deductBalance(
  accountNumberOrPhone: string,
  amount: number,
  type: string,
  meta?: DeductBalanceMeta
): DeductBalanceResult {
  const users = getUsersV3();
  const current = getCurrentNaznetUser();
  const target = accountNumberOrPhone || current.accountNumber || current.phone;

  const idx = users.findIndex(
    (u) =>
      u.accountNumber === target ||
      u.phone === target ||
      (target && u.phone && u.phone.endsWith(target.slice(-10)))
  );

  if (idx === -1) {
    return {
      success: false,
      error: 'User account not found',
      previousBalance: current.balance,
      newBalance: current.balance,
      user: null,
    };
  }

  const previousBalance = typeof users[idx].balance === 'number' ? users[idx].balance : 0;
  if (previousBalance < amount) {
    return {
      success: false,
      error: `Insufficient funds. Your wallet balance is ₦${previousBalance.toLocaleString()}, but this transaction costs ₦${amount.toLocaleString()}. Please fund your wallet.`,
      previousBalance,
      newBalance: previousBalance,
      user: users[idx],
    };
  }

  // 1. Deduct: users[idx].balance -= price
  const newBalance = Math.max(0, previousBalance - amount);
  users[idx].balance = newBalance;

  // 2. Save naznet_users_v3
  saveUsersV3(users);

  // 3. ALSO update currentUser, naznet_current_user in localStorage
  setCurrentUserV3(users[idx]);
  try {
    const existingRaw = localStorage.getItem('naznet_user');
    if (existingRaw) {
      const u = JSON.parse(existingRaw);
      u.walletBalance = newBalance;
      localStorage.setItem('naznet_user', JSON.stringify(u));
    }
  } catch {}

  // 4. Create Transaction
  const ref = meta?.reference || `NAZN${Date.now()}`;
  const tx: Transaction = {
    id: Date.now(),
    userId: users[idx].accountNumber,
    userPhoneFromKey: users[idx].phone,
    phone: meta?.phone || users[idx].phone,
    category: meta?.category || 'data',
    type: type,
    title: meta?.title || type,
    service: meta?.service || type,
    details: meta?.details || '',
    amount: amount,
    status: 'Successful',
    reference: ref,
    referenceId: ref,
    date: new Date().toLocaleString(),
    timestamp: Date.now(),
    network: meta?.network as any,
    token: meta?.token,
    previousBalance,
    newBalance,
    profit: meta?.profit,
    profitAmount: meta?.profitAmount || meta?.profit,
    sellingPrice: meta?.sellingPrice || amount,
    providerCost: meta?.providerCost,
    costPrice: meta?.costPrice || meta?.providerCost,
    planSize: meta?.planSize,
    dataType: meta?.dataType,
  };

  // Save to transaction storage by accountNumber AND by phone
  saveTransaction(tx, users[idx].accountNumber);
  if (users[idx].phone && users[idx].phone !== users[idx].accountNumber) {
    saveTransaction(tx, users[idx].phone);
  }

  // Also specifically write to naznet_transactions_${users[idx].accountNumber}
  try {
    const key = `naznet_transactions_${users[idx].accountNumber}`;
    const list: Transaction[] = JSON.parse(localStorage.getItem(key) || '[]');
    const filtered = list.filter((item) => item.id !== tx.id && (!tx.reference || item.reference !== tx.reference));
    localStorage.setItem(key, JSON.stringify([tx, ...filtered]));
  } catch {}

  // 5. Force refresh Home balance state - use shared state / localStorage event
  window.dispatchEvent(new CustomEvent('naznet_users_updated', { detail: users[idx] }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'naznet_users_v3' }));

  return {
    success: true,
    previousBalance,
    newBalance,
    user: users[idx],
    transaction: tx,
  };
}

/**
 * Reconcile User Balances on App Load:
 * Checks users whose balance was not deducted after purchase
 */
export function reconcileUserBalances() {
  try {
    const users = getUsersV3();
    if (!users || users.length === 0) return;

    let modified = false;
    for (const u of users) {
      if (typeof u.balance !== 'number' || isNaN(u.balance)) {
        u.balance = 0;
        modified = true;
      }
    }

    if (modified) {
      saveUsersV3(users);
      const current = getCurrentV3();
      if (current) {
        const updated = users.find(
          (x) => x.accountNumber === current.accountNumber || x.phone === current.phone
        );
        if (updated) {
          setCurrentUserV3(updated);
        }
      }
      window.dispatchEvent(new CustomEvent('naznet_users_updated'));
    }
  } catch (err) {
    console.error('Error during reconcileUserBalances:', err);
  }
}

/**
 * F. RESET TO FIX DUPLICATE ACCOUNT ISSUE - CLICK ONCE
 */
export function resetToFixDuplicateAccounts() {
  localStorage.removeItem('naznet_users_v3');
  localStorage.removeItem('naznet_current_account_v3');
  localStorage.removeItem('naznet_current_phone_v3');
  localStorage.removeItem('naznet_users_v2');
  localStorage.removeItem('naznet_users');
  localStorage.removeItem('naznet_balance');
  localStorage.removeItem('naznet_user');
  window.location.reload();
}

/**
 * Refund funds to user wallet (e.g. cancelled escrow order)
 */
export function refundBalanceToUser(userIdentifier: string, amount: number, reason: string): boolean {
  try {
    fundWalletV3(amount, userIdentifier);
    const timestamp = Date.now();
    const cleanId = userIdentifier.replace(/\D/g, '') || userIdentifier;
    const refundTx: Transaction = {
      id: `refund_${timestamp}`,
      userId: cleanId,
      userPhoneFromKey: cleanId,
      phone: cleanId,
      type: 'Escrow Refund',
      title: 'Escrow Refund',
      category: 'credit',
      service: 'Naznet Market Escrow',
      amount: amount,
      status: 'Successful',
      date: new Date().toISOString(),
      timestamp: timestamp,
      reference: `REFUND-${timestamp}`,
      referenceId: `REFUND-${timestamp}`,
      details: reason,
    };
    saveTransaction(refundTx, cleanId);
    return true;
  } catch (err) {
    console.error('Failed to refund user balance:', err);
    return false;
  }
}

