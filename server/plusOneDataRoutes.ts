import type { Express, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DataFailoverBridge } from './maskawaRoutes.ts';
import {
  isInvalidPhoneError,
  isOutOfStockError,
  isProviderLowBalanceError,
  parseSizeToMbStrict,
  parseValidityDaysStrict,
  type ProviderCallOutcome,
} from './maskawaProvider.ts';

let activeFailoverBridge: DataFailoverBridge | null = null;
export function setDataFailoverBridge(bridge: DataFailoverBridge | null): void {
  activeFailoverBridge = bridge;
}

export interface PlusOneSuperAdminCaller {
  staffId: string;
  staffName: string;
  role: string;
  isPbSuperAdmin?: boolean;
}

export interface PlusOneAuthUser {
  id: string;
  uid: string;
  name: string;
  phone: string;
  email: string;
  walletBalance: number;
  role: string;
  isFrozen: boolean;
  token: string;
}

export interface PlusOneDataRouteDeps {
  pocketbaseUpstream: string;
  resolveServerPbSuperuserToken: (req: Request, allowIncomingHeader?: boolean) => Promise<string | null>;
  resolveSuperAdminCaller: (req: Request) => Promise<PlusOneSuperAdminCaller | null>;
  resolveAuthenticatedPbUser: (req: Request) => Promise<PlusOneAuthUser | null>;
  getServerUserMainBalance: (
    userId: string,
    suToken: string | null,
    userToken?: string
  ) => Promise<{ balance: number; txCount: number; userRow: any | null }>;
}

export type PlusOneNetwork = 'MTN' | 'Airtel' | 'Glo' | '9mobile';
export type PlusOnePlanType = string;
export type PlusOneMarkupMode = 'percent' | 'fixed';

export interface CachedPlusOnePlan {
  providerPlanId: string;
  providerNetworkId: number;
  network: PlusOneNetwork;
  type: PlusOnePlanType;
  subtype: string;
  size: string;
  providerOriginalName: string;
  sizeMb: number;
  validity: string;
  providerCost: number;
  rawName: string;
}

export interface SyncedLiveDataPlan {
  id: string;
  pbRecordId?: string;
  providerPlanId: string;
  providerNetworkId: number;
  network: PlusOneNetwork;
  type: PlusOnePlanType;
  subtype?: string;
  size: string;
  displayName: string;
  providerOriginalName: string;
  isCustomName: boolean;
  sizeMb: number;
  validity: string;
  providerCost: number;
  sellingPrice: number;
  isActive: boolean;
  updatedAt: string;
}

interface CustomPlanNameRecord {
  displayName: string;
  providerOriginalName?: string;
  isCustomName: boolean;
  updatedAt: string;
}

export interface PlusOnePlanMappingOverride {
  providerPlanId?: string;
  providerNetworkId?: number;
  providerCost?: number;
  sellingPrice?: number;
  isActive?: boolean;
  validity?: string;
  type?: PlusOnePlanType;
  subtype?: string;
  updatedAt?: string;
}

export interface PlusOneProviderConfig {
  activeProvider: 'plusonedata' | 'manual';
  backupProvider: 'manual';
  markupMode: PlusOneMarkupMode;
  markupPercent: number;
  markupFixed: number;
  liveSynced: boolean;
  lastSyncedAt: string | null;
  lastSyncedCount: number;
  lastSyncError: string | null;
  lastSyncStatus?: 'success' | 'failed' | 'aborted';
  discoveredDataTypes?: string[];
  dataTypesByNetwork?: Record<string, Record<string, number>>;
  sme2Found?: boolean;
  updatedAt: string;
  updatedBy: string;
  planMappings: Record<string, PlusOnePlanMappingOverride>;
}

export interface PlusOneApiLogEntry {
  id: string;
  timestamp: string;
  action:
    | 'get_balance'
    | 'fetch_plans'
    | 'sync_plans'
    | 'buy_data'
    | 'test_buy'
    | 'check_status'
    | 'save_key'
    | 'delete_plan'
    | 'buy_airtime'
    | 'verify_meter'
    | 'buy_electricity'
    | 'fetch_electricity_providers'
    | 'fetch_cable_plans'
    | 'verify_smartcard'
    | 'buy_cable'
    | 'fetch_exam_plans'
    | 'buy_exam_pin'
    | 'vtu_services_toggle';
  method: 'GET' | 'POST' | 'DELETE';
  endpoint: string;
  fullUrl?: string;
  reference: string;
  userId?: string;
  userName?: string;
  phoneRaw?: string;
  phoneSent?: string;
  planName?: string;
  planIdSent?: string;
  variationIdSent?: string;
  networkSent?: string;
  dataTypeSent?: string;
  amountSent?: number;
  providerCost?: number;
  request: Record<string, any> | null;
  responseStatus: number | null;
  response: any;
  rawResponse?: string;
  durationMs: number;
  ok: boolean;
  plansCount?: number;
  error?: string;
}

export interface PlanHealthRecord {
  planKey: string;
  providerPlanId: string;
  pbRecordId?: string;
  consecutiveInvalidFailures: number;
  lastError: string;
  lastFailedAt: string | null;
  lastSuccessAt: string | null;
  autoDisabled: boolean;
  autoDisabledReason: string;
}

export interface VtuServicesStatus {
  data: boolean;
  airtime: boolean;
  electricity: boolean;
  cable: boolean;
  exam: boolean;
  updatedAt: string;
  updatedBy: string;
}

const DEFAULT_PLUSONE_BASE_URL = 'https://plusonedata.com';
const PLUSONE_CONFIG_KEY = 'naznet_plusone_config_v1';
const PLUSONE_LOGS_KEY = 'naznet_plusone_logs_v1';
const PLUSONE_PLAN_HEALTH_KEY = 'naznet_plan_health_v1';
const PLUSONE_CUSTOM_NAMES_KEY = 'naznet_custom_plan_names_v1';
const VTU_SERVICES_CONFIG_KEY = 'naznet_vtu_services_config_v1';
const PLUSONE_SECRET_COLLECTION = 'naznet_secure_secrets';
const PLUSONE_SECRET_KEY_NAME = 'PLUSONE_API_KEY';
const LOCAL_VAULT_PATH = path.resolve(process.cwd(), '.env.plusone.vault');
const LOCAL_PLANS_BACKUP_PATH = path.resolve(process.cwd(), '.naznet-plans-cache.json');
const LOCAL_API_LOGS_PATH = path.resolve(process.cwd(), '.naznet-api-logs.json');
const LOCAL_PLAN_HEALTH_PATH = path.resolve(process.cwd(), '.naznet-plan-health.json');
const LOCAL_CUSTOM_NAMES_PATH = path.resolve(process.cwd(), '.naznet-custom-plan-names.json');
const LOCAL_VTU_SERVICES_PATH = path.resolve(process.cwd(), '.naznet-vtu-services.json');
const LOCAL_LAST_SYNC_IDS_PATH = path.resolve(process.cwd(), '.naznet-last-sync-ids.json');

const PLANS_DB_CACHE_TTL_MS = 30 * 1000;
const AUTO_SYNC_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
const SILENT_SYNC_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes for silent Admin login trigger
const PROVIDER_TIMEOUT_MS = 30000;
const MAX_IN_MEMORY_LOGS = 250;
const INVALID_PLAN_DISABLE_STREAK = 3;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const LOW_PROVIDER_BALANCE_BANNER_THRESHOLD = 5000;

// Confirmed directly from live PlusOneData GET /api/data/plans/: MTN=1, AIRTEL=2, 9MOBILE=3, GLO=4
const NETWORK_TO_ID: Record<PlusOneNetwork, number> = {
  MTN: 1,
  Airtel: 2,
  '9mobile': 3,
  Glo: 4,
};

function escapePbFilterLiteral(val: string): string {
  return String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function roundNaira(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

function generateNaznetVtuTransactionId(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `NZ-VTU-${yyyy}${mm}${dd}-${suffix}`;
}

function resolveVtuTransactionId(rawRef?: string): string {
  const clean = String(rawRef || '').trim().toUpperCase();
  if (/^NZ-VTU-\d{8}-[A-Z0-9]{4,8}$/.test(clean)) {
    return clean;
  }
  return generateNaznetVtuTransactionId();
}

function maskApiKeyLast4(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '****';
  return `****${clean.slice(-4)}`;
}

// ==================== AES-256-GCM SECRET VAULT ENCRYPTION ====================

function deriveVaultKey(): Buffer {
  const seed =
    String(process.env.STAFF_SESSION_SECRET || '').trim() ||
    String(process.env.PB_ADMIN_PASSWORD || '').trim() ||
    String(process.env.PAYSTACK_SECRET_KEY || '').trim() ||
    'naznet-server-vault-salt-v1';
  return crypto.scryptSync(seed, 'naznet-plusone-secret-v1', 32);
}

function encryptSecret(plaintext: string): string {
  const key = deriveVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  });
}

function decryptSecret(payload: string): string | null {
  try {
    const parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
    if (!parsed?.iv || !parsed?.tag || !parsed?.data) return null;
    const key = deriveVaultKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(parsed.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(parsed.data, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8').trim() || null;
  } catch {
    return null;
  }
}

function readLocalEncryptedVault(): string | null {
  try {
    if (!fs.existsSync(LOCAL_VAULT_PATH)) return null;
    const raw = fs.readFileSync(LOCAL_VAULT_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed?.cipher) return null;
    return decryptSecret(parsed.cipher);
  } catch {
    return null;
  }
}

function writeLocalEncryptedVault(apiKey: string | null): void {
  try {
    if (!apiKey) {
      if (fs.existsSync(LOCAL_VAULT_PATH)) fs.unlinkSync(LOCAL_VAULT_PATH);
      return;
    }
    const payload = JSON.stringify({
      keyName: PLUSONE_SECRET_KEY_NAME,
      masked: maskApiKeyLast4(apiKey),
      cipher: encryptSecret(apiKey),
      updatedAt: new Date().toISOString(),
    });
    fs.writeFileSync(LOCAL_VAULT_PATH, payload, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Non-fatal in read-only filesystems; PocketBase private vault + memory remain active
  }
}

function getValidatedPlusOneBaseUrl(): string {
  const raw = String(process.env.PLUSONE_BASE_URL || DEFAULT_PLUSONE_BASE_URL).trim();
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    const isAllowed =
      parsed.protocol === 'https:' &&
      (host === 'plusonedata.com' || host.endsWith('.plusonedata.com'));
    if (!isAllowed) return DEFAULT_PLUSONE_BASE_URL;
    return `${parsed.protocol}//${parsed.host}`.replace(/\/+$/, '');
  } catch {
    return DEFAULT_PLUSONE_BASE_URL;
  }
}

function formatNigerianPhoneForPlusOne(raw: unknown): {
  rawInput: string;
  local11: string;
  intl13: string;
  valid: boolean;
} {
  const rawInput = String(raw ?? '').trim();
  const digits = rawInput.replace(/\D/g, '');
  let local11 = digits;
  if (digits.startsWith('2340') && digits.length === 14) {
    local11 = `0${digits.slice(4)}`;
  } else if (digits.startsWith('234') && digits.length === 13) {
    local11 = `0${digits.slice(3)}`;
  } else if (/^[789][01]\d{8}$/.test(digits) && digits.length === 10) {
    local11 = `0${digits}`;
  }
  const valid = /^0[789][01]\d{8}$/.test(local11);
  const intl13 = valid ? `234${local11.slice(1)}` : digits;
  return { rawInput, local11, intl13, valid };
}

function isInvalidPlanProviderMessage(msg: string): boolean {
  const s = String(msg || '').toLowerCase();
  return (
    /data\s*plan\s*id.*invalid/.test(s) ||
    /invalid\s*(data\s*)?plan/.test(s) ||
    /plan.*not\s*found/.test(s) ||
    /plan.*does\s*not\s*exist/.test(s) ||
    /invalid\s*variation/.test(s)
  );
}

function normalizeNetwork(raw: string | number | undefined | null): PlusOneNetwork | null {
  if (raw === 1 || raw === '1') return 'MTN';
  if (raw === 2 || raw === '2') return 'Airtel';
  if (raw === 3 || raw === '3') return '9mobile';
  if (raw === 4 || raw === '4') return 'Glo';
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s.includes('mtn')) return 'MTN';
  if (s.includes('airtel')) return 'Airtel';
  if (s.includes('glo')) return 'Glo';
  if (s.includes('9mobile') || s.includes('etisalat') || s.includes('9-mobile') || s.includes('t2')) return '9mobile';
  return null;
}

function normalizePlanType(raw: string | undefined | null): PlusOnePlanType {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return 'SME';
  const compact = trimmed.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (compact === 'sme2' || compact === 'sme 2' || compact.includes('sme2') || compact.includes('sme 2')) {
    return 'SME2';
  }
  if (compact === 'sme') return 'SME';
  if (compact === 'cg' || compact === 'cg lite' || compact === 'cglite') {
    return compact.includes('lite') ? 'CG Lite' : 'CG';
  }
  if (compact.includes('awoof')) return 'Awoof';
  if (compact === 'corporate' || compact === 'corporate gifting' || compact === 'corp') {
    return 'Corporate';
  }
  if (compact === 'gifting' || compact === 'direct' || compact === 'direct gifting') {
    return 'Gifting';
  }
  if (compact.includes('coupon')) return 'Data Coupon';
  if (compact.includes('data share') || compact === 'share') return 'Data Share';
  if (compact.includes('social')) return 'Social';
  // Preserve any other custom PlusOneData subtype verbatim (never crush to SME)
  return trimmed;
}

function parseSizeToMb(sizeRaw: string): number {
  const clean = String(sizeRaw || '').trim().toUpperCase().replace(/\s+/g, '');
  const match = clean.match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB)/i);
  if (!match) return 0;
  const val = parseFloat(match[1]);
  const unit = match[2].toUpperCase();
  if (!Number.isFinite(val) || val <= 0) return 0;
  if (unit === 'TB') return Math.round(val * 1024 * 1024);
  if (unit === 'GB') return Math.round(val * 1024);
  return Math.round(val);
}

function normalizeSizeLabel(sizeRaw: string): string {
  // Fix provider typos like "1 .0GB", "11. 0GB", "800. 0GB" before matching
  const clean = String(sizeRaw || '')
    .trim()
    .toUpperCase()
    .replace(/(\d+)\s*\.\s*(\d+)/g, '$1.$2');
  const match = clean.match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB)/i);
  if (!match) return clean || 'Data';
  const num = parseFloat(match[1]);
  return `${num}${match[2].toUpperCase()}`;
}

function extractPlusOneErrorMessage(body: any, fallback = ''): string {
  if (!body) return fallback;
  if (typeof body === 'string') return body.trim() || fallback;

  const flattenVal = (val: any): string => {
    if (val === undefined || val === null) return '';
    if (typeof val === 'string') return val.trim();
    if (typeof val === 'number' || typeof val === 'boolean') return String(val);
    if (Array.isArray(val)) {
      return val.map((item) => flattenVal(item)).filter(Boolean).join('; ');
    }
    if (typeof val === 'object') {
      const parts: string[] = [];
      for (const [k, v] of Object.entries(val)) {
        const inner = flattenVal(v);
        if (inner) parts.push(`${k}: ${inner}`);
      }
      return parts.join('; ');
    }
    return '';
  };

  const isGenericProviderMsg = (txt: string): boolean => {
    const low = txt.trim().toLowerCase();
    return (
      !low ||
      low === 'fail' ||
      low === 'failed' ||
      low === 'error' ||
      low === 'ok' ||
      low === 'transaction processed' ||
      low === 'request processed'
    );
  };

  // PlusOneData often puts the real error inside nested JSON string `true_response`,
  // e.g. {"status":"fail","msg":"Transaction processed","true_response":"{\"error\":[\"Data not available on this network currently\"]}"}
  const tryParseTrueResponse = (raw: any): string => {
    if (!raw) return '';
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) return '';
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          const nested = flattenVal(
            parsed?.error ?? parsed?.errors ?? parsed?.msg ?? parsed?.message ?? parsed?.detail ?? parsed
          )
            .replace(/\s+/g, ' ')
            .trim();
          if (nested && !isGenericProviderMsg(nested)) return nested;
        } catch {
          // fall through to plain string
        }
      }
      return isGenericProviderMsg(trimmed) ? '' : trimmed;
    }
    const flattened = flattenVal(raw?.error ?? raw?.errors ?? raw?.msg ?? raw?.message ?? raw?.detail ?? raw)
      .replace(/\s+/g, ' ')
      .trim();
    return isGenericProviderMsg(flattened) ? '' : flattened;
  };

  const trueRespMsg =
    tryParseTrueResponse(body?.true_response) ||
    tryParseTrueResponse(body?.data?.true_response);

  const candidates = [
    ...(trueRespMsg ? [trueRespMsg] : []),
    body?.api_response,
    body?.msg,
    body?.message,
    body?.detail,
    body?.error,
    body?.errors,
    body?.non_field_errors,
    body?.response,
    body?.data?.api_response,
    body?.data?.msg,
    body?.data?.message,
    body?.data?.detail,
    body?.data?.error,
    body?.raw,
  ];
  let firstNonEmpty = '';
  for (const c of candidates) {
    const txt = flattenVal(c).replace(/\s+/g, ' ').trim();
    if (!txt) continue;
    if (!firstNonEmpty) firstNonEmpty = txt;
    if (!isGenericProviderMsg(txt)) {
      return txt.slice(0, 300);
    }
  }
  return (firstNonEmpty || fallback).slice(0, 300);
}

/**
 * Auto-fix provider naming mistakes when plan name is ONLY a number (e.g. "20", "10", "500"):
 * - If number <= 50 -> assume GB ("20" -> "20GB", "10" -> "10GB")
 * - If number >= 100 -> assume MB ("500" -> "500MB")
 * - For 50 < number < 100 -> use cost heuristic (< 500 -> MB, else GB)
 */
function autoFixProviderPlanName(
  rawName: string,
  planId: string,
  providerCost?: number
): {
  providerOriginalName: string;
  fixedName: string;
  wasAutoFixed: boolean;
  logMessage?: string;
} {
  const original = String(rawName || '').trim();
  if (!original) {
    return { providerOriginalName: '', fixedName: '', wasAutoFixed: false };
  }
  if (/^\d+(?:\.\d+)?$/.test(original)) {
    const num = parseFloat(original);
    if (Number.isFinite(num) && num > 0) {
      let unit: 'GB' | 'MB';
      if (num <= 50) {
        unit = 'GB';
      } else if (num >= 100) {
        unit = 'MB';
      } else {
        unit = providerCost !== undefined && providerCost < 500 ? 'MB' : 'GB';
      }
      const fixedName = `${num}${unit}`;
      const logMessage = `Auto-fixed #${planId}: ${original} -> ${fixedName}`;
      return {
        providerOriginalName: original,
        fixedName,
        wasAutoFixed: true,
        logMessage,
      };
    }
  }
  return {
    providerOriginalName: original,
    fixedName: original,
    wasAutoFixed: false,
  };
}

function computeAutoSellingPrice(
  providerCost: number,
  markupMode: PlusOneMarkupMode,
  markupPercent: number,
  markupFixed: number
): number {
  const cost = Math.max(0, Number(providerCost) || 0);
  if (cost <= 0) return 0;
  if (markupMode === 'fixed') {
    const fixed = Math.max(0, Number(markupFixed) || 0);
    return roundNaira(cost + fixed);
  }
  const pct = Math.max(0, Number(markupPercent) || 0);
  return roundNaira(cost * (1 + pct / 100));
}

function isInvalidKeyError(httpStatus: number | null, data: any, errText?: string): boolean {
  if (httpStatus === 401 || httpStatus === 403) return true;
  const combined = `${String(errText || '')} ${String(data?.detail || '')} ${String(data?.message || '')} ${String(data?.error || '')}`.toLowerCase();
  return (
    combined.includes('invalid token') ||
    combined.includes('invalid api') ||
    combined.includes('invalid key') ||
    combined.includes('unauthorized') ||
    combined.includes('authentication credentials') ||
    combined.includes('unauthenticated') ||
    combined.includes('token not valid')
  );
}

function redactRawText(rawText: string, apiKey: string, maxLen = 2000): string {
  let safe = String(rawText || '');
  if (apiKey && apiKey.length >= 6) {
    safe = safe.split(apiKey).join('[REDACTED_KEY]');
  }
  safe = safe.replace(/(Token|Bearer)\s+[A-Za-z0-9._-]{8,}/gi, '$1 [REDACTED]');
  return safe.length > maxLen ? `${safe.slice(0, maxLen)}… [truncated at ${maxLen} chars]` : safe;
}

function sanitizeForLog(value: any, apiKey: string, depth = 0): any {
  if (depth > 4) return '[truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return redactRawText(value, apiKey, 2000);
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => sanitizeForLog(item, apiKey, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    const keys = Object.keys(value).slice(0, 40);
    for (const k of keys) {
      const kl = k.toLowerCase();
      if (
        kl.includes('authorization') ||
        kl.includes('secret') ||
        kl.includes('api_key') ||
        kl.includes('apikey') ||
        kl.includes('password') ||
        kl.includes('token')
      ) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeForLog(value[k], apiKey, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

function parseNairaNumber(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? roundNaira(val) : null;
  const cleaned = String(val)
    .replace(/NGN|₦|,|\s/gi, '')
    .trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? roundNaira(num) : null;
}

function formatValidityValue(raw: unknown): string {
  if (raw === undefined || raw === null) return '30 Days';
  const s = String(raw).trim();
  if (!s) return '30 Days';
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    if (n === 1) return '1 Day';
    if (n > 0) return `${n} Days`;
  }
  return s;
}

function inferNetworkFromText(text: string): PlusOneNetwork | null {
  const s = String(text || '').toLowerCase();
  if (!s) return null;
  if (s.includes('mtn')) return 'MTN';
  if (s.includes('airtel')) return 'Airtel';
  if (s.includes('glo')) return 'Glo';
  if (s.includes('9mobile') || s.includes('etisalat') || s.includes('9-mobile')) return '9mobile';
  return null;
}

function inferTypeHint(text: string): PlusOnePlanType | undefined {
  const s = String(text || '').trim().toLowerCase();
  if (!s) return undefined;
  if (s.includes('sme2') || s.includes('sme 2') || s.includes('sme_2')) return 'SME2';
  if (s.includes('awoof')) return 'Awoof';
  if (s === 'cg' || s === 'cg lite' || s === 'cglite') return s.includes('lite') ? 'CG Lite' : 'CG';
  if (s.includes('corp') || s.includes('corporate')) return 'Corporate';
  if (s.includes('gift') || s.includes('direct')) return 'Gifting';
  if (s.includes('coupon')) return 'Data Coupon';
  if (s.includes('data share')) return 'Data Share';
  if (s.includes('social')) return 'Social';
  if (s.includes('sme')) return 'SME';
  return undefined;
}

export interface PlusOneParseStats {
  plans: CachedPlusOnePlan[];
  networksCount: number;
  typesCount: number;
  skippedZeroCost: number;
  discoveredDataTypes: string[];
  dataTypesByNetwork: Record<string, Record<string, number>>;
  autoFixedNames: string[];
  summary: string;
}

function buildDataTypesByNetwork(
  plans: Array<{ network: string; type: string }>
): {
  discoveredDataTypes: string[];
  dataTypesByNetwork: Record<string, Record<string, number>>;
  sme2Found: boolean;
} {
  const typeSet = new Set<string>();
  const byNet: Record<string, Record<string, number>> = {};
  for (const p of plans) {
    const net = String(p.network || 'MTN');
    const t = String(p.type || 'SME').trim() || 'SME';
    typeSet.add(t);
    if (!byNet[net]) byNet[net] = {};
    byNet[net][t] = (byNet[net][t] || 0) + 1;
  }
  const order = ['SME', 'SME2', 'Gifting', 'Corporate', 'Awoof', 'CG', 'CG Lite', 'Data Coupon', 'Data Share', 'Social'];
  const discoveredDataTypes = Array.from(typeSet).sort((a, b) => {
    const ia = order.findIndex((o) => o.toLowerCase() === a.toLowerCase());
    const ib = order.findIndex((o) => o.toLowerCase() === b.toLowerCase());
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });
  const sme2Found = discoveredDataTypes.some((t) => t.toLowerCase().replace(/\s+/g, '') === 'sme2');
  return { discoveredDataTypes, dataTypesByNetwork: byNet, sme2Found };
}

function extractPlansFromPlusOnePayloadWithStats(
  payload: any,
  defaultTypeHint?: string
): PlusOneParseStats {
  const results: CachedPlusOnePlan[] = [];
  const seen = new Set<string>();
  const networksSeen = new Set<string>();
  const declaredTypesSeen = new Set<string>();
  const autoFixedNames: string[] = [];
  let typesCount = 0;
  let skippedZeroCost = 0;
  let autoCounter = 0;

  const extractPrice = (raw: any): number | null => {
    const candidates = [
      raw.price,
      raw.cost,
      raw.amount,
      raw.provider_price,
      raw.plan_amount,
      raw.api_price,
      raw.apiprice,
      raw.userprice,
      raw.user_price,
      raw.vendorprice,
      raw.vendor_price,
      raw.agentprice,
      raw.agent_price,
      raw.reseller_price,
      raw.selling_price,
      raw.plan_price,
      raw.smart_earner_price,
      raw.topuser_price,
      raw.sPrice,
      raw.dAmount,
      raw.variation_amount,
    ];
    for (const c of candidates) {
      const parsed = parseNairaNumber(c);
      if (parsed !== null) return parsed;
    }
    return null;
  };

  const isGroupContainerObject = (obj: any): boolean => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
    if (obj.plans && typeof obj.plans === 'object') return true;
    if (Array.isArray(obj.data_types)) return true;
    const nestedKeys = [
      'data_plans',
      'dataplans',
      'Dataplans',
      'bundles',
      'variations',
      'items',
      'list',
      'data',
    ];
    return nestedKeys.some((k) => Array.isArray(obj[k]) || (obj[k] && typeof obj[k] === 'object'));
  };

  const pushRealPlan = (
    raw: any,
    fallbackNetwork?: PlusOneNetwork,
    fallbackNetworkId?: number,
    fallbackType?: PlusOnePlanType,
    rawSubtypeLabel?: string
  ) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    if (isGroupContainerObject(raw)) return;

    if (
      raw.balance !== undefined &&
      raw.plan_id === undefined &&
      raw.dataplan_id === undefined &&
      raw.price === undefined &&
      raw.cost === undefined &&
      raw.plan_amount === undefined &&
      raw.size === undefined &&
      raw.plan === undefined
    ) {
      return;
    }

    const rawPlanId =
      raw.id ??
      raw.plan_id ??
      raw.planId ??
      raw.dataplan_id ??
      raw.pId ??
      raw.pid ??
      raw.planid ??
      raw.dPlanId ??
      raw.code ??
      raw.variation_code ??
      raw.plan_code ??
      raw.sId;

    const rawNameCandidate = String(
      raw.name ??
        raw.plan ??
        raw.size ??
        raw.title ??
        raw.plan_name ??
        raw.planName ??
        raw.data_plan ??
        raw.sName ??
        raw.label ??
        raw.description ??
        raw.data_size ??
        ''
    ).trim();

    const parsedPrice = extractPrice(raw);
    const hasId = rawPlanId !== undefined && rawPlanId !== null && String(rawPlanId).trim() !== '';

    if (parsedPrice === null || parsedPrice <= 0) {
      if (hasId || rawNameCandidate) {
        skippedZeroCost += 1;
        console.warn(
          `[PlusOneData] Skipping plan with ₦0/missing cost: id=${String(rawPlanId ?? '')}, name="${rawNameCandidate}", network=${fallbackNetwork || 'unknown'}`
        );
      }
      return;
    }

    autoCounter += 1;
    const planId = hasId ? String(rawPlanId).trim() : `p1_auto_${autoCounter}`;

    let net: PlusOneNetwork | null = fallbackNetwork || null;
    if (!net) {
      const textNetCandidates = [
        raw.network_name,
        raw.plan_network,
        raw.networkName,
        raw.service,
        raw.provider,
        typeof raw.network === 'string' && !/^\d+$/.test(raw.network.trim()) ? raw.network : null,
        typeof raw.dNetwork === 'string' && !/^\d+$/.test(raw.dNetwork.trim()) ? raw.dNetwork : null,
        typeof raw.sNetwork === 'string' && !/^\d+$/.test(raw.sNetwork.trim()) ? raw.sNetwork : null,
      ];
      for (const c of textNetCandidates) {
        net = normalizeNetwork(c);
        if (net) break;
      }
    }
    if (!net) {
      net = inferNetworkFromText(rawNameCandidate);
    }
    if (!net) {
      net =
        normalizeNetwork(
          raw.network ?? raw.dNetwork ?? raw.sNetwork ?? raw.network_id ?? raw.networkId
        ) || 'MTN';
    }

    networksSeen.add(net);

    const rawNetId = Number(
      fallbackNetworkId ?? raw.network_id ?? raw.networkId ?? raw.dNetwork ?? raw.network
    );
    const providerNetworkId =
      Number.isFinite(rawNetId) && rawNetId >= 1 && rawNetId <= 10
        ? rawNetId
        : NETWORK_TO_ID[net];

    const sizeSource = String(raw.size ?? raw.name ?? raw.plan ?? raw.plan_name ?? rawNameCandidate).trim();
    const providerOriginalName = sizeSource || rawNameCandidate || `${net} Plan ${planId}`;
    const autoFix = autoFixProviderPlanName(providerOriginalName, planId, parsedPrice);
    if (autoFix.wasAutoFixed && autoFix.logMessage) {
      autoFixedNames.push(autoFix.logMessage);
      console.log(`[PlusOneData] ${autoFix.logMessage}`);
    }
    const extractedSize = normalizeSizeLabel(autoFix.fixedName || sizeSource);
    const size =
      extractedSize && extractedSize !== 'Data'
        ? extractedSize
        : autoFix.fixedName || rawNameCandidate || `${net} Plan ${planId}`;
    const sizeMb = parseSizeToMb(size) || parseSizeToMb(autoFix.fixedName) || parseSizeToMb(rawNameCandidate);

    // Preserve exact subtype from PlusOneData (NEVER crush SME2 -> SME, Awoof -> Gifting, CG -> Corporate)
    const rawTypeSource = String(
      raw.sub_type ??
        raw.subtype ??
        raw.plan_type ??
        raw.type ??
        raw.planType ??
        raw.data_type ??
        raw.category ??
        raw.sType ??
        rawSubtypeLabel ??
        fallbackType ??
        defaultTypeHint ??
        ''
    ).trim();

    const type = normalizePlanType(rawTypeSource || inferTypeHint(rawNameCandidate) || 'SME');
    const subtype = rawTypeSource || type;
    declaredTypesSeen.add(type);

    const validity = formatValidityValue(
      raw.validity_days ??
        raw.validity ??
        raw.duration ??
        raw.days ??
        raw.day ??
        raw.month_validate ??
        raw.period ??
        raw.sDay ??
        raw.expiry
    );

    // DO NOT deduplicate by plan name/size — deduplicate strictly by network + plan_id so two 1GB plans with different plan_ids/costs are BOTH kept!
    const dedupeKey = `${net}:${planId}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);

    results.push({
      providerPlanId: planId,
      providerNetworkId,
      network: net,
      type,
      subtype,
      size,
      providerOriginalName,
      sizeMb,
      validity,
      providerCost: parsedPrice,
      rawName: `${net} ${size} ${type}`,
    });
  };

  // ==================== PRIMARY 3-LEVEL NESTED PLUSONEDATA PARSER ====================
  const topArray = Array.isArray(payload?.data)
    ? payload.data
    : Array.isArray(payload)
    ? payload
    : null;

  const isPlusOneNestedNetworkArray =
    Array.isArray(topArray) &&
    topArray.some(
      (item: any) =>
        item &&
        typeof item === 'object' &&
        (Array.isArray(item.data_types) || (item.plans && typeof item.plans === 'object'))
    );

  if (isPlusOneNestedNetworkArray && topArray) {
    for (const netItem of topArray) {
      if (!netItem || typeof netItem !== 'object') continue;
      const networkName = normalizeNetwork(
        netItem.name ?? netItem.network ?? netItem.network_name ?? netItem.title
      );
      const rawNetId = Number(netItem.id ?? netItem.network_id ?? netItem.networkId);
      const networkId =
        Number.isFinite(rawNetId) && rawNetId >= 1 && rawNetId <= 10 ? rawNetId : undefined;
      if (networkName) networksSeen.add(networkName);

      // Record ALL declared data_types from item.data_types (even if empty, so Admin sees what API declared)
      if (Array.isArray(netItem.data_types)) {
        for (const dt of netItem.data_types) {
          if (typeof dt === 'string' && dt.trim()) {
            declaredTypesSeen.add(normalizePlanType(dt));
          } else if (dt && typeof dt === 'object') {
            const dtName = String(dt.name ?? dt.type ?? dt.plan_type ?? '').trim();
            if (dtName) declaredTypesSeen.add(normalizePlanType(dtName));
          }
        }
      }

      // Level 2A: netItem.plans is an Object keyed by data_type name { "Corporate": [...], "SME": [...], "SME2": [...], "Awoof": [...] }
      if (netItem.plans && typeof netItem.plans === 'object' && !Array.isArray(netItem.plans)) {
        for (const [typeKey, planList] of Object.entries(netItem.plans)) {
          if (!Array.isArray(planList)) continue;
          typesCount += 1;
          const typeName = normalizePlanType(typeKey);
          declaredTypesSeen.add(typeName);
          for (const plan of planList) {
            pushRealPlan(plan, networkName || undefined, networkId, typeName, typeKey);
          }
        }
      }

      // Level 2B: netItem.plans is a direct Array of plans
      if (Array.isArray(netItem.plans)) {
        typesCount += 1;
        for (const plan of netItem.plans) {
          pushRealPlan(plan, networkName || undefined, networkId, defaultTypeHint ? normalizePlanType(defaultTypeHint) : undefined);
        }
      }

      // Level 2C: netItem.data_types is an Array of { name, plans: [...] } objects
      if (Array.isArray(netItem.data_types)) {
        for (const dt of netItem.data_types) {
          if (dt && typeof dt === 'object' && Array.isArray(dt.plans)) {
            typesCount += 1;
            const rawDtName = String(dt.name ?? dt.type ?? dt.plan_type ?? '').trim();
            const typeName = normalizePlanType(rawDtName || defaultTypeHint);
            declaredTypesSeen.add(typeName);
            for (const plan of dt.plans) {
              pushRealPlan(plan, networkName || undefined, networkId, typeName, rawDtName || typeName);
            }
          }
        }
      }
    }
  } else {
    // ==================== FALLBACK RECURSIVE PARSER ====================
    const inspectContainer = (
      obj: any,
      netHint?: PlusOneNetwork,
      netIdHint?: number,
      typeHint?: PlusOnePlanType,
      depth = 0
    ) => {
      if (!obj || depth > 6) return;

      if (Array.isArray(obj)) {
        for (const item of obj) {
          if (!item || typeof item !== 'object') continue;
          if (isGroupContainerObject(item)) {
            const itemNet =
              normalizeNetwork(item.network ?? item.network_name ?? item.name ?? item.title) || netHint;
            const rawId = Number(item.id ?? item.network_id);
            const itemNetId =
              itemNet && Number.isFinite(rawId) && rawId >= 1 && rawId <= 10 ? rawId : netIdHint;
            const itemType =
              inferTypeHint(String(item.type ?? item.plan_type ?? item.name ?? '')) || typeHint;
            inspectContainer(item, itemNet, itemNetId, itemType, depth + 1);
          } else {
            pushRealPlan(item, netHint, netIdHint, typeHint);
          }
        }
        return;
      }

      if (typeof obj !== 'object') return;

      if (!isGroupContainerObject(obj)) {
        const hasPlanKey =
          obj.plan_id !== undefined ||
          obj.dataplan_id !== undefined ||
          obj.planId !== undefined ||
          obj.pId !== undefined ||
          obj.price !== undefined ||
          obj.plan_amount !== undefined ||
          obj.userprice !== undefined ||
          obj.api_price !== undefined;
        if (hasPlanKey) {
          pushRealPlan(obj, netHint, netIdHint, typeHint);
        }
      }

      for (const [key, val] of Object.entries(obj)) {
        if (!val || typeof val !== 'object') continue;
        const kLower = key.toLowerCase();
        let nextNet = netHint;
        if (kLower.includes('mtn')) nextNet = 'MTN';
        else if (kLower.includes('airtel')) nextNet = 'Airtel';
        else if (kLower.includes('glo')) nextNet = 'Glo';
        else if (kLower.includes('9mobile') || kLower.includes('etisalat')) nextNet = '9mobile';

        const nextType = inferTypeHint(kLower) || typeHint;
        if (Array.isArray(val) && inferTypeHint(kLower)) {
          typesCount += 1;
        }
        inspectContainer(val, nextNet, netIdHint, nextType, depth + 1);
      }
    };

    inspectContainer(payload, undefined, undefined, defaultTypeHint ? normalizePlanType(defaultTypeHint) : undefined);
  }

  const networksCount = networksSeen.size;
  const breakdown = buildDataTypesByNetwork(results);
  const allDiscoveredTypes = Array.from(
    new Set([...breakdown.discoveredDataTypes, ...Array.from(declaredTypesSeen)])
  );
  const effectiveTypesCount = Math.max(typesCount, allDiscoveredTypes.length);
  const foundTypesLine = `Found data_types: ${allDiscoveredTypes.length > 0 ? allDiscoveredTypes.join(', ') : 'None'}`;
  const summary = `Parsed ${networksCount} networks, ${effectiveTypesCount} types, ${results.length} real plans, Skipped ${skippedZeroCost} with ₦0 cost | ${foundTypesLine}`;
  console.log(`[PlusOneData] ${summary}`);

  return {
    plans: results,
    networksCount,
    typesCount: effectiveTypesCount,
    skippedZeroCost,
    discoveredDataTypes: allDiscoveredTypes,
    dataTypesByNetwork: breakdown.dataTypesByNetwork,
    autoFixedNames,
    summary,
  };
}

function extractPlansFromPlusOnePayload(payload: any): CachedPlusOnePlan[] {
  return extractPlansFromPlusOnePayloadWithStats(payload).plans;
}

function extractWalletBalanceFromPlusOnePayload(payload: any): {
  balance: number | null;
  username: string;
  accountName: string;
} {
  const userObj = payload?.user && typeof payload.user === 'object' ? payload.user : payload;
  const candidates = [
    userObj?.Account_Balance,
    userObj?.wallet_balance,
    userObj?.balance,
    userObj?.account_balance,
    payload?.Account_Balance,
    payload?.wallet_balance,
    payload?.balance,
    payload?.data?.balance,
    payload?.data?.wallet_balance,
    payload?.data?.Account_Balance,
  ];

  let balance: number | null = null;
  for (const c of candidates) {
    if (c === undefined || c === null || c === '') continue;
    const cleaned = typeof c === 'string' ? c.replace(/[₦,\s]/g, '') : c;
    const num = Number(cleaned);
    if (Number.isFinite(num)) {
      balance = roundNaira(num);
      break;
    }
  }

  const username = String(userObj?.username || userObj?.email || payload?.username || '').trim();
  const accountName = String(
    userObj?.FullName || userObj?.full_name || userObj?.name || username || 'PlusOneData'
  ).trim();

  return { balance, username, accountName };
}

function interpretPlusOnePurchaseOutcome(
  httpStatus: number,
  body: any
): { state: 'success' | 'pending' | 'failed'; providerRef: string; providerTxId: string; message: string } {
  const statusStr = String(
    body?.Status ??
      body?.status ??
      body?.data?.Status ??
      body?.data?.status ??
      body?.transaction_status ??
      ''
  )
    .trim()
    .toLowerCase();

  const providerTxId = String(body?.id ?? body?.data?.id ?? body?.transaction_id ?? '').trim();
  const providerRef = String(
    body?.ident ?? body?.reference ?? body?.ref ?? body?.data?.ident ?? providerTxId ?? ''
  ).trim();

  const apiMsg = extractPlusOneErrorMessage(body, '');

  if (httpStatus < 200 || httpStatus >= 300) {
    return {
      state: 'failed',
      providerRef,
      providerTxId,
      message: apiMsg || `Provider returned HTTP ${httpStatus}`,
    };
  }

  if (
    ['failed', 'fail', 'error', 'declined', 'rejected', 'reversed', 'cancelled', 'canceled'].includes(
      statusStr
    ) ||
    body?.success === false ||
    Boolean(body?.error && !statusStr)
  ) {
    return {
      state: 'failed',
      providerRef,
      providerTxId,
      message: apiMsg || 'Data delivery failed at provider.',
    };
  }

  if (['processing', 'pending', 'queued', 'initiated'].includes(statusStr)) {
    return {
      state: 'pending',
      providerRef,
      providerTxId,
      message: apiMsg || 'Data order is processing at provider.',
    };
  }

  if (
    ['successful', 'success', 'completed', 'delivered', 'ok'].includes(statusStr) ||
    body?.success === true ||
    (providerTxId && !body?.error)
  ) {
    return {
      state: 'success',
      providerRef,
      providerTxId,
      message: apiMsg || 'Data delivered successfully.',
    };
  }

  return {
    state: 'failed',
    providerRef,
    providerTxId,
    message: apiMsg || 'Unrecognized provider response.',
  };
}

function sortSyncedPlans(plans: SyncedLiveDataPlan[]): SyncedLiveDataPlan[] {
  const netRank: Record<string, number> = { MTN: 1, Airtel: 2, Glo: 3, '9mobile': 4 };
  const typeRank: Record<string, number> = {
    SME: 1,
    SME2: 2,
    Gifting: 3,
    Corporate: 4,
    Awoof: 5,
    CG: 6,
    'CG Lite': 7,
  };
  return [...plans].sort((a, b) => {
    const na = netRank[a.network] ?? 9;
    const nb = netRank[b.network] ?? 9;
    if (na !== nb) return na - nb;
    const ta = typeRank[a.type] ?? 9;
    const tb = typeRank[b.type] ?? 9;
    if (ta !== tb) return ta - tb;
    if (a.type !== b.type) return a.type.localeCompare(b.type);
    if (a.sizeMb !== b.sizeMb) return a.sizeMb - b.sizeMb;
    if (a.providerCost !== b.providerCost) return a.providerCost - b.providerCost;
    return String(a.providerPlanId).localeCompare(String(b.providerPlanId));
  });
}

export function registerPlusOneDataRoutes(app: Express, deps: PlusOneDataRouteDeps) {
  const pbBase = deps.pocketbaseUpstream.replace(/\/+$/, '');

  let detectedAuthScheme: 'Token' | 'Bearer' = 'Token';
  let cachedPlans: CachedPlusOnePlan[] = [];
  let plansCachedAt = 0;
  let liveSyncedPlansCache: SyncedLiveDataPlan[] | null = null;
  let livePlansCacheFetchedAt = 0;
  let adminSavedApiKeyCache: string | null | undefined = undefined; // undefined = not loaded yet
  let pbSecretCollectionEnsured = false;
  let isSyncInFlight = false;
  let lastSeenSuToken: string | null = null;
  let nextAutoSyncAtIso: string = new Date(Date.now() + AUTO_SYNC_INTERVAL_MS).toISOString();

  let lastBalanceSnapshot: {
    balance: number | null;
    username: string;
    accountName: string;
    fetchedAt: string;
    invalidKey?: boolean;
    error?: string;
  } | null = null;

  let configCache: PlusOneProviderConfig | null = null;
  const readDiskApiLogs = (): PlusOneApiLogEntry[] => {
    try {
      if (!fs.existsSync(LOCAL_API_LOGS_PATH)) return [];
      const raw = fs.readFileSync(LOCAL_API_LOGS_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, MAX_IN_MEMORY_LOGS) : [];
    } catch {
      return [];
    }
  };
  const writeDiskApiLogs = (list: PlusOneApiLogEntry[]) => {
    try {
      fs.writeFileSync(LOCAL_API_LOGS_PATH, JSON.stringify(list.slice(0, MAX_IN_MEMORY_LOGS)), {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch {
      // non-fatal
    }
  };
  const apiLogs: PlusOneApiLogEntry[] = readDiskApiLogs();

  const readDiskPlanHealth = (): {
    strict24hOnly: boolean;
    records: Record<string, PlanHealthRecord>;
  } => {
    try {
      if (!fs.existsSync(LOCAL_PLAN_HEALTH_PATH)) return { strict24hOnly: false, records: {} };
      const parsed = JSON.parse(fs.readFileSync(LOCAL_PLAN_HEALTH_PATH, 'utf8'));
      return {
        strict24hOnly: Boolean(parsed?.strict24hOnly),
        records:
          parsed?.records && typeof parsed.records === 'object'
            ? (parsed.records as Record<string, PlanHealthRecord>)
            : {},
      };
    } catch {
      return { strict24hOnly: false, records: {} };
    }
  };
  let planHealthState = readDiskPlanHealth();
  const persistDiskPlanHealth = () => {
    try {
      fs.writeFileSync(LOCAL_PLAN_HEALTH_PATH, JSON.stringify(planHealthState), {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch {
      // non-fatal
    }
  };
  const getPlanHealthKey = (plan: { pbRecordId?: string; id?: string; providerPlanId?: string }) =>
    String(plan.providerPlanId || plan.pbRecordId || plan.id || '').trim();
  const getPlanHealthEntry = (plan: {
    pbRecordId?: string;
    id?: string;
    providerPlanId?: string;
  }): PlanHealthRecord | null => {
    const keys = [
      String(plan.providerPlanId || '').trim(),
      String(plan.pbRecordId || '').trim(),
      String(plan.id || '').trim(),
    ].filter(Boolean);
    for (const k of keys) {
      if (planHealthState.records[k]) return planHealthState.records[k];
    }
    return null;
  };
  const recordPlanHealthOutcome = (params: {
    pbRecordId?: string;
    id?: string;
    providerPlanId?: string;
    ok: boolean;
    errorMessage?: string;
    pbHeaders?: Record<string, string>;
    suToken?: string | null;
  }): { autoDisabledNow: boolean; streak: number } => {
    const planKey = getPlanHealthKey(params);
    if (!planKey) return { autoDisabledNow: false, streak: 0 };
    const nowIso = new Date().toISOString();
    const prev: PlanHealthRecord = planHealthState.records[planKey] || {
      planKey,
      providerPlanId: String(params.providerPlanId || ''),
      pbRecordId: params.pbRecordId || params.id,
      consecutiveInvalidFailures: 0,
      lastError: '',
      lastFailedAt: null,
      lastSuccessAt: null,
      autoDisabled: false,
      autoDisabledReason: '',
    };
    let autoDisabledNow = false;
    if (params.ok) {
      planHealthState.records[planKey] = {
        ...prev,
        pbRecordId: params.pbRecordId || params.id || prev.pbRecordId,
        providerPlanId: String(params.providerPlanId || prev.providerPlanId || ''),
        consecutiveInvalidFailures: 0,
        lastError: '',
        lastSuccessAt: nowIso,
        autoDisabled: false,
        autoDisabledReason: '',
      };
    } else {
      const errMsg = String(params.errorMessage || '').trim();
      const isInvalid = isInvalidPlanProviderMessage(errMsg);
      const nextStreak = isInvalid
        ? (prev.consecutiveInvalidFailures || 0) + 1
        : prev.consecutiveInvalidFailures || 0;
      const shouldDisable = isInvalid && nextStreak >= INVALID_PLAN_DISABLE_STREAK;
      if (shouldDisable && !prev.autoDisabled) {
        autoDisabledNow = true;
      }
      planHealthState.records[planKey] = {
        ...prev,
        pbRecordId: params.pbRecordId || params.id || prev.pbRecordId,
        providerPlanId: String(params.providerPlanId || prev.providerPlanId || ''),
        consecutiveInvalidFailures: nextStreak,
        lastError: errMsg.slice(0, 300),
        lastFailedAt: nowIso,
        autoDisabled: prev.autoDisabled || shouldDisable,
        autoDisabledReason:
          prev.autoDisabled || shouldDisable ? 'Disabled - Invalid ID' : prev.autoDisabledReason,
      };
      if (shouldDisable) {
        const targetRecordId = params.pbRecordId || params.id;
        if (targetRecordId && params.pbHeaders) {
          fetch(`${pbBase}/api/collections/data_plans/records/${encodeURIComponent(targetRecordId)}`, {
            method: 'PATCH',
            headers: params.pbHeaders,
            body: JSON.stringify({ is_active: false, updated_at: nowIso }),
          }).catch(() => undefined);
          liveSyncedPlansCache = null;
          livePlansCacheFetchedAt = 0;
        }
      }
    }
    persistDiskPlanHealth();
    if (params.suToken) {
      void writePbSetting(PLUSONE_PLAN_HEALTH_KEY, planHealthState, params.suToken, 'System').catch(
        () => undefined
      );
    }
    return {
      autoDisabledNow,
      streak: planHealthState.records[planKey].consecutiveInvalidFailures,
    };
  };

  let pbApiLogsCollectionReady = false;
  let lastLowBalanceAlert: {
    timestamp: string;
    available: number;
    required: number;
    planLabel: string;
    message: string;
  } | null = null;
  let lastStalePlanAlert: {
    timestamp: string;
    planId: string;
    planLabel: string;
    message: string;
  } | null = null;

  const readDiskLastSyncIds = (): { syncedAt: string | null; ids: string[] } => {
    try {
      if (!fs.existsSync(LOCAL_LAST_SYNC_IDS_PATH)) return { syncedAt: null, ids: [] };
      const parsed = JSON.parse(fs.readFileSync(LOCAL_LAST_SYNC_IDS_PATH, 'utf8'));
      const ids = Array.isArray(parsed?.ids)
        ? parsed.ids.map((x: any) => String(x).trim()).filter(Boolean)
        : [];
      return { syncedAt: parsed?.syncedAt || null, ids };
    } catch {
      return { syncedAt: null, ids: [] };
    }
  };
  const diskSyncIdsData = readDiskLastSyncIds();
  let lastSyncIds = new Set<string>(diskSyncIdsData.ids);
  let lastSyncIdsTimestamp: string | null = diskSyncIdsData.syncedAt;
  const persistLastSyncIds = (ids: string[], syncedAt: string) => {
    const clean = Array.from(new Set(ids.map((x) => String(x).trim()).filter(Boolean)));
    lastSyncIds = new Set(clean);
    lastSyncIdsTimestamp = syncedAt;
    try {
      fs.writeFileSync(
        LOCAL_LAST_SYNC_IDS_PATH,
        JSON.stringify({ syncedAt, count: clean.length, ids: clean }),
        { encoding: 'utf8', mode: 0o600 }
      );
    } catch {
      // non-fatal
    }
  };
  const inFlightReferences = new Set<string>();
  const referenceMetaCache = new Map<string, { providerTxId?: string; userId: string }>();

  function rememberSuToken(token: string | null | undefined) {
    const clean = String(token || '').trim();
    if (clean.length > 20) {
      lastSeenSuToken = clean;
    }
  }

  function readLocalPlansBackup(): SyncedLiveDataPlan[] {
    try {
      if (!fs.existsSync(LOCAL_PLANS_BACKUP_PATH)) return [];
      const raw = fs.readFileSync(LOCAL_PLANS_BACKUP_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed?.plans) ? parsed.plans : Array.isArray(parsed) ? parsed : [];
      return sortSyncedPlans(list.filter((p: any) => p && Number(p.providerCost) > 0));
    } catch {
      return [];
    }
  }

  function writeLocalPlansBackup(plans: SyncedLiveDataPlan[]) {
    try {
      const valid = sortSyncedPlans(plans.filter((p) => p && Number(p.providerCost) > 0));
      if (valid.length === 0) return;
      fs.writeFileSync(
        LOCAL_PLANS_BACKUP_PATH,
        JSON.stringify({ updatedAt: new Date().toISOString(), plans: valid }),
        'utf8'
      );
    } catch {
      // non-fatal disk backup error
    }
  }

  let customNamesCache: Record<string, CustomPlanNameRecord> | null = null;

  function readLocalCustomNamesBackup(): Record<string, CustomPlanNameRecord> {
    try {
      if (!fs.existsSync(LOCAL_CUSTOM_NAMES_PATH)) return {};
      const raw = fs.readFileSync(LOCAL_CUSTOM_NAMES_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeLocalCustomNamesBackup(map: Record<string, CustomPlanNameRecord>) {
    try {
      fs.writeFileSync(LOCAL_CUSTOM_NAMES_PATH, JSON.stringify(map), 'utf8');
    } catch {
      // non-fatal disk backup error
    }
  }

  async function loadCustomPlanNamesMap(
    suToken: string | null
  ): Promise<Record<string, CustomPlanNameRecord>> {
    if (customNamesCache) return customNamesCache;
    const localMap = readLocalCustomNamesBackup();
    const stored = await readPbSetting(PLUSONE_CUSTOM_NAMES_KEY, suToken || lastSeenSuToken);
    const pbMap =
      stored?.value && typeof stored.value === 'object'
        ? (stored.value as Record<string, CustomPlanNameRecord>)
        : {};
    customNamesCache = { ...localMap, ...pbMap };
    return customNamesCache;
  }

  async function saveCustomPlanNameEntry(
    params: {
      recordId: string;
      network?: string;
      providerPlanId?: string;
      displayName: string;
      providerOriginalName?: string;
      isCustomName: boolean;
    },
    suToken: string | null,
    updatedBy = 'Admin'
  ): Promise<void> {
    const map = await loadCustomPlanNamesMap(suToken);
    const next = { ...map };
    const entry: CustomPlanNameRecord = {
      displayName: params.displayName,
      providerOriginalName: params.providerOriginalName,
      isCustomName: params.isCustomName,
      updatedAt: new Date().toISOString(),
    };
    const keys: string[] = [];
    if (params.recordId) keys.push(`id:${params.recordId}`);
    if (params.network && params.providerPlanId) {
      keys.push(`pid:${params.network.toLowerCase()}|${params.providerPlanId}`);
    }
    for (const k of keys) {
      if (params.isCustomName) {
        next[k] = entry;
      } else {
        delete next[k];
      }
    }
    customNamesCache = next;
    writeLocalCustomNamesBackup(next);
    await writePbSetting(PLUSONE_CUSTOM_NAMES_KEY, next, suToken || lastSeenSuToken, updatedBy);
  }

  function lookupCustomPlanName(
    map: Record<string, CustomPlanNameRecord>,
    recordId?: string,
    network?: string,
    providerPlanId?: string
  ): CustomPlanNameRecord | null {
    if (recordId && map[`id:${recordId}`]?.isCustomName) {
      return map[`id:${recordId}`];
    }
    if (network && providerPlanId) {
      const k = `pid:${network.toLowerCase()}|${providerPlanId}`;
      if (map[k]?.isCustomName) return map[k];
    }
    return null;
  }

  function pbRowToSyncedPlan(
    row: any,
    customNamesMap: Record<string, CustomPlanNameRecord> = {}
  ): SyncedLiveDataPlan | null {
    const network = normalizeNetwork(row?.network);
    const providerCost = roundNaira(Number(row?.provider_cost ?? row?.providerCost ?? 0));
    if (!network || providerCost <= 0) return null;
    const rawSize = String(row?.size || '').trim();
    const dbDisplayName = String(row?.display_name ?? row?.displayName ?? '').trim();
    if (!rawSize && !dbDisplayName) return null;
    const id = String(row?.id || '').trim();
    if (!id) return null;
    const providerPlanId = String(row?.provider_plan_id ?? row?.providerPlanId ?? '').trim();
    const customFallback = lookupCustomPlanName(customNamesMap, id, network, providerPlanId);
    const isCustomName = Boolean(
      row?.is_custom_name === true ||
        row?.isCustomName === true ||
        customFallback?.isCustomName === true
    );
    const displayName =
      (isCustomName && customFallback?.displayName) ||
      dbDisplayName ||
      rawSize;
    const providerOriginalName =
      String(row?.provider_original_name ?? row?.providerOriginalName ?? '').trim() ||
      customFallback?.providerOriginalName ||
      rawSize ||
      displayName;
    const size = displayName;
    const sizeMbRaw = Number(row?.size_mb ?? row?.sizeMb ?? 0);
    const sizeMb =
      Number.isFinite(sizeMbRaw) && sizeMbRaw > 0
        ? sizeMbRaw
        : parseSizeToMb(displayName) || parseSizeToMb(rawSize);
    const type = normalizePlanType(row?.type || row?.data_type || 'SME');
    const subtype = String(row?.subtype || type).trim() || type;
    const validity = formatValidityValue(row?.validity || '30 Days');
    const sellingPriceRaw = roundNaira(Number(row?.selling_price ?? row?.sellingPrice ?? 0));
    const sellingPrice = sellingPriceRaw > 0 ? sellingPriceRaw : providerCost;
    const providerNetworkIdRaw = Number(row?.provider_network_id ?? row?.providerNetworkId ?? 0);
    const providerNetworkId =
      Number.isFinite(providerNetworkIdRaw) && providerNetworkIdRaw > 0
        ? providerNetworkIdRaw
        : NETWORK_TO_ID[network];
    return {
      id,
      pbRecordId: id,
      providerPlanId,
      providerNetworkId,
      network,
      type,
      subtype,
      size,
      displayName,
      providerOriginalName,
      isCustomName,
      sizeMb,
      validity,
      providerCost,
      sellingPrice,
      isActive: row?.is_active !== false && row?.isActive !== false,
      updatedAt: String(row?.updated_at || row?.updated || row?.created_at || row?.created || new Date().toISOString()),
    };
  }

  async function ensureDataPlansCollectionSchema(
    suToken: string | null,
    extraTypes: string[] = []
  ): Promise<boolean> {
    const tok = suToken || lastSeenSuToken;
    if (!tok) return false;
    try {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${tok}`,
      };
      const colRes = await fetch(`${pbBase}/api/collections/data_plans`, {
        method: 'GET',
        headers,
      });
      if (!colRes.ok) return false;
      const col = (await colRes.json()) as any;
      const fields: any[] = Array.isArray(col?.fields)
        ? col.fields
        : Array.isArray(col?.schema)
        ? col.schema
        : [];
      const keyName = Array.isArray(col?.fields) ? 'fields' : 'schema';
      if (fields.length === 0) return false;

      let changed = false;
      const updatedFields = fields.map((f: any) => {
        if (f?.name === 'type' && f?.type === 'select') {
          const existingVals: string[] = Array.isArray(f.values)
            ? f.values
            : Array.isArray(f.options?.values)
            ? f.options.values
            : [];
          const mergedSet = new Set<string>([
            ...existingVals,
            'SME',
            'SME2',
            'Gifting',
            'Corporate',
            'Awoof',
            'CG',
            'CG Lite',
            'Data Coupon',
            'Data Share',
            'Social',
            ...extraTypes.map((t) => String(t || '').trim()).filter(Boolean),
          ]);
          const merged = Array.from(mergedSet);
          if (merged.length !== existingVals.length) {
            changed = true;
            if (Array.isArray(f.values)) {
              return { ...f, values: merged };
            }
            return { ...f, options: { ...(f.options || {}), values: merged } };
          }
        }
        return f;
      });

      const hasField = (name: string) => updatedFields.some((f: any) => f?.name === name);
      if (!hasField('provider_plan_id')) {
        updatedFields.push({ name: 'provider_plan_id', type: 'text', required: false });
        changed = true;
      }
      if (!hasField('provider_network_id')) {
        updatedFields.push({ name: 'provider_network_id', type: 'number', required: false });
        changed = true;
      }
      if (!hasField('subtype')) {
        updatedFields.push({ name: 'subtype', type: 'text', required: false });
        changed = true;
      }
      if (!hasField('display_name')) {
        updatedFields.push({ name: 'display_name', type: 'text', required: false });
        changed = true;
      }
      if (!hasField('provider_original_name')) {
        updatedFields.push({ name: 'provider_original_name', type: 'text', required: false });
        changed = true;
      }
      if (!hasField('is_custom_name')) {
        updatedFields.push({ name: 'is_custom_name', type: 'bool', required: false });
        changed = true;
      }
      if (!hasField('provider')) {
        updatedFields.push({ name: 'provider', type: 'text', required: false });
        changed = true;
      }

      if (!changed) return true;

      const patchRes = await fetch(`${pbBase}/api/collections/data_plans`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ [keyName]: updatedFields }),
      });
      return patchRes.ok;
    } catch {
      return false;
    }
  }

  // ==================== PRIVATE ENCRYPTED SECRET VAULT ====================

  async function ensurePbSecretCollection(suToken: string | null): Promise<boolean> {
    if (!suToken) return false;
    if (pbSecretCollectionEnsured) return true;
    try {
      const checkRes = await fetch(
        `${pbBase}/api/collections/${encodeURIComponent(PLUSONE_SECRET_COLLECTION)}`,
        {
          method: 'GET',
          headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
        }
      );
      if (checkRes.ok) {
        pbSecretCollectionEnsured = true;
        return true;
      }
      if (checkRes.status === 404) {
        const createRes = await fetch(`${pbBase}/api/collections`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify({
            name: PLUSONE_SECRET_COLLECTION,
            type: 'base',
            // STRICT SUPERUSER-ONLY: zero public or normal-user read/write access
            listRule: null,
            viewRule: null,
            createRule: null,
            updateRule: null,
            deleteRule: null,
            fields: [
              { name: 'secretKey', type: 'text', required: true },
              { name: 'cipherText', type: 'text', required: true },
              { name: 'maskedHint', type: 'text', required: false },
              { name: 'updatedBy', type: 'text', required: false },
            ],
          }),
        });
        if (createRes.ok) {
          pbSecretCollectionEnsured = true;
          return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  }

  async function readPbEncryptedSecret(suToken: string | null): Promise<string | null> {
    if (!suToken) return null;
    try {
      const ready = await ensurePbSecretCollection(suToken);
      if (!ready) return null;
      const filter = encodeURIComponent(`secretKey="${PLUSONE_SECRET_KEY_NAME}"`);
      const res = await fetch(
        `${pbBase}/api/collections/${encodeURIComponent(PLUSONE_SECRET_COLLECTION)}/records?perPage=1&filter=${filter}`,
        {
          method: 'GET',
          headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
        }
      );
      if (!res.ok) return null;
      const data = (await res.json()) as any;
      const rec = Array.isArray(data?.items) ? data.items[0] : null;
      if (!rec?.cipherText) return null;
      return decryptSecret(String(rec.cipherText));
    } catch {
      return null;
    }
  }

  async function writePbEncryptedSecret(
    apiKey: string | null,
    updatedBy: string,
    suToken: string | null
  ): Promise<boolean> {
    if (!suToken) return false;
    try {
      const ready = await ensurePbSecretCollection(suToken);
      if (!ready) return false;
      const filter = encodeURIComponent(`secretKey="${PLUSONE_SECRET_KEY_NAME}"`);
      const listRes = await fetch(
        `${pbBase}/api/collections/${encodeURIComponent(PLUSONE_SECRET_COLLECTION)}/records?perPage=5&filter=${filter}`,
        {
          method: 'GET',
          headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
        }
      );
      const listData = listRes.ok ? ((await listRes.json()) as any) : null;
      const existing = Array.isArray(listData?.items) ? listData.items[0] : null;

      if (!apiKey) {
        if (existing?.id) {
          await fetch(
            `${pbBase}/api/collections/${encodeURIComponent(PLUSONE_SECRET_COLLECTION)}/records/${encodeURIComponent(existing.id)}`,
            {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${suToken}` },
            }
          );
        }
        return true;
      }

      const payload = {
        secretKey: PLUSONE_SECRET_KEY_NAME,
        cipherText: encryptSecret(apiKey),
        maskedHint: maskApiKeyLast4(apiKey),
        updatedBy,
      };
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken}`,
      };
      if (existing?.id) {
        const res = await fetch(
          `${pbBase}/api/collections/${encodeURIComponent(PLUSONE_SECRET_COLLECTION)}/records/${encodeURIComponent(existing.id)}`,
          { method: 'PATCH', headers, body: JSON.stringify(payload) }
        );
        return res.ok;
      }
      const res = await fetch(
        `${pbBase}/api/collections/${encodeURIComponent(PLUSONE_SECRET_COLLECTION)}/records`,
        { method: 'POST', headers, body: JSON.stringify(payload) }
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  async function resolvePlusOneApiKey(
    suToken: string | null
  ): Promise<{ key: string; source: 'admin_vault' | 'env' | 'none'; masked: string }> {
    // 1. Check in-memory / encrypted vault first (Admin-saved key)
    if (adminSavedApiKeyCache === undefined) {
      const fromLocal = readLocalEncryptedVault();
      if (fromLocal) {
        adminSavedApiKeyCache = fromLocal;
      } else if (suToken) {
        const fromPb = await readPbEncryptedSecret(suToken);
        adminSavedApiKeyCache = fromPb || null;
      }
    } else if (adminSavedApiKeyCache === null && suToken) {
      const fromPb = await readPbEncryptedSecret(suToken);
      if (fromPb) adminSavedApiKeyCache = fromPb;
    }

    if (adminSavedApiKeyCache) {
      return {
        key: adminSavedApiKeyCache,
        source: 'admin_vault',
        masked: maskApiKeyLast4(adminSavedApiKeyCache),
      };
    }

    // 2. Fallback to Backend Environment Variable PLUSONE_API_KEY
    const envKey = String(process.env.PLUSONE_API_KEY || '').trim();
    if (envKey) {
      return {
        key: envKey,
        source: 'env',
        masked: maskApiKeyLast4(envKey),
      };
    }

    return { key: '', source: 'none', masked: '' };
  }

  // ==================== POCKETBASE SETTINGS HELPERS (correct schema: settingKey / settingsJson / updatedBy) ====================

  async function readPbSetting(
    settingKey: string,
    suToken: string | null
  ): Promise<{ id: string; value: any } | null> {
    try {
      const filter = encodeURIComponent(`settingKey="${escapePbFilterLiteral(settingKey)}"`);
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;
      const res = await fetch(
        `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
        { method: 'GET', headers }
      );
      if (!res.ok) return null;
      const data = (await res.json()) as any;
      const rec = Array.isArray(data?.items) ? data.items[0] : null;
      if (!rec?.id) return null;
      const rawJson = rec.settingsJson ?? rec.value;
      let val = rawJson;
      if (typeof val === 'string' && val.trim()) {
        try {
          val = JSON.parse(val);
        } catch {
          // keep string
        }
      }
      return { id: String(rec.id), value: val };
    } catch {
      return null;
    }
  }

  async function writePbSetting(
    settingKey: string,
    value: any,
    suToken: string | null,
    updatedBy = 'System'
  ): Promise<boolean> {
    if (!suToken) return false;
    try {
      const existing = await readPbSetting(settingKey, suToken);
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken}`,
      };
      const body = JSON.stringify({
        settingKey,
        settingsJson: JSON.stringify(value),
        updatedBy,
      });
      if (existing?.id) {
        const res = await fetch(
          `${pbBase}/api/collections/easybuy_settings/records/${encodeURIComponent(existing.id)}`,
          { method: 'PATCH', headers, body }
        );
        return res.ok;
      }
      const res = await fetch(`${pbBase}/api/collections/easybuy_settings/records`, {
        method: 'POST',
        headers,
        body,
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function loadProviderConfig(suToken: string | null): Promise<PlusOneProviderConfig> {
    if (configCache) return configCache;
    const defaultCfg: PlusOneProviderConfig = {
      activeProvider: 'plusonedata',
      backupProvider: 'manual',
      markupMode: 'percent',
      markupPercent: 20,
      markupFixed: 50,
      liveSynced: false,
      lastSyncedAt: null,
      lastSyncedCount: 0,
      lastSyncError: null,
      lastSyncStatus: undefined,
      updatedAt: new Date().toISOString(),
      updatedBy: 'System',
      planMappings: {},
    };
    const stored = await readPbSetting(PLUSONE_CONFIG_KEY, suToken || lastSeenSuToken);
    if (stored?.value && typeof stored.value === 'object') {
      const v = stored.value as any;
      configCache = {
        activeProvider: v.activeProvider === 'manual' ? 'manual' : 'plusonedata',
        backupProvider: 'manual',
        markupMode: v.markupMode === 'fixed' ? 'fixed' : 'percent',
        markupPercent: Number.isFinite(Number(v.markupPercent)) ? Math.max(0, Number(v.markupPercent)) : 20,
        markupFixed: Number.isFinite(Number(v.markupFixed)) ? Math.max(0, Number(v.markupFixed)) : 50,
        liveSynced: Boolean(v.liveSynced),
        lastSyncedAt: typeof v.lastSyncedAt === 'string' ? v.lastSyncedAt : null,
        lastSyncedCount: Number.isFinite(Number(v.lastSyncedCount)) ? Number(v.lastSyncedCount) : 0,
        lastSyncError: typeof v.lastSyncError === 'string' ? v.lastSyncError : null,
        lastSyncStatus:
          v.lastSyncStatus === 'success' || v.lastSyncStatus === 'failed' || v.lastSyncStatus === 'aborted'
            ? v.lastSyncStatus
            : undefined,
        discoveredDataTypes: Array.isArray(v.discoveredDataTypes) ? v.discoveredDataTypes : undefined,
        dataTypesByNetwork:
          v.dataTypesByNetwork && typeof v.dataTypesByNetwork === 'object'
            ? v.dataTypesByNetwork
            : undefined,
        sme2Found: typeof v.sme2Found === 'boolean' ? v.sme2Found : undefined,
        updatedAt: String(v.updatedAt || defaultCfg.updatedAt),
        updatedBy: String(v.updatedBy || 'Admin'),
        planMappings:
          v.planMappings && typeof v.planMappings === 'object' ? { ...v.planMappings } : {},
      };
      return configCache;
    }
    configCache = defaultCfg;
    return configCache;
  }

  async function saveProviderConfig(
    next: PlusOneProviderConfig,
    suToken: string | null
  ): Promise<PlusOneProviderConfig> {
    configCache = next;
    // Keep persisted settingsJson compact (< 5000 chars) so PocketBase never rejects it;
    // per-plan data lives directly in the `data_plans` collection (Single Source of Truth).
    const compactToPersist = {
      activeProvider: next.activeProvider,
      backupProvider: next.backupProvider,
      markupMode: next.markupMode,
      markupPercent: next.markupPercent,
      markupFixed: next.markupFixed,
      liveSynced: next.liveSynced,
      lastSyncedAt: next.lastSyncedAt,
      lastSyncedCount: next.lastSyncedCount,
      lastSyncError: next.lastSyncError ? String(next.lastSyncError).slice(0, 400) : null,
      lastSyncStatus: next.lastSyncStatus || undefined,
      discoveredDataTypes: Array.isArray(next.discoveredDataTypes)
        ? next.discoveredDataTypes.slice(0, 25)
        : undefined,
      dataTypesByNetwork: next.dataTypesByNetwork || undefined,
      sme2Found: next.sme2Found,
      updatedAt: next.updatedAt,
      updatedBy: next.updatedBy,
    };
    await writePbSetting(PLUSONE_CONFIG_KEY, compactToPersist, suToken || lastSeenSuToken, next.updatedBy);
    return next;
  }

  /**
   * SINGLE SOURCE OF TRUTH: Reads directly from PocketBase `data_plans` table
   * (with short 30s memory TTL + local disk backup fallback if DB is temporarily unreachable).
   * NEVER calls PlusOneData live API and NEVER poisons cache with [] on transient failure.
   */
  async function loadLiveSyncedPlans(
    suToken: string | null,
    forceRefreshFromDb = false
  ): Promise<SyncedLiveDataPlan[]> {
    const now = Date.now();
    if (
      !forceRefreshFromDb &&
      liveSyncedPlansCache !== null &&
      liveSyncedPlansCache.length > 0 &&
      now - livePlansCacheFetchedAt < PLANS_DB_CACHE_TTL_MS
    ) {
      return liveSyncedPlansCache;
    }

    const pbResult = await fetchAllPbDataPlansWithStatus(suToken || lastSeenSuToken);
    if (pbResult.ok) {
      const customNamesMap = await loadCustomPlanNamesMap(suToken || lastSeenSuToken);
      const parsed: SyncedLiveDataPlan[] = [];
      for (const row of pbResult.rows) {
        // Strictly separate providers: PlusOneData never loads or overwrites Maskawa rows
        const rowProvider = String(row?.provider || '').trim().toLowerCase();
        if (rowProvider === 'maskawa') continue;
        const mapped = pbRowToSyncedPlan(row, customNamesMap);
        if (mapped) parsed.push(mapped);
      }
      const sorted = sortSyncedPlans(parsed);
      liveSyncedPlansCache = sorted;
      livePlansCacheFetchedAt = now;
      if (sorted.length > 0) {
        writeLocalPlansBackup(sorted);
      }
      return sorted;
    }

    // DB transiently unreachable -> serve previous memory cache or local disk backup
    if (liveSyncedPlansCache && liveSyncedPlansCache.length > 0) {
      return liveSyncedPlansCache;
    }
    const diskBackup = readLocalPlansBackup();
    if (diskBackup.length > 0) {
      liveSyncedPlansCache = diskBackup;
      livePlansCacheFetchedAt = now - PLANS_DB_CACHE_TTL_MS + 5000; // re-check DB in 5s
      return diskBackup;
    }
    return [];
  }

  async function ensurePbApiLogsCollection(suToken: string | null): Promise<boolean> {
    if (pbApiLogsCollectionReady) return true;
    const tok = suToken || lastSeenSuToken;
    if (!tok) return false;
    try {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${tok}`,
      };
      const probe = await fetch(`${pbBase}/api/collections/api_logs/records?perPage=1`, {
        method: 'GET',
        headers,
      });
      if (probe.ok) {
        pbApiLogsCollectionReady = true;
        return true;
      }
      if (probe.status !== 404) return false;
      const createRes = await fetch(`${pbBase}/api/collections`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'api_logs',
          type: 'base',
          listRule: null,
          viewRule: null,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            { name: 'action', type: 'text', required: false },
            { name: 'method', type: 'text', required: false },
            { name: 'endpoint', type: 'text', required: false },
            { name: 'full_url', type: 'text', required: false },
            { name: 'reference', type: 'text', required: false },
            { name: 'user_id', type: 'text', required: false },
            { name: 'user_name', type: 'text', required: false },
            { name: 'phone_raw', type: 'text', required: false },
            { name: 'phone_sent', type: 'text', required: false },
            { name: 'plan_name', type: 'text', required: false },
            { name: 'plan_id_sent', type: 'text', required: false },
            { name: 'variation_id_sent', type: 'text', required: false },
            { name: 'network_sent', type: 'text', required: false },
            { name: 'data_type_sent', type: 'text', required: false },
            { name: 'amount_sent', type: 'number', required: false },
            { name: 'request_json', type: 'text', required: false },
            { name: 'response_status', type: 'number', required: false },
            { name: 'response_json', type: 'text', required: false },
            { name: 'raw_response', type: 'text', required: false },
            { name: 'duration_ms', type: 'number', required: false },
            { name: 'ok', type: 'bool', required: false },
            { name: 'error', type: 'text', required: false },
            { name: 'created_at', type: 'text', required: false },
          ],
        }),
      });
      if (createRes.ok) {
        pbApiLogsCollectionReady = true;
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  async function recordPlusOneLog(
    entry: Omit<PlusOneApiLogEntry, 'id' | 'timestamp'>,
    suToken: string | null
  ) {
    const tok = suToken || lastSeenSuToken;
    const resolved = await resolvePlusOneApiKey(tok);
    const fullEntry: PlusOneApiLogEntry = {
      id: `p1_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      action: entry.action,
      method: entry.method,
      endpoint: entry.endpoint,
      fullUrl: entry.fullUrl,
      reference: entry.reference,
      userId: entry.userId,
      userName: entry.userName,
      phoneRaw: entry.phoneRaw,
      phoneSent: entry.phoneSent,
      planName: entry.planName,
      planIdSent: entry.planIdSent,
      variationIdSent: entry.variationIdSent,
      networkSent: entry.networkSent,
      dataTypeSent: entry.dataTypeSent,
      amountSent: entry.amountSent,
      providerCost: entry.providerCost,
      request: entry.request ? sanitizeForLog(entry.request, resolved.key) : null,
      responseStatus: entry.responseStatus,
      response: sanitizeForLog(entry.response, resolved.key),
      rawResponse: entry.rawResponse ? redactRawText(entry.rawResponse, resolved.key, 4000) : undefined,
      durationMs: entry.durationMs,
      ok: entry.ok,
      plansCount: entry.plansCount,
      error: entry.error ? sanitizeForLog(entry.error, resolved.key) : undefined,
    };

    apiLogs.unshift(fullEntry);
    if (apiLogs.length > MAX_IN_MEMORY_LOGS) {
      apiLogs.length = MAX_IN_MEMORY_LOGS;
    }
    writeDiskApiLogs(apiLogs);

    console.log(
      `[PlusOneData] ${fullEntry.timestamp} | ${fullEntry.action} | ${fullEntry.method} ${fullEntry.fullUrl || fullEntry.endpoint} | ref=${fullEntry.reference} | status=${fullEntry.responseStatus ?? 'ERR'} | ${fullEntry.durationMs}ms | ok=${fullEntry.ok}${
        fullEntry.plansCount !== undefined ? ` | plans=${fullEntry.plansCount}` : ''
      }${fullEntry.error ? ` | err="${fullEntry.error}"` : ''}`
    );
    if (
      fullEntry.action === 'buy_data' ||
      fullEntry.action === 'test_buy' ||
      fullEntry.action === 'buy_airtime' ||
      fullEntry.action === 'buy_electricity' ||
      fullEntry.action === 'buy_cable' ||
      fullEntry.action === 'buy_exam_pin' ||
      !fullEntry.ok
    ) {
      console.log(`[PlusOneData][REQ] ref=${fullEntry.reference}`, JSON.stringify(fullEntry.request));
      console.log(
        `[PlusOneData][RES] ref=${fullEntry.reference}`,
        fullEntry.rawResponse || JSON.stringify(fullEntry.response)
      );
    }

    if (tok) {
      // 1. Append to dedicated PocketBase `api_logs` collection (never wiped on restart!)
      void (async () => {
        try {
          const ready = await ensurePbApiLogsCollection(tok);
          if (ready) {
            await fetch(`${pbBase}/api/collections/api_logs/records`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                Authorization: `Bearer ${tok}`,
              },
              body: JSON.stringify({
                action: fullEntry.action,
                method: fullEntry.method,
                endpoint: fullEntry.endpoint,
                full_url: fullEntry.fullUrl || '',
                reference: fullEntry.reference,
                user_id: fullEntry.userId || '',
                user_name: fullEntry.userName || '',
                phone_raw: fullEntry.phoneRaw || '',
                phone_sent: fullEntry.phoneSent || '',
                plan_name: fullEntry.planName || '',
                plan_id_sent: fullEntry.planIdSent || '',
                variation_id_sent: fullEntry.variationIdSent || '',
                network_sent: fullEntry.networkSent || '',
                data_type_sent: fullEntry.dataTypeSent || '',
                amount_sent: Number(fullEntry.amountSent || 0),
                request_json: JSON.stringify(fullEntry.request ?? null).slice(0, 4000),
                response_status: fullEntry.responseStatus ?? 0,
                response_json: JSON.stringify(fullEntry.response ?? null).slice(0, 4000),
                raw_response: (fullEntry.rawResponse || '').slice(0, 4000),
                duration_ms: fullEntry.durationMs,
                ok: fullEntry.ok,
                error: (fullEntry.error || '').slice(0, 500),
                created_at: fullEntry.timestamp,
              }),
            }).catch(() => undefined);
          }
        } catch {
          // non-fatal
        }
      })();

      // 2. Also merge into `easybuy_settings` log snapshot without wiping prior entries after server restart
      void (async () => {
        try {
          const existing = await readPbSetting(PLUSONE_LOGS_KEY, tok);
          const prevList = Array.isArray(existing?.value)
            ? (existing.value as PlusOneApiLogEntry[])
            : [];
          const seenIds = new Set<string>();
          const merged: PlusOneApiLogEntry[] = [];
          for (const item of [fullEntry, ...apiLogs, ...prevList]) {
            if (!item?.id || seenIds.has(item.id)) continue;
            seenIds.add(item.id);
            merged.push(item);
            if (merged.length >= 60) break;
          }
          await writePbSetting(PLUSONE_LOGS_KEY, merged, tok, 'System');
        } catch {
          // non-fatal
        }
      })();
    }
  }

  // ==================== PLUSONEDATA HTTP CLIENT ====================

  async function callPlusOneApi(params: {
    action: PlusOneApiLogEntry['action'];
    method: 'GET' | 'POST';
    path: string;
    reference: string;
    body?: Record<string, any>;
    suToken: string | null;
    allowSchemeRetry?: boolean;
    overrideApiKey?: string;
    skipLog?: boolean;
    logMeta?: Partial<
      Pick<
        PlusOneApiLogEntry,
        | 'userId'
        | 'userName'
        | 'phoneRaw'
        | 'phoneSent'
        | 'planName'
        | 'planIdSent'
        | 'variationIdSent'
        | 'networkSent'
        | 'dataTypeSent'
        | 'amountSent'
        | 'providerCost'
      >
    >;
  }): Promise<{
    ok: boolean;
    status: number | null;
    data: any;
    rawResponse: string;
    fullUrl: string;
    invalidKey: boolean;
    error?: string;
    durationMs: number;
  }> {
    const resolved = params.overrideApiKey
      ? { key: params.overrideApiKey.trim(), source: 'admin_vault' as const, masked: maskApiKeyLast4(params.overrideApiKey) }
      : await resolvePlusOneApiKey(params.suToken);
    const apiKey = resolved.key;
    const baseUrl = getValidatedPlusOneBaseUrl();
    const cleanPath = params.path.startsWith('/') ? params.path : `/${params.path}`;
    const url = `${baseUrl}${cleanPath}`;

    if (!apiKey) {
      const error = 'No PlusOneData API Key configured. Enter your API key in Pricing Management.';
      if (!params.skipLog) {
        await recordPlusOneLog(
          {
            action: params.action,
            method: params.method,
            endpoint: cleanPath,
            fullUrl: url,
            reference: params.reference,
            ...(params.logMeta || {}),
            request: params.body || null,
            responseStatus: null,
            response: null,
            rawResponse: '',
            durationMs: 0,
            ok: false,
            error,
          },
          params.suToken
        );
      }
      return {
        ok: false,
        status: null,
        data: null,
        rawResponse: '',
        fullUrl: url,
        invalidKey: false,
        error,
        durationMs: 0,
      };
    }

    const executeAttempt = async (scheme: 'Token' | 'Bearer') => {
      const started = Date.now();
      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);

      try {
        const headers: Record<string, string> = {
          Accept: 'application/json',
          Authorization: `${scheme} ${apiKey}`,
        };
        if (params.method === 'POST') {
          headers['Content-Type'] = 'application/json';
        }

        const resp = await fetch(url, {
          method: params.method,
          headers,
          body: params.method === 'POST' ? JSON.stringify(params.body || {}) : undefined,
          signal: controller.signal,
        });

        const rawText = await resp.text();
        const safeRaw = redactRawText(rawText, apiKey, 4000);
        let parsed: any = rawText;
        try {
          parsed = rawText ? JSON.parse(rawText) : {};
        } catch {
          parsed = { raw: safeRaw };
        }

        const bodyStatus = String(parsed?.status ?? '').trim().toLowerCase();
        const providerMsg = extractPlusOneErrorMessage(parsed, '');
        const isSoftFail =
          resp.ok && (bodyStatus === 'fail' || bodyStatus === 'failed' || bodyStatus === 'error');
        const errMsg =
          resp.ok && !isSoftFail
            ? undefined
            : providerMsg || `HTTP ${resp.status}`;

        return {
          status: resp.status,
          ok: resp.ok && !isSoftFail,
          data: parsed,
          rawResponse: safeRaw,
          durationMs: Date.now() - started,
          error: errMsg,
        };
      } catch (err: any) {
        const isTimeout = err?.name === 'AbortError';
        return {
          status: null,
          ok: false,
          data: null,
          rawResponse: '',
          durationMs: Date.now() - started,
          error: isTimeout
            ? 'No response from provider - Timeout after 30s'
            : err?.message || 'Network error reaching PlusOneData',
        };
      } finally {
        clearTimeout(timeoutHandle);
      }
    };

    let attempt = await executeAttempt(detectedAuthScheme);

    if (
      params.allowSchemeRetry &&
      (attempt.status === 401 ||
        attempt.status === 403 ||
        String(attempt.error || '').toLowerCase().includes('authorization token'))
    ) {
      const altScheme: 'Token' | 'Bearer' = detectedAuthScheme === 'Token' ? 'Bearer' : 'Token';
      const altAttempt = await executeAttempt(altScheme);
      if (altAttempt.ok) {
        detectedAuthScheme = altScheme;
        attempt = altAttempt;
      }
    }

    const invalidKey = !attempt.ok && isInvalidKeyError(attempt.status, attempt.data, attempt.error);
    const finalError = invalidKey
      ? 'Invalid PlusOneData API Key - Check key and try again'
      : attempt.error;

    if (!params.skipLog) {
      await recordPlusOneLog(
        {
          action: params.action,
          method: params.method,
          endpoint: cleanPath,
          fullUrl: url,
          reference: params.reference,
          ...(params.logMeta || {}),
          request: params.body || null,
          responseStatus: attempt.status,
          response: attempt.data,
          rawResponse: attempt.rawResponse,
          durationMs: attempt.durationMs,
          ok: attempt.ok,
          error: finalError,
        },
        params.suToken
      );
    }

    return {
      ok: attempt.ok,
      status: attempt.status,
      data: attempt.data,
      rawResponse: attempt.rawResponse,
      fullUrl: url,
      invalidKey,
      error: finalError,
      durationMs: attempt.durationMs,
    };
  }

  function extractNextPagePath(payload: any, currentPath: string, currentPage: number): string | null {
    if (!payload || typeof payload !== 'object') return null;
    const meta = payload.pagination || payload.meta || payload;
    const nextUrl = meta?.next_page_url ?? meta?.next ?? payload?.next_page_url ?? payload?.next;
    if (typeof nextUrl === 'string' && nextUrl.trim()) {
      try {
        const parsed = new URL(nextUrl, getValidatedPlusOneBaseUrl());
        if (parsed.hostname.toLowerCase().endsWith('plusonedata.com')) {
          return `${parsed.pathname}${parsed.search}`;
        }
      } catch {
        if (nextUrl.startsWith('/')) return nextUrl;
      }
    }
    const nextPageNum = Number(meta?.next_page ?? payload?.next_page ?? 0);
    const totalPages = Number(
      meta?.total_pages ?? meta?.last_page ?? payload?.total_pages ?? payload?.last_page ?? 0
    );
    const resolvedNext =
      Number.isFinite(nextPageNum) && nextPageNum > currentPage
        ? nextPageNum
        : Number.isFinite(totalPages) && totalPages > currentPage
        ? currentPage + 1
        : 0;
    if (resolvedNext > currentPage && resolvedNext <= 20) {
      const cleanBase = currentPath.replace(/([?&])page=\d+(&?)/i, (_m, p1, p2) =>
        p2 ? p1 : ''
      );
      const sep = cleanBase.includes('?') ? '&' : '?';
      return `${cleanBase}${sep}page=${resolvedNext}`;
    }
    return null;
  }

  async function fetchLiveFromPlusOne(
    suToken: string | null,
    overrideApiKey?: string
  ): Promise<{
    ok: boolean;
    invalidKey: boolean;
    plans: CachedPlusOnePlan[];
    parseStats: {
      networksCount: number;
      typesCount: number;
      skippedZeroCost: number;
      discoveredDataTypes: string[];
      dataTypesByNetwork: Record<string, Record<string, number>>;
      sme2Found: boolean;
      probeResults: Array<{
        queryType: string;
        endpoint: string;
        status: number | null;
        returnedPlans: number;
        newPlansAdded: number;
      }>;
      autoFixedNames: string[];
      summary: string;
    };
    balance: number | null;
    username: string;
    accountName: string;
    endpointUsed: string;
    fullUrlUsed: string;
    lastHttpStatus: number | null;
    lastRawResponse: string;
    error?: string;
  }> {
    const ref = `P1LIVE-${Date.now()}`;
    const baseUrl = getValidatedPlusOneBaseUrl();
    let balance: number | null = null;
    let username = '';
    let accountName = 'PlusOneData';
    const mergedPlansByKey = new Map<string, CachedPlusOnePlan>();
    const declaredTypesMaster = new Set<string>();
    const autoFixedNamesSet = new Set<string>();
    const probeResults: Array<{
      queryType: string;
      endpoint: string;
      status: number | null;
      returnedPlans: number;
      newPlansAdded: number;
    }> = [];
    let totalSkippedZeroCost = 0;
    let endpointUsed = '/api/data/plans/';
    let fullUrlUsed = `${baseUrl}/api/data/plans/`;
    let lastHttpStatus: number | null = null;
    let lastRawResponse = '';
    let lastErr: string | undefined;
    let anyAuthSucceeded = false;
    let sawInvalidKey = false;

    const mergeParsedBatch = (batch: PlusOneParseStats): number => {
      totalSkippedZeroCost += batch.skippedZeroCost;
      for (const dt of batch.discoveredDataTypes) declaredTypesMaster.add(dt);
      for (const af of batch.autoFixedNames || []) autoFixedNamesSet.add(af);
      let added = 0;
      for (const p of batch.plans) {
        const key = `${p.network}:${p.providerPlanId}`;
        if (!mergedPlansByKey.has(key)) {
          mergedPlansByKey.set(key, p);
          added += 1;
        }
      }
      return added;
    };

    // 1. Check live balance first via /api/user/
    const userRes = await callPlusOneApi({
      action: 'get_balance',
      method: 'GET',
      path: '/api/user/',
      reference: `${ref}-USER`,
      suToken,
      allowSchemeRetry: true,
      overrideApiKey,
    });

    if (userRes.ok && userRes.data) {
      anyAuthSucceeded = true;
      const balInfo = extractWalletBalanceFromPlusOnePayload(userRes.data);
      balance = balInfo.balance;
      username = balInfo.username;
      accountName = balInfo.accountName;
      const embedded = extractPlansFromPlusOnePayloadWithStats(userRes.data);
      if (embedded.plans.length > 0) {
        mergeParsedBatch(embedded);
        endpointUsed = '/api/user/';
        fullUrlUsed = userRes.fullUrl;
        lastHttpStatus = userRes.status;
        lastRawResponse = userRes.rawResponse;
      }
    } else if (userRes.invalidKey) {
      sawInvalidKey = true;
      lastErr = userRes.error;
    } else if (userRes.error) {
      lastErr = userRes.error;
    }

    // 2. Fetch primary data plans endpoint + follow ALL pagination pages if present
    if (mergedPlansByKey.size === 0) {
      const planEndpoints = [
        '/api/data/plans/',
        '/api/data/plans',
        '/api/v1/data/plans',
        '/api/get-data-plans',
        '/api/plans/',
        '/api/plans',
      ];

      for (const pPath of planEndpoints) {
        let pRes = await callPlusOneApi({
          action: 'fetch_plans',
          method: 'GET',
          path: pPath,
          reference: `${ref}-PLANS`,
          suToken,
          allowSchemeRetry: true,
          overrideApiKey,
        });

        const errLower = `${pRes.error || ''} ${pRes.rawResponse || ''}`.toLowerCase();
        if (
          !pRes.ok &&
          (pRes.status === 405 ||
            errLower.includes('only post method') ||
            errLower.includes('method not allowed'))
        ) {
          pRes = await callPlusOneApi({
            action: 'fetch_plans',
            method: 'POST',
            path: pPath,
            reference: `${ref}-PLANS-POST`,
            body: {},
            suToken,
            allowSchemeRetry: true,
            overrideApiKey,
          });
        }

        if (pRes.status !== 404 || !lastRawResponse) {
          endpointUsed = pPath;
          fullUrlUsed = pRes.fullUrl;
          lastHttpStatus = pRes.status;
          lastRawResponse = pRes.rawResponse;
        }

        if (pRes.invalidKey && !anyAuthSucceeded) {
          sawInvalidKey = true;
          lastErr = pRes.error;
          break;
        }

        if (pRes.ok && pRes.data) {
          anyAuthSucceeded = true;
          const extracted = extractPlansFromPlusOnePayloadWithStats(pRes.data);
          const addedOnPage1 = mergeParsedBatch(extracted);
          if (addedOnPage1 > 0 || extracted.plans.length > 0) {
            endpointUsed = pPath;
            fullUrlUsed = pRes.fullUrl;
            lastHttpStatus = pRes.status;
            lastRawResponse = pRes.rawResponse;

            // Follow pagination if PlusOneData exposes next_page / total_pages
            let pageNum = 1;
            let nextPath = extractNextPagePath(pRes.data, pPath, pageNum);
            const visitedPages = new Set<string>([pPath]);
            while (nextPath && !visitedPages.has(nextPath) && pageNum < 20) {
              visitedPages.add(nextPath);
              pageNum += 1;
              const nextRes = await callPlusOneApi({
                action: 'fetch_plans',
                method: 'GET',
                path: nextPath,
                reference: `${ref}-PAGE-${pageNum}`,
                suToken,
                allowSchemeRetry: true,
                overrideApiKey,
              });
              if (!nextRes.ok || !nextRes.data) break;
              const pageExtracted = extractPlansFromPlusOnePayloadWithStats(nextRes.data);
              const addedNext = mergeParsedBatch(pageExtracted);
              if (addedNext === 0) break;
              nextPath = extractNextPagePath(nextRes.data, nextPath, pageNum);
            }
            break;
          } else {
            lastErr = `HTTP ${pRes.status} from ${pPath}: ${extracted.summary}`;
          }
        } else if (pRes.error && pRes.status !== 404) {
          lastErr = pRes.error;
        } else if (!lastErr && pRes.error) {
          lastErr = pRes.error;
        }
      }
    }

    // 3. Probe subtype-filtered endpoints (?type=SME2, ?type=AWOOF, ?type=CG) for any subtype missing from main response
    if (mergedPlansByKey.size > 0 && endpointUsed.includes('/data/plans')) {
      const currentTypesLower = new Set(
        Array.from(mergedPlansByKey.values()).map((p) => p.type.toLowerCase().replace(/\s+/g, ''))
      );
      const subtypeProbes: Array<{ queryType: string; matchKey: string }> = [
        { queryType: 'SME2', matchKey: 'sme2' },
        { queryType: 'AWOOF', matchKey: 'awoof' },
        { queryType: 'CG', matchKey: 'cg' },
      ];

      const cleanBasePath = endpointUsed.split('?')[0];
      for (const probe of subtypeProbes) {
        if (currentTypesLower.has(probe.matchKey)) {
          probeResults.push({
            queryType: probe.queryType,
            endpoint: `${cleanBasePath}?type=${probe.queryType}`,
            status: 200,
            returnedPlans: 0,
            newPlansAdded: 0,
          });
          continue;
        }
        const probePath = `${cleanBasePath}?type=${encodeURIComponent(probe.queryType)}`;
        const qRes = await callPlusOneApi({
          action: 'fetch_plans',
          method: 'GET',
          path: probePath,
          reference: `${ref}-TYPE-${probe.queryType}`,
          suToken,
          allowSchemeRetry: true,
          overrideApiKey,
        });
        let returnedPlans = 0;
        let newPlansAdded = 0;
        if (qRes.ok && qRes.data) {
          const parsedProbe = extractPlansFromPlusOnePayloadWithStats(qRes.data, probe.queryType);
          returnedPlans = parsedProbe.plans.length;
          newPlansAdded = mergeParsedBatch(parsedProbe);
        }
        probeResults.push({
          queryType: probe.queryType,
          endpoint: probePath,
          status: qRes.status,
          returnedPlans,
          newPlansAdded,
        });
      }
    }

    const plans = Array.from(mergedPlansByKey.values());
    const breakdown = buildDataTypesByNetwork(plans);
    const allDiscoveredTypes = Array.from(
      new Set([...breakdown.discoveredDataTypes, ...Array.from(declaredTypesMaster)])
    );
    const networksCount = new Set(plans.map((p) => p.network)).size;
    const probeNote = probeResults.length
      ? ` | Probes: ${probeResults
          .map((r) => `${r.queryType}=${r.newPlansAdded} new (HTTP ${r.status ?? 'ERR'})`)
          .join(', ')}`
      : '';
    const foundTypesLine = `Found data_types: ${
      allDiscoveredTypes.length > 0 ? allDiscoveredTypes.join(', ') : 'None'
    }`;
    const summary = `Parsed ${networksCount} networks, ${allDiscoveredTypes.length} types, ${plans.length} real plans, Skipped ${totalSkippedZeroCost} with ₦0 cost | ${foundTypesLine}${probeNote}`;

    const parseStats = {
      networksCount,
      typesCount: allDiscoveredTypes.length,
      skippedZeroCost: totalSkippedZeroCost,
      discoveredDataTypes: allDiscoveredTypes,
      dataTypesByNetwork: breakdown.dataTypesByNetwork,
      sme2Found: breakdown.sme2Found,
      probeResults,
      autoFixedNames: Array.from(autoFixedNamesSet),
      summary,
    };

    if (sawInvalidKey && !anyAuthSucceeded) {
      return {
        ok: false,
        invalidKey: true,
        plans: [],
        parseStats,
        balance: null,
        username: '',
        accountName: 'PlusOneData',
        endpointUsed,
        fullUrlUsed,
        lastHttpStatus,
        lastRawResponse,
        error: 'Invalid PlusOneData API Key - Check key and try again',
      };
    }

    if (balance !== null) {
      lastBalanceSnapshot = {
        balance,
        username,
        accountName,
        fetchedAt: new Date().toISOString(),
        invalidKey: false,
      };
    }

    if (plans.length > 0) {
      cachedPlans = plans;
      plansCachedAt = Date.now();
    }

    const ok = plans.length > 0;
    return {
      ok,
      invalidKey: false,
      plans,
      parseStats,
      balance,
      username,
      accountName,
      endpointUsed,
      fullUrlUsed,
      lastHttpStatus,
      lastRawResponse,
      error: ok ? undefined : lastErr || 'PlusOneData returned 0 data plans.',
    };
  }

  async function fetchAllPbDataPlansWithStatus(
    suToken: string | null
  ): Promise<{ ok: boolean; rows: any[] }> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (suToken) headers.Authorization = `Bearer ${suToken}`;
    const all: any[] = [];
    try {
      for (let page = 1; page <= 10; page++) {
        const res = await fetch(
          `${pbBase}/api/collections/data_plans/records?page=${page}&perPage=200`,
          { method: 'GET', headers }
        );
        if (!res.ok) {
          return { ok: page > 1 && all.length > 0, rows: all };
        }
        const data = (await res.json()) as any;
        const items = Array.isArray(data?.items) ? data.items : [];
        all.push(...items);
        if (items.length < 200 || page >= Number(data?.totalPages || 1)) break;
      }
      return { ok: true, rows: all };
    } catch {
      return { ok: false, rows: all };
    }
  }

  async function fetchAllPbDataPlans(suToken: string | null): Promise<any[]> {
    const res = await fetchAllPbDataPlansWithStatus(suToken);
    return res.rows;
  }

  /**
   * SAFE UPSERT-ONLY SYNC ENGINE
   * - NEVER deletes existing plans during sync.
   * - Aborts & preserves all old plans if API fails OR returns >20% fewer plans than saved.
   * - Retains cached plans for any data_type that returns 0 from API and logs it clearly.
   * - Used by Manual Sync, Silent Admin Login Sync, and 6-Hour Background Auto-Sync.
   */
  async function executeSafeUpsertSync(params: {
    suToken: string | null;
    triggeredBy: string;
    triggerSource: 'manual' | 'admin_login' | 'auto_6h';
    markupMode?: PlusOneMarkupMode;
    markupPercent?: number;
    markupFixed?: number;
    recalculateAllPrices?: boolean;
    resyncVariationIds?: boolean;
    hardSync?: boolean;
    silent?: boolean;
    force?: boolean;
  }): Promise<{
    httpStatus: number;
    body: Record<string, any>;
  }> {
    const syncStarted = Date.now();
    const syncRef = `SYNC-${Date.now()}`;
    const suToken = params.suToken || lastSeenSuToken;
    if (suToken) rememberSuToken(suToken);

    const config = await loadProviderConfig(suToken);

    // Silent Admin-login sync skips if already synced recently (< 5 min ago) unless forced
    if (
      params.silent &&
      !params.force &&
      config.lastSyncedAt &&
      config.lastSyncStatus === 'success'
    ) {
      const elapsed = Date.now() - new Date(config.lastSyncedAt).getTime();
      if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < SILENT_SYNC_COOLDOWN_MS) {
        const existingPlans = await loadLiveSyncedPlans(suToken);
        const breakdown = buildDataTypesByNetwork(existingPlans);
        return {
          httpStatus: 200,
          body: {
            success: true,
            skipped: true,
            plansCount: existingPlans.length,
            oldCount: existingPlans.length,
            newCount: existingPlans.length,
            lastSyncedAt: config.lastSyncedAt,
            discoveredDataTypes: breakdown.discoveredDataTypes,
            dataTypesByNetwork: breakdown.dataTypesByNetwork,
            sme2Found: breakdown.sme2Found,
            config,
            plans: existingPlans,
            message: 'Plans were synced recently; using saved database plans.',
          },
        };
      }
    }

    if (isSyncInFlight) {
      const existingPlans = await loadLiveSyncedPlans(suToken);
      return {
        httpStatus: 200,
        body: {
          success: true,
          skipped: true,
          plansCount: existingPlans.length,
          oldCount: existingPlans.length,
          newCount: existingPlans.length,
          lastSyncedAt: config.lastSyncedAt,
          plans: existingPlans,
          message: 'A sync is already running in the background.',
        },
      };
    }

    isSyncInFlight = true;
    try {
      const resolved = await resolvePlusOneApiKey(suToken);
      const existingPlans = await loadLiveSyncedPlans(suToken, true);
      const oldCount = existingPlans.length;
      const oldCountByType: Record<string, number> = {};
      for (const p of existingPlans) {
        const t = String(p.type || 'SME').trim() || 'SME';
        oldCountByType[t] = (oldCountByType[t] || 0) + 1;
      }

      if (!resolved.key) {
        const msg = 'No PlusOneData API Key configured. Paste your key in the PlusOneData Balance card first.';
        await recordPlusOneLog(
          {
            action: 'sync_plans',
            method: 'POST',
            endpoint: '/api/admin/plusone/sync-plans',
            reference: syncRef,
            request: { triggeredBy: params.triggeredBy, triggerSource: params.triggerSource },
            responseStatus: 400,
            response: { oldCount, newCount: oldCount, failedTypes: [], error: msg },
            durationMs: Date.now() - syncStarted,
            ok: false,
            plansCount: oldCount,
            error: msg,
          },
          suToken
        );
        return {
          httpStatus: 400,
          body: {
            success: false,
            configured: false,
            invalidKey: false,
            keptOldPlans: oldCount > 0,
            oldCount,
            newCount: oldCount,
            plansCount: oldCount,
            plans: existingPlans,
            message: msg,
          },
        };
      }

      const markupMode: PlusOneMarkupMode = params.markupMode ?? config.markupMode;
      const markupPercent =
        params.markupPercent !== undefined ? Math.max(0, params.markupPercent) : config.markupPercent;
      const markupFixed =
        params.markupFixed !== undefined ? Math.max(0, params.markupFixed) : config.markupFixed;
      const recalculateAllPrices = Boolean(params.recalculateAllPrices);

      // Fetch LIVE plans & balance from PlusOneData backend-only
      const liveFetch = await fetchLiveFromPlusOne(suToken);

      if (liveFetch.invalidKey) {
        const errMsg = 'Invalid PlusOneData API Key - Check key and try again';
        lastBalanceSnapshot = {
          balance: null,
          username: '',
          accountName: 'PlusOneData',
          fetchedAt: new Date().toISOString(),
          invalidKey: true,
          error: errMsg,
        };
        await saveProviderConfig(
          {
            ...config,
            markupMode,
            markupPercent,
            markupFixed,
            lastSyncStatus: 'failed',
            lastSyncError: oldCount > 0 ? `Sync failed, showing last saved plans (${errMsg})` : errMsg,
            updatedAt: new Date().toISOString(),
            updatedBy: params.triggeredBy,
          },
          suToken
        );
        await recordPlusOneLog(
          {
            action: 'sync_plans',
            method: 'POST',
            endpoint: '/api/admin/plusone/sync-plans',
            reference: syncRef,
            request: { triggeredBy: params.triggeredBy, triggerSource: params.triggerSource },
            responseStatus: 401,
            response: {
              invalidKey: true,
              oldCount,
              newCount: 0,
              keptOldPlans: oldCount > 0,
              failedTypes: Object.keys(oldCountByType),
              message: errMsg,
            },
            durationMs: Date.now() - syncStarted,
            ok: false,
            plansCount: oldCount,
            error: errMsg,
          },
          suToken
        );
        return {
          httpStatus: 401,
          body: {
            success: false,
            invalidKey: true,
            keptOldPlans: oldCount > 0,
            oldCount,
            newCount: 0,
            plansCount: oldCount,
            plans: existingPlans,
            message: errMsg,
          },
        };
      }

      const validRealPlans = liveFetch.plans.filter((p) => Number(p.providerCost) > 0);
      const incomingCount = validRealPlans.length;

      // API returned 0 plans -> NEVER delete saved plans! Keep old plans intact.
      if (incomingCount === 0) {
        const rawErr = liveFetch.error || 'PlusOneData returned 0 data plans.';
        const errMsg =
          oldCount > 0
            ? `Sync failed, showing last saved plans (${rawErr})`
            : rawErr.startsWith('PlusOneData Error:')
            ? rawErr
            : `PlusOneData Error: ${rawErr}`;
        await saveProviderConfig(
          {
            ...config,
            markupMode,
            markupPercent,
            markupFixed,
            lastSyncStatus: 'failed',
            lastSyncError: errMsg,
            updatedAt: new Date().toISOString(),
            updatedBy: params.triggeredBy,
          },
          suToken
        );
        await recordPlusOneLog(
          {
            action: 'sync_plans',
            method: 'POST',
            endpoint: liveFetch.endpointUsed,
            fullUrl: liveFetch.fullUrlUsed,
            reference: syncRef,
            request: { triggeredBy: params.triggeredBy, triggerSource: params.triggerSource },
            responseStatus: liveFetch.lastHttpStatus ?? 502,
            response: {
              oldCount,
              newCount: 0,
              keptOldPlans: oldCount > 0,
              failedTypes: Object.keys(oldCountByType),
              fullUrl: liveFetch.fullUrlUsed,
              message: errMsg,
            },
            rawResponse: liveFetch.lastRawResponse,
            durationMs: Date.now() - syncStarted,
            ok: false,
            plansCount: oldCount,
            error: errMsg,
          },
          suToken
        );
        return {
          httpStatus: oldCount > 0 ? 200 : 502,
          body: {
            success: false,
            invalidKey: false,
            keptOldPlans: oldCount > 0,
            oldCount,
            newCount: 0,
            plansCount: oldCount,
            balance: liveFetch.balance,
            fullUrl: liveFetch.fullUrlUsed,
            httpStatus: liveFetch.lastHttpStatus,
            rawResponse: liveFetch.lastRawResponse,
            plans: existingPlans,
            message: errMsg,
          },
        };
      }

      // Compute incoming counts by type
      const incomingCountByType: Record<string, number> = {};
      for (const p of validRealPlans) {
        const t = String(p.type || 'SME').trim() || 'SME';
        incomingCountByType[t] = (incomingCountByType[t] || 0) + 1;
      }

      // 20% DROP SAFETY GUARD: Unless Admin explicitly clicked Hard Sync / Re-Sync Variation IDs, abort if >20% fewer plans.
      const isHardSync = Boolean(params.hardSync || params.resyncVariationIds);
      const minSafeCount = Math.ceil(oldCount * 0.8);
      if (!isHardSync && oldCount >= 5 && incomingCount < minSafeCount) {
        const failedTypes: string[] = [];
        for (const [typeName, prevCnt] of Object.entries(oldCountByType)) {
          if ((incomingCountByType[typeName] || 0) < prevCnt) {
            failedTypes.push(`${typeName} (${incomingCountByType[typeName] || 0} vs ${prevCnt})`);
          }
        }
        const warningMsg = `Sync returned fewer plans than expected (${incomingCount} vs ${oldCount}). Keeping old plans. Check API Logs.`;
        await saveProviderConfig(
          {
            ...config,
            markupMode,
            markupPercent,
            markupFixed,
            lastSyncStatus: 'aborted',
            lastSyncError: warningMsg,
            updatedAt: new Date().toISOString(),
            updatedBy: params.triggeredBy,
          },
          suToken
        );
        await recordPlusOneLog(
          {
            action: 'sync_plans',
            method: 'POST',
            endpoint: liveFetch.endpointUsed,
            fullUrl: liveFetch.fullUrlUsed,
            reference: syncRef,
            request: { triggeredBy: params.triggeredBy, triggerSource: params.triggerSource },
            responseStatus: liveFetch.lastHttpStatus ?? 200,
            response: {
              aborted: true,
              keptOldPlans: true,
              oldCount,
              newCount: incomingCount,
              minSafeCount,
              failedTypes,
              timestamp: new Date().toISOString(),
              message: warningMsg,
            },
            rawResponse: liveFetch.lastRawResponse,
            durationMs: Date.now() - syncStarted,
            ok: false,
            plansCount: oldCount,
            error: warningMsg,
          },
          suToken
        );
        return {
          httpStatus: 200,
          body: {
            success: false,
            aborted: true,
            keptOldPlans: true,
            oldCount,
            newCount: incomingCount,
            plansCount: oldCount,
            failedTypes,
            balance: liveFetch.balance,
            lastSyncedAt: config.lastSyncedAt,
            plans: existingPlans,
            message: warningMsg,
          },
        };
      }

      // Per-type missing retention notes (NEVER delete types that returned 0)
      const failedTypes: string[] = [];
      const retainedTypeNotes: string[] = [];
      for (const [typeName, prevCnt] of Object.entries(oldCountByType)) {
        if (prevCnt > 0 && !(incomingCountByType[typeName] > 0)) {
          failedTypes.push(typeName);
          retainedTypeNotes.push(`API returned 0 for ${typeName}, kept ${prevCnt} cached plans`);
        }
      }

      // Ensure PocketBase `data_plans` schema supports all discovered types + provider_plan_id + subtype + display_name + is_custom_name + provider_original_name
      await ensureDataPlansCollectionSchema(suToken, liveFetch.parseStats.discoveredDataTypes);

      const nowIso = new Date().toISOString();
      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(suToken ? { Authorization: `Bearer ${suToken}` } : {}),
      };

      const customNamesMap = await loadCustomPlanNamesMap(suToken);

      // Build matching maps for PURE UPSERT (NEVER DELETE!)
      const existingByProviderKey = new Map<string, SyncedLiveDataPlan>();
      const existingByFingerprint = new Map<string, SyncedLiveDataPlan[]>();
      const matchedExistingIds = new Set<string>();

      const addFp = (fp: string, ex: SyncedLiveDataPlan) => {
        const bucket = existingByFingerprint.get(fp) || [];
        if (!bucket.some((b) => b.id === ex.id)) {
          bucket.push(ex);
          existingByFingerprint.set(fp, bucket);
        }
      };

      for (const ex of existingPlans) {
        if (ex.providerPlanId) {
          existingByProviderKey.set(`${ex.network.toLowerCase()}|${ex.providerPlanId}`, ex);
        }
        const netLow = ex.network.toLowerCase();
        const typeLow = String(ex.type || 'SME').trim().toLowerCase();
        const valLow = String(ex.validity || '30 Days').trim().toLowerCase();
        const sizeNorm = String(ex.displayName || ex.size || '').trim().toLowerCase().replace(/\s+/g, '');
        addFp(`${netLow}|${typeLow}|${sizeNorm}|${valLow}`, ex);
        if (ex.providerOriginalName) {
          const origNorm = String(ex.providerOriginalName).trim().toLowerCase().replace(/\s+/g, '');
          if (origNorm && origNorm !== sizeNorm) {
            addFp(`${netLow}|${typeLow}|${origNorm}|${valLow}`, ex);
          }
        }
      }

      let updatedCount = 0;
      let insertedCount = 0;
      const upsertOps = validRealPlans.map((p) => {
        const providerKey = `${p.network.toLowerCase()}|${p.providerPlanId}`;
        let existing = existingByProviderKey.get(providerKey);
        if (!existing) {
          const netLow = p.network.toLowerCase();
          const typeLow = String(p.type || 'SME').trim().toLowerCase();
          const valLow = String(p.validity || '30 Days').trim().toLowerCase();
          const fpFixed = `${netLow}|${typeLow}|${String(p.size || '').trim().toLowerCase().replace(/\s+/g, '')}|${valLow}`;
          const fpOrig = `${netLow}|${typeLow}|${String(p.providerOriginalName || '').trim().toLowerCase().replace(/\s+/g, '')}|${valLow}`;
          const candidates = [
            ...(existingByFingerprint.get(fpFixed) || []),
            ...(fpOrig !== fpFixed ? existingByFingerprint.get(fpOrig) || [] : []),
          ];
          existing = candidates.find((c) => !matchedExistingIds.has(c.id) && !c.providerPlanId);
        }
        if (existing) {
          matchedExistingIds.add(existing.id);
        }

        const autoSelling = computeAutoSellingPrice(
          p.providerCost,
          markupMode,
          markupPercent,
          markupFixed
        );

        const sellingPrice =
          !recalculateAllPrices && existing && existing.sellingPrice > 0
            ? roundNaira(existing.sellingPrice)
            : autoSelling;

        const isActive = params.resyncVariationIds
          ? true
          : existing
          ? Boolean(existing.isActive)
          : true;

        // CRITICAL: Custom display_name MUST survive Sync!
        const customEntry = lookupCustomPlanName(
          customNamesMap,
          existing?.id,
          p.network,
          p.providerPlanId
        );
        const preserveCustomName = Boolean(
          existing?.isCustomName === true || customEntry?.isCustomName === true
        );
        const resolvedDisplayName =
          (preserveCustomName && (existing?.displayName || customEntry?.displayName)) ||
          p.size;
        const resolvedSizeMb =
          preserveCustomName
            ? parseSizeToMb(resolvedDisplayName) || existing?.sizeMb || p.sizeMb
            : p.sizeMb;

        return {
          p,
          existing,
          sellingPrice,
          isActive,
          preserveCustomName,
          resolvedDisplayName,
          resolvedSizeMb,
        };
      });

      let deletedOldCount = 0;
      let pbRateLimited = false;
      const freshLocalPlans: SyncedLiveDataPlan[] = [];
      const PB_BATCH_SIZE = 10;

      // Record exact provider plan IDs returned by PlusOneData in this sync
      const liveReturnedIds = validRealPlans
        .map((p) => String(p.providerPlanId || '').trim())
        .filter(Boolean);
      persistLastSyncIds(liveReturnedIds, nowIso);

      if (isHardSync) {
        // HARD SYNC: Delete ALL existing local `data_plans` rows in PocketBase, then re-insert fresh live plans.
        // We already verified `validRealPlans.length > 0`, so we never wipe to empty.
        if (suToken && existingPlans.length > 0) {
          for (let i = 0; i < existingPlans.length; i += PB_BATCH_SIZE) {
            const chunk = existingPlans.slice(i, i + PB_BATCH_SIZE);
            await Promise.all(
              chunk.map(async (oldPlan) => {
                const delId = oldPlan.pbRecordId || oldPlan.id;
                if (!delId || delId.startsWith('p1_')) return;
                try {
                  const delRes = await fetch(
                    `${pbBase}/api/collections/data_plans/records/${encodeURIComponent(delId)}`,
                    { method: 'DELETE', headers: pbHeaders }
                  );
                  if (delRes.ok || delRes.status === 404) {
                    deletedOldCount++;
                  } else if (delRes.status === 429) {
                    pbRateLimited = true;
                  }
                } catch {
                  // keep going; disk backup & lastSyncIds are still updated atomically
                }
              })
            );
          }
        }

        // Re-insert fresh plans from PlusOneData response with EXACT provider `id` as `provider_plan_id`
        for (let i = 0; i < upsertOps.length; i += PB_BATCH_SIZE) {
          const chunk = upsertOps.slice(i, i + PB_BATCH_SIZE);
          await Promise.all(
            chunk.map(
              async ({
                p,
                existing,
                sellingPrice,
                preserveCustomName,
                resolvedDisplayName,
                resolvedSizeMb,
              }) => {
                const exactProviderPlanId = String(p.providerPlanId || '').trim();
                const payload: Record<string, any> = {
                  network: p.network,
                  size: resolvedDisplayName,
                  display_name: resolvedDisplayName,
                  provider_original_name: p.providerOriginalName || p.size,
                  is_custom_name: preserveCustomName,
                  size_mb: resolvedSizeMb,
                  type: p.type,
                  subtype: p.subtype || p.type,
                  provider_plan_id: exactProviderPlanId,
                  provider_network_id: p.providerNetworkId,
                  validity: p.validity,
                  provider_cost: p.providerCost,
                  selling_price: sellingPrice,
                  is_active: true,
                  provider: 'plusonedata',
                  created_at: nowIso,
                  updated_at: nowIso,
                };
                let assignedId = `p1_${p.providerNetworkId}_${exactProviderPlanId}`;
                if (suToken && !pbRateLimited) {
                  try {
                    const createRes = await fetch(`${pbBase}/api/collections/data_plans/records`, {
                      method: 'POST',
                      headers: pbHeaders,
                      body: JSON.stringify(payload),
                    });
                    if (createRes.ok) {
                      const created = (await createRes.json().catch(() => null)) as any;
                      if (created?.id) assignedId = String(created.id);
                      insertedCount++;
                    } else if (createRes.status === 429) {
                      pbRateLimited = true;
                      if (existing?.pbRecordId || existing?.id) {
                        assignedId = String(existing.pbRecordId || existing.id);
                      }
                    }
                  } catch {
                    if (existing?.pbRecordId || existing?.id) {
                      assignedId = String(existing.pbRecordId || existing.id);
                    }
                  }
                } else if (existing?.pbRecordId || existing?.id) {
                  assignedId = String(existing.pbRecordId || existing.id);
                }

                // Clear stale auto-disabled flag for IDs freshly returned by live provider
                const hKey = exactProviderPlanId;
                if (hKey && planHealthState.records[hKey]?.autoDisabled) {
                  planHealthState.records[hKey].autoDisabled = false;
                  planHealthState.records[hKey].autoDisabledReason = '';
                  planHealthState.records[hKey].consecutiveInvalidFailures = 0;
                }

                freshLocalPlans.push({
                  id: assignedId,
                  pbRecordId: assignedId.startsWith('p1_') ? '' : assignedId,
                  network: p.network,
                  size: resolvedDisplayName,
                  displayName: resolvedDisplayName,
                  providerOriginalName: p.providerOriginalName || p.size,
                  isCustomName: preserveCustomName,
                  sizeMb: resolvedSizeMb,
                  type: p.type,
                  subtype: p.subtype || p.type,
                  validity: p.validity,
                  providerCost: p.providerCost,
                  sellingPrice,
                  isActive: true,
                  providerPlanId: exactProviderPlanId,
                  providerNetworkId: p.providerNetworkId,
                  updatedAt: nowIso,
                });
              }
            )
          );
        }
        persistDiskPlanHealth();
      } else {
        for (let i = 0; i < upsertOps.length; i += PB_BATCH_SIZE) {
          const chunk = upsertOps.slice(i, i + PB_BATCH_SIZE);
          await Promise.all(
            chunk.map(
              async ({
                p,
                existing,
                sellingPrice,
                isActive,
                preserveCustomName,
                resolvedDisplayName,
                resolvedSizeMb,
              }) => {
                const payload: Record<string, any> = {
                  network: p.network,
                  size: resolvedDisplayName,
                  display_name: resolvedDisplayName,
                  provider_original_name: p.providerOriginalName || p.size,
                  is_custom_name: preserveCustomName,
                  size_mb: resolvedSizeMb,
                  type: p.type,
                  subtype: p.subtype || p.type,
                  provider_plan_id: String(p.providerPlanId || '').trim(),
                  provider_network_id: p.providerNetworkId,
                  validity: p.validity,
                  provider_cost: p.providerCost,
                  selling_price: sellingPrice,
                  is_active: isActive,
                  provider: 'plusonedata',
                  updated_at: nowIso,
                };

                try {
                  if (existing?.pbRecordId || existing?.id) {
                    const targetId = existing.pbRecordId || existing.id;
                    const patchRes = await fetch(
                      `${pbBase}/api/collections/data_plans/records/${encodeURIComponent(targetId)}`,
                      {
                        method: 'PATCH',
                        headers: pbHeaders,
                        body: JSON.stringify(payload),
                      }
                    );
                    if (patchRes.ok) {
                      updatedCount++;
                    } else if (patchRes.status === 429) {
                      pbRateLimited = true;
                    }
                  } else {
                    const createRes = await fetch(`${pbBase}/api/collections/data_plans/records`, {
                      method: 'POST',
                      headers: pbHeaders,
                      body: JSON.stringify({ ...payload, created_at: nowIso }),
                    });
                    if (createRes.ok) {
                      insertedCount++;
                    } else if (createRes.status === 429) {
                      pbRateLimited = true;
                    }
                  }
                } catch {
                  // keep going
                }
              }
            )
          );
        }
      }

      // Clear stale plan alert after a fresh successful sync
      lastStalePlanAlert = null;

      let deactivatedStaleCount = 0;
      const staleDeactivatedLabels: string[] = [];
      if (isHardSync) {
        // Compute which old plans were dropped by the Hard Sync
        const freshIdSet = new Set(liveReturnedIds);
        for (const oldPlan of existingPlans) {
          const oldP1 = String(oldPlan.providerPlanId || '').trim();
          if (!oldP1 || !freshIdSet.has(oldP1)) {
            deactivatedStaleCount++;
            staleDeactivatedLabels.push(
              `${oldPlan.network} ${oldPlan.displayName || oldPlan.size} (${oldPlan.type} #${oldP1 || 'none'})`
            );
          }
        }
      }

      // Refresh cache: on Hard Sync always commit freshLocalPlans atomically to memory + disk backup
      // so stale plans like #224 disappear immediately even if PocketBase hit its hourly rate limit.
      let finalPlans: SyncedLiveDataPlan[];
      if (isHardSync && freshLocalPlans.length > 0) {
        const sortedFresh = sortSyncedPlans(freshLocalPlans);
        liveSyncedPlansCache = sortedFresh;
        livePlansCacheFetchedAt = Date.now();
        writeLocalPlansBackup(sortedFresh);
        finalPlans = sortedFresh;
      } else {
        liveSyncedPlansCache = null;
        livePlansCacheFetchedAt = 0;
        finalPlans = await loadLiveSyncedPlans(suToken, true);
      }
      const breakdown = buildDataTypesByNetwork(finalPlans);

      const savedConfig = await saveProviderConfig(
        {
          ...config,
          markupMode,
          markupPercent,
          markupFixed,
          liveSynced: finalPlans.length > 0,
          lastSyncedAt: nowIso,
          lastSyncedCount: finalPlans.length,
          lastSyncStatus: 'success',
          lastSyncError: null,
          discoveredDataTypes: breakdown.discoveredDataTypes,
          dataTypesByNetwork: breakdown.dataTypesByNetwork,
          sme2Found: breakdown.sme2Found,
          planMappings: {},
          updatedAt: nowIso,
          updatedBy: params.triggeredBy,
        },
        suToken
      );

      const foundDataTypesSummary = `Found data_types: ${
        breakdown.discoveredDataTypes.length > 0 ? breakdown.discoveredDataTypes.join(', ') : 'None'
      }`;

      await recordPlusOneLog(
        {
          action: 'sync_plans',
          method: 'POST',
          endpoint: liveFetch.endpointUsed,
          fullUrl: liveFetch.fullUrlUsed,
          reference: syncRef,
          request: {
            triggerSource: params.triggerSource,
            triggeredBy: params.triggeredBy,
            hardSync: isHardSync,
            markupMode,
            markupPercent,
            markupFixed,
            recalculateAllPrices,
          },
          responseStatus: liveFetch.lastHttpStatus ?? 200,
          response: {
            mode: isHardSync ? 'HARD_SYNC' : 'SAFE_UPSERT_ONLY',
            oldCount,
            newCount: finalPlans.length,
            apiReturnedCount: incomingCount,
            insertedCount,
            updatedCount,
            deletedCount: deletedOldCount,
            pbRateLimited,
            lastSyncIdsCount: lastSyncIds.size,
            deactivatedStaleCount,
            staleDeactivatedLabels,
            failedTypes,
            retainedTypeNotes,
            autoFixedNames: liveFetch.parseStats.autoFixedNames,
            parseSummary: liveFetch.parseStats.summary,
            foundDataTypes: foundDataTypesSummary,
            discoveredDataTypes: breakdown.discoveredDataTypes,
            dataTypesByNetwork: breakdown.dataTypesByNetwork,
            sme2Found: breakdown.sme2Found,
            probeResults: liveFetch.parseStats.probeResults,
            networksCount: liveFetch.parseStats.networksCount,
            typesCount: breakdown.discoveredDataTypes.length,
            skippedZeroCost: liveFetch.parseStats.skippedZeroCost,
            balance: liveFetch.balance,
            endpointUsed: liveFetch.fullUrlUsed,
            timestamp: nowIso,
          },
          rawResponse: liveFetch.lastRawResponse,
          durationMs: Date.now() - syncStarted,
          ok: true,
          plansCount: finalPlans.length,
        },
        suToken
      );

      return {
        httpStatus: 200,
        body: {
          success: true,
          hardSync: isHardSync,
          pbRateLimited,
          invalidKey: false,
          aborted: false,
          keptOldPlans: retainedTypeNotes.length > 0,
          oldCount,
          newCount: finalPlans.length,
          insertedCount,
          updatedCount,
          deletedCount: deletedOldCount,
          lastSyncIdsCount: lastSyncIds.size,
          deactivatedStaleCount,
          staleDeactivatedLabels,
          failedTypes,
          retainedTypeNotes,
          autoFixedNames: liveFetch.parseStats.autoFixedNames,
          plansCount: finalPlans.length,
          parseSummary: liveFetch.parseStats.summary,
          foundDataTypes: foundDataTypesSummary,
          discoveredDataTypes: breakdown.discoveredDataTypes,
          dataTypesByNetwork: breakdown.dataTypesByNetwork,
          sme2Found: breakdown.sme2Found,
          probeResults: liveFetch.parseStats.probeResults,
          networksCount: liveFetch.parseStats.networksCount,
          typesCount: breakdown.discoveredDataTypes.length,
          skippedZeroCost: liveFetch.parseStats.skippedZeroCost,
          deletedTestPlansCount: 0,
          pbSyncedCount: insertedCount + updatedCount,
          balance: liveFetch.balance,
          lastSyncedAt: nowIso,
          nextAutoSyncAt: nextAutoSyncAtIso,
          fullUrl: liveFetch.fullUrlUsed,
          httpStatus: liveFetch.lastHttpStatus ?? 200,
          config: savedConfig,
          plans: finalPlans,
        },
      };
    } finally {
      isSyncInFlight = false;
    }
  }

  // ==================== 1. POST /api/admin/plusone/key (SAVE API KEY SECURELY ON BACKEND) ====================

  app.post('/api/admin/plusone/key', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      const actionClear = req.body?.clear === true;

      if (actionClear) {
        adminSavedApiKeyCache = null;
        writeLocalEncryptedVault(null);
        await writePbEncryptedSecret(null, admin.staffName, suToken);
        lastBalanceSnapshot = null;

        await recordPlusOneLog(
          {
            action: 'save_key',
            method: 'POST',
            endpoint: '/api/admin/plusone/key',
            reference: `KEY-CLEAR-${Date.now()}`,
            request: { action: 'clear' },
            responseStatus: 200,
            response: { cleared: true },
            durationMs: 0,
            ok: true,
          },
          suToken
        );

        const remaining = await resolvePlusOneApiKey(suToken);
        res.status(200).json({
          success: true,
          configured: Boolean(remaining.key),
          source: remaining.source,
          maskedKey: remaining.masked,
          message: remaining.key
            ? 'Saved key cleared. Falling back to environment PLUSONE_API_KEY.'
            : 'PlusOneData API Key cleared.',
        });
        return;
      }

      const rawKey = String(req.body?.apiKey ?? '').trim();
      if (!rawKey || rawKey.length < 8 || rawKey.length > 300) {
        res.status(400).json({
          success: false,
          message: 'Please paste a valid PlusOneData API Key.',
        });
        return;
      }

      // Verify the key immediately against PlusOneData before saving
      const started = Date.now();
      const verify = await callPlusOneApi({
        action: 'get_balance',
        method: 'GET',
        path: '/api/user/',
        reference: `KEY-VERIFY-${Date.now()}`,
        suToken,
        allowSchemeRetry: true,
        overrideApiKey: rawKey,
      });

      if (verify.invalidKey) {
        res.status(401).json({
          success: false,
          invalidKey: true,
          message: 'Invalid PlusOneData API Key - Check key and try again',
        });
        return;
      }

      // Save key encrypted on backend (in memory + encrypted local vault + PocketBase superuser-only collection)
      adminSavedApiKeyCache = rawKey;
      writeLocalEncryptedVault(rawKey);
      await writePbEncryptedSecret(rawKey, admin.staffName, suToken);

      const masked = maskApiKeyLast4(rawKey);
      let balance: number | null = null;
      let username = '';
      let accountName = 'PlusOneData';

      if (verify.ok && verify.data) {
        const balInfo = extractWalletBalanceFromPlusOnePayload(verify.data);
        balance = balInfo.balance;
        username = balInfo.username;
        accountName = balInfo.accountName;
        lastBalanceSnapshot = {
          balance,
          username,
          accountName,
          fetchedAt: new Date().toISOString(),
          invalidKey: false,
        };
      }

      await recordPlusOneLog(
        {
          action: 'save_key',
          method: 'POST',
          endpoint: '/api/admin/plusone/key',
          reference: `KEY-SAVE-${Date.now()}`,
          request: { maskedKey: masked, updatedBy: admin.staffName },
          responseStatus: 200,
          response: { saved: true, maskedKey: masked, verifiedLive: verify.ok, balance },
          durationMs: Date.now() - started,
          ok: true,
        },
        suToken
      );

      res.status(200).json({
        success: true,
        configured: true,
        source: 'admin_vault',
        maskedKey: masked,
        verifiedLive: verify.ok,
        balance,
        username,
        accountName,
        message: verify.ok
          ? `PlusOneData API Key (${masked}) verified & saved securely.`
          : `PlusOneData API Key (${masked}) saved securely. (${verify.error || 'Click Sync Plans to test.'})`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to save PlusOneData API Key.',
      });
    }
  });

  // ==================== 2. GET /api/admin/plusone/balance ====================

  app.get('/api/admin/plusone/balance', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      const resolved = await resolvePlusOneApiKey(suToken);
      const baseUrl = getValidatedPlusOneBaseUrl();
      const config = await loadProviderConfig(suToken);
      const livePlans = await loadLiveSyncedPlans(suToken);

      if (!resolved.key) {
        res.status(200).json({
          success: false,
          configured: false,
          invalidKey: false,
          source: 'none',
          maskedKey: '',
          baseUrl,
          balance: null,
          cachedPlansCount: livePlans.length,
          lastSyncedAt: config.lastSyncedAt,
          lastSyncedCount: config.lastSyncedCount,
          message: 'No PlusOneData API Key saved. Paste your key below to connect.',
        });
        return;
      }

      const ref = `P1BAL-${Date.now()}`;
      const apiRes = await callPlusOneApi({
        action: 'get_balance',
        method: 'GET',
        path: '/api/user/',
        reference: ref,
        suToken,
        allowSchemeRetry: true,
      });

      if (apiRes.invalidKey) {
        lastBalanceSnapshot = {
          balance: null,
          username: '',
          accountName: 'PlusOneData',
          fetchedAt: new Date().toISOString(),
          invalidKey: true,
          error: 'Invalid PlusOneData API Key - Check key and try again',
        };
        res.status(200).json({
          success: false,
          configured: true,
          invalidKey: true,
          source: resolved.source,
          maskedKey: resolved.masked,
          baseUrl,
          balance: null,
          cachedPlansCount: 0,
          lastSyncedAt: config.lastSyncedAt,
          lastSyncedCount: config.lastSyncedCount,
          message: 'Invalid PlusOneData API Key - Check key and try again',
        });
        return;
      }

      if (!apiRes.ok) {
        res.status(200).json({
          success: false,
          configured: true,
          invalidKey: false,
          source: resolved.source,
          maskedKey: resolved.masked,
          baseUrl,
          balance: lastBalanceSnapshot?.balance ?? null,
          fetchedAt: lastBalanceSnapshot?.fetchedAt ?? null,
          cachedPlansCount: livePlans.length,
          lastSyncedAt: config.lastSyncedAt,
          lastSyncedCount: config.lastSyncedCount,
          message: apiRes.error || 'Could not reach PlusOneData balance endpoint.',
        });
        return;
      }

      const balInfo = extractWalletBalanceFromPlusOnePayload(apiRes.data);
      lastBalanceSnapshot = {
        balance: balInfo.balance,
        username: balInfo.username,
        accountName: balInfo.accountName,
        fetchedAt: new Date().toISOString(),
        invalidKey: false,
      };

      const extracted = extractPlansFromPlusOnePayload(apiRes.data);
      if (extracted.length > 0) {
        cachedPlans = extracted;
        plansCachedAt = Date.now();
      }

      res.status(200).json({
        success: true,
        configured: true,
        invalidKey: false,
        source: resolved.source,
        maskedKey: resolved.masked,
        baseUrl,
        balance: balInfo.balance,
        username: balInfo.username,
        accountName: balInfo.accountName,
        cachedPlansCount: livePlans.length || cachedPlans.length,
        lastSyncedAt: config.lastSyncedAt,
        lastSyncedCount: config.lastSyncedCount,
        fetchedAt: lastBalanceSnapshot.fetchedAt,
        lowBalanceAlert: lastLowBalanceAlert,
        stalePlanAlert: lastStalePlanAlert,
        lowBalanceThreshold: LOW_PROVIDER_BALANCE_BANNER_THRESHOLD,
        isLowBalance: balInfo.balance !== null && balInfo.balance < LOW_PROVIDER_BALANCE_BANNER_THRESHOLD,
        lastSyncIdsCount: lastSyncIds.size,
        lastSyncIdsTimestamp,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to load PlusOneData balance.',
      });
    }
  });

  // ==================== 3. GET /api/data/plans (SINGLE SOURCE OF TRUTH: READS FROM `data_plans` DB ONLY) ====================

  app.get('/api/data/plans', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const resolved = await resolvePlusOneApiKey(suToken);
      const config = await loadProviderConfig(suToken);
      const includeInactive = String(req.query.includeInactive || '') === '1';
      const networkFilter = normalizeNetwork(String(req.query.network || ''));

      // ALWAYS read from `data_plans` database table (NEVER calls live PlusOneData API!)
      const dbPlans = await loadLiveSyncedPlans(suToken);

      const nowMs = Date.now();
      const enriched = dbPlans
        .map((p) => {
          const shownName = p.displayName || p.size;
          const health = getPlanHealthEntry(p);
          const lastSuccessMs = health?.lastSuccessAt ? new Date(health.lastSuccessAt).getTime() : 0;
          const succeededIn24h = Boolean(
            lastSuccessMs && Number.isFinite(lastSuccessMs) && nowMs - lastSuccessMs <= TWENTY_FOUR_HOURS_MS
          );
          const isAutoDisabled = Boolean(health?.autoDisabled);
          return {
            id: p.pbRecordId || p.id,
            pbRecordId: p.pbRecordId || p.id,
            network: p.network,
            size: shownName,
            displayName: shownName,
            providerOriginalName: p.providerOriginalName || p.size,
            isCustomName: Boolean(p.isCustomName),
            sizeMb: p.sizeMb,
            type: p.type,
            subtype: p.subtype || p.type,
            validity: p.validity || '30 Days',
            providerCost: roundNaira(p.providerCost),
            sellingPrice: roundNaira(p.sellingPrice),
            price: roundNaira(p.sellingPrice),
            isActive: p.isActive !== false && !isAutoDisabled,
            providerPlanId: p.providerPlanId || '',
            providerNetworkId: p.providerNetworkId || NETWORK_TO_ID[p.network],
            providerSynced: true,
            consecutiveInvalidFailures: health?.consecutiveInvalidFailures || 0,
            lastFailureError: health?.lastError || '',
            lastSuccessAt: health?.lastSuccessAt || null,
            succeededIn24h,
            autoDisabled: isAutoDisabled,
            autoDisabledReason: health?.autoDisabledReason || '',
          };
        })
        .filter((p) => p.providerCost > 0);

      const breakdown = buildDataTypesByNetwork(enriched);

      const filtered = enriched.filter((p) => {
        if (!includeInactive && !p.isActive) return false;
        if (!includeInactive && planHealthState.strict24hOnly && !p.succeededIn24h) return false;
        if (networkFilter && p.network !== networkFilter) return false;
        return true;
      });

      const latestPlanUpdatedAt =
        dbPlans.length > 0
          ? dbPlans.reduce(
              (latest, item) => (item.updatedAt && item.updatedAt > latest ? item.updatedAt : latest),
              ''
            ) || null
          : null;

      res.status(200).json({
        success: true,
        activeProvider: config.activeProvider,
        backupProvider: config.backupProvider,
        providerConfigured: Boolean(resolved.key),
        liveSynced: enriched.length > 0,
        lastSyncedAt: config.lastSyncedAt || latestPlanUpdatedAt,
        lastSyncedCount: enriched.length,
        lastSyncStatus: config.lastSyncStatus || (enriched.length > 0 ? 'success' : undefined),
        lastSyncError: config.lastSyncError,
        invalidKey: Boolean(lastBalanceSnapshot?.invalidKey),
        cachedAt: config.lastSyncedAt || latestPlanUpdatedAt,
        autoSyncIntervalHours: 0.5,
        autoSyncIntervalMinutes: 30,
        nextAutoSyncAt: nextAutoSyncAtIso,
        providerPlansCount: enriched.length,
        discoveredDataTypes: breakdown.discoveredDataTypes,
        dataTypesByNetwork: breakdown.dataTypesByNetwork,
        sme2Found: breakdown.sme2Found,
        strict24hOnly: Boolean(planHealthState.strict24hOnly),
        plans: filtered,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to load data plans.' });
    }
  });

  // ==================== 4. POST /api/admin/plusone/sync-plans (SAFE UPSERT ONLY — NEVER DELETES) ====================

  app.post('/api/admin/plusone/sync-plans', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const markupMode: PlusOneMarkupMode | undefined =
        req.body?.markupMode === 'fixed'
          ? 'fixed'
          : req.body?.markupMode === 'percent'
          ? 'percent'
          : undefined;
      const markupPercent = Number.isFinite(Number(req.body?.markupPercent))
        ? Math.max(0, Number(req.body.markupPercent))
        : undefined;
      const markupFixed = Number.isFinite(Number(req.body?.markupFixed))
        ? Math.max(0, Number(req.body.markupFixed))
        : undefined;
      const recalculateAllPrices = Boolean(req.body?.recalculateAllPrices);
      const resyncVariationIds = Boolean(req.body?.resyncVariationIds);
      const hardSync = Boolean(req.body?.hardSync || resyncVariationIds);
      const silent = Boolean(req.body?.silent);
      const force = Boolean(req.body?.force || hardSync);

      const result = await executeSafeUpsertSync({
        suToken,
        triggeredBy: admin.staffName,
        triggerSource: silent ? 'admin_login' : 'manual',
        markupMode,
        markupPercent,
        markupFixed,
        recalculateAllPrices,
        resyncVariationIds,
        hardSync,
        silent,
        force,
      });

      res.status(result.httpStatus).json(result.body);
    } catch (err: any) {
      const msg = err?.message || 'Failed to sync plans from PlusOneData.';
      res.status(500).json({ success: false, message: `PlusOneData Error: ${msg}` });
    }
  });

  app.post('/api/admin/plusone/hard-sync', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const result = await executeSafeUpsertSync({
        suToken,
        triggeredBy: admin.staffName,
        triggerSource: 'manual',
        resyncVariationIds: true,
        hardSync: true,
        force: true,
      });

      res.status(result.httpStatus).json(result.body);
    } catch (err: any) {
      const msg = err?.message || 'Failed to run Hard Sync from PlusOneData.';
      res.status(500).json({ success: false, message: `PlusOneData Error: ${msg}` });
    }
  });

  app.post('/api/admin/plusone/resync-variation-ids', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const result = await executeSafeUpsertSync({
        suToken,
        triggeredBy: admin.staffName,
        triggerSource: 'manual',
        resyncVariationIds: true,
        hardSync: true,
        force: true,
      });

      res.status(result.httpStatus).json(result.body);
    } catch (err: any) {
      const msg = err?.message || 'Failed to re-sync variation IDs from PlusOneData.';
      res.status(500).json({ success: false, message: `PlusOneData Error: ${msg}` });
    }
  });

  app.post('/api/admin/plusone/delete-invalid-plans', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const existingPlans = await loadLiveSyncedPlans(suToken, true);
      const nowMs = Date.now();

      // Collect all provider plan IDs that returned "invalid" in the last 24h (or explicitly known dead plan 224)
      const invalidIds = new Set<string>(['224']);
      for (const rec of Object.values(planHealthState.records)) {
        const pId = String(rec.providerPlanId || rec.planKey || '').trim();
        if (!pId) continue;
        const failedMs = rec.lastFailedAt ? new Date(rec.lastFailedAt).getTime() : 0;
        const failedRecently = Boolean(failedMs && nowMs - failedMs <= TWENTY_FOUR_HOURS_MS);
        if (
          rec.autoDisabled ||
          (failedRecently && isInvalidPlanProviderMessage(rec.lastError || ''))
        ) {
          invalidIds.add(pId);
        }
      }
      for (const entry of apiLogs) {
        const tsMs = entry.timestamp ? new Date(entry.timestamp).getTime() : 0;
        if (!tsMs || nowMs - tsMs > TWENTY_FOUR_HOURS_MS) continue;
        if (entry.action !== 'buy_data' && entry.action !== 'test_buy') continue;
        const errText = `${entry.error || ''} ${entry.rawResponse || ''}`;
        if (isInvalidPlanProviderMessage(errText)) {
          const vId = String(entry.variationIdSent || entry.request?.plan || '').trim();
          if (vId) invalidIds.add(vId);
        }
      }

      const toDelete = existingPlans.filter((p) => {
        const pId = String(p.providerPlanId || '').trim();
        if (!pId) return true;
        if (invalidIds.has(pId)) return true;
        if (lastSyncIds.size > 0 && !lastSyncIds.has(pId)) return true;
        return false;
      });

      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(suToken ? { Authorization: `Bearer ${suToken}` } : {}),
      };

      const deletedLabels: string[] = [];
      const deletedPlanRecordIds = new Set<string>();
      for (const dead of toDelete) {
        const recId = dead.pbRecordId || dead.id;
        deletedPlanRecordIds.add(dead.id);
        if (dead.pbRecordId) deletedPlanRecordIds.add(dead.pbRecordId);
        const pId = String(dead.providerPlanId || '').trim();
        deletedLabels.push(
          `${dead.network} ${dead.displayName || dead.size} (${dead.type} #${pId || 'none'})`
        );
        if (pId && planHealthState.records[pId]) {
          delete planHealthState.records[pId];
        }
        if (suToken && recId && !String(recId).startsWith('p1_')) {
          await fetch(`${pbBase}/api/collections/data_plans/records/${encodeURIComponent(recId)}`, {
            method: 'DELETE',
            headers: pbHeaders,
          }).catch(() => undefined);
        }
      }

      const remaining = existingPlans.filter(
        (p) => !deletedPlanRecordIds.has(p.id) && !(p.pbRecordId && deletedPlanRecordIds.has(p.pbRecordId))
      );

      if (toDelete.length > 0) {
        persistDiskPlanHealth();
        liveSyncedPlansCache = sortSyncedPlans(remaining);
        livePlansCacheFetchedAt = Date.now();
        if (remaining.length > 0) {
          writeLocalPlansBackup(remaining);
        }
        if (lastStalePlanAlert && invalidIds.has(lastStalePlanAlert.planId)) {
          lastStalePlanAlert = null;
        }
      }

      const currentCfg = await loadProviderConfig(suToken);
      const breakdown = buildDataTypesByNetwork(remaining);
      await saveProviderConfig(
        {
          ...currentCfg,
          lastSyncedCount: remaining.length,
          discoveredDataTypes: breakdown.discoveredDataTypes,
          dataTypesByNetwork: breakdown.dataTypesByNetwork,
          sme2Found: breakdown.sme2Found,
          updatedAt: new Date().toISOString(),
          updatedBy: admin.staffName,
        },
        suToken
      );

      await recordPlusOneLog(
        {
          action: 'delete_plan',
          method: 'POST',
          endpoint: '/api/admin/plusone/delete-invalid-plans',
          reference: `DEL-INV-${Date.now()}`,
          request: { invalidIdsChecked: Array.from(invalidIds), triggeredBy: admin.staffName },
          responseStatus: 200,
          response: {
            deletedCount: toDelete.length,
            deletedLabels,
            remainingPlansCount: remaining.length,
          },
          durationMs: 0,
          ok: true,
          plansCount: remaining.length,
        },
        suToken
      );

      res.status(200).json({
        success: true,
        deletedCount: toDelete.length,
        deletedLabels,
        remainingPlansCount: remaining.length,
        plans: remaining,
        message:
          toDelete.length > 0
            ? `Deleted ${toDelete.length} invalid/stale plan(s): ${deletedLabels.slice(0, 6).join(', ')}${
                deletedLabels.length > 6 ? '…' : ''
              }`
            : 'No invalid or stale plans found to delete.',
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to delete invalid plans.',
      });
    }
  });

  // ==================== 4A. COMPARE LIVE VARIATION IDs & FIX MISMATCHED IDs ====================

  const buildSemanticPlanKey = (net: string, type: string, sizeMb: number, sizeLabel: string) => {
    const cleanNet = String(net || '').trim().toUpperCase();
    const cleanType = String(type || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const mb = Number(sizeMb || 0);
    if (mb > 0) return `${cleanNet}|${cleanType}|${mb}mb`;
    const cleanSize = String(sizeLabel || '').trim().toLowerCase().replace(/[^a-z0-9.]/g, '');
    return `${cleanNet}|${cleanType}|${cleanSize}`;
  };

  app.get('/api/admin/plusone/compare-ids', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const localPlans = await loadLiveSyncedPlans(suToken);
      const liveFetch = await fetchLiveFromPlusOne(suToken);
      if (!liveFetch.ok) {
        res.status(liveFetch.invalidKey ? 401 : 502).json({
          success: false,
          message: liveFetch.error || 'Failed to fetch live PlusOneData catalog for comparison.',
        });
        return;
      }

      const liveByExactId = new Map<string, CachedPlusOnePlan>();
      const liveBySemantic = new Map<string, CachedPlusOnePlan>();
      for (const lp of liveFetch.plans) {
        liveByExactId.set(String(lp.providerPlanId).trim(), lp);
        const semKey = buildSemanticPlanKey(lp.network, lp.type, lp.sizeMb, lp.size);
        if (!liveBySemantic.has(semKey)) liveBySemantic.set(semKey, lp);
      }

      const comparisons: Record<
        string,
        {
          planId: string;
          variationIdSent: string;
          plusOneVariationId: string | null;
          plusOneName: string | null;
          plusOneCost: number | null;
          status: 'matched' | 'mismatch' | 'missing_live';
        }
      > = {};
      let matchedCount = 0;
      let mismatchCount = 0;
      let missingCount = 0;

      for (const local of localPlans) {
        const keyId = local.pbRecordId || local.id;
        const sentId = String(local.providerPlanId || '').trim();
        const exactMatch = sentId ? liveByExactId.get(sentId) : undefined;
        const semMatch = liveBySemantic.get(
          buildSemanticPlanKey(local.network, local.type, local.sizeMb, local.providerOriginalName || local.size)
        );

        if (semMatch && sentId && String(semMatch.providerPlanId).trim() !== sentId) {
          comparisons[keyId] = {
            planId: keyId,
            variationIdSent: sentId,
            plusOneVariationId: String(semMatch.providerPlanId).trim(),
            plusOneName: semMatch.providerOriginalName || semMatch.size,
            plusOneCost: semMatch.providerCost,
            status: 'mismatch',
          };
          mismatchCount++;
        } else if (exactMatch) {
          comparisons[keyId] = {
            planId: keyId,
            variationIdSent: sentId,
            plusOneVariationId: String(exactMatch.providerPlanId).trim(),
            plusOneName: exactMatch.providerOriginalName || exactMatch.size,
            plusOneCost: exactMatch.providerCost,
            status: 'matched',
          };
          matchedCount++;
        } else if (semMatch) {
          comparisons[keyId] = {
            planId: keyId,
            variationIdSent: sentId,
            plusOneVariationId: String(semMatch.providerPlanId).trim(),
            plusOneName: semMatch.providerOriginalName || semMatch.size,
            plusOneCost: semMatch.providerCost,
            status: sentId ? 'mismatch' : 'missing_live',
          };
          if (sentId) mismatchCount++;
          else missingCount++;
        } else {
          comparisons[keyId] = {
            planId: keyId,
            variationIdSent: sentId,
            plusOneVariationId: null,
            plusOneName: null,
            plusOneCost: null,
            status: 'missing_live',
          };
          missingCount++;
        }
      }

      res.status(200).json({
        success: true,
        checkedAt: new Date().toISOString(),
        liveCatalogCount: liveFetch.plans.length,
        matchedCount,
        mismatchCount,
        missingCount,
        comparisons,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to compare variation IDs.' });
    }
  });

  app.get('/api/admin/plusone/live-catalog', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const liveFetch = await fetchLiveFromPlusOne(suToken);
      if (!liveFetch.ok) {
        res.status(liveFetch.invalidKey ? 401 : 502).json({
          success: false,
          message: liveFetch.error || 'Failed to fetch live PlusOneData catalog.',
        });
        return;
      }

      res.status(200).json({
        success: true,
        fetchedAt: new Date().toISOString(),
        endpointUsed: liveFetch.endpointUsed,
        total: liveFetch.plans.length,
        discoveredDataTypes: liveFetch.parseStats.discoveredDataTypes,
        dataTypesByNetwork: liveFetch.parseStats.dataTypesByNetwork,
        plans: liveFetch.plans,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to load live PlusOneData catalog.' });
    }
  });

  app.post('/api/admin/plusone/fix-mismatched-ids', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const localPlans = await loadLiveSyncedPlans(suToken, true);
      const liveFetch = await fetchLiveFromPlusOne(suToken);
      if (!liveFetch.ok) {
        res.status(liveFetch.invalidKey ? 401 : 502).json({
          success: false,
          message: liveFetch.error || 'Failed to fetch live PlusOneData catalog.',
        });
        return;
      }

      const liveBySemantic = new Map<string, CachedPlusOnePlan>();
      const liveIds = new Set<string>();
      for (const lp of liveFetch.plans) {
        liveIds.add(String(lp.providerPlanId).trim());
        const semKey = buildSemanticPlanKey(lp.network, lp.type, lp.sizeMb, lp.size);
        if (!liveBySemantic.has(semKey)) liveBySemantic.set(semKey, lp);
      }

      const pbHeaders: Record<string, string> = suToken
        ? {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          }
        : {};

      const fixedPlans: Array<{ label: string; oldId: string; newId: string }> = [];
      const deactivatedStale: string[] = [];
      const nowIso = new Date().toISOString();

      for (const local of localPlans) {
        const recId = local.pbRecordId || local.id;
        const sentId = String(local.providerPlanId || '').trim();
        const semMatch = liveBySemantic.get(
          buildSemanticPlanKey(local.network, local.type, local.sizeMb, local.providerOriginalName || local.size)
        );
        if (semMatch && String(semMatch.providerPlanId).trim() !== sentId) {
          const newId = String(semMatch.providerPlanId).trim();
          fixedPlans.push({
            label: `${local.network} ${local.displayName || local.size} (${local.type})`,
            oldId: sentId || 'none',
            newId,
          });
          local.providerPlanId = newId;
          local.providerCost = semMatch.providerCost;
          if (suToken && recId) {
            await fetch(`${pbBase}/api/collections/data_plans/records/${encodeURIComponent(recId)}`, {
              method: 'PATCH',
              headers: pbHeaders,
              body: JSON.stringify({
                provider_plan_id: newId,
                provider_cost: semMatch.providerCost,
                updated_at: nowIso,
              }),
            }).catch(() => undefined);
          }
        } else if (!semMatch && sentId && !liveIds.has(sentId) && local.isActive) {
          const label = `${local.network} ${local.displayName || local.size} (${local.type}) #${sentId}`;
          deactivatedStale.push(label);
          local.isActive = false;
          if (planHealthState.records[sentId]) {
            planHealthState.records[sentId].autoDisabled = true;
            planHealthState.records[sentId].autoDisabledReason = 'Disabled - Invalid ID';
          }
          if (suToken && recId) {
            await fetch(`${pbBase}/api/collections/data_plans/records/${encodeURIComponent(recId)}`, {
              method: 'PATCH',
              headers: pbHeaders,
              body: JSON.stringify({ is_active: false, updated_at: nowIso }),
            }).catch(() => undefined);
          }
        }
      }

      persistDiskPlanHealth();
      liveSyncedPlansCache = localPlans;
      livePlansCacheFetchedAt = Date.now();
      writeLocalPlansBackup(localPlans);

      res.status(200).json({
        success: true,
        fixedCount: fixedPlans.length,
        deactivatedStaleCount: deactivatedStale.length,
        fixedPlans,
        deactivatedStale,
        message:
          fixedPlans.length > 0 || deactivatedStale.length > 0
            ? `Fixed ${fixedPlans.length} mismatched ID(s) and disabled ${deactivatedStale.length} removed plan(s).`
            : 'All variation IDs already match PlusOneData live catalog.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to fix mismatched IDs.' });
    }
  });

  app.post('/api/admin/plusone/strict-24h-filter', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const enabled = Boolean(req.body?.enabled);
      planHealthState.strict24hOnly = enabled;
      persistDiskPlanHealth();
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) {
        void writePbSetting(PLUSONE_PLAN_HEALTH_KEY, planHealthState, suToken, admin.staffName).catch(
          () => undefined
        );
      }
      res.status(200).json({
        success: true,
        strict24hOnly: enabled,
        message: enabled
          ? 'Strict 24h mode ON: Buy Data now shows only plans that succeeded in the last 24 hours.'
          : 'Strict 24h mode OFF: Buy Data shows all active healthy plans (auto-disabled invalid plans stay hidden).',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to update setting.' });
    }
  });

  // ==================== 4C. POST /api/admin/plusone/test-buy (LIVE ADMIN DIAGNOSTIC) ====================

  app.post('/api/admin/plusone/test-buy', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const requestedPlanId = String(req.body?.planId || '').trim();
      const mode: 'selected' | 'smallest' = req.body?.mode === 'smallest' ? 'smallest' : 'selected';
      const phoneCheck = formatNigerianPhoneForPlusOne(req.body?.phone || '08160832064');
      if (!phoneCheck.valid) {
        res.status(400).json({
          success: false,
          message: 'Enter a valid 11-digit Nigerian phone number (e.g. 08160832064).',
        });
        return;
      }

      const allPlans = await loadLiveSyncedPlans(suToken);
      const selectedPlan = allPlans.find(
        (p) =>
          p.id === requestedPlanId ||
          p.pbRecordId === requestedPlanId ||
          p.providerPlanId === requestedPlanId
      );
      if (!selectedPlan) {
        res.status(404).json({ success: false, message: 'Selected data plan not found.' });
        return;
      }

      let targetPlan = selectedPlan;
      if (mode === 'smallest') {
        const candidates = allPlans
          .filter(
            (p) =>
              p.network === selectedPlan.network &&
              p.type.toLowerCase() === selectedPlan.type.toLowerCase() &&
              p.providerPlanId &&
              p.isActive !== false &&
              p.providerCost > 0
          )
          .sort((a, b) => a.providerCost - b.providerCost);
        if (candidates.length > 0) targetPlan = candidates[0];
      }

      const providerPlanId = String(targetPlan.providerPlanId || '').trim();
      const providerNetworkId = Number(targetPlan.providerNetworkId || NETWORK_TO_ID[targetPlan.network]);
      const planNumeric = /^\d+$/.test(providerPlanId) ? Number(providerPlanId) : providerPlanId;
      const testRef = `NZ-TEST-${Date.now().toString(36).toUpperCase()}`;
      const buyPayload = {
        network: providerNetworkId,
        mobile_number: phoneCheck.local11,
        plan: planNumeric,
        Ported_number: true,
        ident: testRef,
      };

      const providerRes = await callPlusOneApi({
        action: 'test_buy',
        method: 'POST',
        path: '/api/data/',
        reference: testRef,
        body: buyPayload,
        suToken,
        allowSchemeRetry: false,
        logMeta: {
          userId: admin.staffId,
          userName: `${admin.staffName} (Admin Test)`,
          phoneRaw: phoneCheck.rawInput,
          phoneSent: phoneCheck.local11,
          planName: `${targetPlan.network} ${targetPlan.displayName || targetPlan.size}`,
          planIdSent: targetPlan.pbRecordId || targetPlan.id,
          variationIdSent: providerPlanId,
          networkSent: `${targetPlan.network} (${providerNetworkId})`,
          dataTypeSent: targetPlan.type,
          amountSent: targetPlan.sellingPrice,
          providerCost: targetPlan.providerCost,
        },
      });

      const outcome =
        providerRes.status !== null
          ? interpretPlusOnePurchaseOutcome(providerRes.status, providerRes.data)
          : { state: 'failed' as const, message: 'No response from provider - Timeout after 30s' };

      const pbHeaders: Record<string, string> | undefined = suToken
        ? {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          }
        : undefined;

      if (outcome.state === 'success') {
        recordPlanHealthOutcome({
          pbRecordId: targetPlan.pbRecordId || targetPlan.id,
          providerPlanId,
          ok: true,
          pbHeaders,
          suToken,
        });
      } else if (outcome.state === 'failed') {
        const providerMsg = String(outcome.message || providerRes.error || '');
        recordPlanHealthOutcome({
          pbRecordId: targetPlan.pbRecordId || targetPlan.id,
          providerPlanId,
          ok: false,
          errorMessage: providerMsg,
          pbHeaders,
          suToken,
        });
      }

      res.status(200).json({
        success: outcome.state === 'success',
        reference: testRef,
        httpStatus: providerRes.status,
        durationMs: providerRes.durationMs,
        planSent: {
          id: targetPlan.pbRecordId || targetPlan.id,
          network: targetPlan.network,
          type: targetPlan.type,
          size: targetPlan.displayName || targetPlan.size,
          variationId: providerPlanId,
          providerCost: targetPlan.providerCost,
          sellingPrice: targetPlan.sellingPrice,
        },
        phoneRaw: phoneCheck.rawInput,
        phoneSent: phoneCheck.local11,
        requestPayload: buyPayload,
        rawResponse: providerRes.rawResponse || JSON.stringify(providerRes.data ?? null),
        parsedResponse: providerRes.data,
        providerMessage:
          outcome.message ||
          providerRes.error ||
          (providerRes.status === null
            ? 'No response from provider - Timeout after 30s'
            : `HTTP ${providerRes.status}`),
        isInvalidPlan: isInvalidPlanProviderMessage(outcome.message || providerRes.error || ''),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Test Buy failed unexpectedly.' });
    }
  });

  // ==================== 4D. DEBUG 500MB (LIVE FETCH_PLANS VS LOCAL DB — ZERO LOCAL FALLBACK FOR BUY) ====================

  type LiveRaw500Plan = {
    livePlanId: string;
    name: string;
    size: string;
    type: string;
    price: string;
    displayPrice: string;
    validityDays: string;
    priceType: string;
    networkId: number | string;
    networkName: string;
    rawFields: Record<string, any>;
  };

  type LiveNetworkMapRow = {
    network: string;
    liveId: number | string;
    configuredId: number | null;
    match: boolean;
  };

  const fetchRawLivePlansFor500Debug = async (suToken: string | null) => {
    const ref = `DBG500-${Date.now()}`;
    const balRes = await callPlusOneApi({
      action: 'get_balance',
      method: 'GET',
      path: '/api/user/',
      reference: `${ref}-BAL`,
      suToken,
      allowSchemeRetry: true,
      skipLog: true,
    });
    const balanceInfo =
      balRes.ok && balRes.data ? extractWalletBalanceFromPlusOnePayload(balRes.data) : null;

    const plansRes = await callPlusOneApi({
      action: 'fetch_plans',
      method: 'GET',
      path: '/api/data/plans/',
      reference: `${ref}-PLANS`,
      suToken,
      allowSchemeRetry: true,
    });

    const liveMtn500: LiveRaw500Plan[] = [];
    const liveNetworks: LiveNetworkMapRow[] = [];
    const rootData = Array.isArray(plansRes.data?.data)
      ? plansRes.data.data
      : Array.isArray(plansRes.data)
      ? plansRes.data
      : [];

    for (const netNode of rootData) {
      if (!netNode || typeof netNode !== 'object') continue;
      const liveNetId = netNode.id ?? netNode.network_id ?? '';
      const liveNetName = String(netNode.name ?? netNode.network ?? '').trim();
      const normalized = normalizeNetwork(liveNetName) || normalizeNetwork(liveNetId);
      const configuredId = normalized ? NETWORK_TO_ID[normalized] : null;
      liveNetworks.push({
        network: normalized || liveNetName || `ID ${liveNetId}`,
        liveId: liveNetId,
        configuredId,
        match: configuredId !== null && String(configuredId) === String(liveNetId),
      });

      const isMtn =
        normalized === 'MTN' ||
        liveNetName.toUpperCase().includes('MTN') ||
        String(liveNetId) === '1';
      if (!isMtn) continue;

      const plansObj = netNode.plans && typeof netNode.plans === 'object' ? netNode.plans : null;
      if (plansObj && !Array.isArray(plansObj)) {
        for (const [typeBucket, list] of Object.entries(plansObj)) {
          if (!Array.isArray(list)) continue;
          for (const rawItem of list) {
            if (!rawItem || typeof rawItem !== 'object') continue;
            const label = `${rawItem.name ?? ''} ${rawItem.size ?? ''} ${rawItem.plan ?? ''}`;
            if (!/500\s*mb|\b500\.0\s*mb|\b500\b/i.test(label)) continue;
            liveMtn500.push({
              livePlanId: String(rawItem.id ?? rawItem.plan_id ?? rawItem.dataplan_id ?? '').trim(),
              name: String(rawItem.name ?? rawItem.plan ?? ''),
              size: String(rawItem.size ?? rawItem.name ?? ''),
              type: String(rawItem.type ?? rawItem.plan_type ?? typeBucket).trim(),
              price: String(rawItem.price ?? rawItem.plan_amount ?? rawItem.amount ?? ''),
              displayPrice: String(rawItem.display_price ?? ''),
              validityDays: String(rawItem.validity_days ?? rawItem.month_validate ?? ''),
              priceType: String(rawItem.price_type ?? ''),
              networkId: liveNetId,
              networkName: liveNetName || 'MTN',
              rawFields: rawItem,
            });
          }
        }
      } else if (Array.isArray(netNode.plans)) {
        for (const rawItem of netNode.plans) {
          if (!rawItem || typeof rawItem !== 'object') continue;
          const label = `${rawItem.name ?? ''} ${rawItem.size ?? ''} ${rawItem.plan ?? ''}`;
          if (!/500\s*mb|\b500\.0\s*mb|\b500\b/i.test(label)) continue;
          liveMtn500.push({
            livePlanId: String(rawItem.id ?? rawItem.plan_id ?? rawItem.dataplan_id ?? '').trim(),
            name: String(rawItem.name ?? rawItem.plan ?? ''),
            size: String(rawItem.size ?? rawItem.name ?? ''),
            type: String(rawItem.type ?? rawItem.plan_type ?? 'Data').trim(),
            price: String(rawItem.price ?? rawItem.plan_amount ?? rawItem.amount ?? ''),
            displayPrice: String(rawItem.display_price ?? ''),
            validityDays: String(rawItem.validity_days ?? rawItem.month_validate ?? ''),
            priceType: String(rawItem.price_type ?? ''),
            networkId: liveNetId,
            networkName: liveNetName || 'MTN',
            rawFields: rawItem,
          });
        }
      }
    }

    return {
      ok: plansRes.ok,
      httpStatus: plansRes.status,
      error: plansRes.error,
      endpointUsed: plansRes.fullUrl,
      balance: balanceInfo?.balance ?? null,
      balanceError: balRes.ok ? null : balRes.error || null,
      liveNetworks,
      liveMtn500,
    };
  };

  app.get('/api/admin/plusone/debug-500mb', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const [live, localAll] = await Promise.all([
        fetchRawLivePlansFor500Debug(suToken),
        loadLiveSyncedPlans(suToken, true),
      ]);

      const localMtn500 = localAll.filter(
        (p) =>
          p.network === 'MTN' &&
          /500/i.test(`${p.size || ''} ${p.displayName || ''} ${p.providerOriginalName || ''}`)
      );

      // Build side-by-side comparison keyed by normalized plan type
      const normalizeTypeKey = (t: string) =>
        String(t || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

      const usedLocalIds = new Set<string>();
      const comparisonRows: Array<{
        type: string;
        localRecordId: string;
        localPlanId: string;
        livePlanId: string;
        isSame: boolean;
        statusLabel: string;
        liveNetworkId: number | string;
        localNetworkId: number | string;
        livePrice: string;
        liveDisplayPrice: string;
        localCost: number | null;
        localSell: number | null;
        localIsActive: boolean | null;
        liveRaw: Record<string, any> | null;
      }> = [];

      for (const lp of live.liveMtn500) {
        const tKey = normalizeTypeKey(lp.type);
        const matchLocal = localMtn500.find(
          (loc) =>
            !usedLocalIds.has(loc.id) &&
            (normalizeTypeKey(loc.type) === tKey || normalizeTypeKey(loc.subtype || '') === tKey)
        );
        if (matchLocal) usedLocalIds.add(matchLocal.id);
        const localPlanId = String(matchLocal?.providerPlanId || '').trim();
        const isSame = Boolean(localPlanId && lp.livePlanId && localPlanId === lp.livePlanId);
        comparisonRows.push({
          type: lp.type,
          localRecordId: matchLocal ? matchLocal.pbRecordId || matchLocal.id : '',
          localPlanId: localPlanId || 'MISSING',
          livePlanId: lp.livePlanId || 'MISSING',
          isSame,
          statusLabel: isSame ? 'YES - MATCH' : 'MISMATCH - This is why it fails',
          liveNetworkId: lp.networkId,
          localNetworkId: matchLocal?.providerNetworkId ?? 'MISSING',
          livePrice: lp.price,
          liveDisplayPrice: lp.displayPrice,
          localCost: matchLocal ? matchLocal.providerCost : null,
          localSell: matchLocal ? matchLocal.sellingPrice : null,
          localIsActive: matchLocal ? matchLocal.isActive !== false : null,
          liveRaw: lp.rawFields,
        });
      }

      // Include any extra local MTN 500MB rows that are NOT in the live response
      for (const loc of localMtn500) {
        if (usedLocalIds.has(loc.id)) continue;
        comparisonRows.push({
          type: loc.type,
          localRecordId: loc.pbRecordId || loc.id,
          localPlanId: String(loc.providerPlanId || 'MISSING'),
          livePlanId: 'NOT ON LIVE',
          isSame: false,
          statusLabel: 'MISMATCH - This is why it fails',
          liveNetworkId: '—',
          localNetworkId: loc.providerNetworkId ?? 'MISSING',
          livePrice: '—',
          liveDisplayPrice: '—',
          localCost: loc.providerCost,
          localSell: loc.sellingPrice,
          localIsActive: loc.isActive !== false,
          liveRaw: null,
        });
      }

      res.status(200).json({
        success: live.ok,
        checkedAt: new Date().toISOString(),
        endpointUsed: live.endpointUsed,
        httpStatus: live.httpStatus,
        error: live.error || null,
        balance: live.balance,
        balanceError: live.balanceError,
        networkMapping: live.liveNetworks,
        configuredNetworkToId: NETWORK_TO_ID,
        liveMtn500Plans: live.liveMtn500,
        localMtn500Plans: localMtn500,
        comparisonRows,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to run live Debug 500MB check.',
      });
    }
  });

  app.post('/api/admin/plusone/debug-500mb/test-buy', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const phoneCheck = formatNigerianPhoneForPlusOne(req.body?.phone || '08160832064');
      if (!phoneCheck.valid) {
        res.status(400).json({
          success: false,
          message: 'Enter a valid 11-digit Nigerian phone number (e.g. 08160832064).',
        });
        return;
      }

      const requestedLivePlanId = String(req.body?.livePlanId || '').trim();
      const requestedType = String(req.body?.livePlanType || '').trim().toLowerCase();
      const strategyInput = String(req.body?.strategy || 'auto_probe').trim();

      // STRICT: Always fetch LIVE from PlusOneData — NEVER read plan ID from local DB!
      const live = await fetchRawLivePlansFor500Debug(suToken);
      if (!live.ok || live.liveMtn500.length === 0) {
        res.status(502).json({
          success: false,
          message:
            live.error || 'Could not find any live MTN 500MB plan from PlusOneData FETCH_PLANS.',
        });
        return;
      }

      let targetLive =
        (requestedLivePlanId
          ? live.liveMtn500.find((p) => p.livePlanId === requestedLivePlanId)
          : undefined) ||
        (requestedType
          ? live.liveMtn500.find((p) => p.type.toLowerCase() === requestedType)
          : undefined) ||
        live.liveMtn500.find((p) => p.type.toLowerCase().includes('share')) ||
        live.liveMtn500.find((p) => p.type.toLowerCase().includes('gifting')) ||
        live.liveMtn500[0];

      if (!targetLive || !targetLive.livePlanId) {
        res.status(404).json({
          success: false,
          message: 'Requested live MTN 500MB plan ID was not returned by FETCH_PLANS.',
        });
        return;
      }

      const liveIdNumeric = /^\d+$/.test(targetLive.livePlanId)
        ? Number(targetLive.livePlanId)
        : targetLive.livePlanId;
      const liveNetNumeric = /^\d+$/.test(String(targetLive.networkId))
        ? Number(targetLive.networkId)
        : 1;

      const buildPayloadForStrategy = (
        strat: 'standard' | 'network_string' | 'plan_and_variation_id' | 'all_id_fields',
        ident: string
      ): Record<string, any> => {
        if (strat === 'network_string') {
          return {
            network: 'MTN',
            mobile_number: phoneCheck.local11,
            plan: liveIdNumeric,
            Ported_number: true,
            ident,
          };
        }
        if (strat === 'plan_and_variation_id') {
          return {
            network: liveNetNumeric,
            mobile_number: phoneCheck.local11,
            plan: liveIdNumeric,
            variation_id: liveIdNumeric,
            Ported_number: true,
            ident,
          };
        }
        if (strat === 'all_id_fields') {
          return {
            network: liveNetNumeric,
            mobile_number: phoneCheck.local11,
            plan: liveIdNumeric,
            variation_id: liveIdNumeric,
            data_plan: liveIdNumeric,
            Ported_number: true,
            ident,
          };
        }
        return {
          network: liveNetNumeric,
          mobile_number: phoneCheck.local11,
          plan: liveIdNumeric,
          Ported_number: true,
          ident,
        };
      };

      const strategies: Array<'standard' | 'network_string' | 'plan_and_variation_id' | 'all_id_fields'> =
        strategyInput === 'auto_probe'
          ? ['standard', 'network_string', 'plan_and_variation_id', 'all_id_fields']
          : strategyInput === 'network_string' ||
            strategyInput === 'plan_and_variation_id' ||
            strategyInput === 'all_id_fields' ||
            strategyInput === 'standard'
          ? [strategyInput]
          : ['standard'];

      const strategyLabels: Record<string, string> = {
        standard: 'Standard (network: numeric ID, plan: liveId)',
        network_string: 'String Network (network: "MTN", plan: liveId)',
        plan_and_variation_id: 'Dual ID (plan + variation_id = liveId)',
        all_id_fields: 'All ID Fields (plan + variation_id + data_plan = liveId)',
      };

      const attempts: Array<{
        strategy: string;
        label: string;
        reference: string;
        requestPayload: Record<string, any>;
        httpStatus: number | null;
        durationMs: number;
        succeeded: boolean;
        extractedError: string;
        rawResponse: string;
        parsedResponse: any;
      }> = [];

      let anySucceeded = false;
      for (const strat of strategies) {
        const testRef = `NZ-DBG500-${strat.slice(0, 4).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
        const payload = buildPayloadForStrategy(strat, testRef);

        const apiRes = await callPlusOneApi({
          action: 'test_buy',
          method: 'POST',
          path: '/api/data/',
          reference: testRef,
          body: payload,
          suToken,
          allowSchemeRetry: false,
          logMeta: {
            userId: admin.staffId,
            userName: `${admin.staffName} (Debug 500MB - ${strat})`,
            phoneRaw: phoneCheck.rawInput,
            phoneSent: phoneCheck.local11,
            planName: `MTN 500MB LIVE (${targetLive.type})`,
            planIdSent: `LIVE_ONLY:${targetLive.livePlanId}`,
            variationIdSent: targetLive.livePlanId,
            networkSent: `${payload.network}`,
            dataTypeSent: targetLive.type,
            amountSent: Number(targetLive.displayPrice || targetLive.price || 0),
            providerCost: Number(targetLive.price || 0),
          },
        });

        const outcome =
          apiRes.status !== null
            ? interpretPlusOnePurchaseOutcome(apiRes.status, apiRes.data)
            : {
                state: 'failed' as const,
                message: 'No response from provider - Timeout after 30s',
              };

        const succeeded = outcome.state === 'success';
        attempts.push({
          strategy: strat,
          label: strategyLabels[strat] || strat,
          reference: testRef,
          requestPayload: payload,
          httpStatus: apiRes.status,
          durationMs: apiRes.durationMs,
          succeeded,
          extractedError: outcome.message || apiRes.error || '',
          rawResponse: apiRes.rawResponse || JSON.stringify(apiRes.data ?? null),
          parsedResponse: apiRes.data,
        });

        // CRITICAL: Stop immediately on first success or pending so we NEVER double-buy!
        if (succeeded || outcome.state === 'pending') {
          anySucceeded = succeeded;
          break;
        }
      }

      res.status(200).json({
        success: anySucceeded,
        source: 'LIVE_FETCH_PLANS_ONLY',
        phoneSent: phoneCheck.local11,
        livePlanUsed: targetLive,
        attempts,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Debug 500MB live test buy failed.',
      });
    }
  });

  // ==================== 4B. DELETE /api/admin/plusone/plans/:id (EXPLICIT MANUAL ADMIN DELETE ONLY) ====================

  app.delete('/api/admin/plusone/plans/:id', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }

      const planId = String(req.params.id || '').trim();
      if (!planId || !/^[a-zA-Z0-9_-]{3,80}$/.test(planId)) {
        res.status(400).json({ success: false, message: 'Invalid plan ID.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const headers: Record<string, string> = { Accept: 'application/json' };
      if (suToken) headers.Authorization = `Bearer ${suToken}`;

      const delRes = await fetch(
        `${pbBase}/api/collections/data_plans/records/${encodeURIComponent(planId)}`,
        { method: 'DELETE', headers }
      );

      if (!delRes.ok && delRes.status !== 404) {
        const errText = await delRes.text().catch(() => '');
        res.status(500).json({
          success: false,
          message: `Failed to delete plan (${delRes.status}): ${errText.slice(0, 120)}`,
        });
        return;
      }

      const refreshedPlans = await loadLiveSyncedPlans(suToken, true);
      const current = await loadProviderConfig(suToken);
      const breakdown = buildDataTypesByNetwork(refreshedPlans);
      await saveProviderConfig(
        {
          ...current,
          lastSyncedCount: refreshedPlans.length,
          discoveredDataTypes: breakdown.discoveredDataTypes,
          dataTypesByNetwork: breakdown.dataTypesByNetwork,
          sme2Found: breakdown.sme2Found,
          updatedAt: new Date().toISOString(),
          updatedBy: admin.staffName,
        },
        suToken
      );

      await recordPlusOneLog(
        {
          action: 'delete_plan',
          method: 'DELETE',
          endpoint: `/api/admin/plusone/plans/${planId}`,
          reference: `DEL-${Date.now()}`,
          request: { planId, deletedBy: admin.staffName },
          responseStatus: 200,
          response: { deletedId: planId, remainingPlans: refreshedPlans.length },
          durationMs: 0,
          ok: true,
          plansCount: refreshedPlans.length,
        },
        suToken
      );

      res.status(200).json({
        success: true,
        deletedId: planId,
        plansCount: refreshedPlans.length,
        plans: refreshedPlans,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to delete plan.' });
    }
  });

  // ==================== 5. GET & POST /api/admin/plusone/config ====================

  app.get('/api/admin/plusone/config', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      const resolved = await resolvePlusOneApiKey(suToken);
      const config = await loadProviderConfig(suToken);
      const livePlans = await loadLiveSyncedPlans(suToken);

      res.status(200).json({
        success: true,
        configured: Boolean(resolved.key),
        source: resolved.source,
        maskedKey: resolved.masked,
        baseUrl: getValidatedPlusOneBaseUrl(),
        config,
        cachedPlansCount: livePlans.length,
        cachedAt: config.lastSyncedAt,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to read provider config.' });
    }
  });

  app.post('/api/admin/plusone/config', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);
      const current = await loadProviderConfig(suToken);

      const nextProvider =
        req.body?.activeProvider === 'manual'
          ? 'manual'
          : req.body?.activeProvider === 'plusonedata'
          ? 'plusonedata'
          : current.activeProvider;

      const markupMode: PlusOneMarkupMode =
        req.body?.markupMode === 'fixed'
          ? 'fixed'
          : req.body?.markupMode === 'percent'
          ? 'percent'
          : current.markupMode;

      const markupPercent = Number.isFinite(Number(req.body?.markupPercent))
        ? Math.max(0, Number(req.body.markupPercent))
        : current.markupPercent;

      const markupFixed = Number.isFinite(Number(req.body?.markupFixed))
        ? Math.max(0, Number(req.body.markupFixed))
        : current.markupFixed;

      const livePlans = await loadLiveSyncedPlans(suToken, true);
      let livePlansMutated = false;
      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(suToken ? { Authorization: `Bearer ${suToken}` } : {}),
      };

      // Single plan override update -> persists directly to `data_plans` table
      if (typeof req.body?.planId === 'string' && req.body.planId.trim()) {
        const pid = req.body.planId.trim();
        const idx = livePlans.findIndex((p) => p.id === pid || p.pbRecordId === pid);
        if (idx >= 0) {
          const target = livePlans[idx];
          const patchPayload: Record<string, any> = {
            updated_at: new Date().toISOString(),
          };
          const coreFallbackPayload: Record<string, any> = {
            updated_at: patchPayload.updated_at,
          };

          if (req.body.displayName !== undefined) {
            const cleanDisplay = String(req.body.displayName || '').trim();
            if (cleanDisplay) {
              const origName = target.providerOriginalName || target.size;
              const isCustom =
                req.body.isCustomName !== undefined ? Boolean(req.body.isCustomName) : true;
              const nextSizeMb = parseSizeToMb(cleanDisplay) || target.sizeMb;
              target.displayName = cleanDisplay;
              target.size = cleanDisplay;
              target.sizeMb = nextSizeMb;
              target.isCustomName = isCustom;
              target.providerOriginalName = origName;
              patchPayload.display_name = cleanDisplay;
              patchPayload.is_custom_name = isCustom;
              patchPayload.provider_original_name = origName;
              patchPayload.size = cleanDisplay;
              patchPayload.size_mb = nextSizeMb;
              coreFallbackPayload.size = cleanDisplay;
              coreFallbackPayload.size_mb = nextSizeMb;

              await ensureDataPlansCollectionSchema(suToken);
              await saveCustomPlanNameEntry(
                {
                  recordId: target.pbRecordId || target.id,
                  network: target.network,
                  providerPlanId: target.providerPlanId,
                  displayName: cleanDisplay,
                  providerOriginalName: origName,
                  isCustomName: isCustom,
                },
                suToken,
                admin.staffName
              );
            }
          }
          if (req.body.providerPlanId !== undefined) {
            target.providerPlanId = String(req.body.providerPlanId || '').trim();
            patchPayload.provider_plan_id = target.providerPlanId;
          }
          if (req.body.providerNetworkId !== undefined) {
            const nid = Number(req.body.providerNetworkId);
            if (Number.isFinite(nid) && nid >= 1 && nid <= 10) {
              target.providerNetworkId = nid;
              patchPayload.provider_network_id = nid;
            }
          }
          if (req.body.providerCost !== undefined) {
            const cost = Number(req.body.providerCost);
            if (Number.isFinite(cost) && cost >= 0) {
              target.providerCost = roundNaira(cost);
              patchPayload.provider_cost = target.providerCost;
              coreFallbackPayload.provider_cost = target.providerCost;
            }
          }
          if (req.body.sellingPrice !== undefined) {
            const sell = Number(req.body.sellingPrice);
            if (Number.isFinite(sell) && sell > 0) {
              target.sellingPrice = roundNaira(sell);
              patchPayload.selling_price = target.sellingPrice;
              coreFallbackPayload.selling_price = target.sellingPrice;
            }
          }
          if (req.body.isActive !== undefined) {
            target.isActive = Boolean(req.body.isActive);
            patchPayload.is_active = target.isActive;
            coreFallbackPayload.is_active = target.isActive;
          }
          if (req.body.validity !== undefined) {
            target.validity = String(req.body.validity || '30 Days').trim();
            patchPayload.validity = target.validity;
            coreFallbackPayload.validity = target.validity;
          }
          if (req.body.type !== undefined) {
            target.type = normalizePlanType(req.body.type);
            patchPayload.type = target.type;
            coreFallbackPayload.type = target.type;
            await ensureDataPlansCollectionSchema(suToken, [target.type]);
          }
          if (req.body.subtype !== undefined) {
            target.subtype = String(req.body.subtype || target.type).trim();
            patchPayload.subtype = target.subtype;
          }

          const targetId = target.pbRecordId || target.id;
          const patchRes = await fetch(
            `${pbBase}/api/collections/data_plans/records/${encodeURIComponent(targetId)}`,
            {
              method: 'PATCH',
              headers: pbHeaders,
              body: JSON.stringify(patchPayload),
            }
          ).catch(() => null);

          if (!patchRes || !patchRes.ok) {
            await fetch(
              `${pbBase}/api/collections/data_plans/records/${encodeURIComponent(targetId)}`,
              {
                method: 'PATCH',
                headers: pbHeaders,
                body: JSON.stringify(coreFallbackPayload),
              }
            ).catch(() => undefined);
          }

          livePlansMutated = true;
        }
      }

      // Optional: apply markup to all saved plans in `data_plans` immediately
      if (req.body?.applyMarkupNow === true && livePlans.length > 0) {
        const nowIso = new Date().toISOString();
        const PB_BATCH_SIZE = 10;
        for (let i = 0; i < livePlans.length; i += PB_BATCH_SIZE) {
          const chunk = livePlans.slice(i, i + PB_BATCH_SIZE);
          await Promise.all(
            chunk.map(async (plan) => {
              const newSell = computeAutoSellingPrice(
                plan.providerCost,
                markupMode,
                markupPercent,
                markupFixed
              );
              plan.sellingPrice = newSell;
              plan.updatedAt = nowIso;
              const targetId = plan.pbRecordId || plan.id;
              await fetch(
                `${pbBase}/api/collections/data_plans/records/${encodeURIComponent(targetId)}`,
                {
                  method: 'PATCH',
                  headers: pbHeaders,
                  body: JSON.stringify({ selling_price: newSell, updated_at: nowIso }),
                }
              ).catch(() => undefined);
            })
          );
        }
        livePlansMutated = true;
      }

      const refreshedPlans = livePlansMutated ? await loadLiveSyncedPlans(suToken, true) : livePlans;
      const saved = await saveProviderConfig(
        {
          ...current,
          activeProvider: nextProvider,
          backupProvider: 'manual',
          markupMode,
          markupPercent,
          markupFixed,
          lastSyncedCount: refreshedPlans.length,
          updatedAt: new Date().toISOString(),
          updatedBy: admin.staffName,
          planMappings: {},
        },
        suToken
      );

      res.status(200).json({
        success: true,
        config: saved,
        plans: livePlansMutated ? refreshedPlans : undefined,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to update provider config.' });
    }
  });

  // ==================== 6. GET /api/admin/plusone/logs ====================

  app.get('/api/admin/plusone/logs', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }

      const limit = Math.min(250, Math.max(10, Number(req.query.limit || 120) || 120));
      const actionFilter = String(req.query.action || '').trim().toLowerCase();
      const statusFilter = String(req.query.status || '').trim().toLowerCase();
      const searchQ = String(req.query.q || '').trim().toLowerCase();
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      const merged: PlusOneApiLogEntry[] = [...apiLogs];
      const seenRefs = new Set<string>(apiLogs.map((l) => `${l.reference}:${l.timestamp}`));

      // Merge disk backup logs in case memory rotated
      for (const diskRow of readDiskApiLogs()) {
        const key = `${diskRow.reference}:${diskRow.timestamp}`;
        if (!seenRefs.has(key)) {
          seenRefs.add(key);
          merged.push(diskRow);
        }
      }

      // 1. Read persistent PocketBase `api_logs` collection
      if (suToken) {
        try {
          const ready = await ensurePbApiLogsCollection(suToken);
          if (ready) {
            const pbRes = await fetch(
              `${pbBase}/api/collections/api_logs/records?perPage=${limit}&sort=-created`,
              {
                method: 'GET',
                headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
              }
            );
            if (pbRes.ok) {
              const pbData = (await pbRes.json()) as any;
              const items = Array.isArray(pbData?.items) ? pbData.items : [];
              for (const row of items) {
                const ts = String(row.created_at || row.created || '');
                const ref = String(row.reference || '');
                const key = `${ref}:${ts}`;
                if (seenRefs.has(key)) continue;
                seenRefs.add(key);
                let reqObj: any = null;
                let resObj: any = null;
                try {
                  reqObj = row.request_json ? JSON.parse(row.request_json) : null;
                } catch {
                  reqObj = row.request_json || null;
                }
                try {
                  resObj = row.response_json ? JSON.parse(row.response_json) : null;
                } catch {
                  resObj = row.response_json || null;
                }
                merged.push({
                  id: String(row.id),
                  timestamp: ts,
                  action: (row.action || 'buy_data') as PlusOneApiLogEntry['action'],
                  method: (row.method || 'POST') as PlusOneApiLogEntry['method'],
                  endpoint: String(row.endpoint || ''),
                  fullUrl: String(row.full_url || ''),
                  reference: ref,
                  userId: row.user_id ? String(row.user_id) : undefined,
                  userName: row.user_name ? String(row.user_name) : undefined,
                  phoneRaw: row.phone_raw ? String(row.phone_raw) : undefined,
                  phoneSent: row.phone_sent ? String(row.phone_sent) : undefined,
                  planName: row.plan_name ? String(row.plan_name) : undefined,
                  planIdSent: row.plan_id_sent ? String(row.plan_id_sent) : undefined,
                  variationIdSent: row.variation_id_sent ? String(row.variation_id_sent) : undefined,
                  networkSent: row.network_sent ? String(row.network_sent) : undefined,
                  dataTypeSent: row.data_type_sent ? String(row.data_type_sent) : undefined,
                  amountSent: row.amount_sent ? Number(row.amount_sent) : undefined,
                  request: reqObj,
                  responseStatus: Number(row.response_status || 0) || null,
                  response: resObj,
                  rawResponse: String(row.raw_response || ''),
                  durationMs: Number(row.duration_ms || 0),
                  ok: Boolean(row.ok),
                  error: row.error ? String(row.error) : undefined,
                });
              }
            }
          }
        } catch {
          // fallback to easybuy_settings below
        }

        // 2. Also include historical logs from `easybuy_settings`
        const stored = await readPbSetting(PLUSONE_LOGS_KEY, suToken);
        if (Array.isArray(stored?.value)) {
          for (const item of stored.value as PlusOneApiLogEntry[]) {
            const key = `${item?.reference}:${item?.timestamp}`;
            if (!item || seenRefs.has(key)) continue;
            seenRefs.add(key);
            merged.push(item);
          }
        }
      }

      merged.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));

      const filtered = merged.filter((l) => {
        if (actionFilter && actionFilter !== 'all' && String(l.action || '').toLowerCase() !== actionFilter) {
          return false;
        }
        if (statusFilter === 'failed' && l.ok) return false;
        if (statusFilter === 'success' && !l.ok) return false;
        if (searchQ) {
          const hay = [
            l.reference,
            l.phoneSent,
            l.phoneRaw,
            l.planName,
            l.variationIdSent,
            l.planIdSent,
            l.userName,
            l.error,
            l.rawResponse,
            l.networkSent,
            l.dataTypeSent,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(searchQ)) return false;
        }
        return true;
      });

      res.status(200).json({
        success: true,
        lowBalanceAlert: lastLowBalanceAlert,
        logs: filtered.slice(0, limit),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to load API logs.' });
    }
  });

  // ==================== 7. POST /api/data/buy ====================

  app.post('/api/data/buy', async (req: Request, res: Response) => {
    let lockRef = '';
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        res.status(401).json({ success: false, message: 'Please sign in to buy data.' });
        return;
      }

      if (authUser.isFrozen) {
        res.status(403).json({
          success: false,
          message: 'Your account is restricted. Please contact Naznet Support.',
        });
        return;
      }

      const preSuToken = await deps.resolveServerPbSuperuserToken(req, false);
      const vtuStatus = await loadVtuServicesStatus(preSuToken);
      if (!vtuStatus.data) {
        res.status(503).json({
          success: false,
          code: 'SERVICE_DISABLED',
          message: 'Buy Data is temporarily turned OFF by Admin. Please try again shortly.',
        });
        return;
      }

      const phoneFormatted = formatNigerianPhoneForPlusOne(
        req.body?.phone_number ?? req.body?.phone ?? ''
      );
      if (!phoneFormatted.valid) {
        res.status(400).json({
          success: false,
          message: 'Enter a valid 11-digit Nigerian phone number (e.g. 08012345678).',
        });
        return;
      }
      const phone = phoneFormatted.local11;
      const phoneRaw = phoneFormatted.rawInput;

      const requestedPlanId = String(req.body?.plan_id ?? req.body?.planId ?? '').trim();
      const requestedNetwork = normalizeNetwork(req.body?.network);
      if (!requestedPlanId) {
        res.status(400).json({ success: false, message: 'Please select a valid data plan.' });
        return;
      }

      const rawRef = String(req.body?.reference ?? req.body?.idempotencyKey ?? '').trim();
      if (rawRef && !/^[a-zA-Z0-9_-]{6,80}$/.test(rawRef)) {
        res.status(400).json({ success: false, message: 'Invalid transaction reference format.' });
        return;
      }
      const reference = resolveVtuTransactionId(rawRef);

      // Double-charge guard #1: In-flight mutex on reference
      if (inFlightReferences.has(reference)) {
        res.status(409).json({
          success: false,
          status: 'pending',
          reference,
          message: 'This purchase is already in progress. Please wait a moment.',
        });
        return;
      }
      inFlightReferences.add(reference);
      lockRef = reference;

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const authTok = suToken || authUser.token;
      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${authTok}`,
      };

      // Double-charge guard #2: Check PocketBase transactions for existing reference
      try {
        const refFilter = encodeURIComponent(
          `reference="${escapePbFilterLiteral(reference)}" && user_id="${escapePbFilterLiteral(authUser.id)}"`
        );
        const existingRes = await fetch(
          `${pbBase}/api/collections/transactions/records?perPage=1&filter=${refFilter}`,
          { method: 'GET', headers: pbHeaders }
        );
        if (existingRes.ok) {
          const existingData = (await existingRes.json()) as any;
          const existingTx = Array.isArray(existingData?.items) ? existingData.items[0] : null;
          if (existingTx?.id) {
            const st = String(existingTx.status || '').toLowerCase();
            const curBal = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
            if (['completed', 'success', 'successful'].includes(st)) {
              res.status(200).json({
                success: true,
                duplicate: true,
                status: 'success',
                reference,
                transactionId: String(existingTx.id),
                newBalance: curBal.balance,
                message: 'Data purchase already completed for this reference.',
              });
              return;
            }
            if (st === 'pending' || st === 'processing') {
              res.status(202).json({
                success: false,
                duplicate: true,
                status: 'pending',
                reference,
                transactionId: String(existingTx.id),
                newBalance: curBal.balance,
                message: 'Purchase is still being verified with provider. No second debit made.',
              });
              return;
            }
            res.status(400).json({
              success: false,
              duplicate: true,
              refunded: true,
              status: 'failed',
              reference,
              transactionId: String(existingTx.id),
              newBalance: curBal.balance,
              message: 'Previous attempt failed and was refunded. Please tap Buy again to retry.',
            });
            return;
          }
        }
      } catch {
        // Proceed if lookup failed transiently
      }

      // Resolve authoritative LIVE plan details (NEVER trust client-supplied price)
      const config = await loadProviderConfig(suToken);
      const livePlans = await loadLiveSyncedPlans(suToken);
      const livePlan = livePlans.find(
        (p) =>
          p.id === requestedPlanId ||
          p.pbRecordId === requestedPlanId ||
          p.providerPlanId === requestedPlanId
      );

      if (!livePlan) {
        res.status(404).json({
          success: false,
          message: 'Selected live data plan was not found. Ask Admin to sync PlusOneData plans.',
        });
        return;
      }

      const override =
        config.planMappings[livePlan.id] ||
        (livePlan.pbRecordId ? config.planMappings[livePlan.pbRecordId] : undefined) ||
        config.planMappings[livePlan.providerPlanId];

      const isActive = override?.isActive !== undefined ? Boolean(override.isActive) : livePlan.isActive;
      if (!isActive) {
        res.status(400).json({
          success: false,
          message: 'This data plan is currently disabled by Admin.',
        });
        return;
      }

      // Strictly verify plan type matches if caller specified one (never mix SME / Gifting / Data Share IDs)
      const requestedType = String(req.body?.plan_type ?? req.body?.planType ?? req.body?.type ?? '').trim();
      const network: PlusOneNetwork = livePlan.network || requestedNetwork || 'MTN';
      const planSize = livePlan.displayName || livePlan.size;
      const planType = override?.type || livePlan.type;
      if (
        requestedType &&
        requestedType.toLowerCase() !== String(planType || '').trim().toLowerCase()
      ) {
        res.status(400).json({
          success: false,
          code: 'PLAN_TYPE_MISMATCH',
          message: `Selected plan type mismatch (${requestedType} vs ${planType}). Please refresh plans and try again.`,
        });
        return;
      }
      const planValidity = override?.validity || livePlan.validity || '30 Days';
      const sellingPrice = roundNaira(Number(override?.sellingPrice ?? livePlan.sellingPrice) || 0);
      const buyPrice = roundNaira(Number(override?.providerCost ?? livePlan.providerCost) || 0);
      const providerPlanId = String(override?.providerPlanId || livePlan.providerPlanId || '').trim();
      const providerNetworkId = Number(
        override?.providerNetworkId || livePlan.providerNetworkId || NETWORK_TO_ID[network]
      );

      if (sellingPrice <= 0) {
        res.status(400).json({ success: false, message: 'Invalid data plan price.' });
        return;
      }

      // Check Naznet wallet balance >= sellingPrice
      const preBalCheck = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
      const preDebitBalance = roundNaira(preBalCheck.balance);

      if (preDebitBalance < sellingPrice) {
        res.status(400).json({
          success: false,
          code: 'INSUFFICIENT_FUNDS',
          balance: preDebitBalance,
          required: sellingPrice,
          message: `Insufficient Funds. Your balance is ₦${preDebitBalance.toLocaleString()} and this plan costs ₦${sellingPrice.toLocaleString()}.`,
        });
        return;
      }

      const resolvedKey = await resolvePlusOneApiKey(suToken);
      let prePrimarySkipReason: string | null = null;
      const customerPlanForFailover = {
        id: livePlan.id,
        pbRecordId: livePlan.pbRecordId,
        network,
        type: planType,
        name: `${planSize} ${planValidity}`.trim(),
        sizeMb: livePlan.sizeMb || parseSizeToMbStrict(planSize),
        validityLabel: planValidity,
        validityDays: parseValidityDaysStrict(planValidity || planSize),
        providerCost: buyPrice,
        sellingPrice,
      };
      const canFallbackToMaskawa = async (): Promise<boolean> => {
        if (!activeFailoverBridge) return false;
        const chk = await activeFailoverBridge.canAttemptMaskawaFallback(
          suToken,
          customerPlanForFailover
        );
        return chk.ok;
      };

      if (config.activeProvider === 'plusonedata') {
        if (!resolvedKey.key) {
          if (await canFallbackToMaskawa()) {
            prePrimarySkipReason = 'PlusOneData API key not configured';
          } else {
            res.status(503).json({
              success: false,
              message: 'Service temporarily unavailable. Please try again shortly.',
            });
            return;
          }
        } else if (!providerPlanId) {
          const staleMsg = 'This plan ID is stale - Please re-sync';
          lastStalePlanAlert = {
            timestamp: new Date().toISOString(),
            planId: 'missing',
            planLabel: `${network} ${planSize} (${planType})`,
            message: staleMsg,
          };
          if (await canFallbackToMaskawa()) {
            prePrimarySkipReason = staleMsg;
          } else {
            res.status(400).json({
              success: false,
              code: 'STALE_PLAN_ID',
              message: 'This plan is temporarily unavailable. Please try another plan.',
            });
            return;
          }
        } else if (lastSyncIds.size > 0 && !lastSyncIds.has(providerPlanId)) {
          const staleMsg = 'This plan ID is stale - Please re-sync';
          lastStalePlanAlert = {
            timestamp: new Date().toISOString(),
            planId: providerPlanId,
            planLabel: `${network} ${planSize} (${planType}) #${providerPlanId}`,
            message: `${staleMsg} (Plan #${providerPlanId}: ${network} ${planSize} ${planType})`,
          };
          console.warn(`[PlusOneData][STALE_ID] Blocked #${providerPlanId} (${network} ${planSize} ${planType})`);
          await recordPlusOneLog(
            {
              action: 'buy_data',
              method: 'POST',
              endpoint: '/api/data/',
              reference,
              userId: authUser.id,
              userName: authUser.name || authUser.phone || authUser.email,
              phoneRaw,
              phoneSent: phone,
              planName: `${network} ${planSize}`,
              planIdSent: livePlan.pbRecordId || livePlan.id,
              variationIdSent: providerPlanId,
              networkSent: `${network} (${providerNetworkId})`,
              dataTypeSent: planType,
              amountSent: sellingPrice,
              providerCost: buyPrice,
              request: {
                network: providerNetworkId,
                mobile_number: phone,
                plan: providerPlanId,
                blockedReason: 'NOT_IN_LAST_SYNC_IDS',
              },
              responseStatus: 400,
              response: { alert: 'STALE_PLAN_ID', message: staleMsg },
              durationMs: 0,
              ok: false,
              error: staleMsg,
            },
            suToken
          );
          if (await canFallbackToMaskawa()) {
            prePrimarySkipReason = staleMsg;
          } else {
            res.status(400).json({
              success: false,
              code: 'STALE_PLAN_ID',
              refunded: false,
              newBalance: preDebitBalance,
              message: 'This plan is temporarily unavailable. Please try another plan.',
            });
            return;
          }
        }

        // PRE-DEBIT FRESH PROVIDER BALANCE CHECK (uses provider_cost, NOT selling_price!)
        if (!prePrimarySkipReason && resolvedKey.key) {
          let providerBalance: number | null = null;
          const balRes = await callPlusOneApi({
            action: 'get_balance',
            method: 'GET',
            path: '/api/user/',
            reference: `${reference}-PREBAL`,
            suToken,
            allowSchemeRetry: true,
            skipLog: true,
          });
          if (balRes.ok && balRes.data) {
            const balInfo = extractWalletBalanceFromPlusOnePayload(balRes.data);
            if (balInfo.balance !== null) {
              providerBalance = balInfo.balance;
              lastBalanceSnapshot = {
                balance: balInfo.balance,
                username: balInfo.username,
                accountName: balInfo.accountName,
                fetchedAt: new Date().toISOString(),
                invalidKey: false,
              };
            }
          }

          if (providerBalance !== null && buyPrice > 0 && providerBalance < buyPrice) {
            const alertMsg = `PlusOneData balance low: ₦${providerBalance.toLocaleString()} - Need to fund wallet - Plan ${providerPlanId} cost is ₦${buyPrice.toLocaleString()}`;
            lastLowBalanceAlert = {
              timestamp: new Date().toISOString(),
              available: providerBalance,
              required: buyPrice,
              planLabel: `${network} ${planSize} (${planType}) #${providerPlanId}`,
              message: alertMsg,
            };
            console.warn(`[PlusOneData][ALERT] ${alertMsg}`);
            await recordPlusOneLog(
              {
                action: 'buy_data',
                method: 'POST',
                endpoint: '/api/data/',
                reference,
                userId: authUser.id,
                userName: authUser.name || authUser.phone || authUser.email,
                phoneRaw,
                phoneSent: phone,
                planName: `${network} ${planSize}`,
                planIdSent: livePlan.pbRecordId || livePlan.id,
                variationIdSent: providerPlanId,
                networkSent: `${network} (${providerNetworkId})`,
                dataTypeSent: planType,
                amountSent: sellingPrice,
                providerCost: buyPrice,
                request: {
                  network: providerNetworkId,
                  mobile_number: phone,
                  plan: providerPlanId,
                  plan_type: planType,
                  required_cost: buyPrice,
                  provider_balance: providerBalance,
                },
                responseStatus: 503,
                response: { alert: 'LOW_BALANCE', message: alertMsg },
                durationMs: 0,
                ok: false,
                error: alertMsg,
              },
              suToken
            );
            if (await canFallbackToMaskawa()) {
              prePrimarySkipReason = alertMsg;
            } else {
              res.status(503).json({
                success: false,
                code: 'PROVIDER_LOW_BALANCE',
                refunded: false,
                newBalance: preDebitBalance,
                message: 'Service temporarily unavailable, try another plan',
              });
              return;
            }
          }
        }
      }

      // STEP 1: RECORD PENDING TRANSACTION & PROTECT WALLET (REFUNDS IMMEDIATELY IF PROVIDER FAILS)
      const profit = roundNaira(sellingPrice - buyPrice);
      const nowIso = new Date().toISOString();
      const txCreatePayload = {
        user_id: authUser.id,
        user_phone: authUser.phone || '',
        type: 'data',
        category: 'data',
        receipt_type: 'vtu',
        provider_used: 'plusonedata',
        network,
        phone,
        plan: `${planSize} ${planType}`,
        method: 'Naznet Wallet',
        service: `${network} ${planSize} Data`,
        details: `${network} ${planSize} (${planType}) to ${phone} | Ref: ${reference} [PENDING]`,
        amount: sellingPrice,
        provider_cost: buyPrice,
        profit,
        status: 'pending',
        reference,
        metadata: {
          receipt_type: 'vtu',
          provider: 'PlusOneData',
          provider_used: 'plusonedata',
          network,
          phone,
          plan_size: planSize,
          plan_type: planType,
          validity: planValidity || '',
          wallet_balance_before: preDebitBalance,
          wallet_balance_after: Math.max(0, roundNaira(preDebitBalance - sellingPrice)),
        },
        created_at: nowIso,
      };

      const createTxRes = await fetch(`${pbBase}/api/collections/transactions/records`, {
        method: 'POST',
        headers: pbHeaders,
        body: JSON.stringify(txCreatePayload),
      });

      if (!createTxRes.ok) {
        const errTxt = await createTxRes.text().catch(() => '');
        res.status(500).json({
          success: false,
          message: `Unable to debit wallet before purchase (${createTxRes.status}): ${errTxt.slice(0, 120)}`,
        });
        return;
      }

      const createdTx = (await createTxRes.json()) as any;
      const txId = String(createdTx?.id || '');
      const postDebitCalc = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
      const postDebitBalance =
        postDebitCalc.txCount > 0 && postDebitCalc.balance !== preDebitBalance
          ? roundNaira(postDebitCalc.balance)
          : Math.max(0, roundNaira(preDebitBalance - sellingPrice));

      await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(authUser.id)}`, {
        method: 'PATCH',
        headers: pbHeaders,
        body: JSON.stringify({ wallet_balance: postDebitBalance }),
      }).catch(() => undefined);

      const refundAndMarkFailed = async (reason: string) => {
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'failed',
              profit: 0,
              provider_cost: 0,
              details: `${network} ${planSize} (${planType}) to ${phone} | Ref: ${reference} | FAILED & REFUNDED: ${reason.slice(0, 300)}`,
            }),
          }).catch(() => undefined);
        }

        const afterRefundCalc = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
        const restoredBalance =
          afterRefundCalc.balance >= preDebitBalance
            ? roundNaira(afterRefundCalc.balance)
            : preDebitBalance;

        await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(authUser.id)}`, {
          method: 'PATCH',
          headers: pbHeaders,
          body: JSON.stringify({ wallet_balance: restoredBalance }),
        }).catch(() => undefined);

        return restoredBalance;
      };

      // STEP 2: MANUAL BACKUP PROVIDER PATH
      if (config.activeProvider === 'manual') {
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'completed',
              details: `${network} ${planSize} (${planType}) to ${phone} | Ref: ${reference} | Provider: Manual`,
            }),
          }).catch(() => undefined);
        }

        res.status(200).json({
          success: true,
          provider: 'manual',
          status: 'success',
          reference,
          transactionId: txId,
          network,
          planSize,
          planType,
          validity: planValidity,
          phone,
          amount: sellingPrice,
          providerCost: buyPrice,
          profit,
          previousBalance: preDebitBalance,
          newBalance: postDebitBalance,
          message: `${network} ${planSize} data order placed (Manual provider).`,
        });
        return;
      }

      // STEP 3: CALL PLUSONEDATA WITH AUTOMATIC MASKAWA FAILOVER (when bridge registered)
      const planNumeric = /^\d+$/.test(providerPlanId) ? Number(providerPlanId) : providerPlanId;
      const buyPayload = {
        network: providerNetworkId,
        mobile_number: phone,
        plan: planNumeric,
        Ported_number: true,
        ident: reference,
      };

      if (activeFailoverBridge) {
        let lastPlusOneProviderTxId: string | undefined;
        const callPrimaryPlusOne = async (): Promise<ProviderCallOutcome> => {
          if (prePrimarySkipReason) {
            return {
              state: 'failed',
              httpStatus: 503,
              message: prePrimarySkipReason,
              lowBalance: isProviderLowBalanceError(prePrimarySkipReason),
            };
          }
          const pRes = await callPlusOneApi({
            action: 'buy_data',
            method: 'POST',
            path: '/api/data/',
            reference,
            body: buyPayload,
            suToken,
            allowSchemeRetry: false,
            logMeta: {
              userId: authUser.id,
              userName: authUser.name || authUser.phone || authUser.email,
              phoneRaw,
              phoneSent: phone,
              planName: `${network} ${planSize}`,
              planIdSent: livePlan.pbRecordId || livePlan.id,
              variationIdSent: providerPlanId,
              networkSent: `${network} (${providerNetworkId})`,
              dataTypeSent: planType,
              amountSent: sellingPrice,
              providerCost: buyPrice,
            },
          });
          if (pRes.status === null) {
            return {
              state: 'timeout',
              httpStatus: null,
              message: pRes.error || 'No response from primary provider - Timeout after 30s',
            };
          }
          const out = interpretPlusOnePurchaseOutcome(pRes.status, pRes.data);
          lastPlusOneProviderTxId = out.providerTxId || undefined;
          referenceMetaCache.set(reference, {
            providerTxId: out.providerTxId || undefined,
            userId: authUser.id,
          });
          if (out.state === 'success') {
            recordPlanHealthOutcome({
              pbRecordId: livePlan.pbRecordId || livePlan.id,
              providerPlanId,
              ok: true,
              pbHeaders,
              suToken,
            });
          } else if (out.state === 'failed') {
            const cleanR = String(out.message || pRes.error || 'Rejected').trim();
            recordPlanHealthOutcome({
              pbRecordId: livePlan.pbRecordId || livePlan.id,
              providerPlanId,
              ok: false,
              errorMessage: cleanR,
              pbHeaders,
              suToken,
            });
          }
          return {
            state: out.state,
            httpStatus: pRes.status,
            providerTxId: out.providerTxId || undefined,
            providerRef: out.providerRef || reference,
            message: out.message || pRes.error || 'Rejected',
            invalidPhone: isInvalidPhoneError(out.message),
            lowBalance: isProviderLowBalanceError(out.message),
            outOfStock: isOutOfStockError(out.message),
          };
        };

        const checkPlusOneStatus = async (): Promise<ProviderCallOutcome> => {
          const lookupPath =
            lastPlusOneProviderTxId && /^\d+$/.test(lastPlusOneProviderTxId)
              ? `/api/data/${encodeURIComponent(lastPlusOneProviderTxId)}/`
              : '/api/data/';
          const stRes = await callPlusOneApi({
            action: 'check_status',
            method: 'GET',
            path: lookupPath,
            reference,
            suToken,
            allowSchemeRetry: true,
          });
          if (stRes.ok && stRes.data) {
            let targetObj = stRes.data;
            if (Array.isArray(stRes.data) || Array.isArray(stRes.data?.results)) {
              const rows: any[] = Array.isArray(stRes.data) ? stRes.data : stRes.data.results;
              targetObj = rows.find(
                (r) => String(r?.ident || '').trim().toUpperCase() === reference.toUpperCase()
              );
              if (!targetObj) {
                return {
                  state: 'failed',
                  httpStatus: 404,
                  message: 'Primary reference not found after timeout (safe to fallback).',
                };
              }
            }
            const out = interpretPlusOnePurchaseOutcome(200, targetObj);
            return {
              state: out.state,
              httpStatus: 200,
              providerTxId: out.providerTxId || lastPlusOneProviderTxId,
              providerRef: out.providerRef || reference,
              message: out.message || 'Status checked',
            };
          }
          return {
            state: 'failed',
            httpStatus: stRes.status,
            message: stRes.error || 'Primary status check inconclusive after timeout.',
          };
        };

        const fo = await activeFailoverBridge.runFailoverPurchase({
          suToken,
          reference,
          phone,
          isPhoneValid: phoneFormatted.valid,
          customerPlan: customerPlanForFailover,
          callPrimaryPlusOne,
          checkPlusOneStatus,
        });

        const txMeta = {
          receipt_type: 'vtu',
          provider_used: fo.providerUsed,
          fallback_attempted: fo.fallbackAttempted ? 'yes' : 'no',
          primary_failure_reason: fo.primaryFailureReason || '',
          secondary_failure_reason: fo.secondaryFailureReason || '',
          fallback_blocked_reason: fo.fallbackBlockedReason || '',
          maskawa_tx_id: fo.providerUsed === 'maskawa' ? fo.providerTxId || '' : '',
          network,
          phone,
          plan_size: planSize,
          plan_type: planType,
          validity: planValidity || '',
          wallet_balance_before: preDebitBalance,
          wallet_balance_after: fo.refunded ? preDebitBalance : postDebitBalance,
          status_message: fo.customerMessage,
          refunded: fo.refunded,
        };

        if (fo.finalState === 'success') {
          if (txId) {
            await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
              method: 'PATCH',
              headers: pbHeaders,
              body: JSON.stringify({
                status: 'completed',
                type: 'data',
                receipt_type: 'vtu',
                provider_used: fo.providerUsed,
                provider_cost: fo.providerCost,
                profit: fo.profit,
                fallback_attempted: fo.fallbackAttempted,
                primary_failure_reason: fo.primaryFailureReason || '',
                details: `${network} ${planSize} (${planValidity}) to ${phone} | Ref: ${reference}`,
                metadata: txMeta,
              }),
            }).catch(() => undefined);
          }
          res.status(200).json({
            success: true,
            status: 'success',
            reference,
            transactionId: txId,
            network,
            planSize,
            planType,
            validity: planValidity,
            phone,
            amount: sellingPrice,
            previousBalance: preDebitBalance,
            newBalance: postDebitBalance,
            message: 'Successful', // Customer NEVER sees provider name
          });
          return;
        }

        if (fo.finalState === 'pending') {
          if (txId) {
            await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
              method: 'PATCH',
              headers: pbHeaders,
              body: JSON.stringify({
                status: 'pending',
                type: 'data',
                receipt_type: 'vtu',
                provider_used: fo.providerUsed,
                provider_cost: fo.providerCost,
                profit: fo.profit,
                fallback_attempted: fo.fallbackAttempted,
                primary_failure_reason: fo.primaryFailureReason || '',
                details: `${network} ${planSize} (${planValidity}) to ${phone} | Ref: ${reference} [PROCESSING]`,
                metadata: txMeta,
              }),
            }).catch(() => undefined);
          }
          res.status(202).json({
            success: true,
            status: 'pending',
            reference,
            transactionId: txId,
            network,
            planSize,
            planType,
            validity: planValidity,
            phone,
            amount: sellingPrice,
            previousBalance: preDebitBalance,
            newBalance: postDebitBalance,
            message: fo.customerMessage,
          });
          return;
        }

        // Failed -> Refund customer wallet automatically
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'failed',
              provider_used: fo.providerUsed,
              provider_cost: 0,
              profit: 0,
              fallback_attempted: fo.fallbackAttempted,
              primary_failure_reason: fo.primaryFailureReason || '',
              details: `${network} ${planSize} (${planValidity}) to ${phone} | Ref: ${reference} | FAILED & REFUNDED: ${fo.adminLogNote.slice(0, 260)}`,
              metadata: txMeta,
            }),
          }).catch(() => undefined);
        }
        const restoredBalance = await refundAndMarkFailed(fo.adminLogNote);
        res.status(502).json({
          success: false,
          refunded: true,
          status: 'failed',
          reference,
          transactionId: txId,
          newBalance: restoredBalance,
          message: fo.customerMessage, // Customer NEVER sees provider name
        });
        return;
      }

      const providerRes = await callPlusOneApi({
        action: 'buy_data',
        method: 'POST',
        path: '/api/data/',
        reference,
        body: buyPayload,
        suToken,
        allowSchemeRetry: false,
        logMeta: {
          userId: authUser.id,
          userName: authUser.name || authUser.phone || authUser.email,
          phoneRaw,
          phoneSent: phone,
          planName: `${network} ${planSize}`,
          planIdSent: livePlan.pbRecordId || livePlan.id,
          variationIdSent: providerPlanId,
          networkSent: `${network} (${providerNetworkId})`,
          dataTypeSent: planType,
          amountSent: sellingPrice,
          providerCost: buyPrice,
        },
      });

      if (providerRes.status === null) {
        const timeoutMsg = providerRes.error || 'No response from provider - Timeout after 30s';
        const restoredBalance = await refundAndMarkFailed(timeoutMsg);
        res.status(504).json({
          success: false,
          refunded: true,
          providerResponse: timeoutMsg,
          status: 'failed',
          reference,
          transactionId: txId,
          newBalance: restoredBalance,
          message: `Purchase Failed - Refunded (${timeoutMsg}).`,
        });
        return;
      }

      const outcome = interpretPlusOnePurchaseOutcome(providerRes.status, providerRes.data);
      referenceMetaCache.set(reference, {
        providerTxId: outcome.providerTxId || undefined,
        userId: authUser.id,
      });

      if (outcome.state === 'success') {
        recordPlanHealthOutcome({
          pbRecordId: livePlan.pbRecordId || livePlan.id,
          providerPlanId,
          ok: true,
          pbHeaders,
          suToken,
        });
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'completed',
              type: 'data',
              receipt_type: 'vtu',
              provider_used: 'plusonedata',
              details: `${network} ${planSize} (${planType}) to ${phone} | Ref: ${reference}${
                outcome.providerTxId ? ` | P1#${outcome.providerTxId}` : ''
              } | ${outcome.message.slice(0, 120)}`,
              metadata: {
                receipt_type: 'vtu',
                provider: 'PlusOneData',
                provider_used: 'plusonedata',
                network,
                phone,
                plan_size: planSize,
                plan_type: planType,
                validity: planValidity || '',
                wallet_balance_before: preDebitBalance,
                wallet_balance_after: postDebitBalance,
                status_message: outcome.message.slice(0, 160),
              },
            }),
          }).catch(() => undefined);
        }

        res.status(200).json({
          success: true,
          provider: 'plusonedata',
          status: 'success',
          reference,
          providerRef: outcome.providerRef || reference,
          providerTxId: outcome.providerTxId || undefined,
          transactionId: txId,
          network,
          planSize,
          planType,
          validity: planValidity,
          phone,
          amount: sellingPrice,
          providerCost: buyPrice,
          profit,
          previousBalance: preDebitBalance,
          newBalance: postDebitBalance,
          message: outcome.message || `${network} ${planSize} data delivered to ${phone}.`,
        });
        return;
      }

      if (outcome.state === 'pending') {
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'pending',
              details: `${network} ${planSize} (${planType}) to ${phone} | Ref: ${reference}${
                outcome.providerTxId ? ` | P1#${outcome.providerTxId}` : ''
              } | Processing`,
            }),
          }).catch(() => undefined);
        }

        res.status(202).json({
          success: true,
          provider: 'plusonedata',
          status: 'pending',
          reference,
          providerRef: outcome.providerRef || reference,
          providerTxId: outcome.providerTxId || undefined,
          transactionId: txId,
          network,
          planSize,
          planType,
          validity: planValidity,
          phone,
          amount: sellingPrice,
          previousBalance: preDebitBalance,
          newBalance: postDebitBalance,
          message: 'Data purchase is processing with provider. You can verify status shortly.',
        });
        return;
      }

      const cleanReason = String(outcome.message || providerRes.error || 'Provider rejected order').trim();

      // Track invalid plan failures streak; auto-disable after 3 consecutive invalid plan errors
      // AND immediately deactivate if PlusOneData explicitly returns "The Data Plan ID : X is invalid"
      recordPlanHealthOutcome({
        pbRecordId: livePlan.pbRecordId || livePlan.id,
        providerPlanId,
        ok: false,
        errorMessage: cleanReason,
        pbHeaders,
        suToken,
      });
      if (/data plan id.*invalid/i.test(cleanReason) && (livePlan.pbRecordId || livePlan.id)) {
        const staleRecordId = livePlan.pbRecordId || livePlan.id;
        const hKey = getPlanHealthKey({ pbRecordId: staleRecordId, providerPlanId });
        if (planHealthState.records[hKey]) {
          planHealthState.records[hKey].autoDisabled = true;
          planHealthState.records[hKey].autoDisabledReason = 'Disabled - Invalid ID';
          persistDiskPlanHealth();
        }
        console.warn(
          `[PlusOneData] Auto-deactivating invalid plan record ${staleRecordId} (${network} ${planSize} ${planType} #${providerPlanId}): ${cleanReason}`
        );
        fetch(`${pbBase}/api/collections/data_plans/records/${encodeURIComponent(staleRecordId)}`, {
          method: 'PATCH',
          headers: pbHeaders,
          body: JSON.stringify({ is_active: false, updated_at: new Date().toISOString() }),
        }).catch(() => undefined);
        liveSyncedPlansCache = null;
        livePlansCacheFetchedAt = 0;
      }

      const isInsufficientBalanceFailure = /insufficient\s*balance|fund\s*your\s*wallet/i.test(cleanReason);
      const failureLabel = isInsufficientBalanceFailure
        ? `Failed - Provider Balance Low (${cleanReason})`
        : cleanReason;
      if (isInsufficientBalanceFailure) {
        const latestBal = lastBalanceSnapshot?.balance;
        lastLowBalanceAlert = {
          timestamp: new Date().toISOString(),
          available: latestBal ?? 0,
          required: buyPrice,
          planLabel: `${network} ${planSize} (${planType}) #${providerPlanId}`,
          message: `PlusOneData balance low${
            latestBal !== undefined && latestBal !== null ? `: ₦${latestBal.toLocaleString()}` : ''
          } - Need to fund wallet - Plan ${providerPlanId} cost is ₦${buyPrice.toLocaleString()}`,
        };
      }

      const restoredBalance = await refundAndMarkFailed(failureLabel);
      res.status(502).json({
        success: false,
        refunded: true,
        provider: 'plusonedata',
        providerResponse: cleanReason,
        status: 'failed',
        statusLabel: isInsufficientBalanceFailure ? 'Failed - Provider Balance Low' : 'Failed',
        reference,
        transactionId: txId,
        newBalance: restoredBalance,
        message: isInsufficientBalanceFailure
          ? `Failed - Provider Balance Low. Your wallet has been refunded automatically.`
          : `Purchase Failed - Refunded (${cleanReason}).`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Unexpected error processing data purchase.',
      });
    } finally {
      if (lockRef) inFlightReferences.delete(lockRef);
    }
  });

  // ==================== 8. GET /api/data/status/:reference ====================

  app.get('/api/data/status/:reference', async (req: Request, res: Response) => {
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      const adminCaller = authUser ? null : await deps.resolveSuperAdminCaller(req);
      if (!authUser && !adminCaller) {
        res.status(401).json({ success: false, message: 'Authentication required.' });
        return;
      }

      const reference = String(req.params.reference || '').trim();
      if (!/^[a-zA-Z0-9_-]{4,80}$/.test(reference)) {
        res.status(400).json({ success: false, message: 'Invalid transaction reference.' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, Boolean(adminCaller));
      const authTok = suToken || authUser?.token || '';
      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(authTok ? { Authorization: `Bearer ${authTok}` } : {}),
      };

      const filter = encodeURIComponent(`reference="${escapePbFilterLiteral(reference)}"`);
      const txRes = await fetch(
        `${pbBase}/api/collections/transactions/records?perPage=1&filter=${filter}`,
        { method: 'GET', headers: pbHeaders }
      );
      const txData = txRes.ok ? ((await txRes.json()) as any) : null;
      const localTx = Array.isArray(txData?.items) ? txData.items[0] : null;

      if (!localTx) {
        res.status(404).json({ success: false, message: 'Transaction reference not found.' });
        return;
      }

      if (authUser && !adminCaller && String(localTx.user_id || '') !== authUser.id) {
        res.status(403).json({ success: false, message: 'You do not have access to this transaction.' });
        return;
      }

      const localStatus = String(localTx.status || '').toLowerCase();
      let finalStatus: 'success' | 'pending' | 'failed' =
        ['completed', 'success', 'successful'].includes(localStatus)
          ? 'success'
          : ['failed', 'cancelled', 'canceled', 'refunded'].includes(localStatus)
          ? 'failed'
          : 'pending';

      let providerCheck: any = null;
      let refundedNow = false;

      const resolvedKey = await resolvePlusOneApiKey(suToken);
      const forceProviderCheck = String(req.query.refresh || '') === '1';
      if (resolvedKey.key && (finalStatus === 'pending' || forceProviderCheck)) {
        const meta = referenceMetaCache.get(reference);
        const detailMatch = String(localTx.details || '').match(/P1#(\d+)/);
        const providerTxId = meta?.providerTxId || detailMatch?.[1] || '';

        const statusPath = providerTxId
          ? `/api/data/${encodeURIComponent(providerTxId)}/`
          : `/api/data/?ident=${encodeURIComponent(reference)}`;

        const checkRes = await callPlusOneApi({
          action: 'check_status',
          method: 'GET',
          path: statusPath,
          reference,
          suToken,
          allowSchemeRetry: true,
        });

        providerCheck = {
          ok: checkRes.ok,
          status: checkRes.status,
          data: checkRes.data,
        };

        if (checkRes.ok && checkRes.data) {
          const targetObj = Array.isArray(checkRes.data?.results)
            ? checkRes.data.results[0]
            : Array.isArray(checkRes.data)
            ? checkRes.data[0]
            : checkRes.data;

          if (targetObj) {
            const outcome = interpretPlusOnePurchaseOutcome(200, targetObj);
            if (finalStatus === 'pending' && outcome.state === 'success') {
              finalStatus = 'success';
              await fetch(
                `${pbBase}/api/collections/transactions/records/${encodeURIComponent(String(localTx.id))}`,
                {
                  method: 'PATCH',
                  headers: pbHeaders,
                  body: JSON.stringify({
                    status: 'completed',
                    details: `${String(localTx.details || '').replace('[PENDING]', '').trim()} | Verified Success`,
                  }),
                }
              ).catch(() => undefined);
            } else if (finalStatus === 'pending' && outcome.state === 'failed') {
              finalStatus = 'failed';
              refundedNow = true;
              await fetch(
                `${pbBase}/api/collections/transactions/records/${encodeURIComponent(String(localTx.id))}`,
                {
                  method: 'PATCH',
                  headers: pbHeaders,
                  body: JSON.stringify({
                    status: 'failed',
                    profit: 0,
                    provider_cost: 0,
                    details: `${String(localTx.details || '').replace('[PENDING]', '').trim()} | Verified Failed & Refunded`,
                  }),
                }
              ).catch(() => undefined);

              const ownerId = String(localTx.user_id || '');
              if (ownerId) {
                const recalculated = await deps.getServerUserMainBalance(
                  ownerId,
                  suToken,
                  authUser?.token
                );
                await fetch(
                  `${pbBase}/api/collections/users/records/${encodeURIComponent(ownerId)}`,
                  {
                    method: 'PATCH',
                    headers: pbHeaders,
                    body: JSON.stringify({ wallet_balance: roundNaira(recalculated.balance) }),
                  }
                ).catch(() => undefined);
              }
            }
          }
        }
      }

      res.status(200).json({
        success: true,
        reference,
        transactionId: String(localTx.id),
        status: finalStatus,
        refunded: refundedNow || finalStatus === 'failed',
        amount: Number(localTx.amount || 0),
        service: String(localTx.service || ''),
        details: String(localTx.details || ''),
        createdAt: localTx.created_at || localTx.created,
        providerCheck: adminCaller ? providerCheck : undefined,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to check transaction status.' });
    }
  });

  // ==================== 8A. POST /api/data/auto-refund/:reference ====================
  app.post('/api/data/auto-refund/:reference', async (req: Request, res: Response) => {
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      const adminCaller = authUser ? null : await deps.resolveSuperAdminCaller(req);
      if (!authUser && !adminCaller) {
        res.status(401).json({ success: false, message: 'Authentication required.' });
        return;
      }
      const reference = String(req.params.reference || '').trim();
      if (!/^[a-zA-Z0-9_-]{4,80}$/.test(reference)) {
        res.status(400).json({ success: false, message: 'Invalid transaction reference.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, Boolean(adminCaller));
      const authTok = suToken || authUser?.token || '';
      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(authTok ? { Authorization: `Bearer ${authTok}` } : {}),
      };
      const filter = encodeURIComponent(`reference="${escapePbFilterLiteral(reference)}"`);
      const txRes = await fetch(
        `${pbBase}/api/collections/transactions/records?perPage=1&filter=${filter}`,
        { method: 'GET', headers: pbHeaders }
      );
      const txData = txRes.ok ? ((await txRes.json()) as any) : null;
      const localTx = Array.isArray(txData?.items) ? txData.items[0] : null;
      if (!localTx) {
        res.status(404).json({ success: false, message: 'Transaction not found.' });
        return;
      }
      const ownerId = String(localTx.user_id || '');
      if (authUser && !adminCaller && ownerId !== authUser.id) {
        res.status(403).json({ success: false, message: 'Access denied.' });
        return;
      }
      const localStatus = String(localTx.status || '').toLowerCase();
      if (!['failed', 'cancelled', 'canceled', 'refunded'].includes(localStatus)) {
        res.status(400).json({
          success: false,
          message: 'Only failed transactions qualify for auto-refund.',
        });
        return;
      }

      const detailsStr = String(localTx.details || '');
      const alreadyMarkedRefunded = /refund/i.test(detailsStr) || localStatus === 'refunded';
      if (!alreadyMarkedRefunded) {
        await fetch(
          `${pbBase}/api/collections/transactions/records/${encodeURIComponent(String(localTx.id))}`,
          {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'failed',
              profit: 0,
              provider_cost: 0,
              details: `${detailsStr} | REFUNDED`.slice(0, 480),
            }),
          }
        ).catch(() => undefined);
      }

      // Recalculate authoritative wallet balance (failed transactions are excluded from debits)
      let restoredBalance = 0;
      if (ownerId) {
        const calc = await deps.getServerUserMainBalance(ownerId, suToken, authUser?.token);
        restoredBalance = roundNaira(calc.balance);
        await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(ownerId)}`, {
          method: 'PATCH',
          headers: pbHeaders,
          body: JSON.stringify({ wallet_balance: restoredBalance }),
        }).catch(() => undefined);
      }

      res.status(200).json({
        success: true,
        refunded: true,
        reference,
        alreadyRefunded: alreadyMarkedRefunded,
        newBalance: restoredBalance,
        message: alreadyMarkedRefunded
          ? 'This failed transaction is already refunded to your wallet.'
          : 'Failed transaction refunded to your Naznet Wallet.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Auto-refund failed.' });
    }
  });

  // ==================== 8B. LIVE VTU SERVICES STATUS (ADMIN PER-SERVICE LIVE/OFF TOGGLE — VTU ONLY, NO PAYSTACK) ====================

  let vtuServicesCache: VtuServicesStatus | null = null;

  function readLocalVtuServices(): Partial<VtuServicesStatus> | null {
    try {
      if (!fs.existsSync(LOCAL_VTU_SERVICES_PATH)) return null;
      const parsed = JSON.parse(fs.readFileSync(LOCAL_VTU_SERVICES_PATH, 'utf8'));
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  function writeLocalVtuServices(status: VtuServicesStatus) {
    try {
      fs.writeFileSync(LOCAL_VTU_SERVICES_PATH, JSON.stringify(status), 'utf8');
    } catch {
      // non-fatal
    }
  }

  async function loadVtuServicesStatus(suToken: string | null): Promise<VtuServicesStatus> {
    if (vtuServicesCache) return vtuServicesCache;
    const defaults: VtuServicesStatus = {
      data: true,
      airtime: true,
      electricity: true,
      cable: true,
      exam: true,
      updatedAt: new Date().toISOString(),
      updatedBy: 'System',
    };
    const local = readLocalVtuServices();
    const stored = await readPbSetting(VTU_SERVICES_CONFIG_KEY, suToken || lastSeenSuToken);
    const pbVal = stored?.value && typeof stored.value === 'object' ? (stored.value as any) : null;
    const src = pbVal || local || {};
    vtuServicesCache = {
      data: src.data !== false,
      airtime: src.airtime !== false,
      electricity: src.electricity !== false,
      cable: src.cable !== false,
      exam: src.exam !== false,
      updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : defaults.updatedAt,
      updatedBy: typeof src.updatedBy === 'string' ? src.updatedBy : defaults.updatedBy,
    };
    return vtuServicesCache;
  }

  async function saveVtuServicesStatus(
    next: VtuServicesStatus,
    suToken: string | null
  ): Promise<VtuServicesStatus> {
    vtuServicesCache = next;
    writeLocalVtuServices(next);
    await writePbSetting(VTU_SERVICES_CONFIG_KEY, next, suToken || lastSeenSuToken, next.updatedBy);
    return next;
  }

  app.get('/api/vtu/services-status', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const status = await loadVtuServicesStatus(suToken);
      const resolvedKey = await resolvePlusOneApiKey(suToken);
      res.status(200).json({
        success: true,
        providerConfigured: Boolean(resolvedKey.key),
        services: status,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to load VTU service status.' });
    }
  });

  app.post('/api/admin/vtu/services-status', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);
      const current = await loadVtuServicesStatus(suToken);

      const next: VtuServicesStatus = {
        data: typeof req.body?.data === 'boolean' ? req.body.data : current.data,
        airtime: typeof req.body?.airtime === 'boolean' ? req.body.airtime : current.airtime,
        electricity:
          typeof req.body?.electricity === 'boolean' ? req.body.electricity : current.electricity,
        cable: typeof req.body?.cable === 'boolean' ? req.body.cable : current.cable,
        exam: typeof req.body?.exam === 'boolean' ? req.body.exam : current.exam,
        updatedAt: new Date().toISOString(),
        updatedBy: admin.staffName,
      };

      await saveVtuServicesStatus(next, suToken);
      await recordPlusOneLog(
        {
          action: 'vtu_services_toggle',
          method: 'POST',
          endpoint: '/api/admin/vtu/services-status',
          reference: `VTU-TOGGLE-${Date.now()}`,
          request: {
            data: next.data,
            airtime: next.airtime,
            electricity: next.electricity,
            cable: next.cable,
            exam: next.exam,
            updatedBy: admin.staffName,
          },
          responseStatus: 200,
          response: next,
          durationMs: 0,
          ok: true,
        },
        suToken
      );

      res.status(200).json({
        success: true,
        services: next,
        message: 'VTU service availability updated.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to update VTU services.' });
    }
  });

  // ==================== 8B2. AIRTIME DISCOUNT SETTINGS (PER-NETWORK % + CUSTOMER DISPLAY TOGGLE) ====================

  const AIRTIME_SETTINGS_CONFIG_KEY = 'naznet_airtime_settings_v1';
  const LOCAL_AIRTIME_SETTINGS_PATH = path.resolve(process.cwd(), '.naznet-airtime-settings.json');

  interface AirtimeNetworkRateMap {
    MTN: number;
    Airtel: number;
    Glo: number;
    '9mobile': number;
  }

  interface AirtimeDiscountSettings {
    discounts: AirtimeNetworkRateMap;
    providerDiscounts: AirtimeNetworkRateMap;
    showDiscountToCustomer: boolean;
    minAmount: number;
    maxAmount: number;
    updatedAt: string;
    updatedBy: string;
  }

  let airtimeSettingsCache: AirtimeDiscountSettings | null = null;

  function clampPercent(val: unknown, fallback: number, max = 20): number {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    const clamped = Math.min(max, Math.max(0, n));
    return Math.round(clamped * 100) / 100;
  }

  function readLocalAirtimeSettings(): Partial<AirtimeDiscountSettings> | null {
    try {
      if (!fs.existsSync(LOCAL_AIRTIME_SETTINGS_PATH)) return null;
      const raw = fs.readFileSync(LOCAL_AIRTIME_SETTINGS_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  function writeLocalAirtimeSettings(settings: AirtimeDiscountSettings) {
    try {
      fs.writeFileSync(LOCAL_AIRTIME_SETTINGS_PATH, JSON.stringify(settings), 'utf8');
    } catch {
      // non-fatal
    }
  }

  function normalizeAirtimeSettings(src: any): AirtimeDiscountSettings {
    const d = src?.discounts && typeof src.discounts === 'object' ? src.discounts : {};
    const p =
      src?.providerDiscounts && typeof src.providerDiscounts === 'object'
        ? src.providerDiscounts
        : {};
    return {
      discounts: {
        MTN: clampPercent(d.MTN ?? d.mtn, 2, 20),
        Airtel: clampPercent(d.Airtel ?? d.airtel, 2, 20),
        Glo: clampPercent(d.Glo ?? d.glo, 2, 20),
        '9mobile': clampPercent(d['9mobile'] ?? d.ninemobile, 2, 20),
      },
      providerDiscounts: {
        MTN: clampPercent(p.MTN ?? p.mtn, 3, 25),
        Airtel: clampPercent(p.Airtel ?? p.airtel, 3, 25),
        Glo: clampPercent(p.Glo ?? p.glo, 3, 25),
        '9mobile': clampPercent(p['9mobile'] ?? p.ninemobile, 3, 25),
      },
      showDiscountToCustomer: src?.showDiscountToCustomer !== false,
      minAmount: 50,
      maxAmount: 50000,
      updatedAt:
        typeof src?.updatedAt === 'string' ? src.updatedAt : new Date().toISOString(),
      updatedBy: typeof src?.updatedBy === 'string' ? src.updatedBy : 'System',
    };
  }

  async function loadAirtimeDiscountSettings(
    suToken: string | null
  ): Promise<AirtimeDiscountSettings> {
    if (airtimeSettingsCache) return airtimeSettingsCache;
    const local = readLocalAirtimeSettings();
    const stored = await readPbSetting(AIRTIME_SETTINGS_CONFIG_KEY, suToken || lastSeenSuToken);
    const pbVal = stored?.value && typeof stored.value === 'object' ? stored.value : null;
    airtimeSettingsCache = normalizeAirtimeSettings(pbVal || local || {});
    return airtimeSettingsCache;
  }

  async function saveAirtimeDiscountSettings(
    next: AirtimeDiscountSettings,
    suToken: string | null
  ): Promise<AirtimeDiscountSettings> {
    airtimeSettingsCache = next;
    writeLocalAirtimeSettings(next);
    await writePbSetting(
      AIRTIME_SETTINGS_CONFIG_KEY,
      next,
      suToken || lastSeenSuToken,
      next.updatedBy
    );
    return next;
  }

  function calculateWholeNairaAirtimeYouPay(faceAmount: number, discountPercent: number): {
    faceAmount: number;
    discountPercent: number;
    youPay: number;
    youSave: number;
  } {
    const cleanAmount = Math.max(0, Math.round(faceAmount));
    const pct = clampPercent(discountPercent, 0, 20);
    const youPay = Math.max(1, Math.round(cleanAmount - (cleanAmount * pct) / 100));
    const youSave = Math.max(0, cleanAmount - youPay);
    return {
      faceAmount: cleanAmount,
      discountPercent: pct,
      youPay,
      youSave,
    };
  }

  // Public customer-safe airtime discount endpoint (omits internal provider cost margins)
  app.get('/api/vtu/airtime-settings', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const cfg = await loadAirtimeDiscountSettings(suToken);
      res.status(200).json({
        success: true,
        settings: {
          discounts: cfg.discounts,
          showDiscountToCustomer: cfg.showDiscountToCustomer,
          minAmount: cfg.minAmount,
          maxAmount: cfg.maxAmount,
          updatedAt: cfg.updatedAt,
        },
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to load airtime settings.',
      });
    }
  });

  // Admin-only full airtime discount settings (includes provider cost % off)
  app.get('/api/admin/vtu/airtime-settings', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);
      const cfg = await loadAirtimeDiscountSettings(suToken);
      res.status(200).json({ success: true, settings: cfg });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to load admin airtime settings.',
      });
    }
  });

  app.post('/api/admin/vtu/airtime-settings', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);
      const current = await loadAirtimeDiscountSettings(suToken);

      const inDiscounts =
        req.body?.discounts && typeof req.body.discounts === 'object' ? req.body.discounts : {};
      const inProvider =
        req.body?.providerDiscounts && typeof req.body.providerDiscounts === 'object'
          ? req.body.providerDiscounts
          : {};

      const next: AirtimeDiscountSettings = {
        discounts: {
          MTN:
            inDiscounts.MTN !== undefined
              ? clampPercent(inDiscounts.MTN, current.discounts.MTN, 20)
              : current.discounts.MTN,
          Airtel:
            inDiscounts.Airtel !== undefined
              ? clampPercent(inDiscounts.Airtel, current.discounts.Airtel, 20)
              : current.discounts.Airtel,
          Glo:
            inDiscounts.Glo !== undefined
              ? clampPercent(inDiscounts.Glo, current.discounts.Glo, 20)
              : current.discounts.Glo,
          '9mobile':
            inDiscounts['9mobile'] !== undefined
              ? clampPercent(inDiscounts['9mobile'], current.discounts['9mobile'], 20)
              : current.discounts['9mobile'],
        },
        providerDiscounts: {
          MTN:
            inProvider.MTN !== undefined
              ? clampPercent(inProvider.MTN, current.providerDiscounts.MTN, 25)
              : current.providerDiscounts.MTN,
          Airtel:
            inProvider.Airtel !== undefined
              ? clampPercent(inProvider.Airtel, current.providerDiscounts.Airtel, 25)
              : current.providerDiscounts.Airtel,
          Glo:
            inProvider.Glo !== undefined
              ? clampPercent(inProvider.Glo, current.providerDiscounts.Glo, 25)
              : current.providerDiscounts.Glo,
          '9mobile':
            inProvider['9mobile'] !== undefined
              ? clampPercent(inProvider['9mobile'], current.providerDiscounts['9mobile'], 25)
              : current.providerDiscounts['9mobile'],
        },
        showDiscountToCustomer:
          typeof req.body?.showDiscountToCustomer === 'boolean'
            ? req.body.showDiscountToCustomer
            : current.showDiscountToCustomer,
        minAmount: 50,
        maxAmount: 50000,
        updatedAt: new Date().toISOString(),
        updatedBy: admin.staffName,
      };

      await saveAirtimeDiscountSettings(next, suToken);
      res.status(200).json({
        success: true,
        settings: next,
        message: 'Airtime discount settings saved.',
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to save airtime discount settings.',
      });
    }
  });

  // ==================== 8C. SHARED ATOMIC VTU DEBIT-FIRST + AUTO-REFUND HELPER ====================

  interface AtomicVtuPurchaseSpec {
    serviceKey: 'airtime' | 'electricity' | 'cable' | 'exam';
    serviceLabel: string;
    logAction: PlusOneApiLogEntry['action'];
    providerPath: string;
    txService: string;
    txDetailsPending: string;
    txDetailsBase: string;
    amount: number;
    providerCost: number;
    referencePrefix: string;
    rawReference: string;
    providerBody: Record<string, any>;
    extraResponseFields?: Record<string, any>;
    extractActualProviderCost?: (body: any, fallbackCost: number) => number;
    extractFulfillment?: (body: any) => {
      token?: string;
      units?: string;
      pins?: Array<{ pin: string; serial: string }>;
      customerName?: string;
      extraSummary?: string;
    };
  }

  async function executeAtomicVtuPurchase(
    req: Request,
    res: Response,
    spec: AtomicVtuPurchaseSpec
  ): Promise<void> {
    let lockRef = '';
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        res.status(401).json({ success: false, message: `Please sign in to use ${spec.serviceLabel}.` });
        return;
      }
      if (authUser.isFrozen) {
        res.status(403).json({
          success: false,
          message: 'Your account is restricted. Please contact Naznet Support.',
        });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);

      const vtuStatus = await loadVtuServicesStatus(suToken);
      if (!vtuStatus[spec.serviceKey]) {
        res.status(503).json({
          success: false,
          code: 'SERVICE_DISABLED',
          message: `${spec.serviceLabel} is temporarily turned OFF by Admin. Please try again shortly.`,
        });
        return;
      }

      const sellingPrice = roundNaira(Number(spec.amount) || 0);
      const buyPrice = roundNaira(Math.max(0, Number(spec.providerCost) || 0));
      if (sellingPrice <= 0) {
        res.status(400).json({ success: false, message: 'Invalid transaction amount.' });
        return;
      }

      const cleanRef = String(spec.rawReference || '').trim();
      if (cleanRef && !/^[a-zA-Z0-9_-]{6,80}$/.test(cleanRef)) {
        res.status(400).json({ success: false, message: 'Invalid transaction reference format.' });
        return;
      }
      const reference = resolveVtuTransactionId(cleanRef);

      // Double-charge guard #1: In-flight reference lock
      if (inFlightReferences.has(reference)) {
        res.status(409).json({
          success: false,
          status: 'pending',
          reference,
          message: 'This purchase is already in progress. Please wait a moment.',
        });
        return;
      }
      inFlightReferences.add(reference);
      lockRef = reference;

      const authTok = suToken || authUser.token;
      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${authTok}`,
      };

      // Double-charge guard #2: Existing reference lookup in PocketBase
      try {
        const refFilter = encodeURIComponent(
          `reference="${escapePbFilterLiteral(reference)}" && user_id="${escapePbFilterLiteral(authUser.id)}"`
        );
        const existingRes = await fetch(
          `${pbBase}/api/collections/transactions/records?perPage=1&filter=${refFilter}`,
          { method: 'GET', headers: pbHeaders }
        );
        if (existingRes.ok) {
          const existingData = (await existingRes.json()) as any;
          const existingTx = Array.isArray(existingData?.items) ? existingData.items[0] : null;
          if (existingTx?.id) {
            const st = String(existingTx.status || '').toLowerCase();
            const curBal = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
            if (['completed', 'success', 'successful'].includes(st)) {
              res.status(200).json({
                success: true,
                duplicate: true,
                status: 'success',
                reference,
                transactionId: String(existingTx.id),
                newBalance: curBal.balance,
                message: `${spec.serviceLabel} purchase already completed for this reference.`,
              });
              return;
            }
            if (st === 'pending' || st === 'processing') {
              res.status(202).json({
                success: false,
                duplicate: true,
                status: 'pending',
                reference,
                transactionId: String(existingTx.id),
                newBalance: curBal.balance,
                message: 'Purchase is still being verified with provider. No second debit made.',
              });
              return;
            }
            res.status(400).json({
              success: false,
              duplicate: true,
              refunded: true,
              status: 'failed',
              reference,
              transactionId: String(existingTx.id),
              newBalance: curBal.balance,
              message: 'Previous attempt failed and was refunded. Please tap Pay again to retry.',
            });
            return;
          }
        }
      } catch {
        // continue if transient lookup error
      }

      // Check PlusOneData API key configured on backend
      const resolvedKey = await resolvePlusOneApiKey(suToken);
      if (!resolvedKey.key) {
        res.status(503).json({
          success: false,
          message: 'VTU provider is not configured yet. Please contact Admin.',
        });
        return;
      }

      // Check Naznet wallet balance >= sellingPrice
      const preBalCheck = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
      const preDebitBalance = roundNaira(preBalCheck.balance);
      if (preDebitBalance < sellingPrice) {
        res.status(400).json({
          success: false,
          code: 'INSUFFICIENT_FUNDS',
          balance: preDebitBalance,
          required: sellingPrice,
          message: `Insufficient Funds. Your balance is ₦${preDebitBalance.toLocaleString()} and this transaction costs ₦${sellingPrice.toLocaleString()}.`,
        });
        return;
      }

      // STEP 1: RECORD PENDING TRANSACTION & PROTECT WALLET (REFUNDS IMMEDIATELY IF PROVIDER FAILS)
      const profit = roundNaira(Math.max(0, sellingPrice - buyPrice));
      const nowIso = new Date().toISOString();
      const createTxRes = await fetch(`${pbBase}/api/collections/transactions/records`, {
        method: 'POST',
        headers: pbHeaders,
        body: JSON.stringify({
          user_id: authUser.id,
          user_phone: authUser.phone || '',
          type: spec.serviceKey,
          category: spec.serviceKey,
          receipt_type: 'vtu',
          method: 'Naznet Wallet',
          service: spec.txService,
          details: `${spec.txDetailsPending} | Ref: ${reference} [PENDING]`,
          amount: sellingPrice,
          provider_cost: buyPrice,
          profit,
          status: 'pending',
          reference,
          metadata: {
            receipt_type: 'vtu',
            provider: 'PlusOneData',
            wallet_balance_before: preDebitBalance,
            wallet_balance_after: Math.max(0, roundNaira(preDebitBalance - sellingPrice)),
          },
          created_at: nowIso,
        }),
      });

      if (!createTxRes.ok) {
        const errTxt = await createTxRes.text().catch(() => '');
        res.status(500).json({
          success: false,
          message: `Unable to debit wallet before purchase (${createTxRes.status}): ${errTxt.slice(0, 120)}`,
        });
        return;
      }

      const createdTx = (await createTxRes.json()) as any;
      const txId = String(createdTx?.id || '');
      const postDebitCalc = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
      const postDebitBalance =
        postDebitCalc.txCount > 0 && postDebitCalc.balance !== preDebitBalance
          ? roundNaira(postDebitCalc.balance)
          : Math.max(0, roundNaira(preDebitBalance - sellingPrice));

      await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(authUser.id)}`, {
        method: 'PATCH',
        headers: pbHeaders,
        body: JSON.stringify({ wallet_balance: postDebitBalance }),
      }).catch(() => undefined);

      const refundAndMarkFailed = async (reason: string) => {
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'failed',
              profit: 0,
              provider_cost: 0,
              details: `${spec.txDetailsBase} | Ref: ${reference} | FAILED & REFUNDED: ${reason.slice(0, 140)}`,
            }),
          }).catch(() => undefined);
        }

        const afterRefundCalc = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
        const restoredBalance =
          afterRefundCalc.balance >= preDebitBalance
            ? roundNaira(afterRefundCalc.balance)
            : preDebitBalance;

        await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(authUser.id)}`, {
          method: 'PATCH',
          headers: pbHeaders,
          body: JSON.stringify({ wallet_balance: restoredBalance }),
        }).catch(() => undefined);

        return restoredBalance;
      };

      // STEP 2: CALL PLUSONEDATA LIVE API
      const providerPayload = {
        ...spec.providerBody,
        'request-id': reference,
        ident: reference,
        ref: reference,
      };

      const providerRes = await callPlusOneApi({
        action: spec.logAction,
        method: 'POST',
        path: spec.providerPath,
        reference,
        body: providerPayload,
        suToken,
        allowSchemeRetry: false,
      });

      if (providerRes.status === null) {
        const restoredBalance = await refundAndMarkFailed(
          providerRes.error || 'Provider timeout'
        );
        res.status(504).json({
          success: false,
          refunded: true,
          status: 'failed',
          reference,
          transactionId: txId,
          newBalance: restoredBalance,
          message: `Purchase Failed - Refunded (${providerRes.error || 'Provider timed out'}).`,
        });
        return;
      }

      const outcome = interpretPlusOnePurchaseOutcome(providerRes.status, providerRes.data);
      const fulfillment = spec.extractFulfillment ? spec.extractFulfillment(providerRes.data) : {};

      if (outcome.state === 'success') {
        const finalProviderCost = spec.extractActualProviderCost
          ? roundNaira(Math.max(0, spec.extractActualProviderCost(providerRes.data, buyPrice)))
          : buyPrice;
        const finalProfit = roundNaira(Math.max(0, sellingPrice - finalProviderCost));
        const extraSuffix = fulfillment.extraSummary ? ` | ${fulfillment.extraSummary}` : '';
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'completed',
              type: spec.serviceKey,
              receipt_type: 'vtu',
              token: fulfillment.token || '',
              provider_cost: finalProviderCost,
              profit: finalProfit,
              details: `${spec.txDetailsBase} | Ref: ${reference}${
                outcome.providerTxId ? ` | P1#${outcome.providerTxId}` : ''
              }${extraSuffix}`,
              metadata: {
                receipt_type: 'vtu',
                provider: 'PlusOneData',
                wallet_balance_before: preDebitBalance,
                wallet_balance_after: postDebitBalance,
                token: fulfillment.token || '',
                status_message: (outcome.message || `${spec.serviceLabel} completed successfully.`).slice(0, 160),
              },
            }),
          }).catch(() => undefined);
        }

        res.status(200).json({
          success: true,
          provider: 'plusonedata',
          status: 'success',
          reference,
          providerRef: outcome.providerRef || reference,
          providerTxId: outcome.providerTxId || undefined,
          transactionId: txId,
          amount: sellingPrice,
          providerCost: finalProviderCost,
          profit: finalProfit,
          previousBalance: preDebitBalance,
          newBalance: postDebitBalance,
          token: fulfillment.token,
          units: fulfillment.units,
          pins: fulfillment.pins,
          customerName: fulfillment.customerName,
          ...(spec.extraResponseFields || {}),
          message: outcome.message || `${spec.serviceLabel} completed successfully.`,
        });
        return;
      }

      if (outcome.state === 'pending') {
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'pending',
              details: `${spec.txDetailsBase} | Ref: ${reference}${
                outcome.providerTxId ? ` | P1#${outcome.providerTxId}` : ''
              } | Processing`,
            }),
          }).catch(() => undefined);
        }

        res.status(202).json({
          success: true,
          provider: 'plusonedata',
          status: 'pending',
          reference,
          providerRef: outcome.providerRef || reference,
          providerTxId: outcome.providerTxId || undefined,
          transactionId: txId,
          amount: sellingPrice,
          previousBalance: preDebitBalance,
          newBalance: postDebitBalance,
          token: fulfillment.token,
          pins: fulfillment.pins,
          message: `${spec.serviceLabel} order is processing with provider.`,
        });
        return;
      }

      const restoredBalance = await refundAndMarkFailed(outcome.message);
      res.status(502).json({
        success: false,
        refunded: true,
        provider: 'plusonedata',
        status: 'failed',
        reference,
        transactionId: txId,
        newBalance: restoredBalance,
        message: `Purchase Failed - Refunded (${outcome.message}).`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || `Unexpected error processing ${spec.serviceLabel}.`,
      });
    } finally {
      if (lockRef) inFlightReferences.delete(lockRef);
    }
  }

  // ==================== 8D. LIVE AIRTIME (POST /api/vtu/airtime & /api/airtime) ====================

  const handleBuyAirtime = async (req: Request, res: Response) => {
    const network = normalizeNetwork(req.body?.network);
    if (!network) {
      res.status(400).json({ success: false, message: 'Select a valid network (MTN, Airtel, Glo, 9mobile).' });
      return;
    }

    const rawPhone = String(req.body?.phone_number ?? req.body?.phone ?? '').replace(/\D/g, '');
    const phone =
      rawPhone.startsWith('234') && rawPhone.length === 13 ? `0${rawPhone.slice(3)}` : rawPhone;
    if (!/^0[789][01]\d{8}$/.test(phone)) {
      res.status(400).json({
        success: false,
        message: 'Enter a valid 11-digit Nigerian phone number (e.g. 08012345678).',
      });
      return;
    }

    const faceAmount = Math.round(Number(req.body?.amount ?? 0));
    if (!Number.isFinite(faceAmount) || faceAmount < 50 || faceAmount > 50000) {
      res.status(400).json({
        success: false,
        message: 'Airtime amount must be between ₦50 and ₦50,000.',
      });
      return;
    }

    // Authoritative server-side discount & profit calculation (never trusts client price)
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    const airtimeCfg = await loadAirtimeDiscountSettings(suToken);
    const customerDiscountPct = airtimeCfg.discounts[network] ?? 2;
    const providerDiscountPct = airtimeCfg.providerDiscounts[network] ?? 3;
    const pricing = calculateWholeNairaAirtimeYouPay(faceAmount, customerDiscountPct);
    const estimatedProviderCost = Math.max(
      1,
      Math.round(faceAmount - (faceAmount * providerDiscountPct) / 100)
    );

    const providerNetworkId = NETWORK_TO_ID[network];
    const rawReference = String(req.body?.reference ?? req.body?.idempotencyKey ?? '').trim();
    const discountNote =
      pricing.youSave > 0
        ? ` (Paid ₦${pricing.youPay.toLocaleString()} • ${pricing.discountPercent}% off, Saved ₦${pricing.youSave.toLocaleString()})`
        : '';

    await executeAtomicVtuPurchase(req, res, {
      serviceKey: 'airtime',
      serviceLabel: 'Buy Airtime',
      logAction: 'buy_airtime',
      providerPath: '/api/airtime/',
      txService: `${network} Airtime`,
      txDetailsPending: `${network} ₦${faceAmount.toLocaleString()} Airtime to ${phone}${discountNote}`,
      txDetailsBase: `${network} ₦${faceAmount.toLocaleString()} Airtime to ${phone}${discountNote}`,
      // Debit ONLY YouPay from the customer wallet, while sending full faceAmount to PlusOneData
      amount: pricing.youPay,
      providerCost: estimatedProviderCost,
      referencePrefix: 'NAZAIR',
      rawReference,
      extraResponseFields: {
        faceAmount,
        discountPercent: pricing.discountPercent,
        discountSaved: pricing.youSave,
      },
      extractActualProviderCost: (body, fallbackCost) => {
        const d = body?.data || body || {};
        const charged = parseNairaNumber(
          d.paid_amount ?? d.amount_paid ?? d.charged_amount ?? d.cost ?? d.price
        );
        if (charged !== null && charged > 0 && charged <= faceAmount) {
          return Math.round(charged);
        }
        return fallbackCost;
      },
      providerBody: {
        network: String(providerNetworkId),
        network_id: providerNetworkId,
        phone,
        mobile_number: phone,
        amount: faceAmount,
        airtime_type: 'VTU',
        ported_number: true,
        Ported_number: true,
      },
    });
  };

  app.post('/api/vtu/airtime', handleBuyAirtime);
  app.post('/api/airtime', handleBuyAirtime);

  // ==================== 8E. LIVE ELECTRICITY (PROVIDERS + VERIFY METER + BUY) ====================

  interface ElectricityProviderItem {
    id: string;
    code: string;
    name: string;
    shortName: string;
    minAmount: number;
  }

  const FALLBACK_DISCOS: ElectricityProviderItem[] = [
    { id: '1', code: 'IKEDC', name: 'Ikeja Electric (IKEDC)', shortName: 'IKEDC', minAmount: 500 },
    { id: '2', code: 'EKEDC', name: 'Eko Electric (EKEDC)', shortName: 'EKEDC', minAmount: 500 },
    { id: '3', code: 'KEDCO', name: 'Kano Electric (KEDCO)', shortName: 'KEDCO', minAmount: 500 },
    { id: '4', code: 'PHED', name: 'Port Harcourt Electric (PHED)', shortName: 'PHED', minAmount: 500 },
    { id: '5', code: 'JED', name: 'Jos Electric (JED)', shortName: 'JED', minAmount: 500 },
    { id: '6', code: 'IBEDC', name: 'Ibadan Electric (IBEDC)', shortName: 'IBEDC', minAmount: 500 },
    { id: '7', code: 'KAEDCO', name: 'Kaduna Electric (KAEDCO)', shortName: 'KAEDCO', minAmount: 500 },
    { id: '8', code: 'AEDC', name: 'Abuja Electric (AEDC)', shortName: 'AEDC', minAmount: 500 },
    { id: '9', code: 'EEDC', name: 'Enugu Electric (EEDC)', shortName: 'EEDC', minAmount: 500 },
    { id: '10', code: 'BEDC', name: 'Benin Electric (BEDC)', shortName: 'BEDC', minAmount: 500 },
    { id: '11', code: 'YEDC', name: 'Yola Electric (YEDC)', shortName: 'YEDC', minAmount: 500 },
    { id: '12', code: 'ABA', name: 'Aba Power Electric', shortName: 'ABA', minAmount: 500 },
  ];

  let cachedElectricityProviders: ElectricityProviderItem[] = [];
  let electricityProvidersCachedAt = 0;

  function parseElectricityProviders(payload: any): ElectricityProviderItem[] {
    const rawList: any[] = Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.providers)
      ? payload.providers
      : Array.isArray(payload?.discos)
      ? payload.discos
      : Array.isArray(payload)
      ? payload
      : [];

    const out: ElectricityProviderItem[] = [];
    const seen = new Set<string>();
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id ?? item.provider_id ?? item.disco_id ?? item.eId ?? item.code ?? '').trim();
      const rawName = String(item.name ?? item.provider ?? item.disco ?? item.plan ?? item.title ?? '').trim();
      if (!id && !rawName) continue;
      const key = id || rawName.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const codeMatch = rawName.match(/\(([A-Z]{3,8})\)/);
      const code = String(item.code || item.short_name || codeMatch?.[1] || rawName.split(' ')[0] || id)
        .toUpperCase()
        .slice(0, 12);
      out.push({
        id: id || code,
        code,
        name: rawName || code,
        shortName: code,
        minAmount: Math.max(500, Number(item.min_amount ?? item.minAmount ?? 500) || 500),
      });
    }
    return out;
  }

  async function loadElectricityProviders(
    suToken: string | null,
    force = false
  ): Promise<{ providers: ElectricityProviderItem[]; live: boolean }> {
    const now = Date.now();
    if (!force && cachedElectricityProviders.length > 0 && now - electricityProvidersCachedAt < 10 * 60 * 1000) {
      return { providers: cachedElectricityProviders, live: true };
    }
    const resolvedKey = await resolvePlusOneApiKey(suToken);
    if (resolvedKey.key) {
      const apiRes = await callPlusOneApi({
        action: 'fetch_electricity_providers',
        method: 'GET',
        path: '/api/electricity/providers/',
        reference: `ELEC-PROV-${Date.now()}`,
        suToken,
        allowSchemeRetry: true,
      });
      if (apiRes.ok && apiRes.data) {
        const parsed = parseElectricityProviders(apiRes.data);
        if (parsed.length > 0) {
          cachedElectricityProviders = parsed;
          electricityProvidersCachedAt = now;
          return { providers: parsed, live: true };
        }
      }
    }
    return {
      providers: cachedElectricityProviders.length > 0 ? cachedElectricityProviders : FALLBACK_DISCOS,
      live: cachedElectricityProviders.length > 0,
    };
  }

  function toDiscoSlug(nameOrCode: string): string {
    return String(nameOrCode || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  type MeterTypeWireFormat = 'lower' | 'upper' | 'numeric';
  let cachedPlusOneMeterTypeFormat: MeterTypeWireFormat = 'lower';

  function formatMeterTypeForWire(
    normalized: 'prepaid' | 'postpaid',
    format: MeterTypeWireFormat
  ): string | number {
    if (format === 'upper') return normalized === 'postpaid' ? 'POSTPAID' : 'PREPAID';
    if (format === 'numeric') return normalized === 'postpaid' ? 2 : 1;
    return normalized;
  }

  function resolveDiscoProvider(
    requested: string,
    providers: ElectricityProviderItem[]
  ): ElectricityProviderItem | null {
    const q = String(requested || '').trim().toLowerCase();
    if (!q) return null;
    const qSlug = toDiscoSlug(q);
    const exact = providers.find(
      (p) =>
        p.id.toLowerCase() === q ||
        p.code.toLowerCase() === q ||
        p.name.toLowerCase() === q ||
        p.shortName.toLowerCase() === q ||
        toDiscoSlug(p.name) === qSlug
    );
    if (exact) return exact;
    return (
      providers.find(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          toDiscoSlug(p.name).includes(qSlug) ||
          qSlug.includes(toDiscoSlug(p.code)) ||
          q.includes(p.code.toLowerCase()) ||
          q.includes(p.shortName.toLowerCase())
      ) || null
    );
  }

  app.get('/api/vtu/electricity/providers', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const { providers, live } = await loadElectricityProviders(suToken, req.query.refresh === '1');
      res.status(200).json({ success: true, live, providers });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to load DISCO providers.' });
    }
  });

  app.post('/api/vtu/electricity/verify', async (req: Request, res: Response) => {
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        res.status(401).json({ success: false, message: 'Please sign in to verify a meter.' });
        return;
      }

      const meterNumber = String(
        req.body?.meterNumber ?? req.body?.meter_number ?? req.body?.meternumber ?? ''
      ).replace(/\s+/g, '');
      if (!/^\d{6,20}$/.test(meterNumber)) {
        res.status(400).json({ success: false, message: 'Enter a valid meter number (6–20 digits).' });
        return;
      }

      // Auto-default to "prepaid" whenever meter type is omitted or empty
      const rawMeterType = String(
        req.body?.meterType ?? req.body?.meter_type ?? req.body?.metertype ?? ''
      )
        .trim()
        .toLowerCase();
      const meterType: 'prepaid' | 'postpaid' =
        rawMeterType === 'postpaid' || rawMeterType === '2' ? 'postpaid' : 'prepaid';

      const requestedDisco = String(
        req.body?.provider ?? req.body?.provider_id ?? req.body?.disco ?? req.body?.discoId ?? ''
      ).trim();

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const { providers } = await loadElectricityProviders(suToken);
      const disco = resolveDiscoProvider(requestedDisco, providers);
      if (!disco) {
        res.status(400).json({ success: false, message: 'Please select a valid electricity provider (DISCO).' });
        return;
      }

      const discoSlug = toDiscoSlug(disco.name) || disco.code.toLowerCase();
      const formatOrder: MeterTypeWireFormat[] = Array.from(
        new Set<MeterTypeWireFormat>([cachedPlusOneMeterTypeFormat, 'lower', 'upper', 'numeric'])
      );

      let apiRes: Awaited<ReturnType<typeof callPlusOneApi>> | null = null;
      for (const fmt of formatOrder) {
        const wireType = formatMeterTypeForWire(meterType, fmt);
        const payload = {
          provider: disco.id,
          provider_id: disco.id,
          disco: discoSlug,
          disco_name: disco.id,
          meter_number: meterNumber,
          meternumber: meterNumber,
          meter_type: wireType,
          metertype: wireType,
          meterType: wireType,
          mtype: wireType,
          type: wireType,
        };

        apiRes = await callPlusOneApi({
          action: 'verify_meter',
          method: 'POST',
          path: '/api/electricity/verify/',
          reference: `MVER-${Date.now()}`,
          body: payload,
          suToken,
          allowSchemeRetry: true,
        });

        const errText = String(
          apiRes.data?.msg ?? apiRes.data?.message ?? apiRes.data?.data?.msg ?? apiRes.error ?? ''
        ).toLowerCase();
        const isMeterTypeRejection =
          !apiRes.ok &&
          (errText.includes('meter type') ||
            errText.includes('metertype') ||
            errText.includes('mtype'));

        if (!isMeterTypeRejection) {
          if (apiRes.ok) cachedPlusOneMeterTypeFormat = fmt;
          break;
        }
      }

      if (!apiRes) {
        res.status(502).json({ success: false, verified: false, message: 'Unable to reach electricity provider.' });
        return;
      }

      const d = apiRes.data?.data || apiRes.data || {};
      const statusStr = String(apiRes.data?.status ?? d.status ?? '').trim().toLowerCase();
      const customerName = String(
        d.Customer_Name ??
          d.customer_name ??
          d.customerName ??
          d.name ??
          d.Account_Name ??
          d.account_name ??
          d.msg_name ??
          (statusStr === 'success' && typeof apiRes.data?.name === 'string' ? apiRes.data.name : '') ??
          ''
      ).trim();
      const address = String(
        d.Address ?? d.address ?? d.customer_address ?? d.Customer_Address ?? ''
      ).trim();
      const isInvalid =
        !apiRes.ok ||
        d.invalid === true ||
        statusStr === 'fail' ||
        statusStr === 'failed' ||
        statusStr === 'error' ||
        (!customerName && !d.valid && statusStr !== 'success');

      if (isInvalid) {
        const providerErr = String(
          d.msg ||
            d.message ||
            apiRes.data?.msg ||
            apiRes.data?.message ||
            apiRes.error ||
            ''
        ).trim();
        res.status(400).json({
          success: false,
          verified: false,
          message:
            providerErr ||
            'Could not verify meter number. Please check the meter number, meter type, and DISCO.',
        });
        return;
      }

      res.status(200).json({
        success: true,
        verified: true,
        providerId: disco.id,
        providerName: disco.name,
        disco: discoSlug,
        meterNumber,
        meterType: meterType === 'postpaid' ? 'Postpaid' : 'Prepaid',
        customerName: customerName || 'Verified Meter Customer',
        address,
        minAmount: Number(d.min_amount ?? disco.minAmount ?? 500) || 500,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Meter verification failed.' });
    }
  });

  const handleBuyElectricity = async (req: Request, res: Response) => {
    const meterNumber = String(
      req.body?.meterNumber ?? req.body?.meter_number ?? req.body?.meternumber ?? ''
    ).replace(/\s+/g, '');
    if (!/^\d{6,20}$/.test(meterNumber)) {
      res.status(400).json({ success: false, message: 'Enter a valid meter number (6–20 digits).' });
      return;
    }

    const rawMeterType = String(
      req.body?.meterType ?? req.body?.meter_type ?? req.body?.metertype ?? ''
    )
      .trim()
      .toLowerCase();
    const meterTypeLower: 'prepaid' | 'postpaid' =
      rawMeterType === 'postpaid' || rawMeterType === '2' ? 'postpaid' : 'prepaid';
    const meterTypeLabel = meterTypeLower === 'postpaid' ? 'Postpaid' : 'Prepaid';
    const wireMeterType = formatMeterTypeForWire(meterTypeLower, cachedPlusOneMeterTypeFormat);

    const amount = roundNaira(Number(req.body?.amount ?? 0));
    if (!Number.isFinite(amount) || amount < 500 || amount > 500000) {
      res.status(400).json({
        success: false,
        message: 'Electricity amount must be between ₦500 and ₦500,000.',
      });
      return;
    }

    const requestedDisco = String(
      req.body?.provider ?? req.body?.provider_id ?? req.body?.disco ?? req.body?.discoId ?? ''
    ).trim();
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    const { providers } = await loadElectricityProviders(suToken);
    const disco = resolveDiscoProvider(requestedDisco, providers);
    if (!disco) {
      res.status(400).json({ success: false, message: 'Please select a valid electricity provider (DISCO).' });
      return;
    }

    const discoSlug = toDiscoSlug(disco.name) || disco.code.toLowerCase();
    const rawPhone = String(req.body?.phone ?? req.body?.phone_number ?? '').replace(/\D/g, '');
    const phone =
      rawPhone.startsWith('234') && rawPhone.length === 13
        ? `0${rawPhone.slice(3)}`
        : rawPhone || '08000000000';
    const customerName = String(req.body?.customerName || '').trim();
    const rawReference = String(req.body?.reference ?? req.body?.idempotencyKey ?? '').trim();

    await executeAtomicVtuPurchase(req, res, {
      serviceKey: 'electricity',
      serviceLabel: 'Electricity Bill',
      logAction: 'buy_electricity',
      providerPath: '/api/electricity/',
      txService: `Electricity (${disco.shortName})`,
      txDetailsPending: `${disco.shortName} ${meterTypeLabel} • Meter ${meterNumber}${
        customerName ? ` (${customerName})` : ''
      }`,
      txDetailsBase: `${disco.shortName} ${meterTypeLabel} • Meter ${meterNumber}${
        customerName ? ` (${customerName})` : ''
      }`,
      amount,
      providerCost: amount,
      referencePrefix: 'NAZELEC',
      rawReference,
      providerBody: {
        provider: disco.id,
        provider_id: disco.id,
        disco: discoSlug,
        disco_name: disco.id,
        meter_number: meterNumber,
        meternumber: meterNumber,
        meter_type: wireMeterType,
        metertype: wireMeterType,
        meterType: wireMeterType,
        mtype: wireMeterType,
        type: wireMeterType,
        amount,
        phone,
        customer_phone: phone,
      },
      extractFulfillment: (body) => {
        const d = body?.data || body || {};
        const token = String(
          d.token ?? d.Token ?? d.purchased_code ?? d.meter_token ?? d.pin ?? body?.token ?? ''
        ).trim();
        const units = String(d.units ?? d.Units ?? d.unit ?? '').trim();
        const cName = String(d.customer_name ?? d.Customer_Name ?? customerName ?? '').trim();
        return {
          token: token || undefined,
          units: units || undefined,
          customerName: cName || undefined,
          extraSummary: token ? `Token: ${token}${units ? ` (${units})` : ''}` : undefined,
        };
      },
    });
  };

  app.post('/api/vtu/electricity/buy', handleBuyElectricity);
  app.post('/api/electricity', handleBuyElectricity);

  // ==================== 8F. LIVE CABLE TV (PLANS + VERIFY SMARTCARD + BUY) ====================

  interface CablePlanItem {
    id: string;
    providerId: string;
    provider: 'DSTV' | 'GOTV' | 'STARTIMES' | string;
    name: string;
    price: number;
    providerCost: number;
    validity?: string;
  }

  const CABLE_NAME_TO_ID: Record<string, string> = {
    GOTV: '1',
    DSTV: '2',
    STARTIMES: '3',
  };

  const FALLBACK_CABLE_PLANS: CablePlanItem[] = [
    { id: 'dstv-padi', providerId: '2', provider: 'DSTV', name: 'DStv Padi', price: 3600, providerCost: 3600, validity: '30 Days' },
    { id: 'dstv-yanga', providerId: '2', provider: 'DSTV', name: 'DStv Yanga', price: 5100, providerCost: 5100, validity: '30 Days' },
    { id: 'dstv-confam', providerId: '2', provider: 'DSTV', name: 'DStv Confam', price: 9300, providerCost: 9300, validity: '30 Days' },
    { id: 'dstv-compact', providerId: '2', provider: 'DSTV', name: 'DStv Compact', price: 15700, providerCost: 15700, validity: '30 Days' },
    { id: 'dstv-compact-plus', providerId: '2', provider: 'DSTV', name: 'DStv Compact Plus', price: 25000, providerCost: 25000, validity: '30 Days' },
    { id: 'dstv-premium', providerId: '2', provider: 'DSTV', name: 'DStv Premium', price: 37000, providerCost: 37000, validity: '30 Days' },
    { id: 'gotv-smallie', providerId: '1', provider: 'GOTV', name: 'GOtv Smallie', price: 1575, providerCost: 1575, validity: '30 Days' },
    { id: 'gotv-jinja', providerId: '1', provider: 'GOTV', name: 'GOtv Jinja', price: 3300, providerCost: 3300, validity: '30 Days' },
    { id: 'gotv-jolli', providerId: '1', provider: 'GOTV', name: 'GOtv Jolli', price: 4850, providerCost: 4850, validity: '30 Days' },
    { id: 'gotv-max', providerId: '1', provider: 'GOTV', name: 'GOtv Max', price: 7200, providerCost: 7200, validity: '30 Days' },
    { id: 'gotv-supa', providerId: '1', provider: 'GOTV', name: 'GOtv Supa', price: 9600, providerCost: 9600, validity: '30 Days' },
    { id: 'startimes-nova', providerId: '3', provider: 'STARTIMES', name: 'StarTimes Nova', price: 1900, providerCost: 1900, validity: '30 Days' },
    { id: 'startimes-basic', providerId: '3', provider: 'STARTIMES', name: 'StarTimes Basic', price: 3700, providerCost: 3700, validity: '30 Days' },
    { id: 'startimes-smart', providerId: '3', provider: 'STARTIMES', name: 'StarTimes Smart', price: 4700, providerCost: 4700, validity: '30 Days' },
    { id: 'startimes-classic', providerId: '3', provider: 'STARTIMES', name: 'StarTimes Classic', price: 5500, providerCost: 5500, validity: '30 Days' },
    { id: 'startimes-super', providerId: '3', provider: 'STARTIMES', name: 'StarTimes Super', price: 9000, providerCost: 9000, validity: '30 Days' },
  ];

  let cachedCablePlans: CablePlanItem[] = [];
  let cachedCableProviderIds: Record<string, string> = { ...CABLE_NAME_TO_ID };
  let cablePlansCachedAt = 0;

  function normalizeCableProvider(raw: unknown): 'DSTV' | 'GOTV' | 'STARTIMES' | null {
    const s = String(raw || '').trim().toLowerCase();
    if (!s) return null;
    if (s.includes('dstv') || s === 'dstv') return 'DSTV';
    if (s.includes('gotv') || s === 'gotv') return 'GOTV';
    if (s.includes('star') || s.includes('startimes')) return 'STARTIMES';
    return null;
  }

  function parseCablePlansPayload(
    payload: any,
    knownProviderIds: Record<string, string> = {}
  ): {
    plans: CablePlanItem[];
    providerIds: Record<string, string>;
  } {
    const plans: CablePlanItem[] = [];
    const providerIds: Record<string, string> = { ...CABLE_NAME_TO_ID, ...knownProviderIds };
    const idToProvider = new Map<string, 'DSTV' | 'GOTV' | 'STARTIMES'>();
    for (const [k, v] of Object.entries(providerIds)) {
      const norm = normalizeCableProvider(k);
      if (norm && v) idToProvider.set(String(v), norm);
    }
    const seen = new Set<string>();

    const resolveProvFromRaw = (raw: any, fallbackProv?: string, fallbackProvId?: string): 'DSTV' | 'GOTV' | 'STARTIMES' => {
      const byName = normalizeCableProvider(
        raw?.provider_name ??
          raw?.cable_name ??
          raw?.cablename ??
          raw?.cable_provider ??
          raw?.provider ??
          raw?.cable ??
          raw?.network ??
          fallbackProv
      );
      if (byName) return byName;

      const pidCandidates = [
        raw?.provider_id,
        raw?.cable_id,
        raw?.cabletv_id,
        raw?.provider,
        raw?.cable,
        fallbackProvId,
      ];
      for (const cand of pidCandidates) {
        if (cand !== undefined && cand !== null) {
          const hit = idToProvider.get(String(cand).trim());
          if (hit) return hit;
        }
      }

      const byPlanName = normalizeCableProvider(
        raw?.name ?? raw?.plan_name ?? raw?.planName ?? raw?.plan ?? raw?.package ?? raw?.package_name
      );
      return byPlanName || 'DSTV';
    };

    const pushPlan = (raw: any, fallbackProv?: string, fallbackProvId?: string) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      const id = String(
        raw.id ??
          raw.plan_id ??
          raw.planId ??
          raw.cableplan_id ??
          raw.plan_code ??
          raw.code ??
          raw.cpId ??
          ''
      ).trim();
      const name = String(
        raw.name ??
          raw.plan_name ??
          raw.planName ??
          raw.package_name ??
          raw.plan ??
          raw.package ??
          raw.title ??
          raw.description ??
          ''
      ).trim();
      const price = parseNairaNumber(
        raw.display_price ??
          raw.price ??
          raw.plan_price ??
          raw.amount ??
          raw.user_price ??
          raw.userprice ??
          raw.plan_amount ??
          raw.cost ??
          raw.api_price ??
          raw.selling_price
      );
      if (!id || !name || price === null || price <= 0) return;

      const prov = resolveProvFromRaw(raw, fallbackProv, fallbackProvId);
      const provId = String(
        raw.provider_id ??
          raw.cable_id ??
          raw.cabletv_id ??
          fallbackProvId ??
          providerIds[prov] ??
          CABLE_NAME_TO_ID[prov]
      ).trim();
      if (provId) {
        providerIds[prov] = provId;
        idToProvider.set(provId, prov);
      }
      const dedupeKey = `${prov}:${id}`;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      plans.push({
        id,
        providerId: provId,
        provider: prov,
        name,
        price: roundNaira(price),
        providerCost: roundNaira(price),
        validity: formatValidityValue(raw.validity_days ?? raw.validity ?? raw.duration ?? raw.day ?? '30 Days'),
      });
    };

    const walk = (node: any, fallbackProv?: 'DSTV' | 'GOTV' | 'STARTIMES', fallbackProvId?: string) => {
      if (!node) return;
      if (Array.isArray(node)) {
        for (const item of node) {
          if (!item || typeof item !== 'object') continue;
          const nested =
            (Array.isArray(item.plans) && item.plans) ||
            (Array.isArray(item.cable_plans) && item.cable_plans) ||
            (Array.isArray(item.packages) && item.packages) ||
            (Array.isArray(item.bouquets) && item.bouquets) ||
            (Array.isArray(item.data) && item.data);
          if (nested) {
            const prov =
              normalizeCableProvider(item.name ?? item.provider ?? item.cable ?? item.title) ||
              fallbackProv;
            const provId =
              String(item.id ?? item.provider_id ?? item.cable_id ?? '').trim() || fallbackProvId;
            if (prov && provId) {
              providerIds[prov] = provId;
              idToProvider.set(provId, prov);
            }
            for (const sub of nested) pushPlan(sub, prov, provId);
          } else {
            pushPlan(item, fallbackProv, fallbackProvId);
          }
        }
      } else if (typeof node === 'object') {
        if (Array.isArray(node.plans)) {
          walk(node.plans, fallbackProv, fallbackProvId);
          return;
        }
        if (Array.isArray(node.cable_plans)) {
          walk(node.cable_plans, fallbackProv, fallbackProvId);
          return;
        }
        if (Array.isArray(node.data)) {
          walk(node.data, fallbackProv, fallbackProvId);
          return;
        }
        for (const [k, v] of Object.entries(node)) {
          const prov = normalizeCableProvider(k) || fallbackProv;
          if (Array.isArray(v)) {
            walk(v, prov, fallbackProvId);
          } else if (v && typeof v === 'object') {
            const vObj = v as any;
            const provId = String(vObj.id ?? vObj.provider_id ?? '').trim() || fallbackProvId;
            if (prov && provId) {
              providerIds[prov] = provId;
              idToProvider.set(provId, prov);
            }
            walk(vObj, prov, provId);
          }
        }
      }
    };

    const top = payload?.data ?? payload?.plans ?? payload?.cable_plans ?? payload;
    walk(top);

    plans.sort((a, b) => a.provider.localeCompare(b.provider) || a.price - b.price);
    return { plans, providerIds };
  }

  async function loadCablePlans(
    suToken: string | null,
    force = false
  ): Promise<{ plans: CablePlanItem[]; providerIds: Record<string, string>; live: boolean }> {
    const now = Date.now();
    if (!force && cachedCablePlans.length > 0 && now - cablePlansCachedAt < 10 * 60 * 1000) {
      return { plans: cachedCablePlans, providerIds: cachedCableProviderIds, live: true };
    }
    const resolvedKey = await resolvePlusOneApiKey(suToken);
    if (resolvedKey.key) {
      // Step 1: Resolve live provider IDs from PlusOneData
      const provRes = await callPlusOneApi({
        action: 'fetch_cable_plans',
        method: 'GET',
        path: '/api/cabletv/providers/',
        reference: `CAB-PROV-${Date.now()}`,
        suToken,
        allowSchemeRetry: true,
        skipLog: true,
      });
      const discoveredProviders: Array<{ code: 'DSTV' | 'GOTV' | 'STARTIMES'; id: string }> = [];
      if (provRes.ok && provRes.data) {
        const list = Array.isArray(provRes.data?.data)
          ? provRes.data.data
          : Array.isArray(provRes.data)
          ? provRes.data
          : [];
        for (const item of list) {
          const p = normalizeCableProvider(item?.name ?? item?.provider ?? item?.cable ?? item?.title);
          const pid = String(item?.id ?? item?.provider_id ?? item?.cable_id ?? '').trim();
          if (p && pid) {
            cachedCableProviderIds[p] = pid;
            discoveredProviders.push({ code: p, id: pid });
          }
        }
      }

      // Step 2: Query PlusOneData live packages per provider via ?provider_id=<id>
      const targets =
        discoveredProviders.length > 0
          ? discoveredProviders
          : (Object.entries(cachedCableProviderIds) as Array<['DSTV' | 'GOTV' | 'STARTIMES', string]>).map(
              ([code, id]) => ({ code, id })
            );

      const perProviderResults = await Promise.all(
        targets.map(async (target) => {
          const perRes = await callPlusOneApi({
            action: 'fetch_cable_plans',
            method: 'GET',
            path: `/api/cabletv/plans/?provider_id=${encodeURIComponent(target.id)}`,
            reference: `CAB-PLANS-${target.code}-${Date.now()}`,
            suToken,
            allowSchemeRetry: true,
            skipLog: true,
          });
          if (!perRes.ok || !perRes.data) return [];
          const parsed = parseCablePlansPayload(perRes.data, {
            ...cachedCableProviderIds,
            [target.code]: target.id,
          });
          return parsed.plans.map((plan) => ({
            ...plan,
            provider: target.code,
            providerId: target.id,
          }));
        })
      );

      const aggregated: CablePlanItem[] = [];
      const seenAgg = new Set<string>();
      for (const batch of perProviderResults) {
        for (const plan of batch) {
          const key = `${plan.provider}:${plan.id}`;
          if (!seenAgg.has(key)) {
            seenAgg.add(key);
            aggregated.push(plan);
          }
        }
      }

      if (aggregated.length > 0) {
        aggregated.sort((a, b) => a.provider.localeCompare(b.provider) || a.price - b.price);
        cachedCablePlans = aggregated;
        cablePlansCachedAt = now;
        return { plans: aggregated, providerIds: cachedCableProviderIds, live: true };
      }
    }
    return {
      plans: cachedCablePlans.length > 0 ? cachedCablePlans : FALLBACK_CABLE_PLANS,
      providerIds: cachedCableProviderIds,
      live: cachedCablePlans.length > 0,
    };
  }

  app.get('/api/vtu/cable/plans', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const { plans, providerIds, live } = await loadCablePlans(suToken, req.query.refresh === '1');
      const filterProv = normalizeCableProvider(req.query.provider);
      const filtered = filterProv ? plans.filter((p) => p.provider === filterProv) : plans;
      res.status(200).json({
        success: true,
        live,
        providerIds,
        plans: filtered,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to load cable TV plans.' });
    }
  });

  app.post('/api/vtu/cable/verify', async (req: Request, res: Response) => {
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        res.status(401).json({ success: false, message: 'Please sign in to verify a smartcard.' });
        return;
      }

      const provider = normalizeCableProvider(req.body?.provider ?? req.body?.cablename);
      if (!provider) {
        res.status(400).json({ success: false, message: 'Select a valid Cable TV provider (DSTV, GOTV, StarTimes).' });
        return;
      }

      const smartcard = String(
        req.body?.smartcardNumber ?? req.body?.iucnumber ?? req.body?.smart_card_number ?? ''
      ).replace(/\s+/g, '');
      if (!/^\d{6,20}$/.test(smartcard)) {
        res.status(400).json({ success: false, message: 'Enter a valid Smartcard / IUC number (6–20 digits).' });
        return;
      }

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const { providerIds } = await loadCablePlans(suToken);
      const cableId = providerIds[provider] || CABLE_NAME_TO_ID[provider];

      const apiRes = await callPlusOneApi({
        action: 'verify_smartcard',
        method: 'POST',
        path: '/api/cabletv/verify/',
        reference: `CVER-${Date.now()}`,
        body: {
          provider: cableId,
          cablename: cableId,
          cable: cableId,
          iucnumber: smartcard,
          smart_card_number: smartcard,
          iuc: smartcard,
        },
        suToken,
        allowSchemeRetry: true,
      });

      const d = apiRes.data?.data || apiRes.data || {};
      const customerName = String(
        d.Customer_Name ?? d.customer_name ?? d.customerName ?? d.name ?? d.Account_Name ?? ''
      ).trim();
      const currentBouquet = String(d.Current_Bouquet ?? d.current_bouquet ?? d.bouquet ?? '').trim();
      const status = String(d.Status ?? d.account_status ?? '').trim();
      const isInvalid =
        !apiRes.ok ||
        d.invalid === true ||
        String(apiRes.data?.status || '').toLowerCase() === 'fail' ||
        (!customerName && !d.valid);

      if (isInvalid) {
        res.status(400).json({
          success: false,
          verified: false,
          message:
            apiRes.error ||
            String(d.msg || d.message || apiRes.data?.msg || '') ||
            'Could not verify Smartcard / IUC number. Check the provider and number.',
        });
        return;
      }

      res.status(200).json({
        success: true,
        verified: true,
        provider,
        providerId: cableId,
        smartcardNumber: smartcard,
        customerName: customerName || 'Verified Cable Customer',
        currentBouquet,
        status,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Smartcard verification failed.' });
    }
  });

  const handleBuyCable = async (req: Request, res: Response) => {
    const provider = normalizeCableProvider(req.body?.provider ?? req.body?.cablename);
    if (!provider) {
      res.status(400).json({ success: false, message: 'Select a valid Cable TV provider (DSTV, GOTV, StarTimes).' });
      return;
    }

    const smartcard = String(
      req.body?.smartcardNumber ?? req.body?.iucnumber ?? req.body?.smart_card_number ?? ''
    ).replace(/\s+/g, '');
    if (!/^\d{6,20}$/.test(smartcard)) {
      res.status(400).json({ success: false, message: 'Enter a valid Smartcard / IUC number (6–20 digits).' });
      return;
    }

    const requestedPlanId = String(req.body?.planId ?? req.body?.plan_id ?? req.body?.plan ?? '').trim();
    if (!requestedPlanId) {
      res.status(400).json({ success: false, message: 'Please select a Cable TV package.' });
      return;
    }

    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    const { plans, providerIds } = await loadCablePlans(suToken);
    const plan = plans.find(
      (p) =>
        p.provider === provider &&
        (p.id === requestedPlanId || p.name.toLowerCase() === requestedPlanId.toLowerCase())
    );
    if (!plan) {
      res.status(404).json({
        success: false,
        message: 'Selected Cable TV package was not found. Please refresh packages and try again.',
      });
      return;
    }

    const cableId = plan.providerId || providerIds[provider] || CABLE_NAME_TO_ID[provider];
    const customerName = String(req.body?.customerName || '').trim();
    const rawPhone = String(req.body?.phone ?? req.body?.phone_number ?? '').replace(/\D/g, '');
    const phone =
      rawPhone.startsWith('234') && rawPhone.length === 13
        ? `0${rawPhone.slice(3)}`
        : rawPhone || '08000000000';
    const rawReference = String(req.body?.reference ?? req.body?.idempotencyKey ?? '').trim();

    await executeAtomicVtuPurchase(req, res, {
      serviceKey: 'cable',
      serviceLabel: 'Cable TV',
      logAction: 'buy_cable',
      providerPath: '/api/cabletv/',
      txService: `${provider} Subscription`,
      txDetailsPending: `${plan.name} • IUC ${smartcard}${customerName ? ` (${customerName})` : ''}`,
      txDetailsBase: `${plan.name} • IUC ${smartcard}${customerName ? ` (${customerName})` : ''}`,
      amount: plan.price,
      providerCost: plan.providerCost,
      referencePrefix: 'NAZCAB',
      rawReference,
      providerBody: {
        provider: cableId,
        cablename: cableId,
        cable: cableId,
        plan: plan.id,
        cableplan: plan.id,
        iucnumber: smartcard,
        smart_card_number: smartcard,
        iuc: smartcard,
        phone,
        subtype: 'renew',
      },
      extractFulfillment: () => ({
        customerName: customerName || undefined,
      }),
    });
  };

  app.post('/api/vtu/cable/buy', handleBuyCable);
  app.post('/api/cable', handleBuyCable);

  // ==================== 8G. LIVE EXAM PIN (PLANS + BUY -> PIN & SERIAL) ====================

  interface ExamPlanItem {
    id: string;
    code: string;
    name: string;
    description: string;
    price: number;
    providerCost: number;
  }

  const FALLBACK_EXAM_PLANS: ExamPlanItem[] = [
    { id: '1', code: 'WAEC', name: 'WAEC Result Checker', description: 'WAEC e-PIN & Serial Number', price: 3500, providerCost: 3400 },
    { id: '2', code: 'NECO', name: 'NECO Result Token', description: 'NECO e-PIN & Serial Number', price: 1300, providerCost: 1200 },
    { id: '3', code: 'NABTEB', name: 'NABTEB Result Checker', description: 'NABTEB e-PIN & Serial Number', price: 1100, providerCost: 1000 },
    { id: '4', code: 'NBAIS', name: 'NBAIS Result Checker', description: 'NBAIS e-PIN & Serial Number', price: 1500, providerCost: 1400 },
  ];

  let cachedExamPlans: ExamPlanItem[] = [];
  let examPlansCachedAt = 0;

  function parseExamPlansPayload(payload: any): ExamPlanItem[] {
    const rawList: any[] = Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.providers)
      ? payload.providers
      : Array.isArray(payload?.exams)
      ? payload.exams
      : Array.isArray(payload)
      ? payload
      : [];

    const out: ExamPlanItem[] = [];
    const seen = new Set<string>();
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id ?? item.exam_id ?? item.eId ?? item.code ?? '').trim();
      const rawName = String(item.name ?? item.provider ?? item.exam ?? item.title ?? '').trim();
      const price = parseNairaNumber(
        item.price ?? item.amount ?? item.userprice ?? item.cost ?? item.api_price
      );
      if (!id && !rawName) continue;
      if (price === null || price <= 0) continue;
      const code = String(item.code || rawName.split(/\s+/)[0] || id).toUpperCase().slice(0, 12);
      const dedupeKey = id || code;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push({
        id: id || code,
        code,
        name: rawName || code,
        description: String(item.description || `${code} e-PIN & Serial Number`).trim(),
        price: roundNaira(price),
        providerCost: roundNaira(price),
      });
    }
    return out;
  }

  async function loadExamPlans(
    suToken: string | null,
    force = false
  ): Promise<{ plans: ExamPlanItem[]; live: boolean }> {
    const now = Date.now();
    if (!force && cachedExamPlans.length > 0 && now - examPlansCachedAt < 10 * 60 * 1000) {
      return { plans: cachedExamPlans, live: true };
    }
    const resolvedKey = await resolvePlusOneApiKey(suToken);
    if (resolvedKey.key) {
      const apiRes = await callPlusOneApi({
        action: 'fetch_exam_plans',
        method: 'GET',
        path: '/api/exam/providers/',
        reference: `EXAM-PROV-${Date.now()}`,
        suToken,
        allowSchemeRetry: true,
      });
      if (apiRes.ok && apiRes.data) {
        const parsed = parseExamPlansPayload(apiRes.data);
        if (parsed.length > 0) {
          cachedExamPlans = parsed;
          examPlansCachedAt = now;
          return { plans: parsed, live: true };
        }
      }
    }
    return {
      plans: cachedExamPlans.length > 0 ? cachedExamPlans : FALLBACK_EXAM_PLANS,
      live: cachedExamPlans.length > 0,
    };
  }

  function extractExamPinsAndSerials(body: any): {
    pins: Array<{ pin: string; serial: string }>;
    token: string;
  } {
    const d = body?.data || body || {};
    const pins: Array<{ pin: string; serial: string }> = [];

    const arr = Array.isArray(d.pins)
      ? d.pins
      : Array.isArray(d.cards)
      ? d.cards
      : Array.isArray(d.tokens)
      ? d.tokens
      : Array.isArray(body?.pins)
      ? body.pins
      : null;

    if (arr) {
      for (const entry of arr) {
        if (typeof entry === 'string' && entry.trim()) {
          const parts = entry.split(/[:|]/).map((s) => s.trim());
          pins.push({ pin: parts[0], serial: parts[1] || '' });
        } else if (entry && typeof entry === 'object') {
          const pin = String(entry.pin ?? entry.PIN ?? entry.token ?? entry.code ?? '').trim();
          const serial = String(
            entry.serial ?? entry.serial_number ?? entry.serialNumber ?? entry.sn ?? entry.Serial ?? ''
          ).trim();
          if (pin || serial) pins.push({ pin, serial });
        }
      }
    }

    if (pins.length === 0) {
      const singlePin = String(
        d.pin ?? d.PIN ?? d.token ?? d.Token ?? d.purchased_code ?? d.card_pin ?? body?.pin ?? ''
      ).trim();
      const singleSerial = String(
        d.serial ??
          d.serial_number ??
          d.serialNumber ??
          d.Serial ??
          d.sn ??
          body?.serial ??
          body?.serial_number ??
          ''
      ).trim();

      if (singlePin) {
        const pinParts = singlePin.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
        const serialParts = singleSerial.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
        pinParts.forEach((pVal, idx) => {
          pins.push({ pin: pVal, serial: serialParts[idx] || '' });
        });
      }
    }

    const formattedToken = pins
      .map((p) => (p.serial ? `PIN: ${p.pin} | Serial: ${p.serial}` : p.pin))
      .join(' ; ');

    return { pins, token: formattedToken };
  }

  app.get('/api/vtu/exam/plans', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const { plans, live } = await loadExamPlans(suToken, req.query.refresh === '1');
      res.status(200).json({ success: true, live, plans });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to load exam PIN plans.' });
    }
  });

  const handleBuyExamPin = async (req: Request, res: Response) => {
    const requestedExam = String(
      req.body?.examId ?? req.body?.examType ?? req.body?.provider ?? req.body?.exam ?? ''
    ).trim();
    const quantity = Math.floor(Number(req.body?.quantity ?? 1));
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 10) {
      res.status(400).json({ success: false, message: 'Quantity must be between 1 and 10 PINs.' });
      return;
    }

    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    const { plans } = await loadExamPlans(suToken);
    const qLow = requestedExam.toLowerCase();
    const exam = plans.find(
      (e) =>
        e.id.toLowerCase() === qLow ||
        e.code.toLowerCase() === qLow ||
        e.name.toLowerCase() === qLow ||
        e.name.toLowerCase().includes(qLow)
    );
    if (!exam) {
      res.status(404).json({ success: false, message: 'Selected exam PIN type was not found.' });
      return;
    }

    const totalAmount = roundNaira(exam.price * quantity);
    const totalCost = roundNaira(exam.providerCost * quantity);
    const rawReference = String(req.body?.reference ?? req.body?.idempotencyKey ?? '').trim();

    await executeAtomicVtuPurchase(req, res, {
      serviceKey: 'exam',
      serviceLabel: 'Exam PIN',
      logAction: 'buy_exam_pin',
      providerPath: '/api/exam/',
      txService: `${exam.code} Exam PIN`,
      txDetailsPending: `${exam.name} x${quantity}`,
      txDetailsBase: `${exam.name} x${quantity}`,
      amount: totalAmount,
      providerCost: totalCost,
      referencePrefix: 'NAZEXAM',
      rawReference,
      providerBody: {
        provider: exam.id,
        exam_name: exam.id,
        exam: exam.id,
        quantity,
      },
      extractFulfillment: (body) => {
        const extracted = extractExamPinsAndSerials(body);
        return {
          pins: extracted.pins,
          token: extracted.token || undefined,
          extraSummary: extracted.token ? extracted.token.slice(0, 120) : undefined,
        };
      },
    });
  };

  app.post('/api/vtu/exam/buy', handleBuyExamPin);
  app.post('/api/exam-pin', handleBuyExamPin);

  // ==================== 8b. ADMIN: ENSURE & BACKFILL transactions.receipt_type ====================
  app.post('/api/admin/transactions/backfill-vtu-receipt-type', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authentication required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (!suToken) {
        res.status(503).json({ success: false, message: 'PocketBase superuser session unavailable.' });
        return;
      }
      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken}`,
      };

      // 1. Ensure `receipt_type` text field exists on `transactions` collection
      let schemaUpdated = false;
      const colRes = await fetch(`${pbBase}/api/collections/transactions`, {
        method: 'GET',
        headers: pbHeaders,
      });
      if (colRes.ok) {
        const col = (await colRes.json()) as any;
        const fields = Array.isArray(col?.fields) ? col.fields : [];
        if (!fields.some((f: any) => f?.name === 'receipt_type')) {
          const patchCol = await fetch(`${pbBase}/api/collections/transactions`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              fields: [...fields, { name: 'receipt_type', type: 'text' }],
            }),
          });
          schemaUpdated = patchCol.ok;
        }
      }

      // 2. Scan and backfill existing VTU and Market records
      let updatedVtu = 0;
      let updatedMarket = 0;
      let page = 1;
      while (page <= 20) {
        const listRes = await fetch(
          `${pbBase}/api/collections/transactions/records?page=${page}&perPage=100`,
          { method: 'GET', headers: pbHeaders }
        );
        if (!listRes.ok) break;
        const listData = (await listRes.json()) as any;
        const items = Array.isArray(listData?.items) ? listData.items : [];
        if (items.length === 0) break;

        for (const row of items) {
          const id = String(row.id || '');
          if (!id) continue;
          const cat = String(row.category || '').trim().toLowerCase();
          const typ = String(row.type || '').trim().toLowerCase();
          const ref = String(row.reference || '').trim().toUpperCase();
          const svc = String(row.service || '').trim().toLowerCase();
          const curReceiptType = String(row.receipt_type || '').trim().toLowerCase();

          const isVtuRow =
            ref.startsWith('NZ-VTU-') ||
            ['data', 'airtime', 'cable', 'electricity', 'nepa', 'exam', 'water'].includes(cat) ||
            ['data', 'airtime', 'cable', 'electricity', 'nepa', 'exam', 'water'].includes(typ);

          if (isVtuRow) {
            const targetType = ['data', 'airtime', 'cable', 'electricity', 'exam', 'water'].includes(cat)
              ? cat
              : svc.includes('airtime')
              ? 'airtime'
              : svc.includes('cable') || svc.includes('dstv') || svc.includes('gotv') || svc.includes('startimes')
              ? 'cable'
              : svc.includes('electric') || svc.includes('nepa') || svc.includes('disco')
              ? 'electricity'
              : svc.includes('exam') || svc.includes('waec') || svc.includes('neco')
              ? 'exam'
              : 'data';

            if (curReceiptType !== 'vtu' || typ !== targetType) {
              const pRes = await fetch(
                `${pbBase}/api/collections/transactions/records/${encodeURIComponent(id)}`,
                {
                  method: 'PATCH',
                  headers: pbHeaders,
                  body: JSON.stringify({
                    type: targetType,
                    category: targetType,
                    receipt_type: 'vtu',
                  }),
                }
              );
              if (pRes.ok) updatedVtu += 1;
            }
          } else if (
            typ === 'shop_order' ||
            typ === 'market' ||
            cat === 'market' ||
            ref.startsWith('ORD-') ||
            ref.startsWith('INV-ORD-')
          ) {
            if (curReceiptType !== 'market') {
              const pRes = await fetch(
                `${pbBase}/api/collections/transactions/records/${encodeURIComponent(id)}`,
                {
                  method: 'PATCH',
                  headers: pbHeaders,
                  body: JSON.stringify({ receipt_type: 'market' }),
                }
              );
              if (pRes.ok) updatedMarket += 1;
            }
          }
        }

        if (page >= Number(listData?.totalPages || 1)) break;
        page += 1;
      }

      res.json({
        success: true,
        schemaUpdated,
        updatedVtu,
        updatedMarket,
        message: `Updated ${updatedVtu} VTU transaction(s) to receipt_type="vtu" and ${updatedMarket} market order(s) to receipt_type="market".`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Backfill failed.',
      });
    }
  });

  // ==================== 9. BACKGROUND 6-HOUR AUTO-SYNC CRON (SAFE UPSERT ONLY) ====================

  const runBackgroundAutoSync = async () => {
    nextAutoSyncAtIso = new Date(Date.now() + AUTO_SYNC_INTERVAL_MS).toISOString();
    try {
      const dummyReq = { headers: {} } as unknown as Request;
      const suToken =
        (await deps.resolveServerPbSuperuserToken(dummyReq, false).catch(() => null)) ||
        lastSeenSuToken;
      const resolvedKey = await resolvePlusOneApiKey(suToken);
      if (!resolvedKey.key) return;
      await executeSafeUpsertSync({
        suToken,
        triggeredBy: 'Auto-Sync (6h Cron)',
        triggerSource: 'auto_6h',
        recalculateAllPrices: false,
        silent: true,
        force: true,
      });
    } catch (err) {
      console.error('[PlusOneData] Background 6h auto-sync failed (saved plans preserved):', err);
    }
  };

  const autoSyncTimer = setInterval(() => {
    void runBackgroundAutoSync();
  }, AUTO_SYNC_INTERVAL_MS);
  if (typeof (autoSyncTimer as any)?.unref === 'function') {
    (autoSyncTimer as any).unref();
  }
}
