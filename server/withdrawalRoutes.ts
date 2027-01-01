import type { Express, Request, Response } from 'express';
import crypto from 'node:crypto';

export const WITHDRAWAL_MIN_AMOUNT = 500;
export const WITHDRAWAL_MAX_DAILY_AMOUNT = 100_000;
export const WITHDRAWAL_FLAT_FEE = 50;

const WITHDRAWAL_SETTING_KEY = 'naznet_wallet_withdrawals_v1';

export interface SavedWithdrawalBankAccount {
  bankName: string;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  verifiedAt: string;
}

export type WithdrawalRequestStatus = 'pending' | 'approved' | 'paid' | 'rejected';

export interface WithdrawalRequestRecord {
  id: string; // e.g. NZ-WD-4821
  requestId: string;
  userId: string;
  userName: string;
  userPhone: string;
  userEmail: string;
  amount: number; // Gross amount deducted from Naznet Balance
  fee: number; // Flat ₦50
  netAmount: number; // amount - fee sent to user's bank
  bankName: string;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  status: WithdrawalRequestStatus;
  pbTransactionId?: string;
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

interface WithdrawalStorePayload {
  bankAccounts: Record<string, SavedWithdrawalBankAccount>;
  requests: WithdrawalRequestRecord[];
}

export interface WithdrawalRoutesDeps {
  pocketbaseUpstream: string;
  resolveServerPbSuperuserToken: (req: Request, allowIncomingHeader?: boolean) => Promise<string | null>;
  resolveAdminCaller: (req: Request) => Promise<{
    staffId: string;
    staffName: string;
    role: string;
    isPbSuperAdmin: boolean;
  } | null>;
  getServerUserMainBalance: (
    userId: string,
    suToken: string | null,
    userToken?: string
  ) => Promise<{ balance: number; txCount: number; userRow: any | null }>;
  getRemainingGoodsPaymentForUser: (
    userId: string,
    suToken: string | null,
    userToken?: string
  ) => Promise<number>;
}

let store: WithdrawalStorePayload = {
  bankAccounts: {},
  requests: [],
};
let storePbRecordId: string | null = null;
let storeLoadedFromPb = false;

let cachedBanks: { fetchedAt: number; banks: Array<{ name: string; code: string; slug: string }> } | null = null;
const activeWithdrawalUsers = new Set<string>();

function getLivePaystackSecretKey(): string {
  const sk = String(process.env.PAYSTACK_SECRET_KEY || '').trim();
  if (!sk || sk.startsWith('sk_test_')) return '';
  return sk;
}

function escapePbFilterLiteral(val: string): string {
  return String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function getLagosDateKey(dateInput: Date | string = new Date()): string {
  try {
    const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function generateUniqueRequestId(): string {
  const existing = new Set(store.requests.map((r) => r.requestId));
  for (let i = 0; i < 30; i += 1) {
    const num = crypto.randomInt(1000, 10000);
    const id = `NZ-WD-${num}`;
    if (!existing.has(id)) return id;
  }
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `NZ-WD-${suffix}`;
}

export function registerWithdrawalRoutes(app: Express, deps: WithdrawalRoutesDeps): void {
  const pbBase = deps.pocketbaseUpstream;

  async function resolvePbAuthUser(req: Request): Promise<{
    id: string;
    token: string;
    email: string;
    name: string;
    phone: string;
    record: any;
  } | null> {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!bearer || bearer.startsWith('ebstaff.') || bearer.startsWith('staff.')) return null;

    try {
      const res = await fetch(`${pbBase}/api/collections/users/auth-refresh`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${bearer}`,
        },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as any;
      const rec = data?.record;
      if (!rec?.id) return null;
      return {
        id: String(rec.id),
        token: bearer,
        email: String(rec.email || '').trim().toLowerCase(),
        name: String(rec.full_name || rec.name || 'User').trim(),
        phone: String(rec.phone || rec.phone_number || '').trim(),
        record: rec,
      };
    } catch {
      return null;
    }
  }

  async function loadStoreFromPb(suToken: string | null): Promise<void> {
    if (storeLoadedFromPb) return;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (suToken) headers.Authorization = `Bearer ${suToken}`;
    try {
      const filter = encodeURIComponent(`settingKey="${WITHDRAWAL_SETTING_KEY}"`);
      const res = await fetch(
        `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
        { method: 'GET', headers }
      );
      if (res.ok) {
        const data = (await res.json()) as any;
        const rec = Array.isArray(data?.items) ? data.items[0] : null;
        if (rec) {
          storePbRecordId = String(rec.id || '');
          const raw = rec.payloadJson ?? rec.payload;
          const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
          if (parsed && typeof parsed === 'object') {
            store = {
              bankAccounts:
                parsed.bankAccounts && typeof parsed.bankAccounts === 'object' ? parsed.bankAccounts : {},
              requests: Array.isArray(parsed.requests) ? parsed.requests : [],
            };
          }
        }
        storeLoadedFromPb = true;
      }
    } catch {
      // keep in-memory fallback
    }
  }

  async function saveStoreToPb(suToken: string | null, updatedBy = 'system'): Promise<void> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (suToken) headers.Authorization = `Bearer ${suToken}`;

    const trimmed: WithdrawalStorePayload = {
      bankAccounts: store.bankAccounts,
      requests: store.requests.slice(0, 1000),
    };

    const body = JSON.stringify({
      settingKey: WITHDRAWAL_SETTING_KEY,
      payloadJson: JSON.stringify(trimmed),
      updatedBy,
      updatedAt: new Date().toISOString(),
    });

    try {
      if (!storePbRecordId) {
        const filter = encodeURIComponent(`settingKey="${WITHDRAWAL_SETTING_KEY}"`);
        const checkRes = await fetch(
          `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
          { method: 'GET', headers }
        );
        if (checkRes.ok) {
          const data = (await checkRes.json()) as any;
          if (Array.isArray(data?.items) && data.items[0]?.id) {
            storePbRecordId = String(data.items[0].id);
          }
        }
      }
      if (storePbRecordId) {
        await fetch(
          `${pbBase}/api/collections/easybuy_settings/records/${encodeURIComponent(storePbRecordId)}`,
          { method: 'PATCH', headers, body }
        );
      } else {
        const createRes = await fetch(`${pbBase}/api/collections/easybuy_settings/records`, {
          method: 'POST',
          headers,
          body,
        });
        if (createRes.ok) {
          const created = (await createRes.json()) as any;
          if (created?.id) storePbRecordId = String(created.id);
        }
      }
    } catch {
      // non-fatal
    }
  }

  let usersBankSchemaPatched = false;
  async function ensureUsersBankFieldsInPb(suToken: string | null): Promise<void> {
    if (usersBankSchemaPatched || !suToken) return;
    try {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken}`,
      };
      const colRes = await fetch(`${pbBase}/api/collections/users`, { method: 'GET', headers });
      if (!colRes.ok) return;
      const col = (await colRes.json()) as any;
      const fieldsArr: any[] = Array.isArray(col?.fields)
        ? col.fields
        : Array.isArray(col?.schema)
        ? col.schema
        : [];
      const existingNames = new Set(fieldsArr.map((f: any) => String(f?.name || '')));
      const needed = [
        'withdrawal_bank_name',
        'withdrawal_bank_code',
        'withdrawal_account_number',
        'withdrawal_account_name',
      ];
      const missing = needed.filter((name) => !existingNames.has(name));
      if (missing.length === 0) {
        usersBankSchemaPatched = true;
        return;
      }
      const nextFields = [...fieldsArr, ...missing.map((name) => ({ name, type: 'text', required: false }))];
      const patchBody = Array.isArray(col?.fields) ? { fields: nextFields } : { schema: nextFields };
      const patchRes = await fetch(`${pbBase}/api/collections/users`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(patchBody),
      });
      if (patchRes.ok) usersBankSchemaPatched = true;
    } catch {
      // non-fatal
    }
  }

  async function patchUserSavedBankInPb(
    userId: string,
    bank: SavedWithdrawalBankAccount,
    suToken: string | null,
    userToken?: string
  ): Promise<void> {
    const authTok = suToken || userToken || '';
    if (!authTok || !userId) return;
    try {
      await ensureUsersBankFieldsInPb(suToken);
      await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${authTok}`,
        },
        body: JSON.stringify({
          withdrawal_bank_name: bank.bankName,
          withdrawal_bank_code: bank.bankCode,
          withdrawal_account_number: bank.accountNumber,
          withdrawal_account_name: bank.accountName,
        }),
      });
    } catch {
      // non-fatal; store holds authoritative copy
    }
  }

  async function notifyUserInPb(
    userId: string,
    title: string,
    message: string,
    suToken: string | null
  ): Promise<void> {
    if (!userId) return;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (suToken) headers.Authorization = `Bearer ${suToken}`;
    try {
      await fetch(`${pbBase}/api/collections/notifications/records`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          user_id: userId,
          title,
          message,
          type: 'withdrawal',
          read: false,
        }),
      });
    } catch {
      // non-fatal
    }
  }

  async function resolvePaystackBankAccount(
    accountNumber: string,
    bankCode: string
  ): Promise<{ ok: boolean; accountName?: string; accountNumber?: string; message?: string }> {
    const secretKey = getLivePaystackSecretKey();
    if (!secretKey) {
      return {
        ok: false,
        message: 'Live Paystack secret key is not configured on the server.',
      };
    }
    const cleanAcc = String(accountNumber || '').replace(/\D/g, '').trim();
    const cleanCode = String(bankCode || '').trim();
    if (!/^\d{10}$/.test(cleanAcc)) {
      return { ok: false, message: 'Enter a valid 10-digit Nigerian account number.' };
    }
    if (!cleanCode) {
      return { ok: false, message: 'Please select a bank.' };
    }
    try {
      const url = `https://api.paystack.co/bank/resolve?account_number=${encodeURIComponent(
        cleanAcc
      )}&bank_code=${encodeURIComponent(cleanCode)}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          Accept: 'application/json',
        },
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !data?.status || !data?.data?.account_name) {
        return {
          ok: false,
          message: String(data?.message || 'Could not verify bank account number. Check the bank and number.'),
        };
      }
      return {
        ok: true,
        accountName: String(data.data.account_name).trim(),
        accountNumber: String(data.data.account_number || cleanAcc).trim(),
      };
    } catch (err: any) {
      return {
        ok: false,
        message: err?.message || 'Network error verifying bank account with Paystack.',
      };
    }
  }

  function getUserSavedBank(userId: string, pbUserRecord?: any): SavedWithdrawalBankAccount | null {
    const fromStore = store.bankAccounts[userId];
    if (fromStore && fromStore.accountNumber && fromStore.bankCode) return fromStore;
    const acc = String(pbUserRecord?.withdrawal_account_number || '').trim();
    const code = String(pbUserRecord?.withdrawal_bank_code || '').trim();
    const name = String(pbUserRecord?.withdrawal_bank_name || '').trim();
    const holder = String(pbUserRecord?.withdrawal_account_name || '').trim();
    if (acc && code && name && holder) {
      return {
        bankName: name,
        bankCode: code,
        accountNumber: acc,
        accountName: holder,
        verifiedAt: new Date().toISOString(),
      };
    }
    return null;
  }

  function computeTodayWithdrawn(userId: string): number {
    const todayKey = getLagosDateKey();
    return store.requests
      .filter(
        (r) =>
          r.userId === userId &&
          r.status !== 'rejected' &&
          getLagosDateKey(r.createdAt) === todayKey
      )
      .reduce((sum, r) => sum + Math.max(0, Number(r.amount || 0)), 0);
  }

  async function findPbTransactionIdByRef(
    reference: string,
    authTok: string
  ): Promise<string | null> {
    if (!reference) return null;
    try {
      const filter = encodeURIComponent(`reference="${escapePbFilterLiteral(reference)}"`);
      const res = await fetch(
        `${pbBase}/api/collections/transactions/records?perPage=1&filter=${filter}`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            ...(authTok ? { Authorization: `Bearer ${authTok}` } : {}),
          },
        }
      );
      if (!res.ok) return null;
      const data = (await res.json()) as any;
      const item = Array.isArray(data?.items) ? data.items[0] : null;
      return item?.id ? String(item.id) : null;
    } catch {
      return null;
    }
  }

  // ==================== 1. GET NIGERIAN BANKS FROM PAYSTACK ====================
  app.get('/api/withdrawals/banks', async (_req: Request, res: Response) => {
    try {
      if (cachedBanks && Date.now() - cachedBanks.fetchedAt < 6 * 60 * 60 * 1000) {
        res.json({ success: true, banks: cachedBanks.banks });
        return;
      }

      const secretKey = getLivePaystackSecretKey();
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (secretKey) headers.Authorization = `Bearer ${secretKey}`;

      const pRes = await fetch('https://api.paystack.co/bank?country=nigeria&perPage=100', {
        method: 'GET',
        headers,
      });
      const pData = (await pRes.json().catch(() => ({}))) as any;
      if (!pRes.ok || !Array.isArray(pData?.data)) {
        res.status(502).json({
          success: false,
          message: String(pData?.message || 'Could not load Nigerian banks from Paystack.'),
          banks: [],
        });
        return;
      }

      const seen = new Set<string>();
      const banks = pData.data
        .filter((b: any) => b && b.active !== false && b.code && b.name)
        .map((b: any) => ({
          name: String(b.name).trim(),
          code: String(b.code).trim(),
          slug: String(b.slug || '').trim(),
        }))
        .filter((b: { code: string; name: string }) => {
          const key = `${b.code}|${b.name.toLowerCase()}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name));

      cachedBanks = { fetchedAt: Date.now(), banks };
      res.json({ success: true, banks });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to fetch banks.',
        banks: [],
      });
    }
  });

  // ==================== 2. VERIFY BANK ACCOUNT VIA PAYSTACK RESOLVE API ====================
  app.post('/api/withdrawals/resolve-account', async (req: Request, res: Response) => {
    try {
      const authUser = await resolvePbAuthUser(req);
      if (!authUser) {
        res.status(401).json({ success: false, message: 'Please sign in first.' });
        return;
      }

      const accountNumber = String(req.body?.accountNumber || '').replace(/\D/g, '').trim();
      const bankCode = String(req.body?.bankCode || '').trim();
      const bankName = String(req.body?.bankName || '').trim();

      const resolved = await resolvePaystackBankAccount(accountNumber, bankCode);
      if (!resolved.ok) {
        res.status(400).json({
          success: false,
          message: resolved.message || 'Account verification failed.',
        });
        return;
      }

      res.json({
        success: true,
        accountNumber: resolved.accountNumber,
        accountName: resolved.accountName,
        bankCode,
        bankName,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Could not verify bank account.',
      });
    }
  });

  // ==================== 3. SAVE / UPDATE VERIFIED BANK ACCOUNT IN USER PROFILE ====================
  app.post('/api/withdrawals/bank-account', async (req: Request, res: Response) => {
    try {
      const authUser = await resolvePbAuthUser(req);
      if (!authUser) {
        res.status(401).json({ success: false, message: 'Please sign in first.' });
        return;
      }

      const accountNumber = String(req.body?.accountNumber || '').replace(/\D/g, '').trim();
      const bankCode = String(req.body?.bankCode || '').trim();
      const bankName = String(req.body?.bankName || '').trim();

      if (!bankName || !bankCode) {
        res.status(400).json({ success: false, message: 'Please select a bank.' });
        return;
      }

      // Always re-verify on the server so account names cannot be spoofed
      const resolved = await resolvePaystackBankAccount(accountNumber, bankCode);
      if (!resolved.ok || !resolved.accountName) {
        res.status(400).json({
          success: false,
          message: resolved.message || 'Bank account verification failed.',
        });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadStoreFromPb(suToken);

      const saved: SavedWithdrawalBankAccount = {
        bankName,
        bankCode,
        accountNumber: resolved.accountNumber || accountNumber,
        accountName: resolved.accountName,
        verifiedAt: new Date().toISOString(),
      };

      store.bankAccounts[authUser.id] = saved;
      await Promise.all([
        saveStoreToPb(suToken, authUser.id),
        patchUserSavedBankInPb(authUser.id, saved, suToken, authUser.token),
      ]);

      res.json({
        success: true,
        message: 'Bank account verified and saved successfully.',
        savedBank: saved,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Could not save bank account.',
      });
    }
  });

  // ==================== 4. GET CURRENT USER WITHDRAWAL SUMMARY & HISTORY ====================
  app.get('/api/withdrawals/me', async (req: Request, res: Response) => {
    try {
      const authUser = await resolvePbAuthUser(req);
      if (!authUser) {
        res.status(401).json({ success: false, message: 'Please sign in first.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadStoreFromPb(suToken);

      const [balInfo, remainingGoodsPayment] = await Promise.all([
        deps.getServerUserMainBalance(authUser.id, suToken, authUser.token),
        deps.getRemainingGoodsPaymentForUser(authUser.id, suToken, authUser.token).catch(() => 0),
      ]);

      const savedBank = getUserSavedBank(authUser.id, authUser.record);
      const todayWithdrawn = computeTodayWithdrawn(authUser.id);
      const myWithdrawals = store.requests
        .filter((r) => r.userId === authUser.id)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      res.json({
        success: true,
        walletBalance: Math.max(0, Number(balInfo.balance || 0)),
        savedBank,
        todayWithdrawn,
        dailyLimitRemaining: Math.max(0, WITHDRAWAL_MAX_DAILY_AMOUNT - todayWithdrawn),
        minWithdrawal: WITHDRAWAL_MIN_AMOUNT,
        maxDailyWithdrawal: WITHDRAWAL_MAX_DAILY_AMOUNT,
        flatFee: WITHDRAWAL_FLAT_FEE,
        remainingGoodsPayment: Math.max(0, Math.round(Number(remainingGoodsPayment || 0))),
        withdrawals: myWithdrawals,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Could not load withdrawal details.',
      });
    }
  });

  // ==================== 5. SUBMIT WITHDRAWAL REQUEST (DEDUCTS NAZNET BALANCE IMMEDIATELY) ====================
  app.post('/api/withdrawals/request', async (req: Request, res: Response) => {
    const authUser = await resolvePbAuthUser(req);
    if (!authUser) {
      res.status(401).json({ success: false, message: 'Please sign in first.' });
      return;
    }

    if (activeWithdrawalUsers.has(authUser.id)) {
      res.status(409).json({
        success: false,
        message: 'A withdrawal request is already being processed. Please wait.',
      });
      return;
    }

    activeWithdrawalUsers.add(authUser.id);
    try {
      const senderIsFrozen =
        authUser.record?.is_frozen === true ||
        String(authUser.record?.account_status || authUser.record?.status || '').toLowerCase() === 'frozen';
      if (senderIsFrozen) {
        res.status(403).json({
          success: false,
          message: 'Account Frozen: Withdrawals are disabled while your account is frozen.',
        });
        return;
      }

      const rawAmount = Number(req.body?.amount);
      const amount = Math.round(rawAmount);
      if (!Number.isFinite(amount) || amount < WITHDRAWAL_MIN_AMOUNT) {
        res.status(400).json({
          success: false,
          message: `Minimum withdrawal is ₦${WITHDRAWAL_MIN_AMOUNT.toLocaleString('en-NG')}.`,
        });
        return;
      }
      if (amount > WITHDRAWAL_MAX_DAILY_AMOUNT) {
        res.status(400).json({
          success: false,
          message: `Maximum withdrawal is ₦${WITHDRAWAL_MAX_DAILY_AMOUNT.toLocaleString('en-NG')} per day.`,
        });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadStoreFromPb(suToken);

      const savedBank = getUserSavedBank(authUser.id, authUser.record);
      if (!savedBank) {
        res.status(400).json({
          success: false,
          message: 'Please add and verify your bank account before withdrawing.',
        });
        return;
      }

      const todayWithdrawn = computeTodayWithdrawn(authUser.id);
      if (todayWithdrawn + amount > WITHDRAWAL_MAX_DAILY_AMOUNT) {
        const remainingLimit = Math.max(0, WITHDRAWAL_MAX_DAILY_AMOUNT - todayWithdrawn);
        res.status(400).json({
          success: false,
          message: `Daily withdrawal limit exceeded. You can withdraw up to ₦${remainingLimit.toLocaleString('en-NG')} more today (limit: ₦100,000/day).`,
        });
        return;
      }

      // Authoritative Naznet Balance check (Paystack VTU wallet ONLY — never EasyBuy Balance)
      const balInfo = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
      const currentBalance = Math.max(0, Number(balInfo.balance || 0));
      if (currentBalance <= 0) {
        res.status(400).json({
          success: false,
          message: 'Your Naznet Balance is ₦0. Fund your Naznet Wallet before withdrawing.',
        });
        return;
      }
      if (amount > currentBalance) {
        res.status(400).json({
          success: false,
          message: `Insufficient Naznet Balance. Available balance is ₦${currentBalance.toLocaleString('en-NG')}.`,
          currentBalance,
        });
        return;
      }

      const fee = WITHDRAWAL_FLAT_FEE;
      const netAmount = Math.max(0, amount - fee);
      const requestId = generateUniqueRequestId();
      const nowIso = new Date().toISOString();

      const authTok = suToken || authUser.token || '';
      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(authTok ? { Authorization: `Bearer ${authTok}` } : {}),
      };

      const detailsText = `Withdrawal to ${savedBank.bankName} (${savedBank.accountNumber} • ${savedBank.accountName}) | Fee: ₦${fee} | Receive: ₦${netAmount.toLocaleString('en-NG')}`;

      const txRes = await fetch(`${pbBase}/api/collections/transactions/records`, {
        method: 'POST',
        headers: pbHeaders,
        body: JSON.stringify({
          user_id: authUser.id,
          user_phone: authUser.phone || '',
          type: 'WITHDRAWAL',
          direction: 'DEBIT',
          wallet: 'vtu',
          category: 'withdrawal',
          service: 'Withdrawal',
          title: 'Bank Withdrawal',
          details: detailsText,
          amount: -Math.abs(amount),
          profit: fee,
          provider_cost: fee,
          status: 'Pending',
          reference: requestId,
          idempotency_key: requestId,
          balance_before: currentBalance,
          balance_after: Math.max(0, currentBalance - amount),
          method: 'Paystack',
          metadata: {
            request_id: requestId,
            wallet: 'vtu',
            idempotency_key: requestId,
            balance_before: currentBalance,
            balance_after: Math.max(0, currentBalance - amount),
            gross_amount: amount,
            fee_amount: fee,
            net_amount: netAmount,
            bank_name: savedBank.bankName,
            bank_code: savedBank.bankCode,
            account_number: savedBank.accountNumber,
            account_name: savedBank.accountName,
            withdrawal_status: 'pending',
          },
          created_at: nowIso,
        }),
      });

      if (!txRes.ok) {
        res.status(502).json({
          success: false,
          message: 'Could not record withdrawal request. Your balance was not deducted.',
        });
        return;
      }

      const createdTx = (await txRes.json().catch(() => ({}))) as any;
      const pbTransactionId = createdTx?.id ? String(createdTx.id) : undefined;

      // Recompute authoritative wallet balance and update PocketBase `users.wallet_balance`
      const afterBalInfo = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
      const newBalance = Math.max(0, Number(afterBalInfo.balance ?? currentBalance - amount));

      await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(authUser.id)}`, {
        method: 'PATCH',
        headers: pbHeaders,
        body: JSON.stringify({ wallet_balance: newBalance }),
      }).catch(() => {});

      const requestRecord: WithdrawalRequestRecord = {
        id: requestId,
        requestId,
        userId: authUser.id,
        userName: authUser.name || 'Naznet User',
        userPhone: authUser.phone || '',
        userEmail: authUser.email || '',
        amount,
        fee,
        netAmount,
        bankName: savedBank.bankName,
        bankCode: savedBank.bankCode,
        accountNumber: savedBank.accountNumber,
        accountName: savedBank.accountName,
        status: 'pending',
        pbTransactionId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      store.requests.unshift(requestRecord);
      await saveStoreToPb(suToken, authUser.id);

      const remainingGoodsPayment = await deps
        .getRemainingGoodsPaymentForUser(authUser.id, suToken, authUser.token)
        .catch(() => 0);

      res.json({
        success: true,
        request: requestRecord,
        newBalance,
        todayWithdrawn: todayWithdrawn + amount,
        dailyLimitRemaining: Math.max(0, WITHDRAWAL_MAX_DAILY_AMOUNT - (todayWithdrawn + amount)),
        remainingGoodsPayment: Math.max(0, Math.round(Number(remainingGoodsPayment || 0))),
        message: `Withdrawal Request Sent. You will receive ₦${netAmount.toLocaleString('en-NG')} in your bank within 24 hours. Request ID: ${requestId}`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Withdrawal request failed.',
      });
    } finally {
      activeWithdrawalUsers.delete(authUser.id);
    }
  });

  // ==================== 6. ADMIN: LIST ALL WITHDRAWAL REQUESTS ====================
  app.get('/api/admin/withdrawals', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authentication required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadStoreFromPb(suToken);

      const sorted = [...store.requests].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      const pending = sorted.filter((r) => r.status === 'pending');
      const approved = sorted.filter((r) => r.status === 'approved');
      const paid = sorted.filter((r) => r.status === 'paid');
      const rejected = sorted.filter((r) => r.status === 'rejected');

      res.json({
        success: true,
        requests: sorted,
        summary: {
          totalCount: sorted.length,
          pendingCount: pending.length,
          approvedCount: approved.length,
          paidCount: paid.length,
          rejectedCount: rejected.length,
          totalPendingNetAmount: pending.reduce((s, r) => s + r.netAmount, 0),
          totalApprovedNetAmount: approved.reduce((s, r) => s + r.netAmount, 0),
          totalPaidNetAmount: paid.reduce((s, r) => s + r.netAmount, 0),
        },
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to load withdrawal requests.',
      });
    }
  });

  // ==================== 7. ADMIN: APPROVE & SEND (MARKS AS APPROVED FOR MANUAL TRANSFER) ====================
  app.post('/api/admin/withdrawals/:requestId/approve', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authentication required.' });
        return;
      }

      const requestId = String(req.params.requestId || '').trim().toUpperCase();
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadStoreFromPb(suToken);

      const record = store.requests.find((r) => r.requestId.toUpperCase() === requestId);
      if (!record) {
        res.status(404).json({ success: false, message: 'Withdrawal request not found.' });
        return;
      }
      if (record.status !== 'pending') {
        res.status(400).json({
          success: false,
          message: `Cannot approve request in "${record.status}" status.`,
        });
        return;
      }

      const nowIso = new Date().toISOString();
      record.status = 'approved';
      record.approvedBy = admin.staffName || admin.role;
      record.approvedAt = nowIso;
      record.updatedAt = nowIso;
      if (req.body?.note) {
        record.adminNote = String(req.body.note).trim().slice(0, 300);
      }

      await saveStoreToPb(suToken, admin.staffName || admin.staffId);

      // Keep PocketBase transaction status as Pending until actually paid out
      const txId =
        record.pbTransactionId || (await findPbTransactionIdByRef(record.requestId, suToken || ''));
      if (txId && suToken) {
        await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify({
            service: 'Withdrawal - Approved (Processing Transfer)',
            title: 'Withdrawal - Approved',
            metadata: {
              request_id: record.requestId,
              wallet: 'naznet_vtu',
              gross_amount: record.amount,
              fee_amount: record.fee,
              net_amount: record.netAmount,
              bank_name: record.bankName,
              bank_code: record.bankCode,
              account_number: record.accountNumber,
              account_name: record.accountName,
              withdrawal_status: 'approved',
              approved_by: record.approvedBy,
            },
          }),
        }).catch(() => {});
      }

      res.json({
        success: true,
        message: `Approved ${record.requestId}. Transfer ₦${record.netAmount.toLocaleString('en-NG')} manually to ${record.bankName} (${record.accountNumber}), then click "Mark as Paid".`,
        request: record,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to approve withdrawal.',
      });
    }
  });

  // ==================== 8. ADMIN: MARK AS PAID (STATUS -> SUCCESS + NOTIFY USER) ====================
  app.post('/api/admin/withdrawals/:requestId/mark-paid', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authentication required.' });
        return;
      }

      const requestId = String(req.params.requestId || '').trim().toUpperCase();
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadStoreFromPb(suToken);

      const record = store.requests.find((r) => r.requestId.toUpperCase() === requestId);
      if (!record) {
        res.status(404).json({ success: false, message: 'Withdrawal request not found.' });
        return;
      }
      if (record.status === 'paid') {
        res.json({ success: true, message: 'Withdrawal is already marked as paid.', request: record });
        return;
      }
      if (record.status === 'rejected') {
        res.status(400).json({
          success: false,
          message: 'Cannot mark a rejected withdrawal as paid.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      record.status = 'paid';
      record.paidBy = admin.staffName || admin.role;
      record.paidAt = nowIso;
      record.updatedAt = nowIso;
      if (req.body?.note) {
        record.adminNote = String(req.body.note).trim().slice(0, 300);
      }

      await saveStoreToPb(suToken, admin.staffName || admin.staffId);

      // Update PocketBase transaction row -> Success
      const txId =
        record.pbTransactionId || (await findPbTransactionIdByRef(record.requestId, suToken || ''));
      if (txId && suToken) {
        await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify({
            status: 'Success',
            service: 'Withdrawal - Success',
            title: 'Withdrawal - Success',
            metadata: {
              request_id: record.requestId,
              wallet: 'naznet_vtu',
              gross_amount: record.amount,
              fee_amount: record.fee,
              net_amount: record.netAmount,
              bank_name: record.bankName,
              bank_code: record.bankCode,
              account_number: record.accountNumber,
              account_name: record.accountName,
              withdrawal_status: 'paid',
              paid_by: record.paidBy,
              paid_at: nowIso,
            },
          }),
        }).catch(() => {});
      }

      // Send user notification
      await notifyUserInPb(
        record.userId,
        'Withdrawal Paid!',
        `₦${record.netAmount.toLocaleString('en-NG')} has been sent to your ${record.bankName} account (${record.accountNumber}). Request ID: ${record.requestId}`,
        suToken
      );

      res.json({
        success: true,
        message: `Marked ${record.requestId} as Paid. User notified!`,
        request: record,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to mark withdrawal as paid.',
      });
    }
  });

  // ==================== 9. ADMIN: REJECT WITHDRAWAL (RESTORES NAZNET BALANCE AUTOMATICALLY) ====================
  app.post('/api/admin/withdrawals/:requestId/reject', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authentication required.' });
        return;
      }

      const requestId = String(req.params.requestId || '').trim().toUpperCase();
      const reason = String(req.body?.reason || '').trim().slice(0, 300) || 'Rejected by Admin';
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadStoreFromPb(suToken);

      const record = store.requests.find((r) => r.requestId.toUpperCase() === requestId);
      if (!record) {
        res.status(404).json({ success: false, message: 'Withdrawal request not found.' });
        return;
      }
      if (record.status === 'paid') {
        res.status(400).json({
          success: false,
          message: 'Cannot reject a withdrawal that has already been paid.',
        });
        return;
      }
      if (record.status === 'rejected') {
        res.json({ success: true, message: 'Withdrawal is already rejected.', request: record });
        return;
      }

      const nowIso = new Date().toISOString();
      record.status = 'rejected';
      record.rejectedBy = admin.staffName || admin.role;
      record.rejectedAt = nowIso;
      record.adminNote = reason;
      record.updatedAt = nowIso;

      await saveStoreToPb(suToken, admin.staffName || admin.staffId);

      // Update PocketBase transaction row -> Rejected (computeServerWalletBalanceFromTransactions ignores 'rejected' debits, restoring exact balance without double-refunding)
      const txId =
        record.pbTransactionId || (await findPbTransactionIdByRef(record.requestId, suToken || ''));
      if (txId && suToken) {
        await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify({
            status: 'Rejected',
            service: 'Withdrawal - Rejected (Refunded)',
            title: 'Withdrawal - Rejected',
            details: `Withdrawal to ${record.bankName} (${record.accountNumber} • ${record.accountName}) | Fee: ₦${record.fee.toLocaleString('en-NG')} | Receive: ₦${record.netAmount.toLocaleString('en-NG')} • Rejected: ${reason}`,
            metadata: {
              request_id: record.requestId,
              wallet: 'naznet_vtu',
              gross_amount: record.amount,
              fee_amount: record.fee,
              net_amount: record.netAmount,
              bank_name: record.bankName,
              bank_code: record.bankCode,
              account_number: record.accountNumber,
              account_name: record.accountName,
              withdrawal_status: 'rejected',
              reject_reason: reason,
              rejected_by: record.rejectedBy,
            },
          }),
        }).catch(() => {});
      }

      // Recompute authoritative balance & patch PocketBase `users.wallet_balance`
      if (suToken) {
        const refreshed = await deps.getServerUserMainBalance(record.userId, suToken);
        await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(record.userId)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify({ wallet_balance: Math.max(0, Number(refreshed.balance || 0)) }),
        }).catch(() => {});
      }

      await notifyUserInPb(
        record.userId,
        'Withdrawal Rejected - Balance Restored',
        `Your withdrawal request ${record.requestId} (₦${record.amount.toLocaleString('en-NG')}) was rejected (${reason}). The full amount has been restored to your Naznet Balance.`,
        suToken
      );

      res.json({
        success: true,
        message: `Rejected ${record.requestId}. ₦${record.amount.toLocaleString('en-NG')} restored to user's Naznet Balance.`,
        request: record,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to reject withdrawal.',
      });
    }
  });
}
