import { buildStaffAuthHeaders } from './staffManagement';
import { getActiveEasyBuyStaffSession } from './easyBuyStaffApi';
import { pb, runPbRequest } from './pocketbaseClient';

export interface WalletTransferSwapSettings {
  minTransferAmount: number;
  maxPerTransfer: number;
  dailyTransferLimit: number;
  transferFee: number;
  swapMinAmount: number;
  swapVtuToEasyBuyEnabled: boolean;
  swapEasyBuyToVtuEnabled: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface WalletBalancesSnapshot {
  success: boolean;
  vtuBalance: number;
  easyBuyBalance: number;
  stars?: number;
  starLevel?: string;
  starProgress?: import('../types').StarProgressData;
  qualifyingTxCount?: number;
  balanceVersion?: number;
  updatedAt?: string;
  hasPinSet: boolean;
  settings: WalletTransferSwapSettings;
  message?: string;
}

export interface RecipientLookupResult {
  success: boolean;
  recipient?: {
    id: string;
    uid: string;
    name: string;
    maskedEmail: string;
    maskedPhone: string;
  };
  code?: string;
  message?: string;
}

export interface TransferExecuteResult {
  success: boolean;
  duplicate?: boolean;
  reference?: string;
  amount?: number;
  fee?: number;
  note?: string;
  senderPreviousBalance?: number;
  senderNewBalance?: number;
  receiverName?: string;
  receiverUid?: string;
  balanceVersion?: number;
  code?: string;
  message: string;
}

export interface SwapExecuteResult {
  success: boolean;
  duplicate?: boolean;
  reference?: string;
  direction?: 'vtu_to_easybuy' | 'easybuy_to_vtu';
  amount?: number;
  rate?: number;
  fee?: number;
  fromWallet?: string;
  toWallet?: string;
  vtuBefore?: number;
  vtuAfter?: number;
  easyBuyBefore?: number;
  easyBuyAfter?: number;
  autoDeductApplied?: number;
  balanceVersion?: number;
  code?: string;
  message: string;
}

export const DEFAULT_WALLET_SETTINGS: WalletTransferSwapSettings = {
  minTransferAmount: 100,
  maxPerTransfer: 50000,
  dailyTransferLimit: 200000,
  transferFee: 0,
  swapMinAmount: 100,
  swapVtuToEasyBuyEnabled: true,
  swapEasyBuyToVtuEnabled: true,
  updatedAt: '',
  updatedBy: 'System Default',
};

export function createIdempotencyKey(prefix: 'TRF' | 'SWP'): string {
  const rnd =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${rnd}`;
}

async function getValidCustomerHeaders(): Promise<Record<string, string>> {
  let token = String(pb?.authStore?.token || '').trim();
  if (!token && typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem('pocketbase_auth');
      if (raw) {
        const parsed = JSON.parse(raw) as { token?: string; record?: any; model?: any };
        if (parsed?.token) {
          pb.authStore.save(parsed.token, parsed.record || parsed.model || null);
          token = String(parsed.token).trim();
        }
      }
    } catch {
      // ignore
    }
  }
  if (token && !pb.authStore.isValid) {
    try {
      const refreshed = await runPbRequest((client) => client.collection('users').authRefresh());
      if (refreshed?.token) token = String(refreshed.token).trim();
    } catch {
      // keep existing token for server check
    }
  }
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function getAdminHeaders(): Record<string, string> {
  const ebSession = getActiveEasyBuyStaffSession();
  if (ebSession?.token && ebSession.staff.role === 'easybuy_ceo') {
    return {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${ebSession.token}`,
    };
  }
  return buildStaffAuthHeaders({
    'Content-Type': 'application/json',
    Accept: 'application/json',
  });
}

async function customerFetchWithRetry(url: string, init: Omit<RequestInit, 'headers'>) {
  let headers = await getValidCustomerHeaders();
  let res = await fetch(url, { ...init, headers });
  if (res.status === 401 && pb?.authStore?.token) {
    try {
      const refreshed = await runPbRequest((client) => client.collection('users').authRefresh());
      if (refreshed?.token) {
        headers = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${refreshed.token}`,
        };
        res = await fetch(url, { ...init, headers });
      }
    } catch {
      // fall through
    }
  }
  if (res.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('naznet_auth_expired', {
        detail: { reason: 'expired', message: 'Your session expired. Please sign in again.' },
      })
    );
  }
  return res;
}

export async function fetchWalletBalancesAndSettings(): Promise<WalletBalancesSnapshot> {
  try {
    const res = await customerFetchWithRetry(`/api/wallet/balances?_t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as any;
    return {
      success: Boolean(res.ok && data?.success),
      vtuBalance: Math.max(0, Number(data?.vtuBalance || 0)),
      easyBuyBalance: Math.max(0, Number(data?.easyBuyBalance || 0)),
      stars:
        data?.stars !== undefined
          ? Math.max(1, Math.min(5, Math.floor(Number(data.stars) || 1)))
          : undefined,
      starLevel: data?.starLevel ? String(data.starLevel).trim() : undefined,
      starProgress: data?.starProgress && typeof data.starProgress === 'object' ? data.starProgress : undefined,
      qualifyingTxCount:
        data?.qualifyingTxCount !== undefined
          ? Math.max(0, Math.floor(Number(data.qualifyingTxCount) || 0))
          : undefined,
      balanceVersion: Number(data?.balanceVersion || 0) || Date.now(),
      updatedAt: data?.updatedAt ? String(data.updatedAt) : undefined,
      hasPinSet: Boolean(data?.hasPinSet),
      settings: data?.settings || DEFAULT_WALLET_SETTINGS,
      message: data?.message,
    };
  } catch {
    return {
      success: false,
      vtuBalance: 0,
      easyBuyBalance: 0,
      hasPinSet: false,
      settings: DEFAULT_WALLET_SETTINGS,
      message: 'Unable to load wallet balances.',
    };
  }
}

export async function lookupTransferRecipient(identifier: string): Promise<RecipientLookupResult> {
  const res = await customerFetchWithRetry('/api/wallet/transfer/lookup', {
    method: 'POST',
    body: JSON.stringify({ identifier: identifier.trim() }),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    recipient: data?.recipient,
    code: data?.code,
    message: String(data?.message || (res.ok ? 'Recipient found.' : 'Recipient not found.')),
  };
}

export async function executeWalletTransfer(params: {
  recipientId: string;
  amount: number;
  note?: string;
  pin: string;
  idempotencyKey: string;
}): Promise<TransferExecuteResult> {
  const res = await customerFetchWithRetry('/api/wallet/transfer', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    duplicate: Boolean(data?.duplicate),
    reference: data?.reference,
    amount: data?.amount,
    fee: data?.fee ?? 0,
    note: data?.note,
    senderPreviousBalance: data?.senderPreviousBalance,
    senderNewBalance: data?.senderNewBalance,
    receiverName: data?.receiverName,
    receiverUid: data?.receiverUid,
    balanceVersion: Number(data?.balanceVersion || 0) || undefined,
    code: data?.code,
    message: String(data?.message || (res.ok ? 'Transfer successful.' : 'Transfer failed.')),
  };
}

export async function executeWalletSwap(params: {
  direction: 'vtu_to_easybuy' | 'easybuy_to_vtu';
  amount: number;
  pin: string;
  idempotencyKey: string;
}): Promise<SwapExecuteResult> {
  const res = await customerFetchWithRetry('/api/wallet/swap', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    duplicate: Boolean(data?.duplicate),
    reference: data?.reference,
    direction: data?.direction,
    amount: data?.amount,
    rate: data?.rate ?? 1,
    fee: data?.fee ?? 0,
    fromWallet: data?.fromWallet,
    toWallet: data?.toWallet,
    vtuBefore: data?.vtuBefore,
    vtuAfter: data?.vtuAfter,
    easyBuyBefore: data?.easyBuyBefore,
    easyBuyAfter: data?.easyBuyAfter,
    autoDeductApplied: Number(data?.autoDeductApplied || 0),
    balanceVersion: Number(data?.balanceVersion || 0) || undefined,
    code: data?.code,
    message: String(data?.message || (res.ok ? 'Swap successful.' : 'Swap failed.')),
  };
}

export async function fetchServerInAppNotifications(): Promise<
  Array<{
    id: string;
    title: string;
    message: string;
    time: string;
    read: boolean;
    type?: string;
  }>
> {
  try {
    const res = await customerFetchWithRetry('/api/wallet/notifications', { method: 'GET' });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as any;
    return Array.isArray(data?.notifications) ? data.notifications : [];
  } catch {
    return [];
  }
}

export async function adminFetchWalletSettings(): Promise<{
  success: boolean;
  settings: WalletTransferSwapSettings;
}> {
  const res = await fetch('/api/admin/wallet/settings', {
    method: 'GET',
    headers: getAdminHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    settings: data?.settings || DEFAULT_WALLET_SETTINGS,
  };
}

export async function adminSaveWalletSettings(
  payload: Partial<WalletTransferSwapSettings>
): Promise<{
  success: boolean;
  settings?: WalletTransferSwapSettings;
  message?: string;
}> {
  const res = await fetch('/api/admin/wallet/settings', {
    method: 'POST',
    headers: getAdminHeaders(),
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    settings: data?.settings,
    message: data?.message,
  };
}

export async function adminReverseWalletTransfer(
  reference: string,
  reason?: string
): Promise<{
  success: boolean;
  reference?: string;
  amount?: number;
  message: string;
}> {
  const res = await fetch('/api/admin/wallet/transfers/reverse', {
    method: 'POST',
    headers: getAdminHeaders(),
    body: JSON.stringify({ reference, reason }),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  return {
    success: Boolean(res.ok && data?.success),
    reference: data?.reference,
    amount: data?.amount,
    message: String(data?.message || (res.ok ? 'Transfer reversed.' : 'Reversal failed.')),
  };
}
