import type { Express, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface VirtualAccountsBridgeDeps {
  pocketbaseUpstream: string;
  resolveServerPbSuperuserToken: (req: Request, allowIncomingHeader?: boolean) => Promise<string | null>;
  resolveSuperAdminCaller: (req: Request) => Promise<{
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
}

export interface PaystackDvaDetails {
  bankName: string;
  accountNumber: string;
  accountName: string;
  bankId: number | string | null;
}

export interface UserVirtualAccountRecord {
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

export interface DepositLedgerEntry {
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
  session_id?: string;
  accountNumber: string;
  bankName: string;
  sourceBank?: string;
  createdAt: string;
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

const LOCAL_WEBHOOK_LOGS_PATH = path.resolve(process.cwd(), '.naznet-webhook-logs.json');
const MAX_LOCAL_WEBHOOK_LOGS = 250;
let webhookLogsMemory: PaystackWebhookLogEntry[] = [];
let webhookLogsLoadedFromDisk = false;
let webhookLogsCollectionEnsured = false;

function loadWebhookLogsFromDisk(): PaystackWebhookLogEntry[] {
  if (webhookLogsLoadedFromDisk) return webhookLogsMemory;
  webhookLogsLoadedFromDisk = true;
  try {
    if (fs.existsSync(LOCAL_WEBHOOK_LOGS_PATH)) {
      const raw = fs.readFileSync(LOCAL_WEBHOOK_LOGS_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        webhookLogsMemory = parsed.slice(0, MAX_LOCAL_WEBHOOK_LOGS);
      }
    }
  } catch {
    webhookLogsMemory = [];
  }
  return webhookLogsMemory;
}

function saveWebhookLogsToDisk(): void {
  try {
    fs.writeFileSync(
      LOCAL_WEBHOOK_LOGS_PATH,
      JSON.stringify(webhookLogsMemory.slice(0, MAX_LOCAL_WEBHOOK_LOGS), null, 2),
      { encoding: 'utf8', mode: 0o600 }
    );
  } catch {
    // non-fatal on read-only FS
  }
}

function redactWebhookHeaders(headers: Request['headers']): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const lk = k.toLowerCase();
    const rawVal = Array.isArray(v) ? v.join(', ') : String(v ?? '');
    if (lk === 'authorization' || lk === 'cookie' || lk === 'set-cookie' || lk === 'x-api-key') {
      out[lk] = '[REDACTED]';
    } else if (lk === 'paystack-signature' || lk === 'x-paystack-signature') {
      out[lk] = rawVal ? `${rawVal.slice(0, 12)}... (len=${rawVal.length})` : '';
    } else if (rawVal) {
      out[lk] = rawVal.slice(0, 240);
    }
  }
  return out;
}

function normalizeAccountNameTokens(rawName: string): string {
  const cleaned = String(rawName || '')
    .toUpperCase()
    .replace(/^NAZNET\s*[/\\-]\s*/i, '')
    .replace(/^NAZNET\s+/i, '')
    .replace(/[^A-Z0-9\s]+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const tokens = cleaned.split(/\s+/).filter(Boolean).sort();
  return tokens.join(' ');
}

interface VirtualAccountsStorePayload {
  accounts: Record<string, UserVirtualAccountRecord>;
  deposits: DepositLedgerEntry[];
  processedRefs: string[];
}

const VA_SETTING_KEY = 'naznet_virtual_accounts_v1';

// In-memory cache synchronized with PocketBase `easybuy_settings` (`settingKey = naznet_virtual_accounts_v1`)
let vaStore: VirtualAccountsStorePayload = {
  accounts: {},
  deposits: [],
  processedRefs: [],
};
let vaPbRecordId: string | null = null;
let vaLoadedFromPb = false;
const processingRefs = new Set<string>();
const lastPaystackAttemptByUser = new Map<string, number>();
const inFlightProvisionByUser = new Map<string, Promise<UserVirtualAccountRecord>>();
let dvaGloballyUnavailable = false;
let dvaUnavailableReason = '';

function isDedicatedNubanUnavailableError(errorMsg: string): boolean {
  const msg = String(errorMsg || '').toLowerCase();
  if (!msg) return false;
  return (
    msg.includes('dedicated nuban') ||
    msg.includes('not available') ||
    msg.includes('not enabled') ||
    msg.includes('feature is not') ||
    msg.includes('under review') ||
    msg.includes('business') ||
    msg.includes('compliance') ||
    msg.includes('test mode') ||
    msg.includes('not allowed') ||
    msg.includes('unauthorized') ||
    msg.includes('403')
  );
}

interface PendingCheckoutSession {
  userId: string;
  expectedAmount: number;
  channel: string;
  createdAt: number;
}
const pendingCheckoutSessions = new Map<string, PendingCheckoutSession>();

function isLegacyTestPaystackDva(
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

function buildPaystackDvaObject(params: {
  accountNumber?: string;
  bankName?: string;
  accountName?: string;
  bankId?: number | string | null;
}): PaystackDvaDetails | null {
  const acc = String(params.accountNumber || '').trim();
  const bank = String(params.bankName || '').trim();
  const name = String(params.accountName || '').trim();
  if (!acc || isLegacyTestPaystackDva(acc, bank, name)) return null;
  return {
    bankName: bank || 'Wema Bank',
    accountNumber: acc,
    accountName: name,
    bankId: params.bankId ?? null,
  };
}

let missingSecretLogged = false;

function getRawPaystackSecretKey(): string {
  return String(process.env.PAYSTACK_SECRET_KEY || '').trim();
}

function getRawPaystackPublicKey(): string {
  return String(process.env.PAYSTACK_PUBLIC_KEY || '').trim();
}

function hasRejectedPaystackTestKey(): boolean {
  const sk = getRawPaystackSecretKey();
  const pk = getRawPaystackPublicKey();
  return sk.startsWith('sk_test_') || pk.startsWith('pk_test_');
}

function getPaystackSecretKey(): string {
  const sk = getRawPaystackSecretKey();
  if (!sk) {
    if (!missingSecretLogged) {
      missingSecretLogged = true;
      console.error('PAYSTACK_SECRET_KEY is missing in ENV');
    }
    return '';
  }
  if (sk.startsWith('sk_test_')) return '';
  return sk;
}

function getPaystackPublicKey(): string {
  const pk = getRawPaystackPublicKey();
  if (!pk || pk.startsWith('pk_test_')) return '';
  return pk;
}

function getPaystackWebhookSecret(): string {
  return String(process.env.PAYSTACK_WEBHOOK_SECRET || '').trim();
}

function verifyModernPaystackSignature(
  signatureHeader: string,
  rawBodyBuf: Buffer,
  webhookSecret: string
): boolean {
  if (!signatureHeader || !webhookSecret) return false;
  let timestamp = '';
  const v1Entries: string[] = [];

  for (const rawPart of signatureHeader.split(',')) {
    const part = rawPart.trim();
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const value = part.slice(eqIdx + 1).trim();
    if (key === 't' && !timestamp) {
      timestamp = value;
    } else if (key === 'v1' && value) {
      v1Entries.push(value);
    }
  }

  if (!/^\d+$/.test(timestamp) || v1Entries.length === 0) return false;

  // Replay-attack protection: reject events older/newer than 5 minutes (300 seconds)
  const parsedTs = Number.parseInt(timestamp, 10);
  const nowTs = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(parsedTs) || Math.abs(nowTs - parsedTs) > 300) return false;

  const signedPayload = Buffer.concat([
    Buffer.from(`${timestamp}.`, 'utf8'),
    rawBodyBuf,
  ]);
  const expectedHex = crypto
    .createHmac('sha512', webhookSecret)
    .update(signedPayload)
    .digest('hex')
    .toLowerCase();

  for (const entry of v1Entries) {
    const colonIdx = entry.indexOf(':');
    const providedHex = (colonIdx !== -1 ? entry.slice(colonIdx + 1) : entry).trim().toLowerCase();
    if (providedHex && timingSafeStringEqual(providedHex, expectedHex)) {
      return true;
    }
  }
  return false;
}

function isPaystackEnvConfigured(): boolean {
  return Boolean(getPaystackSecretKey() && getPaystackPublicKey());
}

function isPaystackTestModeEnv(): boolean {
  return false;
}

function isNaznetAbsorbFeeEnabled(): boolean {
  const raw = String(process.env.NAZNET_ABSORB_FEE ?? 'true').trim().toLowerCase();
  return raw !== 'false' && raw !== '0' && raw !== 'no';
}

function escapePbFilterLiteral(val: string): string {
  return String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Paystack Gateway Fee Formula (Admin cost tracking; absorbed by Naznet when NAZNET_ABSORB_FEE = true):
 * - Dedicated Virtual Account: 1% capped at ₦300 (e.g. ₦100,000 -> ₦300 gateway fee; user gets ₦100,000 full)
 */
export function calculatePaystackGatewayFee(grossAmount: number): number {
  const gross = Math.max(0, Math.round(Number(grossAmount) || 0));
  if (gross <= 0) return 0;
  return Math.min(Math.round(gross * 0.01), 300);
}

export function calculateDepositAmounts(
  grossAmount: number,
  options?: { absorbFee?: boolean }
): {
  grossAmount: number;
  gatewayFee: number;
  fee: number;
  netAmount: number;
  feeAbsorbed: boolean;
} {
  const gross = Math.max(0, Math.round(Number(grossAmount) || 0));
  if (gross <= 0) {
    return { grossAmount: 0, gatewayFee: 0, fee: 0, netAmount: 0, feeAbsorbed: true };
  }
  const feeAbsorbed = options?.absorbFee ?? isNaznetAbsorbFeeEnabled();
  const gatewayFee = calculatePaystackGatewayFee(gross);
  const fee = feeAbsorbed ? 0 : gatewayFee;
  const netAmount = feeAbsorbed ? gross : Math.max(0, gross - gatewayFee);
  return { grossAmount: gross, gatewayFee, fee, netAmount, feeAbsorbed };
}

function formatAccountHolderName(fullName: string): string {
  const clean = String(fullName || 'USER')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, 36);
  return `NAZNET - ${clean || 'USER'}`;
}

export function registerVirtualAccountsRoutes(app: Express, deps: VirtualAccountsBridgeDeps): void {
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
        name: String(rec.name || rec.full_name || rec.fullName || 'User').trim(),
        phone: String(rec.phone || rec.phone_number || '').trim(),
        record: rec,
      };
    } catch {
      return null;
    }
  }

  async function loadStoreFromPb(suToken: string | null): Promise<void> {
    if (vaLoadedFromPb) return;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (suToken) headers.Authorization = `Bearer ${suToken}`;
    try {
      const filter = encodeURIComponent(`settingKey="${VA_SETTING_KEY}"`);
      const res = await fetch(
        `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
        { method: 'GET', headers }
      );
      if (res.ok) {
        const data = (await res.json()) as any;
        const rec = Array.isArray(data?.items) ? data.items[0] : null;
        if (rec) {
          vaPbRecordId = String(rec.id || '');
          const raw = rec.payloadJson ?? rec.payload;
          const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
          if (parsed && typeof parsed === 'object') {
            const cleanedAccounts: Record<string, UserVirtualAccountRecord> = {};
            if (parsed.accounts && typeof parsed.accounts === 'object') {
              for (const [uid, rawAcc] of Object.entries(parsed.accounts as Record<string, any>)) {
                if (!rawAcc || typeof rawAcc !== 'object') continue;
                const rawPsNum = String(rawAcc.paystack_account_number || '').trim();
                const rawPsBank = String(rawAcc.paystack_bank_name || '').trim();
                const rawPsName = String(rawAcc.paystack_account_name || '').trim();
                const isLegacy = isLegacyTestPaystackDva(rawPsNum, rawPsBank, rawPsName);
                const psNum = isLegacy ? '' : rawPsNum;
                const psBank = isLegacy ? '' : rawPsBank || (psNum ? 'Wema Bank' : '');
                const psName = isLegacy
                  ? formatAccountHolderName(rawAcc.fullName || 'USER')
                  : rawPsName || formatAccountHolderName(rawAcc.fullName || 'USER');
                const psBankId = isLegacy ? null : rawAcc.paystack_bank_id ?? rawAcc.paystackDVA?.bankId ?? null;
                cleanedAccounts[uid] = {
                  userId: String(rawAcc.userId || uid),
                  fullName: String(rawAcc.fullName || 'Naznet User'),
                  email: String(rawAcc.email || ''),
                  phone: String(rawAcc.phone || ''),
                  paystack_account_number: psNum,
                  paystack_bank_name: psBank,
                  paystack_account_name: psName,
                  paystack_bank_id: psBankId,
                  paystack_customer_code: rawAcc.paystack_customer_code
                    ? String(rawAcc.paystack_customer_code)
                    : undefined,
                  paystackDVA: buildPaystackDvaObject({
                    accountNumber: psNum,
                    bankName: psBank,
                    accountName: psName,
                    bankId: psBankId,
                  }),
                  paystack_status: psNum
                    ? 'active'
                    : isLegacy
                    ? 'pending'
                    : rawAcc.paystack_status === 'unavailable'
                    ? 'unavailable'
                    : rawAcc.paystack_status === 'failed'
                    ? 'failed'
                    : 'pending',
                  paystack_error: psNum ? undefined : isLegacy ? undefined : rawAcc.paystack_error,
                  updatedAt: String(rawAcc.updatedAt || new Date().toISOString()),
                };
              }
            }
            const cleanedDeposits: DepositLedgerEntry[] = Array.isArray(parsed.deposits)
              ? parsed.deposits
                  .filter((d: any) => d && typeof d === 'object' && d.reference)
                  .map((d: any) => ({
                    id: String(d.id || d.reference),
                    userId: String(d.userId || ''),
                    userName: d.userName ? String(d.userName) : undefined,
                    userPhone: d.userPhone ? String(d.userPhone) : undefined,
                    method: 'Paystack' as const,
                    channel: d.channel === 'card' ? 'card' : 'bank_transfer',
                    grossAmount: Number(d.grossAmount || 0),
                    fee: Number(d.fee || 0),
                    gatewayFee: Number(d.gatewayFee || 0),
                    feeAbsorbed: d.feeAbsorbed !== false,
                    netAmount: Number(d.netAmount || d.grossAmount || 0),
                    status:
                      d.status === 'pending' || d.status === 'failed' ? d.status : ('success' as const),
                    reference: String(d.reference),
                    paystack_ref: String(d.paystack_ref || d.reference),
                    accountNumber: String(d.accountNumber || ''),
                    bankName: String(d.bankName || 'Wema Bank'),
                    sourceBank: d.sourceBank ? String(d.sourceBank) : undefined,
                    createdAt: String(d.createdAt || new Date().toISOString()),
                  }))
              : [];

            vaStore = {
              accounts: cleanedAccounts,
              deposits: cleanedDeposits,
              processedRefs: Array.isArray(parsed.processedRefs) ? parsed.processedRefs : [],
            };
          }
        }
        vaLoadedFromPb = true;
      }
    } catch {
      // keep in-memory store
    }
  }

  async function saveStoreToPb(suToken: string | null, updatedBy = 'system'): Promise<void> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (suToken) headers.Authorization = `Bearer ${suToken}`;

    const trimmedStore: VirtualAccountsStorePayload = {
      accounts: vaStore.accounts,
      deposits: vaStore.deposits.slice(0, 500),
      processedRefs: vaStore.processedRefs.slice(-2000),
    };

    const body = JSON.stringify({
      settingKey: VA_SETTING_KEY,
      payloadJson: JSON.stringify(trimmedStore),
      updatedBy,
      updatedAt: new Date().toISOString(),
    });

    try {
      if (!vaPbRecordId) {
        const filter = encodeURIComponent(`settingKey="${VA_SETTING_KEY}"`);
        const checkRes = await fetch(
          `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
          { method: 'GET', headers }
        );
        if (checkRes.ok) {
          const data = (await checkRes.json()) as any;
          if (Array.isArray(data?.items) && data.items[0]?.id) {
            vaPbRecordId = String(data.items[0].id);
          }
        }
      }

      if (vaPbRecordId) {
        await fetch(`${pbBase}/api/collections/easybuy_settings/records/${encodeURIComponent(vaPbRecordId)}`, {
          method: 'PATCH',
          headers,
          body,
        });
      } else {
        const createRes = await fetch(`${pbBase}/api/collections/easybuy_settings/records`, {
          method: 'POST',
          headers,
          body,
        });
        if (createRes.ok) {
          const created = (await createRes.json()) as any;
          if (created?.id) vaPbRecordId = String(created.id);
        }
      }
    } catch {
      // non-fatal
    }
  }

  // Ensure Paystack columns exist on PocketBase `users` collection schema when superuser token is available
  let usersSchemaPatched = false;
  async function ensureUsersVirtualAccountFieldsInPb(suToken: string | null): Promise<void> {
    if (usersSchemaPatched || !suToken) return;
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
        'paystack_account_number',
        'paystack_bank_name',
        'paystack_account_name',
        'paystack_bank_id',
        'paystack_customer_code',
      ];
      const missing = needed.filter((name) => !existingNames.has(name));
      if (missing.length === 0) {
        usersSchemaPatched = true;
        return;
      }
      const nextFields = [
        ...fieldsArr,
        ...missing.map((name) => ({ name, type: 'text', required: false })),
      ];
      const patchBody = Array.isArray(col?.fields)
        ? { fields: nextFields }
        : { schema: nextFields };
      const patchRes = await fetch(`${pbBase}/api/collections/users`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(patchBody),
      });
      if (patchRes.ok) usersSchemaPatched = true;
    } catch {
      // non-fatal
    }
  }

  async function patchUserRecordWithVirtualAccounts(
    userId: string,
    record: UserVirtualAccountRecord,
    suToken: string | null,
    userToken?: string,
    options?: { clearLegacyTestDva?: boolean }
  ): Promise<void> {
    const authTok = suToken || userToken || '';
    if (!authTok || !userId) return;
    try {
      await ensureUsersVirtualAccountFieldsInPb(suToken);
      const patchPayload: Record<string, string> = {};
      if (record.paystack_account_number && !isLegacyTestPaystackDva(record.paystack_account_number, record.paystack_bank_name, record.paystack_account_name)) {
        patchPayload.paystack_account_number = record.paystack_account_number;
        patchPayload.paystack_bank_name = record.paystack_bank_name || '';
        patchPayload.paystack_account_name = record.paystack_account_name || '';
        if (record.paystack_bank_id !== undefined && record.paystack_bank_id !== null && String(record.paystack_bank_id) !== '') {
          patchPayload.paystack_bank_id = String(record.paystack_bank_id);
        }
        patchPayload.account_number = record.paystack_account_number;
        patchPayload.virtual_account_number = record.paystack_account_number;
      } else if (options?.clearLegacyTestDva) {
        patchPayload.paystack_account_number = '';
        patchPayload.paystack_bank_name = '';
        patchPayload.paystack_account_name = '';
        patchPayload.paystack_bank_id = '';
      }
      if (record.paystack_customer_code) {
        patchPayload.paystack_customer_code = record.paystack_customer_code;
      }
      if (Object.keys(patchPayload).length === 0) return;
      await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${authTok}`,
        },
        body: JSON.stringify(patchPayload),
      });
    } catch {
      // non-fatal; vaStore remains authoritative fallback
    }
  }

  // ---- PAYSTACK DEDICATED VIRTUAL ACCOUNT (ENVIRONMENT VARIABLES ONLY) ----
  async function createPaystackDedicatedAccount(user: {
    userId: string;
    fullName: string;
    email: string;
    phone: string;
    existingCustomerCode?: string;
  }): Promise<{
    ok: boolean;
    accountNumber: string;
    bankName: string;
    accountName: string;
    bankId: number | string | null;
    customerCode: string;
    pending?: boolean;
    unavailable?: boolean;
    error?: string;
  }> {
    const rawSecret = getRawPaystackSecretKey();
    const accountName = formatAccountHolderName(user.fullName);
    if (!rawSecret) {
      console.error('PAYSTACK_SECRET_KEY is missing in ENV');
      return {
        ok: false,
        unavailable: true,
        accountNumber: '',
        bankName: '',
        accountName,
        bankId: null,
        customerCode: user.existingCustomerCode || '',
        error: 'PAYSTACK_SECRET_KEY is missing in ENV',
      };
    }

    const secretKey = getPaystackSecretKey();
    if (!secretKey || hasRejectedPaystackTestKey()) {
      console.error('PAYSTACK_SECRET_KEY must be a LIVE key (test keys are disabled)');
      return {
        ok: false,
        unavailable: true,
        accountNumber: '',
        bankName: '',
        accountName,
        bankId: null,
        customerCode: user.existingCustomerCode || '',
        error: 'Test keys are disabled. Set LIVE PAYSTACK_PUBLIC_KEY and PAYSTACK_SECRET_KEY in Environment Variables.',
      };
    }

    lastPaystackAttemptByUser.set(user.userId, Date.now());

    const headers = {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    const cleanName = String(user.fullName || 'Naznet User').replace(/\s+/g, ' ').trim();
    const nameParts = cleanName.split(' ').filter(Boolean);
    const firstName = nameParts[0] || 'Naznet';
    const lastName = nameParts.slice(1).join(' ') || 'User';
    const customerEmail = (user.email || `${user.userId}@naznet.ng`).trim().toLowerCase();
    const rawPhone = String(user.phone || '').replace(/[^\d+]/g, '').trim();
    const formattedPhone =
      rawPhone.startsWith('+')
        ? rawPhone
        : rawPhone.startsWith('0') && rawPhone.length === 11
        ? `+234${rawPhone.slice(1)}`
        : rawPhone.startsWith('234')
        ? `+${rawPhone}`
        : rawPhone || undefined;

    try {
      let customerCode = String(user.existingCustomerCode || '').trim();
      let assignPending = false;
      let assignErr = '';

      // Primary: Call Paystack single-step Dedicated Virtual Account Assign endpoint
      const assignPayload: Record<string, any> = {
        email: customerEmail,
        first_name: firstName,
        last_name: lastName,
        ...(formattedPhone ? { phone: formattedPhone } : {}),
        preferred_bank: 'wema-bank',
      };

      const assignRes = await fetch('https://api.paystack.co/dedicated_account/assign', {
        method: 'POST',
        headers,
        body: JSON.stringify(assignPayload),
      });
      const assignData = (await assignRes.json().catch(() => ({}))) as any;

      const assignDva = assignData?.data?.account_number ? assignData.data : assignData?.data?.dedicated_account;
      const assignAccNum = String(assignDva?.account_number || '').trim();
      const assignBankName = String(assignDva?.bank?.name || 'Wema Bank').trim();
      const assignAccName = String(assignDva?.account_name || accountName).trim();
      const assignBankId = assignDva?.bank?.id ?? assignDva?.id ?? null;

      if (assignData?.data?.customer?.customer_code) {
        customerCode = String(assignData.data.customer.customer_code).trim();
      }

      if (assignRes.ok && assignAccNum && !isLegacyTestPaystackDva(assignAccNum, assignBankName, assignAccName)) {
        dvaGloballyUnavailable = false;
        dvaUnavailableReason = '';
        return {
          ok: true,
          accountNumber: assignAccNum,
          bankName: assignBankName,
          accountName: assignAccName,
          bankId: assignBankId,
          customerCode,
        };
      }

      if (assignRes.ok && assignData?.status === true && String(assignData?.message || '').toLowerCase().includes('in progress')) {
        assignPending = true;
      } else if (!assignRes.ok) {
        assignErr = String(assignData?.message || `Paystack DVA assign error (${assignRes.status})`);
      }

      // Check existing Paystack customer for already-assigned DVA (never recreate if present).
      // When /dedicated_account/assign returns "in progress", poll briefly so the user gets their DVA on the first attempt.
      const maxLookups = assignPending ? 4 : 1;
      for (let attempt = 0; attempt < maxLookups; attempt += 1) {
        if (assignPending) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
        try {
          const lookupRes = await fetch(
            `https://api.paystack.co/customer/${encodeURIComponent(customerEmail)}`,
            { method: 'GET', headers }
          );
          const lookupData = (await lookupRes.json().catch(() => ({}))) as any;
          if (lookupData?.data?.customer_code) {
            customerCode = String(lookupData.data.customer_code).trim();
          }
          const existingDva = lookupData?.data?.dedicated_account;
          const existAcc = String(existingDva?.account_number || '').trim();
          const existBank = String(existingDva?.bank?.name || 'Wema Bank').trim();
          const existName = String(existingDva?.account_name || accountName).trim();
          if (existAcc && !isLegacyTestPaystackDva(existAcc, existBank, existName)) {
            dvaGloballyUnavailable = false;
            dvaUnavailableReason = '';
            return {
              ok: true,
              accountNumber: existAcc,
              bankName: existBank,
              accountName: existName,
              bankId: existingDva?.bank?.id ?? existingDva?.id ?? null,
              customerCode,
            };
          }
        } catch {
          if (!assignPending) break;
        }
      }

      if (assignPending) {
        return {
          ok: false,
          pending: true,
          unavailable: false,
          accountNumber: '',
          bankName: '',
          accountName,
          bankId: null,
          customerCode,
          error: 'Account generation is in progress with Paystack. Please tap "Generate My Account Number" in a moment.',
        };
      }

      // Fallback Step 1: Ensure Paystack customer exists and obtain customer_code
      if (!customerCode) {
        const custRes = await fetch('https://api.paystack.co/customer', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            email: customerEmail,
            first_name: firstName,
            last_name: lastName,
            ...(formattedPhone ? { phone: formattedPhone } : {}),
          }),
        });
        const custData = (await custRes.json().catch(() => ({}))) as any;
        customerCode = String(custData?.data?.customer_code || '').trim();

        if (!customerCode) {
          return {
            ok: false,
            accountNumber: '',
            bankName: '',
            accountName,
            bankId: null,
            customerCode: '',
            error: assignErr || String(custData?.message || `Paystack customer error (${custRes.status})`),
          };
        }
      }

      // Fallback Step 2: Create Dedicated Virtual Account (LIVE banks ONLY)
      const bankAttempts: Array<string | undefined> = ['wema-bank', 'titan-paystack'];

      let lastErr = assignErr;
      let isUnavailable = false;
      for (const preferredBank of bankAttempts) {
        const dvaPayload: Record<string, any> = {
          customer: customerCode,
          ...(preferredBank ? { preferred_bank: preferredBank } : {}),
        };
        const dvaRes = await fetch('https://api.paystack.co/dedicated_account', {
          method: 'POST',
          headers,
          body: JSON.stringify(dvaPayload),
        });
        const dvaData = (await dvaRes.json().catch(() => ({}))) as any;
        const accNum = String(dvaData?.data?.account_number || '').trim();
        const bankName = String(dvaData?.data?.bank?.name || 'Wema Bank').trim();
        const accName = String(dvaData?.data?.account_name || accountName).trim();
        const bankId = dvaData?.data?.bank?.id ?? dvaData?.data?.id ?? null;

        if (dvaRes.ok && accNum && !isLegacyTestPaystackDva(accNum, bankName, accName)) {
          dvaGloballyUnavailable = false;
          dvaUnavailableReason = '';
          return {
            ok: true,
            accountNumber: accNum,
            bankName,
            accountName: accName,
            bankId,
            customerCode,
          };
        }
        lastErr = String(dvaData?.message || `Paystack DVA error (${dvaRes.status})`);
        if (isDedicatedNubanUnavailableError(lastErr)) {
          isUnavailable = true;
          dvaGloballyUnavailable = true;
          dvaUnavailableReason = lastErr;
          break;
        }
      }

      return {
        ok: false,
        unavailable: isUnavailable,
        accountNumber: '',
        bankName: '',
        accountName,
        bankId: null,
        customerCode,
        error: lastErr || 'Dedicated NUBAN is not available for this business yet.',
      };
    } catch (err: any) {
      return {
        ok: false,
        unavailable: false,
        accountNumber: '',
        bankName: '',
        accountName,
        bankId: null,
        customerCode: user.existingCustomerCode || '',
        error: err?.message || 'Paystack network failure',
      };
    }
  }

  async function provisionVirtualAccountsForUser(
    user: { userId: string; fullName: string; email: string; phone: string },
    suToken: string | null,
    userToken?: string,
    options?: { forceNew?: boolean; manualRetry?: boolean; existingPbRow?: any }
  ): Promise<UserVirtualAccountRecord> {
    if (!options?.forceNew && !options?.manualRetry) {
      const inFlight = inFlightProvisionByUser.get(user.userId);
      if (inFlight) {
        return inFlight;
      }
    }

    const runProvision = async (): Promise<UserVirtualAccountRecord> => {
      await loadStoreFromPb(suToken);

      const existing = vaStore.accounts[user.userId];
      let pbRow = options?.existingPbRow || null;

      // Verify PocketBase `users` directly before calling Paystack so we NEVER recreate a saved LIVE DVA
      const rawPbNumPre = String(pbRow?.paystack_account_number || '').trim();
      const rawPbBankPre = String(pbRow?.paystack_bank_name || '').trim();
      const rawPbNamePre = String(pbRow?.paystack_account_name || '').trim();
      const pbHadLegacyPre = isLegacyTestPaystackDva(rawPbNumPre, rawPbBankPre, rawPbNamePre);
      const validExistingNum =
        existing && !isLegacyTestPaystackDva(existing.paystack_account_number, existing.paystack_bank_name, existing.paystack_account_name)
          ? String(existing.paystack_account_number || '').trim()
          : '';
      const missingPaystackLocally = !validExistingNum && (pbHadLegacyPre || !rawPbNumPre);

      if (!options?.forceNew && missingPaystackLocally) {
        const authTok = suToken || userToken || '';
        if (authTok && user.userId) {
          try {
            const uRes = await fetch(
              `${pbBase}/api/collections/users/records/${encodeURIComponent(user.userId)}`,
              {
                method: 'GET',
                headers: {
                  Accept: 'application/json',
                  Authorization: `Bearer ${authTok}`,
                },
              }
            );
            if (uRes.ok) {
              pbRow = (await uRes.json()) as any;
            }
          } catch {
            // non-fatal
          }
        }
      }

      const forcePaystack = Boolean(options?.forceNew);
      const isManualRetry = Boolean(options?.manualRetry) || forcePaystack;

      const rawPbNum = String(pbRow?.paystack_account_number || '').trim();
      const rawPbBank = String(pbRow?.paystack_bank_name || '').trim();
      const rawPbName = String(pbRow?.paystack_account_name || '').trim();
      const pbHasLegacyTestDva = isLegacyTestPaystackDva(rawPbNum, rawPbBank, rawPbName);
      const cleanPbNum = pbHasLegacyTestDva ? '' : rawPbNum;
      const cleanPbBank = pbHasLegacyTestDva ? '' : rawPbBank;
      const cleanPbName = pbHasLegacyTestDva ? '' : rawPbName;

      const currentPaystackNum =
        (!forcePaystack && (cleanPbNum || validExistingNum)) || '';

      const resolvedCustomerCode =
        String(pbRow?.paystack_customer_code || '').trim() || existing?.paystack_customer_code || '';
      const accountName = formatAccountHolderName(user.fullName || existing?.fullName || 'USER');

      // Stop retrying automatically if Dedicated NUBAN was already reported unavailable (only retry on manual user tap)
      if (
        !currentPaystackNum &&
        !isManualRetry &&
        (existing?.paystack_status === 'unavailable' || dvaGloballyUnavailable)
      ) {
        const fallbackRecord: UserVirtualAccountRecord = {
          userId: user.userId,
          fullName: user.fullName || existing?.fullName || 'Naznet User',
          email: user.email || existing?.email || '',
          phone: user.phone || existing?.phone || '',
          paystack_account_number: '',
          paystack_bank_name: '',
          paystack_account_name: accountName,
          paystack_bank_id: null,
          paystack_customer_code: resolvedCustomerCode || undefined,
          paystackDVA: null,
          paystack_status: 'unavailable',
          paystack_error:
            existing?.paystack_error ||
            dvaUnavailableReason ||
            'Dedicated NUBAN is not available for this business yet.',
          updatedAt: existing?.updatedAt || new Date().toISOString(),
        };
        vaStore.accounts[user.userId] = fallbackRecord;
        if (pbHasLegacyTestDva) {
          await patchUserRecordWithVirtualAccounts(user.userId, fallbackRecord, suToken, userToken, {
            clearLegacyTestDva: true,
          });
        }
        return fallbackRecord;
      }

      const paystackRes = !currentPaystackNum
        ? await createPaystackDedicatedAccount({
            ...user,
            existingCustomerCode: resolvedCustomerCode || undefined,
          })
        : {
            ok: true,
            pending: false,
            unavailable: false,
            accountNumber: currentPaystackNum,
            bankName: cleanPbBank || existing?.paystack_bank_name || 'Wema Bank',
            accountName: cleanPbName || existing?.paystack_account_name || accountName,
            bankId: pbRow?.paystack_bank_id ?? existing?.paystack_bank_id ?? null,
            customerCode: resolvedCustomerCode,
            error: undefined,
          };

      const finalPaystackNum = paystackRes.ok
        ? paystackRes.accountNumber
        : validExistingNum || currentPaystackNum || '';
      const finalBankName = paystackRes.ok
        ? paystackRes.bankName
        : finalPaystackNum
        ? existing?.paystack_bank_name || ''
        : '';
      const finalAccName = paystackRes.ok
        ? paystackRes.accountName
        : finalPaystackNum
        ? existing?.paystack_account_name || accountName
        : accountName;
      const finalBankId = paystackRes.ok
        ? paystackRes.bankId
        : finalPaystackNum
        ? existing?.paystack_bank_id ?? null
        : null;

      const nextStatus: UserVirtualAccountRecord['paystack_status'] = finalPaystackNum
        ? 'active'
        : paystackRes.pending
        ? 'pending'
        : paystackRes.unavailable || isDedicatedNubanUnavailableError(paystackRes.error || '')
        ? 'unavailable'
        : 'failed';

      const record: UserVirtualAccountRecord = {
        userId: user.userId,
        fullName: user.fullName || existing?.fullName || 'Naznet User',
        email: user.email || existing?.email || '',
        phone: user.phone || existing?.phone || '',
        paystack_account_number: finalPaystackNum,
        paystack_bank_name: finalBankName,
        paystack_account_name: finalAccName,
        paystack_bank_id: finalBankId,
        paystack_customer_code: paystackRes.customerCode || resolvedCustomerCode || undefined,
        paystackDVA: buildPaystackDvaObject({
          accountNumber: finalPaystackNum,
          bankName: finalBankName,
          accountName: finalAccName,
          bankId: finalBankId,
        }),
        paystack_status: nextStatus,
        paystack_error: finalPaystackNum ? undefined : paystackRes.error,
        updatedAt: new Date().toISOString(),
      };

      vaStore.accounts[user.userId] = record;

      // Sync back to PocketBase whenever Paystack account is newly provisioned, legacy scrubbed, status changed, or differs from PB
      const needsPbSync =
        Boolean(options?.forceNew) ||
        pbHasLegacyTestDva ||
        (Boolean(record.paystack_account_number) && cleanPbNum !== record.paystack_account_number) ||
        existing?.paystack_status !== record.paystack_status ||
        !existing;

      if (needsPbSync) {
        await Promise.all([
          saveStoreToPb(suToken, user.userId),
          record.paystack_account_number || pbHasLegacyTestDva
            ? patchUserRecordWithVirtualAccounts(user.userId, record, suToken, userToken, {
                clearLegacyTestDva: pbHasLegacyTestDva && !record.paystack_account_number,
              })
            : Promise.resolve(),
        ]);
      }

      return record;
    };

    const promise = runProvision().finally(() => {
      if (inFlightProvisionByUser.get(user.userId) === promise) {
        inFlightProvisionByUser.delete(user.userId);
      }
    });
    if (!options?.forceNew) {
      inFlightProvisionByUser.set(user.userId, promise);
    }
    return promise;
  }

  async function ensureWebhookLogsCollection(suToken: string | null): Promise<boolean> {
    if (webhookLogsCollectionEnsured) return true;
    if (!suToken) return false;
    try {
      const checkRes = await fetch(`${pbBase}/api/collections/webhook_logs`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        },
      });
      if (checkRes.ok) {
        webhookLogsCollectionEnsured = true;
        return true;
      }
      if (checkRes.status !== 404) return false;

      const createRes = await fetch(`${pbBase}/api/collections`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        },
        body: JSON.stringify({
          name: 'webhook_logs',
          type: 'base',
          listRule: null,
          viewRule: null,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            { name: 'provider', type: 'text' },
            { name: 'source_path', type: 'text' },
            { name: 'event', type: 'text' },
            { name: 'status', type: 'text' },
            { name: 'outcome', type: 'text' },
            { name: 'signature_valid', type: 'bool' },
            { name: 'reference', type: 'text' },
            { name: 'session_id', type: 'text' },
            { name: 'account_number', type: 'text' },
            { name: 'account_name', type: 'text' },
            { name: 'amount_naira', type: 'number' },
            { name: 'http_status', type: 'number' },
            { name: 'error_message', type: 'text' },
            { name: 'headers_json', type: 'text' },
            { name: 'raw_body', type: 'text' },
            { name: 'received_at', type: 'text' },
          ],
        }),
      });
      if (createRes.ok) {
        webhookLogsCollectionEnsured = true;
        return true;
      }
    } catch {
      // non-fatal; disk backup still stores every webhook log
    }
    return false;
  }

  async function recordWebhookLog(
    entry: Omit<PaystackWebhookLogEntry, 'id' | 'provider' | 'received_at'> & {
      received_at?: string;
    },
    suToken: string | null
  ): Promise<PaystackWebhookLogEntry> {
    loadWebhookLogsFromDisk();
    const record: PaystackWebhookLogEntry = {
      id: `wh_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      provider: 'paystack',
      received_at: entry.received_at || new Date().toISOString(),
      source_path: String(entry.source_path || '/api/webhook/paystack'),
      event: String(entry.event || ''),
      status: String(entry.status || ''),
      outcome: entry.outcome,
      signature_valid: Boolean(entry.signature_valid),
      reference: String(entry.reference || '').slice(0, 180),
      session_id: String(entry.session_id || '').slice(0, 180),
      account_number: String(entry.account_number || '').slice(0, 40),
      account_name: String(entry.account_name || '').slice(0, 160),
      amount_naira: Number(entry.amount_naira || 0) || 0,
      http_status: Number(entry.http_status || 200) || 200,
      error_message: String(entry.error_message || '').slice(0, 500),
      headers_json: String(entry.headers_json || '{}').slice(0, 4000),
      raw_body: String(entry.raw_body || '').slice(0, 12000),
    };

    webhookLogsMemory.unshift(record);
    if (webhookLogsMemory.length > MAX_LOCAL_WEBHOOK_LOGS) {
      webhookLogsMemory = webhookLogsMemory.slice(0, MAX_LOCAL_WEBHOOK_LOGS);
    }
    saveWebhookLogsToDisk();

    if (suToken) {
      const ready = await ensureWebhookLogsCollection(suToken);
      if (ready) {
        try {
          const { id: _ignoreId, ...pbPayload } = record;
          const res = await fetch(`${pbBase}/api/collections/webhook_logs/records`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${suToken}`,
            },
            body: JSON.stringify(pbPayload),
          });
          if (res.ok) {
            const created = (await res.json().catch(() => ({}))) as any;
            if (created?.id) record.id = String(created.id);
          }
        } catch {
          // non-fatal
        }
      }
    }
    return record;
  }

  async function findUserByVirtualAccount(
    accountNumber: string,
    explicitUserId?: string,
    suToken?: string | null,
    extraHints?: {
      customerEmail?: string;
      customerCode?: string;
      accountName?: string;
      userToken?: string;
      fallbackUser?: { userId: string; fullName: string; phone: string };
    }
  ): Promise<{ userId: string; fullName: string; phone: string; accountNumber: string; bankName: string } | null> {
    await loadStoreFromPb(suToken || null);
    const rawCleanAcc = String(accountNumber || '').replace(/\s+/g, '').trim();
    const cleanAcc = isLegacyTestPaystackDva(rawCleanAcc) ? '' : rawCleanAcc;
    const cleanEmail = String(extraHints?.customerEmail || '').trim().toLowerCase();
    const cleanCustomerCode = String(extraHints?.customerCode || '').trim();
    const cleanNameTokens = normalizeAccountNameTokens(extraHints?.accountName || '');

    const formatVaRecord = (rec: UserVirtualAccountRecord) => ({
      userId: rec.userId,
      fullName: rec.fullName,
      phone: rec.phone,
      accountNumber: cleanAcc || rec.paystack_account_number || '',
      bankName: rec.paystack_bank_name || 'Wema Bank',
    });

    // 1. Match by exact Paystack account number in vaStore
    if (cleanAcc) {
      for (const rec of Object.values(vaStore.accounts)) {
        const psAcc = String(rec.paystack_account_number || '').replace(/\s+/g, '');
        if (psAcc && psAcc === cleanAcc) {
          return formatVaRecord(rec);
        }
      }
    }

    // 2. Match by Paystack customerCode in vaStore
    if (cleanCustomerCode) {
      for (const rec of Object.values(vaStore.accounts)) {
        if (rec.paystack_customer_code && rec.paystack_customer_code === cleanCustomerCode) {
          return formatVaRecord(rec);
        }
      }
    }

    // 3. Match by customerEmail in vaStore
    if (cleanEmail) {
      for (const rec of Object.values(vaStore.accounts)) {
        if (rec.email && rec.email.toLowerCase() === cleanEmail) {
          return formatVaRecord(rec);
        }
      }
    }

    if (explicitUserId) {
      const rec = vaStore.accounts[explicitUserId];
      if (rec) return formatVaRecord(rec);
    }

    // 3b. Unique normalized account name match in vaStore (e.g., "NAZNET/BELLO BINTA" <-> "Binta Bello")
    if (cleanNameTokens) {
      const nameMatches = Object.values(vaStore.accounts).filter((rec) => {
        const vaNameTokens = normalizeAccountNameTokens(rec.paystack_account_name || '');
        const fullNameTokens = normalizeAccountNameTokens(rec.fullName || '');
        return (
          (vaNameTokens && vaNameTokens === cleanNameTokens) ||
          (fullNameTokens && fullNameTokens === cleanNameTokens)
        );
      });
      if (nameMatches.length === 1) {
        return formatVaRecord(nameMatches[0]);
      }
    }

    // 4. Fallback: look up directly in PocketBase `users` collection
    const headers: Record<string, string> = { Accept: 'application/json' };
    const authTok = suToken || extraHints?.userToken || '';
    if (authTok) headers.Authorization = `Bearer ${authTok}`;
    const formatPbRow = (u: any) => ({
      userId: String(u.id),
      fullName: String(u.name || u.full_name || 'User'),
      phone: String(u.phone || u.phone_number || ''),
      accountNumber:
        cleanAcc ||
        String(
          u.paystack_virtual_account ||
            u.paystack_account_number ||
            u.account_number ||
            u.virtual_account_number ||
            ''
        ),
      bankName: String(u.paystack_bank_name || 'Wema Bank'),
    });

    try {
      if (explicitUserId) {
        const uRes = await fetch(
          `${pbBase}/api/collections/users/records/${encodeURIComponent(explicitUserId)}`,
          { method: 'GET', headers }
        );
        if (uRes.ok) {
          const u = (await uRes.json()) as any;
          if (u?.id) return formatPbRow(u);
        }
      }

      if (cleanAcc) {
        for (const field of [
          'paystack_virtual_account',
          'paystack_account_number',
          'account_number',
          'virtual_account_number',
        ]) {
          const filter = encodeURIComponent(`${field}="${escapePbFilterLiteral(cleanAcc)}"`);
          const uRes = await fetch(
            `${pbBase}/api/collections/users/records?perPage=1&filter=${filter}`,
            { method: 'GET', headers }
          );
          if (uRes.ok) {
            const data = (await uRes.json()) as any;
            const u = Array.isArray(data?.items) ? data.items[0] : null;
            if (u?.id) return formatPbRow(u);
          }
        }
      }

      if (cleanCustomerCode) {
        const filter = encodeURIComponent(
          `paystack_customer_code="${escapePbFilterLiteral(cleanCustomerCode)}"`
        );
        const uRes = await fetch(
          `${pbBase}/api/collections/users/records?perPage=1&filter=${filter}`,
          { method: 'GET', headers }
        );
        if (uRes.ok) {
          const data = (await uRes.json()) as any;
          const u = Array.isArray(data?.items) ? data.items[0] : null;
          if (u?.id) return formatPbRow(u);
        }
      }

      if (cleanEmail) {
        const filter = encodeURIComponent(`email="${escapePbFilterLiteral(cleanEmail)}"`);
        const uRes = await fetch(
          `${pbBase}/api/collections/users/records?perPage=1&filter=${filter}`,
          { method: 'GET', headers }
        );
        if (uRes.ok) {
          const data = (await uRes.json()) as any;
          const u = Array.isArray(data?.items) ? data.items[0] : null;
          if (u?.id) return formatPbRow(u);
        }
      }

      // 4b. Unique normalized account name match across PocketBase users (superuser only)
      if (cleanNameTokens && suToken) {
        const listRes = await fetch(
          `${pbBase}/api/collections/users/records?perPage=200&page=1`,
          { method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` } }
        );
        if (listRes.ok) {
          const listData = (await listRes.json()) as any;
          const rows = Array.isArray(listData?.items) ? listData.items : [];
          const matches = rows.filter((u: any) => {
            const nameTok = normalizeAccountNameTokens(String(u.name || u.full_name || ''));
            const vaNameTok = normalizeAccountNameTokens(String(u.paystack_account_name || ''));
            return (
              (nameTok && nameTok === cleanNameTokens) ||
              (vaNameTok && vaNameTok === cleanNameTokens)
            );
          });
          if (matches.length === 1) {
            return formatPbRow(matches[0]);
          }
        }
      }
    } catch {
      // ignore
    }

    // 5. Authenticated fallback (e.g., new user funding via Paystack Card without a Virtual Account)
    if (extraHints?.fallbackUser?.userId) {
      return {
        userId: extraHints.fallbackUser.userId,
        fullName: extraHints.fallbackUser.fullName || 'Naznet User',
        phone: extraHints.fallbackUser.phone || '',
        accountNumber: cleanAcc || '',
        bankName: 'Paystack Card',
      };
    }

    return null;
  }

  async function hasExistingTransactionRef(
    ref: string,
    suToken: string | null,
    userToken?: string,
    sessionId?: string
  ): Promise<boolean> {
    const cleanRef = String(ref || '').trim();
    const cleanSession = String(sessionId || '').trim();
    if (!cleanRef && !cleanSession) return false;
    if (cleanRef && vaStore.processedRefs.includes(cleanRef)) return true;
    if (cleanRef && vaStore.deposits.some((d) => d.reference === cleanRef)) return true;
    if (cleanSession && vaStore.deposits.some((d) => d.session_id && d.session_id === cleanSession)) return true;

    const authTok = suToken || userToken || '';
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (authTok) headers.Authorization = `Bearer ${authTok}`;

    try {
      if (cleanRef) {
        const filter = encodeURIComponent(`reference="${escapePbFilterLiteral(cleanRef)}"`);
        const res = await fetch(
          `${pbBase}/api/collections/transactions/records?perPage=1&filter=${filter}`,
          { method: 'GET', headers }
        );
        if (res.ok) {
          const data = (await res.json()) as any;
          if (Array.isArray(data?.items) && data.items.length > 0) {
            return true;
          }
        }
      }
      if (cleanSession) {
        const filter = encodeURIComponent(`details~"${escapePbFilterLiteral(cleanSession)}"`);
        const res = await fetch(
          `${pbBase}/api/collections/transactions/records?perPage=1&filter=${filter}`,
          { method: 'GET', headers }
        );
        if (res.ok) {
          const data = (await res.json()) as any;
          if (Array.isArray(data?.items) && data.items.length > 0) {
            return true;
          }
        }
      }
    } catch {
      // ignore
    }
    return false;
  }

  async function processIdempotentDeposit(params: {
    reference: string;
    sessionId?: string;
    grossAmount: number;
    accountNumber: string;
    accountName?: string;
    channel?: 'bank_transfer' | 'card';
    customerEmail?: string;
    customerCode?: string;
    explicitUserId?: string;
    fallbackUser?: { userId: string; fullName: string; phone: string };
    sourceBank?: string;
    eventType?: string;
    titleOverride?: string;
    serviceOverride?: string;
    adminActor?: { id: string; name: string };
    manualReason?: string;
    suToken: string | null;
    userToken?: string;
  }): Promise<{
    ok: boolean;
    status: number;
    idempotent?: boolean;
    alreadyCredited?: boolean;
    message: string;
    deposit?: DepositLedgerEntry;
    newBalance?: number;
  }> {
    const cleanRef = String(params.reference || '').trim();
    const cleanSessionId = String(params.sessionId || '').trim();
    if (!cleanRef) {
      return { ok: false, status: 400, message: 'Missing transaction reference.' };
    }

    const gross = Math.round(Number(params.grossAmount) || 0);
    if (!Number.isFinite(gross) || gross <= 0) {
      return { ok: false, status: 400, message: 'Invalid deposit amount.' };
    }

    await loadStoreFromPb(params.suToken);

    const sessionLockKey = cleanSessionId ? `sess:${cleanSessionId}` : '';
    // Concurrency & idempotency guard
    if (processingRefs.has(cleanRef) || (sessionLockKey && processingRefs.has(sessionLockKey))) {
      return {
        ok: true,
        status: 200,
        idempotent: true,
        alreadyCredited: true,
        message: 'Deposit is already being processed (idempotent).',
      };
    }

    processingRefs.add(cleanRef);
    if (sessionLockKey) processingRefs.add(sessionLockKey);
    try {
      const alreadyExists = await hasExistingTransactionRef(
        cleanRef,
        params.suToken,
        params.userToken,
        cleanSessionId
      );
      if (alreadyExists) {
        const existingDeposit = vaStore.deposits.find(
          (d) =>
            d.reference === cleanRef ||
            (cleanSessionId && d.session_id && d.session_id === cleanSessionId)
        );
        return {
          ok: true,
          status: 200,
          idempotent: true,
          alreadyCredited: true,
          message: 'Duplicate reference or session ID ignored — wallet already credited once.',
          deposit: existingDeposit,
        };
      }

      const targetUser = await findUserByVirtualAccount(
        params.accountNumber,
        params.explicitUserId,
        params.suToken,
        {
          customerEmail: params.customerEmail,
          customerCode: params.customerCode,
          accountName: params.accountName,
          userToken: params.userToken,
          fallbackUser: params.fallbackUser,
        }
      );

      if (!targetUser) {
        return {
          ok: false,
          status: 404,
          message: `No user matched Paystack account ${params.accountNumber || params.accountName || params.customerEmail || 'unknown'}.`,
        };
      }

      const channel = params.channel === 'card' ? 'card' : 'bank_transfer';
      const calc = calculateDepositAmounts(gross);
      const nowIso = new Date().toISOString();
      const authTok = params.suToken || params.userToken || '';
      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (authTok) pbHeaders.Authorization = `Bearer ${authTok}`;

      const txTitle =
        params.titleOverride ||
        (params.adminActor
          ? `Wallet Credited Manually (Admin)`
          : 'Wallet Funded via Paystack');
      const txService =
        params.serviceOverride ||
        (params.adminActor
          ? 'Admin Manual Wallet Credit'
          : channel === 'card'
          ? 'Paystack Checkout Deposit'
          : 'Paystack Deposit');
      const sessionSuffix = cleanSessionId ? ` • Session ID: ${cleanSessionId}` : '';
      const adminSuffix = params.adminActor
        ? ` • By Admin: ${params.adminActor.name} (${params.adminActor.id})${params.manualReason ? ` • Reason: ${params.manualReason}` : ''}`
        : '';
      const detailsText = params.titleOverride
        ? `${params.titleOverride} • Amount: ₦${calc.grossAmount.toLocaleString()} • Ref: ${cleanRef}${sessionSuffix}${adminSuffix}`
        : `Paystack ${params.adminActor ? 'Manual Credit' : channel === 'card' ? 'Checkout Payment' : 'Auto-Credit'} • Amount: ₦${calc.grossAmount.toLocaleString()} | Credited: ₦${calc.netAmount.toLocaleString()}${calc.feeAbsorbed ? ' (Fee Absorbed by Naznet)' : ` | Fee: ₦${calc.fee.toLocaleString()}`}${targetUser.accountNumber ? ` • Acc: ${targetUser.accountNumber}` : ''}${sessionSuffix}${adminSuffix}`;

      const beforeBalInfo = await deps
        .getServerUserMainBalance(targetUser.userId, params.suToken, params.userToken)
        .catch(() => null);
      const depositBalanceBefore = Math.max(0, Number(beforeBalInfo?.balance ?? 0));
      const depositBalanceAfter = depositBalanceBefore + calc.netAmount;

      const txPayload: Record<string, any> = {
        user_id: targetUser.userId,
        user_phone: targetUser.phone || '',
        type: 'DEPOSIT',
        direction: 'CREDIT',
        wallet: 'vtu',
        method: params.adminActor ? 'Admin Manual Credit' : 'Paystack',
        category: 'deposit',
        service: txService,
        title: txTitle,
        details: detailsText,
        amount: calc.netAmount,
        profit: 0,
        // Gateway fee recorded strictly for Admin visibility; User receives full netAmount (= grossAmount when NAZNET_ABSORB_FEE=true)
        provider_cost: params.adminActor ? 0 : calc.gatewayFee,
        status: 'success',
        reference: cleanRef,
        idempotency_key: cleanRef,
        balance_before: depositBalanceBefore,
        balance_after: depositBalanceAfter,
        metadata: {
          wallet: 'vtu',
          idempotency_key: cleanRef,
          balance_before: depositBalanceBefore,
          balance_after: depositBalanceAfter,
          method: params.adminActor ? 'Admin Manual Credit' : 'Paystack',
          event_type: params.eventType || 'wallet_funding',
          channel,
          gross_amount: calc.grossAmount,
          gateway_fee: params.adminActor ? 0 : calc.gatewayFee,
          fee_amount: params.adminActor ? 0 : calc.fee,
          fee_absorbed_by_naznet: calc.feeAbsorbed,
          net_amount: calc.netAmount,
          account_number: targetUser.accountNumber,
          account_name: params.accountName || '',
          bank_name: targetUser.bankName,
          source_bank: params.sourceBank || '',
          is_test_mode: false,
          paystack_ref: cleanRef,
          session_id: cleanSessionId,
          ...(params.adminActor
            ? {
                credited_by_admin_id: params.adminActor.id,
                credited_by_admin_name: params.adminActor.name,
                manual_reason: params.manualReason || '',
              }
            : {}),
        },
        created_at: nowIso,
      };

      let createdTxId = cleanRef;
      const txRes = await fetch(`${pbBase}/api/collections/transactions/records`, {
        method: 'POST',
        headers: pbHeaders,
        body: JSON.stringify(txPayload),
      });

      if (!txRes.ok) {
        const errText = await txRes.text().catch(() => '');
        return {
          ok: false,
          status: 502,
          message: `Failed to write deposit transaction (${txRes.status}): ${errText.slice(0, 140)}`,
        };
      }

      const createdTx = (await txRes.json().catch(() => ({}))) as any;
      if (createdTx?.id) createdTxId = String(createdTx.id);

      // Recompute authoritative wallet balance & update `users.wallet_balance` in PocketBase
      const afterBal = await deps.getServerUserMainBalance(
        targetUser.userId,
        params.suToken,
        params.userToken
      );
      const exactNewBalance = afterBal.balance;

      try {
        await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(targetUser.userId)}`, {
          method: 'PATCH',
          headers: pbHeaders,
          body: JSON.stringify({ wallet_balance: exactNewBalance }),
        });
      } catch {
        // non-fatal; computed balance from transactions is authoritative
      }

      const ledgerEntry: DepositLedgerEntry = {
        id: createdTxId,
        userId: targetUser.userId,
        userName: targetUser.fullName,
        userPhone: targetUser.phone,
        method: 'Paystack',
        channel,
        grossAmount: calc.grossAmount,
        fee: params.adminActor ? 0 : calc.fee,
        gatewayFee: params.adminActor ? 0 : calc.gatewayFee,
        feeAbsorbed: calc.feeAbsorbed,
        netAmount: calc.netAmount,
        status: 'success',
        reference: cleanRef,
        paystack_ref: cleanRef,
        session_id: cleanSessionId || undefined,
        accountNumber: targetUser.accountNumber,
        bankName: channel === 'card' ? 'Paystack Card' : targetUser.bankName,
        sourceBank: params.sourceBank || undefined,
        createdAt: nowIso,
      };

      vaStore.processedRefs.push(cleanRef);
      vaStore.deposits.unshift(ledgerEntry);
      await saveStoreToPb(params.suToken, params.adminActor ? 'admin_manual_credit' : 'paystack_webhook');

      return {
        ok: true,
        status: 200,
        idempotent: false,
        alreadyCredited: false,
        message: `₦${calc.netAmount.toLocaleString()} credited to ${targetUser.fullName}'s wallet.`,
        deposit: ledgerEntry,
        newBalance: exactNewBalance,
      };
    } finally {
      processingRefs.delete(cleanRef);
      if (sessionLockKey) processingRefs.delete(sessionLockKey);
    }
  }

  // ==================== 1. PROVISION PAYSTACK DEDICATED VIRTUAL ACCOUNT ====================
  app.post('/api/virtual-accounts/provision', async (req: Request, res: Response) => {
    try {
      const authUser = await resolvePbAuthUser(req);
      const adminCaller = authUser ? null : await deps.resolveSuperAdminCaller(req);
      if (!authUser && !adminCaller) {
        res.status(401).json({ success: false, message: 'Authentication required to provision Paystack virtual account.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const userId = authUser ? authUser.id : String(req.body?.userId || '').trim();
      if (!userId) {
        res.status(400).json({ success: false, message: 'Missing userId.' });
        return;
      }

      const record = await provisionVirtualAccountsForUser(
        {
          userId,
          fullName: String(req.body?.fullName || authUser?.name || 'Naznet User').trim(),
          email: String(req.body?.email || authUser?.email || '').trim().toLowerCase(),
          phone: String(req.body?.phone || authUser?.phone || '').trim(),
        },
        suToken,
        authUser?.token,
        {
          manualRetry: Boolean(req.body?.manualRetry),
          existingPbRow: authUser?.record,
        }
      );

      res.json({
        success: true,
        account: record,
        dvaAvailable: Boolean(record.paystack_account_number) || record.paystack_status !== 'unavailable',
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Could not provision Paystack virtual account.',
      });
    }
  });

  // ==================== 2. GET CURRENT USER PAYSTACK VIRTUAL ACCOUNT + LIVE BALANCE ====================
  app.get('/api/virtual-accounts/me', async (req: Request, res: Response) => {
    try {
      const authUser = await resolvePbAuthUser(req);
      if (!authUser) {
        res.status(401).json({ success: false, message: 'Sign in required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadStoreFromPb(suToken);

      let account = vaStore.accounts[authUser.id];
      const rawPbPaystackNum = String(authUser.record?.paystack_account_number || '').trim();
      const rawPbPaystackBank = String(authUser.record?.paystack_bank_name || '').trim();
      const rawPbPaystackName = String(authUser.record?.paystack_account_name || '').trim();
      const pbHasLegacy = isLegacyTestPaystackDva(rawPbPaystackNum, rawPbPaystackBank, rawPbPaystackName);
      const pbPaystackNum = pbHasLegacy ? '' : rawPbPaystackNum;
      const pbPaystackBank = pbHasLegacy ? '' : rawPbPaystackBank;
      const pbPaystackName = pbHasLegacy ? '' : rawPbPaystackName;

      const storeHasLegacy = Boolean(
        account &&
          isLegacyTestPaystackDva(
            account.paystack_account_number,
            account.paystack_bank_name,
            account.paystack_account_name
          )
      );
      const existingPaystackNum =
        pbPaystackNum || (storeHasLegacy ? '' : String(account?.paystack_account_number || '').trim());
      const resolvedBankName = existingPaystackNum
        ? pbPaystackBank || (!storeHasLegacy ? account?.paystack_bank_name : '') || 'Wema Bank'
        : '';
      const resolvedAccName = existingPaystackNum
        ? pbPaystackName ||
          (!storeHasLegacy ? account?.paystack_account_name : '') ||
          formatAccountHolderName(authUser.name || 'USER')
        : formatAccountHolderName(authUser.name || 'USER');
      const resolvedBankId = existingPaystackNum
        ? authUser.record?.paystack_bank_id ?? (!storeHasLegacy ? account?.paystack_bank_id : null) ?? null
        : null;

      const resolvedStatus: UserVirtualAccountRecord['paystack_status'] = existingPaystackNum
        ? 'active'
        : dvaGloballyUnavailable || account?.paystack_status === 'unavailable'
        ? 'unavailable'
        : account?.paystack_status === 'failed'
        ? 'failed'
        : 'pending';

      account = {
        userId: authUser.id,
        fullName: authUser.name || account?.fullName || 'Naznet User',
        email: authUser.email || account?.email || '',
        phone: authUser.phone || account?.phone || '',
        paystack_account_number: existingPaystackNum,
        paystack_bank_name: resolvedBankName,
        paystack_account_name: resolvedAccName,
        paystack_bank_id: resolvedBankId,
        paystack_customer_code:
          String(authUser.record?.paystack_customer_code || '').trim() ||
          account?.paystack_customer_code ||
          undefined,
        paystackDVA: buildPaystackDvaObject({
          accountNumber: existingPaystackNum,
          bankName: resolvedBankName,
          accountName: resolvedAccName,
          bankId: resolvedBankId,
        }),
        paystack_status: resolvedStatus,
        paystack_error: existingPaystackNum
          ? undefined
          : account?.paystack_error || (dvaGloballyUnavailable ? dvaUnavailableReason : undefined),
        updatedAt: account?.updatedAt || new Date().toISOString(),
      };
      vaStore.accounts[authUser.id] = account;

      // Scrub legacy test DVA from PocketBase or backfill valid live DVA
      if (pbHasLegacy && !existingPaystackNum) {
        patchUserRecordWithVirtualAccounts(authUser.id, account, suToken, authUser.token, {
          clearLegacyTestDva: true,
        }).catch(() => {});
        saveStoreToPb(suToken, authUser.id).catch(() => {});
      } else if (existingPaystackNum && !pbPaystackNum) {
        patchUserRecordWithVirtualAccounts(authUser.id, account, suToken, authUser.token).catch(() => {});
      }

      // Attempt Paystack DVA at most ONCE automatically when LIVE keys are present
      const shouldTryInitialDva =
        !existingPaystackNum &&
        isPaystackEnvConfigured() &&
        !dvaGloballyUnavailable &&
        account.paystack_status === 'pending' &&
        !lastPaystackAttemptByUser.has(authUser.id);

      if (shouldTryInitialDva) {
        account = await provisionVirtualAccountsForUser(
          {
            userId: authUser.id,
            fullName: authUser.name,
            email: authUser.email,
            phone: authUser.phone,
          },
          suToken,
          authUser.token,
          { existingPbRow: authUser.record }
        );
      } else if (!existingPaystackNum && !isPaystackEnvConfigured()) {
        account.paystack_status = 'unavailable';
        if (!account.paystack_error) {
          account.paystack_error = hasRejectedPaystackTestKey()
            ? 'Test keys are disabled. Set LIVE PAYSTACK_PUBLIC_KEY and PAYSTACK_SECRET_KEY in Environment Variables.'
            : 'PAYSTACK_SECRET_KEY is missing in ENV';
        }
      }

      const balInfo = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);

      // Merge deposits from in-memory/PB mirror + PocketBase `transactions` collection
      const depositMap = new Map<string, DepositLedgerEntry>();
      for (const d of vaStore.deposits) {
        if (d.userId === authUser.id) {
          depositMap.set(d.reference, {
            ...d,
            method: 'Paystack',
          });
        }
      }

      // Also fetch recent deposit transactions directly from PocketBase for this user
      try {
        const headers: Record<string, string> = {
          Accept: 'application/json',
          Authorization: `Bearer ${suToken || authUser.token}`,
        };
        const filter = encodeURIComponent(
          `user_id="${escapePbFilterLiteral(authUser.id)}" && (type="deposit" || category="deposit")`
        );
        const txRes = await fetch(
          `${pbBase}/api/collections/transactions/records?page=1&perPage=40&sort=-created&filter=${filter}`,
          { method: 'GET', headers }
        );
        if (txRes.ok) {
          const txData = (await txRes.json()) as any;
          const items = Array.isArray(txData?.items) ? txData.items : [];
          for (const row of items) {
            const ref = String(row.reference || row.id);
            if (depositMap.has(ref)) continue;
            const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
            const netAmt = Math.max(0, Number(meta.net_amount ?? row.amount ?? 0) || 0);
            const feeAbsorbed = meta.fee_absorbed_by_naznet !== false;
            const gatewayFeeAmt = Math.max(0, Number(meta.gateway_fee ?? row.provider_cost ?? 0) || 0);
            const feeAmt = Math.max(0, Number(meta.fee_amount ?? (feeAbsorbed ? 0 : gatewayFeeAmt)) || 0);
            const grossAmt = Math.max(netAmt, Number(meta.gross_amount ?? netAmt + feeAmt) || netAmt);
            const stLower = String(row.status || 'success').toLowerCase();
            const normStatus: 'success' | 'pending' | 'failed' =
              stLower === 'pending'
                ? 'pending'
                : ['failed', 'cancelled', 'rejected'].includes(stLower)
                ? 'failed'
                : 'success';
            const channel: 'bank_transfer' | 'card' =
              meta.channel === 'card' || String(row.service || '').toLowerCase().includes('card')
                ? 'card'
                : 'bank_transfer';

            depositMap.set(ref, {
              id: String(row.id),
              userId: authUser.id,
              method: 'Paystack',
              channel,
              grossAmount: grossAmt,
              fee: feeAmt,
              gatewayFee: gatewayFeeAmt,
              feeAbsorbed,
              netAmount: netAmt,
              status: normStatus,
              reference: ref,
              paystack_ref: meta.paystack_ref || ref,
              accountNumber: String(meta.account_number || account.paystack_account_number || ''),
              bankName: String(
                meta.bank_name || (channel === 'card' ? 'Paystack Card' : account.paystack_bank_name || 'Wema Bank')
              ),
              createdAt: String(row.created_at || row.created || new Date().toISOString()),
            });
          }
        }
      } catch {
        // ignore
      }

      const paystackDeposits = Array.from(depositMap.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

      res.json({
        success: true,
        account,
        paystackDVA: account.paystackDVA || null,
        dvaAvailable:
          Boolean(account.paystack_account_number) ||
          (!dvaGloballyUnavailable && account.paystack_status !== 'unavailable'),
        walletBalance: balInfo.balance,
        paystackDeposits: paystackDeposits.slice(0, 25),
        recentDeposits: paystackDeposits.slice(0, 25),
        pendingDeposits: paystackDeposits.filter((d) => d.status === 'pending').slice(0, 10),
        paystackConfigured: isPaystackEnvConfigured(),
        paystackPublicKey: getPaystackPublicKey(),
        isTestMode: false,
        paystackMode: 'LIVE',
        testKeysRejected: hasRejectedPaystackTestKey(),
        naznetAbsorbFee: isNaznetAbsorbFeeEnabled(),
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Could not load Paystack virtual account.',
      });
    }
  });

  // ==================== 3. WEBHOOK: POST /api/webhook/paystack & /api/paystack-webhook ====================
  async function handlePaystackWebhook(req: Request, res: Response, sourcePath: string): Promise<void> {
    const rawBodyBuf: Buffer = (req as any).rawBody || Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    const rawBodyStr = rawBodyBuf.toString('utf8');
    const headersJson = JSON.stringify(redactWebhookHeaders(req.headers));
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const event = String(body.event || '').trim().toLowerCase();
    const data = body.data && typeof body.data === 'object' ? body.data : body;
    const status = String(data.status || '').trim().toLowerCase();

    const paystackRef = String(
      data.reference ||
        data.transfer_code ||
        body.reference ||
        data.metadata?.reference ||
        ''
    ).trim();
    const sessionId = String(
      data.authorization?.sender_session_id ||
        data.metadata?.session_id ||
        data.session_id ||
        data.metadata?.nip_session_id ||
        body.session_id ||
        body.sessionId ||
        ''
    ).trim();
    const destinationAccount = String(
      data.authorization?.receiver_bank_account_number ||
        data.authorization?.account_number ||
        data.dedicated_account?.account_number ||
        data.metadata?.receiver_account_number ||
        data.metadata?.account_number ||
        data.metadata?.dedicated_account_number ||
        data.receiver_account_number ||
        data.account_number ||
        data.recipient?.details?.account_number ||
        body.accountNumber ||
        body.paystack_account_number ||
        body.account_number ||
        ''
    ).replace(/\s+/g, '').trim();
    const customerNameFromParts = [data.customer?.first_name, data.customer?.last_name]
      .filter(Boolean)
      .join(' ')
      .trim();
    const accountName = String(
      data.dedicated_account?.account_name ||
        data.authorization?.account_name ||
        data.metadata?.account_name ||
        data.recipient?.name ||
        customerNameFromParts ||
        body.accountName ||
        body.account_name ||
        ''
    ).trim();
    const rawAmountKobo = Number(data.amount ?? body.amount ?? 0);
    const amountNaira =
      Number.isFinite(rawAmountKobo) && rawAmountKobo > 0
        ? Math.round(rawAmountKobo / 100)
        : 0;

    let suToken: string | null = null;
    try {
      suToken = await deps.resolveServerPbSuperuserToken(req, false);
    } catch {
      suToken = null;
    }

    const logAndSend = async (
      httpStatus: number,
      outcome: PaystackWebhookLogEntry['outcome'],
      signatureValid: boolean,
      payload: Record<string, any>,
      errorMessage = ''
    ) => {
      await recordWebhookLog(
        {
          source_path: sourcePath,
          event,
          status,
          outcome,
          signature_valid: signatureValid,
          reference: paystackRef,
          session_id: sessionId,
          account_number: destinationAccount,
          account_name: accountName,
          amount_naira: amountNaira,
          http_status: httpStatus,
          error_message: errorMessage,
          headers_json: headersJson,
          raw_body: rawBodyStr,
        },
        suToken
      );
      res.status(httpStatus).json(payload);
    };

    try {
      if (hasRejectedPaystackTestKey()) {
        const msg = 'Test keys are disabled. Configure LIVE Paystack keys (pk_live_ / sk_live_).';
        await logAndSend(503, 'error', false, { ok: false, message: msg }, msg);
        return;
      }

      const modernSigHeader = String(req.headers['paystack-signature'] || '').trim();
      const legacySigHeader = String(req.headers['x-paystack-signature'] || '').trim();
      const webhookSecret = getPaystackWebhookSecret();
      const secretKey = getPaystackSecretKey();

      let signatureVerified = false;
      if (modernSigHeader) {
        const keyToVerify = webhookSecret || secretKey;
        if (!keyToVerify) {
          const msg = 'Paystack webhook unauthorized: signing secret is not configured.';
          await logAndSend(401, 'invalid_signature', false, { ok: false, message: msg }, msg);
          return;
        }
        signatureVerified = verifyModernPaystackSignature(modernSigHeader, rawBodyBuf, keyToVerify);
      } else if (legacySigHeader) {
        const keyToVerify = secretKey || webhookSecret;
        if (!keyToVerify) {
          const msg = 'Paystack webhook unauthorized: LIVE PAYSTACK_SECRET_KEY is not configured.';
          await logAndSend(401, 'invalid_signature', false, { ok: false, message: msg }, msg);
          return;
        }
        const expectedSig = crypto.createHmac('sha512', keyToVerify).update(rawBodyBuf).digest('hex');
        signatureVerified = timingSafeStringEqual(legacySigHeader.toLowerCase(), expectedSig.toLowerCase());
      } else {
        const msg =
          !secretKey && !webhookSecret
            ? 'Paystack webhook unauthorized: signing secret is not configured.'
            : 'Missing Paystack webhook signature.';
        await logAndSend(401, 'missing_signature', false, { ok: false, message: msg }, msg);
        return;
      }

      if (!signatureVerified) {
        const msg = 'Invalid Paystack webhook signature.';
        await logAndSend(401, 'invalid_signature', false, { ok: false, message: msg }, msg);
        return;
      }

      const isSupportedCreditEvent =
        event === 'charge.success' ||
        event === 'transfer.success' ||
        event === 'dedicated_naira_account' ||
        event.startsWith('dedicated_naira_account.');

      if (!isSupportedCreditEvent || (status && status !== 'success' && status !== 'successful')) {
        const msg = `Logged & ignored Paystack event: ${event || 'unknown'} (status=${status || 'none'})`;
        await logAndSend(200, 'ignored', true, { ok: true, ignored: true, message: msg }, msg);
        return;
      }

      if (!paystackRef) {
        const msg = 'Missing Paystack transaction reference.';
        await logAndSend(400, 'invalid_payload', true, { ok: false, message: msg }, msg);
        return;
      }

      if (!Number.isFinite(amountNaira) || amountNaira <= 0) {
        const msg = 'Invalid webhook deposit amount.';
        await logAndSend(400, 'invalid_payload', true, { ok: false, message: msg }, msg);
        return;
      }

      const customerEmail = String(data.customer?.email || body.customerEmail || '').trim();
      const customerCode = String(data.customer?.customer_code || body.customerCode || '').trim();
      const rawChannel = String(data.channel || '').trim().toLowerCase();
      const channel: 'bank_transfer' | 'card' =
        rawChannel === 'dedicated_nuban' ||
        rawChannel === 'dedicated_naira_account' ||
        event === 'transfer.success' ||
        event.startsWith('dedicated_naira_account') ||
        (destinationAccount && rawChannel === 'bank_transfer')
          ? 'bank_transfer'
          : rawChannel === 'card' || rawChannel === 'ussd' || rawChannel === 'bank'
          ? 'card'
          : 'bank_transfer';
      const sourceBank = String(
        data.authorization?.sender_bank ||
          data.authorization?.bank ||
          data.authorization?.receiver_bank ||
          data.dedicated_account?.bank?.name ||
          data.recipient?.details?.bank_name ||
          body.sourceBank ||
          ''
      ).trim();

      const explicitUserId = String(data.metadata?.user_id || body.userId || '').trim() || undefined;

      const result = await processIdempotentDeposit({
        reference: paystackRef,
        sessionId,
        grossAmount: amountNaira,
        accountNumber: destinationAccount,
        accountName,
        channel,
        customerEmail,
        customerCode,
        explicitUserId,
        sourceBank,
        eventType: 'wallet_funding',
        suToken,
      });

      const outcome: PaystackWebhookLogEntry['outcome'] = result.ok
        ? result.alreadyCredited || result.idempotent
          ? 'duplicate'
          : 'credited'
        : result.status === 404
        ? 'unmatched_user'
        : 'error';

      await logAndSend(result.status, outcome, true, result, result.ok ? '' : result.message);
    } catch (err: any) {
      const msg = err?.message || 'Paystack webhook processing failed.';
      await logAndSend(500, 'error', false, { ok: false, message: msg }, msg);
    }
  }

  app.post('/api/webhook/paystack', (req: Request, res: Response) => {
    void handlePaystackWebhook(req, res, '/api/webhook/paystack');
  });
  app.post('/api/paystack-webhook', (req: Request, res: Response) => {
    void handlePaystackWebhook(req, res, '/api/paystack-webhook');
  });

  // ==================== 3b. PAYSTACK CHECKOUT: INITIALIZE TRANSACTION (LIVE ONLY) ====================
  app.post('/api/paystack/card/initialize', async (req: Request, res: Response) => {
    try {
      const authUser = await resolvePbAuthUser(req);
      if (!authUser) {
        res.status(401).json({ success: false, message: 'Sign in required to fund wallet.' });
        return;
      }

      if (hasRejectedPaystackTestKey()) {
        res.status(503).json({
          success: false,
          message: 'Test keys are disabled. Configure LIVE Paystack keys (pk_live_ / sk_live_).',
        });
        return;
      }

      const secretKey = getPaystackSecretKey();
      const publicKey = getPaystackPublicKey();
      if (!secretKey || !publicKey) {
        res.status(503).json({
          success: false,
          message: 'Paystack LIVE keys are not configured yet. Please set PAYSTACK_PUBLIC_KEY and PAYSTACK_SECRET_KEY in Environment Variables.',
        });
        return;
      }

      const rawAmount = Number(req.body?.amount);
      const amount = Math.round(rawAmount);
      if (!Number.isFinite(amount) || amount < 100) {
        res.status(400).json({ success: false, message: 'Minimum funding amount is ₦100.' });
        return;
      }
      if (amount > 10_000_000) {
        res.status(400).json({ success: false, message: 'Maximum single funding amount is ₦10,000,000.' });
        return;
      }

      const reqChannel = String(req.body?.channel || '').trim().toLowerCase();
      const allowedChannels =
        reqChannel === 'card'
          ? ['card']
          : reqChannel === 'ussd'
          ? ['ussd']
          : reqChannel === 'bank'
          ? ['bank']
          : reqChannel === 'bank_transfer'
          ? ['bank_transfer']
          : ['card', 'bank', 'ussd', 'bank_transfer'];

      const reference = `NAZ_PSK_${authUser.id.slice(0, 8)}_${Date.now()}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const customerEmail = authUser.email || `${authUser.id}@naznet.ng`;

      const initRes = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          email: customerEmail,
          amount: amount * 100, // Paystack expects kobo
          reference,
          currency: 'NGN',
          channels: allowedChannels,
          metadata: {
            user_id: authUser.id,
            full_name: authUser.name,
            phone: authUser.phone,
            wallet: 'naznet_vtu',
            selected_channel: reqChannel || 'all',
            source: 'naznet_live_checkout',
          },
        }),
      });

      const initData = (await initRes.json().catch(() => ({}))) as any;
      if (!initRes.ok || !initData?.status || !initData?.data?.reference) {
        res.status(502).json({
          success: false,
          message: String(initData?.message || 'Could not initialize Paystack checkout.'),
        });
        return;
      }

      const resolvedRef = String(initData.data.reference);
      pendingCheckoutSessions.set(resolvedRef, {
        userId: authUser.id,
        expectedAmount: amount,
        channel: reqChannel || 'all',
        createdAt: Date.now(),
      });
      // Clean up expired session trackers (> 2 hours)
      if (pendingCheckoutSessions.size > 500) {
        const cutoff = Date.now() - 2 * 60 * 60 * 1000;
        for (const [k, v] of pendingCheckoutSessions.entries()) {
          if (v.createdAt < cutoff) pendingCheckoutSessions.delete(k);
        }
      }

      res.json({
        success: true,
        reference: resolvedRef,
        accessCode: String(initData.data.access_code || ''),
        authorizationUrl: String(initData.data.authorization_url || ''),
        publicKey,
        email: customerEmail,
        amount,
        amountKobo: amount * 100,
        channels: allowedChannels,
        isTestMode: false,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to initialize Paystack checkout.',
      });
    }
  });

  // ==================== 3c. PAYSTACK CHECKOUT: VERIFY & CREDIT WALLET (IDEMPOTENT, LIVE ONLY) ====================
  app.post('/api/paystack/card/verify', async (req: Request, res: Response) => {
    try {
      const authUser = await resolvePbAuthUser(req);
      if (!authUser) {
        res.status(401).json({ success: false, message: 'Sign in required.' });
        return;
      }

      if (hasRejectedPaystackTestKey()) {
        res.status(503).json({
          success: false,
          message: 'Test keys are disabled. Configure LIVE Paystack keys (pk_live_ / sk_live_).',
        });
        return;
      }

      const secretKey = getPaystackSecretKey();
      if (!secretKey) {
        res.status(503).json({
          success: false,
          message: 'Paystack LIVE secret key is not configured on the server.',
        });
        return;
      }

      const reference = String(req.body?.reference || '').trim().replace(/[^a-zA-Z0-9_|-]/g, '');
      if (!reference) {
        res.status(400).json({ success: false, message: 'Payment Not Verified - Contact Support' });
        return;
      }

      const verifyRes = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${secretKey}`,
            Accept: 'application/json',
          },
        }
      );

      const verifyData = (await verifyRes.json().catch(() => ({}))) as any;
      const tx = verifyData?.data;
      if (!verifyRes.ok || !verifyData?.status || !tx) {
        res.status(400).json({
          success: false,
          message: 'Payment Not Verified - Contact Support',
          detail: String(verifyData?.message || 'Paystack could not verify this payment reference.'),
        });
        return;
      }

      if (String(tx.status || '').toLowerCase() !== 'success') {
        res.status(400).json({
          success: false,
          status: String(tx.status || 'pending'),
          message: 'Payment Not Verified - Contact Support',
          detail: `Paystack status: ${tx.status || 'pending'}`,
        });
        return;
      }

      // Ensure the verified payment belongs to the signed-in user
      const metaUserId = String(tx.metadata?.user_id || '').trim();
      const txEmail = String(tx.customer?.email || '').trim().toLowerCase();
      if (metaUserId && metaUserId !== authUser.id) {
        res.status(403).json({
          success: false,
          message: 'Payment Not Verified - Contact Support',
        });
        return;
      }
      if (!metaUserId && txEmail && authUser.email && txEmail !== authUser.email) {
        res.status(403).json({
          success: false,
          message: 'Payment Not Verified - Contact Support',
        });
        return;
      }

      const amountNaira = Math.round(Number(tx.amount || 0) / 100);
      if (!Number.isFinite(amountNaira) || amountNaira <= 0) {
        res.status(400).json({ success: false, message: 'Payment Not Verified - Contact Support' });
        return;
      }

      // Validate verified Paystack amount against initialized checkout session when present
      const session = pendingCheckoutSessions.get(reference);
      if (session) {
        if (session.userId !== authUser.id || amountNaira < session.expectedAmount) {
          res.status(400).json({
            success: false,
            message: 'Payment Not Verified - Contact Support',
          });
          return;
        }
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const result = await processIdempotentDeposit({
        reference,
        grossAmount: amountNaira,
        accountNumber: String(authUser.record?.paystack_account_number || ''),
        channel: 'card',
        customerEmail: txEmail || authUser.email,
        customerCode: String(tx.customer?.customer_code || ''),
        explicitUserId: authUser.id,
        fallbackUser: {
          userId: authUser.id,
          fullName: authUser.name,
          phone: authUser.phone,
        },
        sourceBank: String(
          tx.authorization?.bank || tx.authorization?.brand || tx.channel || 'Paystack'
        ).trim(),
        suToken,
        userToken: authUser.token,
      });

      if (!result.ok) {
        res.status(result.status || 400).json({
          success: false,
          message: 'Payment Not Verified - Contact Support',
        });
        return;
      }

      pendingCheckoutSessions.delete(reference);
      const balInfo = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
      res.json({
        success: true,
        alreadyCredited: Boolean(result.alreadyCredited),
        amount: amountNaira,
        reference,
        newBalance: result.newBalance ?? balInfo.balance,
        deposit: result.deposit,
        message: 'Payment Successful - Naznet Balance Updated',
      });
    } catch {
      res.status(500).json({
        success: false,
        message: 'Payment Not Verified - Contact Support',
      });
    }
  });

  // ==================== 4. ADMIN: VIEW ALL PAYSTACK VIRTUAL ACCOUNTS ====================
  app.get('/api/admin/virtual-accounts', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authentication required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadStoreFromPb(suToken);

      res.json({
        success: true,
        accounts: vaStore.accounts,
        recentDeposits: vaStore.deposits.slice(0, 100),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to load virtual accounts.' });
    }
  });

  // ==================== 5. ADMIN: REGENERATE PAYSTACK ACCOUNT FOR A USER ====================
  app.post('/api/admin/virtual-accounts/regenerate/:userId', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authentication required.' });
        return;
      }

      const userId = String(req.params.userId || '').trim();
      if (!userId) {
        res.status(400).json({ success: false, message: 'Missing userId.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);

      const record = await provisionVirtualAccountsForUser(
        {
          userId,
          fullName: String(req.body?.fullName || vaStore.accounts[userId]?.fullName || 'Naznet User').trim(),
          email: String(req.body?.email || vaStore.accounts[userId]?.email || '').trim().toLowerCase(),
          phone: String(req.body?.phone || vaStore.accounts[userId]?.phone || '').trim(),
        },
        suToken,
        undefined,
        { forceNew: true }
      );

      res.json({
        success: true,
        message: `Regenerated Paystack account for ${record.fullName}.`,
        account: record,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to regenerate Paystack account.' });
    }
  });

  // ==================== 6. PAYSTACK ENVIRONMENT MODE ====================
  app.get('/api/virtual-accounts/mode', (_req: Request, res: Response) => {
    res.json({
      success: true,
      isTestMode: false,
      paystackMode: 'LIVE',
      paystackConfigured: isPaystackEnvConfigured(),
      testKeysRejected: hasRejectedPaystackTestKey(),
      paystackPublicKey: getPaystackPublicKey(),
      naznetAbsorbFee: isNaznetAbsorbFeeEnabled(),
    });
  });

  // ==================== 7. MULTI-FIELD P2P RECIPIENT LOOKUP & ATOMIC TRANSFER ====================
  const p2pActiveSenders = new Set<string>();
  const p2pCompletedRefs = new Map<
    string,
    { reference: string; newBalance: number; recipientName: string; recipientAccount: string; amount: number }
  >();

  function buildPhoneLookupVariants(digits: string): string[] {
    const out = new Set<string>();
    const clean = digits.replace(/\D/g, '');
    if (!clean) return [];
    out.add(clean);
    if (clean.length === 11 && clean.startsWith('0')) {
      out.add(`234${clean.slice(1)}`);
      out.add(`+234${clean.slice(1)}`);
      out.add(clean.slice(1));
    } else if (clean.length === 13 && clean.startsWith('234')) {
      out.add(`0${clean.slice(3)}`);
      out.add(`+${clean}`);
      out.add(clean.slice(3));
    } else if (clean.length === 10 && /^[789]/.test(clean)) {
      out.add(`0${clean}`);
      out.add(`234${clean}`);
    }
    return Array.from(out);
  }

  async function querySinglePbUserByField(
    field: string,
    value: string,
    headers: Record<string, string>
  ): Promise<any | null> {
    if (!value) return null;
    try {
      const filter = encodeURIComponent(`${field}="${escapePbFilterLiteral(value)}"`);
      const uRes = await fetch(
        `${pbBase}/api/collections/users/records?perPage=1&filter=${filter}`,
        { method: 'GET', headers }
      );
      if (!uRes.ok) return null;
      const data = (await uRes.json()) as any;
      const u = Array.isArray(data?.items) ? data.items[0] : null;
      return u?.id ? u : null;
    } catch {
      return null;
    }
  }

  async function lookupRecipientAcrossAllFields(
    rawQuery: string,
    suToken: string | null,
    fallbackToken?: string
  ): Promise<{
    id: string;
    name: string;
    phone: string;
    accountNumber: string;
    bankName: string;
    matchedBy: 'paystack_account_number' | 'account_number' | 'phone';
  } | null> {
    await loadStoreFromPb(suToken);
    const digits = String(rawQuery || '').replace(/\D/g, '').trim();
    if (digits.length < 10 || digits.length > 14) return null;

    const phoneVariants = buildPhoneLookupVariants(digits);
    const authTok = suToken || fallbackToken || '';
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (authTok) headers.Authorization = `Bearer ${authTok}`;

    const formatPbUser = (
      u: any,
      matchedBy: 'paystack_account_number' | 'account_number' | 'phone',
      fallbackAcc?: string
    ) => {
      const va = vaStore.accounts[String(u.id)];
      const rawPs = String(u.paystack_account_number || '').trim();
      const rawPsBank = String(u.paystack_bank_name || '').trim();
      const rawPsName = String(u.paystack_account_name || '').trim();
      const psLegacy = isLegacyTestPaystackDva(rawPs, rawPsBank, rawPsName);
      const resolvedAcc = String(
        (!psLegacy ? rawPs : '') ||
          va?.paystack_account_number ||
          u.account_number ||
          u.virtual_account_number ||
          fallbackAcc ||
          digits
      ).trim();
      const resolvedName = String(
        u.full_name || u.name || va?.fullName || u.username || 'Naznet User'
      ).trim();
      const resolvedPhone = String(u.phone || u.phone_number || va?.phone || '').trim();
      const resolvedBank = String(
        (!psLegacy ? rawPsBank : '') || va?.paystack_bank_name || 'Wema Bank'
      ).trim();
      return {
        id: String(u.id),
        name: resolvedName,
        phone: resolvedPhone,
        accountNumber: resolvedAcc,
        bankName: resolvedBank,
        matchedBy,
      };
    };

    // 1. Check server vaStore first (fast in-memory + PocketBase synced Paystack map)
    for (const rec of Object.values(vaStore.accounts)) {
      const recPaystackAcc = String(rec.paystack_account_number || '').replace(/\D/g, '');
      const recPhone = String(rec.phone || '').replace(/\D/g, '');
      const matchedPaystack = Boolean(recPaystackAcc && recPaystackAcc === digits);
      const matchedPhone =
        !matchedPaystack &&
        Boolean(recPhone && phoneVariants.some((pv) => pv.replace(/\D/g, '') === recPhone));

      if (matchedPaystack || matchedPhone) {
        const matchedBy = matchedPaystack ? 'paystack_account_number' : 'phone';
        const fallbackAcc = rec.paystack_account_number || digits;
        try {
          const uRes = await fetch(
            `${pbBase}/api/collections/users/records/${encodeURIComponent(rec.userId)}`,
            { method: 'GET', headers }
          );
          if (uRes.ok) {
            const u = (await uRes.json()) as any;
            if (u?.id) {
              return formatPbUser(u, matchedBy, fallbackAcc);
            }
          }
        } catch {
          // fallback to vaStore record
        }
        return {
          id: rec.userId,
          name: rec.fullName || 'Naznet User',
          phone: rec.phone || '',
          accountNumber: fallbackAcc,
          bankName: rec.paystack_bank_name || 'Wema Bank',
          matchedBy,
        };
      }
    }

    // 2. Search PocketBase `users` across paystack_account_number, account_number, virtual_account_number, AND phone
    const byPaystack = await querySinglePbUserByField('paystack_account_number', digits, headers);
    if (byPaystack) return formatPbUser(byPaystack, 'paystack_account_number', digits);

    const byAccountNumber = await querySinglePbUserByField('account_number', digits, headers);
    if (byAccountNumber) return formatPbUser(byAccountNumber, 'account_number', digits);

    const byVirtualAccount = await querySinglePbUserByField('virtual_account_number', digits, headers);
    if (byVirtualAccount) return formatPbUser(byVirtualAccount, 'account_number', digits);

    for (const pv of phoneVariants) {
      const byPhone = await querySinglePbUserByField('phone', pv, headers);
      if (byPhone) return formatPbUser(byPhone, 'phone');
      const byPhoneNumber = await querySinglePbUserByField('phone_number', pv, headers);
      if (byPhoneNumber) return formatPbUser(byPhoneNumber, 'phone');
    }

    return null;
  }

  app.get('/api/wallet/lookup-recipient', async (req: Request, res: Response) => {
    try {
      const authUser = await resolvePbAuthUser(req);
      if (!authUser) {
        res.status(401).json({ success: false, found: false, message: 'Sign in required.' });
        return;
      }

      const rawQuery = String(req.query.query || req.query.account || '').trim();
      const digits = rawQuery.replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 14) {
        res.status(400).json({
          success: false,
          found: false,
          message: 'Enter a valid 10-digit account number or 11-digit phone number.',
        });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const matched = await lookupRecipientAcrossAllFields(digits, suToken, authUser.token);

      if (!matched) {
        res.status(404).json({
          success: false,
          found: false,
          message: 'User not found',
        });
        return;
      }

      if (matched.id === authUser.id) {
        res.status(400).json({
          success: false,
          found: false,
          isSelf: true,
          message: 'Cannot transfer to your own account',
        });
        return;
      }

      res.json({
        success: true,
        found: true,
        recipient: {
          id: matched.id,
          name: matched.name,
          accountNumber: matched.accountNumber,
          bankName: matched.bankName,
          matchedBy: matched.matchedBy,
        },
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        found: false,
        message: err?.message || 'Could not look up recipient.',
      });
    }
  });

  app.post('/api/wallet/p2p-transfer', async (req: Request, res: Response) => {
    const authUser = await resolvePbAuthUser(req);
    if (!authUser) {
      res.status(401).json({ success: false, message: 'Sign in required.' });
      return;
    }

    if (p2pActiveSenders.has(authUser.id)) {
      res.status(409).json({
        success: false,
        message: 'A transfer is already being processed. Please wait.',
      });
      return;
    }

    p2pActiveSenders.add(authUser.id);

    try {
      const rawAmount = Number(req.body?.amount);
      const amount = Math.round(rawAmount * 100) / 100;
      const recipientQuery = String(req.body?.recipientQuery || req.body?.recipientAccount || '').trim();
      const explicitRecipientId = String(req.body?.recipientId || '').trim();
      const rawIdempotencyKey = String(req.body?.idempotencyKey || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);

      if (!Number.isFinite(amount) || amount < 100) {
        res.status(400).json({ success: false, message: 'Minimum transfer amount is ₦100.' });
        return;
      }
      if (amount > 10_000_000) {
        res.status(400).json({ success: false, message: 'Transfer amount exceeds single-transfer limit.' });
        return;
      }

      // Check idempotency cache to prevent accidental double-credit on retries
      if (rawIdempotencyKey && p2pCompletedRefs.has(rawIdempotencyKey)) {
        const cached = p2pCompletedRefs.get(rawIdempotencyKey)!;
        res.json({
          success: true,
          alreadyProcessed: true,
          reference: cached.reference,
          amount: cached.amount,
          fee: 0,
          newBalance: cached.newBalance,
          recipient: {
            name: cached.recipientName,
            accountNumber: cached.recipientAccount,
          },
          isTestMode: isPaystackTestModeEnv(),
        });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const authTok = suToken || authUser.token;
      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (authTok) pbHeaders.Authorization = `Bearer ${authTok}`;

      // Verify sender account is not frozen
      const senderIsFrozen =
        authUser.record?.is_frozen === true ||
        String(authUser.record?.account_status || authUser.record?.status || '').toLowerCase() === 'frozen';
      if (senderIsFrozen) {
        res.status(403).json({
          success: false,
          message: 'Account Frozen: Transfers are disabled while your account is frozen.',
        });
        return;
      }

      // Resolve recipient securely on the server across paystack_account_number, account_number, and phone
      let recipient = recipientQuery
        ? await lookupRecipientAcrossAllFields(recipientQuery, suToken, authUser.token)
        : null;

      if (!recipient && explicitRecipientId) {
        const uRes = await fetch(
          `${pbBase}/api/collections/users/records/${encodeURIComponent(explicitRecipientId)}`,
          { method: 'GET', headers: pbHeaders }
        );
        if (uRes.ok) {
          const u = (await uRes.json()) as any;
          if (u?.id) {
            const va = vaStore.accounts[String(u.id)];
            recipient = {
              id: String(u.id),
              name: String(u.full_name || u.name || va?.fullName || 'Naznet User').trim(),
              phone: String(u.phone || u.phone_number || va?.phone || '').trim(),
              accountNumber: String(
                u.paystack_account_number || va?.paystack_account_number || u.account_number || ''
              ).trim(),
              bankName: String(u.paystack_bank_name || va?.paystack_bank_name || 'Wema Bank').trim(),
              matchedBy: 'paystack_account_number',
            };
          }
        }
      }

      if (!recipient) {
        res.status(404).json({ success: false, message: 'User not found' });
        return;
      }

      if (recipient.id === authUser.id) {
        res.status(400).json({ success: false, message: 'Cannot transfer to your own account' });
        return;
      }

      // Authoritative sender balance check
      const senderBalInfo = await deps.getServerUserMainBalance(authUser.id, authTok);
      const senderCurrentBal = Math.max(0, Number(senderBalInfo.balance || 0));
      if (senderCurrentBal < amount) {
        res.status(400).json({
          success: false,
          message: `Insufficient balance. Your wallet balance is ₦${senderCurrentBal.toLocaleString('en-NG')}.`,
          currentBalance: senderCurrentBal,
        });
        return;
      }

      const transferRef =
        rawIdempotencyKey ||
        `TRF-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      // Guard against DB replay with same reference
      if (await hasExistingTransactionRef(transferRef, suToken, authUser.token)) {
        res.status(409).json({
          success: false,
          message: 'Duplicate transfer reference detected. Refresh your balance.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const senderVa = vaStore.accounts[authUser.id];
      const senderAcct = String(
        authUser.record?.paystack_account_number ||
          senderVa?.paystack_account_number ||
          authUser.record?.account_number ||
          authUser.phone ||
          ''
      ).trim();

      const receiverBeforeBalInfo = await deps
        .getServerUserMainBalance(recipient.id, authTok)
        .catch(() => null);
      const receiverCurrentBal = Math.max(0, Number(receiverBeforeBalInfo?.balance ?? 0));
      const expectedSenderAfter = Math.max(0, senderCurrentBal - Math.abs(amount));
      const expectedReceiverAfter = receiverCurrentBal + Math.abs(amount);

      // 1. Insert Sender Debit transaction (atomic step 1)
      const senderTxRes = await fetch(`${pbBase}/api/collections/transactions/records`, {
        method: 'POST',
        headers: pbHeaders,
        body: JSON.stringify({
          user_id: authUser.id,
          user_phone: authUser.phone || '',
          type: 'TRANSFER_OUT',
          direction: 'DEBIT',
          wallet: 'vtu',
          category: 'transfer',
          title: `Transfer Out - ${recipient.name}`,
          service: 'Transfer',
          details: `To ${recipient.name} (${recipient.accountNumber}) • Ref: ${transferRef}`,
          amount: Math.abs(amount),
          profit: 0,
          provider_cost: 0,
          status: 'success',
          reference: transferRef,
          idempotency_key: `${transferRef}:out`,
          balance_before: senderCurrentBal,
          balance_after: expectedSenderAfter,
          method: 'Naznet Wallet',
          metadata: {
            wallet: 'vtu',
            idempotency_key: `${transferRef}:out`,
            balance_before: senderCurrentBal,
            balance_after: expectedSenderAfter,
            transfer_kind: 'p2p_vtu',
            direction: 'out',
            sender_id: authUser.id,
            sender_name: authUser.name,
            receiver_id: recipient.id,
            receiver_name: recipient.name,
            receiver_uid: recipient.accountNumber,
          },
          created_at: nowIso,
        }),
      });

      if (!senderTxRes.ok) {
        res.status(500).json({
          success: false,
          message: 'Transfer failed while debiting sender wallet.',
        });
        return;
      }

      const senderTxRecord = (await senderTxRes.json()) as any;
      const senderTxId = String(senderTxRecord?.id || '');

      // 2. Insert Receiver Credit transaction with SAME reference (atomic step 2)
      const receiverTxRes = await fetch(`${pbBase}/api/collections/transactions/records`, {
        method: 'POST',
        headers: pbHeaders,
        body: JSON.stringify({
          user_id: recipient.id,
          user_phone: recipient.phone || '',
          type: 'TRANSFER_IN',
          direction: 'CREDIT',
          wallet: 'vtu',
          category: 'transfer',
          title: `Transfer In - ${authUser.name}`,
          service: 'Transfer',
          details: `From ${authUser.name} (${senderAcct}) • Ref: ${transferRef}`,
          amount: Math.abs(amount),
          profit: 0,
          provider_cost: 0,
          status: 'success',
          reference: transferRef,
          idempotency_key: `${transferRef}:in`,
          balance_before: receiverCurrentBal,
          balance_after: expectedReceiverAfter,
          method: 'Naznet Wallet',
          metadata: {
            wallet: 'vtu',
            idempotency_key: `${transferRef}:in`,
            balance_before: receiverCurrentBal,
            balance_after: expectedReceiverAfter,
            transfer_kind: 'p2p_vtu',
            direction: 'in',
            sender_id: authUser.id,
            sender_name: authUser.name,
            sender_uid: senderAcct,
            receiver_id: recipient.id,
            receiver_name: recipient.name,
          },
          created_at: nowIso,
        }),
      });

      if (!receiverTxRes.ok) {
        // Atomic rollback: delete sender debit transaction so neither side is mutated
        if (senderTxId) {
          await fetch(
            `${pbBase}/api/collections/transactions/records/${encodeURIComponent(senderTxId)}`,
            { method: 'DELETE', headers: pbHeaders }
          ).catch(() => {});
        }
        res.status(500).json({
          success: false,
          message: 'Transfer failed while crediting recipient. Your wallet was not debited.',
        });
        return;
      }

      // 3. Recompute and persist BOTH users' authoritative `wallet_balance` in PocketBase
      const [freshSenderBalInfo, freshReceiverBalInfo] = await Promise.all([
        deps.getServerUserMainBalance(authUser.id, authTok),
        deps.getServerUserMainBalance(recipient.id, authTok),
      ]);

      const newSenderBalance = Math.max(0, Number(freshSenderBalInfo.balance ?? senderCurrentBal - amount));
      const newReceiverBalance = Math.max(0, Number(freshReceiverBalInfo.balance ?? amount));

      await Promise.all([
        fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(authUser.id)}`, {
          method: 'PATCH',
          headers: pbHeaders,
          body: JSON.stringify({ wallet_balance: newSenderBalance }),
        }).catch(() => {}),
        fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(recipient.id)}`, {
          method: 'PATCH',
          headers: pbHeaders,
          body: JSON.stringify({ wallet_balance: newReceiverBalance }),
        }).catch(() => {}),
      ]);

      if (rawIdempotencyKey) {
        p2pCompletedRefs.set(rawIdempotencyKey, {
          reference: transferRef,
          newBalance: newSenderBalance,
          recipientName: recipient.name,
          recipientAccount: recipient.accountNumber,
          amount,
        });
      }

      res.json({
        success: true,
        reference: transferRef,
        amount,
        fee: 0,
        newBalance: newSenderBalance,
        receiverNewBalance: newReceiverBalance,
        recipient: {
          id: recipient.id,
          name: recipient.name,
          accountNumber: recipient.accountNumber,
          bankName: recipient.bankName,
        },
        isTestMode: isPaystackTestModeEnv(),
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Transfer failed. Please try again.',
      });
    } finally {
      p2pActiveSenders.delete(authUser.id);
    }
  });

  function extractPaystackTxMetadata(tx: any) {
    const reference = String(tx?.reference || tx?.transfer_code || '').trim();
    const sessionId = String(
      tx?.authorization?.sender_session_id ||
        tx?.metadata?.session_id ||
        tx?.session_id ||
        tx?.metadata?.nip_session_id ||
        ''
    ).trim();
    const accountNumber = String(
      tx?.authorization?.receiver_bank_account_number ||
        tx?.authorization?.account_number ||
        tx?.dedicated_account?.account_number ||
        tx?.metadata?.receiver_account_number ||
        tx?.metadata?.account_number ||
        tx?.metadata?.dedicated_account_number ||
        tx?.receiver_account_number ||
        tx?.account_number ||
        ''
    ).replace(/\s+/g, '').trim();
    const customerNameFromParts = [tx?.customer?.first_name, tx?.customer?.last_name]
      .filter(Boolean)
      .join(' ')
      .trim();
    const accountName = String(
      tx?.dedicated_account?.account_name ||
        tx?.authorization?.account_name ||
        tx?.metadata?.account_name ||
        customerNameFromParts ||
        ''
    ).trim();
    const customerEmail = String(tx?.customer?.email || '').trim().toLowerCase();
    const customerCode = String(tx?.customer?.customer_code || '').trim();
    const rawChannel = String(tx?.channel || '').trim().toLowerCase();
    const channel: 'bank_transfer' | 'card' =
      rawChannel === 'dedicated_nuban' ||
      rawChannel === 'dedicated_naira_account' ||
      rawChannel === 'bank_transfer'
        ? 'bank_transfer'
        : 'card';
    const amountNaira = Math.round((Number(tx?.amount ?? 0) || 0) / 100);
    const sourceBank = String(
      tx?.authorization?.sender_bank ||
        tx?.authorization?.bank ||
        tx?.authorization?.receiver_bank ||
        tx?.dedicated_account?.bank?.name ||
        ''
    ).trim();
    const explicitUserId = String(tx?.metadata?.user_id || '').trim() || undefined;
    const status = String(tx?.status || '').trim().toLowerCase();
    return {
      reference,
      sessionId,
      accountNumber,
      accountName,
      customerEmail,
      customerCode,
      channel,
      rawChannel,
      amountNaira,
      sourceBank,
      explicitUserId,
      status,
    };
  }

  // ==================== 6. ADMIN: PAYSTACK WEBHOOK LOGS ====================
  app.get('/api/admin/paystack/webhook-logs', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authentication required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      loadWebhookLogsFromDisk();
      const merged = new Map<string, PaystackWebhookLogEntry>();
      for (const entry of webhookLogsMemory) {
        const key = `${entry.received_at}|${entry.source_path}|${entry.reference}|${entry.outcome}`;
        merged.set(key, entry);
      }

      let pbCollectionAvailable = false;
      if (suToken) {
        pbCollectionAvailable = await ensureWebhookLogsCollection(suToken);
        if (pbCollectionAvailable) {
          try {
            const pbRes = await fetch(
              `${pbBase}/api/collections/webhook_logs/records?page=1&perPage=100&sort=-created`,
              {
                method: 'GET',
                headers: {
                  Accept: 'application/json',
                  Authorization: `Bearer ${suToken}`,
                },
              }
            );
            if (pbRes.ok) {
              const pbData = (await pbRes.json()) as any;
              const items = Array.isArray(pbData?.items) ? pbData.items : [];
              for (const row of items) {
                const entry: PaystackWebhookLogEntry = {
                  id: String(row.id || ''),
                  provider: 'paystack',
                  source_path: String(row.source_path || '/api/webhook/paystack'),
                  event: String(row.event || ''),
                  status: String(row.status || ''),
                  outcome: (row.outcome || 'ignored') as PaystackWebhookLogEntry['outcome'],
                  signature_valid: Boolean(row.signature_valid),
                  reference: String(row.reference || ''),
                  session_id: String(row.session_id || ''),
                  account_number: String(row.account_number || ''),
                  account_name: String(row.account_name || ''),
                  amount_naira: Number(row.amount_naira || 0) || 0,
                  http_status: Number(row.http_status || 0) || 0,
                  error_message: String(row.error_message || ''),
                  headers_json: String(row.headers_json || '{}'),
                  raw_body: String(row.raw_body || ''),
                  received_at: String(row.received_at || row.created || ''),
                };
                const key = `${entry.received_at}|${entry.source_path}|${entry.reference}|${entry.outcome}`;
                merged.set(key, entry);
              }
            }
          } catch {
            // fall back to local disk logs
          }
        }
      }

      const logs = Array.from(merged.values())
        .sort((a, b) => new Date(b.received_at).getTime() - new Date(a.received_at).getTime())
        .slice(0, 150);

      const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
      const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
      const origin = forwardedHost ? `${forwardedProto}://${forwardedHost}` : '';

      res.json({
        success: true,
        logs,
        pbCollectionAvailable,
        webhookUrls: [
          origin ? `${origin}/api/webhook/paystack` : '/api/webhook/paystack',
          origin ? `${origin}/api/paystack-webhook` : '/api/paystack-webhook',
        ],
        paystackSecretConfigured: Boolean(getPaystackSecretKey()),
        paystackWebhookSecretConfigured: Boolean(getPaystackWebhookSecret()),
        paystackPublicKey: getPaystackPublicKey(),
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Could not load Paystack webhook logs.',
      });
    }
  });

  // ==================== 7. ADMIN: RECONCILE PENDING & MISSED PAYSTACK DEPOSITS ====================
  app.post('/api/admin/paystack/reconcile', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authentication required.' });
        return;
      }

      const secretKey = getPaystackSecretKey();
      if (!secretKey) {
        res.status(503).json({
          success: false,
          message: 'LIVE PAYSTACK_SECRET_KEY is not configured on the server.',
        });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const manualRef = String(req.body?.reference || '').trim().replace(/[^a-zA-Z0-9_|-]/g, '');
      const filterSessionId = String(req.body?.sessionId || '').trim();
      const filterAccountNumber = String(req.body?.accountNumber || '').replace(/\s+/g, '').trim();
      const scanRecentDva = req.body?.scanRecentDva !== false;

      const summary = {
        verifiedCount: 0,
        creditedCount: 0,
        alreadyCreditedCount: 0,
        unmatchedCount: 0,
        failedCount: 0,
        details: [] as Array<{
          reference: string;
          sessionId?: string;
          amount?: number;
          accountNumber?: string;
          outcome: string;
          message: string;
        }>,
      };

      const seenRefs = new Set<string>();
      const verifyAndCreditTx = async (tx: any, fallbackSessionId?: string) => {
        const meta = extractPaystackTxMetadata(tx);
        const ref = meta.reference;
        if (!ref || seenRefs.has(ref)) return;
        seenRefs.add(ref);
        summary.verifiedCount += 1;

        if (meta.status !== 'success') {
          summary.details.push({
            reference: ref,
            sessionId: meta.sessionId || fallbackSessionId,
            amount: meta.amountNaira,
            accountNumber: meta.accountNumber,
            outcome: 'not_success',
            message: `Paystack status is "${meta.status || 'unknown'}"`,
          });
          return;
        }

        if (meta.amountNaira <= 0) {
          summary.failedCount += 1;
          summary.details.push({
            reference: ref,
            outcome: 'invalid_amount',
            message: 'Paystack returned zero/invalid amount.',
          });
          return;
        }

        const result = await processIdempotentDeposit({
          reference: ref,
          sessionId: meta.sessionId || fallbackSessionId,
          grossAmount: meta.amountNaira,
          accountNumber: meta.accountNumber || filterAccountNumber,
          accountName: meta.accountName,
          channel: meta.channel,
          customerEmail: meta.customerEmail,
          customerCode: meta.customerCode,
          explicitUserId: meta.explicitUserId,
          sourceBank: meta.sourceBank,
          eventType: 'wallet_funding',
          suToken,
        });

        if (result.ok && result.alreadyCredited) {
          summary.alreadyCreditedCount += 1;
          summary.details.push({
            reference: ref,
            sessionId: meta.sessionId || fallbackSessionId,
            amount: meta.amountNaira,
            accountNumber: meta.accountNumber || filterAccountNumber,
            outcome: 'already_credited',
            message: result.message,
          });
        } else if (result.ok) {
          summary.creditedCount += 1;
          summary.details.push({
            reference: ref,
            sessionId: meta.sessionId || fallbackSessionId,
            amount: meta.amountNaira,
            accountNumber: meta.accountNumber || filterAccountNumber,
            outcome: 'credited',
            message: result.message,
          });
        } else if (result.status === 404) {
          summary.unmatchedCount += 1;
          summary.details.push({
            reference: ref,
            sessionId: meta.sessionId || fallbackSessionId,
            amount: meta.amountNaira,
            accountNumber: meta.accountNumber || filterAccountNumber,
            outcome: 'unmatched_user',
            message: result.message,
          });
        } else {
          summary.failedCount += 1;
          summary.details.push({
            reference: ref,
            sessionId: meta.sessionId || fallbackSessionId,
            amount: meta.amountNaira,
            accountNumber: meta.accountNumber || filterAccountNumber,
            outcome: 'error',
            message: result.message,
          });
        }
      };

      // 1. Direct verification of a manually supplied reference
      if (manualRef) {
        try {
          const vRes = await fetch(
            `https://api.paystack.co/transaction/verify/${encodeURIComponent(manualRef)}`,
            {
              method: 'GET',
              headers: {
                Authorization: `Bearer ${secretKey}`,
                Accept: 'application/json',
              },
            }
          );
          const vData = (await vRes.json().catch(() => ({}))) as any;
          if (vRes.ok && vData?.status && vData?.data) {
            await verifyAndCreditTx(vData.data, filterSessionId || undefined);
          } else {
            summary.failedCount += 1;
            summary.details.push({
              reference: manualRef,
              sessionId: filterSessionId || undefined,
              accountNumber: filterAccountNumber || undefined,
              outcome: 'paystack_not_found',
              message: String(vData?.message || `Paystack verify returned HTTP ${vRes.status}`),
            });
          }
        } catch (err: any) {
          summary.failedCount += 1;
          summary.details.push({
            reference: manualRef,
            outcome: 'error',
            message: err?.message || 'Network error calling Paystack verify.',
          });
        }
      }

      // 2. Check all pending deposit transactions stored in PocketBase
      if (suToken) {
        try {
          const filter = encodeURIComponent('(type="deposit" || category="deposit") && status="pending"');
          const pRes = await fetch(
            `${pbBase}/api/collections/transactions/records?page=1&perPage=30&sort=-created&filter=${filter}`,
            {
              method: 'GET',
              headers: {
                Accept: 'application/json',
                Authorization: `Bearer ${suToken}`,
              },
            }
          );
          if (pRes.ok) {
            const pData = (await pRes.json()) as any;
            const pendingItems = Array.isArray(pData?.items) ? pData.items : [];
            for (const row of pendingItems) {
              const ref = String(row.reference || '').trim();
              if (!ref || seenRefs.has(ref)) continue;
              const vRes = await fetch(
                `https://api.paystack.co/transaction/verify/${encodeURIComponent(ref)}`,
                {
                  method: 'GET',
                  headers: {
                    Authorization: `Bearer ${secretKey}`,
                    Accept: 'application/json',
                  },
                }
              );
              const vData = (await vRes.json().catch(() => ({}))) as any;
              if (vRes.ok && vData?.status && vData?.data) {
                await verifyAndCreditTx(vData.data);
              }
            }
          }
        } catch {
          // continue to recent DVA scan
        }
      }

      // 3. Scan Paystack recent successful transactions (dedicated_nuban / dedicated_naira_account / bank_transfer)
      if (scanRecentDva) {
        try {
          const listRes = await fetch(
            'https://api.paystack.co/transaction?perPage=50&status=success',
            {
              method: 'GET',
              headers: {
                Authorization: `Bearer ${secretKey}`,
                Accept: 'application/json',
              },
            }
          );
          const listData = (await listRes.json().catch(() => ({}))) as any;
          if (listRes.ok && listData?.status && Array.isArray(listData?.data)) {
            for (const tx of listData.data) {
              const meta = extractPaystackTxMetadata(tx);
              const isDvaOrTransfer =
                meta.rawChannel === 'dedicated_nuban' ||
                meta.rawChannel === 'dedicated_naira_account' ||
                meta.rawChannel === 'bank_transfer' ||
                Boolean(meta.accountNumber);
              if (!isDvaOrTransfer) continue;
              if (filterAccountNumber && meta.accountNumber && meta.accountNumber !== filterAccountNumber) {
                continue;
              }
              if (filterSessionId && meta.sessionId && meta.sessionId !== filterSessionId) {
                continue;
              }
              await verifyAndCreditTx(tx);
            }
          } else if (!listRes.ok) {
            summary.failedCount += 1;
            summary.details.push({
              reference: 'PAYSTACK_LIST_SCAN',
              outcome: 'error',
              message: String(listData?.message || `Paystack list returned HTTP ${listRes.status}`),
            });
          }
        } catch (err: any) {
          summary.failedCount += 1;
          summary.details.push({
            reference: 'PAYSTACK_LIST_SCAN',
            outcome: 'error',
            message: err?.message || 'Could not list recent Paystack transactions.',
          });
        }
      }

      res.json({
        success: true,
        ...summary,
        message: `Verified ${summary.verifiedCount} Paystack record(s): ${summary.creditedCount} newly credited, ${summary.alreadyCreditedCount} already credited, ${summary.unmatchedCount} unmatched.`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Paystack reconciliation failed.',
      });
    }
  });

  // ==================== 8. ADMIN: MANUAL WALLET CREDIT (LOGGED & IDEMPOTENT) ====================
  app.post('/api/admin/paystack/manual-credit', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authentication required.' });
        return;
      }

      const amount = Math.round(Number(req.body?.amount ?? 0));
      if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
        res.status(400).json({
          success: false,
          message: 'Enter a valid credit amount between ₦1 and ₦10,000,000.',
        });
        return;
      }

      const userId = String(req.body?.userId || '').trim() || undefined;
      const accountNumber = String(req.body?.accountNumber || '').replace(/\s+/g, '').trim();
      const accountName = String(req.body?.accountName || '').trim();
      const sessionId = String(req.body?.sessionId || '').trim();
      const rawRef = String(req.body?.reference || '').trim().replace(/[^a-zA-Z0-9_|-]/g, '');
      const reference = rawRef || `ADMIN_CREDIT_${Date.now()}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const reason = String(req.body?.reason || '').trim().slice(0, 240);

      if (!userId && !accountNumber && !accountName) {
        res.status(400).json({
          success: false,
          message: 'Provide a User ID, Paystack Virtual Account Number, or Account Name.',
        });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const result = await processIdempotentDeposit({
        reference,
        sessionId,
        grossAmount: amount,
        accountNumber,
        accountName,
        channel: 'bank_transfer',
        explicitUserId: userId,
        eventType: 'wallet_funding',
        titleOverride: 'Wallet Credited by Admin (Manual Reconciliation)',
        serviceOverride: 'Admin Manual Wallet Credit',
        adminActor: {
          id: admin.staffId || 'admin',
          name: admin.staffName || 'Admin',
        },
        manualReason: reason || 'Confirmed transfer reconciliation',
        suToken,
      });

      res.status(result.status).json({
        success: result.ok,
        ...result,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Manual wallet credit failed.',
      });
    }
  });

  // ==================== 9. USER: VERIFY MY PENDING FUNDING ====================
  app.post('/api/paystack/verify-funding', async (req: Request, res: Response) => {
    try {
      const authUser = await resolvePbAuthUser(req);
      if (!authUser) {
        res.status(401).json({ success: false, message: 'Sign in required to verify funding.' });
        return;
      }

      const secretKey = getPaystackSecretKey();
      if (!secretKey) {
        res.status(503).json({
          success: false,
          message: 'Paystack verification is temporarily unavailable.',
        });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadStoreFromPb(suToken);
      const userVa = vaStore.accounts[authUser.id];
      const userAccNum = String(
        userVa?.paystack_account_number ||
          authUser.record?.paystack_virtual_account ||
          authUser.record?.paystack_account_number ||
          ''
      ).replace(/\s+/g, '').trim();
      const userEmail = String(authUser.email || '').trim().toLowerCase();
      const manualRef = String(req.body?.reference || '').trim().replace(/[^a-zA-Z0-9_|-]/g, '');

      let creditedCount = 0;
      let alreadyCreditedCount = 0;
      let creditedAmount = 0;

      const tryCreditOwnedTx = async (tx: any) => {
        const meta = extractPaystackTxMetadata(tx);
        if (!meta.reference || meta.status !== 'success' || meta.amountNaira <= 0) return false;
        const ownsByUserId = Boolean(meta.explicitUserId && meta.explicitUserId === authUser.id);
        const ownsByAcc = Boolean(userAccNum && meta.accountNumber && meta.accountNumber === userAccNum);
        const ownsByEmail = Boolean(userEmail && meta.customerEmail && meta.customerEmail === userEmail);
        if (!ownsByUserId && !ownsByAcc && !ownsByEmail) return false;

        const r = await processIdempotentDeposit({
          reference: meta.reference,
          sessionId: meta.sessionId,
          grossAmount: meta.amountNaira,
          accountNumber: meta.accountNumber || userAccNum,
          accountName: meta.accountName,
          channel: meta.channel,
          customerEmail: meta.customerEmail || userEmail,
          customerCode: meta.customerCode,
          explicitUserId: authUser.id,
          sourceBank: meta.sourceBank,
          eventType: 'wallet_funding',
          suToken,
          userToken: authUser.token,
        });
        if (r.ok && r.alreadyCredited) {
          alreadyCreditedCount += 1;
          return true;
        }
        if (r.ok) {
          creditedCount += 1;
          creditedAmount += meta.amountNaira;
          return true;
        }
        return false;
      };

      if (manualRef) {
        const vRes = await fetch(
          `https://api.paystack.co/transaction/verify/${encodeURIComponent(manualRef)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${secretKey}`,
              Accept: 'application/json',
            },
          }
        );
        const vData = (await vRes.json().catch(() => ({}))) as any;
        if (vRes.ok && vData?.status && vData?.data) {
          await tryCreditOwnedTx(vData.data);
        }
      } else {
        const listRes = await fetch(
          'https://api.paystack.co/transaction?perPage=30&status=success',
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${secretKey}`,
              Accept: 'application/json',
            },
          }
        );
        const listData = (await listRes.json().catch(() => ({}))) as any;
        if (listRes.ok && listData?.status && Array.isArray(listData?.data)) {
          for (const tx of listData.data) {
            await tryCreditOwnedTx(tx);
          }
        }
      }

      const balInfo = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
      if (creditedCount > 0) {
        res.json({
          success: true,
          creditedCount,
          alreadyCreditedCount,
          creditedAmount,
          walletBalance: balInfo.balance,
          message: `Confirmed! ₦${creditedAmount.toLocaleString()} has been credited to your wallet.`,
        });
      } else if (alreadyCreditedCount > 0) {
        res.json({
          success: true,
          creditedCount: 0,
          alreadyCreditedCount,
          creditedAmount: 0,
          walletBalance: balInfo.balance,
          message: 'Your verified payment is already credited to your wallet.',
        });
      } else {
        res.json({
          success: false,
          creditedCount: 0,
          alreadyCreditedCount: 0,
          walletBalance: balInfo.balance,
          message: 'No uncredited successful transfer found yet. Please wait 1–2 minutes or contact support with your receipt.',
        });
      }
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Could not verify funding right now.',
      });
    }
  });
}
