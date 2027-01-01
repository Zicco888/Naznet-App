import type { Express, Request, Response } from 'express';
import crypto from 'node:crypto';

export interface MonnifyAccountInfo {
  userId: string;
  accountNumber: string;
  bankName: string;
  accountName: string;
  accountReference: string;
  contractCode?: string;
  status: 'active' | 'pending' | 'not_configured' | 'error';
  error?: string;
  updatedAt: string;
}

export interface MonnifyEasyBuyLedgerEntry {
  id: string;
  userId: string;
  type:
    | 'monnify_deposit'
    | 'down_payment'
    | 'installment_payment'
    | 'easybuy_refund'
    | 'admin_credit'
    | 'swap_in'
    | 'swap_out'
    | 'swap_reversal';
  direction: 'credit' | 'debit';
  amount: number;
  balanceAfter: number;
  reference: string;
  orderId?: string;
  appId?: string;
  description: string;
  sourceBank?: string;
  createdAt: string;
}

interface MonnifyEasyBuyWalletRecord {
  userId: string;
  balance: number;
  account?: MonnifyAccountInfo;
  updatedAt: string;
}

interface MonnifyStorePayload {
  wallets: Record<string, MonnifyEasyBuyWalletRecord>;
  ledger: MonnifyEasyBuyLedgerEntry[];
  processedRefs: string[];
}

export interface ServerUserSaleCredit {
  totalApprovedCredit: number;
  goodsTakenTotal: number;
  totalPaid: number;
  easyBuyBalance: number;
  remainingGoodsPayment: number;
  goodsCreditAvailable: number;
  pendingReservedTotal?: number;
  stars: number;
  starLevel?: string;
  balanceVersion?: number;
  eligible: boolean;
  activeOrdersCount: number;
  pendingAppsCount: number;
  totalPaidWeeks: number;
  totalWeeks: number;
  orders: any[];
}

export interface MonnifyEasyBuyDeps {
  pocketbaseUpstream: string;
  resolveServerPbSuperuserToken: (req: Request, allowIncomingHeader?: boolean) => Promise<string | null>;
  resolveAuthenticatedPbUser: (req: Request) => Promise<{
    id: string;
    uid: string;
    name: string;
    phone: string;
    email: string;
    walletBalance: number;
    role: string;
    isFrozen: boolean;
    token: string;
  } | null>;
  getGoodsSummaryForUser: (
    userId: string,
    suToken: string | null,
    userToken?: string
  ) => Promise<ServerUserSaleCredit>;
  onMonnifyDepositCheckAutoDeduct: (
    params: {
      userId: string;
      amount: number;
      reference: string;
      sourceBank?: string;
    },
    suToken: string | null
  ) => Promise<{ autoDeductApplied: number; updatedOrderIds: string[] }>;
}

const MONNIFY_SETTING_KEY = 'naznet_monnify_easybuy_v1';

let monnifyStore: MonnifyStorePayload = {
  wallets: {},
  ledger: [],
  processedRefs: [],
};
let monnifyPbRecordId: string | null = null;
let monnifyLoadedFromPb = false;
const processingMonnifyRefs = new Set<string>();
const inFlightMonnifyProvision = new Map<string, Promise<MonnifyAccountInfo>>();

let cachedMonnifyToken: { token: string; expiresAtMs: number } | null = null;

function getMonnifyApiKey(): string {
  return String(process.env.MONNIFY_API_KEY || '').trim();
}

function getMonnifySecretKey(): string {
  return String(process.env.MONNIFY_SECRET_KEY || '').trim();
}

function getMonnifyContractCode(): string {
  return String(process.env.MONNIFY_CONTRACT_CODE || '').trim();
}

function getMonnifyBaseUrl(): string {
  const raw = String(process.env.MONNIFY_BASE_URL || 'https://api.monnify.com').trim();
  return raw.replace(/\/+$/, '') || 'https://api.monnify.com';
}

function getMonnifyWebhookSecret(): string {
  return String(process.env.MONNIFY_WEBHOOK_SECRET || process.env.MONNIFY_SECRET_KEY || '').trim();
}

export function isMonnifyConfigured(): boolean {
  return Boolean(getMonnifyApiKey() && getMonnifySecretKey() && getMonnifyContractCode());
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const cleanA = String(a || '').trim().toLowerCase();
  const cleanB = String(b || '').trim().toLowerCase();
  if (!cleanA || !cleanB || cleanA.length !== cleanB.length) return false;
  return crypto.timingSafeEqual(Buffer.from(cleanA, 'utf8'), Buffer.from(cleanB, 'utf8'));
}

async function loadMonnifyStoreFromPb(pbUpstream: string, suToken: string | null): Promise<void> {
  if (monnifyLoadedFromPb || !suToken) return;
  monnifyLoadedFromPb = true;
  try {
    const res = await fetch(
      `${pbUpstream}/api/collections/easybuy_settings/records?perPage=50`,
      { headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` } }
    );
    if (!res.ok) return;
    const data = (await res.json().catch(() => ({}))) as any;
    const items = Array.isArray(data?.items) ? data.items : [];
    const doc = items.find((r: any) => String(r?.settingKey || '') === MONNIFY_SETTING_KEY);
    if (doc && typeof doc.settingsJson === 'string' && doc.settingsJson.trim()) {
      monnifyPbRecordId = String(doc.id || '');
      const parsed = JSON.parse(doc.settingsJson);
      if (parsed && typeof parsed === 'object') {
        monnifyStore = {
          wallets: parsed.wallets && typeof parsed.wallets === 'object' ? parsed.wallets : {},
          ledger: Array.isArray(parsed.ledger) ? parsed.ledger.slice(0, 1000) : [],
          processedRefs: Array.isArray(parsed.processedRefs) ? parsed.processedRefs.slice(-2000) : [],
        };
      }
    }
  } catch {
    // non-fatal
  }
}

async function saveMonnifyStoreToPb(pbUpstream: string, suToken: string | null): Promise<void> {
  if (!suToken) return;
  try {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${suToken}`,
    };
    const trimmed: MonnifyStorePayload = {
      wallets: monnifyStore.wallets,
      ledger: monnifyStore.ledger.slice(0, 1000),
      processedRefs: monnifyStore.processedRefs.slice(-2000),
    };
    const payload = {
      settingKey: MONNIFY_SETTING_KEY,
      settingsJson: JSON.stringify(trimmed),
      updatedBy: 'MonnifyEasyBuy',
    };
    if (monnifyPbRecordId) {
      const patchRes = await fetch(
        `${pbUpstream}/api/collections/easybuy_settings/records/${encodeURIComponent(monnifyPbRecordId)}`,
        { method: 'PATCH', headers, body: JSON.stringify(payload) }
      ).catch(() => null);
      if (patchRes?.ok) return;
    }
    const createRes = await fetch(`${pbUpstream}/api/collections/easybuy_settings/records`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    }).catch(() => null);
    if (createRes?.ok) {
      const created = (await createRes.json().catch(() => ({}))) as any;
      if (created?.id) monnifyPbRecordId = String(created.id);
    }
  } catch {
    // non-fatal
  }
}

async function syncUserEasyBuyFieldsToPb(
  pbUpstream: string,
  userId: string,
  fields: Record<string, any>,
  suToken: string | null
): Promise<boolean> {
  if (!suToken || !userId) return false;
  try {
    const res = await fetch(
      `${pbUpstream}/api/collections/users/records/${encodeURIComponent(userId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        },
        body: JSON.stringify(fields),
        cache: 'no-store',
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

async function fetchUserRecordFromPb(
  pbUpstream: string,
  userId: string,
  suToken: string | null,
  userToken?: string
): Promise<any | null> {
  const authTok = suToken || userToken || '';
  if (!authTok || !userId) return null;
  try {
    const res = await fetch(
      `${pbUpstream}/api/collections/users/records/${encodeURIComponent(userId)}`,
      {
        headers: { Accept: 'application/json', Authorization: `Bearer ${authTok}` },
        cache: 'no-store',
      }
    );
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function getMonnifyEasyBuyLedgerSnapshotForAudit(
  pbUpstream: string,
  suToken: string | null
): Promise<{
  wallets: Record<string, { balance: number; updatedAt: string }>;
  ledger: MonnifyEasyBuyLedgerEntry[];
}> {
  await loadMonnifyStoreFromPb(pbUpstream, suToken);
  const walletsCopy: Record<string, { balance: number; updatedAt: string }> = {};
  for (const [uid, rec] of Object.entries(monnifyStore.wallets || {})) {
    walletsCopy[uid] = {
      balance: Math.max(0, Math.round(Number(rec?.balance || 0))),
      updatedAt: String(rec?.updatedAt || ''),
    };
  }
  return {
    wallets: walletsCopy,
    ledger: Array.isArray(monnifyStore.ledger) ? [...monnifyStore.ledger] : [],
  };
}

/**
 * Authoritative EasyBuy Wallet Balance reader (Wallet 2 ONLY).
 * Single Source of Truth: PocketBase `users.easybuy_balance`.
 * NEVER returns a stale cached `monnifyStore` balance when `users.easybuy_balance` exists.
 * NEVER reads `users.wallet_balance` (Naznet VTU Wallet) or Paystack deposits.
 */
export async function getServerUserEasyBuyBalance(
  pbUpstream: string,
  userId: string,
  suToken: string | null,
  userToken?: string
): Promise<{
  balance: number;
  monnifyAccount: MonnifyAccountInfo | null;
  recentLedger: MonnifyEasyBuyLedgerEntry[];
  updatedAt: string;
  balanceVersion: number;
}> {
  await loadMonnifyStoreFromPb(pbUpstream, suToken);
  const userRow = await fetchUserRecordFromPb(pbUpstream, userId, suToken, userToken);
  let wallet = monnifyStore.wallets[userId];

  const hasAuthoritativeDbBal =
    userRow &&
    userRow.easybuy_balance !== undefined &&
    userRow.easybuy_balance !== null &&
    userRow.easybuy_balance !== '' &&
    Number.isFinite(Number(userRow.easybuy_balance));
  const dbBal = hasAuthoritativeDbBal
    ? Math.max(0, Math.round(Number(userRow.easybuy_balance)))
    : null;

  const accNum = String(userRow?.monnify_account_number || '').trim();
  const pbAccount: MonnifyAccountInfo | undefined = accNum
    ? {
        userId,
        accountNumber: accNum,
        bankName: String(userRow.monnify_bank_name || 'Moniepoint / Wema Bank').trim(),
        accountName: String(userRow.monnify_account_name || userRow.full_name || userRow.name || 'Naznet EasyBuy').trim(),
        accountReference: String(userRow.monnify_account_ref || `NAZ-EB-${userId}`).trim(),
        status: 'active',
        updatedAt: new Date().toISOString(),
      }
    : undefined;

  if (dbBal !== null) {
    // Always align cached wallet record to authoritative PocketBase `users.easybuy_balance`
    const drifted = !wallet || Math.round(Number(wallet.balance || 0)) !== dbBal;
    wallet = {
      userId,
      balance: dbBal,
      account: wallet?.account || pbAccount,
      updatedAt: String(userRow.updated || new Date().toISOString()),
    };
    monnifyStore.wallets[userId] = wallet;
    if (drifted && suToken) {
      saveMonnifyStoreToPb(pbUpstream, suToken).catch(() => {});
    }
  } else if (!wallet && pbAccount) {
    wallet = {
      userId,
      balance: 0,
      account: pbAccount,
      updatedAt: new Date().toISOString(),
    };
    monnifyStore.wallets[userId] = wallet;
  }

  const balance = dbBal !== null ? dbBal : Math.max(0, Math.round(Number(wallet?.balance || 0)));
  const recentLedger = monnifyStore.ledger
    .filter((entry) => entry.userId === userId)
    .slice(0, 30);

  return {
    balance,
    monnifyAccount: wallet?.account || pbAccount || null,
    recentLedger,
    updatedAt: wallet?.updatedAt || new Date().toISOString(),
    balanceVersion: Date.now(),
  };
}

const userEasyBuyWalletLocks = new Map<string, Promise<any>>();

/**
 * Atomic EasyBuy Balance debit/credit (Wallet 2 ONLY), serialized per user.
 * Strictly isolated from Wallet 1 (`users.wallet_balance`).
 */
export async function applyServerUserEasyBuyBalanceTransaction(
  pbUpstream: string,
  params: {
    userId: string;
    delta: number; // positive = credit, negative = debit
    type: MonnifyEasyBuyLedgerEntry['type'];
    reference: string;
    description: string;
    orderId?: string;
    appId?: string;
    sourceBank?: string;
  },
  suToken: string | null
): Promise<{ ok: boolean; newBalance: number; balanceVersion?: number; error?: string }> {
  const prev = userEasyBuyWalletLocks.get(params.userId) || Promise.resolve();
  const run = prev
    .catch(() => {})
    .then(async () => {
      await loadMonnifyStoreFromPb(pbUpstream, suToken);
      const userRow = await fetchUserRecordFromPb(pbUpstream, params.userId, suToken);
      const hasDbBal =
        userRow &&
        userRow.easybuy_balance !== undefined &&
        userRow.easybuy_balance !== null &&
        userRow.easybuy_balance !== '' &&
        Number.isFinite(Number(userRow.easybuy_balance));
      const cachedWallet = monnifyStore.wallets[params.userId];
      const currentBalance = hasDbBal
        ? Math.max(0, Math.round(Number(userRow.easybuy_balance)))
        : Math.max(0, Math.round(Number(cachedWallet?.balance || 0)));

      const current: MonnifyEasyBuyWalletRecord = {
        userId: params.userId,
        balance: currentBalance,
        account: cachedWallet?.account,
        updatedAt: cachedWallet?.updatedAt || new Date().toISOString(),
      };

      const roundedDelta = Math.round(Number(params.delta) || 0);
      if (roundedDelta === 0) {
        return { ok: true, newBalance: current.balance, balanceVersion: Date.now() };
      }

      if (roundedDelta < 0 && current.balance < Math.abs(roundedDelta)) {
        return {
          ok: false,
          newBalance: current.balance,
          balanceVersion: Date.now(),
          error: `Insufficient EasyBuy Balance (₦${current.balance.toLocaleString('en-NG')}). Please transfer to your Monnify EasyBuy Reserved Account.`,
        };
      }

      const nextBalance = Math.max(0, current.balance + roundedDelta);
      const nowIso = new Date().toISOString();

      // Persist authoritative PocketBase `users.easybuy_balance` FIRST before updating memory store
      if (suToken) {
        const pbOk = await syncUserEasyBuyFieldsToPb(
          pbUpstream,
          params.userId,
          { easybuy_balance: nextBalance },
          suToken
        );
        if (!pbOk) {
          return {
            ok: false,
            newBalance: current.balance,
            balanceVersion: Date.now(),
            error: 'Failed to update EasyBuy Balance on server. Please try again.',
          };
        }
      }

      monnifyStore.wallets[params.userId] = {
        ...current,
        balance: nextBalance,
        updatedAt: nowIso,
      };

      monnifyStore.ledger.unshift({
        id: `EB-LDG-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
        userId: params.userId,
        type: params.type,
        direction: roundedDelta >= 0 ? 'credit' : 'debit',
        amount: Math.abs(roundedDelta),
        balanceAfter: nextBalance,
        reference: params.reference,
        orderId: params.orderId,
        appId: params.appId,
        description: params.description,
        sourceBank: params.sourceBank,
        createdAt: nowIso,
      });

      if (monnifyStore.ledger.length > 1000) {
        monnifyStore.ledger = monnifyStore.ledger.slice(0, 1000);
      }

      await saveMonnifyStoreToPb(pbUpstream, suToken);

      return { ok: true, newBalance: nextBalance, balanceVersion: Date.now() };
    });

  userEasyBuyWalletLocks.set(params.userId, run);
  try {
    return await run;
  } finally {
    if (userEasyBuyWalletLocks.get(params.userId) === run) {
      userEasyBuyWalletLocks.delete(params.userId);
    }
  }
}

async function getMonnifyAccessToken(): Promise<string> {
  const now = Date.now();
  if (cachedMonnifyToken && cachedMonnifyToken.expiresAtMs > now + 60_000) {
    return cachedMonnifyToken.token;
  }

  const apiKey = getMonnifyApiKey();
  const secretKey = getMonnifySecretKey();
  if (!apiKey || !secretKey) {
    throw new Error('Monnify API credentials are not configured on backend.');
  }

  const basic = Buffer.from(`${apiKey}:${secretKey}`).toString('base64');
  const res = await fetch(`${getMonnifyBaseUrl()}/api/v1/auth/login`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      Accept: 'application/json',
    },
  });
  const data = (await res.json().catch(() => ({}))) as any;
  const accessToken = String(data?.responseBody?.accessToken || '').trim();
  const expiresInSec = Number(data?.responseBody?.expiresIn || 3600);
  if (!res.ok || !accessToken) {
    throw new Error(data?.responseMessage || `Monnify auth failed (HTTP ${res.status})`);
  }

  cachedMonnifyToken = {
    token: accessToken,
    expiresAtMs: now + Math.max(120, expiresInSec) * 1000,
  };
  return accessToken;
}

async function provisionMonnifyReservedAccount(
  pbUpstream: string,
  user: { id: string; name: string; email: string; phone: string },
  suToken: string | null
): Promise<MonnifyAccountInfo> {
  await loadMonnifyStoreFromPb(pbUpstream, suToken);

  const existing = monnifyStore.wallets[user.id]?.account;
  if (existing && existing.accountNumber && existing.status === 'active') {
    return existing;
  }

  if (!isMonnifyConfigured()) {
    return {
      userId: user.id,
      accountNumber: '',
      bankName: '',
      accountName: '',
      accountReference: `NAZ-EB-${user.id}`,
      status: 'not_configured',
      error: 'Monnify credentials not configured on server yet.',
      updatedAt: new Date().toISOString(),
    };
  }

  const running = inFlightMonnifyProvision.get(user.id);
  if (running) return running;

  const task = (async (): Promise<MonnifyAccountInfo> => {
    const accountReference = `NAZ-EB-${user.id}`;
    const safeEmail =
      user.email && user.email.includes('@')
        ? user.email
        : `${user.id.replace(/[^a-zA-Z0-9]/g, '') || 'member'}@naznet.app`;
    const safeName = `${String(user.name || 'Naznet Member').trim()} - EasyBuy`.slice(0, 80);

    try {
      const token = await getMonnifyAccessToken();
      const baseUrl = getMonnifyBaseUrl();

      // 1. Check if reserved account already exists for this reference
      const lookupRes = await fetch(
        `${baseUrl}/api/v2/bank-transfer/reserved-accounts/${encodeURIComponent(accountReference)}`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        }
      ).catch(() => null);

      let bodyData: any = null;
      if (lookupRes && lookupRes.ok) {
        const parsed = (await lookupRes.json().catch(() => ({}))) as any;
        if (parsed?.requestSuccessful && parsed?.responseBody) {
          bodyData = parsed.responseBody;
        }
      }

      // 2. Create reserved account if not found
      if (!bodyData) {
        const createRes = await fetch(`${baseUrl}/api/v2/bank-transfer/reserved-accounts`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            accountReference,
            accountName: safeName,
            currencyCode: 'NGN',
            contractCode: getMonnifyContractCode(),
            customerEmail: safeEmail,
            customerName: String(user.name || 'Naznet Member').trim() || 'Naznet Member',
            getAllAvailableBanks: true,
          }),
        });
        const createdJson = (await createRes.json().catch(() => ({}))) as any;
        if (!createRes.ok || !createdJson?.requestSuccessful) {
          throw new Error(
            createdJson?.responseMessage || `Monnify reserved account failed (HTTP ${createRes.status})`
          );
        }
        bodyData = createdJson.responseBody;
      }

      const accountsArr = Array.isArray(bodyData?.accounts) ? bodyData.accounts : [];
      const firstAcc = accountsArr[0] || {};
      const accountNumber = String(firstAcc.accountNumber || bodyData?.accountNumber || '').trim();
      const bankName = String(firstAcc.bankName || bodyData?.bankName || 'Moniepoint Microfinance Bank').trim();
      const accountName = String(firstAcc.accountName || bodyData?.accountName || safeName).trim();

      if (!accountNumber) {
        throw new Error('Monnify did not return an account number.');
      }

      const info: MonnifyAccountInfo = {
        userId: user.id,
        accountNumber,
        bankName,
        accountName,
        accountReference,
        contractCode: getMonnifyContractCode(),
        status: 'active',
        updatedAt: new Date().toISOString(),
      };

      const prevWallet = monnifyStore.wallets[user.id] || {
        userId: user.id,
        balance: 0,
        updatedAt: new Date().toISOString(),
      };
      monnifyStore.wallets[user.id] = {
        ...prevWallet,
        account: info,
        updatedAt: new Date().toISOString(),
      };

      await Promise.all([
        saveMonnifyStoreToPb(pbUpstream, suToken),
        syncUserEasyBuyFieldsToPb(
          pbUpstream,
          user.id,
          {
            monnify_account_number: accountNumber,
            monnify_bank_name: bankName,
            monnify_account_name: accountName,
            monnify_account_ref: accountReference,
          },
          suToken
        ),
      ]);

      return info;
    } catch (err: any) {
      return {
        userId: user.id,
        accountNumber: '',
        bankName: '',
        accountName: '',
        accountReference,
        status: 'error',
        error: err?.message || 'Unable to provision Monnify Reserved Account.',
        updatedAt: new Date().toISOString(),
      };
    } finally {
      inFlightMonnifyProvision.delete(user.id);
    }
  })();

  inFlightMonnifyProvision.set(user.id, task);
  return task;
}

export function registerMonnifyEasyBuyRoutes(app: Express, deps: MonnifyEasyBuyDeps): void {
  // 1. GET /api/easybuy/wallet/me — Wallet 2 (EasyBuy Balance via Monnify ONLY)
  app.get('/api/easybuy/wallet/me', async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const caller = await deps.resolveAuthenticatedPbUser(req);
      if (!caller) {
        res.status(401).json({ success: false, message: 'Authentication required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const [walletData, goodsSummary] = await Promise.all([
        getServerUserEasyBuyBalance(deps.pocketbaseUpstream, caller.id, suToken, caller.token),
        deps.getGoodsSummaryForUser(caller.id, suToken, caller.token),
      ]);

      let account = walletData.monnifyAccount;
      if ((!account || !account.accountNumber) && isMonnifyConfigured()) {
        account = await provisionMonnifyReservedAccount(
          deps.pocketbaseUpstream,
          {
            id: caller.id,
            name: caller.name,
            email: caller.email,
            phone: caller.phone,
          },
          suToken
        );
      }

      const balanceVersion = Date.now();
      const canonicalSaleCredit: ServerUserSaleCredit = {
        ...goodsSummary,
        easyBuyBalance: walletData.balance,
        balanceVersion,
      };

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        walletName: 'EasyBuy Balance',
        paymentProvider: 'Monnify',
        monnifyConfigured: isMonnifyConfigured(),
        easybuyBalance: walletData.balance,
        goodsCreditCap: canonicalSaleCredit.totalApprovedCredit,
        goodsCreditAvailable: canonicalSaleCredit.goodsCreditAvailable,
        goodsTaken: canonicalSaleCredit.goodsTakenTotal,
        remainingGoodsPayment: canonicalSaleCredit.remainingGoodsPayment,
        stars: canonicalSaleCredit.stars,
        starLevel: canonicalSaleCredit.starLevel,
        balanceVersion,
        updatedAt: walletData.updatedAt,
        eligible: canonicalSaleCredit.eligible,
        activeOrdersCount: canonicalSaleCredit.activeOrdersCount,
        pendingAppsCount: canonicalSaleCredit.pendingAppsCount,
        saleCredit: canonicalSaleCredit,
        monnifyAccount: account,
        recentLedger: walletData.recentLedger,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Unable to load EasyBuy wallet.',
      });
    }
  });

  // 2. POST /api/easybuy/wallet/provision — Create / refresh Monnify Reserved Account for EasyBuy
  app.post('/api/easybuy/wallet/provision', async (req: Request, res: Response) => {
    try {
      const caller = await deps.resolveAuthenticatedPbUser(req);
      if (!caller) {
        res.status(401).json({ success: false, message: 'Authentication required.' });
        return;
      }
      if (!isMonnifyConfigured()) {
        res.status(400).json({
          success: false,
          monnifyConfigured: false,
          message:
            'Monnify API keys are not configured yet on the backend (MONNIFY_API_KEY, MONNIFY_SECRET_KEY, MONNIFY_CONTRACT_CODE).',
        });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const account = await provisionMonnifyReservedAccount(
        deps.pocketbaseUpstream,
        {
          id: caller.id,
          name: caller.name,
          email: caller.email,
          phone: caller.phone,
        },
        suToken
      );
      if (account.status !== 'active') {
        res.status(502).json({
          success: false,
          monnifyConfigured: true,
          monnifyAccount: account,
          message: account.error || 'Could not provision Monnify Reserved Account.',
        });
        return;
      }
      res.json({
        success: true,
        monnifyConfigured: true,
        monnifyAccount: account,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to provision Monnify Reserved Account.',
      });
    }
  });

  // Helper to process an authenticated/verified Monnify payment event once (idempotent)
  async function creditMonnifyTransferOnce(params: {
    userId: string;
    amountPaid: number;
    reference: string;
    sourceBank?: string;
    suToken: string | null;
  }): Promise<{ duplicate: boolean; easybuyBalance: number; appliedToOrders: number }> {
    const cleanRef = String(params.reference || '').trim();
    if (!cleanRef) throw new Error('Missing Monnify transaction reference');

    await loadMonnifyStoreFromPb(deps.pocketbaseUpstream, params.suToken);
    if (monnifyStore.processedRefs.includes(cleanRef) || processingMonnifyRefs.has(cleanRef)) {
      const existing = await getServerUserEasyBuyBalance(
        deps.pocketbaseUpstream,
        params.userId,
        params.suToken
      );
      return { duplicate: true, easybuyBalance: existing.balance, appliedToOrders: 0 };
    }

    processingMonnifyRefs.add(cleanRef);
    try {
      const cleanAmt = Math.max(0, Math.round(Number(params.amountPaid) || 0));
      if (cleanAmt <= 0) {
        const cur = await getServerUserEasyBuyBalance(
          deps.pocketbaseUpstream,
          params.userId,
          params.suToken
        );
        return { duplicate: false, easybuyBalance: cur.balance, appliedToOrders: 0 };
      }

      // 1. Credit EasyBuy Balance (Wallet 2) ONLY
      const creditRes = await applyServerUserEasyBuyBalanceTransaction(
        deps.pocketbaseUpstream,
        {
          userId: params.userId,
          delta: cleanAmt,
          type: 'monnify_deposit',
          reference: cleanRef,
          sourceBank: params.sourceBank,
          description: `Monnify Bank Transfer ₦${cleanAmt.toLocaleString('en-NG')}${
            params.sourceBank ? ` (${params.sourceBank})` : ''
          }`,
        },
        params.suToken
      );

      monnifyStore.processedRefs.push(cleanRef);
      if (monnifyStore.processedRefs.length > 2000) {
        monnifyStore.processedRefs = monnifyStore.processedRefs.slice(-2000);
      }
      await saveMonnifyStoreToPb(deps.pocketbaseUpstream, params.suToken);

      // 2. Keep deposited funds in EasyBuy Balance; only auto-deduct if Auto-Deduct is ON AND an order is due now.
      const autoRes = await deps.onMonnifyDepositCheckAutoDeduct(
        {
          userId: params.userId,
          amount: cleanAmt,
          reference: cleanRef,
          sourceBank: params.sourceBank,
        },
        params.suToken
      );

      const after = await getServerUserEasyBuyBalance(
        deps.pocketbaseUpstream,
        params.userId,
        params.suToken
      );
      return {
        duplicate: false,
        easybuyBalance: after.balance ?? creditRes.newBalance,
        appliedToOrders: autoRes.autoDeductApplied,
      };
    } finally {
      processingMonnifyRefs.delete(cleanRef);
    }
  }

  // 3. POST /api/easybuy/wallet/verify-transfer — Manual check of Monnify Reserved Account transactions
  app.post('/api/easybuy/wallet/verify-transfer', async (req: Request, res: Response) => {
    try {
      const caller = await deps.resolveAuthenticatedPbUser(req);
      if (!caller) {
        res.status(401).json({ success: false, message: 'Authentication required.' });
        return;
      }
      if (!isMonnifyConfigured()) {
        res.status(400).json({
          success: false,
          monnifyConfigured: false,
          message: 'Monnify API keys are not configured on backend yet.',
        });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const accountRef = `NAZ-EB-${caller.id}`;
      const token = await getMonnifyAccessToken();
      const baseUrl = getMonnifyBaseUrl();

      const txRes = await fetch(
        `${baseUrl}/api/v1/bank-transfer/reserved-accounts/transactions?accountReference=${encodeURIComponent(
          accountRef
        )}&page=0&size=20`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        }
      );
      const txJson = (await txRes.json().catch(() => ({}))) as any;
      if (!txRes.ok || !txJson?.requestSuccessful) {
        res.status(502).json({
          success: false,
          message: txJson?.responseMessage || 'Could not query Monnify reserved account transactions.',
        });
        return;
      }

      const content = Array.isArray(txJson?.responseBody?.content)
        ? txJson.responseBody.content
        : [];
      let creditedCount = 0;
      let totalNewCredit = 0;

      for (const tx of content) {
        const statusUpper = String(tx?.paymentStatus || '').toUpperCase();
        const ref = String(tx?.transactionReference || tx?.paymentReference || '').trim();
        const amt = Number(tx?.amountPaid ?? tx?.amount ?? 0);
        if (statusUpper !== 'PAID' || !ref || amt <= 0) continue;
        const result = await creditMonnifyTransferOnce({
          userId: caller.id,
          amountPaid: amt,
          reference: ref,
          sourceBank: String(tx?.paymentSourceInformation?.[0]?.bankName || 'Bank Transfer'),
          suToken,
        });
        if (!result.duplicate) {
          creditedCount += 1;
          totalNewCredit += Math.round(amt);
        }
      }

      const [walletAfter, summaryAfter] = await Promise.all([
        getServerUserEasyBuyBalance(deps.pocketbaseUpstream, caller.id, suToken, caller.token),
        deps.getGoodsSummaryForUser(caller.id, suToken, caller.token),
      ]);

      const canonicalSaleCredit: ServerUserSaleCredit = {
        ...summaryAfter,
        easyBuyBalance: walletAfter.balance,
      };

      res.json({
        success: true,
        creditedCount,
        totalNewCredit,
        easybuyBalance: walletAfter.balance,
        goodsCreditCap: canonicalSaleCredit.totalApprovedCredit,
        goodsCreditAvailable: canonicalSaleCredit.goodsCreditAvailable,
        goodsTaken: canonicalSaleCredit.goodsTakenTotal,
        remainingGoodsPayment: canonicalSaleCredit.remainingGoodsPayment,
        saleCredit: canonicalSaleCredit,
        message:
          creditedCount > 0
            ? `Confirmed ₦${totalNewCredit.toLocaleString('en-NG')} Monnify Bank Transfer! ₦${totalNewCredit.toLocaleString('en-NG')} added to EasyBuy Balance.`
            : 'No new Monnify Bank Transfer detected yet. If you just sent it, wait a moment and check again.',
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to verify Monnify transfer.',
      });
    }
  });

  // 4. POST /api/webhook/monnify — Monnify Webhook (EasyBuy Balance ONLY — NEVER touches Naznet Balance)
  app.post('/api/webhook/monnify', async (req: Request, res: Response) => {
    try {
      const secret = getMonnifyWebhookSecret();
      const signature = String(req.headers['monnify-signature'] || '').trim();
      const rawBody: Buffer | undefined = (req as any).rawBody;

      if (!secret || !signature || !rawBody) {
        res.status(401).json({ success: false, message: 'Unauthorized Monnify webhook signature.' });
        return;
      }

      const expectedSig = crypto
        .createHmac('sha512', secret)
        .update(rawBody)
        .digest('hex');

      if (!timingSafeHexEqual(signature, expectedSig)) {
        res.status(401).json({ success: false, message: 'Invalid Monnify webhook signature.' });
        return;
      }

      const payload = req.body || {};
      const eventType = String(payload?.eventType || '').toUpperCase();
      const eventData = payload?.eventData || payload;
      const paymentStatus = String(eventData?.paymentStatus || '').toUpperCase();

      if (
        eventType !== 'SUCCESSFUL_TRANSACTION' &&
        paymentStatus !== 'PAID'
      ) {
        res.status(200).json({ success: true, ignored: true });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadMonnifyStoreFromPb(deps.pocketbaseUpstream, suToken);

      const acctRef = String(
        eventData?.product?.reference ||
          eventData?.accountReference ||
          eventData?.paymentReference ||
          ''
      ).trim();
      const destAcctNum = String(
        eventData?.destinationAccountInformation?.accountNumber || ''
      ).trim();

      let targetUserId = '';
      if (acctRef.startsWith('NAZ-EB-')) {
        targetUserId = acctRef.slice('NAZ-EB-'.length).trim();
      }
      if (!targetUserId && destAcctNum) {
        for (const [uid, wallet] of Object.entries(monnifyStore.wallets)) {
          if (wallet?.account?.accountNumber === destAcctNum) {
            targetUserId = uid;
            break;
          }
        }
      }

      if (!targetUserId) {
        res.status(200).json({ success: true, ignored: true, reason: 'Unmatched EasyBuy account' });
        return;
      }

      const txRef = String(
        eventData?.transactionReference || eventData?.paymentReference || ''
      ).trim();
      const amountPaid = Number(eventData?.amountPaid ?? eventData?.totalPayable ?? 0);
      const sourceBank = String(
        eventData?.paymentSourceInformation?.[0]?.bankName || 'Bank Transfer'
      ).trim();

      if (!txRef || !Number.isFinite(amountPaid) || amountPaid <= 0) {
        res.status(200).json({ success: true, ignored: true });
        return;
      }

      const result = await creditMonnifyTransferOnce({
        userId: targetUserId,
        amountPaid,
        reference: txRef,
        sourceBank,
        suToken,
      });

      res.status(200).json({
        success: true,
        wallet: 'EasyBuy Balance',
        duplicate: result.duplicate,
        easybuyBalance: result.easybuyBalance,
        appliedToOrders: result.appliedToOrders,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Webhook error' });
    }
  });
}
