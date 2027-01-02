import type { Express, Request, Response } from 'express';
import crypto from 'node:crypto';
import {
  applyServerUserEasyBuyBalanceTransaction,
  getServerUserEasyBuyBalance,
} from './monnifyEasyBuyRoutes.ts';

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

export interface WalletTransferSwapDeps {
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
  resolveAdminCaller: (req: Request) => Promise<{
    staffId: string;
    staffName: string;
    role: string;
    isPbSuperAdmin?: boolean;
  } | null>;
  getServerUserMainBalance: (
    userId: string,
    suToken: string | null,
    userToken?: string
  ) => Promise<{
    balance: number;
    txCount: number;
    rawTxCount?: number;
    stars?: number;
    starLevel?: string;
    starProgress?: any;
    userRow: any | null;
  }>;
  onEasyBuyWalletCredited?: (
    params: {
      userId: string;
      amount: number;
      reference: string;
      source: 'swap_in' | 'admin_credit';
    },
    suToken: string | null
  ) => Promise<{
    autoDeductApplied: number;
    easyBuyBalanceAfter: number;
    deductions: any[];
  }>;
}

export async function pushServerInAppNotification(
  pbUpstream: string,
  userId: string,
  title: string,
  message: string,
  type: string,
  suToken: string | null,
  metadata?: Record<string, any>
): Promise<void> {
  if (!userId) return;
  const pbBase = pbUpstream.replace(/\/+$/, '');
  const nowIso = new Date().toISOString();
  try {
    if (!notifsLoadedFromPb && suToken) {
      notifsLoadedFromPb = true;
      const filter = encodeURIComponent(`settingKey="${NOTIFS_KEY}"`);
      const res = await fetch(
        `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
        { headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` } }
      );
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as any;
        const doc = Array.isArray(data?.items) ? data.items[0] : null;
        if (doc?.id) {
          notifsPbRecordId = String(doc.id);
          if (typeof doc.settingsJson === 'string' && doc.settingsJson.trim()) {
            const parsed = JSON.parse(doc.settingsJson);
            if (Array.isArray(parsed)) cachedNotifications = parsed;
          }
        }
      }
    }
  } catch {
    // non-fatal
  }

  const item: StoredInAppNotification = {
    id: `NTF-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    userId,
    title,
    message,
    type,
    read: false,
    createdAt: nowIso,
    ...(metadata ? { metadata } : {}),
  };
  cachedNotifications = [item, ...cachedNotifications].slice(0, MAX_INAPP_NOTIFS);

  if (suToken) {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${suToken}`,
    };
    const payload = {
      settingKey: NOTIFS_KEY,
      settingsJson: JSON.stringify(cachedNotifications.slice(0, MAX_INAPP_NOTIFS)),
      updatedBy: 'WalletNotifications',
    };
    try {
      let saved = false;
      if (notifsPbRecordId) {
        const pRes = await fetch(
          `${pbBase}/api/collections/easybuy_settings/records/${encodeURIComponent(notifsPbRecordId)}`,
          { method: 'PATCH', headers, body: JSON.stringify(payload) }
        );
        if (pRes.ok) saved = true;
      }
      if (!saved) {
        const cRes = await fetch(`${pbBase}/api/collections/easybuy_settings/records`, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
        if (cRes.ok) {
          const created = (await cRes.json().catch(() => ({}))) as any;
          if (created?.id) notifsPbRecordId = String(created.id);
        }
      }
    } catch {
      // non-fatal
    }
  }
}

const SETTINGS_KEY = 'naznet_wallet_transfer_swap_settings_v1';
const IDEMPOTENCY_KEY = 'naznet_wallet_transfer_swap_idemp_v1';
const NOTIFS_KEY = 'naznet_inapp_notifications_v1';
const MAX_PROCESSED_KEYS = 2000;
const MAX_INAPP_NOTIFS = 500;

const DEFAULT_SETTINGS: WalletTransferSwapSettings = {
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

let cachedSettings: WalletTransferSwapSettings = { ...DEFAULT_SETTINGS };
let settingsPbRecordId: string | null = null;
let settingsLoadedFromPb = false;

let processedIdempotencyMap: Record<
  string,
  { kind: 'transfer' | 'swap'; reference: string; userId: string; createdAt: string; result: any }
> = {};
let idempPbRecordId: string | null = null;
let idempLoadedFromPb = false;

interface StoredInAppNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: string;
  read: boolean;
  createdAt: string;
  metadata?: Record<string, any>;
}
let cachedNotifications: StoredInAppNotification[] = [];
let notifsPbRecordId: string | null = null;
let notifsLoadedFromPb = false;

const activeUserLocks = new Set<string>();
const inFlightIdempotencyKeys = new Set<string>();

function escapePbFilterLiteral(val: string): string {
  return String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function normalizePhoneVariants(raw: string): string[] {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 10) return [];
  const variants = new Set<string>();
  variants.add(digits);
  if (digits.startsWith('234') && digits.length >= 13) {
    variants.add(`0${digits.slice(3, 13)}`);
    variants.add(`+${digits}`);
  } else if (digits.startsWith('0') && digits.length === 11) {
    variants.add(`234${digits.slice(1)}`);
    variants.add(`+234${digits.slice(1)}`);
  } else if (digits.length === 10) {
    variants.add(`0${digits}`);
    variants.add(`234${digits}`);
    variants.add(`+234${digits}`);
  }
  return Array.from(variants);
}

function maskEmail(email: string): string {
  const clean = String(email || '').trim();
  const at = clean.indexOf('@');
  if (at <= 0) return clean ? '***' : '';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  const shown = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${shown}${'*'.repeat(Math.max(2, Math.min(5, local.length - shown.length)))}@${domain}`;
}

function maskPhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 7) return digits ? '****' : '';
  return `${digits.slice(0, 4)}****${digits.slice(-3)}`;
}

function deriveUserUid(rec: any): string {
  const refCode = String(rec?.referral_code || '').trim().toUpperCase();
  if (refCode) return refCode;
  const digits = String(rec?.phone || '').replace(/\D/g, '');
  if (digits.length >= 4) return `NAZ-${digits.slice(-4)}`;
  return `NAZ-${String(rec?.id || '0000').slice(-4).toUpperCase()}`;
}

function safeEqualText(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyStoredTransactionPin(userRow: any, enteredPin: string): {
  ok: boolean;
  code?: 'PIN_NOT_SET' | 'INVALID_PIN';
  message?: string;
} {
  const cleanEntered = String(enteredPin || '').trim();
  if (!/^\d{4}$/.test(cleanEntered)) {
    return {
      ok: false,
      code: 'INVALID_PIN',
      message: 'Enter your 4-digit transaction PIN.',
    };
  }
  const storedRaw = String(
    userRow?.transaction_pin || userRow?.pin_hash || userRow?.pin || ''
  ).trim();
  if (!storedRaw) {
    return {
      ok: false,
      code: 'PIN_NOT_SET',
      message: 'Please set a 4-digit transaction PIN first before transferring or swapping funds.',
    };
  }
  if (safeEqualText(cleanEntered, storedRaw)) {
    return { ok: true };
  }
  const shaHex = crypto.createHash('sha256').update(cleanEntered).digest('hex');
  if (safeEqualText(shaHex, storedRaw.toLowerCase())) {
    return { ok: true };
  }
  return {
    ok: false,
    code: 'INVALID_PIN',
    message: 'Incorrect transaction PIN. Please try again.',
  };
}

function generateTransferReference(): string {
  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const rnd = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `NZ-TRF-${ymd}-${rnd}`;
}

function generateSwapReference(): string {
  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const rnd = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `NZ-SWP-${ymd}-${rnd}`;
}

async function acquireLocks(keys: string[]): Promise<() => void> {
  const sorted = Array.from(new Set(keys)).sort();
  const started = Date.now();
  while (sorted.some((k) => activeUserLocks.has(k))) {
    if (Date.now() - started > 8000) {
      throw new Error('Another wallet operation is currently in progress. Please wait a moment and try again.');
    }
    await new Promise((r) => setTimeout(r, 40));
  }
  sorted.forEach((k) => activeUserLocks.add(k));
  return () => {
    sorted.forEach((k) => activeUserLocks.delete(k));
  };
}

function parseSettings(raw: any): WalletTransferSwapSettings {
  const src = raw && typeof raw === 'object' ? raw : {};
  const minTransferAmount = Math.max(100, Math.round(Number(src.minTransferAmount ?? 100) || 100));
  const maxPerTransfer = Math.max(
    minTransferAmount,
    Math.round(Number(src.maxPerTransfer ?? 50000) || 50000)
  );
  const dailyTransferLimit = Math.max(
    maxPerTransfer,
    Math.round(Number(src.dailyTransferLimit ?? 200000) || 200000)
  );
  return {
    minTransferAmount,
    maxPerTransfer,
    dailyTransferLimit,
    transferFee: 0, // Fee field kept in schema & transaction records; currently ₦0
    swapMinAmount: Math.max(100, Math.round(Number(src.swapMinAmount ?? 100) || 100)),
    swapVtuToEasyBuyEnabled: src.swapVtuToEasyBuyEnabled !== false,
    swapEasyBuyToVtuEnabled: src.swapEasyBuyToVtuEnabled !== false,
    updatedAt: String(src.updatedAt || ''),
    updatedBy: String(src.updatedBy || 'System Default'),
  };
}

function extractLagosDatePrefix(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return String(iso || '').slice(0, 10);
  }
}

export function registerWalletTransferSwapRoutes(
  app: Express,
  deps: WalletTransferSwapDeps
): void {
  const pbBase = deps.pocketbaseUpstream.replace(/\/+$/, '');

  async function resolveBackgroundSuToken(req: Request): Promise<string | null> {
    const direct = await deps.resolveServerPbSuperuserToken(req, false);
    if (direct) return direct;
    const email = (process.env.PB_ADMIN_EMAIL || process.env.POCKETBASE_ADMIN_EMAIL || '').trim();
    const password = (
      process.env.PB_ADMIN_PASSWORD ||
      process.env.POCKETBASE_ADMIN_PASSWORD ||
      ''
    ).trim();
    if (!email || !password) return null;
    try {
      const r = await fetch(`${pbBase}/api/collections/_superusers/auth-with-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ identity: email, password }),
      });
      if (!r.ok) return null;
      const d = (await r.json().catch(() => ({}))) as any;
      return d?.token ? String(d.token) : null;
    } catch {
      return null;
    }
  }

  async function loadSettings(suToken: string | null): Promise<WalletTransferSwapSettings> {
    if (settingsLoadedFromPb || !suToken) return cachedSettings;
    settingsLoadedFromPb = true;
    try {
      const filter = encodeURIComponent(`settingKey="${SETTINGS_KEY}"`);
      const res = await fetch(
        `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
        { headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` } }
      );
      if (!res.ok) return cachedSettings;
      const data = (await res.json().catch(() => ({}))) as any;
      const doc = Array.isArray(data?.items) ? data.items[0] : null;
      if (doc?.id) {
        settingsPbRecordId = String(doc.id);
        if (typeof doc.settingsJson === 'string' && doc.settingsJson.trim()) {
          cachedSettings = parseSettings(JSON.parse(doc.settingsJson));
        }
      }
    } catch {
      // non-fatal
    }
    return cachedSettings;
  }

  async function saveSettings(
    next: WalletTransferSwapSettings,
    suToken: string | null
  ): Promise<WalletTransferSwapSettings> {
    cachedSettings = next;
    if (!suToken) return next;
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${suToken}`,
    };
    const payload = {
      settingKey: SETTINGS_KEY,
      settingsJson: JSON.stringify(next),
      updatedBy: next.updatedBy,
    };
    try {
      if (settingsPbRecordId) {
        const pRes = await fetch(
          `${pbBase}/api/collections/easybuy_settings/records/${encodeURIComponent(settingsPbRecordId)}`,
          { method: 'PATCH', headers, body: JSON.stringify(payload) }
        );
        if (pRes.ok) return next;
      }
      const cRes = await fetch(`${pbBase}/api/collections/easybuy_settings/records`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      if (cRes.ok) {
        const created = (await cRes.json().catch(() => ({}))) as any;
        if (created?.id) settingsPbRecordId = String(created.id);
      }
    } catch {
      // non-fatal
    }
    return next;
  }

  async function loadIdempotencyMap(suToken: string | null): Promise<void> {
    if (idempLoadedFromPb || !suToken) return;
    idempLoadedFromPb = true;
    try {
      const filter = encodeURIComponent(`settingKey="${IDEMPOTENCY_KEY}"`);
      const res = await fetch(
        `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
        { headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` } }
      );
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as any;
      const doc = Array.isArray(data?.items) ? data.items[0] : null;
      if (doc?.id) {
        idempPbRecordId = String(doc.id);
        if (typeof doc.settingsJson === 'string' && doc.settingsJson.trim()) {
          const parsed = JSON.parse(doc.settingsJson);
          if (parsed && typeof parsed === 'object') {
            processedIdempotencyMap = parsed;
          }
        }
      }
    } catch {
      // non-fatal
    }
  }

  async function saveIdempotencyEntry(
    key: string,
    entry: { kind: 'transfer' | 'swap'; reference: string; userId: string; createdAt: string; result: any },
    suToken: string | null
  ): Promise<void> {
    processedIdempotencyMap[key] = entry;
    const keys = Object.keys(processedIdempotencyMap);
    if (keys.length > MAX_PROCESSED_KEYS) {
      const sorted = keys.sort((a, b) =>
        String(processedIdempotencyMap[a]?.createdAt || '').localeCompare(
          String(processedIdempotencyMap[b]?.createdAt || '')
        )
      );
      for (const oldKey of sorted.slice(0, keys.length - MAX_PROCESSED_KEYS)) {
        delete processedIdempotencyMap[oldKey];
      }
    }
    if (!suToken) return;
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${suToken}`,
    };
    const payload = {
      settingKey: IDEMPOTENCY_KEY,
      settingsJson: JSON.stringify(processedIdempotencyMap),
      updatedBy: 'WalletEngine',
    };
    try {
      if (idempPbRecordId) {
        const pRes = await fetch(
          `${pbBase}/api/collections/easybuy_settings/records/${encodeURIComponent(idempPbRecordId)}`,
          { method: 'PATCH', headers, body: JSON.stringify(payload) }
        );
        if (pRes.ok) return;
      }
      const cRes = await fetch(`${pbBase}/api/collections/easybuy_settings/records`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      if (cRes.ok) {
        const created = (await cRes.json().catch(() => ({}))) as any;
        if (created?.id) idempPbRecordId = String(created.id);
      }
    } catch {
      // non-fatal
    }
  }

  async function createPbTxRecord(
    payload: Record<string, any>,
    pbHeaders: Record<string, string>
  ): Promise<{ ok: boolean; record?: any; error?: string }> {
    try {
      const res = await fetch(`${pbBase}/api/collections/transactions/records`, {
        method: 'POST',
        headers: pbHeaders,
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        return { ok: false, error: `Transaction write failed (${res.status}): ${body.slice(0, 180)}` };
      }
      const record = await res.json().catch(() => ({}));
      return { ok: true, record };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Transaction network error.' };
    }
  }

  async function patchPbTxRecord(
    txId: string,
    body: Record<string, any>,
    pbHeaders: Record<string, string>
  ): Promise<boolean> {
    try {
      const res = await fetch(
        `${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`,
        {
          method: 'PATCH',
          headers: pbHeaders,
          body: JSON.stringify(body),
        }
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  async function deletePbTxRecord(
    txId: string,
    pbHeaders: Record<string, string>
  ): Promise<boolean> {
    try {
      const res = await fetch(
        `${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`,
        { method: 'DELETE', headers: pbHeaders }
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  async function patchUserWalletBalance(
    userId: string,
    nextBalance: number,
    pbHeaders: Record<string, string>
  ): Promise<boolean> {
    try {
      const res = await fetch(
        `${pbBase}/api/collections/users/records/${encodeURIComponent(userId)}`,
        {
          method: 'PATCH',
          headers: pbHeaders,
          body: JSON.stringify({ wallet_balance: Math.max(0, Math.round(nextBalance)) }),
        }
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  async function loadInAppNotifications(suToken: string | null): Promise<StoredInAppNotification[]> {
    if (notifsLoadedFromPb || !suToken) return cachedNotifications;
    notifsLoadedFromPb = true;
    try {
      const filter = encodeURIComponent(`settingKey="${NOTIFS_KEY}"`);
      const res = await fetch(
        `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
        { headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` } }
      );
      if (!res.ok) return cachedNotifications;
      const data = (await res.json().catch(() => ({}))) as any;
      const doc = Array.isArray(data?.items) ? data.items[0] : null;
      if (doc?.id) {
        notifsPbRecordId = String(doc.id);
        if (typeof doc.settingsJson === 'string' && doc.settingsJson.trim()) {
          const parsed = JSON.parse(doc.settingsJson);
          if (Array.isArray(parsed)) cachedNotifications = parsed;
        }
      }
    } catch {
      // non-fatal
    }
    return cachedNotifications;
  }

  async function saveInAppNotifications(suToken: string | null): Promise<void> {
    if (!suToken) return;
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${suToken}`,
    };
    const payload = {
      settingKey: NOTIFS_KEY,
      settingsJson: JSON.stringify(cachedNotifications.slice(0, MAX_INAPP_NOTIFS)),
      updatedBy: 'WalletNotifications',
    };
    try {
      if (notifsPbRecordId) {
        const pRes = await fetch(
          `${pbBase}/api/collections/easybuy_settings/records/${encodeURIComponent(notifsPbRecordId)}`,
          { method: 'PATCH', headers, body: JSON.stringify(payload) }
        );
        if (pRes.ok) return;
      }
      const cRes = await fetch(`${pbBase}/api/collections/easybuy_settings/records`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      if (cRes.ok) {
        const created = (await cRes.json().catch(() => ({}))) as any;
        if (created?.id) notifsPbRecordId = String(created.id);
      }
    } catch {
      // non-fatal
    }
  }

  async function sendInAppNotification(
    userId: string,
    title: string,
    message: string,
    type: string,
    suToken: string | null,
    metadata?: Record<string, any>
  ): Promise<void> {
    if (!userId) return;
    const nowIso = new Date().toISOString();
    await loadInAppNotifications(suToken);
    const item: StoredInAppNotification = {
      id: `NTF-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      userId,
      title,
      message,
      type,
      read: false,
      createdAt: nowIso,
      ...(metadata ? { metadata } : {}),
    };
    cachedNotifications = [item, ...cachedNotifications].slice(0, MAX_INAPP_NOTIFS);
    await saveInAppNotifications(suToken);

    // Also mirror to PocketBase `notifications` collection if it exists
    if (suToken) {
      fetch(`${pbBase}/api/collections/notifications/records`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        },
        body: JSON.stringify({
          user_id: userId,
          title,
          message,
          type,
          is_read: false,
          created_at: nowIso,
        }),
      }).catch(() => {});
    }
  }

  async function findUserByIdentifier(
    identifierRaw: string,
    suToken: string | null
  ): Promise<any | null> {
    const clean = String(identifierRaw || '').trim();
    if (!clean || !suToken) return null;
    const headers = { Accept: 'application/json', Authorization: `Bearer ${suToken}` };

    const filters: string[] = [];
    if (clean.includes('@')) {
      filters.push(`email="${escapePbFilterLiteral(clean.toLowerCase())}"`);
    } else {
      const phoneVars = normalizePhoneVariants(clean);
      if (phoneVars.length > 0) {
        phoneVars.forEach((pv) => {
          filters.push(`phone="${escapePbFilterLiteral(pv)}"`);
        });
      }
      // PocketBase record ID or referral_code / UID
      filters.push(`referral_code="${escapePbFilterLiteral(clean.toUpperCase())}"`);
      filters.push(`id="${escapePbFilterLiteral(clean)}"`);
    }

    for (const f of filters) {
      try {
        const res = await fetch(
          `${pbBase}/api/collections/users/records?perPage=1&filter=${encodeURIComponent(f)}`,
          { headers }
        );
        if (!res.ok) continue;
        const data = (await res.json().catch(() => ({}))) as any;
        const item = Array.isArray(data?.items) ? data.items[0] : null;
        if (item?.id) return item;
      } catch {
        // continue
      }
    }

    // Fallback for short UID format like "NAZ-1234" matching phone last 4 digits
    if (/^NAZ-\d{4}$/i.test(clean)) {
      const tail = clean.slice(-4);
      try {
        const res = await fetch(
          `${pbBase}/api/collections/users/records?perPage=1&filter=${encodeURIComponent(
            `phone~"${escapePbFilterLiteral(tail)}"`
          )}`,
          { headers }
        );
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as any;
          const item = Array.isArray(data?.items) ? data.items[0] : null;
          if (item?.id && deriveUserUid(item) === clean.toUpperCase()) {
            return item;
          }
        }
      } catch {
        // ignore
      }
    }

    return null;
  }

  async function findUserById(userId: string, suToken: string | null): Promise<any | null> {
    if (!userId || !suToken) return null;
    try {
      const res = await fetch(
        `${pbBase}/api/collections/users/records/${encodeURIComponent(userId)}`,
        { headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` } }
      );
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async function getTodayTransferOutTotal(
    userId: string,
    suToken: string | null
  ): Promise<number> {
    if (!userId || !suToken) return 0;
    const todayPrefix = extractLagosDatePrefix(new Date().toISOString());
    let total = 0;
    try {
      const filter = encodeURIComponent(
        `user_id="${escapePbFilterLiteral(userId)}" && (type="TRANSFER_OUT" || type="transfer_out")`
      );
      const res = await fetch(
        `${pbBase}/api/collections/transactions/records?perPage=200&filter=${filter}`,
        { headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` } }
      );
      if (!res.ok) return 0;
      const data = (await res.json().catch(() => ({}))) as any;
      const items = Array.isArray(data?.items) ? data.items : [];
      for (const tx of items) {
        const st = String(tx?.status || '').toLowerCase();
        if (['failed', 'rolled_back', 'rejected', 'void', 'cancelled', 'canceled'].includes(st)) {
          continue;
        }
        const dt = extractLagosDatePrefix(String(tx?.created_at || tx?.created || ''));
        if (dt === todayPrefix) {
          total += Math.abs(Number(tx?.amount || 0));
        }
      }
    } catch {
      // non-fatal
    }
    return total;
  }

  function sendCustomerAuthError(req: Request, res: Response, actionLabel: string) {
    const hasToken = Boolean(
      String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
    );
    res.status(401).json({
      success: false,
      code: hasToken ? 'AUTH_TOKEN_INVALID' : 'AUTH_TOKEN_MISSING',
      message: hasToken
        ? `Your session has expired. Please sign in again to ${actionLabel}.`
        : `Please sign in again to ${actionLabel}.`,
    });
  }

  // ==================== PUBLIC SETTINGS & USER BALANCES ====================

  app.get('/api/wallet/balances', async (req: Request, res: Response) => {
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        sendCustomerAuthError(req, res, 'view your wallet balances');
        return;
      }
      const suToken = await resolveBackgroundSuToken(req);
      const [settings, mainWal, ebWal] = await Promise.all([
        loadSettings(suToken),
        deps.getServerUserMainBalance(authUser.id, suToken, authUser.token),
        getServerUserEasyBuyBalance(pbBase, authUser.id, suToken, authUser.token),
      ]);
      const storedPin = String(
        mainWal.userRow?.transaction_pin ||
          mainWal.userRow?.pin_hash ||
          mainWal.userRow?.pin ||
          ''
      ).trim();
      const stars = Math.max(
        1,
        Math.min(5, Math.floor(Number(mainWal.stars ?? mainWal.userRow?.stars ?? 1) || 1))
      );
      const starLevel = String(
        mainWal.starLevel || mainWal.userRow?.star_level || 'BEGINNER'
      ).trim();
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        success: true,
        vtuBalance: Math.max(0, Math.round(Number(mainWal.balance || 0))),
        easyBuyBalance: Math.max(0, Math.round(Number(ebWal.balance || 0))),
        stars,
        starLevel,
        starProgress: mainWal.starProgress,
        qualifyingTxCount: Math.max(0, Math.floor(Number(mainWal.txCount || 0))),
        balanceVersion: Date.now(),
        updatedAt: ebWal.updatedAt || new Date().toISOString(),
        hasPinSet: storedPin.length >= 4,
        settings,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Unable to load wallet balances.',
      });
    }
  });

  app.get('/api/wallet/notifications', async (req: Request, res: Response) => {
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        sendCustomerAuthError(req, res, 'view notifications');
        return;
      }
      const suToken = await resolveBackgroundSuToken(req);
      const list = await loadInAppNotifications(suToken);
      const userItems = list
        .filter((n) => String(n.userId) === String(authUser.id))
        .slice(0, 30);

      res.status(200).json({
        success: true,
        notifications: userItems.map((n) => ({
          id: String(n.id),
          title: String(n.title || 'Notification'),
          message: String(n.message || ''),
          type: String(n.type || 'general'),
          read: Boolean(n.read),
          createdAt: String(n.createdAt || ''),
          time: (() => {
            try {
              const dt = new Date(n.createdAt);
              return dt.toLocaleString('en-NG', {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              });
            } catch {
              return 'Just now';
            }
          })(),
        })),
      });
    } catch {
      res.status(200).json({ success: true, notifications: [] });
    }
  });

  // ==================== TRANSFER BETWEEN USERS ====================

  app.post('/api/wallet/transfer/lookup', async (req: Request, res: Response) => {
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        sendCustomerAuthError(req, res, 'look up a recipient');
        return;
      }
      if (authUser.isFrozen) {
        res.status(403).json({
          success: false,
          message: 'Your account is restricted. Transfers are disabled.',
        });
        return;
      }
      const identifier = String(req.body?.identifier || '').trim();
      if (!identifier || identifier.length < 3) {
        res.status(400).json({
          success: false,
          message: 'Enter a valid recipient UID, email address, or phone number.',
        });
        return;
      }

      const suToken = await resolveBackgroundSuToken(req);
      if (!suToken) {
        res.status(503).json({
          success: false,
          message: 'Recipient lookup service is temporarily unavailable. Please try again shortly.',
        });
        return;
      }

      const recipient = await findUserByIdentifier(identifier, suToken);
      if (!recipient) {
        res.status(404).json({
          success: false,
          message: 'No Naznet account found matching that UID, email, or phone number.',
        });
        return;
      }

      if (String(recipient.id) === String(authUser.id)) {
        res.status(400).json({
          success: false,
          code: 'SELF_TRANSFER_BLOCKED',
          message: 'You cannot transfer funds to your own account.',
        });
        return;
      }

      const recStatus = String(recipient.account_status || recipient.status || '').toLowerCase();
      if (Boolean(recipient.is_frozen) || recStatus === 'frozen' || recStatus === 'suspended') {
        res.status(403).json({
          success: false,
          message: 'This recipient account is currently restricted and cannot receive transfers.',
        });
        return;
      }

      res.status(200).json({
        success: true,
        recipient: {
          id: String(recipient.id),
          uid: deriveUserUid(recipient),
          name: String(recipient.full_name || recipient.name || recipient.username || 'Naznet Member').trim(),
          maskedEmail: maskEmail(String(recipient.email || '')),
          maskedPhone: maskPhone(String(recipient.phone || '')),
        },
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Unable to verify recipient right now.',
      });
    }
  });

  app.post('/api/wallet/transfer', async (req: Request, res: Response) => {
    const rawIdempKey = String(req.body?.idempotencyKey || req.headers['x-idempotency-key'] || '').trim();
    const idempKey = rawIdempKey ? `trf:${rawIdempKey}` : '';
    let releaseLocks: (() => void) | null = null;
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        sendCustomerAuthError(req, res, 'transfer funds');
        return;
      }
      if (authUser.isFrozen) {
        res.status(403).json({
          success: false,
          message: 'Your account is restricted. Transfers are disabled.',
        });
        return;
      }

      if (!idempKey || rawIdempKey.length < 8) {
        res.status(400).json({
          success: false,
          message: 'Missing transfer idempotency key. Please retry from the Transfer screen.',
        });
        return;
      }

      const recipientId = String(req.body?.recipientId || '').trim();
      const amountRaw = Number(req.body?.amount);
      const amount = Math.round(amountRaw);
      const note = String(req.body?.note || '').trim().slice(0, 140);
      const pin = String(req.body?.pin || '').trim();

      if (!recipientId) {
        res.status(400).json({ success: false, message: 'Recipient is required.' });
        return;
      }
      if (recipientId === authUser.id) {
        res.status(400).json({
          success: false,
          code: 'SELF_TRANSFER_BLOCKED',
          message: 'You cannot transfer funds to yourself.',
        });
        return;
      }
      if (!Number.isFinite(amountRaw) || !Number.isInteger(amountRaw) || amount <= 0) {
        res.status(400).json({
          success: false,
          message: 'Enter a valid whole-naira transfer amount.',
        });
        return;
      }

      const suToken = await resolveBackgroundSuToken(req);
      if (!suToken) {
        res.status(503).json({
          success: false,
          message: 'Transfer service is temporarily unavailable. No funds were debited.',
        });
        return;
      }

      await Promise.all([loadSettings(suToken), loadIdempotencyMap(suToken)]);

      // Duplicate idempotency check (both completed and in-flight)
      const existingIdemp = processedIdempotencyMap[idempKey];
      if (existingIdemp && existingIdemp.userId === authUser.id) {
        res.status(200).json({ ...existingIdemp.result, duplicate: true });
        return;
      }
      if (inFlightIdempotencyKeys.has(idempKey)) {
        res.status(409).json({
          success: false,
          code: 'DUPLICATE_IN_FLIGHT',
          message: 'This transfer is already being processed. Please wait.',
        });
        return;
      }

      const settings = await loadSettings(suToken);
      if (amount < settings.minTransferAmount) {
        res.status(400).json({
          success: false,
          message: `Minimum transfer amount is ₦${settings.minTransferAmount.toLocaleString('en-NG')}.`,
        });
        return;
      }
      if (amount > settings.maxPerTransfer) {
        res.status(400).json({
          success: false,
          message: `Maximum transfer per transaction is ₦${settings.maxPerTransfer.toLocaleString('en-NG')}.`,
        });
        return;
      }

      inFlightIdempotencyKeys.add(idempKey);
      releaseLocks = await acquireLocks([`vtu:${authUser.id}`, `vtu:${recipientId}`]);

      // Re-check idempotency after acquiring lock
      const postLockIdemp = processedIdempotencyMap[idempKey];
      if (postLockIdemp && postLockIdemp.userId === authUser.id) {
        res.status(200).json({ ...postLockIdemp.result, duplicate: true });
        return;
      }

      const pbHeaders = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken}`,
      };

      const [senderMain, receiverRow] = await Promise.all([
        deps.getServerUserMainBalance(authUser.id, suToken, authUser.token),
        findUserById(recipientId, suToken),
      ]);

      if (!senderMain.userRow) {
        res.status(404).json({ success: false, message: 'Sender account not found.' });
        return;
      }
      if (!receiverRow?.id) {
        res.status(404).json({ success: false, message: 'Recipient account not found.' });
        return;
      }

      const recStatus = String(receiverRow.account_status || receiverRow.status || '').toLowerCase();
      if (Boolean(receiverRow.is_frozen) || recStatus === 'frozen' || recStatus === 'suspended') {
        res.status(403).json({
          success: false,
          message: 'Recipient account is restricted and cannot receive transfers.',
        });
        return;
      }

      // Server-side PIN verification against authoritative PocketBase user record
      const pinCheck = verifyStoredTransactionPin(senderMain.userRow, pin);
      if (!pinCheck.ok) {
        res.status(pinCheck.code === 'PIN_NOT_SET' ? 400 : 401).json({
          success: false,
          code: pinCheck.code,
          message: pinCheck.message,
        });
        return;
      }

      // Daily limit check
      const todayUsed = await getTodayTransferOutTotal(authUser.id, suToken);
      if (todayUsed + amount > settings.dailyTransferLimit) {
        const remaining = Math.max(0, settings.dailyTransferLimit - todayUsed);
        res.status(400).json({
          success: false,
          code: 'DAILY_LIMIT_EXCEEDED',
          message: `Daily transfer limit is ₦${settings.dailyTransferLimit.toLocaleString(
            'en-NG'
          )}. You have ₦${remaining.toLocaleString('en-NG')} remaining today.`,
        });
        return;
      }

      const receiverMain = await deps.getServerUserMainBalance(recipientId, suToken);
      const senderBefore = Math.max(0, Math.round(Number(senderMain.balance || 0)));
      const receiverBefore = Math.max(0, Math.round(Number(receiverMain.balance || 0)));
      const fee = 0; // Fee field kept in records; currently ₦0
      const totalDebit = amount + fee;

      if (senderBefore < totalDebit) {
        res.status(400).json({
          success: false,
          code: 'INSUFFICIENT_BALANCE',
          message: `Insufficient VTU Wallet balance (₦${senderBefore.toLocaleString('en-NG')}).`,
        });
        return;
      }

      const senderAfter = senderBefore - totalDebit;
      const receiverAfter = receiverBefore + amount;
      const reference = generateTransferReference();
      const nowIso = new Date().toISOString();
      const senderName = String(
        senderMain.userRow.full_name || senderMain.userRow.name || authUser.name || 'Naznet User'
      ).trim();
      const receiverName = String(
        receiverRow.full_name || receiverRow.name || 'Naznet User'
      ).trim();
      const senderUid = deriveUserUid(senderMain.userRow);
      const receiverUid = deriveUserUid(receiverRow);

      // Step 1: Debit sender via `TRANSFER_OUT` transaction record
      const senderTxRes = await createPbTxRecord(
        {
          user_id: authUser.id,
          user_phone: String(senderMain.userRow.phone || authUser.phone || ''),
          type: 'TRANSFER_OUT',
          direction: 'DEBIT',
          wallet: 'vtu',
          category: 'transfer',
          title: `Transfer Out - ${receiverName}`,
          service: 'Transfer',
          details: `To ${receiverName} (${receiverUid})${note ? ` • Note: ${note}` : ''} • Ref: ${reference}`,
          amount,
          profit: 0,
          provider_cost: 0,
          status: 'completed',
          reference,
          idempotency_key: `${rawIdempKey}:out`,
          balance_before: senderBefore,
          balance_after: senderAfter,
          created_at: nowIso,
          metadata: {
            wallet: 'vtu',
            transfer_kind: 'p2p_vtu',
            direction: 'out',
            fee,
            net_amount: amount,
            sender_id: authUser.id,
            sender_name: senderName,
            sender_uid: senderUid,
            receiver_id: recipientId,
            receiver_name: receiverName,
            receiver_uid: receiverUid,
            note,
            idempotency_key: rawIdempKey,
            previous_balance: senderBefore,
            new_balance: senderAfter,
            balance_before: senderBefore,
            balance_after: senderAfter,
            reversed: false,
          },
        },
        pbHeaders
      );

      if (!senderTxRes.ok || !senderTxRes.record?.id) {
        res.status(500).json({
          success: false,
          message: senderTxRes.error || 'Could not debit sender wallet. Transfer cancelled.',
        });
        return;
      }

      const senderTxId = String(senderTxRes.record.id);

      // Step 2: Credit receiver via `TRANSFER_IN` transaction record (SAME reference)
      const receiverTxRes = await createPbTxRecord(
        {
          user_id: recipientId,
          user_phone: String(receiverRow.phone || ''),
          type: 'TRANSFER_IN',
          direction: 'CREDIT',
          wallet: 'vtu',
          category: 'transfer',
          title: `Transfer In - ${senderName}`,
          service: 'Transfer',
          details: `From ${senderName} (${senderUid})${note ? ` • Note: ${note}` : ''} • Ref: ${reference}`,
          amount,
          profit: 0,
          provider_cost: 0,
          status: 'completed',
          reference,
          idempotency_key: `${rawIdempKey}:in`,
          balance_before: receiverBefore,
          balance_after: receiverAfter,
          created_at: nowIso,
          metadata: {
            wallet: 'vtu',
            transfer_kind: 'p2p_vtu',
            direction: 'in',
            fee,
            net_amount: amount,
            sender_id: authUser.id,
            sender_name: senderName,
            sender_uid: senderUid,
            receiver_id: recipientId,
            receiver_name: receiverName,
            receiver_uid: receiverUid,
            note,
            idempotency_key: rawIdempKey,
            previous_balance: receiverBefore,
            new_balance: receiverAfter,
            balance_before: receiverBefore,
            balance_after: receiverAfter,
            reversed: false,
          },
        },
        pbHeaders
      );

      if (!receiverTxRes.ok || !receiverTxRes.record?.id) {
        // ROLLBACK sender debit immediately!
        const deleted = await deletePbTxRecord(senderTxId, pbHeaders);
        if (!deleted) {
          await patchPbTxRecord(
            senderTxId,
            { status: 'rolled_back', details: `ROLLED BACK: Receiver credit failed | Ref: ${reference}` },
            pbHeaders
          );
        }
        await patchUserWalletBalance(authUser.id, senderBefore, pbHeaders);
        res.status(500).json({
          success: false,
          message: 'Transfer failed while crediting recipient and was rolled back. Your balance is unchanged.',
        });
        return;
      }

      const receiverTxId = String(receiverTxRes.record.id);

      // Step 3: Persist updated `users.wallet_balance` for BOTH users atomically (rollback both if either fails)
      const [senderBalOk, receiverBalOk] = await Promise.all([
        patchUserWalletBalance(authUser.id, senderAfter, pbHeaders),
        patchUserWalletBalance(recipientId, receiverAfter, pbHeaders),
      ]);

      if (!senderBalOk || !receiverBalOk) {
        await Promise.all([
          deletePbTxRecord(senderTxId, pbHeaders).then((ok) =>
            ok ? true : patchPbTxRecord(senderTxId, { status: 'rolled_back' }, pbHeaders)
          ),
          deletePbTxRecord(receiverTxId, pbHeaders).then((ok) =>
            ok ? true : patchPbTxRecord(receiverTxId, { status: 'rolled_back' }, pbHeaders)
          ),
          patchUserWalletBalance(authUser.id, senderBefore, pbHeaders),
          patchUserWalletBalance(recipientId, receiverBefore, pbHeaders),
        ]);
        res.status(500).json({
          success: false,
          message: 'Transfer failed while updating wallet balances and was rolled back cleanly.',
        });
        return;
      }

      const responsePayload = {
        success: true,
        reference,
        amount,
        fee,
        note,
        senderName,
        senderPreviousBalance: senderBefore,
        senderNewBalance: senderAfter,
        receiverId: recipientId,
        receiverUid,
        receiverName,
        receiverPreviousBalance: receiverBefore,
        receiverNewBalance: receiverAfter,
        senderTransactionId: senderTxId,
        receiverTransactionId: receiverTxId,
        balanceVersion: Date.now(),
        createdAt: nowIso,
        message: `₦${amount.toLocaleString('en-NG')} sent to ${receiverName}.`,
      };

      await saveIdempotencyEntry(
        idempKey,
        {
          kind: 'transfer',
          reference,
          userId: authUser.id,
          createdAt: nowIso,
          result: responsePayload,
        },
        suToken
      );

      // Instant in-app notification to receiver
      await sendInAppNotification(
        recipientId,
        'Transfer Received',
        `You received ₦${amount.toLocaleString('en-NG')} from ${senderName}${
          note ? ` ("${note}")` : ''
        }. Ref: ${reference}`,
        'transfer',
        suToken,
        { reference, senderName, senderUid, amount, fee }
      );

      res.status(200).json(responsePayload);
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Transfer could not be completed. No funds were lost.',
      });
    } finally {
      if (idempKey) inFlightIdempotencyKeys.delete(idempKey);
      if (releaseLocks) releaseLocks();
    }
  });

  // ==================== SWAP WALLET (VTU <-> EASYBUY) ====================

  app.post('/api/wallet/swap', async (req: Request, res: Response) => {
    const rawIdempKey = String(req.body?.idempotencyKey || req.headers['x-idempotency-key'] || '').trim();
    const idempKey = rawIdempKey ? `swp:${rawIdempKey}` : '';
    let releaseLocks: (() => void) | null = null;
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        sendCustomerAuthError(req, res, 'swap wallet funds');
        return;
      }
      if (authUser.isFrozen) {
        res.status(403).json({
          success: false,
          message: 'Your account is restricted. Wallet swaps are disabled.',
        });
        return;
      }

      if (!idempKey || rawIdempKey.length < 8) {
        res.status(400).json({
          success: false,
          message: 'Missing swap idempotency key. Please retry from the Swap Wallet screen.',
        });
        return;
      }

      const direction = String(req.body?.direction || '').trim();
      if (direction !== 'vtu_to_easybuy' && direction !== 'easybuy_to_vtu') {
        res.status(400).json({
          success: false,
          message: 'Invalid swap direction.',
        });
        return;
      }

      const amountRaw = Number(req.body?.amount);
      const amount = Math.round(amountRaw);
      const pin = String(req.body?.pin || '').trim();

      if (!Number.isFinite(amountRaw) || !Number.isInteger(amountRaw) || amount <= 0) {
        res.status(400).json({
          success: false,
          message: 'Enter a valid whole-naira swap amount.',
        });
        return;
      }

      const suToken = await resolveBackgroundSuToken(req);
      if (!suToken) {
        res.status(503).json({
          success: false,
          message: 'Wallet swap service is temporarily unavailable. No funds were moved.',
        });
        return;
      }

      await Promise.all([loadSettings(suToken), loadIdempotencyMap(suToken)]);

      const existingIdemp = processedIdempotencyMap[idempKey];
      if (existingIdemp && existingIdemp.userId === authUser.id) {
        res.status(200).json({ ...existingIdemp.result, duplicate: true });
        return;
      }
      if (inFlightIdempotencyKeys.has(idempKey)) {
        res.status(409).json({
          success: false,
          code: 'DUPLICATE_IN_FLIGHT',
          message: 'This swap is already being processed. Please wait.',
        });
        return;
      }

      const settings = await loadSettings(suToken);
      if (amount < settings.swapMinAmount) {
        res.status(400).json({
          success: false,
          message: `Minimum swap amount is ₦${settings.swapMinAmount.toLocaleString('en-NG')}.`,
        });
        return;
      }
      if (direction === 'vtu_to_easybuy' && !settings.swapVtuToEasyBuyEnabled) {
        res.status(403).json({
          success: false,
          code: 'SWAP_DIRECTION_DISABLED',
          message: 'VTU Wallet → EasyBuy Wallet swap is currently disabled by Admin.',
        });
        return;
      }
      if (direction === 'easybuy_to_vtu' && !settings.swapEasyBuyToVtuEnabled) {
        res.status(403).json({
          success: false,
          code: 'SWAP_DIRECTION_DISABLED',
          message: 'EasyBuy Wallet → VTU Wallet swap is currently disabled by Admin.',
        });
        return;
      }

      inFlightIdempotencyKeys.add(idempKey);
      releaseLocks = await acquireLocks([`vtu:${authUser.id}`, `eb:${authUser.id}`]);

      const postLockIdemp = processedIdempotencyMap[idempKey];
      if (postLockIdemp && postLockIdemp.userId === authUser.id) {
        res.status(200).json({ ...postLockIdemp.result, duplicate: true });
        return;
      }

      const pbHeaders = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken}`,
      };

      const [mainWal, ebWal] = await Promise.all([
        deps.getServerUserMainBalance(authUser.id, suToken, authUser.token),
        getServerUserEasyBuyBalance(pbBase, authUser.id, suToken, authUser.token),
      ]);

      if (!mainWal.userRow) {
        res.status(404).json({ success: false, message: 'User account not found.' });
        return;
      }

      const pinCheck = verifyStoredTransactionPin(mainWal.userRow, pin);
      if (!pinCheck.ok) {
        res.status(pinCheck.code === 'PIN_NOT_SET' ? 400 : 401).json({
          success: false,
          code: pinCheck.code,
          message: pinCheck.message,
        });
        return;
      }

      const vtuBefore = Math.max(0, Math.round(Number(mainWal.balance || 0)));
      const easyBuyBefore = Math.max(0, Math.round(Number(ebWal.balance || 0)));
      const reference = generateSwapReference();
      const nowIso = new Date().toISOString();

      if (direction === 'vtu_to_easybuy') {
        if (vtuBefore < amount) {
          res.status(400).json({
            success: false,
            code: 'INSUFFICIENT_BALANCE',
            message: `Insufficient VTU Wallet balance (₦${vtuBefore.toLocaleString('en-NG')}).`,
          });
          return;
        }
        const vtuAfter = vtuBefore - amount;
        const easyBuyAfter = easyBuyBefore + amount;

        // Step 1: Debit VTU Wallet via `WALLET_SWAP` tx
        const vtuTxRes = await createPbTxRecord(
          {
            user_id: authUser.id,
            user_phone: String(mainWal.userRow.phone || authUser.phone || ''),
            type: 'WALLET_SWAP',
            direction: 'DEBIT',
            wallet: 'vtu',
            category: 'swap',
            title: 'Wallet Swap VTU to EasyBuy',
            service: 'Wallet Swap',
            details: `-₦${amount.toLocaleString('en-NG')} VTU • +₦${amount.toLocaleString('en-NG')} EasyBuy • Ref: ${reference}`,
            amount,
            profit: 0,
            provider_cost: 0,
            status: 'completed',
            reference,
            idempotency_key: `${rawIdempKey}:vtu`,
            balance_before: vtuBefore,
            balance_after: vtuAfter,
            created_at: nowIso,
            metadata: {
              wallet: 'vtu',
              swap_kind: 'wallet_swap',
              direction: 'vtu_to_easybuy',
              swap_direction: 'vtu_to_easybuy',
              from_wallet: 'VTU Wallet',
              to_wallet: 'EasyBuy Wallet',
              rate: 1,
              fee: 0,
              balance_before: vtuBefore,
              balance_after: vtuAfter,
              vtu_before: vtuBefore,
              vtu_after: vtuAfter,
              easybuy_before: easyBuyBefore,
              easybuy_after: easyBuyAfter,
              idempotency_key: rawIdempKey,
            },
          },
          pbHeaders
        );
        if (!vtuTxRes.ok || !vtuTxRes.record?.id) {
          res.status(500).json({
            success: false,
            message: vtuTxRes.error || 'Failed to debit VTU Wallet. Swap cancelled.',
          });
          return;
        }
        const vtuTxId = String(vtuTxRes.record.id);

        // Step 2: Credit EasyBuy Wallet
        const ebCredit = await applyServerUserEasyBuyBalanceTransaction(
          pbBase,
          {
            userId: authUser.id,
            delta: amount,
            type: 'swap_in',
            reference,
            description: `Wallet Swap from VTU Wallet to EasyBuy Wallet (${reference})`,
          },
          suToken
        );
        if (!ebCredit.ok) {
          const deleted = await deletePbTxRecord(vtuTxId, pbHeaders);
          if (!deleted) {
            await patchPbTxRecord(vtuTxId, { status: 'rolled_back' }, pbHeaders);
          }
          await patchUserWalletBalance(authUser.id, vtuBefore, pbHeaders);
          res.status(500).json({
            success: false,
            message: ebCredit.error || 'EasyBuy Wallet credit failed. Swap rolled back cleanly.',
          });
          return;
        }

        await patchUserWalletBalance(authUser.id, vtuAfter, pbHeaders);

        // Immediately trigger EasyBuy auto-deduct for ALL due/overdue installments
        let autoDeductApplied = 0;
        let autoDeductDetails: any[] = [];
        let finalEasyBuyAfter = ebCredit.newBalance;
        if (deps.onEasyBuyWalletCredited) {
          try {
            const autoRes = await deps.onEasyBuyWalletCredited(
              {
                userId: authUser.id,
                amount,
                reference,
                source: 'swap_in',
              },
              suToken
            );
            autoDeductApplied = autoRes.autoDeductApplied;
            autoDeductDetails = autoRes.deductions;
            finalEasyBuyAfter = autoRes.easyBuyBalanceAfter;
          } catch {
            // non-fatal — swap succeeded; daily check will catch any missed deduction
          }
        }

        const responsePayload = {
          success: true,
          reference,
          direction,
          amount,
          rate: 1,
          fee: 0,
          fromWallet: 'VTU Wallet',
          toWallet: 'EasyBuy Wallet',
          vtuBefore,
          vtuAfter,
          easyBuyBefore,
          easyBuyAfter: finalEasyBuyAfter,
          autoDeductApplied,
          autoDeductDetails,
          balanceVersion: Date.now(),
          transactionId: vtuTxId,
          createdAt: nowIso,
          message:
            autoDeductApplied > 0
              ? `Swapped ₦${amount.toLocaleString('en-NG')} to EasyBuy Wallet. ₦${autoDeductApplied.toLocaleString('en-NG')} auto-deducted toward overdue EasyBuy payment(s).`
              : `Swapped ₦${amount.toLocaleString('en-NG')} from VTU Wallet to EasyBuy Wallet.`,
        };

        await saveIdempotencyEntry(
          idempKey,
          { kind: 'swap', reference, userId: authUser.id, createdAt: nowIso, result: responsePayload },
          suToken
        );

        res.status(200).json(responsePayload);
        return;
      }

      // Direction: easybuy_to_vtu
      if (easyBuyBefore < amount) {
        res.status(400).json({
          success: false,
          code: 'INSUFFICIENT_BALANCE',
          message: `Insufficient EasyBuy Wallet balance (₦${easyBuyBefore.toLocaleString('en-NG')}).`,
        });
        return;
      }
      const easyBuyAfter = easyBuyBefore - amount;
      const vtuAfter = vtuBefore + amount;

      // Step 1: Debit EasyBuy Wallet
      const ebDebit = await applyServerUserEasyBuyBalanceTransaction(
        pbBase,
        {
          userId: authUser.id,
          delta: -amount,
          type: 'swap_out',
          reference,
          description: `Wallet Swap from EasyBuy Wallet to VTU Wallet (${reference})`,
        },
        suToken
      );
      if (!ebDebit.ok) {
        res.status(400).json({
          success: false,
          message: ebDebit.error || 'Could not debit EasyBuy Wallet.',
        });
        return;
      }

      // Step 2: Credit VTU Wallet via `WALLET_SWAP` tx
      const vtuTxRes = await createPbTxRecord(
        {
          user_id: authUser.id,
          user_phone: String(mainWal.userRow.phone || authUser.phone || ''),
          type: 'WALLET_SWAP',
          direction: 'CREDIT',
          wallet: 'vtu',
          category: 'swap',
          title: 'Wallet Swap EasyBuy to VTU',
          service: 'Wallet Swap',
          details: `-₦${amount.toLocaleString('en-NG')} EasyBuy • +₦${amount.toLocaleString('en-NG')} VTU • Ref: ${reference}`,
          amount,
          profit: 0,
          provider_cost: 0,
          status: 'completed',
          reference,
          idempotency_key: `${rawIdempKey}:vtu`,
          balance_before: vtuBefore,
          balance_after: vtuAfter,
          created_at: nowIso,
          metadata: {
            wallet: 'vtu',
            swap_kind: 'wallet_swap',
            direction: 'easybuy_to_vtu',
            swap_direction: 'easybuy_to_vtu',
            from_wallet: 'EasyBuy Wallet',
            to_wallet: 'VTU Wallet',
            rate: 1,
            fee: 0,
            balance_before: vtuBefore,
            balance_after: vtuAfter,
            vtu_before: vtuBefore,
            vtu_after: vtuAfter,
            easybuy_before: easyBuyBefore,
            easybuy_after: easyBuyAfter,
            idempotency_key: rawIdempKey,
          },
        },
        pbHeaders
      );

      if (!vtuTxRes.ok || !vtuTxRes.record?.id) {
        // ROLLBACK EasyBuy debit
        await applyServerUserEasyBuyBalanceTransaction(
          pbBase,
          {
            userId: authUser.id,
            delta: amount,
            type: 'swap_reversal',
            reference: `REV-${reference}`,
            description: `Rollback for failed Wallet Swap (${reference})`,
          },
          suToken
        );
        res.status(500).json({
          success: false,
          message: 'VTU Wallet credit failed. Swap rolled back and EasyBuy balance restored.',
        });
        return;
      }

      const vtuTxId = String(vtuTxRes.record.id);
      const balUpdated = await patchUserWalletBalance(authUser.id, vtuAfter, pbHeaders);
      if (!balUpdated) {
        await Promise.all([
          deletePbTxRecord(vtuTxId, pbHeaders).then((ok) =>
            ok ? true : patchPbTxRecord(vtuTxId, { status: 'rolled_back' }, pbHeaders)
          ),
          applyServerUserEasyBuyBalanceTransaction(
            pbBase,
            {
              userId: authUser.id,
              delta: amount,
              type: 'swap_reversal',
              reference: `REV-${reference}`,
              description: `Rollback for failed Wallet Swap balance sync (${reference})`,
            },
            suToken
          ),
          patchUserWalletBalance(authUser.id, vtuBefore, pbHeaders),
        ]);
        res.status(500).json({
          success: false,
          message: 'Wallet swap failed during balance sync and was rolled back cleanly.',
        });
        return;
      }

      const responsePayload = {
        success: true,
        reference,
        direction,
        amount,
        rate: 1,
        fee: 0,
        fromWallet: 'EasyBuy Wallet',
        toWallet: 'VTU Wallet',
        vtuBefore,
        vtuAfter,
        easyBuyBefore,
        easyBuyAfter: ebDebit.newBalance,
        balanceVersion: Date.now(),
        transactionId: vtuTxId,
        createdAt: nowIso,
        message: `Swapped ₦${amount.toLocaleString('en-NG')} from EasyBuy Wallet to VTU Wallet.`,
      };

      await saveIdempotencyEntry(
        idempKey,
        { kind: 'swap', reference, userId: authUser.id, createdAt: nowIso, result: responsePayload },
        suToken
      );

      res.status(200).json(responsePayload);
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Wallet swap failed. No funds were lost.',
      });
    } finally {
      if (idempKey) inFlightIdempotencyKeys.delete(idempKey);
      if (releaseLocks) releaseLocks();
    }
  });

  // ==================== ADMIN SETTINGS & TRANSFER REVERSAL ====================

  app.get('/api/admin/wallet/settings', async (req: Request, res: Response) => {
    const admin = await deps.resolveAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authorization required.' });
      return;
    }
    const suToken = await resolveBackgroundSuToken(req);
    const settings = await loadSettings(suToken);
    res.status(200).json({ success: true, settings });
  });

  app.post('/api/admin/wallet/settings', async (req: Request, res: Response) => {
    const admin = await deps.resolveAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authorization required.' });
      return;
    }
    const suToken = await resolveBackgroundSuToken(req);
    const current = await loadSettings(suToken);
    const next = parseSettings({
      ...current,
      maxPerTransfer: req.body?.maxPerTransfer ?? current.maxPerTransfer,
      dailyTransferLimit: req.body?.dailyTransferLimit ?? current.dailyTransferLimit,
      swapVtuToEasyBuyEnabled:
        typeof req.body?.swapVtuToEasyBuyEnabled === 'boolean'
          ? req.body.swapVtuToEasyBuyEnabled
          : current.swapVtuToEasyBuyEnabled,
      swapEasyBuyToVtuEnabled:
        typeof req.body?.swapEasyBuyToVtuEnabled === 'boolean'
          ? req.body.swapEasyBuyToVtuEnabled
          : current.swapEasyBuyToVtuEnabled,
      minTransferAmount: 100,
      swapMinAmount: 100,
      transferFee: 0,
      updatedAt: new Date().toISOString(),
      updatedBy: admin.staffName || admin.role,
    });
    const saved = await saveSettings(next, suToken);
    res.status(200).json({
      success: true,
      settings: saved,
      message: 'Transfer & Swap settings saved.',
    });
  });

  app.post('/api/admin/wallet/transfers/reverse', async (req: Request, res: Response) => {
    let releaseLocks: (() => void) | null = null;
    try {
      const admin = await deps.resolveAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const reference = String(req.body?.reference || '').trim();
      const reason = String(req.body?.reason || 'Reversed by Admin').trim().slice(0, 140);
      if (!reference) {
        res.status(400).json({ success: false, message: 'Transfer reference is required.' });
        return;
      }

      const suToken = await resolveBackgroundSuToken(req);
      if (!suToken) {
        res.status(503).json({
          success: false,
          message: 'Server database credentials are not configured.',
        });
        return;
      }

      const pbHeaders = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken}`,
      };

      const filter = encodeURIComponent(`reference="${escapePbFilterLiteral(reference)}"`);
      const listRes = await fetch(
        `${pbBase}/api/collections/transactions/records?perPage=10&filter=${filter}`,
        { headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` } }
      );
      if (!listRes.ok) {
        res.status(500).json({ success: false, message: 'Failed to load transfer records.' });
        return;
      }
      const listData = (await listRes.json().catch(() => ({}))) as any;
      const items = Array.isArray(listData?.items) ? listData.items : [];
      const outRow = items.find((t: any) => String(t?.type || '').toLowerCase() === 'transfer_out');
      const inRow = items.find((t: any) => String(t?.type || '').toLowerCase() === 'transfer_in');

      if (!outRow || !inRow) {
        res.status(404).json({
          success: false,
          message: 'Matching Transfer Out and Transfer In records were not found for this reference.',
        });
        return;
      }

      if (
        String(outRow.status || '').toLowerCase() === 'rolled_back' ||
        Boolean(outRow.metadata?.reversed) ||
        String(inRow.status || '').toLowerCase() === 'rolled_back' ||
        Boolean(inRow.metadata?.reversed)
      ) {
        res.status(400).json({
          success: false,
          message: 'This transfer has already been reversed.',
        });
        return;
      }

      const senderId = String(outRow.user_id || '');
      const receiverId = String(inRow.user_id || '');
      const amount = Math.abs(Math.round(Number(outRow.amount || 0)));

      releaseLocks = await acquireLocks([`vtu:${senderId}`, `vtu:${receiverId}`]);

      const [senderMain, receiverMain] = await Promise.all([
        deps.getServerUserMainBalance(senderId, suToken),
        deps.getServerUserMainBalance(receiverId, suToken),
      ]);

      const senderBefore = Math.max(0, Math.round(Number(senderMain.balance || 0)));
      const receiverBefore = Math.max(0, Math.round(Number(receiverMain.balance || 0)));

      if (receiverBefore < amount) {
        res.status(400).json({
          success: false,
          message: `Cannot reverse: recipient balance (₦${receiverBefore.toLocaleString(
            'en-NG'
          )}) is less than the transfer amount (₦${amount.toLocaleString('en-NG')}).`,
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const outMeta = {
        ...(outRow.metadata || {}),
        reversed: true,
        reversed_at: nowIso,
        reversed_by: admin.staffName || admin.role,
        reversal_reason: reason,
      };
      const inMeta = {
        ...(inRow.metadata || {}),
        reversed: true,
        reversed_at: nowIso,
        reversed_by: admin.staffName || admin.role,
        reversal_reason: reason,
      };

      const outOk = await patchPbTxRecord(
        String(outRow.id),
        {
          status: 'rolled_back',
          details: `${String(outRow.details || '')} | REVERSED by ${admin.staffName}: ${reason}`,
          metadata: outMeta,
        },
        pbHeaders
      );
      if (!outOk) {
        res.status(500).json({ success: false, message: 'Failed to reverse sender record.' });
        return;
      }

      const inOk = await patchPbTxRecord(
        String(inRow.id),
        {
          status: 'rolled_back',
          details: `${String(inRow.details || '')} | REVERSED by ${admin.staffName}: ${reason}`,
          metadata: inMeta,
        },
        pbHeaders
      );
      if (!inOk) {
        // Revert sender record back to completed
        await patchPbTxRecord(
          String(outRow.id),
          {
            status: 'completed',
            details: outRow.details,
            metadata: outRow.metadata || {},
          },
          pbHeaders
        );
        res.status(500).json({
          success: false,
          message: 'Failed to reverse recipient record. Reversal cancelled cleanly.',
        });
        return;
      }

      const senderAfter = senderBefore + amount;
      const receiverAfter = receiverBefore - amount;
      await Promise.all([
        patchUserWalletBalance(senderId, senderAfter, pbHeaders),
        patchUserWalletBalance(receiverId, receiverAfter, pbHeaders),
      ]);

      await Promise.all([
        sendInAppNotification(
          senderId,
          'Transfer Reversed',
          `Your transfer of ₦${amount.toLocaleString('en-NG')} (Ref: ${reference}) was reversed by Admin. Reason: ${reason}.`,
          'transfer',
          suToken
        ),
        sendInAppNotification(
          receiverId,
          'Transfer Reversed',
          `A received transfer of ₦${amount.toLocaleString('en-NG')} (Ref: ${reference}) was reversed by Admin. Reason: ${reason}.`,
          'transfer',
          suToken
        ),
      ]);

      res.status(200).json({
        success: true,
        reference,
        amount,
        senderId,
        senderBefore,
        senderAfter,
        receiverId,
        receiverBefore,
        receiverAfter,
        message: `Transfer ${reference} (₦${amount.toLocaleString('en-NG')}) reversed successfully.`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Unable to reverse transfer.',
      });
    } finally {
      if (releaseLocks) releaseLocks();
    }
  });
}
