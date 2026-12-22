import { buildStaffAuthHeaders, normalizeStaffRole } from './staffManagement';

export interface StaffReferralConfig {
  id: string;
  settingKey: 'staff_referral_config';
  staffReferralEnabled: boolean;
  staffReferralState: 'enabled' | 'disabled';
  staffReferralPercent: number;
  perRolePercent: Record<string, number>;
  updatedBy: string;
  updated: string;
}

export interface StaffCommissionRecord {
  id: string;
  orderId: string;
  orderRef: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  staffRole: string;
  shopId: string;
  shopName: string;
  orderAmount: number;
  naznetFee: number;
  commissionPercent: number;
  staffCommission: number;
  naznetProfit: number;
  status: string;
  created: string;
}

export interface StaffTransactionRecord {
  id: string;
  staffId: string;
  staffCode: string;
  type: 'commission' | 'withdrawal' | 'reversal';
  title: string;
  amount: number;
  status: string;
  reference: string;
  orderId: string;
  created: string;
}

export interface StaffWithdrawalRecord {
  id: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  staffRole: string;
  amount: number;
  bankName: string;
  accountNumber: string;
  accountName: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  reviewedBy: string;
  reviewNote: string;
  created: string;
}

export interface StaffInvitedVendorSummary {
  shopId: string;
  shopName: string;
  status: string;
  totalSales: number;
  totalOrders: number;
  totalCommission: number;
  created: string;
}

export interface MyStaffWalletSummary {
  walletBalance: number;
  totalCommissionEarned: number;
  totalReferrals: number;
  totalVendorsInvited: number;
  effectivePercent: number;
  referralEnabled: boolean;
  vendorsInvited: StaffInvitedVendorSummary[];
  commissions: StaffCommissionRecord[];
  transactions: StaffTransactionRecord[];
  withdrawals: StaffWithdrawalRecord[];
}

export interface PerStaffReferralStat {
  staffId: string;
  staffCode: string;
  staffName: string;
  staffRole: string;
  vendorsInvited: number;
  totalCommissionPaid: number;
  totalReferredSales: number;
  totalOrders: number;
  walletBalance: number;
}

export interface StaffCommissionsReport {
  summary: {
    totalNaznetFees: number;
    totalStaffCommissions: number;
    totalNetNaznetProfit: number;
    totalReferredSales: number;
    totalCommissionCount: number;
    pendingWithdrawalsCount: number;
  };
  commissions: StaffCommissionRecord[];
  withdrawals: StaffWithdrawalRecord[];
  perStaffStats: Record<string, PerStaffReferralStat>;
}

export const DEFAULT_STAFF_REFERRAL_CONFIG: StaffReferralConfig = {
  id: 'default',
  settingKey: 'staff_referral_config',
  staffReferralEnabled: true,
  staffReferralState: 'enabled',
  staffReferralPercent: 20,
  perRolePercent: {},
  updatedBy: 'System',
  updated: new Date().toISOString(),
};

/**
 * Pure deterministic calculation of Staff Referral Commission split from Naznet Seller Charges Fee.
 * Example: sellerFee = 300, percent = 20 -> staffCommission = 60, naznetProfit = 240.
 * Example: sellerFee = 300, percent = 30 -> staffCommission = 90, naznetProfit = 210.
 */
export function computeStaffCommissionSplit(
  sellerFee: number,
  staffRole: string | null | undefined,
  config: Pick<StaffReferralConfig, 'staffReferralEnabled' | 'staffReferralPercent' | 'perRolePercent'>
): {
  effectivePercent: number;
  staffCommission: number;
  naznetProfit: number;
} {
  const safeFee = Math.max(0, Number(sellerFee) || 0);
  if (!config.staffReferralEnabled || safeFee <= 0) {
    return {
      effectivePercent: 0,
      staffCommission: 0,
      naznetProfit: Math.round(safeFee * 100) / 100,
    };
  }
  const normRole = normalizeStaffRole(staffRole);
  const perRole = config.perRolePercent || {};
  const override =
    typeof perRole[normRole] === 'number' && Number.isFinite(perRole[normRole])
      ? perRole[normRole]
      : typeof perRole.others === 'number' && Number.isFinite(perRole.others)
      ? perRole.others
      : null;
  const effectivePercent = Math.min(
    100,
    Math.max(0, override !== null ? override : Number(config.staffReferralPercent || 0))
  );
  const staffCommission = Math.round(((safeFee * effectivePercent) / 100) * 100) / 100;
  const naznetProfit = Math.round((safeFee - staffCommission) * 100) / 100;
  return { effectivePercent, staffCommission, naznetProfit };
}

export async function fetchStaffReferralConfig(): Promise<StaffReferralConfig> {
  try {
    const res = await fetch('/api/admin-settings/staff-referral', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return DEFAULT_STAFF_REFERRAL_CONFIG;
    const data = await res.json();
    return (data?.config as StaffReferralConfig) || DEFAULT_STAFF_REFERRAL_CONFIG;
  } catch {
    return DEFAULT_STAFF_REFERRAL_CONFIG;
  }
}

export async function saveStaffReferralConfig(input: {
  staffReferralEnabled: boolean;
  staffReferralPercent: number;
  perRolePercent: Record<string, number>;
}): Promise<{ success: boolean; config?: StaffReferralConfig; error?: string }> {
  try {
    const res = await fetch('/api/admin-settings/staff-referral', {
      method: 'PUT',
      headers: buildStaffAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) {
      return { success: false, error: data?.message || 'Failed to save Staff Referral settings.' };
    }
    return { success: true, config: data.config as StaffReferralConfig };
  } catch {
    return { success: false, error: 'Network error saving Staff Referral settings.' };
  }
}

export async function settleStaffCommissionForOrder(payload: {
  orderId: string;
  orderRef?: string;
  shopId: string;
  shopName?: string;
  orderAmount: number;
  sellerFee: number;
  referredByStaffId?: string;
  referredByStaffCode?: string;
}): Promise<{
  success: boolean;
  alreadyProcessed?: boolean;
  skipped?: boolean;
  staffCommission?: number;
  naznetProfit?: number;
}> {
  try {
    const res = await fetch('/api/staff-commissions/settle', {
      method: 'POST',
      headers: buildStaffAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    return {
      success: Boolean(res.ok && data?.success),
      alreadyProcessed: Boolean(data?.alreadyProcessed),
      skipped: Boolean(data?.skipped),
      staffCommission: Number(data?.staffCommission || 0),
      naznetProfit: Number(data?.naznetProfit || 0),
    };
  } catch {
    return { success: false };
  }
}

export async function fetchMyStaffWalletSummary(): Promise<{
  success: boolean;
  data?: MyStaffWalletSummary;
  error?: string;
}> {
  try {
    const res = await fetch('/api/staff/me/wallet', {
      headers: buildStaffAuthHeaders(),
    });
    const data = await res.json();
    if (!res.ok) {
      return { success: false, error: data?.message || 'Could not load Staff Wallet.' };
    }
    return { success: true, data: data as MyStaffWalletSummary };
  } catch {
    return { success: false, error: 'Network error loading Staff Wallet.' };
  }
}

export async function submitStaffWithdrawal(input: {
  amount: number;
  bankName: string;
  accountNumber: string;
  accountName: string;
}): Promise<{
  success: boolean;
  walletBalance?: number;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/staff/withdrawals', {
      method: 'POST',
      headers: buildStaffAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) {
      return { success: false, error: data?.message || 'Withdrawal request failed.' };
    }
    return {
      success: true,
      walletBalance: Number(data?.walletBalance || 0),
      message: data?.message || 'Withdrawal request submitted to Finance.',
    };
  } catch {
    return { success: false, error: 'Network error submitting withdrawal request.' };
  }
}

export async function fetchStaffWithdrawals(): Promise<{
  success: boolean;
  items: StaffWithdrawalRecord[];
  error?: string;
}> {
  try {
    const res = await fetch('/api/staff/withdrawals', {
      headers: buildStaffAuthHeaders(),
    });
    const data = await res.json();
    if (!res.ok) {
      return { success: false, items: [], error: data?.message || 'Failed to load withdrawals.' };
    }
    return {
      success: true,
      items: Array.isArray(data?.items) ? (data.items as StaffWithdrawalRecord[]) : [],
    };
  } catch {
    return { success: false, items: [], error: 'Network error loading withdrawals.' };
  }
}

export async function reviewStaffWithdrawal(
  withdrawalId: string,
  decision: 'Approved' | 'Rejected',
  reviewNote?: string
): Promise<{ success: boolean; withdrawal?: StaffWithdrawalRecord; error?: string }> {
  try {
    const res = await fetch(`/api/staff/withdrawals/${encodeURIComponent(withdrawalId)}`, {
      method: 'PATCH',
      headers: buildStaffAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ decision, reviewNote: reviewNote || '' }),
    });
    const data = await res.json();
    if (!res.ok) {
      return { success: false, error: data?.message || 'Failed to review staff withdrawal.' };
    }
    return { success: true, withdrawal: data.withdrawal as StaffWithdrawalRecord };
  } catch {
    return { success: false, error: 'Network error processing staff withdrawal.' };
  }
}

export async function fetchStaffCommissionsReport(): Promise<{
  success: boolean;
  report?: StaffCommissionsReport;
  error?: string;
}> {
  try {
    const res = await fetch('/api/staff/commissions/report', {
      headers: buildStaffAuthHeaders(),
    });
    const data = await res.json();
    if (!res.ok) {
      return {
        success: false,
        error: data?.message || 'Failed to load Staff Commission Payouts report.',
      };
    }
    return {
      success: true,
      report: {
        summary: data.summary,
        commissions: Array.isArray(data.commissions) ? data.commissions : [],
        withdrawals: Array.isArray(data.withdrawals) ? data.withdrawals : [],
        perStaffStats: data.perStaffStats || {},
      },
    };
  } catch {
    return { success: false, error: 'Network error loading Staff Commission Payouts report.' };
  }
}
