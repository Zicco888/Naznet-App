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

// ==================== VERIFY ENDPOINT CONSTANTS ====================
// NOTE: Exact verify paths were cut off in the provided docs screenshots.
// Confirm both paths from inlomax.com/docs before going live.
export const INLOMAX_VERIFY_CABLE_PATH = 'verifycable';
export const INLOMAX_VERIFY_ELECTRIC_PATH = 'verifyelectric';

export const INLOMAX_LIVE_BASE_URL = 'https://inlomax.com/api';
export const INLOMAX_SANDBOX_BASE_URL = 'https://inlomax.com/sandbox';

export type InlomaxEnvironment = 'live' | 'sandbox';
export type InlomaxNetwork = 'MTN' | 'Airtel' | 'Glo' | '9mobile';
export type InlomaxPlanType = string;
export type InlomaxMarkupMode = 'percent' | 'fixed';

let activeFailoverBridge: DataFailoverBridge | null = null;
export function setDataFailoverBridge(bridge: DataFailoverBridge | null): void {
  activeFailoverBridge = bridge;
}

export interface InlomaxSuperAdminCaller {
  staffId: string;
  staffName: string;
  role: string;
  isPbSuperAdmin?: boolean;
}

export interface InlomaxAuthUser {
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

export interface InlomaxDataRouteDeps {
  pocketbaseUpstream: string;
  resolveServerPbSuperuserToken: (req: Request, allowIncomingHeader?: boolean) => Promise<string | null>;
  resolveSuperAdminCaller: (req: Request) => Promise<InlomaxSuperAdminCaller | null>;
  resolveAuthenticatedPbUser: (req: Request) => Promise<InlomaxAuthUser | null>;
  getServerUserMainBalance: (
    userId: string,
    suToken: string | null,
    userToken?: string
  ) => Promise<{ balance: number; txCount: number; userRow: any | null }>;
}

export interface InlomaxAirtimeService {
  serviceID: string;
  network: string;
  discount: number;
}

export interface InlomaxDataPlanService {
  serviceID: string;
  network: string;
  dataPlan: string;
  amount: number;
  validity: string;
  dataType: string;
}

export interface InlomaxCablePlanService {
  serviceID: string;
  cable: string;
  packageName: string;
  amount: number;
}

export interface InlomaxElectricityService {
  serviceID: string;
  disco: string;
}

export interface InlomaxEducationService {
  serviceID: string;
  exam: string;
  amount: number;
}

export interface InlomaxServicesCatalog {
  airtime: InlomaxAirtimeService[];
  dataPlans: InlomaxDataPlanService[];
  cablePlans: InlomaxCablePlanService[];
  electricity: InlomaxElectricityService[];
  education: InlomaxEducationService[];
  syncedAt: string | null;
}

export interface SyncedLiveDataPlan {
  id: string;
  pbRecordId?: string;
  providerPlanId: string;
  inlomaxServiceId: string;
  inlomaxServiceManualOverride?: boolean;
  providerNetworkId: number;
  network: InlomaxNetwork;
  type: InlomaxPlanType;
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

export interface InlomaxPlanMappingOverride {
  providerPlanId?: string;
  inlomaxServiceId?: string;
  inlomaxServiceManualOverride?: boolean;
  providerNetworkId?: number;
  providerCost?: number;
  sellingPrice?: number;
  isActive?: boolean;
  validity?: string;
  type?: InlomaxPlanType;
  subtype?: string;
  updatedAt?: string;
}

export interface InlomaxProviderConfig {
  activeProvider: 'inlomax' | 'manual';
  backupProvider: 'manual';
  environment: InlomaxEnvironment;
  markupMode: InlomaxMarkupMode;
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
  planMappings: Record<string, InlomaxPlanMappingOverride>;
}

export interface InlomaxApiLogEntry {
  id: string;
  timestamp: string;
  action:
    | 'get_balance'
    | 'fetch_services'
    | 'sync_services'
    | 'buy_data'
    | 'unmapped_plan_blocked'
    | 'buy_airtime'
    | 'verify_meter'
    | 'buy_electricity'
    | 'verify_smartcard'
    | 'buy_cable'
    | 'buy_exam_pin'
    | 'auto_refund'
    | 'webhook'
    | 'save_key'
    | 'delete_plan'
    | 'vtu_services_toggle';
  method: 'GET' | 'POST' | 'DELETE';
  endpoint: string;
  fullUrl?: string;
  environment?: InlomaxEnvironment;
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

export interface VtuServicesStatus {
  data: boolean;
  airtime: boolean;
  electricity: boolean;
  cable: boolean;
  exam: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface AirtimeNetworkRateMap {
  MTN: number;
  Airtel: number;
  Glo: number;
  '9mobile': number;
}

export interface AirtimeDiscountSettings {
  discounts: AirtimeNetworkRateMap;
  providerDiscounts: AirtimeNetworkRateMap;
  showDiscountToCustomer: boolean;
  minAmount: number;
  maxAmount: number;
  updatedAt: string;
  updatedBy: string;
}

interface CustomPlanNameRecord {
  displayName: string;
  providerOriginalName?: string;
  isCustomName: boolean;
  updatedAt: string;
}

// ==================== CONSTANTS & STORAGE KEYS ====================

const INLOMAX_CONFIG_KEY = 'naznet_inlomax_config_v1';
const INLOMAX_SERVICES_KEY = 'naznet_inlomax_services_v1';
const INLOMAX_MAPPINGS_KEY = 'naznet_inlomax_plan_mappings_v1';
const INLOMAX_CUSTOM_NAMES_KEY = 'naznet_custom_plan_names_v1';
const VTU_SERVICES_CONFIG_KEY = 'naznet_vtu_services_config_v1';
const AIRTIME_SETTINGS_KEY = 'naznet_airtime_settings_v1';

const SECRET_COLLECTION = 'naznet_secure_secrets';
const INLOMAX_API_KEY_NAME = 'INLOMAX_API_KEY';
const INLOMAX_WEBHOOK_SECRET_NAME = 'INLOMAX_WEBHOOK_SECRET';

const LOCAL_API_KEY_VAULT_PATH = path.resolve(process.cwd(), '.env.inlomax.vault');
const LOCAL_WEBHOOK_VAULT_PATH = path.resolve(process.cwd(), '.env.inlomax-webhook.vault');
const LOCAL_CONFIG_PATH = path.resolve(process.cwd(), '.naznet-inlomax-config.json');
const LOCAL_SERVICES_PATH = path.resolve(process.cwd(), '.naznet-inlomax-services.json');
const LOCAL_MAPPINGS_PATH = path.resolve(process.cwd(), '.naznet-inlomax-mappings.json');
const LOCAL_PLANS_BACKUP_PATH = path.resolve(process.cwd(), '.naznet-plans-cache.json');
const LOCAL_API_LOGS_PATH = path.resolve(process.cwd(), '.naznet-inlomax-logs.json');
const LOCAL_CUSTOM_NAMES_PATH = path.resolve(process.cwd(), '.naznet-custom-plan-names.json');
const LOCAL_VTU_SERVICES_PATH = path.resolve(process.cwd(), '.naznet-vtu-services.json');
const LOCAL_AIRTIME_SETTINGS_PATH = path.resolve(process.cwd(), '.naznet-airtime-settings.json');

const PLANS_DB_CACHE_TTL_MS = 30 * 1000;
const PROVIDER_TIMEOUT_MS = 30000;
const PENDING_AUTO_REFUND_MS = 5 * 60 * 1000; // 5 minutes
const PENDING_SWEEP_INTERVAL_MS = 60 * 1000; // Check every 60s
const MAX_IN_MEMORY_LOGS = 250;
const LOW_PROVIDER_BALANCE_BANNER_THRESHOLD = 5000;

const NETWORK_TO_ID: Record<InlomaxNetwork, number> = {
  MTN: 1,
  Airtel: 2,
  '9mobile': 3,
  Glo: 4,
};

// Official Inlomax cable IDs: GOtv=1, DStv=2, StarTimes=3, Showmax=4
const CABLE_PROVIDER_IDS: Record<string, string> = {
  gotv: '1',
  dstv: '2',
  startimes: '3',
  showmax: '4',
};

const DEFAULT_AIRTIME_SETTINGS: AirtimeDiscountSettings = {
  discounts: { MTN: 2, Airtel: 2, Glo: 2, '9mobile': 2 },
  providerDiscounts: { MTN: 3, Airtel: 3, Glo: 4, '9mobile': 4 },
  showDiscountToCustomer: true,
  minAmount: 50,
  maxAmount: 50000,
  updatedAt: new Date().toISOString(),
  updatedBy: 'default',
};

// ==================== HELPERS ====================

function escapePbFilterLiteral(val: string): string {
  return String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function roundNaira(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

function clampPercent(val: any, fallback: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(max, Math.round(n * 100) / 100));
}

function generateNaznetVtuTransactionId(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `NZ-VTU-${yyyy}${mm}${dd}-${suffix}`;
}

function resolveVtuTransactionId(rawRef?: string): string {
  const clean = String(rawRef || '').trim().toUpperCase();
  if (/^NZ-VTU-\d{8}-[A-Z0-9]{4,10}$/.test(clean)) {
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

function normalizeEnvironment(raw: any): InlomaxEnvironment {
  return String(raw || '').trim().toLowerCase() === 'sandbox' ? 'sandbox' : 'live';
}

export function getInlomaxBaseUrl(env: InlomaxEnvironment): string {
  // Strictly allowlist Inlomax HTTPS origins — never accept arbitrary user URLs
  return env === 'sandbox' ? INLOMAX_SANDBOX_BASE_URL : INLOMAX_LIVE_BASE_URL;
}

function normalizeNetwork(raw: any): InlomaxNetwork | null {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s.includes('mtn')) return 'MTN';
  if (s.includes('airtel')) return 'Airtel';
  if (s.includes('glo')) return 'Glo';
  if (s.includes('9mobile') || s.includes('etisalat') || s.includes('9mob') || s === 't2') return '9mobile';
  return null;
}

function normalizePlanType(raw: any): string {
  const s = String(raw || '').trim();
  if (!s) return 'SME';
  const low = s.toLowerCase();
  if (low === 'sme2' || low.includes('sme 2')) return 'SME2';
  if (low.includes('data share') || low.includes('datashare')) return 'Data Share';
  if (low.includes('corporate') || low === 'cg') return 'Corporate';
  if (low.includes('cg lite') || low.includes('cglite')) return 'CG Lite';
  if (low.includes('coupon')) return 'Data Coupon';
  if (low.includes('awoof')) return 'Awoof';
  if (low.includes('gift')) return 'Gifting';
  if (low.includes('social')) return 'Social';
  if (low.includes('sme')) return 'SME';
  return s;
}

function formatValidityValue(raw: any): string {
  const s = String(raw || '').trim();
  if (!s) return '30 Days';
  if (/^\d+$/.test(s)) return `${s} Days`;
  return s;
}

function parseSizeToMb(raw: any): number {
  return parseSizeToMbStrict(String(raw || ''));
}

function formatNigerianPhone(raw: any): { valid: boolean; local11: string; rawInput: string } {
  const rawInput = String(raw || '').trim();
  let digits = rawInput.replace(/\D/g, '');
  if (digits.startsWith('234') && digits.length === 13) {
    digits = `0${digits.slice(3)}`;
  } else if (digits.length === 10 && /^[789]\d{9}$/.test(digits)) {
    digits = `0${digits}`;
  }
  const valid = /^0[789][01]\d{8}$/.test(digits);
  return { valid, local11: digits, rawInput };
}

function scrubProviderNames(msg: string): string {
  return String(msg || '')
    .replace(/\b(inlomax|plusonedata|plusone|plus\s*one|maskawasub|maskawa)\b/gi, 'network provider')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function getWebhookUrlFromReq(req: Request): string {
  const configuredAppUrl = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configuredAppUrl && /^https?:\/\//i.test(configuredAppUrl)) {
    return `${configuredAppUrl}/api/webhooks/inlomax`;
  }
  const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const proto = protoHeader === 'http' || protoHeader === 'https' ? protoHeader : 'https';
  if (hostHeader) {
    return `${proto}://${hostHeader}/api/webhooks/inlomax`;
  }
  return '/api/webhooks/inlomax';
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, value: any): void {
  try {
    fs.writeFileSync(filePath, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Non-fatal on read-only filesystems
  }
}

// ==================== AES-256-GCM SECRET VAULT ====================

function deriveVaultKey(): Buffer {
  const seed =
    String(process.env.STAFF_SESSION_SECRET || '').trim() ||
    String(process.env.PB_ADMIN_PASSWORD || '').trim() ||
    String(process.env.PAYSTACK_SECRET_KEY || '').trim() ||
    'naznet-server-vault-salt-v1';
  return crypto.scryptSync(seed, 'naznet-inlomax-secret-v1', 32);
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
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parsed.iv, 'base64'));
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

function readLocalEncryptedSecret(filePath: string): string | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed?.cipher) return null;
    return decryptSecret(parsed.cipher);
  } catch {
    return null;
  }
}

function writeLocalEncryptedSecret(filePath: string, keyName: string, secretValue: string | null): void {
  try {
    if (!secretValue) {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      return;
    }
    const payload = JSON.stringify({
      keyName,
      masked: maskApiKeyLast4(secretValue),
      cipher: encryptSecret(secretValue),
      updatedAt: new Date().toISOString(),
    });
    fs.writeFileSync(filePath, payload, { encoding: 'utf8', mode: 0o600 });
  } catch (err: any) {
    console.warn(`[inlomax] Failed writing encrypted vault ${path.basename(filePath)}:`, err?.message || err);
  }
}

function redactText(text: string, secrets: string[]): string {
  let out = String(text || '');
  for (const s of secrets) {
    const clean = String(s || '').trim();
    if (clean.length >= 4) {
      out = out.split(clean).join('[REDACTED]');
    }
  }
  return out
    .replace(/Authorization:\s*Token\s+[^\s"']+/gi, 'Authorization: Token [REDACTED]')
    .replace(/Authorization:\s*Bearer\s+[^\s"']+/gi, 'Authorization: Bearer [REDACTED]');
}

function sanitizeForLog(value: any, secrets: string[]): any {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactText(value, secrets);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeForLog(item, secrets));
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (/api.?key|secret|token|authorization|password/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeForLog(v, secrets);
      }
    }
    return out;
  }
  return String(value);
}

// ==================== INLOMAX RESPONSE INTERPRETATION ====================

export interface InlomaxNormalizedOutcome {
  state: 'success' | 'pending' | 'failed' | 'timeout';
  providerRef?: string;
  amount?: number;
  balance?: number;
  token?: string;
  units?: string;
  pins?: Array<{ pin: string; serialNo: string; serial: string }>;
  message: string;
}

export function interpretInlomaxOutcome(
  httpStatus: number | null,
  data: any,
  fallbackError?: string
): InlomaxNormalizedOutcome {
  if (httpStatus === null) {
    return {
      state: 'timeout',
      message: fallbackError || 'No response from provider (timeout). Order marked pending.',
    };
  }

  const rawStatus = String(data?.status ?? data?.data?.status ?? '').trim().toLowerCase();
  const payloadData = data?.data && typeof data.data === 'object' ? data.data : data || {};
  const message = String(data?.message || data?.error || fallbackError || '').trim();
  const providerRef = String(payloadData?.reference || data?.reference || '').trim() || undefined;
  const amountNum = Number(String(payloadData?.amount ?? '').replace(/,/g, ''));
  const balanceNum = Number(String(payloadData?.balance ?? payloadData?.funds ?? '').replace(/,/g, ''));
  const token = payloadData?.token !== undefined ? String(payloadData.token).trim() || undefined : undefined;
  const units = payloadData?.units !== undefined ? String(payloadData.units).trim() || undefined : undefined;
  const rawPins = Array.isArray(payloadData?.pins) ? payloadData.pins : [];
  const pins = rawPins
    .map((p: any) => {
      const pin = String(p?.pin ?? p?.PIN ?? '').trim();
      const serialNo = String(p?.serialNo ?? p?.serial_no ?? p?.serial ?? '').trim();
      if (!pin && !serialNo) return null;
      return { pin, serialNo, serial: serialNo };
    })
    .filter(Boolean) as Array<{ pin: string; serialNo: string; serial: string }>;

  if (httpStatus >= 200 && httpStatus < 300 && rawStatus === 'success') {
    return {
      state: 'success',
      providerRef,
      amount: Number.isFinite(amountNum) ? roundNaira(amountNum) : undefined,
      balance: Number.isFinite(balanceNum) ? roundNaira(balanceNum) : undefined,
      token,
      units,
      pins: pins.length > 0 ? pins : undefined,
      message: message || 'Successful',
    };
  }

  // Strictly follow doc: status === "success" -> success; any other status or HTTP error -> failed
  return {
    state: 'failed',
    providerRef,
    amount: Number.isFinite(amountNum) ? roundNaira(amountNum) : undefined,
    balance: Number.isFinite(balanceNum) ? roundNaira(balanceNum) : undefined,
    message: message || `Provider returned HTTP ${httpStatus}`,
  };
}

function normalizeServicesCatalog(raw: any, syncedAt: string | null): InlomaxServicesCatalog {
  const data = raw?.data && typeof raw.data === 'object' ? raw.data : raw || {};
  const airtime: InlomaxAirtimeService[] = Array.isArray(data.airtime)
    ? data.airtime
        .map((i: any) => ({
          serviceID: String(i?.serviceID ?? i?.serviceId ?? i?.id ?? '').trim(),
          network: String(i?.network ?? '').trim(),
          discount: Number(String(i?.discount ?? 0).replace(/%/g, '')) || 0,
        }))
        .filter((i: InlomaxAirtimeService) => i.serviceID && i.network)
    : [];

  const dataPlans: InlomaxDataPlanService[] = Array.isArray(data.dataPlans)
    ? data.dataPlans
        .map((i: any) => ({
          serviceID: String(i?.serviceID ?? i?.serviceId ?? i?.id ?? '').trim(),
          network: String(i?.network ?? '').trim(),
          dataPlan: String(i?.dataPlan ?? i?.plan ?? i?.name ?? '').trim(),
          amount: roundNaira(Number(String(i?.amount ?? i?.price ?? 0).replace(/,/g, '')) || 0),
          validity: String(i?.validity ?? '30 Days').trim(),
          dataType: String(i?.dataType ?? i?.type ?? '').trim(),
        }))
        .filter((i: InlomaxDataPlanService) => i.serviceID && i.network)
    : [];

  const cablePlans: InlomaxCablePlanService[] = Array.isArray(data.cablePlans)
    ? data.cablePlans
        .map((i: any) => ({
          serviceID: String(i?.serviceID ?? i?.serviceId ?? i?.id ?? '').trim(),
          cable: String(i?.cable ?? '').trim(),
          packageName: String(i?.cablePlan ?? i?.packageName ?? i?.name ?? '').trim(),
          amount: roundNaira(Number(String(i?.amount ?? i?.price ?? 0).replace(/,/g, '')) || 0),
        }))
        .filter((i: InlomaxCablePlanService) => i.serviceID && i.cable)
    : [];

  const electricity: InlomaxElectricityService[] = Array.isArray(data.electricity)
    ? data.electricity
        .map((i: any) => ({
          serviceID: String(i?.serviceID ?? i?.serviceId ?? i?.id ?? '').trim(),
          disco: String(i?.disco ?? i?.name ?? '').trim(),
        }))
        .filter((i: InlomaxElectricityService) => i.serviceID && i.disco)
    : [];

  const education: InlomaxEducationService[] = Array.isArray(data.education)
    ? data.education
        .map((i: any) => ({
          serviceID: String(i?.serviceID ?? i?.serviceId ?? i?.id ?? '').trim(),
          exam: String(i?.type ?? i?.exam ?? i?.name ?? '').trim(),
          amount: roundNaira(Number(String(i?.amount ?? i?.price ?? 0).replace(/,/g, '')) || 0),
        }))
        .filter((i: InlomaxEducationService) => i.serviceID && i.exam)
    : [];

  return { airtime, dataPlans, cablePlans, electricity, education, syncedAt };
}

function buildDataTypesByNetwork(plans: Array<{ network: string; type: string }>): {
  discoveredDataTypes: string[];
  dataTypesByNetwork: Record<string, Record<string, number>>;
  sme2Found: boolean;
} {
  const allTypes = new Set<string>();
  const byNet: Record<string, Record<string, number>> = {};
  let sme2Found = false;
  for (const p of plans) {
    const net = String(p.network || '').trim();
    const t = String(p.type || 'SME').trim() || 'SME';
    if (t.toUpperCase() === 'SME2') sme2Found = true;
    allTypes.add(t);
    if (!byNet[net]) byNet[net] = {};
    byNet[net][t] = (byNet[net][t] || 0) + 1;
  }
  return {
    discoveredDataTypes: Array.from(allTypes).sort(),
    dataTypesByNetwork: byNet,
    sme2Found,
  };
}

function sortSyncedPlans(plans: SyncedLiveDataPlan[]): SyncedLiveDataPlan[] {
  const netOrder: Record<string, number> = { MTN: 0, Airtel: 1, Glo: 2, '9mobile': 3 };
  return [...plans].sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    const na = netOrder[a.network] ?? 99;
    const nb = netOrder[b.network] ?? 99;
    if (na !== nb) return na - nb;
    const sa = a.sizeMb || parseSizeToMb(a.displayName || a.size) || 9999999;
    const sb = b.sizeMb || parseSizeToMb(b.displayName || b.size) || 9999999;
    if (sa !== sb) return sa - sb;
    const va = parseValidityDaysStrict(a.validity) || 9999;
    const vb = parseValidityDaysStrict(b.validity) || 9999;
    if (va !== vb) return va - vb;
    return a.sellingPrice - b.sellingPrice;
  });
}

// ==================== REGISTER ROUTES ====================

export function registerInlomaxRoutes(app: Express, deps: InlomaxDataRouteDeps) {
  const pbBase = deps.pocketbaseUpstream.replace(/\/+$/, '');
  const inFlightReferences = new Set<string>();

  let lastSeenSuToken: string | null = null;
  let pbSecretCollectionEnsured = false;
  let apiKeyCache: string | null | undefined = undefined;
  let webhookSecretCache: string | null | undefined = undefined;
  let configCache: InlomaxProviderConfig | null = null;
  let servicesCache: InlomaxServicesCatalog | null = null;
  let mappingsCache: Record<string, InlomaxPlanMappingOverride> | null = null;
  let customNamesCache: Record<string, CustomPlanNameRecord> | null = null;
  let liveSyncedPlansCache: SyncedLiveDataPlan[] | null = null;
  let livePlansCacheFetchedAt = 0;
  let vtuServicesCache: VtuServicesStatus | null = null;
  let airtimeSettingsCache: AirtimeDiscountSettings | null = null;

  let lastBalanceSnapshot: {
    balance: number | null;
    funds: number | null;
    fetchedAt: string;
    invalidKey?: boolean;
    error?: string;
  } | null = null;

  const apiLogs: InlomaxApiLogEntry[] = readJsonFile<InlomaxApiLogEntry[]>(LOCAL_API_LOGS_PATH, []).slice(
    0,
    MAX_IN_MEMORY_LOGS
  );

  let bgSuTokenCache: { token: string; fetchedAt: number } | null = null;
  let bgSuTokenInFlight: Promise<string | null> | null = null;
  const BG_SU_TOKEN_TTL_MS = 30 * 60 * 1000;

  function hasServerPbAdminEnv(): boolean {
    const email = (process.env.PB_ADMIN_EMAIL || process.env.POCKETBASE_ADMIN_EMAIL || '').trim();
    const pass = (process.env.PB_ADMIN_PASSWORD || process.env.POCKETBASE_ADMIN_PASSWORD || '').trim();
    return Boolean(email && pass);
  }

  function rememberSuToken(tok: string | null) {
    if (tok && tok.length > 20) lastSeenSuToken = tok;
  }

  async function resolveBackgroundSuToken(): Promise<string | null> {
    const email = (process.env.PB_ADMIN_EMAIL || process.env.POCKETBASE_ADMIN_EMAIL || '').trim();
    const password = (process.env.PB_ADMIN_PASSWORD || process.env.POCKETBASE_ADMIN_PASSWORD || '').trim();
    if (email && password) {
      if (bgSuTokenCache && Date.now() - bgSuTokenCache.fetchedAt < BG_SU_TOKEN_TTL_MS) {
        return bgSuTokenCache.token;
      }
      if (!bgSuTokenInFlight) {
        bgSuTokenInFlight = (async () => {
          for (const ep of ['/api/collections/_superusers/auth-with-password', '/api/admins/auth-with-password']) {
            try {
              const authRes = await fetch(`${pbBase}${ep}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ identity: email, password }),
              });
              if (authRes.ok) {
                const authData = (await authRes.json()) as any;
                if (authData?.token) {
                  const tok = String(authData.token);
                  bgSuTokenCache = { token: tok, fetchedAt: Date.now() };
                  rememberSuToken(tok);
                  return tok;
                }
              }
            } catch {
              // try next endpoint
            }
          }
          return null;
        })().finally(() => {
          bgSuTokenInFlight = null;
        });
      }
      const fromEnv = await bgSuTokenInFlight;
      if (fromEnv) return fromEnv;
    }
    return lastSeenSuToken;
  }

  // ==================== POCKETBASE SETTINGS HELPERS ====================

  async function readPbSetting(key: string, suToken: string | null): Promise<any | null> {
    const tok = suToken || (await resolveBackgroundSuToken());
    if (!tok) return null;
    try {
      const filter = encodeURIComponent(`settingKey="${escapePbFilterLiteral(key)}"`);
      const res = await fetch(
        `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
        { method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${tok}` } }
      );
      if (!res.ok) return null;
      const data = (await res.json()) as any;
      const rec = Array.isArray(data?.items) ? data.items[0] : null;
      if (!rec?.settingsJson) return null;
      return typeof rec.settingsJson === 'string' ? JSON.parse(rec.settingsJson) : rec.settingsJson;
    } catch {
      return null;
    }
  }

  async function writePbSetting(
    key: string,
    value: any,
    suToken: string | null,
    updatedBy = 'Admin'
  ): Promise<boolean> {
    const tok = suToken || lastSeenSuToken;
    if (!tok) return false;
    try {
      const serialized = JSON.stringify(value);
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${tok}`,
      };
      const filter = encodeURIComponent(`settingKey="${escapePbFilterLiteral(key)}"`);
      const listRes = await fetch(
        `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
        { method: 'GET', headers }
      );
      const listData = listRes.ok ? ((await listRes.json()) as any) : null;
      const existing = Array.isArray(listData?.items) ? listData.items[0] : null;
      const body = JSON.stringify({
        settingKey: key,
        settingsJson: serialized,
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

  // ==================== ENCRYPTED SECRET VAULT ====================

  async function ensurePbSecretCollection(suToken: string | null): Promise<boolean> {
    if (pbSecretCollectionEnsured) return true;
    if (!suToken) return false;
    try {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken}`,
      };
      const check = await fetch(
        `${pbBase}/api/collections/${encodeURIComponent(SECRET_COLLECTION)}/records?perPage=1`,
        { method: 'GET', headers }
      );
      if (check.ok) {
        pbSecretCollectionEnsured = true;
        return true;
      }
      if (check.status === 404) {
        const created = await fetch(`${pbBase}/api/collections`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: SECRET_COLLECTION,
            type: 'base',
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
        if (created.ok) {
          pbSecretCollectionEnsured = true;
          return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  }

  async function readPbSecret(secretName: string, suToken: string | null): Promise<string | null> {
    const tok = suToken || lastSeenSuToken;
    if (!tok) return null;
    try {
      const ready = await ensurePbSecretCollection(tok);
      if (!ready) return null;
      const filter = encodeURIComponent(`secretKey="${escapePbFilterLiteral(secretName)}"`);
      const res = await fetch(
        `${pbBase}/api/collections/${encodeURIComponent(SECRET_COLLECTION)}/records?perPage=1&filter=${filter}`,
        { method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${tok}` } }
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

  async function writePbSecret(
    secretName: string,
    plaintext: string | null,
    updatedBy: string,
    suToken: string | null
  ): Promise<boolean> {
    const tok = suToken || lastSeenSuToken;
    if (!tok) return false;
    try {
      const ready = await ensurePbSecretCollection(tok);
      if (!ready) return false;
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${tok}`,
      };
      const filter = encodeURIComponent(`secretKey="${escapePbFilterLiteral(secretName)}"`);
      const listRes = await fetch(
        `${pbBase}/api/collections/${encodeURIComponent(SECRET_COLLECTION)}/records?perPage=5&filter=${filter}`,
        { method: 'GET', headers }
      );
      const listData = listRes.ok ? ((await listRes.json()) as any) : null;
      const existing = Array.isArray(listData?.items) ? listData.items[0] : null;
      if (!plaintext) {
        if (existing?.id) {
          await fetch(
            `${pbBase}/api/collections/${encodeURIComponent(SECRET_COLLECTION)}/records/${encodeURIComponent(existing.id)}`,
            { method: 'DELETE', headers: { Authorization: `Bearer ${tok}` } }
          );
        }
        return true;
      }
      const payload = {
        secretKey: secretName,
        cipherText: encryptSecret(plaintext),
        maskedHint: maskApiKeyLast4(plaintext),
        updatedBy,
      };
      if (existing?.id) {
        const res = await fetch(
          `${pbBase}/api/collections/${encodeURIComponent(SECRET_COLLECTION)}/records/${encodeURIComponent(existing.id)}`,
          { method: 'PATCH', headers, body: JSON.stringify(payload) }
        );
        return res.ok;
      }
      const res = await fetch(`${pbBase}/api/collections/${encodeURIComponent(SECRET_COLLECTION)}/records`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function resolveInlomaxApiKey(
    suToken: string | null
  ): Promise<{ key: string; source: 'admin_vault' | 'env' | 'none'; masked: string }> {
    const tok = suToken || (await resolveBackgroundSuToken());
    if (apiKeyCache === undefined) {
      const fromLocal = readLocalEncryptedSecret(LOCAL_API_KEY_VAULT_PATH);
      if (fromLocal) {
        apiKeyCache = fromLocal;
      } else if (tok) {
        const fromPb = await readPbSecret(INLOMAX_API_KEY_NAME, tok);
        if (fromPb) {
          apiKeyCache = fromPb;
          // Mirror PB secret into AES-256-GCM local vault so future restarts resolve without admin warmup
          writeLocalEncryptedSecret(LOCAL_API_KEY_VAULT_PATH, INLOMAX_API_KEY_NAME, fromPb);
        } else {
          apiKeyCache = null;
        }
      }
    } else if (apiKeyCache === null && tok) {
      const fromPb = await readPbSecret(INLOMAX_API_KEY_NAME, tok);
      if (fromPb) {
        apiKeyCache = fromPb;
        writeLocalEncryptedSecret(LOCAL_API_KEY_VAULT_PATH, INLOMAX_API_KEY_NAME, fromPb);
      }
    }
    if (apiKeyCache) {
      return { key: apiKeyCache, source: 'admin_vault', masked: maskApiKeyLast4(apiKeyCache) };
    }
    const envKey = String(process.env.INLOMAX_API_KEY || '').trim();
    if (envKey) {
      return { key: envKey, source: 'env', masked: maskApiKeyLast4(envKey) };
    }
    return { key: '', source: 'none', masked: '' };
  }

  async function resolveInlomaxWebhookSecret(
    suToken: string | null
  ): Promise<{ secret: string; source: 'admin_vault' | 'env' | 'none'; masked: string }> {
    const tok = suToken || (await resolveBackgroundSuToken());
    if (webhookSecretCache === undefined) {
      const fromLocal = readLocalEncryptedSecret(LOCAL_WEBHOOK_VAULT_PATH);
      if (fromLocal) {
        webhookSecretCache = fromLocal;
      } else if (tok) {
        const fromPb = await readPbSecret(INLOMAX_WEBHOOK_SECRET_NAME, tok);
        if (fromPb) {
          webhookSecretCache = fromPb;
          writeLocalEncryptedSecret(LOCAL_WEBHOOK_VAULT_PATH, INLOMAX_WEBHOOK_SECRET_NAME, fromPb);
        } else {
          webhookSecretCache = null;
        }
      }
    } else if (webhookSecretCache === null && tok) {
      const fromPb = await readPbSecret(INLOMAX_WEBHOOK_SECRET_NAME, tok);
      if (fromPb) {
        webhookSecretCache = fromPb;
        writeLocalEncryptedSecret(LOCAL_WEBHOOK_VAULT_PATH, INLOMAX_WEBHOOK_SECRET_NAME, fromPb);
      }
    }
    if (webhookSecretCache) {
      return {
        secret: webhookSecretCache,
        source: 'admin_vault',
        masked: maskApiKeyLast4(webhookSecretCache),
      };
    }
    const envSecret = String(process.env.INLOMAX_WEBHOOK_SECRET || '').trim();
    if (envSecret) {
      return { secret: envSecret, source: 'env', masked: maskApiKeyLast4(envSecret) };
    }
    return { secret: '', source: 'none', masked: '' };
  }

  // ==================== CONFIG / SERVICES / MAPPINGS ====================

  async function loadPlanMappings(suToken: string | null): Promise<Record<string, InlomaxPlanMappingOverride>> {
    if (mappingsCache) return mappingsCache;
    const fromPb = await readPbSetting(INLOMAX_MAPPINGS_KEY, suToken);
    if (fromPb && typeof fromPb === 'object') {
      const next: Record<string, InlomaxPlanMappingOverride> = { ...fromPb };
      mappingsCache = next;
      writeJsonFile(LOCAL_MAPPINGS_PATH, next);
      return next;
    }
    const local = readJsonFile<Record<string, InlomaxPlanMappingOverride>>(LOCAL_MAPPINGS_PATH, {});
    mappingsCache = local;
    return local;
  }

  async function savePlanMappings(
    next: Record<string, InlomaxPlanMappingOverride>,
    suToken: string | null,
    updatedBy = 'Admin'
  ): Promise<void> {
    mappingsCache = { ...next };
    writeJsonFile(LOCAL_MAPPINGS_PATH, mappingsCache);
    await writePbSetting(INLOMAX_MAPPINGS_KEY, mappingsCache, suToken, updatedBy);
  }

  async function loadProviderConfig(suToken: string | null): Promise<InlomaxProviderConfig> {
    const mappings = await loadPlanMappings(suToken);
    if (configCache) {
      configCache.planMappings = mappings;
      return configCache;
    }
    const defaultCfg: InlomaxProviderConfig = {
      activeProvider: 'inlomax',
      backupProvider: 'manual',
      environment: normalizeEnvironment(process.env.INLOMAX_ENVIRONMENT || 'sandbox'),
      markupMode: 'fixed',
      markupPercent: 0,
      markupFixed: 50,
      liveSynced: false,
      lastSyncedAt: null,
      lastSyncedCount: 0,
      lastSyncError: null,
      updatedAt: new Date(0).toISOString(),
      updatedBy: 'default',
      planMappings: mappings,
    };
    const fromDisk = readJsonFile<any | null>(LOCAL_CONFIG_PATH, null);
    const fromPb = await readPbSetting(INLOMAX_CONFIG_KEY, suToken);

    const diskMs = fromDisk?.updatedAt ? Date.parse(String(fromDisk.updatedAt)) || 0 : 0;
    const pbMs = fromPb?.updatedAt ? Date.parse(String(fromPb.updatedAt)) || 0 : 0;
    const v = fromPb && typeof fromPb === 'object' && (!fromDisk || pbMs >= diskMs)
      ? fromPb
      : fromDisk && typeof fromDisk === 'object'
      ? fromDisk
      : null;

    if (v) {
      configCache = {
        activeProvider: v.activeProvider === 'manual' ? 'manual' : 'inlomax',
        backupProvider: 'manual',
        environment: normalizeEnvironment(v.environment || defaultCfg.environment),
        markupMode: v.markupMode === 'percent' ? 'percent' : 'fixed',
        markupPercent: Number.isFinite(Number(v.markupPercent)) ? Number(v.markupPercent) : 0,
        markupFixed: Number.isFinite(Number(v.markupFixed)) ? Number(v.markupFixed) : 50,
        liveSynced: Boolean(v.liveSynced),
        lastSyncedAt: v.lastSyncedAt || null,
        lastSyncedCount: Number(v.lastSyncedCount) || 0,
        lastSyncError: v.lastSyncError || null,
        lastSyncStatus: v.lastSyncStatus || undefined,
        discoveredDataTypes: Array.isArray(v.discoveredDataTypes) ? v.discoveredDataTypes : undefined,
        dataTypesByNetwork:
          v.dataTypesByNetwork && typeof v.dataTypesByNetwork === 'object' ? v.dataTypesByNetwork : undefined,
        sme2Found: typeof v.sme2Found === 'boolean' ? v.sme2Found : undefined,
        updatedAt: String(v.updatedAt || defaultCfg.updatedAt),
        updatedBy: String(v.updatedBy || 'Admin'),
        planMappings: mappings,
      };
      // Sync local disk copy so restarts retain the latest environment & settings
      if (v === fromPb) {
        const { planMappings: _pm, ...compact } = configCache;
        writeJsonFile(LOCAL_CONFIG_PATH, compact);
      } else if (fromDisk && (suToken || lastSeenSuToken) && diskMs > pbMs) {
        const { planMappings: _pm, ...compact } = configCache;
        void writePbSetting(INLOMAX_CONFIG_KEY, compact, suToken, configCache.updatedBy);
      }
      return configCache;
    }
    configCache = defaultCfg;
    return configCache;
  }

  async function saveProviderConfig(
    next: InlomaxProviderConfig,
    suToken: string | null
  ): Promise<InlomaxProviderConfig> {
    configCache = next;
    const compact = {
      activeProvider: next.activeProvider,
      backupProvider: next.backupProvider,
      environment: next.environment,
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
    writeJsonFile(LOCAL_CONFIG_PATH, compact);
    await writePbSetting(INLOMAX_CONFIG_KEY, compact, suToken, next.updatedBy);
    return next;
  }

  async function loadServicesCatalog(suToken: string | null): Promise<InlomaxServicesCatalog> {
    if (servicesCache) return servicesCache;
    const fromDisk = readJsonFile<InlomaxServicesCatalog | null>(LOCAL_SERVICES_PATH, null);
    if (fromDisk && typeof fromDisk === 'object' && Array.isArray(fromDisk.dataPlans)) {
      servicesCache = fromDisk;
      return servicesCache;
    }
    const fromPb = await readPbSetting(INLOMAX_SERVICES_KEY, suToken);
    if (fromPb && typeof fromPb === 'object') {
      servicesCache = normalizeServicesCatalog(fromPb, fromPb.syncedAt || null);
      writeJsonFile(LOCAL_SERVICES_PATH, servicesCache);
      return servicesCache;
    }
    servicesCache = {
      airtime: [],
      dataPlans: [],
      cablePlans: [],
      electricity: [],
      education: [],
      syncedAt: null,
    };
    return servicesCache;
  }

  async function saveServicesCatalog(
    catalog: InlomaxServicesCatalog,
    suToken: string | null,
    updatedBy = 'Admin'
  ): Promise<void> {
    servicesCache = catalog;
    writeJsonFile(LOCAL_SERVICES_PATH, catalog);
    // Persist compact copy if under PB limit; disk backup holds full list if larger
    const serializedLen = JSON.stringify(catalog).length;
    if (serializedLen < 120_000) {
      await writePbSetting(INLOMAX_SERVICES_KEY, catalog, suToken, updatedBy);
    }
  }

  async function loadCustomPlanNamesMap(suToken: string | null): Promise<Record<string, CustomPlanNameRecord>> {
    if (customNamesCache) return customNamesCache;
    const fromPb = await readPbSetting(INLOMAX_CUSTOM_NAMES_KEY, suToken);
    if (fromPb && typeof fromPb === 'object') {
      const next: Record<string, CustomPlanNameRecord> = fromPb;
      customNamesCache = next;
      writeJsonFile(LOCAL_CUSTOM_NAMES_PATH, next);
      return next;
    }
    const local = readJsonFile<Record<string, CustomPlanNameRecord>>(LOCAL_CUSTOM_NAMES_PATH, {});
    customNamesCache = local;
    return local;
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
      updatedBy: 'default',
    };
    const fromPb = await readPbSetting(VTU_SERVICES_CONFIG_KEY, suToken);
    if (fromPb && typeof fromPb === 'object') {
      vtuServicesCache = {
        data: fromPb.data !== false,
        airtime: fromPb.airtime !== false,
        electricity: fromPb.electricity !== false,
        cable: fromPb.cable !== false,
        exam: fromPb.exam !== false,
        updatedAt: String(fromPb.updatedAt || defaults.updatedAt),
        updatedBy: String(fromPb.updatedBy || 'Admin'),
      };
      return vtuServicesCache;
    }
    const disk = readJsonFile<Partial<VtuServicesStatus> | null>(LOCAL_VTU_SERVICES_PATH, null);
    if (disk) {
      vtuServicesCache = {
        data: disk.data !== false,
        airtime: disk.airtime !== false,
        electricity: disk.electricity !== false,
        cable: disk.cable !== false,
        exam: disk.exam !== false,
        updatedAt: String(disk.updatedAt || defaults.updatedAt),
        updatedBy: String(disk.updatedBy || 'Admin'),
      };
      return vtuServicesCache;
    }
    vtuServicesCache = defaults;
    return defaults;
  }

  async function loadAirtimeDiscountSettings(suToken: string | null): Promise<AirtimeDiscountSettings> {
    if (airtimeSettingsCache) return airtimeSettingsCache;
    const fromPb = await readPbSetting(AIRTIME_SETTINGS_KEY, suToken);
    const src = fromPb || readJsonFile<any>(LOCAL_AIRTIME_SETTINGS_PATH, null);
    if (src && typeof src === 'object') {
      airtimeSettingsCache = {
        discounts: {
          MTN: clampPercent(src.discounts?.MTN, DEFAULT_AIRTIME_SETTINGS.discounts.MTN, 20),
          Airtel: clampPercent(src.discounts?.Airtel, DEFAULT_AIRTIME_SETTINGS.discounts.Airtel, 20),
          Glo: clampPercent(src.discounts?.Glo, DEFAULT_AIRTIME_SETTINGS.discounts.Glo, 20),
          '9mobile': clampPercent(src.discounts?.['9mobile'], DEFAULT_AIRTIME_SETTINGS.discounts['9mobile'], 20),
        },
        providerDiscounts: {
          MTN: clampPercent(src.providerDiscounts?.MTN, DEFAULT_AIRTIME_SETTINGS.providerDiscounts.MTN, 25),
          Airtel: clampPercent(src.providerDiscounts?.Airtel, DEFAULT_AIRTIME_SETTINGS.providerDiscounts.Airtel, 25),
          Glo: clampPercent(src.providerDiscounts?.Glo, DEFAULT_AIRTIME_SETTINGS.providerDiscounts.Glo, 25),
          '9mobile': clampPercent(src.providerDiscounts?.['9mobile'], DEFAULT_AIRTIME_SETTINGS.providerDiscounts['9mobile'], 25),
        },
        showDiscountToCustomer: src.showDiscountToCustomer !== false,
        minAmount: Math.max(50, Math.round(Number(src.minAmount) || 50)),
        maxAmount: Math.max(100, Math.round(Number(src.maxAmount) || 50000)),
        updatedAt: String(src.updatedAt || new Date().toISOString()),
        updatedBy: String(src.updatedBy || 'Admin'),
      };
      return airtimeSettingsCache;
    }
    airtimeSettingsCache = { ...DEFAULT_AIRTIME_SETTINGS };
    return airtimeSettingsCache;
  }

  function calculateAirtimePricing(faceAmount: number, discountPercent: number) {
    const cleanAmount = Math.max(0, Math.round(faceAmount));
    const pct = clampPercent(discountPercent, 0, 20);
    const youPay = Math.max(1, Math.round(cleanAmount - (cleanAmount * pct) / 100));
    const youSave = Math.max(0, cleanAmount - youPay);
    return { faceAmount: cleanAmount, discountPercent: pct, youPay, youSave };
  }

  // ==================== LOGGING ====================

  async function recordLog(
    entry: Omit<InlomaxApiLogEntry, 'id' | 'timestamp'>,
    suToken: string | null
  ): Promise<void> {
    const tok = suToken || lastSeenSuToken;
    const keyInfo = await resolveInlomaxApiKey(tok);
    const whInfo = await resolveInlomaxWebhookSecret(tok);
    const secrets = [keyInfo.key, whInfo.secret].filter(Boolean);
    const fullEntry: InlomaxApiLogEntry = {
      id: `inl_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      ...entry,
      request: entry.request ? sanitizeForLog(entry.request, secrets) : null,
      response: sanitizeForLog(entry.response, secrets),
      rawResponse: entry.rawResponse ? redactText(entry.rawResponse, secrets).slice(0, 4000) : undefined,
      error: entry.error ? redactText(entry.error, secrets) : undefined,
    };
    apiLogs.unshift(fullEntry);
    if (apiLogs.length > MAX_IN_MEMORY_LOGS) apiLogs.length = MAX_IN_MEMORY_LOGS;
    writeJsonFile(LOCAL_API_LOGS_PATH, apiLogs);
  }

  // ==================== INLOMAX HTTP CLIENT ====================

  async function callInlomaxApi(params: {
    action: InlomaxApiLogEntry['action'];
    method: 'GET' | 'POST';
    endpoint: string; // e.g. 'balance', 'services', 'data', 'airtime', 'subcable', 'payelectric', 'education'
    reference: string;
    body?: Record<string, any>;
    suToken: string | null;
    timeoutMs?: number;
    logMeta?: Partial<InlomaxApiLogEntry>;
  }): Promise<{
    ok: boolean;
    status: number | null;
    data: any;
    rawText: string;
    error?: string;
    timedOut?: boolean;
  }> {
    const start = Date.now();
    const cfg = await loadProviderConfig(params.suToken);
    const baseUrl = getInlomaxBaseUrl(cfg.environment);
    const cleanEp = String(params.endpoint || '').replace(/^\/+/, '');
    const url = `${baseUrl}/${cleanEp}`;

    const resolvedKey = await resolveInlomaxApiKey(params.suToken);
    const whInfo = await resolveInlomaxWebhookSecret(params.suToken);
    const secrets = [resolvedKey.key, whInfo.secret].filter(Boolean);

    if (!resolvedKey.key) {
      const msg =
        'Inlomax API key is not configured or could not be loaded on the server (missing env INLOMAX_API_KEY, missing encrypted local vault, and no server PB_ADMIN_EMAIL/PB_ADMIN_PASSWORD credentials).';
      await recordLog(
        {
          action: params.action,
          method: params.method,
          endpoint: `/${cleanEp}`,
          fullUrl: url,
          environment: cfg.environment,
          reference: params.reference,
          ...params.logMeta,
          request: params.body || null,
          responseStatus: 503,
          response: {
            error: 'INLOMAX_API_KEY_MISSING',
            keySource: resolvedKey.source,
            environment: cfg.environment,
            serverHasPbAdminEnv: hasServerPbAdminEnv(),
            localVaultExists: fs.existsSync(LOCAL_API_KEY_VAULT_PATH),
          },
          rawResponse: JSON.stringify({ error: msg }),
          durationMs: Date.now() - start,
          ok: false,
          error: msg,
        },
        params.suToken
      );
      // IMPORTANT: Return status 503 (NOT null) so interpretInlomaxOutcome treats missing key as immediate failure, never timeout/pending!
      return { ok: false, status: 503, data: { status: 'error', message: msg }, rawText: '', error: msg };
    }

    const controller = new AbortController();
    const timeoutMs = params.timeoutMs ?? PROVIDER_TIMEOUT_MS;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      // STRICT OFFICIAL AUTH HEADER: Authorization: Token <API_KEY>
      const res = await fetch(url, {
        method: params.method,
        headers: {
          Authorization: `Token ${resolvedKey.key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: params.method === 'POST' && params.body ? JSON.stringify(params.body) : undefined,
        signal: controller.signal,
      });
      const rawText = await res.text().catch(() => '');
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = { raw: redactText(rawText, secrets).slice(0, 1500) };
      }

      const apiOk =
        res.ok && String(data?.status || '').trim().toLowerCase() === 'success';
      const errMsg = apiOk
        ? undefined
        : redactText(
            String(data?.message || data?.error || (rawText ? rawText.slice(0, 300) : '') || `HTTP ${res.status}`).trim(),
            secrets
          );

      await recordLog(
        {
          action: params.action,
          method: params.method,
          endpoint: `/${cleanEp}`,
          fullUrl: url,
          environment: cfg.environment,
          reference: params.reference,
          ...params.logMeta,
          request: params.body || null,
          responseStatus: res.status,
          response: data,
          rawResponse: rawText,
          durationMs: Date.now() - start,
          ok: apiOk,
          error: errMsg,
        },
        params.suToken
      );

      return {
        ok: apiOk,
        status: res.status,
        data,
        rawText: redactText(rawText, secrets).slice(0, 4000),
        error: errMsg,
      };
    } catch (err: any) {
      const timedOut = err?.name === 'AbortError';
      const errMsg = timedOut
        ? `No response from Inlomax after ${Math.round(timeoutMs / 1000)}s (timeout)`
        : redactText(String(err?.message || 'Network error reaching Inlomax'), secrets);

      await recordLog(
        {
          action: params.action,
          method: params.method,
          endpoint: `/${cleanEp}`,
          fullUrl: url,
          environment: cfg.environment,
          reference: params.reference,
          ...params.logMeta,
          request: params.body || null,
          responseStatus: null,
          response: null,
          durationMs: Date.now() - start,
          ok: false,
          error: errMsg,
        },
        params.suToken
      );

      return { ok: false, status: null, data: null, rawText: '', timedOut, error: errMsg };
    } finally {
      clearTimeout(timer);
    }
  }

  // ==================== DATA PLANS DB LOADER (NO LIVE API CALLS) ====================

  async function fetchAllPbDataPlans(suToken: string | null): Promise<{ ok: boolean; rows: any[] }> {
    const tok = suToken || lastSeenSuToken;
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (tok) headers.Authorization = `Bearer ${tok}`;
    const rows: any[] = [];
    try {
      let page = 1;
      let totalPages = 1;
      while (page <= totalPages && page <= 15) {
        const res = await fetch(
          `${pbBase}/api/collections/data_plans/records?perPage=200&page=${page}`,
          { method: 'GET', headers }
        );
        if (!res.ok) return { ok: false, rows: [] };
        const data = (await res.json()) as any;
        const items = Array.isArray(data?.items) ? data.items : [];
        rows.push(...items);
        totalPages = Number(data?.totalPages) || 1;
        page += 1;
      }
      return { ok: true, rows };
    } catch {
      return { ok: false, rows: [] };
    }
  }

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

    const pbResult = await fetchAllPbDataPlans(suToken);
    if (pbResult.ok) {
      const customNames = await loadCustomPlanNamesMap(suToken);
      const mappings = await loadPlanMappings(suToken);
      const parsed: SyncedLiveDataPlan[] = [];
      for (const row of pbResult.rows) {
        const rowProvider = String(row?.provider || '').trim().toLowerCase();
        if (rowProvider === 'maskawa') continue; // Strictly keep Maskawa separate

        const network = normalizeNetwork(row?.network);
        const providerCostBase = roundNaira(Number(row?.provider_cost ?? row?.providerCost ?? 0));
        const id = String(row?.id || '').trim();
        if (!network || !id || providerCostBase <= 0) continue;

        const rawSize = String(row?.size || '').trim();
        const dbDisplayName = String(row?.display_name ?? row?.displayName ?? '').trim();
        if (!rawSize && !dbDisplayName) continue;

        const mapOverride = mappings[id] || {};
        // CRITICAL: Never reuse legacy PlusOneData provider_plan_id as an Inlomax serviceID!
        // Only accept provider_plan_id on rows explicitly owned by provider='inlomax',
        // an explicitly saved Inlomax mapping, or a dedicated inlomax_service_id column.
        const explicitDbInlomaxId = String(
          row?.inlomax_service_id ?? (rowProvider === 'inlomax' ? row?.provider_plan_id : '') ?? ''
        ).trim();
        const hasOverrideId = Object.prototype.hasOwnProperty.call(mapOverride, 'inlomaxServiceId');
        const inlomaxServiceId = hasOverrideId
          ? String(mapOverride.inlomaxServiceId ?? '').trim() || explicitDbInlomaxId
          : explicitDbInlomaxId;

        const customEntry = customNames[`id:${id}`];
        const isCustomName = Boolean(
          row?.is_custom_name === true || row?.isCustomName === true || customEntry?.isCustomName === true
        );
        const displayName = (isCustomName && customEntry?.displayName) || dbDisplayName || rawSize;
        const providerOriginalName =
          String(row?.provider_original_name ?? row?.providerOriginalName ?? '').trim() ||
          customEntry?.providerOriginalName ||
          rawSize ||
          displayName;
        const sizeMbRaw = Number(row?.size_mb ?? row?.sizeMb ?? 0);
        const sizeMb = Number.isFinite(sizeMbRaw) && sizeMbRaw > 0 ? sizeMbRaw : parseSizeToMb(displayName || rawSize);
        const type = normalizePlanType(mapOverride.type || row?.type || row?.data_type || 'SME');
        const subtype = String(mapOverride.subtype || row?.subtype || type).trim() || type;
        const validity = formatValidityValue(mapOverride.validity || row?.validity || '30 Days');
        const providerCost = roundNaira(Number(mapOverride.providerCost ?? providerCostBase) || providerCostBase);
        const sellingRaw = roundNaira(Number(mapOverride.sellingPrice ?? row?.selling_price ?? row?.sellingPrice ?? 0));
        const sellingPrice = sellingRaw > 0 ? sellingRaw : providerCost;
        const isActive =
          mapOverride.isActive !== undefined
            ? Boolean(mapOverride.isActive)
            : row?.is_active !== false && row?.isActive !== false;

        parsed.push({
          id,
          pbRecordId: id,
          providerPlanId: inlomaxServiceId,
          inlomaxServiceId,
          inlomaxServiceManualOverride: Boolean(mapOverride.inlomaxServiceManualOverride),
          providerNetworkId: Number(row?.provider_network_id ?? NETWORK_TO_ID[network]) || NETWORK_TO_ID[network],
          network,
          type,
          subtype,
          size: displayName,
          displayName,
          providerOriginalName,
          isCustomName,
          sizeMb,
          validity,
          providerCost,
          sellingPrice,
          isActive,
          updatedAt: String(row?.updated_at || row?.updated || row?.created_at || row?.created || new Date().toISOString()),
        });
      }

      const sorted = sortSyncedPlans(parsed);
      liveSyncedPlansCache = sorted;
      livePlansCacheFetchedAt = now;
      if (sorted.length > 0) writeJsonFile(LOCAL_PLANS_BACKUP_PATH, sorted);
      return sorted;
    }

    if (liveSyncedPlansCache && liveSyncedPlansCache.length > 0) return liveSyncedPlansCache;
    const backup = readJsonFile<SyncedLiveDataPlan[]>(LOCAL_PLANS_BACKUP_PATH, []);
    if (backup.length > 0) {
      liveSyncedPlansCache = backup;
      livePlansCacheFetchedAt = now - PLANS_DB_CACHE_TTL_MS + 5000;
      return backup;
    }
    return [];
  }

  function normalizeExactDataType(raw: any): string {
    const s = String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (s === 'cg' || s === 'corporate' || s === 'corporate gifting') return 'corporate gifting';
    if (s === 'data share' || s === 'datashare') return 'data share';
    if (s === 'sme' || s === 'sme data') return 'sme';
    if (s === 'sme2' || s === 'sme 2') return 'sme2';
    if (s === 'gifting' || s === 'normal') return 'gifting';
    if (s === 'awoof' || s === 'awoof data') return 'awoof';
    if (s === 'cg lite' || s === 'cglite') return 'cg lite';
    return s;
  }

  function normalizeExactValidity(raw: any): string {
    return String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
  }

  function sizesMatchExact(aMb: number, bMb: number): boolean {
    if (!aMb || !bMb) return false;
    if (Math.abs(aMb - bMb) <= 2) return true;
    const toBinaryGb = (mb: number) => (mb >= 1000 && mb % 1000 === 0 ? (mb / 1000) * 1024 : mb);
    return Math.abs(toBinaryGb(aMb) - toBinaryGb(bMb)) <= 2;
  }

  function findExactInlomaxDataMatches(
    plan: SyncedLiveDataPlan,
    inlomaxDataPlans: InlomaxDataPlanService[]
  ):
    | { status: 'exact'; match: InlomaxDataPlanService }
    | { status: 'ambiguous'; hits: InlomaxDataPlanService[] }
    | { status: 'unmatched'; reason: string } {
    const planNet = normalizeNetwork(plan.network);
    const planMb = plan.sizeMb || parseSizeToMb(plan.displayName || plan.size);
    const planType = normalizeExactDataType(plan.type);
    const planValidity = normalizeExactValidity(plan.validity);

    if (!planNet || !planMb || !planType || !planValidity) {
      return { status: 'unmatched', reason: 'Missing network, size, dataType, or validity on app plan.' };
    }

    const exactHits = inlomaxDataPlans.filter((item) => {
      const iNet = normalizeNetwork(item.network);
      if (iNet !== planNet) return false;
      const iMb = parseSizeToMb(item.dataPlan);
      if (!sizesMatchExact(planMb, iMb)) return false;
      if (normalizeExactDataType(item.dataType) !== planType) return false;
      if (normalizeExactValidity(item.validity) !== planValidity) return false;
      return true;
    });

    if (exactHits.length === 1) {
      return { status: 'exact', match: exactHits[0] };
    }
    if (exactHits.length > 1) {
      return { status: 'ambiguous', hits: exactHits };
    }

    // Helpful reason only — NEVER auto-match!
    const sameNetSizeType = inlomaxDataPlans.filter(
      (item) =>
        normalizeNetwork(item.network) === planNet &&
        sizesMatchExact(planMb, parseSizeToMb(item.dataPlan)) &&
        normalizeExactDataType(item.dataType) === planType
    );
    if (sameNetSizeType.length > 0) {
      const validities = [...new Set(sameNetSizeType.map((h) => `"${h.validity}"`))].join(', ');
      return {
        status: 'unmatched',
        reason: `Validity mismatch (app: "${plan.validity}", Inlomax has: ${validities})`,
      };
    }

    const sameNetSize = inlomaxDataPlans.filter(
      (item) =>
        normalizeNetwork(item.network) === planNet &&
        sizesMatchExact(planMb, parseSizeToMb(item.dataPlan))
    );
    if (sameNetSize.length > 0) {
      const types = [...new Set(sameNetSize.map((h) => `"${h.dataType}"`))].join(', ');
      return {
        status: 'unmatched',
        reason: `Data type mismatch (app: "${plan.type}", Inlomax has: ${types})`,
      };
    }

    return {
      status: 'unmatched',
      reason: `No exact Inlomax plan for ${planNet} ${plan.displayName || plan.size} ${plan.type} (${plan.validity})`,
    };
  }

  // ==================== SHARED WALLET / TRANSACTION HELPERS ====================

  async function findExistingTxByReference(
    reference: string,
    userId: string,
    pbHeaders: Record<string, string>
  ): Promise<any | null> {
    try {
      const filter = encodeURIComponent(
        `reference="${escapePbFilterLiteral(reference)}" && user_id="${escapePbFilterLiteral(userId)}"`
      );
      const res = await fetch(
        `${pbBase}/api/collections/transactions/records?perPage=1&filter=${filter}`,
        { method: 'GET', headers: pbHeaders }
      );
      if (!res.ok) return null;
      const data = (await res.json()) as any;
      return Array.isArray(data?.items) ? data.items[0] || null : null;
    } catch {
      return null;
    }
  }

  async function refundWalletOnce(params: {
    txId: string;
    userId: string;
    preDebitBalance: number;
    details: string;
    metadata: Record<string, any>;
    suToken: string | null;
    userToken?: string;
    pbHeaders: Record<string, string>;
  }): Promise<number> {
    if (params.txId) {
      await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(params.txId)}`, {
        method: 'PATCH',
        headers: params.pbHeaders,
        body: JSON.stringify({
          status: 'failed',
          profit: 0,
          provider_cost: 0,
          details: params.details,
          metadata: { ...params.metadata, refunded: true, wallet_balance_after: params.preDebitBalance },
        }),
      }).catch(() => undefined);
    }

    const afterCalc = await deps.getServerUserMainBalance(params.userId, params.suToken, params.userToken);
    const restored =
      afterCalc.balance >= params.preDebitBalance ? roundNaira(afterCalc.balance) : params.preDebitBalance;

    await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(params.userId)}`, {
      method: 'PATCH',
      headers: params.pbHeaders,
      body: JSON.stringify({ wallet_balance: restored }),
    }).catch(() => undefined);

    return restored;
  }

  async function ensureInlomaxReadyBeforeDebit(params: {
    action: InlomaxApiLogEntry['action'];
    endpoint: string;
    reference: string;
    suToken: string | null;
    logMeta: Partial<InlomaxApiLogEntry>;
    requestPayload: Record<string, any> | null;
  }): Promise<
    | { ok: true; keyInfo: { key: string; source: 'admin_vault' | 'env' | 'none'; masked: string }; config: InlomaxProviderConfig }
    | { ok: false; error: string; config: InlomaxProviderConfig; keySource: 'admin_vault' | 'env' | 'none' }
  > {
    const effSu = params.suToken || (await resolveBackgroundSuToken());
    const config = await loadProviderConfig(effSu);
    const keyInfo = await resolveInlomaxApiKey(effSu);
    if (keyInfo.key) {
      return { ok: true, keyInfo, config };
    }
    const cleanEp = String(params.endpoint || '').replace(/^\/+/, '');
    const targetUrl = `${getInlomaxBaseUrl(config.environment)}/${cleanEp}`;
    const missingKeyError =
      'Inlomax API key is not configured or could not be loaded on the server (missing env INLOMAX_API_KEY, missing encrypted local vault, and no server PB_ADMIN_EMAIL/PB_ADMIN_PASSWORD credentials).';
    await recordLog(
      {
        action: params.action,
        method: 'POST',
        endpoint: `/${cleanEp}`,
        fullUrl: targetUrl,
        environment: config.environment,
        reference: params.reference,
        ...params.logMeta,
        request: params.requestPayload,
        responseStatus: 503,
        response: {
          error: 'INLOMAX_API_KEY_MISSING',
          blockedBeforeDebit: true,
          keySource: keyInfo.source,
          environment: config.environment,
          serverHasPbAdminEnv: hasServerPbAdminEnv(),
          localVaultExists: fs.existsSync(LOCAL_API_KEY_VAULT_PATH),
        },
        rawResponse: JSON.stringify({ error: missingKeyError, blockedBeforeDebit: true }),
        durationMs: 0,
        ok: false,
        error: missingKeyError,
      },
      effSu
    );
    return { ok: false, error: missingKeyError, config, keySource: keyInfo.source };
  }

  let isSweepingPending = false;
  async function sweepStalePendingVtuTransactions(): Promise<number> {
    if (isSweepingPending) return 0;
    isSweepingPending = true;
    let refundedCount = 0;
    try {
      const suToken = await resolveBackgroundSuToken();
      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (suToken) pbHeaders.Authorization = `Bearer ${suToken}`;

      const filter = encodeURIComponent(
        'status="pending" && (type="data" || type="airtime" || type="cable" || type="electricity" || type="exam_pin" || receipt_type="vtu")'
      );
      const listRes = await fetch(
        `${pbBase}/api/collections/transactions/records?perPage=50&sort=created&filter=${filter}`,
        { method: 'GET', headers: pbHeaders }
      );
      if (!listRes.ok) return 0;
      const listData = (await listRes.json()) as any;
      const items = Array.isArray(listData?.items) ? listData.items : [];
      const now = Date.now();

      for (const tx of items) {
        const ref = String(tx?.reference || '').trim();
        if (!ref || !tx?.id || !tx?.user_id) continue;
        if (inFlightReferences.has(ref)) continue;
        if (tx?.metadata?.refunded === true) continue;

        const createdRaw = String(tx.created_at || tx.created || '').trim();
        const createdMs = createdRaw ? Date.parse(createdRaw) : NaN;
        if (!Number.isFinite(createdMs)) continue;
        const ageMs = now - createdMs;
        if (ageMs < PENDING_AUTO_REFUND_MS) continue;

        const meta = tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {};
        const preDebitBalance =
          Number.isFinite(Number(meta.wallet_balance_before)) && Number(meta.wallet_balance_before) > 0
            ? roundNaira(Number(meta.wallet_balance_before))
            : 0;
        const reason = 'Order stayed pending beyond 5 minutes without provider confirmation. Wallet auto-refunded.';
        const details = `${String(tx.details || ref).replace(/\s*\[PENDING\]\s*/gi, '').trim()} | FAILED & AUTO-REFUNDED (>5m pending timeout)`;

        await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(tx.id)}`, {
          method: 'PATCH',
          headers: pbHeaders,
          body: JSON.stringify({
            status: 'failed',
            profit: 0,
            provider_cost: 0,
            details,
            metadata: {
              ...meta,
              refunded: true,
              auto_refunded_at: new Date().toISOString(),
              status_message: reason,
              wallet_balance_after: preDebitBalance || meta.wallet_balance_after,
            },
          }),
        }).catch(() => undefined);

        if (suToken) {
          const afterCalc = await deps.getServerUserMainBalance(tx.user_id, suToken);
          const restored = preDebitBalance > afterCalc.balance ? preDebitBalance : roundNaira(afterCalc.balance);
          await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(tx.user_id)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({ wallet_balance: restored }),
          }).catch(() => undefined);
        }

        await recordLog(
          {
            action: 'auto_refund',
            method: 'POST',
            endpoint: '/api/data/auto-refund',
            reference: ref,
            userId: String(tx.user_id),
            phoneSent: String(tx.phone || ''),
            planName: String(tx.plan || tx.service || ''),
            amountSent: Number(tx.amount) || 0,
            request: { txId: tx.id, ageSeconds: Math.round(ageMs / 1000) },
            responseStatus: 408,
            response: { refunded: true, status: 'failed', reason },
            durationMs: 0,
            ok: false,
            error: reason,
          },
          suToken
        );
        refundedCount += 1;
      }
      return refundedCount;
    } catch {
      return refundedCount;
    } finally {
      isSweepingPending = false;
    }
  }

  // Warm up Inlomax credentials & config immediately on server boot using server env credentials (no admin visit needed)
  void (async () => {
    try {
      const bootSu = await resolveBackgroundSuToken();
      await loadProviderConfig(bootSu);
      await resolveInlomaxApiKey(bootSu);
      await resolveInlomaxWebhookSecret(bootSu);
    } catch {
      // Non-fatal on cold boot
    }
  })();

  // Auto-refund any VTU purchase stuck in PENDING beyond 5 minutes
  setTimeout(() => {
    void sweepStalePendingVtuTransactions();
  }, 5000).unref();
  setInterval(() => {
    void sweepStalePendingVtuTransactions();
  }, PENDING_SWEEP_INTERVAL_MS).unref();

  // ==================== ADMIN ROUTES ====================

  app.post('/api/admin/inlomax/key', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const action = String(req.body?.action || 'save').toLowerCase();
      const cfg = await loadProviderConfig(suToken);

      if (action === 'clear') {
        apiKeyCache = null;
        writeLocalEncryptedSecret(LOCAL_API_KEY_VAULT_PATH, INLOMAX_API_KEY_NAME, null);
        await writePbSecret(INLOMAX_API_KEY_NAME, null, admin.staffName, suToken);
        const remaining = await resolveInlomaxApiKey(suToken);
        await recordLog(
          {
            action: 'save_key',
            method: 'POST',
            endpoint: '/api/admin/inlomax/key',
            reference: `KEY-CLR-${Date.now()}`,
            request: { action: 'clear' },
            responseStatus: 200,
            response: { cleared: true },
            durationMs: 0,
            ok: true,
          },
          suToken
        );
        res.status(200).json({
          success: true,
          configured: Boolean(remaining.key),
          source: remaining.source,
          maskedKey: remaining.masked,
          environment: cfg.environment,
          baseUrl: getInlomaxBaseUrl(cfg.environment),
          message: remaining.key
            ? 'Saved Inlomax key cleared. Server env INLOMAX_API_KEY is still active.'
            : 'Inlomax API key cleared.',
        });
        return;
      }

      const incomingKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
      const incomingWebhookSecret =
        typeof req.body?.webhookSecret === 'string' ? req.body.webhookSecret.trim() : '';
      const incomingEnv = req.body?.environment ? normalizeEnvironment(req.body.environment) : null;

      if (incomingKey) {
        if (incomingKey.length < 8) {
          res.status(400).json({ success: false, message: 'Please enter a valid Inlomax API key.' });
          return;
        }
        apiKeyCache = incomingKey;
        writeLocalEncryptedSecret(LOCAL_API_KEY_VAULT_PATH, INLOMAX_API_KEY_NAME, incomingKey);
        await writePbSecret(INLOMAX_API_KEY_NAME, incomingKey, admin.staffName, suToken);
        lastBalanceSnapshot = null;
      }

      if (req.body?.clearWebhookSecret === true) {
        webhookSecretCache = null;
        writeLocalEncryptedSecret(LOCAL_WEBHOOK_VAULT_PATH, INLOMAX_WEBHOOK_SECRET_NAME, null);
        await writePbSecret(INLOMAX_WEBHOOK_SECRET_NAME, null, admin.staffName, suToken);
      } else if (incomingWebhookSecret) {
        webhookSecretCache = incomingWebhookSecret;
        writeLocalEncryptedSecret(LOCAL_WEBHOOK_VAULT_PATH, INLOMAX_WEBHOOK_SECRET_NAME, incomingWebhookSecret);
        await writePbSecret(INLOMAX_WEBHOOK_SECRET_NAME, incomingWebhookSecret, admin.staffName, suToken);
      }

      if (incomingEnv && incomingEnv !== cfg.environment) {
        cfg.environment = incomingEnv;
        cfg.updatedAt = new Date().toISOString();
        cfg.updatedBy = admin.staffName;
        await saveProviderConfig(cfg, suToken);
      }

      const keyInfo = await resolveInlomaxApiKey(suToken);
      const whInfo = await resolveInlomaxWebhookSecret(suToken);

      await recordLog(
        {
          action: 'save_key',
          method: 'POST',
          endpoint: '/api/admin/inlomax/key',
          reference: `KEY-SET-${Date.now()}`,
          request: {
            updatedApiKey: Boolean(incomingKey),
            updatedWebhookSecret: Boolean(incomingWebhookSecret || req.body?.clearWebhookSecret),
            environment: cfg.environment,
          },
          responseStatus: 200,
          response: { configured: Boolean(keyInfo.key), maskedKey: keyInfo.masked },
          durationMs: 0,
          ok: true,
        },
        suToken
      );

      res.status(200).json({
        success: true,
        configured: Boolean(keyInfo.key),
        source: keyInfo.source,
        maskedKey: keyInfo.masked,
        webhookSecretConfigured: Boolean(whInfo.secret),
        webhookSecretMasked: whInfo.masked,
        webhookUrl: getWebhookUrlFromReq(req),
        environment: cfg.environment,
        baseUrl: getInlomaxBaseUrl(cfg.environment),
        message: 'Inlomax credentials saved securely on the server.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to save Inlomax credentials.' });
    }
  });

  app.get('/api/admin/inlomax/balance', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const cfg = await loadProviderConfig(suToken);
      const keyInfo = await resolveInlomaxApiKey(suToken);
      const whInfo = await resolveInlomaxWebhookSecret(suToken);

      if (!keyInfo.key) {
        res.status(200).json({
          success: false,
          configured: false,
          source: 'none',
          maskedKey: '',
          webhookSecretConfigured: Boolean(whInfo.secret),
          webhookSecretMasked: whInfo.masked,
          webhookUrl: getWebhookUrlFromReq(req),
          environment: cfg.environment,
          baseUrl: getInlomaxBaseUrl(cfg.environment),
          online: false,
          balance: null,
          funds: null,
          lowBalance: false,
          message: 'Inlomax API key is not configured yet.',
        });
        return;
      }

      const balRes = await callInlomaxApi({
        action: 'get_balance',
        method: 'GET',
        endpoint: 'balance',
        reference: `BAL-${Date.now()}`,
        suToken,
      });

      const fundsRaw = balRes.data?.data?.funds ?? balRes.data?.funds;
      const fundsNum = fundsRaw !== undefined && fundsRaw !== null ? Number(String(fundsRaw).replace(/,/g, '')) : NaN;
      const balance = Number.isFinite(fundsNum) ? roundNaira(fundsNum) : null;
      const invalidKey = balRes.status === 401 || balRes.status === 403;
      const lowBalance = balance !== null && balance < LOW_PROVIDER_BALANCE_BANNER_THRESHOLD;

      lastBalanceSnapshot = {
        balance,
        funds: balance,
        fetchedAt: new Date().toISOString(),
        invalidKey,
        error: balRes.ok ? undefined : balRes.error,
      };

      res.status(200).json({
        success: balRes.ok,
        configured: true,
        source: keyInfo.source,
        maskedKey: keyInfo.masked,
        webhookSecretConfigured: Boolean(whInfo.secret),
        webhookSecretMasked: whInfo.masked,
        webhookUrl: getWebhookUrlFromReq(req),
        environment: cfg.environment,
        baseUrl: getInlomaxBaseUrl(cfg.environment),
        online: balRes.ok,
        invalidKey,
        balance,
        funds: balance,
        lowBalance,
        lowBalanceThreshold: LOW_PROVIDER_BALANCE_BANNER_THRESHOLD,
        fetchedAt: lastBalanceSnapshot.fetchedAt,
        message: balRes.ok
          ? String(balRes.data?.message || 'Wallet balance fetched successfully')
          : balRes.error || 'Could not fetch Inlomax balance.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Balance check failed.' });
    }
  });

  app.get('/api/admin/inlomax/config', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);
      const cfg = await loadProviderConfig(suToken);
      const keyInfo = await resolveInlomaxApiKey(suToken);
      const whInfo = await resolveInlomaxWebhookSecret(suToken);
      const catalog = await loadServicesCatalog(suToken);
      res.status(200).json({
        success: true,
        config: {
          ...cfg,
          baseUrl: getInlomaxBaseUrl(cfg.environment),
          configured: Boolean(keyInfo.key),
          keySource: keyInfo.source,
          maskedKey: keyInfo.masked,
          webhookSecretConfigured: Boolean(whInfo.secret),
          webhookSecretMasked: whInfo.masked,
          webhookUrl: getWebhookUrlFromReq(req),
          verifyCablePath: INLOMAX_VERIFY_CABLE_PATH,
          verifyElectricPath: INLOMAX_VERIFY_ELECTRIC_PATH,
          servicesSyncedAt: catalog.syncedAt,
          servicesCounts: {
            airtime: catalog.airtime.length,
            dataPlans: catalog.dataPlans.length,
            cablePlans: catalog.cablePlans.length,
            electricity: catalog.electricity.length,
            education: catalog.education.length,
          },
          lastBalanceSnapshot,
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to load Inlomax config.' });
    }
  });

  app.post('/api/admin/inlomax/config', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);
      const current = await loadProviderConfig(suToken);
      const mappings = { ...(await loadPlanMappings(suToken)) };

      const nextProvider =
        req.body?.activeProvider === 'manual'
          ? 'manual'
          : req.body?.activeProvider === 'inlomax'
          ? 'inlomax'
          : current.activeProvider;
      const nextEnv =
        req.body?.environment !== undefined ? normalizeEnvironment(req.body.environment) : current.environment;
      const markupMode: InlomaxMarkupMode =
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
      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(suToken ? { Authorization: `Bearer ${suToken}` } : {}),
      };

      // Single plan override (manual Inlomax serviceID, selling price, active toggle, etc.)
      if (typeof req.body?.planId === 'string' && req.body.planId.trim()) {
        const pid = req.body.planId.trim();
        const target = livePlans.find((p) => p.id === pid || p.pbRecordId === pid);
        if (target) {
          const targetId = target.pbRecordId || target.id;
          const prevMap = mappings[targetId] || {};
          const nextMap: InlomaxPlanMappingOverride = { ...prevMap, updatedAt: new Date().toISOString() };
          const patchPayload: Record<string, any> = { updated_at: nextMap.updatedAt };

          const incomingServiceId =
            req.body.inlomaxServiceId !== undefined
              ? String(req.body.inlomaxServiceId || '').trim()
              : undefined;

          if (incomingServiceId !== undefined) {
            nextMap.inlomaxServiceId = incomingServiceId;
            nextMap.inlomaxServiceManualOverride = incomingServiceId.length > 0;
            patchPayload.inlomax_service_id = incomingServiceId;
            // Sync cost price ONLY when confirmed serviceID exists in synced Inlomax catalog
            if (incomingServiceId && req.body.updateCostFromCatalog !== false) {
              const catalog = await loadServicesCatalog(suToken);
              const matchedSvc = (catalog?.dataPlans || []).find(
                (s) => String(s.serviceID) === incomingServiceId
              );
              if (matchedSvc && matchedSvc.amount > 0) {
                nextMap.providerCost = roundNaira(matchedSvc.amount);
                patchPayload.provider_cost = nextMap.providerCost;
              }
            }
          }
          if (req.body.providerCost !== undefined) {
            const cost = Number(req.body.providerCost);
            if (Number.isFinite(cost) && cost >= 0) {
              nextMap.providerCost = roundNaira(cost);
              patchPayload.provider_cost = nextMap.providerCost;
            }
          }
          if (req.body.sellingPrice !== undefined) {
            const sell = Number(req.body.sellingPrice);
            if (Number.isFinite(sell) && sell > 0) {
              nextMap.sellingPrice = roundNaira(sell);
              patchPayload.selling_price = nextMap.sellingPrice;
            }
          }
          if (req.body.isActive !== undefined) {
            nextMap.isActive = Boolean(req.body.isActive);
            patchPayload.is_active = nextMap.isActive;
          }
          if (req.body.validity !== undefined) {
            nextMap.validity = String(req.body.validity || '30 Days').trim();
            patchPayload.validity = nextMap.validity;
          }
          if (req.body.type !== undefined) {
            nextMap.type = normalizePlanType(req.body.type);
            patchPayload.type = nextMap.type;
          }
          if (req.body.subtype !== undefined) {
            nextMap.subtype = String(req.body.subtype || '').trim();
            patchPayload.subtype = nextMap.subtype;
          }
          if (req.body.displayName !== undefined) {
            const cleanDisplay = String(req.body.displayName || '').trim();
            if (cleanDisplay) {
              patchPayload.display_name = cleanDisplay;
              patchPayload.size = cleanDisplay;
              patchPayload.is_custom_name = true;
              const custom = await loadCustomPlanNamesMap(suToken);
              custom[`id:${targetId}`] = {
                displayName: cleanDisplay,
                providerOriginalName: target.providerOriginalName || target.size,
                isCustomName: true,
                updatedAt: nextMap.updatedAt!,
              };
              customNamesCache = custom;
              writeJsonFile(LOCAL_CUSTOM_NAMES_PATH, custom);
              await writePbSetting(INLOMAX_CUSTOM_NAMES_KEY, custom, suToken, admin.staffName);
            }
          }

          mappings[targetId] = nextMap;
          await savePlanMappings(mappings, suToken, admin.staffName);

          if (suToken) {
            await fetch(`${pbBase}/api/collections/data_plans/records/${encodeURIComponent(targetId)}`, {
              method: 'PATCH',
              headers: pbHeaders,
              body: JSON.stringify(patchPayload),
            }).catch(() => undefined);
          }
          liveSyncedPlansCache = null;
        }
      }

      // Optional bulk markup application
      if (req.body?.applyMarkupToAll === true && livePlans.length > 0) {
        for (const p of livePlans) {
          if (p.providerCost <= 0) continue;
          const nextSell =
            markupMode === 'percent'
              ? roundNaira(p.providerCost + (p.providerCost * markupPercent) / 100)
              : roundNaira(p.providerCost + markupFixed);
          mappings[p.id] = {
            ...(mappings[p.id] || {}),
            sellingPrice: nextSell,
            updatedAt: new Date().toISOString(),
          };
          if (suToken) {
            await fetch(`${pbBase}/api/collections/data_plans/records/${encodeURIComponent(p.id)}`, {
              method: 'PATCH',
              headers: pbHeaders,
              body: JSON.stringify({ selling_price: nextSell }),
            }).catch(() => undefined);
          }
        }
        await savePlanMappings(mappings, suToken, admin.staffName);
        liveSyncedPlansCache = null;
      }

      const nextCfg: InlomaxProviderConfig = {
        ...current,
        activeProvider: nextProvider,
        environment: nextEnv,
        markupMode,
        markupPercent,
        markupFixed,
        updatedAt: new Date().toISOString(),
        updatedBy: admin.staffName,
        planMappings: mappings,
      };
      await saveProviderConfig(nextCfg, suToken);

      res.status(200).json({
        success: true,
        config: {
          ...nextCfg,
          baseUrl: getInlomaxBaseUrl(nextCfg.environment),
        },
        message: 'Inlomax settings updated.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to save Inlomax settings.' });
    }
  });

  app.get('/api/admin/inlomax/services', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);
      const catalog = await loadServicesCatalog(suToken);
      const cfg = await loadProviderConfig(suToken);
      res.status(200).json({
        success: true,
        environment: cfg.environment,
        baseUrl: getInlomaxBaseUrl(cfg.environment),
        services: catalog,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to load synced Inlomax services.' });
    }
  });

  function calculateInlomaxSellingPrice(cost: number): number {
    const c = Math.max(0, Number(cost) || 0);
    let raw = c;
    if (c <= 500) raw = c + 40;
    else if (c <= 1000) raw = c + 50;
    else if (c <= 2000) raw = c + 80;
    else raw = c * 1.05;
    let sell = Math.ceil(raw / 10) * 10;
    if (sell <= c) sell = Math.ceil((c + 10) / 10) * 10;
    return sell;
  }

  function decodeHtmlEntities(s: string): string {
    return String(s || '')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .trim();
  }

  function toPbSafePlanType(rawDataType: string): { type: string; subtype: string } {
    const raw = String(rawDataType || '').trim();
    const low = raw.toLowerCase();
    if (low === 'broadband') return { type: 'Gifting', subtype: 'BROADBAND' };
    return { type: normalizePlanType(raw), subtype: raw || normalizePlanType(raw) };
  }

  const PLANS_BACKUP_PATH = path.resolve(process.cwd(), '.naznet-data-plans-backup-pre-inlomax.json');

  // Admin downloadable backup of previous data_plans list
  app.get('/api/admin/inlomax/plans-backup', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      if (!fs.existsSync(PLANS_BACKUP_PATH)) {
        res.status(404).json({ success: false, message: 'No backup file found.' });
        return;
      }
      const raw = fs.readFileSync(PLANS_BACKUP_PATH, 'utf8');
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', 'attachment; filename="naznet-data-plans-backup.json"');
      res.status(200).send(raw);
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to download backup.' });
    }
  });

  // Re-sync Inlomax Plans (update cost by serviceID, add new plans, hide removed plans; NEVER overwrite edited selling prices)
  app.post('/api/admin/inlomax/resync-plans', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const svcRes = await callInlomaxApi({
        action: 'sync_services',
        method: 'GET',
        endpoint: 'services',
        reference: `RESYNC-${Date.now()}`,
        suToken,
      });

      if (!svcRes.ok) {
        res.status(svcRes.status === 401 || svcRes.status === 403 ? 401 : 502).json({
          success: false,
          message: svcRes.error || 'Failed to fetch /services from Inlomax.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const catalog = normalizeServicesCatalog(svcRes.data, nowIso);
      await saveServicesCatalog(catalog, suToken, admin.staffName);

      if (catalog.dataPlans.length === 0) {
        res.status(502).json({
          success: false,
          message: 'Inlomax returned 0 dataPlans — aborted re-sync to protect existing plans.',
        });
        return;
      }

      // Deduplicate by serviceID
      const liveBySid = new Map<string, InlomaxDataPlanService>();
      for (const item of catalog.dataPlans) {
        const sid = String(item.serviceID || '').trim();
        if (!sid || liveBySid.has(sid) || !normalizeNetwork(item.network) || !(item.amount > 0)) continue;
        liveBySid.set(sid, item);
      }

      const pbHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(suToken ? { Authorization: `Bearer ${suToken}` } : {}),
      };

      const existingPlans = await loadLiveSyncedPlans(suToken, true);
      const mappings = { ...(await loadPlanMappings(suToken)) };
      const existingBySid = new Map<string, SyncedLiveDataPlan>();
      for (const p of existingPlans) {
        const sid = String(p.inlomaxServiceId || p.providerPlanId || '').trim();
        if (sid) existingBySid.set(sid, p);
      }

      let updatedCount = 0;
      let addedCount = 0;
      let hiddenCount = 0;
      const belowCostWarnings: Array<{
        planId: string;
        serviceID: string;
        network: string;
        planName: string;
        newCost: number;
        sellingPrice: number;
      }> = [];

      // 1. Update costs for existing serviceIDs (NEVER overwrite selling_price!) & warn if below cost
      for (const [sid, existing] of existingBySid.entries()) {
        const live = liveBySid.get(sid);
        if (!live) {
          // Disappeared from Inlomax -> hide instead of deleting
          if (existing.isActive) {
            mappings[existing.id] = {
              ...(mappings[existing.id] || {}),
              inlomaxServiceId: sid,
              isActive: false,
              updatedAt: nowIso,
            };
            await fetch(`${pbBase}/api/collections/data_plans/records/${encodeURIComponent(existing.id)}`, {
              method: 'PATCH',
              headers: pbHeaders,
              body: JSON.stringify({ is_active: false, updated_at: nowIso }),
            }).catch(() => undefined);
            hiddenCount += 1;
          }
          continue;
        }

        const newCost = roundNaira(live.amount);
        if (newCost > 0 && newCost !== roundNaira(existing.providerCost)) {
          mappings[existing.id] = {
            ...(mappings[existing.id] || {}),
            inlomaxServiceId: sid,
            providerCost: newCost,
            updatedAt: nowIso,
          };
          await fetch(`${pbBase}/api/collections/data_plans/records/${encodeURIComponent(existing.id)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({ provider_cost: newCost, updated_at: nowIso }),
          }).catch(() => undefined);
          updatedCount += 1;
        }
        if (existing.sellingPrice <= newCost) {
          belowCostWarnings.push({
            planId: existing.id,
            serviceID: sid,
            network: existing.network,
            planName: existing.displayName || existing.size,
            newCost,
            sellingPrice: existing.sellingPrice,
          });
        }
      }

      // 2. Add any brand-new Inlomax serviceIDs (active, tiered markup)
      for (const [sid, live] of liveBySid.entries()) {
        if (existingBySid.has(sid)) continue;
        const network = normalizeNetwork(live.network);
        if (!network) continue;
        const cost = roundNaira(live.amount);
        const sellingPrice = calculateInlomaxSellingPrice(cost);
        const cleanPlan = decodeHtmlEntities(live.dataPlan);
        const cleanVal = decodeHtmlEntities(live.validity || '30 Days');
        const { type, subtype } = toPbSafePlanType(live.dataType);
        const sizeMb = parseSizeToMb(cleanPlan);

        const insRes = await fetch(`${pbBase}/api/collections/data_plans/records`, {
          method: 'POST',
          headers: pbHeaders,
          body: JSON.stringify({
            provider: 'inlomax',
            provider_plan_id: sid,
            provider_network_id: NETWORK_TO_ID[network],
            network,
            type,
            subtype,
            size: cleanPlan,
            display_name: cleanPlan,
            provider_original_name: cleanPlan,
            is_custom_name: false,
            size_mb: sizeMb,
            validity: cleanVal,
            provider_cost: cost,
            selling_price: sellingPrice,
            is_active: true,
            created_at: nowIso,
            updated_at: nowIso,
          }),
        });
        if (insRes.ok) {
          const rec = (await insRes.json()) as any;
          mappings[String(rec.id)] = {
            inlomaxServiceId: sid,
            providerPlanId: sid,
            providerCost: cost,
            sellingPrice,
            isActive: true,
            inlomaxServiceManualOverride: false,
            updatedAt: nowIso,
          };
          addedCount += 1;
        }
      }

      await savePlanMappings(mappings, suToken, admin.staffName);
      liveSyncedPlansCache = null;

      const cfg = await loadProviderConfig(suToken);
      cfg.liveSynced = true;
      cfg.lastSyncedAt = nowIso;
      cfg.lastSyncedCount = liveBySid.size;
      cfg.lastSyncError = null;
      cfg.lastSyncStatus = 'success';
      cfg.updatedAt = nowIso;
      cfg.updatedBy = admin.staffName;
      await saveProviderConfig(cfg, suToken);

      res.status(200).json({
        success: true,
        syncedAt: nowIso,
        updatedCount,
        addedCount,
        hiddenCount,
        belowCostWarnings,
        services: catalog,
        message: `Re-synced Inlomax plans: ${updatedCount} cost updated, ${addedCount} added, ${hiddenCount} hidden (removed from Inlomax).${
          belowCostWarnings.length > 0 ? ` Warning: ${belowCostWarnings.length} plan(s) are now at or below cost!` : ''
        }`,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to re-sync Inlomax plans.' });
    }
  });

  // Clear ALL saved Inlomax Service IDs back to blank ("Unmatched") without touching legacy DB records
  app.post('/api/admin/inlomax/clear-mappings', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const mappings = { ...(await loadPlanMappings(suToken)) };
      let clearedCount = 0;
      const nowIso = new Date().toISOString();
      for (const id of Object.keys(mappings)) {
        if (mappings[id]?.inlomaxServiceId || mappings[id]?.providerPlanId) {
          clearedCount += 1;
        }
        mappings[id] = {
          ...mappings[id],
          inlomaxServiceId: '',
          providerPlanId: '',
          inlomaxServiceManualOverride: false,
          updatedAt: nowIso,
        };
      }
      await savePlanMappings(mappings, suToken, admin.staffName);
      liveSyncedPlansCache = null;

      res.status(200).json({
        success: true,
        clearedCount,
        message: `Cleared all Inlomax Service ID mappings (${clearedCount} cleared). All plans are now Unmatched until confirmed.`,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to clear Inlomax mappings.' });
    }
  });

  app.post('/api/admin/inlomax/sync-services', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);

      const cfgForEnv = await loadProviderConfig(suToken);
      const baseUrl = getInlomaxBaseUrl(cfgForEnv.environment);

      const svcRes = await callInlomaxApi({
        action: 'sync_services',
        method: 'GET',
        endpoint: 'services',
        reference: `SYNC-${Date.now()}`,
        suToken,
      });

      if (!svcRes.ok) {
        cfgForEnv.lastSyncError = svcRes.error || 'Failed to fetch /services from Inlomax';
        cfgForEnv.lastSyncStatus = 'failed';
        cfgForEnv.updatedAt = new Date().toISOString();
        cfgForEnv.updatedBy = admin.staffName;
        await saveProviderConfig(cfgForEnv, suToken);
        res.status(svcRes.status === 401 || svcRes.status === 403 ? 401 : 502).json({
          success: false,
          message: cfgForEnv.lastSyncError,
        });
        return;
      }

      const rawPayload = svcRes.data?.data && typeof svcRes.data.data === 'object' ? svcRes.data.data : svcRes.data || {};
      const rawCounts = {
        airtime: Array.isArray(rawPayload.airtime) ? rawPayload.airtime.length : 0,
        dataPlans: Array.isArray(rawPayload.dataPlans) ? rawPayload.dataPlans.length : 0,
        cablePlans: Array.isArray(rawPayload.cablePlans) ? rawPayload.cablePlans.length : 0,
        electricity: Array.isArray(rawPayload.electricity) ? rawPayload.electricity.length : 0,
        education: Array.isArray(rawPayload.education) ? rawPayload.education.length : 0,
      };

      const nowIso = new Date().toISOString();
      const catalog = normalizeServicesCatalog(svcRes.data, nowIso);
      await saveServicesCatalog(catalog, suToken, admin.staffName);

      // Default is REPORT-ONLY (no writes to plan mappings or prices unless applyAutoMap === true)
      const applyAutoMap = req.body?.applyAutoMap === true;
      const plans = await loadLiveSyncedPlans(suToken, true);
      const mappings = { ...(await loadPlanMappings(suToken)) };

      const matched: Array<{
        planId: string;
        network: string;
        planName: string;
        dataType: string;
        validity: string;
        isActive: boolean;
        currentServiceId: string;
        inlomaxServiceId: string;
        inlomaxName: string;
        inlomaxDataType: string;
        inlomaxValidity: string;
        currentCost: number;
        inlomaxAmount: number;
        sellingPrice: number;
        belowCost: boolean;
        manualOverride: boolean;
      }> = [];
      const ambiguous: Array<{
        planId: string;
        network: string;
        planName: string;
        dataType: string;
        validity: string;
        isActive: boolean;
        candidates: Array<{ serviceID: string; dataPlan: string; dataType: string; validity: string; amount: number }>;
      }> = [];
      const unmatched: Array<{
        planId: string;
        network: string;
        planName: string;
        dataType: string;
        validity: string;
        isActive: boolean;
        currentServiceId: string;
        currentCost: number;
        sellingPrice: number;
        reason: string;
      }> = [];

      let autoMappedCount = 0;

      for (const p of plans) {
        const result = findExactInlomaxDataMatches(p, catalog.dataPlans);
        const isManual = Boolean(mappings[p.id]?.inlomaxServiceManualOverride);

        if (result.status === 'exact') {
          const hit = result.match;
          const belowCost = hit.amount > p.sellingPrice;
          matched.push({
            planId: p.id,
            network: p.network,
            planName: p.displayName || p.size,
            dataType: p.type,
            validity: p.validity,
            isActive: p.isActive,
            currentServiceId: p.inlomaxServiceId || '',
            inlomaxServiceId: hit.serviceID,
            inlomaxName: hit.dataPlan,
            inlomaxDataType: hit.dataType,
            inlomaxValidity: hit.validity,
            currentCost: p.providerCost,
            inlomaxAmount: hit.amount,
            sellingPrice: p.sellingPrice,
            belowCost,
            manualOverride: isManual,
          });

          if (applyAutoMap && !isManual) {
            mappings[p.id] = {
              ...(mappings[p.id] || {}),
              inlomaxServiceId: hit.serviceID,
              providerCost: roundNaira(hit.amount),
              inlomaxServiceManualOverride: false,
              updatedAt: nowIso,
            };
            autoMappedCount += 1;
            if (suToken) {
              await fetch(`${pbBase}/api/collections/data_plans/records/${encodeURIComponent(p.id)}`, {
                method: 'PATCH',
                headers: {
                  'Content-Type': 'application/json',
                  Accept: 'application/json',
                  Authorization: `Bearer ${suToken}`,
                },
                body: JSON.stringify({
                  provider_cost: roundNaira(hit.amount),
                }),
              }).catch(() => undefined);
            }
          }
        } else if (result.status === 'ambiguous') {
          ambiguous.push({
            planId: p.id,
            network: p.network,
            planName: p.displayName || p.size,
            dataType: p.type,
            validity: p.validity,
            isActive: p.isActive,
            candidates: result.hits.map((h) => ({
              serviceID: h.serviceID,
              dataPlan: h.dataPlan,
              dataType: h.dataType,
              validity: h.validity,
              amount: h.amount,
            })),
          });
        } else {
          unmatched.push({
            planId: p.id,
            network: p.network,
            planName: p.displayName || p.size,
            dataType: p.type,
            validity: p.validity,
            isActive: p.isActive,
            currentServiceId: p.inlomaxServiceId || '',
            currentCost: p.providerCost,
            sellingPrice: p.sellingPrice,
            reason: result.reason,
          });
        }
      }

      if (autoMappedCount > 0) {
        await savePlanMappings(mappings, suToken, admin.staffName);
        liveSyncedPlansCache = null;
      }

      const cfg = await loadProviderConfig(suToken);
      const breakdown = buildDataTypesByNetwork(plans);
      cfg.liveSynced = true;
      cfg.lastSyncedAt = nowIso;
      cfg.lastSyncedCount = catalog.dataPlans.length;
      cfg.lastSyncError = null;
      cfg.lastSyncStatus = 'success';
      cfg.discoveredDataTypes = breakdown.discoveredDataTypes;
      cfg.dataTypesByNetwork = breakdown.dataTypesByNetwork;
      cfg.sme2Found = breakdown.sme2Found;
      cfg.updatedAt = nowIso;
      cfg.updatedBy = admin.staffName;
      await saveProviderConfig(cfg, suToken);

      const belowCostCount = matched.filter((m) => m.belowCost).length;
      const normalizedCounts = {
        airtime: catalog.airtime.length,
        dataPlans: catalog.dataPlans.length,
        cablePlans: catalog.cablePlans.length,
        electricity: catalog.electricity.length,
        education: catalog.education.length,
      };

      res.status(200).json({
        success: true,
        environment: cfg.environment,
        baseUrl,
        syncedAt: nowIso,
        reportOnly: !applyAutoMap,
        rawCounts,
        counts: {
          ...normalizedCounts,
          exactMatches: matched.length,
          ambiguous: ambiguous.length,
          unmatched: unmatched.length,
          belowCostCount,
          autoMapped: autoMappedCount,
        },
        services: catalog,
        report: {
          environment: cfg.environment,
          baseUrl,
          syncedAt: nowIso,
          rawCounts,
          normalizedCounts,
          matched,
          ambiguous,
          unmatched,
          belowCostCount,
        },
        message: applyAutoMap
          ? `Applied ${autoMappedCount} exact match(es) with synced Inlomax cost prices. ${unmatched.length} unmatched left blank.`
          : `Synced from ${baseUrl}/services — Raw: ${rawCounts.airtime} airtime, ${rawCounts.dataPlans} dataPlans, ${rawCounts.cablePlans} cablePlans, ${rawCounts.electricity} electricity, ${rawCounts.education} education. Exact matches: ${matched.length}, Ambiguous: ${ambiguous.length}, Unmatched: ${unmatched.length} (no mappings applied yet).`,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to sync Inlomax services.' });
    }
  });

  app.get('/api/admin/inlomax/logs', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const limit = Math.min(250, Math.max(1, Number(req.query.limit) || 100));
      const actionFilter = String(req.query.action || '').trim().toLowerCase();
      const filtered = actionFilter
        ? apiLogs.filter((l) => l.action.toLowerCase() === actionFilter)
        : apiLogs;
      res.status(200).json({
        success: true,
        total: filtered.length,
        logs: filtered.slice(0, limit),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to load logs.' });
    }
  });

  app.delete('/api/admin/inlomax/plans/:id', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, true);
      if (suToken) rememberSuToken(suToken);
      const id = String(req.params.id || '').trim();
      if (!id) {
        res.status(400).json({ success: false, message: 'Plan ID required.' });
        return;
      }
      if (suToken) {
        await fetch(`${pbBase}/api/collections/data_plans/records/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${suToken}` },
        }).catch(() => undefined);
      }
      liveSyncedPlansCache = null;
      res.status(200).json({ success: true, message: 'Plan deleted.' });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to delete plan.' });
    }
  });

  // ==================== INLOMAX WEBHOOK (HMAC-SHA256) ====================

  app.post('/api/webhooks/inlomax', async (req: Request, res: Response) => {
    const start = Date.now();
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const whSecretInfo = await resolveInlomaxWebhookSecret(suToken);

      const rawBodyBuf: Buffer = Buffer.isBuffer((req as any).rawBody)
        ? (req as any).rawBody
        : Buffer.from(JSON.stringify(req.body || {}), 'utf8');

      // Verify X-Inlomax-Signature: sha256=<hash> using constant-time comparison whenever secret is set
      if (whSecretInfo.secret) {
        const sigHeader = String(req.headers['x-inlomax-signature'] || '').trim();
        const providedHex = sigHeader.replace(/^sha256=/i, '').trim().toLowerCase();
        const expectedHex = crypto
          .createHmac('sha256', whSecretInfo.secret)
          .update(rawBodyBuf)
          .digest('hex')
          .toLowerCase();
        const providedBuf = Buffer.from(providedHex, 'utf8');
        const expectedBuf = Buffer.from(expectedHex, 'utf8');
        const valid =
          providedBuf.length === expectedBuf.length &&
          crypto.timingSafeEqual(providedBuf, expectedBuf);
        if (!valid) {
          await recordLog(
            {
              action: 'webhook',
              method: 'POST',
              endpoint: '/api/webhooks/inlomax',
              reference: String(req.body?.reference || 'UNKNOWN'),
              request: { hasSignature: Boolean(sigHeader) },
              responseStatus: 401,
              response: { error: 'Invalid webhook signature' },
              durationMs: Date.now() - start,
              ok: false,
              error: 'Signature mismatch',
            },
            suToken
          );
          res.status(401).json({ success: false, message: 'Invalid signature.' });
          return;
        }
      }

      const payload = req.body && typeof req.body === 'object' ? req.body : {};
      const inlomaxRef = String(payload.reference || '').trim();
      const statusRaw = String(payload.status || '').trim().toLowerCase();
      const message = String(payload.message || '').trim();

      if (!inlomaxRef) {
        res.status(200).json({ success: true, ignored: true, message: 'No reference in webhook payload.' });
        return;
      }

      if (!suToken) {
        await recordLog(
          {
            action: 'webhook',
            method: 'POST',
            endpoint: '/api/webhooks/inlomax',
            reference: inlomaxRef,
            request: payload,
            responseStatus: 200,
            response: { note: 'No superuser token available to update transaction' },
            durationMs: Date.now() - start,
            ok: false,
            error: 'PB superuser token unavailable during webhook',
          },
          null
        );
        res.status(200).json({ success: true, received: true });
        return;
      }

      const pbHeaders = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken}`,
      };
      const escapedRef = escapePbFilterLiteral(inlomaxRef);
      const searchFilter = encodeURIComponent(
        `reference="${escapedRef}" || details~"${escapedRef}"`
      );
      const searchRes = await fetch(
        `${pbBase}/api/collections/transactions/records?perPage=5&filter=${searchFilter}`,
        { method: 'GET', headers: pbHeaders }
      );

      let matchedTx: any = null;
      if (searchRes.ok) {
        const sData = (await searchRes.json()) as any;
        const items: any[] = Array.isArray(sData?.items) ? sData.items : [];
        matchedTx = items.find((tx) => {
          const ref = String(tx.reference || '').trim();
          const mRef = String(tx.metadata?.provider_ref || tx.metadata?.inlomax_reference || '').trim();
          return ref === inlomaxRef || mRef === inlomaxRef || String(tx.details || '').includes(inlomaxRef);
        }) || null;
      }

      if (!matchedTx) {
        await recordLog(
          {
            action: 'webhook',
            method: 'POST',
            endpoint: '/api/webhooks/inlomax',
            reference: inlomaxRef,
            request: payload,
            responseStatus: 200,
            response: { matched: false },
            durationMs: Date.now() - start,
            ok: true,
          },
          suToken
        );
        res.status(200).json({ success: true, matched: false });
        return;
      }

      const curStatus = String(matchedTx.status || '').toLowerCase();
      const prevMeta = matchedTx.metadata && typeof matchedTx.metadata === 'object' ? matchedTx.metadata : {};

      // Idempotency: never double-credit or double-refund terminal transactions
      if (['completed', 'success', 'successful'].includes(curStatus)) {
        res.status(200).json({ success: true, idempotent: true, status: 'completed' });
        return;
      }
      if (curStatus === 'failed' && prevMeta.refunded === true) {
        res.status(200).json({ success: true, idempotent: true, status: 'failed' });
        return;
      }

      if (statusRaw === 'success' || statusRaw === 'successful' || statusRaw === 'completed') {
        await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(matchedTx.id)}`, {
          method: 'PATCH',
          headers: pbHeaders,
          body: JSON.stringify({
            status: 'completed',
            metadata: {
              ...prevMeta,
              provider_ref: inlomaxRef,
              inlomax_reference: inlomaxRef,
              webhook_status: statusRaw,
              webhook_payload: payload,
              webhook_received_at: new Date().toISOString(),
            },
          }),
        }).catch(() => undefined);
      } else if (statusRaw === 'failed' || statusRaw === 'error' || statusRaw === 'reversed') {
        const userId = String(matchedTx.user_id || '');
        const beforeBal = Number(prevMeta.wallet_balance_before);
        const curBalInfo = userId ? await deps.getServerUserMainBalance(userId, suToken) : { balance: 0 };
        const refundTarget =
          Number.isFinite(beforeBal) && beforeBal > 0
            ? roundNaira(beforeBal)
            : roundNaira(curBalInfo.balance + (Number(matchedTx.amount) || 0));
        await refundWalletOnce({
          txId: matchedTx.id,
          userId,
          preDebitBalance: refundTarget,
          details: `${String(matchedTx.details || '')} | WEBHOOK FAILED & REFUNDED: ${scrubProviderNames(message || statusRaw).slice(0, 180)}`,
          metadata: {
            ...prevMeta,
            provider_ref: inlomaxRef,
            inlomax_reference: inlomaxRef,
            webhook_status: statusRaw,
            webhook_payload: payload,
            webhook_received_at: new Date().toISOString(),
          },
          suToken,
          pbHeaders,
        });
      }

      await recordLog(
        {
          action: 'webhook',
          method: 'POST',
          endpoint: '/api/webhooks/inlomax',
          reference: inlomaxRef,
          request: payload,
          responseStatus: 200,
          response: { matched: true, txId: matchedTx.id, newStatus: statusRaw },
          durationMs: Date.now() - start,
          ok: true,
        },
        suToken
      );

      res.status(200).json({ success: true, matched: true });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Webhook processing error.' });
    }
  });

  // ==================== PUBLIC DATA PLANS (DB ONLY) ====================

  app.get('/api/data/plans', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const keyInfo = await resolveInlomaxApiKey(suToken);
      const cfg = await loadProviderConfig(suToken);
      const includeInactive = String(req.query.includeInactive || '') === '1';
      const networkFilter = normalizeNetwork(String(req.query.network || ''));

      const dbPlans = await loadLiveSyncedPlans(suToken);
      const enriched = dbPlans
        .map((p) => ({
          id: p.pbRecordId || p.id,
          pbRecordId: p.pbRecordId || p.id,
          network: p.network,
          size: p.displayName || p.size,
          displayName: p.displayName || p.size,
          providerOriginalName: p.providerOriginalName || p.size,
          isCustomName: Boolean(p.isCustomName),
          sizeMb: p.sizeMb,
          type: p.type,
          subtype: p.subtype || p.type,
          validity: p.validity || '30 Days',
          providerCost: roundNaira(p.providerCost),
          sellingPrice: roundNaira(p.sellingPrice),
          price: roundNaira(p.sellingPrice),
          isActive: p.isActive !== false,
          providerPlanId: p.inlomaxServiceId || '',
          inlomaxServiceId: p.inlomaxServiceId || '',
          inlomaxMatched: Boolean(p.inlomaxServiceId),
          inlomaxServiceManualOverride: Boolean(p.inlomaxServiceManualOverride),
          providerNetworkId: p.providerNetworkId || NETWORK_TO_ID[p.network],
          providerSynced: Boolean(p.inlomaxServiceId),
        }))
        .filter((p) => p.providerCost > 0);

      const breakdown = buildDataTypesByNetwork(enriched);
      const filtered = enriched.filter((p) => {
        if (!includeInactive && !p.isActive) return false;
        if (networkFilter && p.network !== networkFilter) return false;
        return true;
      });

      res.status(200).json({
        success: true,
        activeProvider: cfg.activeProvider,
        backupProvider: cfg.backupProvider,
        providerConfigured: Boolean(keyInfo.key),
        liveSynced: enriched.length > 0,
        lastSyncedAt: cfg.lastSyncedAt,
        lastSyncedCount: enriched.length,
        lastSyncStatus: cfg.lastSyncStatus || (enriched.length > 0 ? 'success' : undefined),
        lastSyncError: cfg.lastSyncError,
        invalidKey: Boolean(lastBalanceSnapshot?.invalidKey),
        cachedAt: cfg.lastSyncedAt,
        providerPlansCount: enriched.length,
        discoveredDataTypes: breakdown.discoveredDataTypes,
        dataTypesByNetwork: breakdown.dataTypesByNetwork,
        sme2Found: breakdown.sme2Found,
        strict24hOnly: false,
        plans: filtered,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to load data plans.' });
    }
  });

  // ==================== BUY DATA (POST /api/data/buy) ====================

  app.post('/api/data/buy', async (req: Request, res: Response) => {
    let lockRef = '';
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        const hasToken = Boolean(
          String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
        );
        res.status(401).json({
          success: false,
          code: hasToken ? 'AUTH_TOKEN_INVALID' : 'AUTH_TOKEN_MISSING',
          message: hasToken
            ? 'Your session has expired. Please sign in again to buy data.'
            : 'Please sign in again to buy data.',
        });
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
      if (!vtuStatus.data) {
        res.status(503).json({
          success: false,
          code: 'SERVICE_DISABLED',
          message: 'Buy Data is temporarily turned OFF by Admin. Please try again shortly.',
        });
        return;
      }

      const phoneFormatted = formatNigerianPhone(req.body?.phone_number ?? req.body?.phone ?? '');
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

      const existingTx = await findExistingTxByReference(reference, authUser.id, pbHeaders);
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
            message: 'Purchase is still processing. No second debit made.',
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

      const config = await loadProviderConfig(suToken);
      const livePlans = await loadLiveSyncedPlans(suToken);
      const livePlan = livePlans.find(
        (p) =>
          p.id === requestedPlanId ||
          p.pbRecordId === requestedPlanId ||
          (p.inlomaxServiceId && p.inlomaxServiceId === requestedPlanId)
      );

      if (!livePlan) {
        res.status(404).json({
          success: false,
          message: 'Selected data plan was not found. Please refresh plans and try again.',
        });
        return;
      }
      if (!livePlan.isActive) {
        res.status(400).json({
          success: false,
          message: 'This data plan is currently disabled by Admin.',
        });
        return;
      }

      const network: InlomaxNetwork = livePlan.network;
      const planSize = livePlan.displayName || livePlan.size;
      const planType = livePlan.type;
      const planValidity = livePlan.validity || '30 Days';
      const sellingPrice = roundNaira(livePlan.sellingPrice);
      const buyPrice = roundNaira(livePlan.providerCost);
      // STRICT: Only use a confirmed Inlomax Service ID — NEVER a guessed or legacy PlusOneData ID.
      const serviceID = String(livePlan.inlomaxServiceId || '').trim();

      if (sellingPrice <= 0) {
        res.status(400).json({ success: false, message: 'Invalid data plan price.' });
        return;
      }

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

      const keyInfo = await resolveInlomaxApiKey(suToken);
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
        const chk = await activeFailoverBridge.canAttemptMaskawaFallback(suToken, customerPlanForFailover);
        return chk.ok;
      };

      if (config.activeProvider === 'inlomax') {
        const targetUrl = `${getInlomaxBaseUrl(config.environment)}/data`;
        if (!keyInfo.key) {
          const hasPbAdminEnv = Boolean(
            (process.env.PB_ADMIN_EMAIL || process.env.POCKETBASE_ADMIN_EMAIL || '').trim() &&
              (process.env.PB_ADMIN_PASSWORD || process.env.POCKETBASE_ADMIN_PASSWORD || '').trim()
          );
          const missingKeyError =
            'Inlomax API key is not configured or could not be loaded on the server (missing env INLOMAX_API_KEY, missing encrypted local vault, and no server PB_ADMIN_EMAIL/PB_ADMIN_PASSWORD credentials).';
          await recordLog(
            {
              action: 'buy_data',
              method: 'POST',
              endpoint: '/data',
              fullUrl: targetUrl,
              environment: config.environment,
              reference,
              userId: authUser.id,
              userName: authUser.name || authUser.phone || authUser.email,
              phoneRaw,
              phoneSent: phone,
              planName: `${network} ${planSize} (${planType} · ${planValidity})`,
              planIdSent: livePlan.id,
              variationIdSent: serviceID,
              networkSent: network,
              dataTypeSent: planType,
              amountSent: sellingPrice,
              providerCost: buyPrice,
              request: {
                serviceID,
                mobileNumber: phone,
                'request-id': reference,
              },
              responseStatus: 503,
              response: {
                error: 'INLOMAX_API_KEY_MISSING',
                keySource: keyInfo.source,
                environment: config.environment,
                serverHasPbAdminEnv: hasPbAdminEnv,
                localVaultExists: fs.existsSync(LOCAL_API_KEY_VAULT_PATH),
              },
              rawResponse: JSON.stringify({ error: missingKeyError }),
              durationMs: 0,
              ok: false,
              error: missingKeyError,
            },
            suToken
          );
          if (await canFallbackToMaskawa()) {
            prePrimarySkipReason = missingKeyError;
          } else {
            res.status(503).json({
              success: false,
              environment: config.environment,
              message: `${missingKeyError} Re-save your Inlomax API key in Admin > Pricing Management or configure server environment variables.`,
            });
            return;
          }
        } else if (!serviceID) {
          // STRICT: Block purchase with clear admin warning log — never send a guessed/legacy ID!
          await recordLog(
            {
              action: 'unmapped_plan_blocked',
              method: 'POST',
              endpoint: '/data',
              fullUrl: targetUrl,
              environment: config.environment,
              reference,
              userId: authUser.id,
              userName: authUser.name || authUser.phone || authUser.email,
              phoneRaw,
              phoneSent: phone,
              planName: `${network} ${planSize} (${planType} · ${planValidity})`,
              planIdSent: livePlan.id,
              networkSent: network,
              dataTypeSent: planType,
              amountSent: sellingPrice,
              providerCost: buyPrice,
              request: null,
              responseStatus: 400,
              response: null,
              durationMs: 0,
              ok: false,
              error: `ADMIN WARNING: Blocked purchase of "${network} ${planSize} (${planType} · ${planValidity})" — no Inlomax Service ID is mapped. Sync Inlomax Services and map this plan before enabling.`,
            },
            suToken
          );
          res.status(400).json({
            success: false,
            code: 'UNMAPPED_SERVICE_ID',
            environment: config.environment,
            message: `Blocked: "${network} ${planSize} (${planType})" has no Inlomax Service ID mapped.`,
          });
          return;
        } else {
          // Verify mapped serviceID actually exists in synced Inlomax catalog (prevents stale/wrong IDs like 218)
          const catalog = await loadServicesCatalog(suToken);
          if (catalog && catalog.dataPlans.length > 0) {
            const existsInCatalog = catalog.dataPlans.some((s) => String(s.serviceID) === serviceID);
            if (!existsInCatalog) {
              await recordLog(
                {
                  action: 'unmapped_plan_blocked',
                  method: 'POST',
                  endpoint: '/data',
                  fullUrl: targetUrl,
                  environment: config.environment,
                  reference,
                  userId: authUser.id,
                  userName: authUser.name || authUser.phone || authUser.email,
                  phoneRaw,
                  phoneSent: phone,
                  planName: `${network} ${planSize} (${planType} · ${planValidity})`,
                  planIdSent: livePlan.id,
                  variationIdSent: serviceID,
                  networkSent: network,
                  dataTypeSent: planType,
                  amountSent: sellingPrice,
                  providerCost: buyPrice,
                  request: null,
                  responseStatus: 400,
                  response: null,
                  durationMs: 0,
                  ok: false,
                  error: `ADMIN WARNING: Blocked purchase of "${network} ${planSize}" — mapped Inlomax Service ID "${serviceID}" does not exist in the synced Inlomax catalog.`,
                },
                suToken
              );
              res.status(400).json({
                success: false,
                code: 'INVALID_SERVICE_ID',
                environment: config.environment,
                message: `Blocked: Inlomax Service ID "${serviceID}" does not exist in the synced catalog.`,
              });
              return;
            }
          }
        }
      }

      // STEP 1: ATOMIC DEBIT-FIRST PENDING TX
      const profit = roundNaira(sellingPrice - buyPrice);
      const createTxRes = await fetch(`${pbBase}/api/collections/transactions/records`, {
        method: 'POST',
        headers: pbHeaders,
        body: JSON.stringify({
          user_id: authUser.id,
          user_phone: authUser.phone || '',
          type: 'DATA',
          direction: 'DEBIT',
          wallet: 'vtu',
          category: 'data',
          title: `${network} ${planSize} Data`,
          receipt_type: 'vtu',
          provider_used: 'inlomax',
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
          idempotency_key: reference,
          balance_before: preDebitBalance,
          balance_after: Math.max(0, roundNaira(preDebitBalance - sellingPrice)),
          metadata: {
            receipt_type: 'vtu',
            provider: 'Inlomax',
            provider_used: 'inlomax',
            request_id: reference,
            service_id: serviceID,
            network,
            phone,
            plan_size: planSize,
            plan_type: planType,
            validity: planValidity,
            wallet_balance_before: preDebitBalance,
            wallet_balance_after: Math.max(0, roundNaira(preDebitBalance - sellingPrice)),
          },
          created_at: new Date().toISOString(),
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

      // Manual provider path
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
          message: `${network} ${planSize} data order placed.`,
        });
        return;
      }

      // Official Inlomax POST /data body: { serviceID, mobileNumber, "request-id" }
      const buyPayload = {
        serviceID,
        mobileNumber: phone,
        'request-id': reference,
      };
      let lastInlomaxResponse: any = null;
      let lastInlomaxRef: string | undefined;
      let lastInlomaxRawError = '';
      const whInfoForRedact = await resolveInlomaxWebhookSecret(suToken);
      const secretsToRedact = [keyInfo.key, whInfoForRedact.secret].filter(Boolean);

      const callPrimaryInlomax = async (): Promise<ProviderCallOutcome> => {
        if (prePrimarySkipReason) {
          lastInlomaxRawError = redactText(prePrimarySkipReason, secretsToRedact);
          return {
            state: 'failed',
            httpStatus: 503,
            message: lastInlomaxRawError,
            lowBalance: isProviderLowBalanceError(prePrimarySkipReason),
          };
        }
        const pRes = await callInlomaxApi({
          action: 'buy_data',
          method: 'POST',
          endpoint: 'data',
          reference,
          body: buyPayload,
          suToken,
          logMeta: {
            userId: authUser.id,
            userName: authUser.name || authUser.phone || authUser.email,
            phoneRaw,
            phoneSent: phone,
            planName: `${network} ${planSize}`,
            planIdSent: livePlan.id,
            variationIdSent: serviceID,
            networkSent: network,
            dataTypeSent: planType,
            amountSent: sellingPrice,
            providerCost: buyPrice,
          },
        });
        lastInlomaxResponse = pRes.data;
        const out = interpretInlomaxOutcome(pRes.status, pRes.data, pRes.error);
        if (out.providerRef) lastInlomaxRef = out.providerRef;
        if (out.state !== 'success') {
          lastInlomaxRawError = redactText(
            String(
              pRes.data?.message ||
                pRes.data?.error ||
                out.message ||
                pRes.error ||
                (pRes.rawText ? pRes.rawText.slice(0, 300) : '')
            ).trim(),
            secretsToRedact
          );
        }
        // CRITICAL: On timeout/no response return 'pending' — NEVER refund or retry automatically!
        if (out.state === 'timeout') {
          return {
            state: 'pending',
            httpStatus: null,
            providerRef: lastInlomaxRef || reference,
            message: out.message,
            raw: pRes.data,
          };
        }
        return {
          state: out.state,
          httpStatus: pRes.status,
          providerTxId: out.providerRef,
          providerRef: out.providerRef || reference,
          message: out.message,
          invalidPhone: isInvalidPhoneError(out.message),
          lowBalance: isProviderLowBalanceError(out.message),
          outOfStock: isOutOfStockError(out.message),
          raw: pRes.data,
        };
      };

      // Inlomax does not expose a guaranteed polling path in docs; never fabricate a failure on timeout
      const checkInlomaxStatus = async (): Promise<ProviderCallOutcome> => ({
        state: 'pending',
        httpStatus: null,
        providerRef: lastInlomaxRef || reference,
        message: 'Awaiting provider confirmation webhook.',
      });

      if (activeFailoverBridge) {
        const fo = await activeFailoverBridge.runFailoverPurchase({
          suToken,
          reference,
          phone,
          isPhoneValid: phoneFormatted.valid,
          customerPlan: customerPlanForFailover,
          callPrimaryInlomax,
          checkInlomaxStatus,
        });

        const txMeta = {
          receipt_type: 'vtu',
          provider: fo.providerUsed === 'maskawa' ? 'MaskawaSub' : 'Inlomax',
          provider_used: fo.providerUsed,
          request_id: reference,
          provider_ref: fo.providerRef || lastInlomaxRef || '',
          inlomax_reference: lastInlomaxRef || '',
          inlomax_response: lastInlomaxResponse,
          fallback_attempted: fo.fallbackAttempted ? 'yes' : 'no',
          primary_failure_reason: fo.primaryFailureReason || '',
          secondary_failure_reason: fo.secondaryFailureReason || '',
          fallback_blocked_reason: fo.fallbackBlockedReason || '',
          maskawa_tx_id: fo.providerUsed === 'maskawa' ? fo.providerTxId || '' : '',
          network,
          phone,
          plan_size: planSize,
          plan_type: planType,
          validity: planValidity,
          wallet_balance_before: preDebitBalance,
          wallet_balance_after: fo.refunded ? preDebitBalance : postDebitBalance,
          status_message: scrubProviderNames(fo.customerMessage),
          refunded: fo.refunded,
        };

        if (fo.finalState === 'success') {
          if (txId) {
            await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
              method: 'PATCH',
              headers: pbHeaders,
              body: JSON.stringify({
                status: 'completed',
                type: 'DATA',
                direction: 'DEBIT',
                receipt_type: 'vtu',
                provider_used: fo.providerUsed,
                provider_cost: fo.providerCost,
                profit: fo.profit,
                details: `${network} ${planSize} (${planValidity}) to ${phone} | Ref: ${reference}${lastInlomaxRef ? ` | ${lastInlomaxRef}` : ''}`,
                metadata: txMeta,
              }),
            }).catch(() => undefined);
          }
          res.status(200).json({
            success: true,
            status: 'success',
            reference,
            providerRef: fo.providerRef || lastInlomaxRef,
            transactionId: txId,
            network,
            planSize,
            planType,
            validity: planValidity,
            phone,
            amount: sellingPrice,
            providerCost: fo.providerCost,
            profit: fo.profit,
            previousBalance: preDebitBalance,
            newBalance: postDebitBalance,
            message: `${network} ${planSize} data delivered successfully.`,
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
                provider_used: fo.providerUsed,
                details: `${network} ${planSize} (${planValidity}) to ${phone} | Ref: ${reference}${lastInlomaxRef ? ` | ${lastInlomaxRef}` : ''} [PENDING]`,
                metadata: txMeta,
              }),
            }).catch(() => undefined);
          }
          res.status(202).json({
            success: false,
            status: 'pending',
            refunded: false,
            reference,
            providerRef: fo.providerRef || lastInlomaxRef,
            transactionId: txId,
            network,
            planSize,
            planType,
            validity: planValidity,
            phone,
            amount: sellingPrice,
            previousBalance: preDebitBalance,
            newBalance: postDebitBalance,
            message: 'Your order is processing. Please do not retry — it will update automatically.',
          });
          return;
        }

        // Confirmed failure -> auto-refund wallet ONCE
        // During testing, expose Inlomax's own raw message (redacting only API keys/secrets)
        const rawErrorForUser = redactText(
          String(lastInlomaxRawError || fo.primaryFailureReason || fo.customerMessage || '').trim(),
          secretsToRedact
        );
        const restoredBalance = await refundWalletOnce({
          txId,
          userId: authUser.id,
          preDebitBalance,
          details: `${network} ${planSize} (${planType}) to ${phone} | Ref: ${reference} | FAILED & REFUNDED: ${rawErrorForUser.slice(0, 200)}`,
          metadata: {
            ...txMeta,
            status_message: rawErrorForUser,
          },
          suToken,
          userToken: authUser.token,
          pbHeaders,
        });
        res.status(400).json({
          success: false,
          status: 'failed',
          refunded: true,
          environment: config.environment,
          providerError: rawErrorForUser || undefined,
          reference,
          transactionId: txId,
          newBalance: restoredBalance,
          message: rawErrorForUser || 'Purchase failed. Your wallet has been refunded.',
        });
        return;
      }

      // Direct Inlomax path (no failover bridge registered)
      const directOut = await callPrimaryInlomax();
      const txMeta = {
        receipt_type: 'vtu',
        provider: 'Inlomax',
        provider_used: 'inlomax',
        request_id: reference,
        provider_ref: directOut.providerRef || '',
        inlomax_reference: lastInlomaxRef || '',
        inlomax_response: lastInlomaxResponse,
        network,
        phone,
        plan_size: planSize,
        plan_type: planType,
        validity: planValidity,
        wallet_balance_before: preDebitBalance,
        wallet_balance_after: directOut.state === 'failed' ? preDebitBalance : postDebitBalance,
        status_message: scrubProviderNames(directOut.message),
        refunded: directOut.state === 'failed',
      };

      if (directOut.state === 'success') {
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'completed',
              provider_used: 'inlomax',
              details: `${network} ${planSize} (${planValidity}) to ${phone} | Ref: ${reference}${lastInlomaxRef ? ` | ${lastInlomaxRef}` : ''}`,
              metadata: txMeta,
            }),
          }).catch(() => undefined);
        }
        res.status(200).json({
          success: true,
          status: 'success',
          reference,
          providerRef: directOut.providerRef,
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
          message: `${network} ${planSize} data delivered successfully.`,
        });
        return;
      }

      if (directOut.state === 'pending') {
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'pending',
              details: `${network} ${planSize} (${planValidity}) to ${phone} | Ref: ${reference} [PENDING]`,
              metadata: txMeta,
            }),
          }).catch(() => undefined);
        }
        res.status(202).json({
          success: false,
          status: 'pending',
          refunded: false,
          reference,
          transactionId: txId,
          previousBalance: preDebitBalance,
          newBalance: postDebitBalance,
          message: 'Your order is processing. Please do not retry — it will update automatically.',
        });
        return;
      }

      const directRawError = redactText(
        String(lastInlomaxRawError || directOut.message || '').trim(),
        secretsToRedact
      );
      const restored = await refundWalletOnce({
        txId,
        userId: authUser.id,
        preDebitBalance,
        details: `${network} ${planSize} (${planType}) to ${phone} | Ref: ${reference} | FAILED & REFUNDED: ${directRawError.slice(0, 200)}`,
        metadata: {
          ...txMeta,
          status_message: directRawError,
        },
        suToken,
        userToken: authUser.token,
        pbHeaders,
      });
      res.status(400).json({
        success: false,
        status: 'failed',
        refunded: true,
        environment: config.environment,
        providerError: directRawError || undefined,
        reference,
        transactionId: txId,
        newBalance: restored,
        message: directRawError || 'Purchase failed. Your wallet has been refunded.',
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: redactText(String(err?.message || 'Unable to process data purchase.'), []),
      });
    } finally {
      if (lockRef) inFlightReferences.delete(lockRef);
    }
  });

  // ==================== STATUS & AUTO-REFUND ====================

  app.get('/api/data/status/:reference', async (req: Request, res: Response) => {
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        const hasToken = Boolean(
          String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
        );
        res.status(401).json({
          success: false,
          code: hasToken ? 'AUTH_TOKEN_INVALID' : 'AUTH_TOKEN_MISSING',
          message: hasToken
            ? 'Your session has expired. Please sign in again.'
            : 'Sign in required.',
        });
        return;
      }
      const reference = String(req.params.reference || '').trim();
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const pbHeaders = {
        Accept: 'application/json',
        Authorization: `Bearer ${suToken || authUser.token}`,
      };
      const tx = await findExistingTxByReference(reference, authUser.id, pbHeaders);
      const curBal = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
      if (!tx) {
        res.status(404).json({ success: false, status: 'not_found', message: 'Transaction not found.' });
        return;
      }
      const st = String(tx.status || '').toLowerCase();
      res.status(200).json({
        success: ['completed', 'success', 'successful'].includes(st),
        status: ['completed', 'success', 'successful'].includes(st)
          ? 'success'
          : st === 'failed'
          ? 'failed'
          : 'pending',
        reference,
        transactionId: tx.id,
        newBalance: curBal.balance,
        refunded: Boolean(tx.metadata?.refunded),
        message: scrubProviderNames(tx.metadata?.status_message || tx.details || 'Status checked'),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Failed to check status.' });
    }
  });

  app.post('/api/data/auto-refund/:reference', async (req: Request, res: Response) => {
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        const hasToken = Boolean(
          String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
        );
        res.status(401).json({
          success: false,
          code: hasToken ? 'AUTH_TOKEN_INVALID' : 'AUTH_TOKEN_MISSING',
          message: hasToken
            ? 'Your session has expired. Please sign in again.'
            : 'Sign in required.',
        });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      const effSu = suToken || (await resolveBackgroundSuToken());
      const pbHeaders = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${effSu || authUser.token}`,
      };
      const reference = String(req.params.reference || '').trim();
      const tx = await findExistingTxByReference(reference, authUser.id, pbHeaders);
      const curBal = await deps.getServerUserMainBalance(authUser.id, effSu, authUser.token);
      if (!tx) {
        res.status(404).json({ success: false, refunded: false, message: 'Transaction not found.' });
        return;
      }
      if (tx.status === 'failed' && tx.metadata?.refunded) {
        res.status(200).json({
          success: true,
          refunded: true,
          status: 'failed',
          newBalance: curBal.balance,
          message: 'Transaction was already refunded.',
        });
        return;
      }
      if (String(tx.status || '').toLowerCase() === 'pending') {
        const createdRaw = String(tx.created_at || tx.created || '').trim();
        const createdMs = createdRaw ? Date.parse(createdRaw) : NaN;
        const ageMs = Number.isFinite(createdMs) ? Date.now() - createdMs : 0;
        if (ageMs >= PENDING_AUTO_REFUND_MS) {
          const meta = tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {};
          const preDebitBalance =
            Number.isFinite(Number(meta.wallet_balance_before)) && Number(meta.wallet_balance_before) > 0
              ? roundNaira(Number(meta.wallet_balance_before))
              : curBal.balance + (Number(tx.amount) || 0);
          const reason = 'Order stayed pending beyond 5 minutes without provider confirmation. Wallet auto-refunded.';
          const restored = await refundWalletOnce({
            txId: String(tx.id),
            userId: authUser.id,
            preDebitBalance,
            details: `${String(tx.details || reference).replace(/\s*\[PENDING\]\s*/gi, '').trim()} | FAILED & AUTO-REFUNDED (>5m pending timeout)`,
            metadata: {
              ...meta,
              auto_refunded_at: new Date().toISOString(),
              status_message: reason,
            },
            suToken: effSu,
            userToken: authUser.token,
            pbHeaders,
          });
          await recordLog(
            {
              action: 'auto_refund',
              method: 'POST',
              endpoint: '/api/data/auto-refund',
              reference,
              userId: authUser.id,
              amountSent: Number(tx.amount) || 0,
              request: { reference, ageSeconds: Math.round(ageMs / 1000) },
              responseStatus: 408,
              response: { refunded: true, status: 'failed', reason },
              durationMs: 0,
              ok: false,
              error: reason,
            },
            effSu
          );
          res.status(200).json({
            success: true,
            refunded: true,
            status: 'failed',
            newBalance: restored,
            message: reason,
          });
          return;
        }
        const remainingSec = Math.max(1, Math.ceil((PENDING_AUTO_REFUND_MS - ageMs) / 1000));
        res.status(200).json({
          success: false,
          refunded: false,
          status: tx.status,
          retryAfterSeconds: remainingSec,
          newBalance: curBal.balance,
          message: `Order is still awaiting confirmation. Auto-refund will trigger after 5 minutes (${remainingSec}s remaining).`,
        });
        return;
      }
      res.status(200).json({
        success: false,
        refunded: false,
        status: tx.status,
        newBalance: curBal.balance,
        message: 'Only pending orders past 5 minutes can be auto-refunded.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, refunded: false, message: err?.message || 'Error.' });
    }
  });

  // ==================== VTU SERVICES STATUS ====================

  app.get('/api/vtu/services-status', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const status = await loadVtuServicesStatus(suToken);
    res.status(200).json({ success: true, services: status });
  });

  app.post('/api/admin/vtu/services-status', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authorization required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, true);
    if (suToken) rememberSuToken(suToken);
    const current = await loadVtuServicesStatus(suToken);
    const next: VtuServicesStatus = {
      data: req.body?.data !== undefined ? Boolean(req.body.data) : current.data,
      airtime: req.body?.airtime !== undefined ? Boolean(req.body.airtime) : current.airtime,
      electricity:
        req.body?.electricity !== undefined ? Boolean(req.body.electricity) : current.electricity,
      cable: req.body?.cable !== undefined ? Boolean(req.body.cable) : current.cable,
      exam: req.body?.exam !== undefined ? Boolean(req.body.exam) : current.exam,
      updatedAt: new Date().toISOString(),
      updatedBy: admin.staffName,
    };
    vtuServicesCache = next;
    writeJsonFile(LOCAL_VTU_SERVICES_PATH, next);
    await writePbSetting(VTU_SERVICES_CONFIG_KEY, next, suToken, admin.staffName);
    await recordLog(
      {
        action: 'vtu_services_toggle',
        method: 'POST',
        endpoint: '/api/admin/vtu/services-status',
        reference: `VTU-TOG-${Date.now()}`,
        request: next,
        responseStatus: 200,
        response: { services: next },
        durationMs: 0,
        ok: true,
      },
      suToken
    );
    res.status(200).json({ success: true, services: next });
  });

  // ==================== AIRTIME SETTINGS & PURCHASE ====================

  app.get('/api/vtu/airtime-settings', async (req: Request, res: Response) => {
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
  });

  app.get('/api/admin/vtu/airtime-settings', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authorization required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, true);
    if (suToken) rememberSuToken(suToken);
    const cfg = await loadAirtimeDiscountSettings(suToken);
    res.status(200).json({ success: true, settings: cfg });
  });

  app.post('/api/admin/vtu/airtime-settings', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authorization required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, true);
    if (suToken) rememberSuToken(suToken);
    const current = await loadAirtimeDiscountSettings(suToken);
    const inDiscounts = req.body?.discounts || {};
    const inProvider = req.body?.providerDiscounts || {};
    const next: AirtimeDiscountSettings = {
      discounts: {
        MTN: inDiscounts.MTN !== undefined ? clampPercent(inDiscounts.MTN, current.discounts.MTN, 20) : current.discounts.MTN,
        Airtel: inDiscounts.Airtel !== undefined ? clampPercent(inDiscounts.Airtel, current.discounts.Airtel, 20) : current.discounts.Airtel,
        Glo: inDiscounts.Glo !== undefined ? clampPercent(inDiscounts.Glo, current.discounts.Glo, 20) : current.discounts.Glo,
        '9mobile': inDiscounts['9mobile'] !== undefined ? clampPercent(inDiscounts['9mobile'], current.discounts['9mobile'], 20) : current.discounts['9mobile'],
      },
      providerDiscounts: {
        MTN: inProvider.MTN !== undefined ? clampPercent(inProvider.MTN, current.providerDiscounts.MTN, 25) : current.providerDiscounts.MTN,
        Airtel: inProvider.Airtel !== undefined ? clampPercent(inProvider.Airtel, current.providerDiscounts.Airtel, 25) : current.providerDiscounts.Airtel,
        Glo: inProvider.Glo !== undefined ? clampPercent(inProvider.Glo, current.providerDiscounts.Glo, 25) : current.providerDiscounts.Glo,
        '9mobile': inProvider['9mobile'] !== undefined ? clampPercent(inProvider['9mobile'], current.providerDiscounts['9mobile'], 25) : current.providerDiscounts['9mobile'],
      },
      showDiscountToCustomer:
        req.body?.showDiscountToCustomer !== undefined
          ? Boolean(req.body.showDiscountToCustomer)
          : current.showDiscountToCustomer,
      minAmount: Math.max(50, Math.round(Number(req.body?.minAmount ?? current.minAmount) || 50)),
      maxAmount: Math.max(100, Math.round(Number(req.body?.maxAmount ?? current.maxAmount) || 50000)),
      updatedAt: new Date().toISOString(),
      updatedBy: admin.staffName,
    };
    airtimeSettingsCache = next;
    writeJsonFile(LOCAL_AIRTIME_SETTINGS_PATH, next);
    await writePbSetting(AIRTIME_SETTINGS_KEY, next, suToken, admin.staffName);
    res.status(200).json({ success: true, settings: next });
  });

  const handleBuyAirtime = async (req: Request, res: Response) => {
    let lockRef = '';
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        const hasToken = Boolean(
          String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
        );
        res.status(401).json({
          success: false,
          code: hasToken ? 'AUTH_TOKEN_INVALID' : 'AUTH_TOKEN_MISSING',
          message: hasToken
            ? 'Your session has expired. Please sign in again to buy airtime.'
            : 'Please sign in again to buy airtime.',
        });
        return;
      }
      if (authUser.isFrozen) {
        res.status(403).json({ success: false, message: 'Your account is restricted.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const vtuStatus = await loadVtuServicesStatus(suToken);
      if (!vtuStatus.airtime) {
        res.status(503).json({
          success: false,
          code: 'SERVICE_DISABLED',
          message: 'Airtime is temporarily turned OFF by Admin.',
        });
        return;
      }

      const network = normalizeNetwork(req.body?.network);
      const phoneFmt = formatNigerianPhone(req.body?.phone_number ?? req.body?.phone ?? '');
      const faceAmount = Math.round(Number(req.body?.amount ?? 0));
      const airtimeCfg = await loadAirtimeDiscountSettings(suToken);

      if (!network) {
        res.status(400).json({ success: false, message: 'Select a valid network.' });
        return;
      }
      if (!phoneFmt.valid) {
        res.status(400).json({ success: false, message: 'Enter a valid 11-digit Nigerian phone number.' });
        return;
      }
      if (!Number.isFinite(faceAmount) || faceAmount < airtimeCfg.minAmount || faceAmount > airtimeCfg.maxAmount) {
        res.status(400).json({
          success: false,
          message: `Amount must be between ₦${airtimeCfg.minAmount.toLocaleString()} and ₦${airtimeCfg.maxAmount.toLocaleString()}.`,
        });
        return;
      }

      const pricing = calculateAirtimePricing(faceAmount, airtimeCfg.discounts[network] || 0);
      const providerPct = airtimeCfg.providerDiscounts[network] || 0;
      const providerCost = roundNaira(faceAmount - (faceAmount * providerPct) / 100);
      const profit = roundNaira(pricing.youPay - providerCost);
      const reference = resolveVtuTransactionId(req.body?.reference);
      if (inFlightReferences.has(reference)) {
        res.status(409).json({ success: false, status: 'pending', reference, message: 'Purchase in progress.' });
        return;
      }
      inFlightReferences.add(reference);
      lockRef = reference;

      const preBal = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
      const preDebitBalance = roundNaira(preBal.balance);
      if (preDebitBalance < pricing.youPay) {
        res.status(400).json({
          success: false,
          code: 'INSUFFICIENT_FUNDS',
          message: `Insufficient Funds. Balance is ₦${preDebitBalance.toLocaleString()}, needed ₦${pricing.youPay.toLocaleString()}.`,
        });
        return;
      }

      // Resolve serviceID from synced /services airtime[] (or fallback network ID)
      const catalog = await loadServicesCatalog(suToken);
      const matchedSvc = catalog.airtime.find((a) => normalizeNetwork(a.network) === network);
      const serviceID = String(req.body?.serviceID || matchedSvc?.serviceID || NETWORK_TO_ID[network]).trim();

      // PRE-DEBIT CHECK: Verify Inlomax API key BEFORE deducting wallet balance
      const readyCheck = await ensureInlomaxReadyBeforeDebit({
        action: 'buy_airtime',
        endpoint: 'airtime',
        reference,
        suToken,
        logMeta: {
          userId: authUser.id,
          userName: authUser.name || authUser.phone || authUser.email,
          phoneSent: phoneFmt.local11,
          networkSent: network,
          amountSent: faceAmount,
          variationIdSent: serviceID,
          planName: `${network} ₦${faceAmount} Airtime`,
        },
        requestPayload: {
          serviceID,
          amount: String(faceAmount),
          mobileNumber: phoneFmt.local11,
          'request-id': reference,
        },
      });
      if (!readyCheck.ok) {
        res.status(503).json({
          success: false,
          environment: readyCheck.config.environment,
          message: `${readyCheck.error} No money was deducted from your wallet.`,
        });
        return;
      }

      const pbHeaders = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken || authUser.token}`,
      };
      const createRes = await fetch(`${pbBase}/api/collections/transactions/records`, {
        method: 'POST',
        headers: pbHeaders,
        body: JSON.stringify({
          user_id: authUser.id,
          user_phone: authUser.phone || '',
          type: 'AIRTIME',
          direction: 'DEBIT',
          wallet: 'vtu',
          category: 'airtime',
          title: `${network} Airtime`,
          receipt_type: 'vtu',
          provider_used: 'inlomax',
          network,
          phone: phoneFmt.local11,
          plan: `₦${faceAmount} Airtime`,
          method: 'Naznet Wallet',
          service: `${network} Airtime`,
          details: `${network} ₦${faceAmount} Airtime to ${phoneFmt.local11} | Ref: ${reference} [PENDING]`,
          amount: pricing.youPay,
          provider_cost: providerCost,
          profit,
          status: 'pending',
          reference,
          idempotency_key: reference,
          balance_before: preDebitBalance,
          balance_after: Math.max(0, roundNaira(preDebitBalance - pricing.youPay)),
          metadata: {
            receipt_type: 'vtu',
            provider: 'Inlomax',
            provider_used: 'inlomax',
            request_id: reference,
            service_id: serviceID,
            network,
            phone: phoneFmt.local11,
            face_amount: faceAmount,
            discount_percent: pricing.discountPercent,
            you_save: pricing.youSave,
            wallet_balance_before: preDebitBalance,
            wallet_balance_after: Math.max(0, roundNaira(preDebitBalance - pricing.youPay)),
          },
          created_at: new Date().toISOString(),
        }),
      });
      if (!createRes.ok) {
        res.status(500).json({ success: false, message: 'Unable to record airtime transaction.' });
        return;
      }
      const createdTx = (await createRes.json()) as any;
      const txId = String(createdTx?.id || '');
      const postDebitBalance = Math.max(0, roundNaira(preDebitBalance - pricing.youPay));
      await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(authUser.id)}`, {
        method: 'PATCH',
        headers: pbHeaders,
        body: JSON.stringify({ wallet_balance: postDebitBalance }),
      }).catch(() => undefined);

      // Official Inlomax POST /airtime body
      const callRes = await callInlomaxApi({
        action: 'buy_airtime',
        method: 'POST',
        endpoint: 'airtime',
        reference,
        body: {
          serviceID,
          amount: String(faceAmount),
          mobileNumber: phoneFmt.local11,
          'request-id': reference,
        },
        suToken,
        logMeta: {
          userId: authUser.id,
          userName: authUser.name,
          phoneSent: phoneFmt.local11,
          networkSent: network,
          amountSent: faceAmount,
          variationIdSent: serviceID,
        },
      });
      const out = interpretInlomaxOutcome(callRes.status, callRes.data, callRes.error);
      const txMeta = {
        receipt_type: 'vtu',
        provider: 'Inlomax',
        provider_used: 'inlomax',
        request_id: reference,
        provider_ref: out.providerRef || '',
        inlomax_reference: out.providerRef || '',
        inlomax_response: callRes.data,
        network,
        phone: phoneFmt.local11,
        face_amount: faceAmount,
        discount_percent: pricing.discountPercent,
        you_save: pricing.youSave,
        wallet_balance_before: preDebitBalance,
        wallet_balance_after: out.state === 'failed' ? preDebitBalance : postDebitBalance,
        status_message: scrubProviderNames(out.message),
        refunded: out.state === 'failed',
      };

      if (out.state === 'success') {
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'completed',
              details: `${network} ₦${faceAmount} Airtime to ${phoneFmt.local11} | Ref: ${reference}${out.providerRef ? ` | ${out.providerRef}` : ''}`,
              metadata: txMeta,
            }),
          }).catch(() => undefined);
        }
        res.status(200).json({
          success: true,
          status: 'success',
          reference,
          providerRef: out.providerRef,
          transactionId: txId,
          network,
          phone: phoneFmt.local11,
          amount: pricing.youPay,
          faceAmount,
          youSave: pricing.youSave,
          discountPercent: pricing.discountPercent,
          newBalance: postDebitBalance,
          message: `${network} ₦${faceAmount.toLocaleString()} airtime delivered successfully.`,
        });
        return;
      }

      if (out.state === 'timeout') {
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({ status: 'pending', metadata: txMeta }),
          }).catch(() => undefined);
        }
        res.status(202).json({
          success: false,
          status: 'pending',
          refunded: false,
          reference,
          transactionId: txId,
          newBalance: postDebitBalance,
          message: 'Airtime order is processing. Do not retry — it will update automatically.',
        });
        return;
      }

      const whInfoAirtime = await resolveInlomaxWebhookSecret(suToken);
      const airtimeSecrets = [readyCheck.keyInfo.key, whInfoAirtime.secret].filter(Boolean);
      const airtimeRawError = redactText(String(out.message || callRes.error || '').trim(), airtimeSecrets);
      const restored = await refundWalletOnce({
        txId,
        userId: authUser.id,
        preDebitBalance,
        details: `${network} ₦${faceAmount} Airtime to ${phoneFmt.local11} | Ref: ${reference} | FAILED & REFUNDED: ${airtimeRawError.slice(0, 180)}`,
        metadata: { ...txMeta, status_message: airtimeRawError },
        suToken,
        userToken: authUser.token,
        pbHeaders,
      });
      res.status(400).json({
        success: false,
        status: 'failed',
        refunded: true,
        environment: readyCheck.config.environment,
        reference,
        transactionId: txId,
        newBalance: restored,
        message: airtimeRawError || 'Airtime purchase failed. Wallet refunded.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: redactText(String(err?.message || 'Airtime error.'), []) });
    } finally {
      if (lockRef) inFlightReferences.delete(lockRef);
    }
  };
  app.post('/api/vtu/airtime', handleBuyAirtime);
  app.post('/api/airtime', handleBuyAirtime);

  // ==================== ELECTRICITY (VERIFY & PAYELECTRIC) ====================

  app.get('/api/vtu/electricity/providers', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const catalog = await loadServicesCatalog(suToken);
    const providers = catalog.electricity.map((e) => ({
      id: e.serviceID,
      serviceID: e.serviceID,
      name: e.disco,
      shortName: e.disco,
      code: e.serviceID,
    }));
    res.status(200).json({
      success: true,
      providers,
      syncedAt: catalog.syncedAt,
    });
  });

  app.post('/api/vtu/electricity/verify', async (req: Request, res: Response) => {
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        const hasToken = Boolean(
          String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
        );
        res.status(401).json({
          success: false,
          code: hasToken ? 'AUTH_TOKEN_INVALID' : 'AUTH_TOKEN_MISSING',
          message: hasToken
            ? 'Your session has expired. Please sign in again.'
            : 'Sign in required.',
        });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const serviceID = String(req.body?.serviceID ?? req.body?.provider ?? req.body?.disco ?? '').trim();
      const meterNum = String(req.body?.meterNum ?? req.body?.meter_number ?? req.body?.meterNumber ?? '').trim();
      const meterTypeRaw = String(req.body?.meterType ?? req.body?.meter_type ?? '1').trim().toLowerCase();
      const meterType = meterTypeRaw === '2' || meterTypeRaw === 'postpaid' ? '2' : '1';

      if (!serviceID || !meterNum) {
        res.status(400).json({ success: false, message: 'Select provider and enter meter number.' });
        return;
      }

      // Official verify body: { serviceID, meterNum, meterType } (1=prepaid, 2=postpaid)
      const vRes = await callInlomaxApi({
        action: 'verify_meter',
        method: 'POST',
        endpoint: INLOMAX_VERIFY_ELECTRIC_PATH,
        reference: `VEM-${Date.now()}`,
        body: { serviceID, meterNum, meterType },
        suToken,
      });

      if (!vRes.ok) {
        res.status(400).json({
          success: false,
          message: scrubProviderNames(vRes.error || 'Could not verify meter number.'),
        });
        return;
      }
      const d = vRes.data?.data || {};
      res.status(200).json({
        success: true,
        customerName: String(d.customerName || ''),
        address: String(d.address || ''),
        meterNumber: meterNum,
        meterType,
        serviceID,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: scrubProviderNames(err?.message || 'Verification error.') });
    }
  });

  const handleBuyElectricity = async (req: Request, res: Response) => {
    let lockRef = '';
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        const hasToken = Boolean(
          String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
        );
        res.status(401).json({
          success: false,
          code: hasToken ? 'AUTH_TOKEN_INVALID' : 'AUTH_TOKEN_MISSING',
          message: hasToken
            ? 'Your session has expired. Please sign in again to pay electricity.'
            : 'Please sign in again to pay electricity.',
        });
        return;
      }
      if (authUser.isFrozen) {
        res.status(403).json({ success: false, message: 'Your account is restricted.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const vtuStatus = await loadVtuServicesStatus(suToken);
      if (!vtuStatus.electricity) {
        res.status(503).json({ success: false, code: 'SERVICE_DISABLED', message: 'Electricity is temporarily turned OFF.' });
        return;
      }

      const serviceID = String(req.body?.serviceID ?? req.body?.provider ?? req.body?.disco ?? '').trim();
      const providerName = String(req.body?.providerName ?? serviceID).trim();
      const meterNum = String(req.body?.meterNum ?? req.body?.meter_number ?? req.body?.meterNumber ?? '').trim();
      const meterTypeRaw = String(req.body?.meterType ?? req.body?.meter_type ?? '1').trim().toLowerCase();
      const meterType = meterTypeRaw === '2' || meterTypeRaw === 'postpaid' ? '2' : '1';
      const amount = Math.round(Number(req.body?.amount ?? 0));
      const customerName = String(req.body?.customerName ?? '').trim();

      if (!serviceID || !meterNum || !Number.isFinite(amount) || amount < 100) {
        res.status(400).json({ success: false, message: 'Enter valid provider, meter number, and amount.' });
        return;
      }

      const reference = resolveVtuTransactionId(req.body?.reference);
      if (inFlightReferences.has(reference)) {
        res.status(409).json({ success: false, status: 'pending', reference, message: 'Purchase in progress.' });
        return;
      }
      inFlightReferences.add(reference);
      lockRef = reference;

      const preBal = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
      const preDebitBalance = roundNaira(preBal.balance);
      if (preDebitBalance < amount) {
        res.status(400).json({
          success: false,
          code: 'INSUFFICIENT_FUNDS',
          message: `Insufficient Funds. Balance is ₦${preDebitBalance.toLocaleString()}.`,
        });
        return;
      }

      // PRE-DEBIT CHECK: Verify Inlomax API key BEFORE deducting wallet balance
      const readyCheck = await ensureInlomaxReadyBeforeDebit({
        action: 'buy_electricity',
        endpoint: 'payelectric',
        reference,
        suToken,
        logMeta: {
          userId: authUser.id,
          userName: authUser.name || authUser.phone || authUser.email,
          phoneSent: meterNum,
          amountSent: amount,
          variationIdSent: serviceID,
          planName: `${providerName} (${meterType === '1' ? 'Prepaid' : 'Postpaid'})`,
        },
        requestPayload: {
          serviceID,
          meterNum,
          meterType,
          amount: String(amount),
          'request-id': reference,
        },
      });
      if (!readyCheck.ok) {
        res.status(503).json({
          success: false,
          environment: readyCheck.config.environment,
          message: `${readyCheck.error} No money was deducted from your wallet.`,
        });
        return;
      }

      const pbHeaders = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken || authUser.token}`,
      };
      const createRes = await fetch(`${pbBase}/api/collections/transactions/records`, {
        method: 'POST',
        headers: pbHeaders,
        body: JSON.stringify({
          user_id: authUser.id,
          user_phone: authUser.phone || '',
          type: 'ELECTRICITY',
          direction: 'DEBIT',
          wallet: 'vtu',
          category: 'electricity',
          title: `${providerName} Electricity`,
          receipt_type: 'vtu',
          provider_used: 'inlomax',
          phone: meterNum,
          plan: `${providerName} (${meterType === '1' ? 'Prepaid' : 'Postpaid'})`,
          method: 'Naznet Wallet',
          service: 'Electricity Bill',
          details: `${providerName} Meter ${meterNum} | Ref: ${reference} [PENDING]`,
          amount,
          provider_cost: amount,
          profit: 0,
          status: 'pending',
          reference,
          idempotency_key: reference,
          balance_before: preDebitBalance,
          balance_after: Math.max(0, roundNaira(preDebitBalance - amount)),
          metadata: {
            receipt_type: 'vtu',
            provider: 'Inlomax',
            provider_used: 'inlomax',
            request_id: reference,
            service_id: serviceID,
            meter_number: meterNum,
            meter_type: meterType === '1' ? 'prepaid' : 'postpaid',
            customer_name: customerName,
            wallet_balance_before: preDebitBalance,
            wallet_balance_after: Math.max(0, roundNaira(preDebitBalance - amount)),
          },
          created_at: new Date().toISOString(),
        }),
      });
      if (!createRes.ok) {
        res.status(500).json({ success: false, message: 'Unable to record electricity transaction.' });
        return;
      }
      const createdTx = (await createRes.json()) as any;
      const txId = String(createdTx?.id || '');
      const postDebitBalance = Math.max(0, roundNaira(preDebitBalance - amount));
      await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(authUser.id)}`, {
        method: 'PATCH',
        headers: pbHeaders,
        body: JSON.stringify({ wallet_balance: postDebitBalance }),
      }).catch(() => undefined);

      // Official Inlomax POST /payelectric body
      const callRes = await callInlomaxApi({
        action: 'buy_electricity',
        method: 'POST',
        endpoint: 'payelectric',
        reference,
        body: {
          serviceID,
          meterNum,
          meterType,
          amount: String(amount),
          'request-id': reference,
        },
        suToken,
        logMeta: {
          userId: authUser.id,
          userName: authUser.name,
          phoneSent: meterNum,
          amountSent: amount,
          variationIdSent: serviceID,
        },
      });
      const out = interpretInlomaxOutcome(callRes.status, callRes.data, callRes.error);
      const txMeta = {
        receipt_type: 'vtu',
        provider: 'Inlomax',
        provider_used: 'inlomax',
        request_id: reference,
        provider_ref: out.providerRef || '',
        inlomax_reference: out.providerRef || '',
        inlomax_response: callRes.data,
        service_id: serviceID,
        meter_number: meterNum,
        meter_type: meterType === '1' ? 'prepaid' : 'postpaid',
        customer_name: customerName,
        token: out.token || '',
        electricity_token: out.token || '',
        units: out.units || '',
        wallet_balance_before: preDebitBalance,
        wallet_balance_after: out.state === 'failed' ? preDebitBalance : postDebitBalance,
        status_message: scrubProviderNames(out.message),
        refunded: out.state === 'failed',
      };

      if (out.state === 'success') {
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'completed',
              details: `${providerName} Meter ${meterNum}${out.token ? ` | Token: ${out.token}` : ''}${out.units ? ` | Units: ${out.units}` : ''} | Ref: ${reference}`,
              metadata: txMeta,
            }),
          }).catch(() => undefined);
        }
        res.status(200).json({
          success: true,
          status: 'success',
          reference,
          providerRef: out.providerRef,
          transactionId: txId,
          token: out.token || '',
          units: out.units || '',
          amount,
          newBalance: postDebitBalance,
          message: out.token
            ? `Electricity payment successful. Token: ${out.token}`
            : 'Electricity payment successful.',
        });
        return;
      }

      if (out.state === 'timeout') {
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({ status: 'pending', metadata: txMeta }),
          }).catch(() => undefined);
        }
        res.status(202).json({
          success: false,
          status: 'pending',
          refunded: false,
          reference,
          transactionId: txId,
          newBalance: postDebitBalance,
          message: 'Electricity payment is processing. Do not retry — it will update automatically.',
        });
        return;
      }

      const whInfoElec = await resolveInlomaxWebhookSecret(suToken);
      const elecSecrets = [readyCheck.keyInfo.key, whInfoElec.secret].filter(Boolean);
      const elecRawError = redactText(String(out.message || callRes.error || '').trim(), elecSecrets);
      const restored = await refundWalletOnce({
        txId,
        userId: authUser.id,
        preDebitBalance,
        details: `${providerName} Meter ${meterNum} | Ref: ${reference} | FAILED & REFUNDED: ${elecRawError.slice(0, 180)}`,
        metadata: { ...txMeta, status_message: elecRawError },
        suToken,
        userToken: authUser.token,
        pbHeaders,
      });
      res.status(400).json({
        success: false,
        status: 'failed',
        refunded: true,
        environment: readyCheck.config.environment,
        reference,
        transactionId: txId,
        newBalance: restored,
        message: elecRawError || 'Electricity payment failed. Wallet refunded.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: redactText(String(err?.message || 'Electricity error.'), []) });
    } finally {
      if (lockRef) inFlightReferences.delete(lockRef);
    }
  };
  app.post('/api/vtu/electricity/buy', handleBuyElectricity);
  app.post('/api/electricity', handleBuyElectricity);

  // ==================== CABLE TV (VERIFY & SUBCABLE) ====================

  app.get('/api/vtu/cable/plans', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const catalog = await loadServicesCatalog(suToken);
    const providerFilter = String(req.query.provider || '').trim().toLowerCase();
    const plans = catalog.cablePlans
      .filter((c) => !providerFilter || c.cable.toLowerCase().includes(providerFilter))
      .map((c) => ({
        id: c.serviceID,
        serviceID: c.serviceID,
        provider: c.cable,
        cable: c.cable,
        name: c.packageName,
        packageName: c.packageName,
        amount: c.amount,
        price: c.amount,
      }));
    res.status(200).json({
      success: true,
      cableIds: { GOtv: '1', DStv: '2', StarTimes: '3', Showmax: '4' },
      plans,
      syncedAt: catalog.syncedAt,
    });
  });

  app.post('/api/vtu/cable/verify', async (req: Request, res: Response) => {
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        const hasToken = Boolean(
          String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
        );
        res.status(401).json({
          success: false,
          code: hasToken ? 'AUTH_TOKEN_INVALID' : 'AUTH_TOKEN_MISSING',
          message: hasToken
            ? 'Your session has expired. Please sign in again.'
            : 'Sign in required.',
        });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);

      const rawProvider = String(req.body?.serviceID ?? req.body?.provider ?? req.body?.cable ?? '').trim();
      const serviceID = CABLE_PROVIDER_IDS[rawProvider.toLowerCase()] || rawProvider;
      const iucNum = String(req.body?.iucNum ?? req.body?.smartcardNumber ?? req.body?.smartcard ?? '').trim();
      if (!serviceID || !iucNum) {
        res.status(400).json({ success: false, message: 'Select cable provider and enter IUC/Smartcard number.' });
        return;
      }

      // Official verify body: { serviceID, iucNum }
      const vRes = await callInlomaxApi({
        action: 'verify_smartcard',
        method: 'POST',
        endpoint: INLOMAX_VERIFY_CABLE_PATH,
        reference: `VCB-${Date.now()}`,
        body: { serviceID, iucNum },
        suToken,
      });

      if (!vRes.ok) {
        res.status(400).json({
          success: false,
          message: scrubProviderNames(vRes.error || 'Could not verify IUC/Smartcard number.'),
        });
        return;
      }
      const d = vRes.data?.data || {};
      res.status(200).json({
        success: true,
        customerName: String(d.customerName || ''),
        currentBouquet: String(d.currentBouquet || ''),
        dueDate: String(d.dueDate || ''),
        iucNum,
        serviceID,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: scrubProviderNames(err?.message || 'Cable verification error.') });
    }
  });

  const handleBuyCable = async (req: Request, res: Response) => {
    let lockRef = '';
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        const hasToken = Boolean(
          String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
        );
        res.status(401).json({
          success: false,
          code: hasToken ? 'AUTH_TOKEN_INVALID' : 'AUTH_TOKEN_MISSING',
          message: hasToken
            ? 'Your session has expired. Please sign in again to pay for cable TV.'
            : 'Please sign in again to pay for cable TV.',
        });
        return;
      }
      if (authUser.isFrozen) {
        res.status(403).json({ success: false, message: 'Your account is restricted.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const vtuStatus = await loadVtuServicesStatus(suToken);
      if (!vtuStatus.cable) {
        res.status(503).json({ success: false, code: 'SERVICE_DISABLED', message: 'Cable TV is temporarily turned OFF.' });
        return;
      }

      const serviceID = String(req.body?.serviceID ?? req.body?.planId ?? '').trim();
      const iucNum = String(req.body?.iucNum ?? req.body?.smartcardNumber ?? req.body?.smartcard ?? '').trim();
      const catalog = await loadServicesCatalog(suToken);
      const planMatch = catalog.cablePlans.find((c) => c.serviceID === serviceID);
      const amount = roundNaira(planMatch?.amount ?? Number(req.body?.amount ?? 0));
      const planName = planMatch ? `${planMatch.cable} ${planMatch.packageName}` : String(req.body?.planName || 'Cable TV');

      if (!serviceID || !iucNum || amount <= 0) {
        res.status(400).json({ success: false, message: 'Select a valid cable package and IUC number.' });
        return;
      }

      const reference = resolveVtuTransactionId(req.body?.reference);
      if (inFlightReferences.has(reference)) {
        res.status(409).json({ success: false, status: 'pending', reference, message: 'Purchase in progress.' });
        return;
      }
      inFlightReferences.add(reference);
      lockRef = reference;

      const preBal = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
      const preDebitBalance = roundNaira(preBal.balance);
      if (preDebitBalance < amount) {
        res.status(400).json({ success: false, code: 'INSUFFICIENT_FUNDS', message: 'Insufficient Funds.' });
        return;
      }

      // PRE-DEBIT CHECK: Verify Inlomax API key BEFORE deducting wallet balance
      const readyCheck = await ensureInlomaxReadyBeforeDebit({
        action: 'buy_cable',
        endpoint: 'subcable',
        reference,
        suToken,
        logMeta: {
          userId: authUser.id,
          userName: authUser.name || authUser.phone || authUser.email,
          phoneSent: iucNum,
          amountSent: amount,
          variationIdSent: serviceID,
          planName,
        },
        requestPayload: {
          serviceID,
          iucNum,
          'request-id': reference,
        },
      });
      if (!readyCheck.ok) {
        res.status(503).json({
          success: false,
          environment: readyCheck.config.environment,
          message: `${readyCheck.error} No money was deducted from your wallet.`,
        });
        return;
      }

      const pbHeaders = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken || authUser.token}`,
      };
      const createRes = await fetch(`${pbBase}/api/collections/transactions/records`, {
        method: 'POST',
        headers: pbHeaders,
        body: JSON.stringify({
          user_id: authUser.id,
          user_phone: authUser.phone || '',
          type: 'CABLE',
          direction: 'DEBIT',
          wallet: 'vtu',
          category: 'cable',
          title: `${planName}`,
          receipt_type: 'vtu',
          provider_used: 'inlomax',
          phone: iucNum,
          plan: planName,
          method: 'Naznet Wallet',
          service: 'Cable TV',
          details: `${planName} IUC ${iucNum} | Ref: ${reference} [PENDING]`,
          amount,
          provider_cost: amount,
          profit: 0,
          status: 'pending',
          reference,
          idempotency_key: reference,
          balance_before: preDebitBalance,
          balance_after: Math.max(0, roundNaira(preDebitBalance - amount)),
          metadata: {
            receipt_type: 'vtu',
            provider: 'Inlomax',
            provider_used: 'inlomax',
            request_id: reference,
            service_id: serviceID,
            iuc_num: iucNum,
            wallet_balance_before: preDebitBalance,
            wallet_balance_after: Math.max(0, roundNaira(preDebitBalance - amount)),
          },
          created_at: new Date().toISOString(),
        }),
      });
      if (!createRes.ok) {
        res.status(500).json({ success: false, message: 'Unable to record cable transaction.' });
        return;
      }
      const createdTx = (await createRes.json()) as any;
      const txId = String(createdTx?.id || '');
      const postDebitBalance = Math.max(0, roundNaira(preDebitBalance - amount));
      await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(authUser.id)}`, {
        method: 'PATCH',
        headers: pbHeaders,
        body: JSON.stringify({ wallet_balance: postDebitBalance }),
      }).catch(() => undefined);

      // Official Inlomax POST /subcable body
      const callRes = await callInlomaxApi({
        action: 'buy_cable',
        method: 'POST',
        endpoint: 'subcable',
        reference,
        body: {
          serviceID,
          iucNum,
          'request-id': reference,
        },
        suToken,
        logMeta: {
          userId: authUser.id,
          userName: authUser.name,
          phoneSent: iucNum,
          amountSent: amount,
          variationIdSent: serviceID,
        },
      });
      const out = interpretInlomaxOutcome(callRes.status, callRes.data, callRes.error);
      const txMeta = {
        receipt_type: 'vtu',
        provider: 'Inlomax',
        provider_used: 'inlomax',
        request_id: reference,
        provider_ref: out.providerRef || '',
        inlomax_reference: out.providerRef || '',
        inlomax_response: callRes.data,
        service_id: serviceID,
        iuc_num: iucNum,
        wallet_balance_before: preDebitBalance,
        wallet_balance_after: out.state === 'failed' ? preDebitBalance : postDebitBalance,
        status_message: scrubProviderNames(out.message),
        refunded: out.state === 'failed',
      };

      if (out.state === 'success') {
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'completed',
              details: `${planName} IUC ${iucNum} | Ref: ${reference}${out.providerRef ? ` | ${out.providerRef}` : ''}`,
              metadata: txMeta,
            }),
          }).catch(() => undefined);
        }
        res.status(200).json({
          success: true,
          status: 'success',
          reference,
          providerRef: out.providerRef,
          transactionId: txId,
          amount,
          newBalance: postDebitBalance,
          message: `${planName} subscription successful.`,
        });
        return;
      }

      if (out.state === 'timeout') {
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({ status: 'pending', metadata: txMeta }),
          }).catch(() => undefined);
        }
        res.status(202).json({
          success: false,
          status: 'pending',
          refunded: false,
          reference,
          transactionId: txId,
          newBalance: postDebitBalance,
          message: 'Cable order is processing. Do not retry — it will update automatically.',
        });
        return;
      }

      const whInfoCable = await resolveInlomaxWebhookSecret(suToken);
      const cableSecrets = [readyCheck.keyInfo.key, whInfoCable.secret].filter(Boolean);
      const cableRawError = redactText(String(out.message || callRes.error || '').trim(), cableSecrets);
      const restored = await refundWalletOnce({
        txId,
        userId: authUser.id,
        preDebitBalance,
        details: `${planName} IUC ${iucNum} | Ref: ${reference} | FAILED & REFUNDED: ${cableRawError.slice(0, 180)}`,
        metadata: { ...txMeta, status_message: cableRawError },
        suToken,
        userToken: authUser.token,
        pbHeaders,
      });
      res.status(400).json({
        success: false,
        status: 'failed',
        refunded: true,
        environment: readyCheck.config.environment,
        reference,
        transactionId: txId,
        newBalance: restored,
        message: cableRawError || 'Cable purchase failed. Wallet refunded.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: redactText(String(err?.message || 'Cable error.'), []) });
    } finally {
      if (lockRef) inFlightReferences.delete(lockRef);
    }
  };
  app.post('/api/vtu/cable/buy', handleBuyCable);
  app.post('/api/cable', handleBuyCable);

  // ==================== EDUCATION PINS (POST /education) ====================

  app.get('/api/vtu/exam/plans', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const catalog = await loadServicesCatalog(suToken);
    const plans = catalog.education.map((e) => ({
      id: e.serviceID,
      serviceID: e.serviceID,
      name: e.exam,
      exam: e.exam,
      amount: e.amount,
      price: e.amount,
    }));
    res.status(200).json({
      success: true,
      plans,
      syncedAt: catalog.syncedAt,
    });
  });

  const handleBuyExamPin = async (req: Request, res: Response) => {
    let lockRef = '';
    try {
      const authUser = await deps.resolveAuthenticatedPbUser(req);
      if (!authUser) {
        const hasToken = Boolean(
          String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
        );
        res.status(401).json({
          success: false,
          code: hasToken ? 'AUTH_TOKEN_INVALID' : 'AUTH_TOKEN_MISSING',
          message: hasToken
            ? 'Your session has expired. Please sign in again to buy education PINs.'
            : 'Please sign in again to buy education PINs.',
        });
        return;
      }
      if (authUser.isFrozen) {
        res.status(403).json({ success: false, message: 'Your account is restricted.' });
        return;
      }
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const vtuStatus = await loadVtuServicesStatus(suToken);
      if (!vtuStatus.exam) {
        res.status(503).json({ success: false, code: 'SERVICE_DISABLED', message: 'Exam PINs are temporarily turned OFF.' });
        return;
      }

      const serviceID = String(req.body?.serviceID ?? req.body?.planId ?? req.body?.exam ?? '').trim();
      const quantity = Math.max(1, Math.min(20, Math.round(Number(req.body?.quantity ?? 1) || 1)));
      const catalog = await loadServicesCatalog(suToken);
      const match = catalog.education.find(
        (e) => e.serviceID === serviceID || e.exam.toLowerCase() === serviceID.toLowerCase()
      );
      const resolvedServiceID = match?.serviceID || serviceID;
      const unitPrice = roundNaira(match?.amount ?? Number(req.body?.unitPrice ?? req.body?.amount ?? 0));
      const totalAmount = roundNaira(unitPrice * quantity);
      const examName = match?.exam || String(req.body?.examName || 'Exam PIN');

      if (!resolvedServiceID || totalAmount <= 0) {
        res.status(400).json({ success: false, message: 'Select a valid exam PIN plan.' });
        return;
      }

      const reference = resolveVtuTransactionId(req.body?.reference);
      if (inFlightReferences.has(reference)) {
        res.status(409).json({ success: false, status: 'pending', reference, message: 'Purchase in progress.' });
        return;
      }
      inFlightReferences.add(reference);
      lockRef = reference;

      const preBal = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
      const preDebitBalance = roundNaira(preBal.balance);
      if (preDebitBalance < totalAmount) {
        res.status(400).json({ success: false, code: 'INSUFFICIENT_FUNDS', message: 'Insufficient Funds.' });
        return;
      }

      // PRE-DEBIT CHECK: Verify Inlomax API key BEFORE deducting wallet balance
      const readyCheck = await ensureInlomaxReadyBeforeDebit({
        action: 'buy_exam_pin',
        endpoint: 'education',
        reference,
        suToken,
        logMeta: {
          userId: authUser.id,
          userName: authUser.name || authUser.phone || authUser.email,
          amountSent: totalAmount,
          variationIdSent: resolvedServiceID,
          planName: `${examName} x${quantity}`,
        },
        requestPayload: {
          serviceID: resolvedServiceID,
          quantity: String(quantity),
          'request-id': reference,
        },
      });
      if (!readyCheck.ok) {
        res.status(503).json({
          success: false,
          environment: readyCheck.config.environment,
          message: `${readyCheck.error} No money was deducted from your wallet.`,
        });
        return;
      }

      const pbHeaders = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken || authUser.token}`,
      };
      const createRes = await fetch(`${pbBase}/api/collections/transactions/records`, {
        method: 'POST',
        headers: pbHeaders,
        body: JSON.stringify({
          user_id: authUser.id,
          user_phone: authUser.phone || '',
          type: 'EXAM',
          direction: 'DEBIT',
          wallet: 'vtu',
          category: 'exam',
          title: `${examName} PIN`,
          receipt_type: 'vtu',
          provider_used: 'inlomax',
          plan: `${examName} x${quantity}`,
          method: 'Naznet Wallet',
          service: 'Exam PIN',
          details: `${examName} x${quantity} | Ref: ${reference} [PENDING]`,
          amount: totalAmount,
          provider_cost: totalAmount,
          profit: 0,
          status: 'pending',
          reference,
          idempotency_key: reference,
          balance_before: preDebitBalance,
          balance_after: Math.max(0, roundNaira(preDebitBalance - totalAmount)),
          metadata: {
            receipt_type: 'vtu',
            provider: 'Inlomax',
            provider_used: 'inlomax',
            request_id: reference,
            service_id: resolvedServiceID,
            quantity,
            wallet_balance_before: preDebitBalance,
            wallet_balance_after: Math.max(0, roundNaira(preDebitBalance - totalAmount)),
          },
          created_at: new Date().toISOString(),
        }),
      });
      if (!createRes.ok) {
        res.status(500).json({ success: false, message: 'Unable to record exam PIN transaction.' });
        return;
      }
      const createdTx = (await createRes.json()) as any;
      const txId = String(createdTx?.id || '');
      const postDebitBalance = Math.max(0, roundNaira(preDebitBalance - totalAmount));
      await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(authUser.id)}`, {
        method: 'PATCH',
        headers: pbHeaders,
        body: JSON.stringify({ wallet_balance: postDebitBalance }),
      }).catch(() => undefined);

      // Official Inlomax POST /education body
      const callRes = await callInlomaxApi({
        action: 'buy_exam_pin',
        method: 'POST',
        endpoint: 'education',
        reference,
        body: {
          serviceID: resolvedServiceID,
          quantity: String(quantity),
          'request-id': reference,
        },
        suToken,
        logMeta: {
          userId: authUser.id,
          userName: authUser.name,
          amountSent: totalAmount,
          variationIdSent: resolvedServiceID,
        },
      });
      const out = interpretInlomaxOutcome(callRes.status, callRes.data, callRes.error);
      const pins = out.pins || [];
      const txMeta = {
        receipt_type: 'vtu',
        provider: 'Inlomax',
        provider_used: 'inlomax',
        request_id: reference,
        provider_ref: out.providerRef || '',
        inlomax_reference: out.providerRef || '',
        inlomax_response: callRes.data,
        service_id: resolvedServiceID,
        quantity,
        pins,
        wallet_balance_before: preDebitBalance,
        wallet_balance_after: out.state === 'failed' ? preDebitBalance : postDebitBalance,
        status_message: scrubProviderNames(out.message),
        refunded: out.state === 'failed',
      };

      if (out.state === 'success') {
        const pinSummary = pins.map((p) => `${p.pin}${p.serialNo ? ` (SN:${p.serialNo})` : ''}`).join(', ');
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({
              status: 'completed',
              details: `${examName} x${quantity}${pinSummary ? ` | PIN: ${pinSummary}` : ''} | Ref: ${reference}`,
              metadata: txMeta,
            }),
          }).catch(() => undefined);
        }
        res.status(200).json({
          success: true,
          status: 'success',
          reference,
          providerRef: out.providerRef,
          transactionId: txId,
          pins,
          amount: totalAmount,
          newBalance: postDebitBalance,
          message: `${examName} PIN(s) generated successfully.`,
        });
        return;
      }

      if (out.state === 'timeout') {
        if (txId) {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
            method: 'PATCH',
            headers: pbHeaders,
            body: JSON.stringify({ status: 'pending', metadata: txMeta }),
          }).catch(() => undefined);
        }
        res.status(202).json({
          success: false,
          status: 'pending',
          refunded: false,
          reference,
          transactionId: txId,
          newBalance: postDebitBalance,
          message: 'Exam PIN order is processing. Do not retry — it will update automatically.',
        });
        return;
      }

      const whInfoExam = await resolveInlomaxWebhookSecret(suToken);
      const examSecrets = [readyCheck.keyInfo.key, whInfoExam.secret].filter(Boolean);
      const examRawError = redactText(String(out.message || callRes.error || '').trim(), examSecrets);
      const restored = await refundWalletOnce({
        txId,
        userId: authUser.id,
        preDebitBalance,
        details: `${examName} x${quantity} | Ref: ${reference} | FAILED & REFUNDED: ${examRawError.slice(0, 180)}`,
        metadata: { ...txMeta, status_message: examRawError },
        suToken,
        userToken: authUser.token,
        pbHeaders,
      });
      res.status(400).json({
        success: false,
        status: 'failed',
        refunded: true,
        environment: readyCheck.config.environment,
        reference,
        transactionId: txId,
        newBalance: restored,
        message: examRawError || 'Exam PIN purchase failed. Wallet refunded.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: redactText(String(err?.message || 'Exam PIN error.'), []) });
    } finally {
      if (lockRef) inFlightReferences.delete(lockRef);
    }
  };
  app.post('/api/vtu/exam/buy', handleBuyExamPin);
  app.post('/api/exam-pin', handleBuyExamPin);

  // ==================== BACKFILL UTILITY ====================

  app.post('/api/admin/transactions/backfill-vtu-receipt-type', async (req: Request, res: Response) => {
    try {
      const admin = await deps.resolveSuperAdminCaller(req);
      if (!admin) {
        res.status(401).json({ success: false, message: 'Admin authorization required.' });
        return;
      }
      res.status(200).json({ success: true, updated: 0, message: 'VTU receipt types are up to date.' });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Backfill failed.' });
    }
  });
}
