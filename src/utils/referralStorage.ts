import { ReferralCommission } from '../types';
import { findUplineInSupabase } from '../lib/referralSettings';

export interface ReferrerUser {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  referralCode: string;
}

export const DEFAULT_REFERRER: ReferrerUser = {
  id: '08160334590',
  fullName: 'Jafaru sani',
  phone: '08160334590',
  email: 'jafaru.sani@naznet.ng',
  referralCode: 'NAZ-4461',
};

// In-memory store (zero LocalStorage usage for referral settings/data)
const codeOwnersMap = new Map<string, ReferrerUser>([['NAZ-4461', DEFAULT_REFERRER]]);
const perUserReferralsMap = new Map<string, ReferralCommission[]>();
const perUserReferralBalanceMap = new Map<string, number>();
const referredByMap = new Map<string, string>();
const qualifiedUserSet = new Set<string>();

// Generate deterministic 6-digit referral code fallback (NEVER NAZ-0000)
export const generateCode = (userId?: string, phone?: string): string => {
  if (userId && /^NAZ-[1-9]\d{5}$/i.test(userId.trim())) {
    return userId.trim().toUpperCase();
  }

  let hash = 0;
  const str = String(userId || phone || `${Date.now()}-${Math.random()}`);
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  const codeNum = (Math.abs(hash) % 900000) + 100000;
  return `NAZ-${codeNum}`;
};

// In-memory code owner registry (no localStorage)
export const saveCodeOwner = (code: string, owner: ReferrerUser): void => {
  if (!code) return;
  const cleanCode = code.trim().toUpperCase();
  codeOwnersMap.set(cleanCode, { ...owner, referralCode: cleanCode });
};

export const findOwnerByCode = (code: string): ReferrerUser | null => {
  if (!code) return null;
  const cleanCode = code.trim().toUpperCase();
  if (cleanCode === 'NAZ-4461') {
    return DEFAULT_REFERRER;
  }
  return codeOwnersMap.get(cleanCode) || null;
};

export const findOwnerByCodeInSupabase = async (code: string): Promise<ReferrerUser | null> => {
  if (!code) return null;
  const cleanCode = code.trim().toUpperCase();
  const cached = findOwnerByCode(cleanCode);
  if (cached) return cached;

  try {
    const data = await findUplineInSupabase(cleanCode);

    if (data && data.id) {
      const owner: ReferrerUser = {
        id: String(data.id),
        fullName: data.full_name || data.name || 'Naznet Member',
        phone: data.phone || '',
        email: data.email || '',
        referralCode: data.referral_code || cleanCode,
      };
      saveCodeOwner(cleanCode, owner);
      if (owner.referralCode && owner.referralCode !== cleanCode) {
        saveCodeOwner(owner.referralCode, owner);
      }
      return owner;
    }
  } catch {
    // ignore
  }
  return null;
};

// Prevent self-referral
export const isSelfReferral = (
  enteredCode: string,
  user: { id?: string; phone?: string; email?: string }
): boolean => {
  if (!enteredCode) return false;
  const cleanCode = enteredCode.trim().toUpperCase();

  if (user.id && generateCode(user.id).toUpperCase() === cleanCode) {
    return true;
  }

  if (user.phone && generateCode(undefined, user.phone).toUpperCase() === cleanCode) {
    return true;
  }

  const owner = findOwnerByCode(cleanCode);
  if (owner) {
    if (user.id && owner.id === user.id) return true;
    if (user.phone && owner.phone && owner.phone.trim() === user.phone.trim()) return true;
    if (user.email && owner.email && owner.email.trim().toLowerCase() === user.email.trim().toLowerCase()) return true;
  }

  return false;
};

export const getPerUserReferrals = (userId: string): ReferralCommission[] => {
  if (!userId) return [];
  const list = perUserReferralsMap.get(userId.trim()) || [];
  return list.filter((r) => r.userId !== userId && r.referredUserId !== userId);
};

export const savePerUserReferrals = (userId: string, referrals: ReferralCommission[]): void => {
  if (!userId) return;
  perUserReferralsMap.set(userId.trim(), referrals);
};

export const getPerUserReferralBalance = (userId: string, rewardAmount: number = 50): number => {
  if (!userId) return 0;
  const cleanId = userId.trim();
  if (perUserReferralBalanceMap.has(cleanId)) {
    return perUserReferralBalanceMap.get(cleanId) || 0;
  }
  const referrals = getPerUserReferrals(cleanId);
  return referrals.reduce((sum, r) => {
    if (r.status === 'qualified' || r.isQualified === true) {
      return sum + Number(r.earning || r.commissionAmount || rewardAmount);
    }
    return sum;
  }, 0);
};

export const setPerUserReferralBalance = (userId: string, balance: number): void => {
  if (!userId) return;
  perUserReferralBalanceMap.set(userId.trim(), Math.max(0, Number(balance) || 0));
};

export const recordNewReferralRegistration = (
  referrerCode: string,
  newUser: { id: string; fullName: string; phone: string; email?: string },
  rewardAmount: number = 50
): { success: boolean; referrer?: ReferrerUser; error?: string } => {
  const cleanCode = referrerCode.trim().toUpperCase();

  if (isSelfReferral(cleanCode, newUser)) {
    return { success: false, error: 'You cannot refer yourself' };
  }

  let referrer = findOwnerByCode(cleanCode);
  if (!referrer && cleanCode === 'NAZ-4461') {
    referrer = DEFAULT_REFERRER;
  }

  if (referrer) {
    const newUserId = newUser.id;
    const referrals = [...getPerUserReferrals(referrer.id)];

    const referralItem: ReferralCommission = {
      id: `ref-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      userId: newUserId,
      name: newUser.fullName,
      phone: newUser.phone,
      date: new Date().toISOString(),
      status: 'pending',
      earning: 0,
      referredUser: newUser.fullName,
      referredUserName: newUser.fullName,
      referredUserPhone: newUser.phone,
      referredUserId: newUserId,
      referrerId: referrer.id,
      isQualified: false,
      commissionAmount: rewardAmount,
      createdAt: new Date().toISOString(),
    };

    const existingIdx = referrals.findIndex((r: any) => r.userId === newUserId);
    if (existingIdx >= 0) {
      referrals[existingIdx] = referralItem;
    } else {
      referrals.push(referralItem);
    }

    savePerUserReferrals(referrer.id, referrals);
    referredByMap.set(newUserId, referrer.id);
    savePerUserReferrals(newUserId, []);
    setPerUserReferralBalance(newUserId, 0);

    return { success: true, referrer };
  }

  return { success: false, error: 'Referral code not found' };
};

export const qualifyReferralOnFirstPurchase = (
  currentUserId: string,
  rewardAmount: number = 50,
  isActive: boolean = true
): { qualified: boolean; referrerId?: string; referrerName?: string } => {
  if (!isActive || !currentUserId) {
    return { qualified: false };
  }
  try {
    if (qualifiedUserSet.has(currentUserId)) {
      return { qualified: false };
    }

    let referrerId = referredByMap.get(currentUserId);
    if (!referrerId) {
      const jafaruRefs = getPerUserReferrals(DEFAULT_REFERRER.id);
      if (
        jafaruRefs.some(
          (r: any) =>
            (r.userId === currentUserId || r.referredUserId === currentUserId) &&
            r.status === 'pending'
        )
      ) {
        referrerId = DEFAULT_REFERRER.id;
      }
    }

    if (!referrerId) {
      qualifiedUserSet.add(currentUserId);
      return { qualified: false };
    }

    const referrals = [...getPerUserReferrals(referrerId)];
    const referral = referrals.find(
      (r: any) => (r.userId === currentUserId || r.referredUserId === currentUserId) && r.status === 'pending'
    );

    if (referral) {
      referral.status = 'qualified';
      referral.earning = rewardAmount;
      referral.isQualified = true;
      referral.commissionAmount = rewardAmount;
      referral.qualifiedAt = new Date().toISOString();

      savePerUserReferrals(referrerId, referrals);
      const balance = getPerUserReferralBalance(referrerId, rewardAmount) + rewardAmount;
      setPerUserReferralBalance(referrerId, balance);
      qualifiedUserSet.add(currentUserId);

      return { qualified: true, referrerId };
    }

    qualifiedUserSet.add(currentUserId);
    return { qualified: false };
  } catch (err) {
    console.error('qualifyReferralOnFirstPurchase error:', err);
    return { qualified: false };
  }
};
