import { pb } from './pocketbaseClient';
import { buildStaffAuthHeaders } from './staffManagement';

export interface NigerianBankOption {
  name: string;
  code: string;
  slug: string;
}

export interface SavedWithdrawalBank {
  bankName: string;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  verifiedAt: string;
}

export type WithdrawalStatus = 'pending' | 'approved' | 'paid' | 'rejected';

export interface WithdrawalRequestItem {
  id: string;
  requestId: string;
  userId: string;
  userName: string;
  userPhone: string;
  userEmail: string;
  amount: number;
  fee: number;
  netAmount: number;
  bankName: string;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  status: WithdrawalStatus;
  approvedBy?: string;
  approvedAt?: string;
  paidBy?: string;
  paidAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  adminNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MyWithdrawalSnapshot {
  walletBalance: number;
  savedBank: SavedWithdrawalBank | null;
  todayWithdrawn: number;
  dailyLimitRemaining: number;
  minWithdrawal: number;
  maxDailyWithdrawal: number;
  flatFee: number;
  remainingGoodsPayment: number;
  withdrawals: WithdrawalRequestItem[];
}

export interface AdminWithdrawalsSummary {
  totalCount: number;
  pendingCount: number;
  approvedCount: number;
  paidCount: number;
  rejectedCount: number;
  totalPendingNetAmount: number;
  totalApprovedNetAmount: number;
  totalPaidNetAmount: number;
}

function getPbUserToken(): string {
  try {
    return String(pb?.authStore?.token || '').trim();
  } catch {
    return '';
  }
}

function getUserAuthHeaders(): Record<string, string> {
  const token = getPbUserToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export async function fetchNigerianBanks(): Promise<NigerianBankOption[]> {
  try {
    const res = await fetch('/api/withdrawals/banks', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    return Array.isArray(data?.banks) ? data.banks : [];
  } catch {
    return [];
  }
}

export async function resolveBankAccountWithPaystack(params: {
  accountNumber: string;
  bankCode: string;
  bankName?: string;
}): Promise<{
  success: boolean;
  accountName?: string;
  accountNumber?: string;
  message?: string;
}> {
  try {
    const res = await fetch('/api/withdrawals/resolve-account', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success) {
      return {
        success: true,
        accountName: String(data.accountName || ''),
        accountNumber: String(data.accountNumber || params.accountNumber),
      };
    }
    return {
      success: false,
      message: String(data?.message || 'Could not verify account number.'),
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error verifying account.' };
  }
}

export async function saveVerifiedBankAccount(params: {
  accountNumber: string;
  bankCode: string;
  bankName: string;
}): Promise<{ success: boolean; savedBank?: SavedWithdrawalBank; message?: string }> {
  try {
    const res = await fetch('/api/withdrawals/bank-account', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success && data?.savedBank) {
      return { success: true, savedBank: data.savedBank, message: data.message };
    }
    return { success: false, message: String(data?.message || 'Could not save bank account.') };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error saving bank account.' };
  }
}

export async function fetchMyWithdrawalsSnapshot(): Promise<MyWithdrawalSnapshot | null> {
  const token = getPbUserToken();
  if (!token) return null;
  try {
    const res = await fetch('/api/withdrawals/me', {
      method: 'GET',
      headers: getUserAuthHeaders(),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.success) return null;
    return {
      walletBalance: Number(data.walletBalance ?? 0) || 0,
      savedBank: data.savedBank || null,
      todayWithdrawn: Number(data.todayWithdrawn ?? 0) || 0,
      dailyLimitRemaining: Number(data.dailyLimitRemaining ?? 100000),
      minWithdrawal: Number(data.minWithdrawal ?? 500),
      maxDailyWithdrawal: Number(data.maxDailyWithdrawal ?? 100000),
      flatFee: Number(data.flatFee ?? 50),
      remainingGoodsPayment: Number(data.remainingGoodsPayment ?? 0) || 0,
      withdrawals: Array.isArray(data.withdrawals) ? data.withdrawals : [],
    };
  } catch {
    return null;
  }
}

export async function submitWithdrawalRequest(amount: number): Promise<{
  success: boolean;
  message?: string;
  request?: WithdrawalRequestItem;
  newBalance?: number;
  dailyLimitRemaining?: number;
  todayWithdrawn?: number;
}> {
  try {
    const res = await fetch('/api/withdrawals/request', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify({ amount }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success) {
      return {
        success: true,
        message: String(data.message || 'Withdrawal request submitted.'),
        request: data.request,
        newBalance: typeof data.newBalance === 'number' ? data.newBalance : undefined,
        dailyLimitRemaining:
          typeof data.dailyLimitRemaining === 'number' ? data.dailyLimitRemaining : undefined,
        todayWithdrawn: typeof data.todayWithdrawn === 'number' ? data.todayWithdrawn : undefined,
      };
    }
    return {
      success: false,
      message: String(data?.message || 'Withdrawal request failed.'),
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error submitting withdrawal.',
    };
  }
}

// ==================== ADMIN ENDPOINTS ====================
export async function fetchAdminWithdrawals(): Promise<{
  success: boolean;
  requests: WithdrawalRequestItem[];
  summary: AdminWithdrawalsSummary;
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/withdrawals', {
      method: 'GET',
      headers: buildStaffAuthHeaders({ Accept: 'application/json' }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success) {
      return {
        success: true,
        requests: Array.isArray(data.requests) ? data.requests : [],
        summary: data.summary || {
          totalCount: 0,
          pendingCount: 0,
          approvedCount: 0,
          paidCount: 0,
          rejectedCount: 0,
          totalPendingNetAmount: 0,
          totalApprovedNetAmount: 0,
          totalPaidNetAmount: 0,
        },
      };
    }
    return {
      success: false,
      message: String(data?.message || 'Could not load withdrawal requests.'),
      requests: [],
      summary: {
        totalCount: 0,
        pendingCount: 0,
        approvedCount: 0,
        paidCount: 0,
        rejectedCount: 0,
        totalPendingNetAmount: 0,
        totalApprovedNetAmount: 0,
        totalPaidNetAmount: 0,
      },
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error loading withdrawal requests.',
      requests: [],
      summary: {
        totalCount: 0,
        pendingCount: 0,
        approvedCount: 0,
        paidCount: 0,
        rejectedCount: 0,
        totalPendingNetAmount: 0,
        totalApprovedNetAmount: 0,
        totalPaidNetAmount: 0,
      },
    };
  }
}

export async function adminApproveWithdrawal(
  requestId: string,
  note?: string
): Promise<{ success: boolean; message?: string; request?: WithdrawalRequestItem }> {
  try {
    const res = await fetch(
      `/api/admin/withdrawals/${encodeURIComponent(requestId)}/approve`,
      {
        method: 'POST',
        headers: buildStaffAuthHeaders({
          'Content-Type': 'application/json',
          Accept: 'application/json',
        }),
        body: JSON.stringify({ note }),
      }
    );
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      message: String(data?.message || (res.ok ? 'Approved' : 'Failed to approve')),
      request: data?.request,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error approving withdrawal.' };
  }
}

export async function adminMarkWithdrawalPaid(
  requestId: string,
  note?: string
): Promise<{ success: boolean; message?: string; request?: WithdrawalRequestItem }> {
  try {
    const res = await fetch(
      `/api/admin/withdrawals/${encodeURIComponent(requestId)}/mark-paid`,
      {
        method: 'POST',
        headers: buildStaffAuthHeaders({
          'Content-Type': 'application/json',
          Accept: 'application/json',
        }),
        body: JSON.stringify({ note }),
      }
    );
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      message: String(data?.message || (res.ok ? 'Marked as paid' : 'Failed to mark as paid')),
      request: data?.request,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error marking withdrawal paid.' };
  }
}

export async function adminRejectWithdrawal(
  requestId: string,
  reason: string
): Promise<{ success: boolean; message?: string; request?: WithdrawalRequestItem }> {
  try {
    const res = await fetch(
      `/api/admin/withdrawals/${encodeURIComponent(requestId)}/reject`,
      {
        method: 'POST',
        headers: buildStaffAuthHeaders({
          'Content-Type': 'application/json',
          Accept: 'application/json',
        }),
        body: JSON.stringify({ reason }),
      }
    );
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      message: String(data?.message || (res.ok ? 'Rejected and refunded' : 'Failed to reject')),
      request: data?.request,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error rejecting withdrawal.' };
  }
}
