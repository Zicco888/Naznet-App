import { ReferralCommission } from '../types';

export interface CodeOwner {
  userId: string;
  name: string;
  phone: string;
}

const DEFAULT_CODE_OWNERS: Record<string, CodeOwner> = {
  'NAZ-4461': {
    userId: '08160334590',
    name: 'Jafaru Sani',
    phone: '08160334590',
  },
  'NAZ-3123': {
    userId: '23491234',
    name: 'Radiya Aliyu',
    phone: '08023491234',
  },
};

// In-memory store (zero LocalStorage usage for referral settings/data)
const codeOwnersMemory = new Map<string, CodeOwner>(Object.entries(DEFAULT_CODE_OWNERS));
const userCodesMemory = new Map<string, string>();
const userReferralsMemory = new Map<string, ReferralCommission[]>();
const userReferralBalanceMemory = new Map<string, number>();

export const cleanupLegacyFakeData = () => {
  try {
    localStorage.removeItem('referrals');
    localStorage.removeItem('naznet_referrals');
    localStorage.removeItem('referralEarningsBalance');
    localStorage.removeItem('referralCode');
  } catch {}
};

export const generateUserReferralCode = (
  userId: string,
  walletId?: string,
  fullName?: string,
  phone?: string
): string => {
  const normId = (userId || '').trim().toLowerCase();
  const normName = (fullName || '').trim().toLowerCase();
  const normPhone = (phone || '').trim();

  if (
    normId.includes('jafaru') ||
    normName.includes('jafaru') ||
    normPhone.includes('08160334590') ||
    normId.includes('08160334590')
  ) {
    registerReferralCodeOwner('NAZ-4461', '08160334590', 'Jafaru Sani', '08160334590');
    return 'NAZ-4461';
  }

  if (
    normId.includes('radiya') ||
    normName.includes('radiya') ||
    normPhone.includes('234912') ||
    normId.includes('234912')
  ) {
    registerReferralCodeOwner('NAZ-3123', '23491234', 'Radiya Aliyu', '08023491234');
    return 'NAZ-3123';
  }

  const cachedCode = userCodesMemory.get(userId);
  if (cachedCode && cachedCode.startsWith('NAZ-')) {
    registerReferralCodeOwner(cachedCode, userId, fullName || 'User', phone || '');
    return cachedCode;
  }

  const source = walletId || userId || '4461';
  const digits = source.replace(/\D/g, '');
  let last4 = digits.length >= 4 ? digits.slice(-4) : '';
  if (!last4 || last4.length < 4) {
    let hash = 0;
    for (let i = 0; i < source.length; i++) {
      hash = (hash * 31 + source.charCodeAt(i)) % 10000;
    }
    last4 = Math.abs(hash).toString().padStart(4, '0');
  }

  const code = `NAZ-${last4}`;
  userCodesMemory.set(userId, code);
  registerReferralCodeOwner(code, userId, fullName || 'User', phone || '');
  return code;
};

export const registerReferralCodeOwner = (
  code: string,
  userId: string,
  name: string,
  phone: string
) => {
  const cleanCode = code.trim().toUpperCase();
  codeOwnersMemory.set(cleanCode, { userId, name, phone });
};

export const getReferralCodeOwner = (code: string): CodeOwner | null => {
  const cleanCode = code.trim().toUpperCase();
  return codeOwnersMemory.get(cleanCode) || DEFAULT_CODE_OWNERS[cleanCode] || null;
};

export const isSelfReferral = (
  referralCode: string,
  user: { id?: string; phoneNumber?: string; email?: string }
): boolean => {
  if (!referralCode) return false;
  const cleanCode = referralCode.trim().toUpperCase();

  if (user.id) {
    const myCode = generateUserReferralCode(user.id, undefined, undefined, user.phoneNumber);
    if (myCode.toUpperCase() === cleanCode) return true;
  }
  if (user.phoneNumber) {
    const phoneCode = generateUserReferralCode(user.phoneNumber, undefined, undefined, user.phoneNumber);
    if (phoneCode.toUpperCase() === cleanCode) return true;
  }

  const owner = getReferralCodeOwner(cleanCode);
  if (owner) {
    if (user.id && owner.userId === user.id) return true;
    if (user.phoneNumber && owner.phone && owner.phone === user.phoneNumber) return true;
  }

  return false;
};

export const getUserReferrals = (userId: string): ReferralCommission[] => {
  if (!userId) return [];
  const list = userReferralsMemory.get(userId) || [];
  return list.filter(
    (r: ReferralCommission) =>
      r.referredUserId !== userId && r.id !== userId && r.referredUserPhone !== userId
  );
};

export const saveUserReferrals = (userId: string, referrals: ReferralCommission[]) => {
  if (!userId) return;
  userReferralsMemory.set(userId, referrals);
};

export const getUserReferralBalance = (userId: string, rewardAmount: number = 50): number => {
  if (!userId) return 0;
  if (userReferralBalanceMemory.has(userId)) {
    return userReferralBalanceMemory.get(userId) || 0;
  }
  const refs = getUserReferrals(userId);
  return refs.reduce((sum, r) => {
    if (r.status === 'qualified' || r.isQualified) {
      return sum + Number(r.earning || r.commissionAmount || rewardAmount);
    }
    return sum;
  }, 0);
};

export const setUserReferralBalance = (userId: string, balance: number) => {
  if (!userId) return;
  userReferralBalanceMemory.set(userId, Math.max(0, Number(balance) || 0));
};

export const recordReferralRegistration = (
  newUser: { id: string; fullName: string; phoneNumber: string },
  referralCodeUsed: string,
  rewardAmount: number = 50
): { success: boolean; referrerId?: string; error?: string } => {
  if (!referralCodeUsed) return { success: true };

  const cleanCode = referralCodeUsed.trim().toUpperCase();

  if (isSelfReferral(cleanCode, newUser)) {
    return { success: false, error: 'You cannot refer yourself' };
  }

  const owner = getReferralCodeOwner(cleanCode);
  if (!owner) {
    return { success: true };
  }

  const referrerId = owner.userId;
  const referrerRefs = [...getUserReferrals(referrerId)];

  const existingIdx = referrerRefs.findIndex(
    (r) => r.referredUserId === newUser.id || r.referredUserPhone === newUser.phoneNumber
  );

  const now = new Date();
  const dateStr = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  if (existingIdx === -1) {
    const newRecord: ReferralCommission = {
      id: `ref-${Date.now()}`,
      referrerId,
      referredUserId: newUser.id,
      referredUser: newUser.fullName.trim() || 'New Member',
      referredUserName: newUser.fullName.trim() || 'New Member',
      referredUserPhone: newUser.phoneNumber.trim(),
      isQualified: false,
      commissionAmount: rewardAmount,
      earning: 0,
      status: 'pending',
      date: dateStr,
      createdAt: `${dateStr} • ${timeStr}`,
    };
    saveUserReferrals(referrerId, [newRecord, ...referrerRefs]);
  }

  return { success: true, referrerId };
};

export const qualifyReferralOnFirstPurchase = (
  buyer: {
    id: string;
    phoneNumber?: string;
    referredBy?: string;
  },
  rewardAmount: number = 50,
  isActive: boolean = true
): { rewardedReferrerId?: string; amount?: number } => {
  if (!isActive || !buyer.referredBy) return {};

  const referrerId = buyer.referredBy;
  const referrerRefs = [...getUserReferrals(referrerId)];

  const pendingIdx = referrerRefs.findIndex(
    (r) =>
      (r.referredUserId === buyer.id || (buyer.phoneNumber && r.referredUserPhone === buyer.phoneNumber)) &&
      (r.status === 'pending' || !r.isQualified)
  );

  if (pendingIdx !== -1) {
    referrerRefs[pendingIdx] = {
      ...referrerRefs[pendingIdx],
      status: 'qualified',
      isQualified: true,
      earning: rewardAmount,
      commissionAmount: rewardAmount,
    };
    saveUserReferrals(referrerId, referrerRefs);

    const currentBal = getUserReferralBalance(referrerId, rewardAmount);
    const newBal = currentBal + rewardAmount;
    setUserReferralBalance(referrerId, newBal);

    return { rewardedReferrerId: referrerId, amount: rewardAmount };
  }

  return {};
};
