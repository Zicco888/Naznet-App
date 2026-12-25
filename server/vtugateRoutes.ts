import type { Express, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PlusOneDataRouteDeps, PlusOneNetwork } from './plusOneDataRoutes.ts';

export type VtugateReliabilityTier = 'reliable' | 'occasional_delays' | 'frequent_issues';
export type VtugateIdStatus = 'matched' | 'mismatch' | 'invalid' | 'unchecked';

export interface VtugateDataPlan {
  id: string;
  pbRecordId?: string;
  provider: 'vtugate';
  serviceId?: string;
  providerPlanId: string;
  livePlanIdCandidate?: string;
  idStatus: VtugateIdStatus;
  network: PlusOneNetwork;
  type: string;
  subtype: string;
  size: string;
  displayName: string;
  sizeMb: number;
  validity: string;
  providerCost: number;
  vtugatePrice: number;
  sellingPrice: number;
  vtugateReliability: VtugateReliabilityTier;
  reliabilityLabel: string;
  reliabilityColor: 'green' | 'orange' | 'red';
  verifiedAt?: string | null;
  verifiedIn24h?: boolean;
  isActive: boolean;
  updatedAt: string;
}

export interface VtuProviderWidgetSettings {
  plusonedataEnabled: boolean;
  vtugateEnabled: boolean;
  vtugateHideRiskyPlans: boolean;
  vtugateAllowSales: boolean;
  vtugateAutoSyncEnabled: boolean;
  vtugateStrict24hOnly: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface VtugateProviderLogEntry {
  id: string;
  timestamp: string;
  provider: 'vtugate';
  action:
    | 'sync_plans'
    | 'check_live_ids'
    | 'fix_mismatched_ids'
    | 'delete_invalid_plans'
    | 'buy_data'
    | 'get_balance'
    | 'test_connection'
    | 'transaction_status'
    | 'transaction_history'
    | 'update_settings';
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  endpoint: string;
  reference: string;
  request: Record<string, any> | null;
  responseStatus: number | null;
  response: any;
  durationMs: number;
  ok: boolean;
  error?: string;
}

const DEFAULT_VTUGATE_ROOT_URL = 'https://api.vtugate.com';
const PROVIDER_SETTINGS_KEY = 'naznet_vtu_provider_widgets_v1';
const LOCAL_PROVIDER_SETTINGS_PATH = path.resolve(
  process.cwd(),
  '.naznet-vtu-provider-settings.json'
);
const LOCAL_VTUGATE_PLANS_PATH = path.resolve(process.cwd(), '.naznet-vtugate-plans-cache.json');
const LOCAL_VTUGATE_LOGS_PATH = path.resolve(process.cwd(), '.naznet-vtugate-logs.json');
const VTUGATE_AUTO_SYNC_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
const VTUGATE_LIVE_SYNC_FRESH_MS = 30 * 60 * 1000; // Green LIVE SYNCED if < 30 mins
const VTUGATE_HEALTHY_BALANCE_THRESHOLD = 5000;
const VTUGATE_TIMEOUT_MS = 30000;
const VTUGATE_STATUS_FAST_TIMEOUT_MS = 5000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const PLUSONE_PING_CACHE_TTL_MS = 60 * 1000;
const MAX_LOGS = 120;

function roundNaira(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

function escapePbFilterLiteral(val: string): string {
  return String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Normalizes VTUGATE_BASE_URL strictly to allowlisted HTTPS API host.
 * Always produces both:
 *  - rootUrl: https://api.vtugate.com (official VTUGate API host per https://vtugate.com/docs)
 *  - apiV1Url: https://api.vtugate.com/api/v1
 * Handles whether user sets VTUGATE_BASE_URL with or without `/api/v1`,
 * and rewrites bare `vtugate.com` / `www.vtugate.com` (web dashboard host that returns HTTP 404 on API paths)
 * to `api.vtugate.com`.
 */
function getValidatedVtugateUrls(): { rootUrl: string; apiV1Url: string; configuredRaw: string } {
  const configuredRaw = String(process.env.VTUGATE_BASE_URL || '').trim();
  const raw = configuredRaw || DEFAULT_VTUGATE_ROOT_URL;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    const isAllowed =
      parsed.protocol === 'https:' &&
      (host === 'api.vtugate.com' || host === 'vtugate.com' || host.endsWith('.vtugate.com'));
    if (!isAllowed) {
      return {
        rootUrl: DEFAULT_VTUGATE_ROOT_URL,
        apiV1Url: `${DEFAULT_VTUGATE_ROOT_URL}/api/v1`,
        configuredRaw,
      };
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    // Web dashboard hosts (vtugate.com / www.vtugate.com) return 404 for /api/v1/*
    const effectiveHost =
      host === 'vtugate.com' || host === 'www.vtugate.com' ? 'api.vtugate.com' : parsed.host;
    const rootUrl = `${parsed.protocol}//${effectiveHost}`;
    let apiV1Url = `${rootUrl}/api/v1`;
    if (cleanPath && cleanPath !== '/') {
      if (cleanPath.endsWith('/api/v1')) {
        apiV1Url = `${rootUrl}${cleanPath}`;
      } else if (cleanPath.endsWith('/api')) {
        apiV1Url = `${rootUrl}${cleanPath}/v1`;
      } else {
        apiV1Url = `${rootUrl}${cleanPath}/api/v1`;
      }
    }
    return { rootUrl, apiV1Url, configuredRaw };
  } catch {
    return {
      rootUrl: DEFAULT_VTUGATE_ROOT_URL,
      apiV1Url: `${DEFAULT_VTUGATE_ROOT_URL}/api/v1`,
      configuredRaw,
    };
  }
}

/**
 * Returns the official VTUGate API base URL directly from the server
 * (zero third-party proxies — VTUGATE_API_KEY never leaves our backend).
 */
function getVtugateCandidateApiV1Urls(): string[] {
  const { apiV1Url } = getValidatedVtugateUrls();
  const list = [apiV1Url];
  const official = 'https://api.vtugate.com/api/v1';
  if (!list.includes(official)) list.push(official);
  return list;
}

function getVtugateApiKey(): string {
  return String(process.env.VTUGATE_API_KEY || '').trim();
}

function maskKeyLast4(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '****';
  return `****${clean.slice(-4)}`;
}

function generateVtugateReference(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `NZ-VTU-${yyyy}${mm}${dd}-V${suffix}`;
}

function resolveVtugateReference(raw?: unknown): string {
  const clean = String(raw || '').trim().toUpperCase();
  if (/^NZ-[A-Z0-9-]{4,24}$/.test(clean)) return clean;
  return generateVtugateReference();
}

function normalizeNigerianPhone(raw: unknown): { local11: string; valid: boolean } {
  const digits = String(raw ?? '').replace(/\D/g, '');
  let local11 = digits;
  if (digits.startsWith('2340') && digits.length === 14) {
    local11 = `0${digits.slice(4)}`;
  } else if (digits.startsWith('234') && digits.length === 13) {
    local11 = `0${digits.slice(3)}`;
  } else if (/^[789][01]\d{8}$/.test(digits) && digits.length === 10) {
    local11 = `0${digits}`;
  }
  return { local11, valid: /^0[789][01]\d{8}$/.test(local11) };
}

function normalizeNetwork(raw: unknown): PlusOneNetwork | null {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s === '1' || s.includes('mtn')) return 'MTN';
  if (s === '2' || s.includes('airtel')) return 'Airtel';
  if (s === '3' || s.includes('9mobile') || s.includes('etisalat') || s === 't2') return '9mobile';
  if (s === '4' || s.includes('glo')) return 'Glo';
  return null;
}

function normalizePlanType(raw: unknown): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return 'SME';
  const low = trimmed.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (low.includes('sme2') || low.includes('sme 2')) return 'SME2';
  if (low === 'sme') return 'SME';
  if (low.includes('awoof')) return 'Awoof';
  if (low === 'dg' || low.includes('direct gifting') || low.includes('direct')) return 'DG';
  if (low.includes('data share') || low === 'share') return 'Data Share';
  if (low.includes('corporate') || low === 'cg' || low === 'corp') return 'CG';
  if (low.includes('gifting')) return 'Gifting';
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

function normalizeSizeKey(sizeRaw: string): string {
  const mb = parseSizeToMb(sizeRaw);
  if (mb > 0) return `${mb}mb`;
  return String(sizeRaw || '').trim().toLowerCase().replace(/\s+/g, '');
}

function normalizeReliability(raw: unknown): {
  tier: VtugateReliabilityTier;
  label: string;
  color: 'green' | 'orange' | 'red';
} {
  const s = String(raw ?? '').trim().toLowerCase();
  const num = Number(raw);
  if (
    s.includes('frequent') ||
    s.includes('poor') ||
    s.includes('low') ||
    s.includes('issue') ||
    s.includes('unstable') ||
    s.includes('bad') ||
    s === 'red' ||
    (Number.isFinite(num) && s !== '' && num >= 0 && num < 70)
  ) {
    return {
      tier: 'frequent_issues',
      label: 'Frequent delivery issues',
      color: 'red',
    };
  }
  if (
    s.includes('delay') ||
    s.includes('occasional') ||
    s.includes('medium') ||
    s.includes('moderate') ||
    s.includes('fair') ||
    s === 'orange' ||
    s === 'amber' ||
    (Number.isFinite(num) && s !== '' && num >= 70 && num < 90)
  ) {
    return {
      tier: 'occasional_delays',
      label: 'Occasional delays',
      color: 'orange',
    };
  }
  return {
    tier: 'reliable',
    label: 'Delivers reliably',
    color: 'green',
  };
}

function extractMessageFromBody(body: any, fallback: string): string {
  if (!body) return fallback;
  if (typeof body === 'string') return body.trim().slice(0, 260) || fallback;
  const candidates = [
    body?.message,
    body?.msg,
    body?.error,
    body?.detail,
    body?.data?.message,
    body?.data?.msg,
    body?.data?.status_message,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim().slice(0, 260);
  }
  return fallback;
}

function defaultSettings(): VtuProviderWidgetSettings {
  return {
    plusonedataEnabled: true,
    vtugateEnabled: true,
    vtugateHideRiskyPlans: true,
    vtugateAllowSales: true,
    vtugateAutoSyncEnabled: true,
    vtugateStrict24hOnly: false,
    updatedAt: new Date().toISOString(),
    updatedBy: 'default',
  };
}

function normalizeSettings(parsed: any): VtuProviderWidgetSettings {
  return {
    plusonedataEnabled: parsed?.plusonedataEnabled !== false,
    vtugateEnabled: parsed?.vtugateEnabled !== false,
    vtugateHideRiskyPlans: parsed?.vtugateHideRiskyPlans !== false,
    vtugateAllowSales: parsed?.vtugateAllowSales !== false,
    vtugateAutoSyncEnabled: parsed?.vtugateAutoSyncEnabled !== false,
    vtugateStrict24hOnly: Boolean(parsed?.vtugateStrict24hOnly),
    updatedAt: String(parsed?.updatedAt || new Date().toISOString()),
    updatedBy: String(parsed?.updatedBy || 'system'),
  };
}

function readLocalSettings(): VtuProviderWidgetSettings {
  try {
    if (!fs.existsSync(LOCAL_PROVIDER_SETTINGS_PATH)) return defaultSettings();
    const parsed = JSON.parse(fs.readFileSync(LOCAL_PROVIDER_SETTINGS_PATH, 'utf8'));
    return normalizeSettings(parsed);
  } catch {
    return defaultSettings();
  }
}

function writeLocalSettings(settings: VtuProviderWidgetSettings): void {
  try {
    fs.writeFileSync(LOCAL_PROVIDER_SETTINGS_PATH, JSON.stringify(settings, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function readLocalVtugatePlans(): { syncedAt: string | null; plans: VtugateDataPlan[] } {
  try {
    if (!fs.existsSync(LOCAL_VTUGATE_PLANS_PATH)) return { syncedAt: null, plans: [] };
    const parsed = JSON.parse(fs.readFileSync(LOCAL_VTUGATE_PLANS_PATH, 'utf8'));
    return {
      syncedAt: parsed?.syncedAt ? String(parsed.syncedAt) : null,
      plans: Array.isArray(parsed?.plans) ? parsed.plans : [],
    };
  } catch {
    return { syncedAt: null, plans: [] };
  }
}

function writeLocalVtugatePlans(plans: VtugateDataPlan[], syncedAt: string): void {
  try {
    fs.writeFileSync(
      LOCAL_VTUGATE_PLANS_PATH,
      JSON.stringify({ syncedAt, plans }, null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal
  }
}

function readLocalLogs(): VtugateProviderLogEntry[] {
  try {
    if (!fs.existsSync(LOCAL_VTUGATE_LOGS_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(LOCAL_VTUGATE_LOGS_PATH, 'utf8'));
    return Array.isArray(parsed) ? parsed.slice(0, MAX_LOGS) : [];
  } catch {
    return [];
  }
}

function writeLocalLogs(logs: VtugateProviderLogEntry[]): void {
  try {
    fs.writeFileSync(LOCAL_VTUGATE_LOGS_PATH, JSON.stringify(logs.slice(0, MAX_LOGS)), 'utf8');
  } catch {
    // Non-fatal
  }
}

function redactSecretText(input: string): string {
  let out = String(input || '');
  const apiKey = getVtugateApiKey();
  if (apiKey && apiKey.length >= 6) {
    out = out.split(apiKey).join('[REDACTED]');
  }
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  out = out.replace(/\bsk_(?:live|test)_[A-Za-z0-9._-]+\b/gi, '[REDACTED]');
  return out;
}

function sanitizeForLog(val: any): any {
  if (val === null || val === undefined) return val;
  if (typeof val === 'string') return redactSecretText(val).slice(0, 3000);
  if (Array.isArray(val)) return val.slice(0, 20).map(sanitizeForLog);
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (/key|token|secret|auth|password|pin/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeForLog(v);
      }
    }
    return out;
  }
  return val;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs = VTUGATE_TIMEOUT_MS
): Promise<{ ok: boolean; status: number | null; data: any; rawText: string; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const rawText = await res.text().catch(() => '');
    let data: any = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = { raw: redactSecretText(rawText).slice(0, 2000) };
    }
    return { ok: res.ok, status: res.status, data, rawText: redactSecretText(rawText) };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError';
    const sec = Math.round(timeoutMs / 1000);
    return {
      ok: false,
      status: null,
      data: null,
      rawText: '',
      error: isAbort
        ? `No response from VTUGate - Timeout after ${sec}s`
        : String(err?.message || 'Network error connecting to VTUGate'),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Official VTUGate Docs:
 * Every endpoint is POST with `Content-Type: application/x-www-form-urlencoded`
 * (URLSearchParams body) and `Authorization: Bearer {VTUGATE_API_KEY}`, returning JSON.
 */
async function vtugatePostForm(
  url: string,
  params: Record<string, string | number | undefined | null>,
  apiKey: string,
  timeoutMs = VTUGATE_TIMEOUT_MS
): Promise<{
  ok: boolean;
  status: number | null;
  data: any;
  rawText: string;
  requestParams: Record<string, string>;
  error?: string;
}> {
  const form = new URLSearchParams();
  const requestParams: Record<string, string> = {};
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null) continue;
    const str = String(v).trim();
    if (!str) continue;
    form.append(k, str);
    requestParams[k] = str;
  }

  const resp = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: form,
    },
    timeoutMs
  );
  return { ...resp, requestParams };
}

function parseRawVtugatePlans(
  rawData: any,
  nowIso: string,
  context?: { serviceId?: string; network?: PlusOneNetwork | null; dataType?: string }
): VtugateDataPlan[] {
  let rawList: any[] = [];
  if (Array.isArray(rawData)) {
    rawList = rawData;
  } else if (Array.isArray(rawData?.data?.data_plans)) {
    // Official VTUGate Docs shape for POST /api/v1/fetchdataplans
    rawList = rawData.data.data_plans;
  } else if (Array.isArray(rawData?.data_plans)) {
    rawList = rawData.data_plans;
  } else if (Array.isArray(rawData?.data)) {
    rawList = rawData.data;
  } else if (Array.isArray(rawData?.plans)) {
    rawList = rawData.plans;
  } else if (Array.isArray(rawData?.data?.plans)) {
    rawList = rawData.data.plans;
  } else if (Array.isArray(rawData?.result)) {
    rawList = rawData.result;
  } else if (Array.isArray(rawData?.response)) {
    rawList = rawData.response;
  } else if (rawData?.data && typeof rawData.data === 'object') {
    const collected: any[] = [];
    for (const [key, val] of Object.entries(rawData.data)) {
      if (Array.isArray(val)) {
        for (const row of val) {
          if (row && typeof row === 'object') {
            collected.push({ network: row.network ?? row.network_name ?? key, ...row });
          }
        }
      }
    }
    rawList = collected;
  }

  const parsedPlans: VtugateDataPlan[] = [];
  for (const item of rawList) {
    // Official Docs: each row has `code` (use as plan_code on buydata) AND its own `service_id`
    const providerPlanId = String(
      item?.code ??
        item?.plan_code ??
        item?.plan_id ??
        item?.vtugate_plan_id ??
        item?.id ??
        item?.variation_id ??
        item?.variation_code ??
        ''
    ).trim();
    const rowServiceId = String(item?.service_id ?? context?.serviceId ?? '').trim();
    const network =
      normalizeNetwork(item?.network_name ?? item?.network ?? item?.telco) ||
      context?.network ||
      null;
    if (!providerPlanId || !network) continue;
    const rawPrice = Number(
      item?.price ??
        item?.vtugate_price ??
        item?.selling_price ??
        item?.amount ??
        item?.plan_amount ??
        item?.cost ??
        0
    );
    if (!Number.isFinite(rawPrice) || rawPrice <= 0) continue;
    const price = roundNaira(rawPrice);
    const type = normalizePlanType(
      item?.plan_type ?? item?.type ?? item?.category ?? item?.data_type ?? context?.dataType ?? 'SME'
    );
    const sizeRaw = String(
      item?.name ?? item?.size ?? item?.plan ?? item?.data_size ?? item?.title ?? 'Data'
    ).trim();
    const validityDays = Number(item?.validity_days);
    const validity =
      String(
        item?.validity ??
          item?.duration ??
          item?.month_validate ??
          (Number.isFinite(validityDays) && validityDays > 0 ? `${validityDays} Days` : '')
      ).trim() || '30 Days';
    const explicitMb = Number(item?.size_mb);
    const sizeMb =
      Number.isFinite(explicitMb) && explicitMb > 0 ? Math.round(explicitMb) : parseSizeToMb(sizeRaw);
    const rel = normalizeReliability(
      item?.delivery_comment ??
        item?.delivery_rate ??
        item?.vtugate_reliability ??
        item?.reliability ??
        item?.success_rate
    );
    const idSuffix = rowServiceId ? `${rowServiceId}_${providerPlanId}` : providerPlanId;
    parsedPlans.push({
      id: `vtug_${network.toLowerCase()}_${idSuffix}`,
      provider: 'vtugate',
      serviceId: rowServiceId || undefined,
      providerPlanId,
      idStatus: 'matched',
      network,
      type,
      subtype: type,
      size: sizeRaw,
      displayName: sizeRaw,
      sizeMb,
      validity,
      providerCost: price,
      vtugatePrice: price,
      sellingPrice: price,
      vtugateReliability: rel.tier,
      reliabilityLabel:
        typeof item?.delivery_comment === 'string' && item.delivery_comment.trim()
          ? item.delivery_comment.trim()
          : rel.label,
      reliabilityColor: rel.color,
      verifiedAt: nowIso,
      verifiedIn24h: true,
      isActive: item?.is_active !== false && item?.active !== false && item?.status !== 'disabled',
      updatedAt: nowIso,
    });
  }
  return parsedPlans;
}

export function registerVtugateRoutes(app: Express, deps: PlusOneDataRouteDeps) {
  const pbBase = deps.pocketbaseUpstream.replace(/\/+$/, '');
  let lastSeenSuToken: string | null = null;
  let schemaEnsured = false;
  let providersColReady = false;
  let providerLogsColReady = false;

  let cachedSettings: VtuProviderWidgetSettings | null = null;
  let cachedSettingsAt = 0;

  let lastBalanceSnapshot: {
    configured: boolean;
    online: boolean;
    balance: number | null;
    businessName?: string;
    email?: string;
    kycStatus?: string;
    virtualAccountsCount?: number;
    endpoint?: string;
    requestUrl?: string;
    httpStatus?: number | null;
    responseBody?: any;
    durationMs?: number;
    fetchedAt: string;
    message?: string;
  } | null = null;
  let lastWorkingPlansEndpoint: string | null = null;

  let lastPlusOneOnlineCheck: { online: boolean; checkedAt: number } | null = null;
  const initialDiskPlans = readLocalVtugatePlans();
  let cachedPlans: VtugateDataPlan[] | null = initialDiskPlans.plans.length
    ? initialDiskPlans.plans
    : null;
  let cachedPlansAt = 0;
  let lastSyncedAt: string | null = initialDiskPlans.syncedAt;
  let lastSyncError: string | null = null;
  let memoryLogs: VtugateProviderLogEntry[] = readLocalLogs();
  let nextAutoSyncAtIso = new Date(Date.now() + VTUGATE_AUTO_SYNC_INTERVAL_MS).toISOString();

  function rememberSuToken(tok: string | null) {
    if (tok && tok.length > 20) lastSeenSuToken = tok;
  }

  function computeTypeCounts(plans: VtugateDataPlan[]): Record<string, number> {
    const counts: Record<string, number> = {
      SME: 0,
      SME2: 0,
      Gifting: 0,
      DG: 0,
      Awoof: 0,
      'Data Share': 0,
    };
    for (const p of plans) {
      const t = normalizePlanType(p.type);
      counts[t] = (counts[t] || 0) + 1;
    }
    return counts;
  }

  function isSyncFresh(iso: string | null): boolean {
    if (!iso) return false;
    const ms = new Date(iso).getTime();
    if (!Number.isFinite(ms)) return false;
    return Date.now() - ms < VTUGATE_LIVE_SYNC_FRESH_MS;
  }

  function isVerifiedWithin24h(iso?: string | null): boolean {
    if (!iso) return false;
    const ms = new Date(iso).getTime();
    if (!Number.isFinite(ms)) return false;
    return Date.now() - ms <= TWENTY_FOUR_HOURS_MS;
  }

  async function ensureCollectionExists(
    tok: string,
    name: string,
    fields: Array<{ name: string; type: string; required?: boolean }>
  ): Promise<boolean> {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${tok}`,
    };
    try {
      const probe = await fetch(`${pbBase}/api/collections/${encodeURIComponent(name)}`, {
        method: 'GET',
        headers,
      });
      if (probe.ok) return true;
      if (probe.status !== 404) return false;

      const createRes = await fetch(`${pbBase}/api/collections`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name,
          type: 'base',
          fields,
          listRule: null,
          viewRule: null,
          createRule: null,
          updateRule: null,
          deleteRule: null,
        }),
      });
      return createRes.ok;
    } catch {
      return false;
    }
  }

  async function ensureVtugateSchema(suToken: string | null): Promise<void> {
    const tok = suToken || lastSeenSuToken;
    if (!tok) return;
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${tok}`,
    };

    if (!schemaEnsured) {
      const ensureCollectionFields = async (
        collection: string,
        needed: Array<{ name: string; type: string; required: boolean }>
      ) => {
        try {
          const res = await fetch(`${pbBase}/api/collections/${encodeURIComponent(collection)}`, {
            method: 'GET',
            headers,
          });
          if (!res.ok) return;
          const col = (await res.json()) as any;
          const keyName = Array.isArray(col?.fields) ? 'fields' : 'schema';
          const fields: any[] = Array.isArray(col?.[keyName]) ? [...col[keyName]] : [];
          let changed = false;
          for (const f of needed) {
            if (!fields.some((existing: any) => existing?.name === f.name)) {
              fields.push(f);
              changed = true;
            }
          }
          if (changed) {
            await fetch(`${pbBase}/api/collections/${encodeURIComponent(collection)}`, {
              method: 'PATCH',
              headers,
              body: JSON.stringify({ [keyName]: fields }),
            });
          }
        } catch {
          // Non-fatal
        }
      };

      await Promise.all([
        ensureCollectionFields('data_plans', [
          { name: 'provider', type: 'text', required: false },
          { name: 'vtugate_service_id', type: 'text', required: false },
          { name: 'vtugate_plan_id', type: 'text', required: false },
          { name: 'vtugate_price', type: 'number', required: false },
          { name: 'vtugate_reliability', type: 'text', required: false },
          { name: 'vtugate_verified_at', type: 'text', required: false },
          { name: 'vtugate_id_status', type: 'text', required: false },
        ]),
        ensureCollectionFields('transactions', [
          { name: 'provider_used', type: 'text', required: false },
        ]),
      ]);
      schemaEnsured = true;
    }

    if (!providersColReady) {
      providersColReady = await ensureCollectionExists(tok, 'providers', [
        { name: 'name', type: 'text', required: true },
        { name: 'mode', type: 'text', required: false },
        { name: 'base_url', type: 'text', required: false },
        { name: 'api_key_env', type: 'text', required: false },
        { name: 'api_key_masked', type: 'text', required: false },
        { name: 'api_key_configured', type: 'bool', required: false },
        { name: 'last_sync', type: 'text', required: false },
        { name: 'wallet_balance', type: 'number', required: false },
        { name: 'status', type: 'text', required: false },
        { name: 'updated_at', type: 'text', required: false },
      ]);
    }

    if (!providerLogsColReady) {
      providerLogsColReady = await ensureCollectionExists(tok, 'provider_logs', [
        { name: 'provider', type: 'text', required: true },
        { name: 'action', type: 'text', required: true },
        { name: 'method', type: 'text', required: false },
        { name: 'endpoint', type: 'text', required: false },
        { name: 'reference', type: 'text', required: false },
        { name: 'request', type: 'json', required: false },
        { name: 'response', type: 'json', required: false },
        { name: 'response_status', type: 'number', required: false },
        { name: 'duration_ms', type: 'number', required: false },
        { name: 'ok', type: 'bool', required: false },
        { name: 'error', type: 'text', required: false },
        { name: 'timestamp', type: 'text', required: false },
      ]);
    }
  }

  /**
   * Upserts the non-secret VTUGate record in PocketBase `providers` collection.
   * NEVER stores the raw VTUGATE_API_KEY in the database — references ENV name + masked last 4 only.
   */
  async function syncProviderRecordInPb(
    suToken: string | null,
    override?: { walletBalance?: number | null; lastSync?: string | null; status?: string }
  ): Promise<void> {
    const tok = suToken || lastSeenSuToken;
    if (!tok) return;
    await ensureVtugateSchema(tok);
    if (!providersColReady) return;

    const { rootUrl } = getValidatedVtugateUrls();
    const apiKey = getVtugateApiKey();
    const bal =
      override?.walletBalance !== undefined
        ? override.walletBalance
        : lastBalanceSnapshot?.balance ?? null;
    const syncIso = override?.lastSync !== undefined ? override.lastSync : lastSyncedAt;
    const status =
      override?.status ||
      (!apiKey ? 'unconfigured' : lastBalanceSnapshot?.online ? 'active' : 'offline');

    const payload = {
      name: 'vtugate',
      mode: 'managed',
      base_url: rootUrl,
      api_key_env: 'VTUGATE_API_KEY',
      api_key_masked: maskKeyLast4(apiKey),
      api_key_configured: Boolean(apiKey),
      last_sync: syncIso || '',
      wallet_balance: bal !== null && Number.isFinite(bal) ? bal : 0,
      status,
      updated_at: new Date().toISOString(),
    };

    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${tok}`,
    };
    try {
      const filter = encodeURIComponent(`name="vtugate"`);
      const res = await fetch(
        `${pbBase}/api/collections/providers/records?perPage=1&filter=${filter}`,
        { method: 'GET', headers }
      );
      if (res.ok) {
        const data = (await res.json()) as any;
        const existing = Array.isArray(data?.items) ? data.items[0] : null;
        if (existing?.id) {
          await fetch(
            `${pbBase}/api/collections/providers/records/${encodeURIComponent(existing.id)}`,
            { method: 'PATCH', headers, body: JSON.stringify(payload) }
          );
          return;
        }
      }
      await fetch(`${pbBase}/api/collections/providers/records`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
    } catch {
      // Non-fatal
    }
  }

  async function recordProviderLog(
    entry: Omit<VtugateProviderLogEntry, 'id' | 'timestamp' | 'provider'>,
    suToken: string | null
  ): Promise<void> {
    const full: VtugateProviderLogEntry = {
      id: `vlg_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      timestamp: new Date().toISOString(),
      provider: 'vtugate',
      ...entry,
      request: sanitizeForLog(entry.request),
      response: sanitizeForLog(entry.response),
    };
    memoryLogs = [full, ...memoryLogs].slice(0, MAX_LOGS);
    writeLocalLogs(memoryLogs);

    const tok = suToken || lastSeenSuToken;
    if (!tok) return;
    try {
      await ensureVtugateSchema(tok);
      if (!providerLogsColReady) return;
      await fetch(`${pbBase}/api/collections/provider_logs/records`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${tok}`,
        },
        body: JSON.stringify({
          provider: 'vtugate',
          action: full.action,
          method: full.method,
          endpoint: full.endpoint,
          reference: full.reference,
          request: full.request,
          response: full.response,
          response_status: full.responseStatus ?? 0,
          duration_ms: full.durationMs,
          ok: full.ok,
          error: full.error || '',
          timestamp: full.timestamp,
        }),
      });
    } catch {
      // local memory log already saved
    }
  }

  async function loadProviderSettings(suToken: string | null): Promise<VtuProviderWidgetSettings> {
    const now = Date.now();
    if (cachedSettings && now - cachedSettingsAt < 20_000) return cachedSettings;
    const tok = suToken || lastSeenSuToken;
    if (tok) {
      try {
        const filter = encodeURIComponent(
          `setting_key="${escapePbFilterLiteral(PROVIDER_SETTINGS_KEY)}"`
        );
        const res = await fetch(
          `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
          { method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${tok}` } }
        );
        if (res.ok) {
          const data = (await res.json()) as any;
          const row = Array.isArray(data?.items) ? data.items[0] : null;
          const val = row?.setting_value || row?.value || null;
          const parsed = typeof val === 'string' ? JSON.parse(val) : val;
          if (parsed && typeof parsed === 'object') {
            const loaded = normalizeSettings(parsed);
            cachedSettings = loaded;
            cachedSettingsAt = now;
            writeLocalSettings(loaded);
            return loaded;
          }
        }
      } catch {
        // fallback to local
      }
    }
    const local = readLocalSettings();
    cachedSettings = local;
    cachedSettingsAt = now;
    return local;
  }

  async function saveProviderSettings(
    settings: VtuProviderWidgetSettings,
    suToken: string | null
  ): Promise<void> {
    cachedSettings = settings;
    cachedSettingsAt = Date.now();
    writeLocalSettings(settings);

    const tok = suToken || lastSeenSuToken;
    if (!tok) return;
    try {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${tok}`,
      };
      const filter = encodeURIComponent(
        `setting_key="${escapePbFilterLiteral(PROVIDER_SETTINGS_KEY)}"`
      );
      const findRes = await fetch(
        `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
        { method: 'GET', headers }
      );
      if (findRes.ok) {
        const findData = (await findRes.json()) as any;
        const existing = Array.isArray(findData?.items) ? findData.items[0] : null;
        if (existing?.id) {
          await fetch(
            `${pbBase}/api/collections/easybuy_settings/records/${encodeURIComponent(existing.id)}`,
            {
              method: 'PATCH',
              headers,
              body: JSON.stringify({ setting_value: settings, updated_at: settings.updatedAt }),
            }
          );
          return;
        }
      }
      await fetch(`${pbBase}/api/collections/easybuy_settings/records`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          setting_key: PROVIDER_SETTINGS_KEY,
          setting_value: settings,
          updated_at: settings.updatedAt,
        }),
      });
    } catch {
      // local fallback persisted
    }
  }

  function mapPbRowToVtugatePlan(row: any): VtugateDataPlan | null {
    const provider = String(row?.provider || '').trim().toLowerCase();
    if (provider !== 'vtugate') return null;
    const network = normalizeNetwork(row?.network);
    if (!network) return null;
    const providerPlanId = String(row?.provider_plan_id ?? row?.providerPlanId ?? '').trim();
    if (!providerPlanId) return null;
    const rawPrice = Number(row?.vtugate_price ?? row?.selling_price ?? row?.provider_cost ?? 0);
    const vtugatePrice = roundNaira(rawPrice);
    if (!(vtugatePrice > 0)) return null;
    const costRaw = Number(row?.provider_cost ?? vtugatePrice);
    const providerCost = roundNaira(costRaw > 0 ? costRaw : vtugatePrice);
    const type = normalizePlanType(row?.type || row?.subtype || 'SME');
    const size = String(row?.display_name || row?.size || 'Data').trim();
    const rel = normalizeReliability(row?.vtugate_reliability);
    const rawIdStatus = String(row?.vtugate_id_status || 'unchecked').toLowerCase();
    const idStatus: VtugateIdStatus =
      rawIdStatus === 'invalid' || rawIdStatus === 'mismatch' || rawIdStatus === 'matched'
        ? rawIdStatus
        : 'unchecked';
    const verifiedAt = row?.vtugate_verified_at ? String(row.vtugate_verified_at) : null;

    return {
      id: String(row?.id || `vtug_${network}_${providerPlanId}`),
      pbRecordId: row?.id ? String(row.id) : undefined,
      provider: 'vtugate',
      serviceId: row?.vtugate_service_id ? String(row.vtugate_service_id).trim() : undefined,
      providerPlanId,
      idStatus,
      network,
      type,
      subtype: String(row?.subtype || type).trim() || type,
      size,
      displayName: size,
      sizeMb: Number(row?.size_mb || 0) || parseSizeToMb(size),
      validity: String(row?.validity || '30 Days').trim() || '30 Days',
      providerCost,
      vtugatePrice,
      sellingPrice: vtugatePrice,
      vtugateReliability: rel.tier,
      reliabilityLabel: rel.label,
      reliabilityColor: rel.color,
      verifiedAt,
      verifiedIn24h: isVerifiedWithin24h(verifiedAt),
      isActive: row?.is_active !== false,
      updatedAt: String(row?.updated_at || row?.updated || new Date().toISOString()),
    };
  }

  function sortVtugatePlans(list: VtugateDataPlan[]): VtugateDataPlan[] {
    const netOrder: Record<PlusOneNetwork, number> = { MTN: 1, Airtel: 2, Glo: 3, '9mobile': 4 };
    return [...list].sort((a, b) => {
      const na = netOrder[a.network] ?? 9;
      const nb = netOrder[b.network] ?? 9;
      if (na !== nb) return na - nb;
      const tc = a.type.localeCompare(b.type);
      if (tc !== 0) return tc;
      if (a.sizeMb !== b.sizeMb) return a.sizeMb - b.sizeMb;
      return a.vtugatePrice - b.vtugatePrice;
    });
  }

  async function loadVtugatePlans(
    suToken: string | null,
    forceRefresh = false
  ): Promise<VtugateDataPlan[]> {
    const now = Date.now();
    if (!forceRefresh && cachedPlans !== null && now - cachedPlansAt < 30_000) {
      return cachedPlans.map((p) => ({ ...p, verifiedIn24h: isVerifiedWithin24h(p.verifiedAt) }));
    }
    const tok = suToken || lastSeenSuToken;
    if (tok) {
      try {
        const filter = encodeURIComponent(`provider="vtugate"`);
        const all: VtugateDataPlan[] = [];
        for (let page = 1; page <= 5; page++) {
          const res = await fetch(
            `${pbBase}/api/collections/data_plans/records?page=${page}&perPage=200&filter=${filter}`,
            { method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${tok}` } }
          );
          if (!res.ok) break;
          const data = (await res.json()) as any;
          const items = Array.isArray(data?.items) ? data.items : [];
          for (const row of items) {
            const mapped = mapPbRowToVtugatePlan(row);
            if (mapped) all.push(mapped);
          }
          if (items.length < 200 || page >= Number(data?.totalPages || 1)) break;
        }
        const sorted = sortVtugatePlans(all);
        cachedPlans = sorted;
        cachedPlansAt = now;
        if (sorted.length > 0) {
          const newest = sorted.reduce(
            (acc, item) => (item.updatedAt > acc ? item.updatedAt : acc),
            ''
          );
          if (newest) lastSyncedAt = newest;
          writeLocalVtugatePlans(sorted, lastSyncedAt || new Date().toISOString());
        }
        return sorted;
      } catch {
        // fallback below
      }
    }
    const local = readLocalVtugatePlans();
    if (local.syncedAt && !lastSyncedAt) lastSyncedAt = local.syncedAt;
    cachedPlans = local.plans;
    cachedPlansAt = now;
    return local.plans.map((p) => ({ ...p, verifiedIn24h: isVerifiedWithin24h(p.verifiedAt) }));
  }

  async function fetchLiveVtugateBalance(
    timeoutMs = 12000,
    suToken: string | null = null,
    logAction: 'get_balance' | 'test_connection' | null = null
  ) {
    const apiKey = getVtugateApiKey();
    const fetchedAt = new Date().toISOString();
    const started = Date.now();
    const candidateBases = getVtugateCandidateApiV1Urls();
    const primaryUrl = `${candidateBases[0]}/accountdetails`;

    if (!apiKey) {
      const snap = {
        configured: false,
        online: false,
        balance: null,
        endpoint: primaryUrl,
        requestUrl: primaryUrl,
        httpStatus: null as number | null,
        responseBody: null as any,
        durationMs: 0,
        fetchedAt,
        message: 'VTUGate API key not configured on server (set VTUGATE_API_KEY).',
      };
      lastBalanceSnapshot = snap;
      return snap;
    }

    // Official VTUGate Docs (https://vtugate.com/docs):
    // POST https://api.vtugate.com/api/v1/accountdetails
    // Headers: Authorization: Bearer {VTUGATE_API_KEY}, Content-Type: application/x-www-form-urlencoded
    // Body: empty (no params)
    const url = primaryUrl;
    const resp = await vtugatePostForm(url, {}, apiKey, timeoutMs);
    const durationMs = Date.now() - started;
    const safeResponseBody = sanitizeForLog(resp.data ?? { raw: resp.rawText || resp.error || '' });

    const acct = resp.data?.data && typeof resp.data.data === 'object' ? resp.data.data : resp.data;
    const rawBal =
      acct?.wallet_balance ?? acct?.balance ?? resp.data?.wallet_balance ?? resp.data?.balance ?? null;
    const balNum = rawBal !== null && rawBal !== '' ? roundNaira(Number(rawBal)) : null;
    const hasValidBalance = balNum !== null && Number.isFinite(balNum);
    const businessName = typeof acct?.business_name === 'string' ? acct.business_name.trim() : undefined;
    const email = typeof acct?.email === 'string' ? acct.email.trim() : undefined;
    const kycStatus = typeof acct?.kyc_status === 'string' ? acct.kyc_status.trim() : undefined;
    const virtualAccountsCount = Array.isArray(acct?.virtual_accounts)
      ? acct.virtual_accounts.length
      : undefined;

    if (resp.ok && (resp.data?.status === true || resp.data?.success === true || hasValidBalance)) {
      const snap = {
        configured: true,
        online: true,
        balance: hasValidBalance ? balNum : lastBalanceSnapshot?.balance ?? null,
        businessName,
        email,
        kycStatus,
        virtualAccountsCount,
        endpoint: url,
        requestUrl: url,
        httpStatus: resp.status,
        responseBody: safeResponseBody,
        durationMs,
        fetchedAt,
        message: hasValidBalance
          ? `Connected to ${businessName || 'VTUGate'} (Balance: ₦${balNum.toLocaleString('en-NG', {
              minimumFractionDigits: 2,
            })})`
          : `Connected to ${businessName || 'VTUGate'} (POST ${url} returned HTTP ${resp.status}).`,
      };
      lastBalanceSnapshot = snap;
      console.log(
        `[VTUGate] POST ${url} -> HTTP ${resp.status} (${durationMs}ms) body=${JSON.stringify(safeResponseBody)}`
      );
      if (logAction) {
        await recordProviderLog(
          {
            action: logAction,
            method: 'POST',
            endpoint: url,
            reference: `${logAction === 'test_connection' ? 'TEST' : 'BAL'}-${Date.now()}`,
            request: { url, method: 'POST', contentType: 'application/x-www-form-urlencoded', body: {} },
            responseStatus: resp.status,
            response: safeResponseBody,
            durationMs,
            ok: true,
          },
          suToken
        );
      }
      void syncProviderRecordInPb(suToken, {
        walletBalance: hasValidBalance ? balNum : null,
        status: 'active',
      });
      return snap;
    }

    const errMsg =
      resp.status === 401 || resp.status === 403
        ? extractMessageFromBody(resp.data, 'Invalid VTUGate API key (check sk_live_... key).')
        : resp.error || extractMessageFromBody(resp.data, `VTUGate returned HTTP ${resp.status ?? 'ERR'}`);

    console.warn(
      `[VTUGate] POST ${url} FAILED -> HTTP ${resp.status ?? 'TIMEOUT'} (${durationMs}ms) body=${JSON.stringify(safeResponseBody)}`
    );

    const snap = {
      configured: true,
      online: false,
      balance: lastBalanceSnapshot?.balance ?? null,
      businessName: lastBalanceSnapshot?.businessName,
      email: lastBalanceSnapshot?.email,
      kycStatus: lastBalanceSnapshot?.kycStatus,
      virtualAccountsCount: lastBalanceSnapshot?.virtualAccountsCount,
      endpoint: url,
      requestUrl: url,
      httpStatus: resp.status,
      responseBody: safeResponseBody,
      durationMs,
      fetchedAt,
      message: errMsg,
    };
    lastBalanceSnapshot = snap;

    if (logAction || resp.status === 401 || resp.status === 403 || resp.status === 404) {
      await recordProviderLog(
        {
          action: logAction || 'get_balance',
          method: 'POST',
          endpoint: url,
          reference: `${logAction === 'test_connection' ? 'TEST' : 'BAL'}-${Date.now()}`,
          request: { url, method: 'POST', contentType: 'application/x-www-form-urlencoded', body: {} },
          responseStatus: resp.status,
          response: safeResponseBody,
          durationMs,
          ok: false,
          error: errMsg,
        },
        suToken
      );
    }
    return snap;
  }

  async function checkPlusOneOnlineStatus(): Promise<boolean> {
    const now = Date.now();
    if (lastPlusOneOnlineCheck && now - lastPlusOneOnlineCheck.checkedAt < PLUSONE_PING_CACHE_TTL_MS) {
      return lastPlusOneOnlineCheck.online;
    }
    const base = String(process.env.PLUSONE_BASE_URL || 'https://plusonedata.com')
      .trim()
      .replace(/\/+$/, '');
    let online = false;
    try {
      const parsed = new URL(base);
      if (
        parsed.protocol === 'https:' &&
        (parsed.hostname === 'plusonedata.com' || parsed.hostname.endsWith('.plusonedata.com'))
      ) {
        const resp = await fetchWithTimeout(`${parsed.origin}/`, { method: 'GET' }, 4500);
        online = resp.status !== null && resp.status < 500;
      }
    } catch {
      online = false;
    }
    lastPlusOneOnlineCheck = { online, checkedAt: now };
    return online;
  }

  /**
   * Official VTUGate Docs (https://vtugate.com/docs):
   * Step 1: POST https://api.vtugate.com/api/v1/fetchservices with body service_type=data
   * Step 2: For each returned data service_id, POST https://api.vtugate.com/api/v1/fetchdataplans
   *         with body service_id={service_id}
   * Each plan returns code, name, price, face_value, network_name, service_id, size_mb, validity_days,
   * delivery_rate, delivery_comment.
   */
  async function fetchLiveVtugatePlansFromApi(timeoutMs = 15000) {
    const apiKey = getVtugateApiKey();
    const { apiV1Url } = getValidatedVtugateUrls();
    const servicesUrl = `${apiV1Url}/fetchservices`;
    const plansUrl = `${apiV1Url}/fetchdataplans`;
    const started = Date.now();

    if (!apiKey) {
      return {
        ok: false,
        configured: false,
        url: servicesUrl,
        requestUrl: servicesUrl,
        workingEndpoint: null as string | null,
        triedEndpoints: [] as Array<{
          url: string;
          status: number | null;
          params?: Record<string, string>;
          error?: string;
          responseBody?: any;
        }>,
        status: null as number | null,
        durationMs: 0,
        livePlans: [] as VtugateDataPlan[],
        rawData: null as any,
        error: 'VTUGate API key is not configured on server (set VTUGATE_API_KEY).',
      };
    }

    const triedEndpoints: Array<{
      url: string;
      status: number | null;
      params?: Record<string, string>;
      error?: string;
      responseBody?: any;
    }> = [];

    // Step 1: Fetch available data services
    const svcResp = await vtugatePostForm(servicesUrl, { service_type: 'data' }, apiKey, timeoutMs);
    const safeSvcBody = sanitizeForLog(svcResp.data ?? { raw: svcResp.rawText || svcResp.error || '' });
    triedEndpoints.push({
      url: servicesUrl,
      status: svcResp.status,
      params: { service_type: 'data' },
      error: svcResp.ok ? undefined : svcResp.error || extractMessageFromBody(svcResp.data, `HTTP ${svcResp.status ?? 'ERR'}`),
      responseBody: safeSvcBody,
    });
    console.log(
      `[VTUGate] POST ${servicesUrl} (service_type=data) -> HTTP ${svcResp.status ?? 'ERR'} body=${JSON.stringify(safeSvcBody)}`
    );

    if (!svcResp.ok || svcResp.data?.status === false) {
      const errMsg =
        svcResp.error ||
        extractMessageFromBody(svcResp.data, `VTUGate fetchservices returned HTTP ${svcResp.status ?? 'ERR'}`);
      return {
        ok: false,
        configured: true,
        url: servicesUrl,
        requestUrl: servicesUrl,
        workingEndpoint: null as string | null,
        triedEndpoints,
        status: svcResp.status,
        durationMs: Date.now() - started,
        livePlans: [] as VtugateDataPlan[],
        rawData: safeSvcBody,
        error: errMsg,
      };
    }

    const servicesRaw: any[] = Array.isArray(svcResp.data?.data) ? svcResp.data.data : [];
    const dataServices = servicesRaw.filter((s) => s && s.service_id !== undefined && s.service_id !== null && String(s.service_id).trim() !== '');

    if (dataServices.length === 0) {
      return {
        ok: false,
        configured: true,
        url: servicesUrl,
        requestUrl: servicesUrl,
        workingEndpoint: null as string | null,
        triedEndpoints,
        status: svcResp.status,
        durationMs: Date.now() - started,
        livePlans: [] as VtugateDataPlan[],
        rawData: safeSvcBody,
        error: 'VTUGate fetchservices returned 0 data services.',
      };
    }

    // Step 2: Fetch plans for every data service_id
    const nowIso = new Date().toISOString();
    const dedupedPlans = new Map<string, VtugateDataPlan>();
    let lastPlanStatus: number | null = svcResp.status;
    let lastPlanRawBody: any = null;
    let lastPlanError: string | undefined;

    for (const svc of dataServices) {
      const svcId = String(svc.service_id).trim();
      const svcNetwork = normalizeNetwork(svc.network_name ?? svc.network ?? svc.telco);
      const svcType = svc.data_type ? String(svc.data_type).trim() : undefined;
      const resp = await vtugatePostForm(plansUrl, { service_id: svcId }, apiKey, timeoutMs);
      const safeBody = sanitizeForLog(resp.data ?? { raw: resp.rawText || resp.error || '' });
      lastPlanStatus = resp.status;
      lastPlanRawBody = safeBody;

      const parsed = resp.ok
        ? parseRawVtugatePlans(resp.data, nowIso, {
            serviceId: svcId,
            network: svcNetwork,
            dataType: svcType,
          })
        : [];

      const stepErr = !resp.ok || resp.data?.status === false
        ? resp.error || extractMessageFromBody(resp.data, `HTTP ${resp.status ?? 'ERR'}`)
        : undefined;
      if (stepErr) lastPlanError = stepErr;

      triedEndpoints.push({
        url: plansUrl,
        status: resp.status,
        params: { service_id: svcId },
        error: stepErr,
        responseBody: resp.ok && parsed.length > 0 ? { status: resp.data?.status, plansCount: parsed.length } : safeBody,
      });

      console.log(
        `[VTUGate] POST ${plansUrl} (service_id=${svcId}) -> HTTP ${resp.status ?? 'ERR'} plans=${parsed.length}${stepErr ? ` err=${stepErr}` : ''}`
      );

      for (const p of parsed) {
        const key = `${p.network.toLowerCase()}|${p.serviceId || ''}|${p.providerPlanId}`;
        if (!dedupedPlans.has(key)) dedupedPlans.set(key, p);
      }

      if (resp.status === 401 || resp.status === 403) break;
    }

    const livePlans = Array.from(dedupedPlans.values());
    if (livePlans.length > 0) {
      lastWorkingPlansEndpoint = plansUrl;
      return {
        ok: true,
        configured: true,
        url: plansUrl,
        requestUrl: plansUrl,
        workingEndpoint: plansUrl,
        triedEndpoints,
        status: 200,
        durationMs: Date.now() - started,
        livePlans,
        rawData: {
          servicesCount: dataServices.length,
          plansCount: livePlans.length,
          sample: livePlans.slice(0, 3),
        },
        error: undefined,
      };
    }

    return {
      ok: false,
      configured: true,
      url: plansUrl,
      requestUrl: plansUrl,
      workingEndpoint: null as string | null,
      triedEndpoints,
      status: lastPlanStatus,
      durationMs: Date.now() - started,
      livePlans: [] as VtugateDataPlan[],
      rawData: lastPlanRawBody || safeSvcBody,
      error:
        lastPlanError ||
        `VTUGate POST ${plansUrl} returned 0 valid data plans across ${dataServices.length} service(s).`,
    };
  }

  async function executeVtugateSync(suToken: string | null) {
    const tok = suToken || lastSeenSuToken;
    if (tok) rememberSuToken(tok);
    await ensureVtugateSchema(tok);

    const live = await fetchLiveVtugatePlansFromApi(VTUGATE_TIMEOUT_MS);
    const syncRef = `VG-SYNC-${Date.now()}`;

    await recordProviderLog(
      {
        action: 'sync_plans',
        method: 'POST',
        endpoint: live.url,
        reference: syncRef,
        request: {
          url: live.url,
          method: 'POST',
          mode: 'managed',
          contentType: 'application/x-www-form-urlencoded',
          triedEndpoints: live.triedEndpoints,
        },
        responseStatus: live.status,
        response: live.ok
          ? {
              workingEndpoint: live.workingEndpoint,
              plansCount: live.livePlans.length,
              sample: live.livePlans.slice(0, 3),
            }
          : live.rawData || { error: live.error, triedEndpoints: live.triedEndpoints },
        durationMs: live.durationMs,
        ok: live.ok && live.livePlans.length > 0,
        error: live.error,
      },
      tok
    );

    if (!live.configured) {
      return {
        httpStatus: 400,
        body: {
          success: false,
          configured: false,
          requestUrl: live.requestUrl,
          httpStatus: null,
          responseBody: null,
          message: live.error,
        },
      };
    }

    if (!live.ok || live.livePlans.length === 0) {
      lastSyncError = live.error || 'Sync failed.';
      await syncProviderRecordInPb(tok, { status: 'offline' });
      return {
        httpStatus: live.status && live.status >= 400 ? live.status : 502,
        body: {
          success: false,
          configured: true,
          endpoint: live.url,
          requestUrl: live.requestUrl,
          httpStatus: live.status,
          responseBody: live.rawData,
          triedEndpoints: live.triedEndpoints,
          plansCount: cachedPlans?.length ?? 0,
          message: `${live.error || 'Could not sync VTUGate plans.'} Previous VTUGate plans preserved.`,
        },
      };
    }

    const nowIso = new Date().toISOString();
    let inserted = 0;
    let updated = 0;
    const parsedPlans = live.livePlans;

    if (tok) {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${tok}`,
      };
      const existing = await loadVtugatePlans(tok, true);
      const existingByKey = new Map<string, VtugateDataPlan>();
      for (const ex of existing) {
        existingByKey.set(`${ex.network.toLowerCase()}|${ex.serviceId || ''}|${ex.providerPlanId}`, ex);
        // Fallback index for legacy rows synced without service_id
        if (!ex.serviceId) {
          existingByKey.set(`${ex.network.toLowerCase()}|${ex.providerPlanId}`, ex);
        }
      }

      const BATCH = 10;
      for (let i = 0; i < parsedPlans.length; i += BATCH) {
        const chunk = parsedPlans.slice(i, i + BATCH);
        await Promise.all(
          chunk.map(async (p) => {
            const payload = {
              provider: 'vtugate',
              network: p.network,
              type: p.type,
              subtype: p.subtype,
              size: p.size,
              display_name: p.displayName,
              size_mb: p.sizeMb,
              validity: p.validity,
              vtugate_service_id: p.serviceId || '',
              provider_plan_id: p.providerPlanId,
              vtugate_plan_id: p.providerPlanId,
              provider_cost: p.providerCost,
              selling_price: p.vtugatePrice,
              vtugate_price: p.vtugatePrice,
              vtugate_reliability: p.vtugateReliability,
              vtugate_verified_at: nowIso,
              vtugate_id_status: 'matched',
              is_active: p.isActive,
              updated_at: nowIso,
            };
            const match =
              existingByKey.get(`${p.network.toLowerCase()}|${p.serviceId || ''}|${p.providerPlanId}`) ||
              existingByKey.get(`${p.network.toLowerCase()}|${p.providerPlanId}`);
            try {
              if (match?.pbRecordId) {
                const patchRes = await fetch(
                  `${pbBase}/api/collections/data_plans/records/${encodeURIComponent(match.pbRecordId)}`,
                  { method: 'PATCH', headers, body: JSON.stringify(payload) }
                );
                if (patchRes.ok) {
                  p.id = match.pbRecordId;
                  p.pbRecordId = match.pbRecordId;
                  updated++;
                }
              } else {
                const createRes = await fetch(`${pbBase}/api/collections/data_plans/records`, {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({ ...payload, created_at: nowIso }),
                });
                if (createRes.ok) {
                  const created = (await createRes.json().catch(() => null)) as any;
                  if (created?.id) {
                    p.id = String(created.id);
                    p.pbRecordId = String(created.id);
                  }
                  inserted++;
                }
              }
            } catch {
              // continue
            }
          })
        );
      }
    }

    const sorted = sortVtugatePlans(parsedPlans);
    cachedPlans = sorted;
    cachedPlansAt = Date.now();
    lastSyncedAt = nowIso;
    lastSyncError = null;
    writeLocalVtugatePlans(sorted, nowIso);
    await syncProviderRecordInPb(tok, { lastSync: nowIso, status: 'active' });

    return {
      httpStatus: 200,
      body: {
        success: true,
        configured: true,
        requestUrl: live.requestUrl,
        httpStatus: live.status,
        responseBody: live.rawData,
        workingEndpoint: live.workingEndpoint,
        triedEndpoints: live.triedEndpoints,
        plansCount: sorted.length,
        inserted,
        updated,
        syncedAt: nowIso,
        isLiveSynced: true,
        typeCounts: computeTypeCounts(sorted),
        nextAutoSyncAt: nextAutoSyncAtIso,
        plans: sorted,
        message: `Synced ${sorted.length} VTUGate plans via POST ${live.workingEndpoint} (${inserted} new, ${updated} updated).`,
      },
    };
  }

  // ==================== 1. PUBLIC NON-SECRET PROVIDER STATUS ====================

  app.get('/api/providers/status', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const settings = await loadProviderSettings(suToken);
      const [plusOneOnline, vtuPlans] = await Promise.all([
        checkPlusOneOnlineStatus(),
        loadVtugatePlans(suToken),
      ]);

      const vtugateConfigured = Boolean(getVtugateApiKey());
      let vtuBalSnap = lastBalanceSnapshot;
      if (
        vtugateConfigured &&
        (!vtuBalSnap || Date.now() - new Date(vtuBalSnap.fetchedAt).getTime() > 60_000)
      ) {
        // Fast 5s timeout so Buy Data screen never hangs!
        vtuBalSnap = await fetchLiveVtugateBalance(VTUGATE_STATUS_FAST_TIMEOUT_MS, suToken);
      }

      const vtuBalance = vtugateConfigured ? (vtuBalSnap?.balance ?? null) : null;
      const vtuBalanceHealthy =
        vtuBalance !== null &&
        Number.isFinite(vtuBalance) &&
        vtuBalance > VTUGATE_HEALTHY_BALANCE_THRESHOLD;

      const widgetVisible = settings.vtugateEnabled && settings.vtugateAllowSales;

      res.status(200).json({
        success: true,
        plusonedata: {
          enabled: settings.plusonedataEnabled,
          online: plusOneOnline,
          label: 'PlusOneData - Fast Delivery',
        },
        vtugate: {
          enabled: widgetVisible,
          widgetVisible: settings.vtugateEnabled,
          allowSales: settings.vtugateAllowSales,
          hideRiskyPlans: settings.vtugateHideRiskyPlans,
          autoSyncEnabled: settings.vtugateAutoSyncEnabled,
          strict24hOnly: settings.vtugateStrict24hOnly,
          configured: vtugateConfigured,
          online: vtugateConfigured ? Boolean(vtuBalSnap?.online) : false,
          balance: vtuBalance,
          balanceHealthy: vtuBalanceHealthy,
          balanceThreshold: VTUGATE_HEALTHY_BALANCE_THRESHOLD,
          label: 'VTUGate - Managed Mode',
          lastSyncedAt,
          isLiveSynced: isSyncFresh(lastSyncedAt),
          lastSyncError,
          plansCount: vtuPlans.filter((p) => p.isActive).length,
          message: vtugateConfigured
            ? vtuBalSnap?.message || ''
            : 'VTUGate API key not configured on server.',
        },
        updatedAt: settings.updatedAt,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Could not fetch provider statuses.',
      });
    }
  });

  // ==================== 2. GET /api/vtugate/data/plans (PUBLIC APP WIDGET) ====================

  app.get('/api/vtugate/data/plans', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      if (suToken) rememberSuToken(suToken);
      const settings = await loadProviderSettings(suToken);
      const networkFilter = normalizeNetwork(req.query.network);
      const includeInactive = String(req.query.includeInactive || '') === '1';

      const allPlans = await loadVtugatePlans(suToken);
      const filtered = allPlans.filter((p) => {
        if (!includeInactive && !p.isActive) return false;
        if (!includeInactive && settings.vtugateHideRiskyPlans && p.vtugateReliability === 'frequent_issues') {
          return false;
        }
        if (!includeInactive && settings.vtugateStrict24hOnly && !isVerifiedWithin24h(p.verifiedAt)) {
          return false;
        }
        if (networkFilter && p.network !== networkFilter) return false;
        return true;
      });

      res.status(200).json({
        success: true,
        provider: 'vtugate',
        mode: 'managed',
        enabled: settings.vtugateEnabled && settings.vtugateAllowSales,
        hideRiskyPlans: settings.vtugateHideRiskyPlans,
        strict24hOnly: settings.vtugateStrict24hOnly,
        configured: Boolean(getVtugateApiKey()),
        lastSyncedAt,
        isLiveSynced: isSyncFresh(lastSyncedAt),
        nextAutoSyncAt: nextAutoSyncAtIso,
        autoSyncIntervalMinutes: 30,
        plansCount: filtered.length,
        typeCounts: computeTypeCounts(filtered),
        plans: filtered,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        plans: [],
        message: err?.message || 'Could not load VTUGate plans.',
      });
    }
  });

  // ==================== 3. POST /api/vtugate/data/buy (MANAGED MODE ONLY, NO FAILOVER) ====================

  app.post('/api/vtugate/data/buy', async (req: Request, res: Response) => {
    const authUser = await deps.resolveAuthenticatedPbUser(req);
    if (!authUser) {
      res.status(401).json({
        success: false,
        code: 'AUTH_REQUIRED',
        message: 'Please sign in to buy data via VTUGate.',
      });
      return;
    }
    if (authUser.isFrozen) {
      res.status(403).json({
        success: false,
        code: 'ACCOUNT_FROZEN',
        message: 'Your account is currently restricted.',
      });
      return;
    }

    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    await ensureVtugateSchema(suToken);

    const settings = await loadProviderSettings(suToken);
    if (!settings.vtugateEnabled || !settings.vtugateAllowSales) {
      res.status(503).json({
        success: false,
        code: 'PROVIDER_DISABLED',
        message: 'VTUGate Managed Mode sales are currently turned OFF by Admin.',
      });
      return;
    }

    const apiKey = getVtugateApiKey();
    if (!apiKey) {
      res.status(503).json({
        success: false,
        code: 'VTUGATE_NOT_CONFIGURED',
        message: 'VTUGate API key is not configured on the server yet. Please contact Admin.',
      });
      return;
    }

    const phoneInfo = normalizeNigerianPhone(req.body?.phone);
    if (!phoneInfo.valid) {
      res.status(400).json({
        success: false,
        code: 'INVALID_PHONE',
        message: 'Enter a valid 11-digit Nigerian phone number (e.g. 08012345678).',
      });
      return;
    }

    const requestedPlanId = String(req.body?.planId ?? req.body?.id ?? '').trim();
    const requestedProviderPlanId = String(
      req.body?.providerPlanId ?? req.body?.plan_id ?? ''
    ).trim();
    if (!requestedPlanId && !requestedProviderPlanId) {
      res.status(400).json({
        success: false,
        code: 'INVALID_PLAN',
        message: 'Please select a valid VTUGate data plan.',
      });
      return;
    }

    const vtugatePlans = await loadVtugatePlans(suToken);
    const selectedPlan = vtugatePlans.find(
      (p) =>
        p.isActive &&
        ((requestedPlanId && (p.id === requestedPlanId || p.pbRecordId === requestedPlanId)) ||
          (requestedProviderPlanId && p.providerPlanId === requestedProviderPlanId))
    );

    if (!selectedPlan) {
      res.status(404).json({
        success: false,
        code: 'PLAN_NOT_FOUND',
        message: 'Selected VTUGate plan was not found or is inactive. Please refresh plans.',
      });
      return;
    }

    const amount = roundNaira(selectedPlan.vtugatePrice);
    if (!(amount > 0)) {
      res.status(400).json({
        success: false,
        code: 'INVALID_AMOUNT',
        message: 'Selected VTUGate plan has an invalid price.',
      });
      return;
    }

    const reference = resolveVtugateReference(req.body?.reference);
    const pbHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${suToken || authUser.token}`,
    };

    // Idempotency check
    try {
      const refFilter = encodeURIComponent(`reference="${escapePbFilterLiteral(reference)}"`);
      const dupRes = await fetch(
        `${pbBase}/api/collections/transactions/records?perPage=1&filter=${refFilter}`,
        { method: 'GET', headers: pbHeaders }
      );
      if (dupRes.ok) {
        const dupData = (await dupRes.json()) as any;
        const existingTx = Array.isArray(dupData?.items) ? dupData.items[0] : null;
        if (existingTx) {
          const stLow = String(existingTx.status || '').toLowerCase();
          res.status(200).json({
            success: stLow === 'completed' || stLow === 'successful' || stLow === 'success',
            duplicate: true,
            provider: 'vtugate',
            providerUsed: 'vtugate',
            reference,
            status: stLow.includes('fail') ? 'failed' : stLow.includes('pend') ? 'pending' : 'success',
            transactionId: existingTx.id,
            message: 'Duplicate reference detected; existing transaction returned.',
          });
          return;
        }
      }
    } catch {
      // continue
    }

    // Authoritative wallet balance check
    const balState = await deps.getServerUserMainBalance(authUser.id, suToken, authUser.token);
    const preDebitBalance = roundNaira(balState.balance);
    if (preDebitBalance < amount) {
      res.status(400).json({
        success: false,
        code: 'INSUFFICIENT_FUNDS',
        newBalance: preDebitBalance,
        message: 'Insufficient Funds',
      });
      return;
    }

    const postDebitBalance = Math.max(0, roundNaira(preDebitBalance - amount));
    const nowIso = new Date().toISOString();
    const txPayload = {
      user_id: authUser.id,
      user_phone: authUser.phone || '',
      type: 'data',
      category: 'data',
      receipt_type: 'vtu',
      provider_used: 'vtugate',
      network: selectedPlan.network,
      phone: phoneInfo.local11,
      plan: `${selectedPlan.size} ${selectedPlan.type}`,
      method: 'Naznet Wallet • VTUGate (Managed)',
      service: `${selectedPlan.network} ${selectedPlan.size} Data`,
      details: `${selectedPlan.network} ${selectedPlan.size} (${selectedPlan.type}) to ${phoneInfo.local11} | Ref: ${reference} [PENDING]`,
      amount,
      provider_cost: selectedPlan.providerCost,
      profit: roundNaira(amount - selectedPlan.providerCost),
      status: 'pending',
      reference,
      metadata: {
        receipt_type: 'vtu',
        provider: 'VTUGate (Managed)',
        provider_used: 'vtugate',
        vtugate_plan_id: selectedPlan.providerPlanId,
        network: selectedPlan.network,
        phone: phoneInfo.local11,
        plan_size: selectedPlan.size,
        plan_type: selectedPlan.type,
        validity: selectedPlan.validity,
        wallet_balance_before: preDebitBalance,
        wallet_balance_after: postDebitBalance,
      },
      created_at: nowIso,
    };

    const createTxRes = await fetch(`${pbBase}/api/collections/transactions/records`, {
      method: 'POST',
      headers: pbHeaders,
      body: JSON.stringify(txPayload),
    });
    if (!createTxRes.ok) {
      res.status(500).json({
        success: false,
        code: 'TX_CREATE_FAILED',
        message: 'Could not initialize VTUGate transaction record. Wallet was not debited.',
      });
      return;
    }
    const createdTx = (await createTxRes.json()) as any;
    const txId = String(createdTx?.id || '');

    await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(authUser.id)}`, {
      method: 'PATCH',
      headers: pbHeaders,
      body: JSON.stringify({ wallet_balance: postDebitBalance }),
    }).catch(() => undefined);

    if (!selectedPlan.serviceId) {
      await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(authUser.id)}`, {
        method: 'PATCH',
        headers: pbHeaders,
        body: JSON.stringify({ wallet_balance: preDebitBalance }),
      }).catch(() => undefined);
      if (txId) {
        await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
          method: 'PATCH',
          headers: pbHeaders,
          body: JSON.stringify({
            status: 'failed',
            details: `${selectedPlan.network} ${selectedPlan.size} (${selectedPlan.type}) to ${phoneInfo.local11} | Ref: ${reference} | FAILED: Missing VTUGate service_id (re-sync plans)`,
          }),
        }).catch(() => undefined);
      }
      res.status(400).json({
        success: false,
        code: 'MISSING_SERVICE_ID',
        provider: 'vtugate',
        providerUsed: 'vtugate',
        refunded: true,
        newBalance: preDebitBalance,
        message: 'VTUGate plan is missing service_id. Please ask Admin to re-sync VTUGate plans.',
      });
      return;
    }

    // Official VTUGate Docs (https://vtugate.com/docs):
    // POST https://api.vtugate.com/api/v1/buydata (application/x-www-form-urlencoded)
    // Required: service_id, phone_number, amount, plan_code; Optional: client_reference
    const { apiV1Url } = getValidatedVtugateUrls();
    const buyUrl = `${apiV1Url}/buydata`;
    const reqBody = {
      service_id: selectedPlan.serviceId,
      phone_number: phoneInfo.local11,
      amount: String(amount),
      plan_code: selectedPlan.providerPlanId,
      client_reference: reference,
    };
    const started = Date.now();
    const providerResp = await vtugatePostForm(buyUrl, reqBody, apiKey, VTUGATE_TIMEOUT_MS);

    const respStatusBool =
      providerResp.data?.status === true ||
      providerResp.data?.success === true ||
      providerResp.data?.data?.provider_status === true;
    const respStatusStr = String(
      providerResp.data?.data?.transaction_status ??
        providerResp.data?.data?.status ??
        (typeof providerResp.data?.status === 'string' ? providerResp.data.status : '')
    )
      .trim()
      .toLowerCase();
    const isSuccess =
      providerResp.ok &&
      ((respStatusBool && respStatusStr !== 'pending' && respStatusStr !== 'processing' && respStatusStr !== 'failed') ||
        respStatusStr === 'success' ||
        respStatusStr === 'successful' ||
        respStatusStr === 'completed' ||
        respStatusStr === 'delivered');
    const isPending =
      !isSuccess &&
      providerResp.ok &&
      (respStatusStr === 'pending' || respStatusStr === 'processing');

    await recordProviderLog(
      {
        action: 'buy_data',
        method: 'POST',
        endpoint: buyUrl,
        reference,
        request: { ...reqBody, network: selectedPlan.network, planSize: selectedPlan.size, amount },
        responseStatus: providerResp.status,
        response: providerResp.data || { error: providerResp.error },
        durationMs: Date.now() - started,
        ok: isSuccess || isPending,
        error: isSuccess || isPending ? undefined : providerResp.error || extractMessageFromBody(providerResp.data, 'Rejected'),
      },
      suToken
    );

    if (isSuccess) {
      const okMsg = 'Delivered via VTUGate';
      if (txId) {
        await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
          method: 'PATCH',
          headers: pbHeaders,
          body: JSON.stringify({
            status: 'completed',
            type: 'data',
            receipt_type: 'vtu',
            provider_used: 'vtugate',
            details: `${selectedPlan.network} ${selectedPlan.size} (${selectedPlan.type}) to ${phoneInfo.local11} | Ref: ${reference} | ${okMsg}`,
            metadata: {
              ...txPayload.metadata,
              status_message: okMsg,
              providerResponse: extractMessageFromBody(providerResp.data, okMsg),
              vtugate_tx_id: String(
                providerResp.data?.data?.transaction_id || providerResp.data?.data?.id || providerResp.data?.id || ''
              ),
              vtugate_external_reference: String(providerResp.data?.data?.external_reference || ''),
            },
          }),
        }).catch(() => undefined);
      }

      res.status(200).json({
        success: true,
        provider: 'vtugate',
        providerUsed: 'vtugate',
        status: 'success',
        reference,
        transactionId: txId,
        network: selectedPlan.network,
        planSize: selectedPlan.size,
        planType: selectedPlan.type,
        validity: selectedPlan.validity,
        phone: phoneInfo.local11,
        amount,
        previousBalance: preDebitBalance,
        newBalance: postDebitBalance,
        message: okMsg,
      });
      return;
    }

    if (isPending) {
      if (txId) {
        await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
          method: 'PATCH',
          headers: pbHeaders,
          body: JSON.stringify({
            status: 'pending',
            provider_used: 'vtugate',
            details: `${selectedPlan.network} ${selectedPlan.size} (${selectedPlan.type}) to ${phoneInfo.local11} | Ref: ${reference} | Processing via VTUGate`,
          }),
        }).catch(() => undefined);
      }
      res.status(202).json({
        success: true,
        provider: 'vtugate',
        providerUsed: 'vtugate',
        status: 'pending',
        reference,
        transactionId: txId,
        network: selectedPlan.network,
        planSize: selectedPlan.size,
        planType: selectedPlan.type,
        validity: selectedPlan.validity,
        phone: phoneInfo.local11,
        amount,
        previousBalance: preDebitBalance,
        newBalance: postDebitBalance,
        message: 'Order submitted via VTUGate (Managed Mode). Delivery processing.',
      });
      return;
    }

    const errReason =
      providerResp.error ||
      extractMessageFromBody(providerResp.data, 'VTUGate rejected the data order.');

    if (txId) {
      await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(txId)}`, {
        method: 'PATCH',
        headers: pbHeaders,
        body: JSON.stringify({
          status: 'failed',
          type: 'data',
          receipt_type: 'vtu',
          provider_used: 'vtugate',
          details: `${selectedPlan.network} ${selectedPlan.size} (${selectedPlan.type}) to ${phoneInfo.local11} | Ref: ${reference} | FAILED & REFUNDED: ${errReason}`,
          metadata: {
            ...txPayload.metadata,
            wallet_balance_after: preDebitBalance,
            providerResponse: errReason,
            status_message: errReason,
            refunded: true,
          },
        }),
      }).catch(() => undefined);
    }

    await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(authUser.id)}`, {
      method: 'PATCH',
      headers: pbHeaders,
      body: JSON.stringify({ wallet_balance: preDebitBalance }),
    }).catch(() => undefined);

    res.status(502).json({
      success: false,
      provider: 'vtugate',
      providerUsed: 'vtugate',
      status: 'failed',
      refunded: true,
      reference,
      transactionId: txId,
      previousBalance: preDebitBalance,
      newBalance: preDebitBalance,
      providerResponse: errReason,
      message: `VTUGate failed (${errReason}). Your wallet balance was restored immediately.`,
    });
  });

  // ==================== 4. ADMIN VTUGATE LEDGER, CHECK/FIX/DELETE, LOGS, SETTINGS ====================

  app.get('/api/admin/providers/settings', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const settings = await loadProviderSettings(suToken);
    const vtuPlans = await loadVtugatePlans(suToken);
    const vtugateKey = getVtugateApiKey();
    const { rootUrl, apiV1Url } = getValidatedVtugateUrls();

    res.status(200).json({
      success: true,
      settings,
      vtugate: {
        configured: Boolean(vtugateKey),
        maskedKey: maskKeyLast4(vtugateKey),
        rootUrl,
        baseUrl: apiV1Url,
        balance: lastBalanceSnapshot?.balance ?? null,
        businessName: lastBalanceSnapshot?.businessName || '',
        email: lastBalanceSnapshot?.email || '',
        kycStatus: lastBalanceSnapshot?.kycStatus || '',
        virtualAccountsCount: lastBalanceSnapshot?.virtualAccountsCount ?? 0,
        online: Boolean(lastBalanceSnapshot?.online),
        balanceHealthy:
          lastBalanceSnapshot?.balance != null &&
          lastBalanceSnapshot.balance > VTUGATE_HEALTHY_BALANCE_THRESHOLD,
        balanceThreshold: VTUGATE_HEALTHY_BALANCE_THRESHOLD,
        lastSyncedAt,
        workingPlansEndpoint: lastWorkingPlansEndpoint,
        isLiveSynced: isSyncFresh(lastSyncedAt),
        lastSyncError,
        plansCount: vtuPlans.length,
        typeCounts: computeTypeCounts(vtuPlans),
        nextAutoSyncAt: nextAutoSyncAtIso,
        message: vtugateKey
          ? lastBalanceSnapshot?.message || ''
          : 'Set VTUGATE_API_KEY in server environment secrets to activate Managed Mode.',
      },
    });
  });

  app.patch('/api/admin/providers/settings', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);

    const current = await loadProviderSettings(suToken);
    const next: VtuProviderWidgetSettings = {
      plusonedataEnabled:
        typeof req.body?.plusonedataEnabled === 'boolean'
          ? req.body.plusonedataEnabled
          : current.plusonedataEnabled,
      vtugateEnabled:
        typeof req.body?.vtugateEnabled === 'boolean'
          ? req.body.vtugateEnabled
          : current.vtugateEnabled,
      vtugateHideRiskyPlans:
        typeof req.body?.vtugateHideRiskyPlans === 'boolean'
          ? req.body.vtugateHideRiskyPlans
          : current.vtugateHideRiskyPlans,
      vtugateAllowSales:
        typeof req.body?.vtugateAllowSales === 'boolean'
          ? req.body.vtugateAllowSales
          : current.vtugateAllowSales,
      vtugateAutoSyncEnabled:
        typeof req.body?.vtugateAutoSyncEnabled === 'boolean'
          ? req.body.vtugateAutoSyncEnabled
          : current.vtugateAutoSyncEnabled,
      vtugateStrict24hOnly:
        typeof req.body?.vtugateStrict24hOnly === 'boolean'
          ? req.body.vtugateStrict24hOnly
          : current.vtugateStrict24hOnly,
      updatedAt: new Date().toISOString(),
      updatedBy: admin.staffName || admin.staffId || 'admin',
    };

    await saveProviderSettings(next, suToken);
    await recordProviderLog(
      {
        action: 'update_settings',
        method: 'PATCH',
        endpoint: '/api/admin/providers/settings',
        reference: `CFG-${Date.now()}`,
        request: next,
        responseStatus: 200,
        response: { saved: true },
        durationMs: 0,
        ok: true,
      },
      suToken
    );

    res.status(200).json({
      success: true,
      settings: next,
      message: 'Provider settings updated.',
    });
  });

  app.get('/api/admin/vtugate/plans', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    await ensureVtugateSchema(suToken);

    const [settings, plans] = await Promise.all([
      loadProviderSettings(suToken),
      loadVtugatePlans(suToken, String(req.query.refresh || '') === '1'),
    ]);
    const vtugateKey = getVtugateApiKey();
    const { rootUrl, apiV1Url } = getValidatedVtugateUrls();

    res.status(200).json({
      success: true,
      provider: 'vtugate',
      mode: 'managed',
      configured: Boolean(vtugateKey),
      maskedKey: maskKeyLast4(vtugateKey),
      rootUrl,
      baseUrl: apiV1Url,
      online: Boolean(lastBalanceSnapshot?.online),
      balance: lastBalanceSnapshot?.balance ?? null,
      businessName: lastBalanceSnapshot?.businessName || '',
      email: lastBalanceSnapshot?.email || '',
      kycStatus: lastBalanceSnapshot?.kycStatus || '',
      virtualAccountsCount: lastBalanceSnapshot?.virtualAccountsCount ?? 0,
      balanceHealthy:
        lastBalanceSnapshot?.balance != null &&
        lastBalanceSnapshot.balance > VTUGATE_HEALTHY_BALANCE_THRESHOLD,
      balanceMessage: lastBalanceSnapshot?.message || '',
      lastSyncedAt,
      workingPlansEndpoint: lastWorkingPlansEndpoint,
      isLiveSynced: isSyncFresh(lastSyncedAt),
      lastSyncError,
      nextAutoSyncAt: nextAutoSyncAtIso,
      settings,
      typeCounts: computeTypeCounts(plans),
      plansCount: plans.length,
      plans,
      recentLogs: memoryLogs.slice(0, 20),
    });
  });

  app.get('/api/admin/vtugate/balance', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const snap = await fetchLiveVtugateBalance(12000, suToken, 'get_balance');
    const { rootUrl, apiV1Url } = getValidatedVtugateUrls();
    res.status(200).json({
      success: snap.online,
      ...snap,
      balanceHealthy:
        snap.balance !== null &&
        Number.isFinite(snap.balance) &&
        snap.balance > VTUGATE_HEALTHY_BALANCE_THRESHOLD,
      balanceThreshold: VTUGATE_HEALTHY_BALANCE_THRESHOLD,
      maskedKey: maskKeyLast4(getVtugateApiKey()),
      rootUrl,
      baseUrl: apiV1Url,
    });
  });

  // POST /api/admin/vtugate/test-connection -> calls POST /api/v1/accountdetails server-side
  app.post('/api/admin/vtugate/test-connection', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const snap = await fetchLiveVtugateBalance(15000, suToken, 'test_connection');
    const { rootUrl, apiV1Url } = getValidatedVtugateUrls();
    res.status(snap.online ? 200 : snap.configured ? 502 : 400).json({
      success: snap.online,
      ...snap,
      balanceHealthy:
        snap.balance !== null &&
        Number.isFinite(snap.balance) &&
        snap.balance > VTUGATE_HEALTHY_BALANCE_THRESHOLD,
      maskedKey: maskKeyLast4(getVtugateApiKey()),
      rootUrl,
      baseUrl: apiV1Url,
    });
  });

  // POST /api/admin/vtugate/transaction-status -> calls POST /api/v1/transactionstatus
  app.post('/api/admin/vtugate/transaction-status', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const apiKey = getVtugateApiKey();
    if (!apiKey) {
      res.status(400).json({ success: false, message: 'VTUGate API key is not configured.' });
      return;
    }
    const transactionId = String(req.body?.transaction_id ?? req.body?.transactionId ?? '').trim();
    const externalReference = String(
      req.body?.external_reference ?? req.body?.externalReference ?? ''
    ).trim();
    const clientReference = String(
      req.body?.client_reference ?? req.body?.clientReference ?? ''
    ).trim();
    const legacyReference = String(req.body?.reference ?? '').trim();

    const params: Record<string, string> = {};
    if (transactionId) params.transaction_id = transactionId;
    else if (externalReference) params.external_reference = externalReference;
    else if (clientReference) params.client_reference = clientReference;
    else if (legacyReference) {
      if (legacyReference.toUpperCase().startsWith('NZ-')) params.client_reference = legacyReference;
      else params.external_reference = legacyReference;
    }

    if (Object.keys(params).length === 0) {
      res.status(400).json({
        success: false,
        message: 'Provide transaction_id, external_reference, or client_reference.',
      });
      return;
    }
    if (req.body?.requery !== undefined) {
      params.requery = String(Boolean(req.body.requery));
    }

    const referenceLabel =
      params.transaction_id || params.external_reference || params.client_reference || '';
    const { apiV1Url } = getValidatedVtugateUrls();
    const url = `${apiV1Url}/transactionstatus`;
    const started = Date.now();
    const resp = await vtugatePostForm(url, params, apiKey, VTUGATE_TIMEOUT_MS);
    await recordProviderLog(
      {
        action: 'transaction_status',
        method: 'POST',
        endpoint: url,
        reference: referenceLabel,
        request: { url, method: 'POST', params },
        responseStatus: resp.status,
        response: resp.data || { error: resp.error },
        durationMs: Date.now() - started,
        ok: resp.ok,
        error: resp.error,
      },
      suToken
    );
    res.status(resp.ok ? 200 : resp.status || 502).json({
      success: resp.ok,
      endpoint: url,
      httpStatus: resp.status,
      data: resp.data,
      message: resp.ok
        ? extractMessageFromBody(resp.data, 'Transaction status retrieved.')
        : resp.error || extractMessageFromBody(resp.data, 'Could not fetch transaction status.'),
    });
  });

  // POST /api/admin/vtugate/transaction-history -> calls POST /api/v1/transactionhistory
  app.post('/api/admin/vtugate/transaction-history', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const apiKey = getVtugateApiKey();
    if (!apiKey) {
      res.status(400).json({ success: false, message: 'VTUGate API key is not configured.' });
      return;
    }
    const allowedParams = ['page', 'per_page', 'search', 'status', 'service_type', 'date_range', 'channel', 'sort_by', 'order'];
    const params: Record<string, string> = {};
    for (const key of allowedParams) {
      const val = req.body?.[key];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        params[key] = String(val).trim();
      }
    }
    const { apiV1Url } = getValidatedVtugateUrls();
    const url = `${apiV1Url}/transactionhistory`;
    const started = Date.now();
    const resp = await vtugatePostForm(url, params, apiKey, VTUGATE_TIMEOUT_MS);
    await recordProviderLog(
      {
        action: 'transaction_history',
        method: 'POST',
        endpoint: url,
        reference: `HIST-${Date.now()}`,
        request: { url, method: 'POST', params },
        responseStatus: resp.status,
        response: resp.data || { error: resp.error },
        durationMs: Date.now() - started,
        ok: resp.ok,
        error: resp.error,
      },
      suToken
    );
    res.status(resp.ok ? 200 : resp.status || 502).json({
      success: resp.ok,
      endpoint: url,
      data: resp.data,
      message: resp.ok
        ? extractMessageFromBody(resp.data, 'Transaction history retrieved.')
        : resp.error || extractMessageFromBody(resp.data, 'Could not fetch transaction history.'),
    });
  });

  app.post('/api/admin/vtugate/sync-plans', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const result = await executeVtugateSync(suToken);
    res.status(result.httpStatus).json(result.body);
  });

  app.post('/api/admin/vtugate/check-live-ids', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    await ensureVtugateSchema(suToken);

    const live = await fetchLiveVtugatePlansFromApi(VTUGATE_TIMEOUT_MS);
    await recordProviderLog(
      {
        action: 'check_live_ids',
        method: 'POST',
        endpoint: live.url,
        reference: `CHK-${Date.now()}`,
        request: { contentType: 'application/x-www-form-urlencoded' },
        responseStatus: live.status,
        response: live.ok ? { liveCount: live.livePlans.length } : live.rawData || { error: live.error },
        durationMs: live.durationMs,
        ok: live.ok,
        error: live.error,
      },
      suToken
    );

    if (!live.ok) {
      res.status(live.configured ? 502 : 400).json({
        success: false,
        message: live.error || 'Could not reach VTUGate live plans endpoint.',
      });
      return;
    }

    const liveById = new Map<string, VtugateDataPlan>();
    const liveByFingerprint = new Map<string, VtugateDataPlan>();
    for (const lp of live.livePlans) {
      liveById.set(lp.providerPlanId, lp);
      liveByFingerprint.set(
        `${lp.network.toLowerCase()}|${lp.type.toLowerCase()}|${normalizeSizeKey(lp.size)}`,
        lp
      );
    }

    const localPlans = await loadVtugatePlans(suToken, true);
    const nowIso = new Date().toISOString();
    let matchedCount = 0;
    let mismatchCount = 0;
    let invalidCount = 0;

    const headers = suToken
      ? {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        }
      : null;

    for (const p of localPlans) {
      const exact = liveById.get(p.providerPlanId);
      const fp = `${p.network.toLowerCase()}|${p.type.toLowerCase()}|${normalizeSizeKey(p.size)}`;
      const candidate = liveByFingerprint.get(fp);

      if (exact) {
        p.idStatus = 'matched';
        p.verifiedAt = nowIso;
        p.verifiedIn24h = true;
        matchedCount++;
      } else if (candidate) {
        p.idStatus = 'mismatch';
        p.livePlanIdCandidate = candidate.providerPlanId;
        mismatchCount++;
      } else {
        p.idStatus = 'invalid';
        invalidCount++;
      }

      if (headers && p.pbRecordId) {
        await fetch(
          `${pbBase}/api/collections/data_plans/records/${encodeURIComponent(p.pbRecordId)}`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({
              vtugate_id_status: p.idStatus,
              ...(p.idStatus === 'matched' ? { vtugate_verified_at: nowIso } : {}),
            }),
          }
        ).catch(() => undefined);
      }
    }

    cachedPlans = localPlans;
    writeLocalVtugatePlans(localPlans, lastSyncedAt || nowIso);

    res.status(200).json({
      success: true,
      matchedCount,
      mismatchCount,
      invalidCount,
      checkedAt: nowIso,
      plans: localPlans,
      message: `Live ID check complete: ${matchedCount} matched, ${mismatchCount} mismatched, ${invalidCount} invalid.`,
    });
  });

  app.post('/api/admin/vtugate/fix-mismatched-ids', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    await ensureVtugateSchema(suToken);

    const live = await fetchLiveVtugatePlansFromApi(VTUGATE_TIMEOUT_MS);
    if (!live.ok) {
      res.status(live.configured ? 502 : 400).json({
        success: false,
        message: live.error || 'Could not fetch live VTUGate IDs.',
      });
      return;
    }

    const liveByFingerprint = new Map<string, VtugateDataPlan>();
    for (const lp of live.livePlans) {
      liveByFingerprint.set(
        `${lp.network.toLowerCase()}|${lp.type.toLowerCase()}|${normalizeSizeKey(lp.size)}`,
        lp
      );
    }

    const localPlans = await loadVtugatePlans(suToken, true);
    const nowIso = new Date().toISOString();
    let fixedCount = 0;

    const headers = suToken
      ? {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        }
      : null;

    for (const p of localPlans) {
      const fp = `${p.network.toLowerCase()}|${p.type.toLowerCase()}|${normalizeSizeKey(p.size)}`;
      const candidate = liveByFingerprint.get(fp);
      if (candidate && candidate.providerPlanId !== p.providerPlanId) {
        p.providerPlanId = candidate.providerPlanId;
        p.idStatus = 'matched';
        p.verifiedAt = nowIso;
        p.verifiedIn24h = true;
        fixedCount++;
        if (headers && p.pbRecordId) {
          await fetch(
            `${pbBase}/api/collections/data_plans/records/${encodeURIComponent(p.pbRecordId)}`,
            {
              method: 'PATCH',
              headers,
              body: JSON.stringify({
                provider_plan_id: candidate.providerPlanId,
                vtugate_id_status: 'matched',
                vtugate_verified_at: nowIso,
                updated_at: nowIso,
              }),
            }
          ).catch(() => undefined);
        }
      }
    }

    cachedPlans = localPlans;
    writeLocalVtugatePlans(localPlans, lastSyncedAt || nowIso);

    await recordProviderLog(
      {
        action: 'fix_mismatched_ids',
        method: 'POST',
        endpoint: '/api/admin/vtugate/fix-mismatched-ids',
        reference: `FIX-${Date.now()}`,
        request: null,
        responseStatus: 200,
        response: { fixedCount },
        durationMs: live.durationMs,
        ok: true,
      },
      suToken
    );

    res.status(200).json({
      success: true,
      fixedCount,
      plans: localPlans,
      message:
        fixedCount > 0
          ? `Fixed ${fixedCount} mismatched VTUGate plan ID(s).`
          : 'No mismatched VTUGate plan IDs found.',
    });
  });

  app.post('/api/admin/vtugate/delete-invalid-plans', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);

    const localPlans = await loadVtugatePlans(suToken, true);
    const toDelete = localPlans.filter((p) => p.idStatus === 'invalid');
    const kept = localPlans.filter((p) => p.idStatus !== 'invalid');
    let deletedCount = 0;

    if (suToken && toDelete.length > 0) {
      const headers = { Accept: 'application/json', Authorization: `Bearer ${suToken}` };
      for (const p of toDelete) {
        if (!p.pbRecordId) {
          deletedCount++;
          continue;
        }
        try {
          const delRes = await fetch(
            `${pbBase}/api/collections/data_plans/records/${encodeURIComponent(p.pbRecordId)}`,
            { method: 'DELETE', headers }
          );
          if (delRes.ok || delRes.status === 404) deletedCount++;
        } catch {
          // continue
        }
      }
    } else {
      deletedCount = toDelete.length;
    }

    cachedPlans = kept;
    writeLocalVtugatePlans(kept, lastSyncedAt || new Date().toISOString());

    await recordProviderLog(
      {
        action: 'delete_invalid_plans',
        method: 'POST',
        endpoint: '/api/admin/vtugate/delete-invalid-plans',
        reference: `DEL-${Date.now()}`,
        request: null,
        responseStatus: 200,
        response: { deletedCount },
        durationMs: 0,
        ok: true,
      },
      suToken
    );

    res.status(200).json({
      success: true,
      deletedCount,
      plans: kept,
      message:
        deletedCount > 0
          ? `Deleted ${deletedCount} invalid VTUGate plan(s).`
          : 'No invalid VTUGate plans to delete. Run Check Live IDs first.',
    });
  });

  app.patch('/api/admin/vtugate/plans/:id', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const id = String(req.params.id || '').trim();
    if (!id) {
      res.status(400).json({ success: false, message: 'Invalid plan ID.' });
      return;
    }

    const patchBody: Record<string, any> = { updated_at: new Date().toISOString() };
    if (typeof req.body?.isActive === 'boolean') patchBody.is_active = req.body.isActive;
    if (typeof req.body?.vtugatePrice === 'number' && req.body.vtugatePrice > 0) {
      patchBody.vtugate_price = roundNaira(req.body.vtugatePrice);
      patchBody.selling_price = roundNaira(req.body.vtugatePrice);
    }
    if (typeof req.body?.vtugateReliability === 'string') {
      patchBody.vtugate_reliability = normalizeReliability(req.body.vtugateReliability).tier;
    }

    if (suToken) {
      await fetch(`${pbBase}/api/collections/data_plans/records/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        },
        body: JSON.stringify(patchBody),
      }).catch(() => undefined);
    }
    cachedPlans = null;
    cachedPlansAt = 0;
    const plans = await loadVtugatePlans(suToken, true);
    res.status(200).json({ success: true, plans, message: 'VTUGate plan updated.' });
  });

  app.delete('/api/admin/vtugate/plans/:id', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const id = String(req.params.id || '').trim();
    if (!id) {
      res.status(400).json({ success: false, message: 'Invalid plan ID.' });
      return;
    }

    if (suToken) {
      await fetch(`${pbBase}/api/collections/data_plans/records/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
      }).catch(() => undefined);
    }
    cachedPlans = (cachedPlans || []).filter((p) => p.id !== id && p.pbRecordId !== id);
    writeLocalVtugatePlans(cachedPlans, lastSyncedAt || new Date().toISOString());
    res.status(200).json({ success: true, plans: cachedPlans, message: 'VTUGate plan deleted.' });
  });

  app.get('/api/admin/vtugate/logs', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    res.status(200).json({
      success: true,
      logs: memoryLogs.slice(0, 60),
    });
  });

  // ==================== 5. BACKGROUND 30-MINUTE AUTO-SYNC ====================

  const runVtugateAutoSync = async () => {
    nextAutoSyncAtIso = new Date(Date.now() + VTUGATE_AUTO_SYNC_INTERVAL_MS).toISOString();
    if (!getVtugateApiKey()) return;
    try {
      const dummyReq = { headers: {} } as unknown as Request;
      const suToken =
        (await deps.resolveServerPbSuperuserToken(dummyReq, false).catch(() => null)) ||
        lastSeenSuToken;
      const settings = await loadProviderSettings(suToken);
      if (!settings.vtugateAutoSyncEnabled) return;
      await executeVtugateSync(suToken);
    } catch (err) {
      console.error('[VTUGate] Background 30m auto-sync failed:', err);
    }
  };

  const timer = setInterval(() => {
    void runVtugateAutoSync();
  }, VTUGATE_AUTO_SYNC_INTERVAL_MS);
  if (typeof (timer as any)?.unref === 'function') {
    (timer as any).unref();
  }
}
