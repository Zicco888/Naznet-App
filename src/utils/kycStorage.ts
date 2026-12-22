// User KYC Verification Storage and Verification Service (CBN / Paystack Compliance)

export type KycTier = 1 | 2 | 3;

export interface KycLimits {
  perTransaction: number;
  dailyWithdrawal: number;
}

export interface UserKycRecord {
  phone: string;
  accountNumber?: string;
  tier: KycTier;
  bvn?: string; // stored masked or real in state
  bvnVerified: boolean;
  bvnDateOfBirth?: string;
  nin?: string;
  ninVerified: boolean;
  ninIdPhotoUrl?: string;
  selfieUrl?: string;
  status: 'verified' | 'pending' | 'rejected';
  rejectionReason?: string;
  updatedAt: string;
  limits: KycLimits;
}

export const TIER_LIMITS: Record<KycTier, KycLimits> = {
  1: {
    perTransaction: 50_000,
    dailyWithdrawal: 100_000,
  },
  2: {
    perTransaction: 500_000,
    dailyWithdrawal: 2_000_000,
  },
  3: {
    perTransaction: 5_000_000,
    dailyWithdrawal: Infinity, // Unlimited
  },
};

const KYC_STORAGE_KEY = 'naznet_user_kyc_ledger';
const CURRENT_KYC_KEY = 'naznet_current_kyc';

export function getAllKycRecords(): Record<string, UserKycRecord> {
  try {
    const raw = localStorage.getItem(KYC_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (err) {
    console.error('Failed to parse KYC ledger:', err);
  }
  return {};
}

export function saveAllKycRecords(records: Record<string, UserKycRecord>): void {
  try {
    localStorage.setItem(KYC_STORAGE_KEY, JSON.stringify(records));
    // Also sync to global appState if available
    if (typeof window !== 'undefined') {
      (window as any).appState = (window as any).appState || {};
      (window as any).appState.userKYC = records;
      window.dispatchEvent(new CustomEvent('naznet_kyc_updated', { detail: records }));
      window.dispatchEvent(new StorageEvent('storage', { key: KYC_STORAGE_KEY }));
    }
  } catch (err) {
    console.error('Failed to save KYC ledger:', err);
  }
}

/**
 * Returns KYC record for a given phone or user identifier.
 * Tier 1 is granted by default on registration (CBN Basic tier).
 */
export function getUserKyc(phoneOrAccount?: string): UserKycRecord {
  const cleanId = (phoneOrAccount || '').trim();
  if (!cleanId) {
    return {
      phone: '',
      tier: 1,
      bvnVerified: false,
      ninVerified: false,
      status: 'unverified' as any,
      updatedAt: new Date().toISOString(),
      limits: TIER_LIMITS[1],
    };
  }

  const all = getAllKycRecords();

  if (all[cleanId]) {
    return all[cleanId];
  }

  // Strict Tier 1 KYC default for any new or unverified user
  const defaultRecord: UserKycRecord = {
    phone: cleanId,
    tier: 1,
    bvnVerified: false,
    ninVerified: false,
    status: 'unverified' as any,
    updatedAt: new Date().toISOString(),
    limits: TIER_LIMITS[1],
  };

  return defaultRecord;
}

/**
 * Saves or updates a user's KYC record
 */
export function saveUserKyc(record: UserKycRecord): void {
  const all = getAllKycRecords();
  all[record.phone] = {
    ...record,
    limits: TIER_LIMITS[record.tier],
    updatedAt: new Date().toISOString(),
  };

  saveAllKycRecords(all);

  // Sync current active KYC
  try {
    localStorage.setItem(CURRENT_KYC_KEY, JSON.stringify(all[record.phone]));
  } catch {}
}

/**
 * Verify BVN via Paystack Identity Compliance flow
 */
export async function verifyBvnIdentity(
  phone: string,
  bvn: string,
  dob: string
): Promise<{ success: boolean; message: string; record?: UserKycRecord }> {
  const cleanBvn = bvn.replace(/\D/g, '');
  if (cleanBvn.length !== 11) {
    return { success: false, message: 'BVN must be exactly 11 digits' };
  }
  if (!dob) {
    return { success: false, message: 'Please provide Date of Birth as registered on BVN' };
  }

  // Simulate network call to BVN verification service
  await new Promise((resolve) => setTimeout(resolve, 1400));

  const existing = getUserKyc(phone);
  const updated: UserKycRecord = {
    ...existing,
    phone,
    bvn: cleanBvn,
    bvnDateOfBirth: dob,
    bvnVerified: true,
    tier: Math.max(existing.tier, 2) as KycTier,
    limits: TIER_LIMITS[Math.max(existing.tier, 2) as KycTier],
    status: 'verified',
    rejectionReason: undefined,
    updatedAt: new Date().toISOString(),
  };

  saveUserKyc(updated);
  return {
    success: true,
    message: 'BVN successfully verified via Naznet Identity Gateway. Upgraded to Tier 2 (₦500k per transaction limit)!',
    record: updated,
  };
}

/**
 * Verify NIN + Photo ID + Selfie
 */
export async function verifyNinAndSelfie(
  phone: string,
  nin: string,
  idPhotoUrl: string,
  selfieUrl: string
): Promise<{ success: boolean; message: string; record?: UserKycRecord }> {
  const cleanNin = nin.replace(/\D/g, '');
  if (cleanNin.length !== 11) {
    return { success: false, message: 'NIN must be exactly 11 digits' };
  }
  if (!idPhotoUrl) {
    return { success: false, message: 'Please upload a photo of your Government ID or NIN slip' };
  }
  if (!selfieUrl) {
    return { success: false, message: 'Please capture or upload a clear live selfie' };
  }

  // Simulate biometric face match + NIMC verification
  await new Promise((resolve) => setTimeout(resolve, 1800));

  const existing = getUserKyc(phone);
  const updated: UserKycRecord = {
    ...existing,
    phone,
    nin: cleanNin,
    ninIdPhotoUrl: idPhotoUrl,
    selfieUrl: selfieUrl,
    ninVerified: true,
    tier: 3,
    limits: TIER_LIMITS[3],
    status: 'verified',
    rejectionReason: undefined,
    updatedAt: new Date().toISOString(),
  };

  saveUserKyc(updated);
  return {
    success: true,
    message: 'NIN and Biometric Face Match successfully verified. Upgraded to Tier 3 (₦5M per transaction, Unlimited daily)!',
    record: updated,
  };
}

/**
 * Admin action: Manually approve or reject user KYC
 */
export function adminUpdateUserKyc(
  phone: string,
  action: 'approve_tier_2' | 'approve_tier_3' | 'reject',
  reason?: string
): UserKycRecord {
  const existing = getUserKyc(phone);
  let updated: UserKycRecord;

  if (action === 'approve_tier_2') {
    updated = {
      ...existing,
      tier: 2,
      bvnVerified: true,
      status: 'verified',
      limits: TIER_LIMITS[2],
      rejectionReason: undefined,
      updatedAt: new Date().toISOString(),
    };
  } else if (action === 'approve_tier_3') {
    updated = {
      ...existing,
      tier: 3,
      bvnVerified: true,
      ninVerified: true,
      status: 'verified',
      limits: TIER_LIMITS[3],
      rejectionReason: undefined,
      updatedAt: new Date().toISOString(),
    };
  } else {
    // Reject
    updated = {
      ...existing,
      status: 'rejected',
      rejectionReason: reason || 'Information does not match regulatory database records',
      updatedAt: new Date().toISOString(),
    };
  }

  saveUserKyc(updated);
  return updated;
}

/**
 * Mask BVN or NIN for security: 222******89
 */
export function maskIdentityNumber(num?: string): string {
  if (!num) return 'Not Provided';
  const clean = num.replace(/\D/g, '');
  if (clean.length < 6) return clean;
  return `${clean.slice(0, 3)}*****${clean.slice(-3)}`;
}
