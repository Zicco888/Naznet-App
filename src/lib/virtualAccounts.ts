import { pb } from './pocketbaseClient';
import { buildStaffAuthHeaders } from './staffManagement';

export interface PaystackDvaDetails {
  bankName: string;
  accountNumber: string;
  accountName: string;
  bankId?: number | string | null;
}

export interface UserVirtualAccountsInfo {
  userId: string;
  fullName: string;
  email: string;
  phone: string;
  // Paystack Dedicated Virtual Account (1% capped ₦300 absorbed by Naznet when NAZNET_ABSORB_FEE=true)
  paystack_account_number: string;
  paystack_bank_name: string;
  paystack_account_name: string;
  paystack_bank_id?: number | string | null;
  paystack_customer_code?: string;
  paystackDVA?: PaystackDvaDetails | null;
  paystack_status: 'active' | 'pending' | 'unavailable' | 'failed';
  paystack_error?: string;
  updatedAt: string;
}

export function isLegacyTestDva(
  accountNumber?: string | null,
  bankName?: string | null,
  accountName?: string | null
): boolean {
  const acc = String(accountNumber || '').replace(/\s+/g, '').trim();
  const bank = String(bankName || '').trim().toLowerCase();
  const name = String(accountName || '').trim().toLowerCase();
  if (!acc && !bank && !name) return false;
  if (acc === '1238611546') return true;
  if (bank.includes('test bank') || bank === 'test-bank') return true;
  if (name.includes('test-managed') || name.includes('test managed')) return true;
  return false;
}

export function sanitizeVirtualAccountInfo(
  raw: UserVirtualAccountsInfo | null | undefined
): UserVirtualAccountsInfo | null {
  if (!raw) return null;
  if (isLegacyTestDva(raw.paystack_account_number, raw.paystack_bank_name, raw.paystack_account_name)) {
    return {
      ...raw,
      paystack_account_number: '',
      paystack_bank_name: '',
      paystack_account_name: '',
      paystack_bank_id: null,
      paystackDVA: null,
      paystack_status: raw.paystack_status === 'active' ? 'pending' : raw.paystack_status,
    };
  }
  const acc = String(raw.paystack_account_number || '').trim();
  const bank = String(raw.paystack_bank_name || '').trim();
  const name = String(raw.paystack_account_name || '').trim();
  return {
    ...raw,
    paystack_account_number: acc,
    paystack_bank_name: bank,
    paystack_account_name: name,
    paystackDVA: acc
      ? raw.paystackDVA && !isLegacyTestDva(raw.paystackDVA.accountNumber, raw.paystackDVA.bankName, raw.paystackDVA.accountName)
        ? raw.paystackDVA
        : {
            bankName: bank || 'Wema Bank',
            accountNumber: acc,
            accountName: name,
            bankId: raw.paystack_bank_id ?? null,
          }
      : null,
  };
}

export interface VirtualAccountDeposit {
  id: string;
  userId: string;
  userName?: string;
  userPhone?: string;
  method: 'Paystack';
  channel?: 'bank_transfer' | 'card';
  grossAmount: number;
  fee: number;
  gatewayFee?: number;
  feeAbsorbed?: boolean;
  netAmount: number;
  status: 'success' | 'pending' | 'failed';
  reference: string;
  paystack_ref?: string;
  accountNumber: string;
  bankName: string;
  sourceBank?: string;
  createdAt: string;
}

export interface MyVirtualAccountsSnapshot {
  account: UserVirtualAccountsInfo;
  dvaAvailable: boolean;
  walletBalance: number;
  paystackDeposits: VirtualAccountDeposit[];
  recentDeposits: VirtualAccountDeposit[];
  pendingDeposits?: VirtualAccountDeposit[];
  paystackConfigured: boolean;
  paystackPublicKey: string;
  isTestMode: boolean;
  naznetAbsorbFee: boolean;
}

function getPbUserBearerToken(): string {
  try {
    return String(pb?.authStore?.token || '').trim();
  } catch {
    return '';
  }
}

function getUserAuthHeaders(): Record<string, string> {
  const token = getPbUserBearerToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/**
 * Called right after user registration (non-blocking) or if Paystack DVA is missing.
 */
export async function provisionMyVirtualAccounts(userHint?: {
  userId?: string;
  fullName?: string;
  email?: string;
  phone?: string;
  manualRetry?: boolean;
}): Promise<UserVirtualAccountsInfo | null> {
  const token = getPbUserBearerToken();
  if (!token) return null;
  try {
    const res = await fetch('/api/virtual-accounts/provision', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify(userHint || {}),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return sanitizeVirtualAccountInfo(data?.account || null);
  } catch {
    return null;
  }
}

/**
 * Fetches current user's Paystack Dedicated Virtual Account, live balance, and recent deposits.
 */
export async function fetchMyVirtualAccountsSnapshot(): Promise<MyVirtualAccountsSnapshot | null> {
  const token = getPbUserBearerToken();
  if (!token) return null;
  try {
    const res = await fetch('/api/virtual-accounts/me', {
      method: 'GET',
      headers: getUserAuthHeaders(),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const cleanedAccount = sanitizeVirtualAccountInfo(data?.account);
    if (!data?.success || !cleanedAccount) return null;
    return {
      account: cleanedAccount,
      dvaAvailable: data.dvaAvailable !== false,
      walletBalance: Number(data.walletBalance ?? 0) || 0,
      paystackDeposits: Array.isArray(data.paystackDeposits) ? data.paystackDeposits : [],
      recentDeposits: Array.isArray(data.recentDeposits) ? data.recentDeposits : [],
      pendingDeposits: Array.isArray(data.pendingDeposits) ? data.pendingDeposits : [],
      paystackConfigured: Boolean(data.paystackConfigured),
      paystackPublicKey: String(data.paystackPublicKey || ''),
      isTestMode: false,
      naznetAbsorbFee: data.naznetAbsorbFee !== false,
    };
  } catch {
    return null;
  }
}

export type PaystackCheckoutChannel = 'card' | 'ussd' | 'bank' | 'bank_transfer' | 'all';

/**
 * Initializes a Paystack LIVE Checkout session via the server (uses server-side LIVE PAYSTACK_SECRET_KEY).
 */
export async function initializePaystackCardPayment(
  amount: number,
  channel: PaystackCheckoutChannel = 'card'
): Promise<{
  success: boolean;
  message?: string;
  reference?: string;
  accessCode?: string;
  authorizationUrl?: string;
  publicKey?: string;
  email?: string;
  amount?: number;
  amountKobo?: number;
  channels?: string[];
  isTestMode?: boolean;
}> {
  const token = getPbUserBearerToken();
  if (!token) {
    return { success: false, message: 'Please sign in first.' };
  }
  try {
    const res = await fetch('/api/paystack/card/initialize', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify({ amount, channel }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success) {
      return {
        success: true,
        reference: String(data.reference || ''),
        accessCode: String(data.accessCode || ''),
        authorizationUrl: String(data.authorizationUrl || ''),
        publicKey: String(data.publicKey || ''),
        email: String(data.email || ''),
        amount: Number(data.amount ?? amount),
        amountKobo: Number(data.amountKobo ?? amount * 100),
        channels: Array.isArray(data.channels) ? data.channels : undefined,
        isTestMode: false,
      };
    }
    return {
      success: false,
      message: String(data?.message || 'Could not start Paystack payment.'),
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error starting Paystack payment.',
    };
  }
}

/**
 * Verifies a completed Paystack payment on the server and credits the user's wallet idempotently.
 */
export async function verifyPaystackCardPayment(reference: string): Promise<{
  success: boolean;
  alreadyCredited?: boolean;
  amount?: number;
  reference?: string;
  newBalance?: number;
  message?: string;
}> {
  const token = getPbUserBearerToken();
  if (!token) {
    return { success: false, message: 'Please sign in first.' };
  }
  try {
    const res = await fetch('/api/paystack/card/verify', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify({ reference }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success) {
      return {
        success: true,
        alreadyCredited: Boolean(data.alreadyCredited),
        amount: Number(data.amount ?? 0),
        reference: String(data.reference || reference),
        newBalance: typeof data.newBalance === 'number' ? data.newBalance : undefined,
        message: String(data.message || 'Payment Successful - Naznet Balance Updated'),
      };
    }
    return {
      success: false,
      message: String(data?.message || 'Payment Not Verified - Contact Support'),
    };
  } catch {
    return {
      success: false,
      message: 'Payment Not Verified - Contact Support',
    };
  }
}

export async function fetchAdminVirtualAccountsMap(): Promise<{
  accounts: Record<string, UserVirtualAccountsInfo>;
  recentDeposits: VirtualAccountDeposit[];
}> {
  try {
    const res = await fetch('/api/admin/virtual-accounts', {
      method: 'GET',
      headers: buildStaffAuthHeaders({ Accept: 'application/json' }),
    });
    if (!res.ok) return { accounts: {}, recentDeposits: [] };
    const data = await res.json();
    return {
      accounts: data?.accounts && typeof data.accounts === 'object' ? data.accounts : {},
      recentDeposits: Array.isArray(data?.recentDeposits) ? data.recentDeposits : [],
    };
  } catch {
    return { accounts: {}, recentDeposits: [] };
  }
}

export async function adminRegenerateUserVirtualAccount(params: {
  userId: string;
  fullName?: string;
  email?: string;
  phone?: string;
}): Promise<{ success: boolean; message: string; account?: UserVirtualAccountsInfo }> {
  try {
    const res = await fetch(
      `/api/admin/virtual-accounts/regenerate/${encodeURIComponent(params.userId)}`,
      {
        method: 'POST',
        headers: buildStaffAuthHeaders({
          'Content-Type': 'application/json',
          Accept: 'application/json',
        }),
        body: JSON.stringify({
          fullName: params.fullName,
          email: params.email,
          phone: params.phone,
        }),
      }
    );
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      message: String(data?.message || (res.ok ? 'Paystack account regenerated' : 'Regeneration failed')),
      account: data?.account,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error regenerating Paystack account.',
    };
  }
}

export interface LookedUpNaznetRecipient {
  id: string;
  name: string;
  accountNumber: string;
  bankName: string;
  matchedBy?: 'paystack_account_number' | 'account_number' | 'phone';
}

export async function fetchPaystackMode(): Promise<{
  isTestMode: boolean;
  paystackConfigured: boolean;
  paystackPublicKey: string;
  naznetAbsorbFee: boolean;
}> {
  try {
    const res = await fetch('/api/virtual-accounts/mode', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return { isTestMode: false, paystackConfigured: false, paystackPublicKey: '', naznetAbsorbFee: true };
    }
    const data = await res.json();
    return {
      isTestMode: false,
      paystackConfigured: data?.paystackConfigured === true,
      paystackPublicKey: String(data?.paystackPublicKey || ''),
      naznetAbsorbFee: data?.naznetAbsorbFee !== false,
    };
  } catch {
    return { isTestMode: false, paystackConfigured: false, paystackPublicKey: '', naznetAbsorbFee: true };
  }
}

export async function lookupNaznetRecipient(query: string): Promise<{
  found: boolean;
  isSelf?: boolean;
  message?: string;
  recipient?: LookedUpNaznetRecipient;
}> {
  const token = getPbUserBearerToken();
  if (!token) {
    return { found: false, message: 'Please sign in first.' };
  }
  try {
    const res = await fetch(
      `/api/wallet/lookup-recipient?query=${encodeURIComponent(query.trim())}`,
      {
        method: 'GET',
        headers: getUserAuthHeaders(),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.found && data?.recipient) {
      return { found: true, recipient: data.recipient };
    }
    return {
      found: false,
      isSelf: Boolean(data?.isSelf),
      message: String(data?.message || 'User not found'),
    };
  } catch (err: any) {
    return { found: false, message: err?.message || 'Lookup failed. Please try again.' };
  }
}

export async function executeServerP2PTransfer(params: {
  recipientQuery: string;
  recipientId?: string;
  amount: number;
  idempotencyKey?: string;
}): Promise<{
  success: boolean;
  message?: string;
  reference?: string;
  amount?: number;
  fee?: number;
  newBalance?: number;
  recipient?: { id?: string; name: string; accountNumber: string; bankName?: string };
  isTestMode?: boolean;
}> {
  const token = getPbUserBearerToken();
  if (!token) {
    return { success: false, message: 'Please sign in first.' };
  }
  try {
    const res = await fetch('/api/wallet/p2p-transfer', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success) {
      return {
        success: true,
        reference: String(data.reference || ''),
        amount: Number(data.amount ?? params.amount),
        fee: Number(data.fee ?? 0),
        newBalance: typeof data.newBalance === 'number' ? data.newBalance : undefined,
        recipient: data.recipient,
        isTestMode: false,
      };
    }
    return {
      success: false,
      message: String(data?.message || 'Transfer failed. Please try again.'),
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error while processing transfer.',
    };
  }
}

export interface PaystackWebhookLogEntry {
  id: string;
  provider: 'paystack';
  source_path: string;
  event: string;
  status: string;
  outcome:
    | 'credited'
    | 'duplicate'
    | 'ignored'
    | 'invalid_signature'
    | 'missing_signature'
    | 'unmatched_user'
    | 'invalid_payload'
    | 'error';
  signature_valid: boolean;
  reference: string;
  session_id: string;
  account_number: string;
  account_name: string;
  amount_naira: number;
  http_status: number;
  error_message: string;
  headers_json: string;
  raw_body: string;
  received_at: string;
}

export async function adminFetchWebhookLogs(): Promise<{
  success: boolean;
  logs: PaystackWebhookLogEntry[];
  webhookUrls: string[];
  pbCollectionAvailable: boolean;
  paystackSecretConfigured: boolean;
  paystackWebhookSecretConfigured: boolean;
  message?: string;
}> {
  try {
    const res = await fetch('/api/admin/paystack/webhook-logs', {
      method: 'GET',
      headers: buildStaffAuthHeaders({ Accept: 'application/json' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        logs: [],
        webhookUrls: [],
        pbCollectionAvailable: false,
        paystackSecretConfigured: false,
        paystackWebhookSecretConfigured: false,
        message: String(data?.message || 'Could not load Paystack webhook logs.'),
      };
    }
    return {
      success: true,
      logs: Array.isArray(data.logs) ? data.logs : [],
      webhookUrls: Array.isArray(data.webhookUrls) ? data.webhookUrls : [],
      pbCollectionAvailable: Boolean(data.pbCollectionAvailable),
      paystackSecretConfigured: Boolean(data.paystackSecretConfigured),
      paystackWebhookSecretConfigured: Boolean(data.paystackWebhookSecretConfigured),
    };
  } catch (err: any) {
    return {
      success: false,
      logs: [],
      webhookUrls: [],
      pbCollectionAvailable: false,
      paystackSecretConfigured: false,
      paystackWebhookSecretConfigured: false,
      message: err?.message || 'Network error loading webhook logs.',
    };
  }
}

export async function adminReconcilePaystack(params?: {
  reference?: string;
  sessionId?: string;
  accountNumber?: string;
  scanRecentDva?: boolean;
}): Promise<{
  success: boolean;
  message: string;
  verifiedCount?: number;
  creditedCount?: number;
  alreadyCreditedCount?: number;
  unmatchedCount?: number;
  failedCount?: number;
  details?: Array<{
    reference: string;
    sessionId?: string;
    amount?: number;
    accountNumber?: string;
    outcome: string;
    message: string;
  }>;
}> {
  try {
    const res = await fetch('/api/admin/paystack/reconcile', {
      method: 'POST',
      headers: buildStaffAuthHeaders({
        'Content-Type': 'application/json',
        Accept: 'application/json',
      }),
      body: JSON.stringify(params || {}),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      message: String(data?.message || (res.ok ? 'Reconciliation complete.' : 'Reconciliation failed.')),
      verifiedCount: data?.verifiedCount,
      creditedCount: data?.creditedCount,
      alreadyCreditedCount: data?.alreadyCreditedCount,
      unmatchedCount: data?.unmatchedCount,
      failedCount: data?.failedCount,
      details: Array.isArray(data?.details) ? data.details : [],
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error reconciling with Paystack.',
    };
  }
}

export async function adminManualCreditWallet(params: {
  userId?: string;
  accountNumber?: string;
  accountName?: string;
  amount: number;
  reference?: string;
  sessionId?: string;
  reason?: string;
}): Promise<{
  success: boolean;
  alreadyCredited?: boolean;
  newBalance?: number;
  message: string;
}> {
  try {
    const res = await fetch('/api/admin/paystack/manual-credit', {
      method: 'POST',
      headers: buildStaffAuthHeaders({
        'Content-Type': 'application/json',
        Accept: 'application/json',
      }),
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      alreadyCredited: Boolean(data?.alreadyCredited),
      newBalance: typeof data?.newBalance === 'number' ? data.newBalance : undefined,
      message: String(data?.message || (res.ok ? 'Wallet credited.' : 'Manual credit failed.')),
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error crediting wallet.',
    };
  }
}

export async function verifyMyPendingFunding(params?: {
  reference?: string;
}): Promise<{
  success: boolean;
  creditedCount?: number;
  alreadyCreditedCount?: number;
  creditedAmount?: number;
  walletBalance?: number;
  message: string;
}> {
  const token = getPbUserBearerToken();
  if (!token) {
    return { success: false, message: 'Please sign in first.' };
  }
  try {
    const res = await fetch('/api/paystack/verify-funding', {
      method: 'POST',
      headers: getUserAuthHeaders(),
      body: JSON.stringify(params || {}),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      creditedCount: Number(data?.creditedCount ?? 0),
      alreadyCreditedCount: Number(data?.alreadyCreditedCount ?? 0),
      creditedAmount: Number(data?.creditedAmount ?? 0),
      walletBalance: typeof data?.walletBalance === 'number' ? data.walletBalance : undefined,
      message: String(data?.message || 'Could not verify funding right now.'),
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error verifying funding.',
    };
  }
}
