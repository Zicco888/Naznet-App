import type { Express, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { InlomaxDataRouteDeps } from './inlomaxRoutes.ts';
import {
  type CanonicalNetwork,
  type CustomerPlanRef,
  type FailoverConfig,
  type FailoverExecutionResult,
  type MaskawaPlanRecord,
  type PlanFallbackMapping,
  type ProviderCallOutcome,
  canPlansMatchExactly,
  computeAutoSuggestedMappings,
  executeDataPurchaseWithFailover,
  extractMaskawaBalance,
  getMaskawaApiToken,
  getValidatedMaskawaBaseUrl,
  interpretMaskawaPurchaseOutcome,
  maskSecretLast4,
  maskawaHttpRequest,
  normalizeCanonicalNetwork,
  parseMaskawaCatalog,
  parseSizeToMbStrict,
  parseValidityDaysStrict,
  sanitizeMaskawaForLog,
} from './maskawaProvider.ts';

export interface MaskawaLogEntry {
  id: string;
  timestamp: string;
  action:
    | 'sync_plans'
    | 'get_balance'
    | 'buy_data'
    | 'status_check'
    | 'failover'
    | 'poll_pending'
    | 'mapping_confirm'
    | 'mapping_delete'
    | 'update_config'
    | 'plan_toggle';
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  endpoint: string;
  reference: string;
  httpStatus: number | null;
  ok: boolean;
  durationMs: number;
  message?: string;
  details?: any;
}

export interface DataFailoverBridge {
  runFailoverPurchase: (params: {
    suToken: string | null;
    reference: string;
    phone: string;
    isPhoneValid: boolean;
    customerPlan: CustomerPlanRef;
    callPrimaryInlomax: () => Promise<ProviderCallOutcome>;
    checkInlomaxStatus: () => Promise<ProviderCallOutcome>;
  }) => Promise<FailoverExecutionResult>;
  getConfig: (suToken: string | null) => Promise<FailoverConfig>;
  canAttemptMaskawaFallback: (
    suToken: string | null,
    customerPlan: CustomerPlanRef
  ) => Promise<{ ok: boolean; reason?: string }>;
  recordFailoverLog: (
    entry: Omit<MaskawaLogEntry, 'id' | 'timestamp'>,
    suToken: string | null
  ) => Promise<void>;
}

const FAILOVER_CONFIG_KEY = 'naznet_maskawa_failover_v1';
const FAILOVER_MAPPINGS_KEY = 'naznet_maskawa_mappings_v1';
const LOCAL_CONFIG_PATH = path.resolve(process.cwd(), '.naznet-maskawa-config.json');
const LOCAL_PLANS_PATH = path.resolve(process.cwd(), '.naznet-maskawa-plans.json');
const LOCAL_MAPPINGS_PATH = path.resolve(process.cwd(), '.naznet-maskawa-mappings.json');
const LOCAL_LOGS_PATH = path.resolve(process.cwd(), '.naznet-maskawa-logs.json');
const MAX_LOGS = 150;
const POLL_INTERVAL_MS = 60 * 1000;

function roundNaira(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

function escapePbFilterLiteral(val: string): string {
  return String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function defaultFailoverConfig(): FailoverConfig {
  return {
    inlomaxEnabled: true,
    maskawaEnabled: true,
    priority: 'inlomax_first',
    maskawaTestMode: String(process.env.MASKAWA_TEST_MODE || '').toLowerCase() === 'true',
    maskawaTestScenario: 'success',
    updatedAt: new Date().toISOString(),
    updatedBy: 'default',
  };
}

function normalizeConfig(raw: any): FailoverConfig {
  const def = defaultFailoverConfig();
  const legacyEnabled =
    typeof raw?.inlomaxEnabled === 'boolean'
      ? raw.inlomaxEnabled
      : raw?.plusonedataEnabled !== false;
  return {
    inlomaxEnabled: legacyEnabled,
    maskawaEnabled: raw?.maskawaEnabled !== false,
    priority: raw?.priority === 'maskawa_first' ? 'maskawa_first' : 'inlomax_first',
    maskawaTestMode:
      typeof raw?.maskawaTestMode === 'boolean' ? raw.maskawaTestMode : def.maskawaTestMode,
    maskawaTestScenario:
      raw?.maskawaTestScenario === 'pending' || raw?.maskawaTestScenario === 'failed'
        ? raw.maskawaTestScenario
        : 'success',
    updatedAt: String(raw?.updatedAt || def.updatedAt),
    updatedBy: String(raw?.updatedBy || 'system'),
  };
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
    fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
  } catch {
    // Non-fatal on read-only filesystems (e.g. Vercel serverless)
  }
}

export function registerMaskawaRoutes(
  app: Express,
  deps: InlomaxDataRouteDeps
): DataFailoverBridge {
  const pbBase = deps.pocketbaseUpstream.replace(/\/+$/, '');
  let lastSeenSuToken: string | null = null;
  let schemaEnsured = false;

  let cachedConfig: FailoverConfig | null = null;
  let cachedConfigAt = 0;

  let cachedPlans: MaskawaPlanRecord[] | null = null;
  let cachedPlansAt = 0;

  let cachedMappings: Record<string, PlanFallbackMapping> | null = null;
  let cachedMappingsAt = 0;

  let lastSyncedAt: string | null = null;
  let lastSyncError: string | null = null;
  let lastBalanceSnap: {
    configured: boolean;
    online: boolean;
    balance: number | null;
    username?: string;
    email?: string;
    fetchedAt: string;
    message: string;
  } | null = null;

  let memoryLogs: MaskawaLogEntry[] = readJsonFile<MaskawaLogEntry[]>(LOCAL_LOGS_PATH, []);

  function rememberSuToken(tok: string | null) {
    if (tok && tok.length > 20) lastSeenSuToken = tok;
  }

  async function recordLog(
    entry: Omit<MaskawaLogEntry, 'id' | 'timestamp'>,
    suToken: string | null
  ): Promise<void> {
    const full: MaskawaLogEntry = {
      id: `mkl_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      timestamp: new Date().toISOString(),
      ...entry,
      details: sanitizeMaskawaForLog(entry.details),
    };
    memoryLogs = [full, ...memoryLogs].slice(0, MAX_LOGS);
    writeJsonFile(LOCAL_LOGS_PATH, memoryLogs);
    const tok = suToken || lastSeenSuToken;
    if (!tok) return;
    try {
      await fetch(`${pbBase}/api/collections/provider_logs/records`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${tok}`,
        },
        body: JSON.stringify({
          provider: 'maskawa',
          action: full.action,
          method: full.method,
          endpoint: full.endpoint,
          reference: full.reference,
          request: null,
          response: full.details ?? { message: full.message || '' },
          response_status: full.httpStatus ?? 0,
          duration_ms: full.durationMs,
          ok: full.ok,
          error: full.ok ? '' : full.message || '',
          timestamp: full.timestamp,
        }),
      });
    } catch {
      // Non-fatal
    }
  }

  async function ensureSchema(suToken: string | null): Promise<void> {
    const tok = suToken || lastSeenSuToken;
    if (!tok || schemaEnsured) return;
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${tok}`,
    };
    const ensureFields = async (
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
          if (!fields.some((ex: any) => ex?.name === f.name)) {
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
      ensureFields('data_plans', [
        { name: 'provider', type: 'text', required: false },
        { name: 'maskawa_network_id', type: 'number', required: false },
        { name: 'maskawa_validity_days', type: 'number', required: false },
        { name: 'maskawa_is_junk', type: 'bool', required: false },
        { name: 'maskawa_junk_reason', type: 'text', required: false },
      ]),
      ensureFields('transactions', [
        { name: 'provider_used', type: 'text', required: false },
        { name: 'fallback_attempted', type: 'bool', required: false },
        { name: 'primary_failure_reason', type: 'text', required: false },
      ]),
    ]);
    schemaEnsured = true;
  }

  async function loadSetting<T>(
    key: string,
    localPath: string,
    fallback: T,
    suToken: string | null
  ): Promise<T> {
    const tok = suToken || lastSeenSuToken;
    if (tok) {
      try {
        const filter = encodeURIComponent(`setting_key="${escapePbFilterLiteral(key)}"`);
        const res = await fetch(
          `${pbBase}/api/collections/easybuy_settings/records?perPage=1&filter=${filter}`,
          { method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${tok}` } }
        );
        if (res.ok) {
          const data = (await res.json()) as any;
          const row = Array.isArray(data?.items) ? data.items[0] : null;
          const val = row?.setting_value ?? row?.value ?? null;
          const parsed = typeof val === 'string' ? JSON.parse(val) : val;
          if (parsed && typeof parsed === 'object') {
            writeJsonFile(localPath, parsed);
            return parsed as T;
          }
        }
      } catch {
        // fallback to local
      }
    }
    return readJsonFile<T>(localPath, fallback);
  }

  async function saveSetting(
    key: string,
    localPath: string,
    value: any,
    suToken: string | null
  ): Promise<void> {
    writeJsonFile(localPath, value);
    const tok = suToken || lastSeenSuToken;
    if (!tok) return;
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${tok}`,
    };
    const nowIso = new Date().toISOString();
    try {
      const filter = encodeURIComponent(`setting_key="${escapePbFilterLiteral(key)}"`);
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
              body: JSON.stringify({ setting_value: value, updated_at: nowIso }),
            }
          );
          return;
        }
      }
      await fetch(`${pbBase}/api/collections/easybuy_settings/records`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ setting_key: key, setting_value: value, updated_at: nowIso }),
      });
    } catch {
      // local file saved
    }
  }

  async function loadConfig(suToken: string | null): Promise<FailoverConfig> {
    const now = Date.now();
    if (cachedConfig && now - cachedConfigAt < 15_000) return cachedConfig;
    const raw = await loadSetting(FAILOVER_CONFIG_KEY, LOCAL_CONFIG_PATH, defaultFailoverConfig(), suToken);
    const norm = normalizeConfig(raw);
    cachedConfig = norm;
    cachedConfigAt = now;
    return norm;
  }

  async function saveConfig(cfg: FailoverConfig, suToken: string | null): Promise<void> {
    cachedConfig = cfg;
    cachedConfigAt = Date.now();
    await saveSetting(FAILOVER_CONFIG_KEY, LOCAL_CONFIG_PATH, cfg, suToken);
  }

  async function loadMappings(suToken: string | null): Promise<Record<string, PlanFallbackMapping>> {
    const now = Date.now();
    if (cachedMappings && now - cachedMappingsAt < 15_000) return cachedMappings;
    const loaded = await loadSetting<Record<string, PlanFallbackMapping>>(
      FAILOVER_MAPPINGS_KEY,
      LOCAL_MAPPINGS_PATH,
      {},
      suToken
    );
    cachedMappings = loaded && typeof loaded === 'object' ? loaded : {};
    cachedMappingsAt = now;
    return cachedMappings;
  }

  async function saveMappings(
    mappings: Record<string, PlanFallbackMapping>,
    suToken: string | null
  ): Promise<void> {
    cachedMappings = mappings;
    cachedMappingsAt = Date.now();
    await saveSetting(FAILOVER_MAPPINGS_KEY, LOCAL_MAPPINGS_PATH, mappings, suToken);
  }

  function mapPbRowToMaskawaPlan(row: any): MaskawaPlanRecord | null {
    if (String(row?.provider || '').toLowerCase() !== 'maskawa') return null;
    const network = normalizeCanonicalNetwork(row?.network);
    if (!network) return null;
    const providerPlanId = String(row?.provider_plan_id || '').trim();
    if (!providerPlanId) return null;
    const name = String(row?.display_name || row?.size || 'Data').trim();
    const sizeMb = Number(row?.size_mb || 0) || parseSizeToMbStrict(name);
    const validityLabel = String(row?.validity || '').trim();
    const validityDays = Number(row?.maskawa_validity_days || 0) || parseValidityDaysStrict(validityLabel || name);
    const providerCost = roundNaira(Number(row?.provider_cost || 0));
    const sellingPrice = roundNaira(Number(row?.selling_price || providerCost));
    return {
      id: String(row.id),
      pbRecordId: String(row.id),
      provider: 'maskawa',
      providerPlanId,
      network,
      networkId: Number(row?.maskawa_network_id || 0) || 1,
      planType: String(row?.type || 'SME'),
      name,
      sizeLabel: String(row?.size || name),
      sizeMb,
      validityLabel: validityLabel || (validityDays > 0 ? `${validityDays} Days` : 'Unknown'),
      validityDays,
      providerCost,
      sellingPrice,
      isActive: row?.is_active === true,
      isJunk: Boolean(row?.maskawa_is_junk),
      junkReason: row?.maskawa_junk_reason ? String(row.maskawa_junk_reason) : undefined,
      updatedAt: String(row?.updated_at || new Date().toISOString()),
    };
  }

  async function loadMaskawaPlans(
    suToken: string | null,
    forceRefresh = false
  ): Promise<MaskawaPlanRecord[]> {
    const now = Date.now();
    if (!forceRefresh && cachedPlans && now - cachedPlansAt < 20_000) return cachedPlans;
    const tok = suToken || lastSeenSuToken;
    if (tok) {
      try {
        const filter = encodeURIComponent(`provider="maskawa"`);
        const all: MaskawaPlanRecord[] = [];
        for (let page = 1; page <= 10; page++) {
          const res = await fetch(
            `${pbBase}/api/collections/data_plans/records?page=${page}&perPage=200&filter=${filter}`,
            { method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${tok}` } }
          );
          if (!res.ok) break;
          const data = (await res.json()) as any;
          const items = Array.isArray(data?.items) ? data.items : [];
          for (const row of items) {
            const mapped = mapPbRowToMaskawaPlan(row);
            if (mapped) all.push(mapped);
          }
          if (items.length < 200 || page >= Number(data?.totalPages || 1)) break;
        }
        if (all.length > 0) {
          const newest = all.reduce((a, b) => (b.updatedAt > a ? b.updatedAt : a), '');
          if (newest) lastSyncedAt = newest;
        }
        cachedPlans = all;
        cachedPlansAt = now;
        writeJsonFile(LOCAL_PLANS_PATH, { syncedAt: lastSyncedAt, plans: all });
        return all;
      } catch {
        // fallback below
      }
    }
    const disk = readJsonFile<{ syncedAt: string | null; plans: MaskawaPlanRecord[] }>(
      LOCAL_PLANS_PATH,
      { syncedAt: null, plans: [] }
    );
    if (disk.syncedAt && !lastSyncedAt) lastSyncedAt = disk.syncedAt;
    cachedPlans = Array.isArray(disk.plans) ? disk.plans : [];
    cachedPlansAt = now;
    return cachedPlans;
  }

  async function loadPrimaryCustomerPlans(suToken: string | null): Promise<CustomerPlanRef[]> {
    const tok = suToken || lastSeenSuToken;
    if (!tok) return [];
    const results: CustomerPlanRef[] = [];
    try {
      const filter = encodeURIComponent(`provider!="maskawa"`);
      for (let page = 1; page <= 6; page++) {
        const res = await fetch(
          `${pbBase}/api/collections/data_plans/records?page=${page}&perPage=200&filter=${filter}`,
          { method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${tok}` } }
        );
        if (!res.ok) break;
        const data = (await res.json()) as any;
        const items = Array.isArray(data?.items) ? data.items : [];
        for (const row of items) {
          const network = normalizeCanonicalNetwork(row?.network);
          if (!network) continue;
          const name = String(row?.display_name || row?.size || 'Data').trim();
          const validityLabel = String(row?.validity || '30 Days').trim();
          const sizeMb = Number(row?.size_mb || 0) || parseSizeToMbStrict(name);
          const validityDays = parseValidityDaysStrict(validityLabel || name);
          results.push({
            id: String(row.id),
            pbRecordId: String(row.id),
            network,
            type: String(row?.type || 'SME'),
            name,
            sizeMb,
            validityLabel,
            validityDays,
            providerCost: roundNaira(Number(row?.provider_cost || 0)),
            sellingPrice: roundNaira(Number(row?.selling_price || 0)),
          });
        }
        if (items.length < 200 || page >= Number(data?.totalPages || 1)) break;
      }
    } catch {
      // ignore
    }
    return results;
  }

  async function fetchLiveMaskawaBalance(suToken: string | null) {
    const tok = getMaskawaApiToken();
    const fetchedAt = new Date().toISOString();
    if (!tok) {
      lastBalanceSnap = {
        configured: false,
        online: false,
        balance: null,
        fetchedAt,
        message: 'Set MASKAWA_API_TOKEN in server environment variables.',
      };
      return lastBalanceSnap;
    }
    const started = Date.now();
    const resp = await maskawaHttpRequest('/api/user/', { method: 'GET', timeoutMs: 12000 });
    const dur = Date.now() - started;
    if (resp.ok && resp.data) {
      const bal = extractMaskawaBalance(resp.data);
      lastBalanceSnap = {
        configured: true,
        online: true,
        balance: bal.balance,
        username: bal.username,
        email: bal.email,
        fetchedAt,
        message:
          bal.balance !== null
            ? `Connected (₦${bal.balance.toLocaleString('en-NG', { minimumFractionDigits: 2 })})`
            : 'Connected to MaskawaSub.',
      };
      await recordLog(
        {
          action: 'get_balance',
          method: 'GET',
          endpoint: resp.url,
          reference: `MKBAL-${Date.now()}`,
          httpStatus: resp.status,
          ok: true,
          durationMs: dur,
          message: lastBalanceSnap.message,
          details: { balance: bal.balance, username: bal.username },
        },
        suToken
      );
      return lastBalanceSnap;
    }
    lastBalanceSnap = {
      configured: true,
      online: false,
      balance: lastBalanceSnap?.balance ?? null,
      fetchedAt,
      message: resp.error || `Maskawa returned HTTP ${resp.status ?? 'ERR'}`,
    };
    await recordLog(
      {
        action: 'get_balance',
        method: 'GET',
        endpoint: resp.url,
        reference: `MKBAL-${Date.now()}`,
        httpStatus: resp.status,
        ok: false,
        durationMs: dur,
        message: lastBalanceSnap.message,
        details: sanitizeMaskawaForLog(resp.data || { error: resp.error }),
      },
      suToken
    );
    return lastBalanceSnap;
  }

  async function callMaskawaPurchase(
    plan: MaskawaPlanRecord,
    phone: string,
    reference: string,
    config: FailoverConfig,
    suToken: string | null
  ): Promise<ProviderCallOutcome> {
    if (config.maskawaTestMode) {
      const scenario = config.maskawaTestScenario || 'success';
      const simulated: ProviderCallOutcome =
        scenario === 'pending'
          ? {
              state: 'pending',
              httpStatus: 201,
              providerTxId: `TEST-MK-${Date.now()}`,
              providerRef: reference,
              message: 'TEST MODE: Simulated Maskawa pending delivery (1-15 min).',
            }
          : scenario === 'failed'
          ? {
              state: 'failed',
              httpStatus: 400,
              message: 'TEST MODE: Simulated Maskawa failure.',
            }
          : {
              state: 'success',
              httpStatus: 201,
              providerTxId: `TEST-MK-${Date.now()}`,
              providerRef: reference,
              message: `TEST MODE: Simulated Maskawa delivery of ${plan.name}.`,
            };
      await recordLog(
        {
          action: 'buy_data',
          method: 'POST',
          endpoint: `${getValidatedMaskawaBaseUrl()}/api/data/ [TEST MODE]`,
          reference,
          httpStatus: simulated.httpStatus,
          ok: simulated.state !== 'failed',
          durationMs: 1,
          message: simulated.message,
          details: { planId: plan.providerPlanId, networkId: plan.networkId, testMode: true },
        },
        suToken
      );
      return simulated;
    }

    const planNumeric = /^\d+$/.test(plan.providerPlanId)
      ? Number(plan.providerPlanId)
      : plan.providerPlanId;
    const body = {
      network: plan.networkId,
      mobile_number: phone,
      plan: planNumeric,
      Ported_number: true,
      ident: reference,
    };
    const started = Date.now();
    const resp = await maskawaHttpRequest('/api/data/', {
      method: 'POST',
      body,
      timeoutMs: 25000,
    });
    const outcome = interpretMaskawaPurchaseOutcome(resp.status, resp.data, resp.error, resp.timedOut);
    await recordLog(
      {
        action: 'buy_data',
        method: 'POST',
        endpoint: resp.url,
        reference,
        httpStatus: resp.status,
        ok: outcome.state !== 'failed',
        durationMs: Date.now() - started,
        message: outcome.message,
        details: {
          planId: plan.providerPlanId,
          networkId: plan.networkId,
          state: outcome.state,
          response: sanitizeMaskawaForLog(resp.data || { error: resp.error }),
        },
      },
      suToken
    );
    return outcome;
  }

  async function checkMaskawaTxStatus(
    providerTxId: string | undefined,
    reference: string,
    config: FailoverConfig,
    suToken: string | null
  ): Promise<ProviderCallOutcome> {
    if (config.maskawaTestMode) {
      return {
        state: config.maskawaTestScenario === 'pending' ? 'pending' : 'failed',
        httpStatus: 200,
        providerTxId,
        providerRef: reference,
        message: 'TEST MODE: Status check simulated.',
      };
    }

    const started = Date.now();
    // 1. Direct lookup by Maskawa transaction ID
    if (providerTxId && /^\d+$/.test(providerTxId)) {
      const resp = await maskawaHttpRequest(`/api/data/${encodeURIComponent(providerTxId)}/`, {
        method: 'GET',
        timeoutMs: 12000,
      });
      const out = interpretMaskawaPurchaseOutcome(resp.status, resp.data, resp.error, resp.timedOut);
      await recordLog(
        {
          action: 'status_check',
          method: 'GET',
          endpoint: resp.url,
          reference,
          httpStatus: resp.status,
          ok: out.state === 'success' || out.state === 'pending',
          durationMs: Date.now() - started,
          message: out.message,
          details: out.raw,
        },
        suToken
      );
      return out;
    }

    // 2. Fallback: scan recent data history for matching `ident` / reference
    const listResp = await maskawaHttpRequest('/api/data/', { method: 'GET', timeoutMs: 12000 });
    if (listResp.ok && listResp.data) {
      const rows: any[] = Array.isArray(listResp.data)
        ? listResp.data
        : Array.isArray(listResp.data?.results)
        ? listResp.data.results
        : [];
      const found = rows.find((r) => String(r?.ident || '').trim().toUpperCase() === reference.toUpperCase());
      if (found) {
        return interpretMaskawaPurchaseOutcome(200, found);
      }
      return {
        state: 'failed',
        httpStatus: 404,
        message: 'Reference not found on MaskawaSub (safe to proceed).',
      };
    }
    return {
      state: listResp.timedOut ? 'timeout' : 'failed',
      httpStatus: listResp.status,
      message: listResp.error || 'Could not query MaskawaSub status.',
    };
  }

  // ==================== PENDING MASKAWA POLLER (1–15 min delivery) ====================

  async function pollPendingMaskawaTransactions(suToken: string | null) {
    const tok = suToken || lastSeenSuToken;
    if (!tok) return { checked: 0, completed: 0, refunded: 0, stillPending: 0 };
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${tok}`,
    };
    const config = await loadConfig(tok);
    let checked = 0;
    let completed = 0;
    let refunded = 0;
    let stillPending = 0;
    try {
      const filter = encodeURIComponent(`status="pending" && provider_used="maskawa"`);
      const res = await fetch(
        `${pbBase}/api/collections/transactions/records?perPage=50&filter=${filter}`,
        { method: 'GET', headers }
      );
      if (!res.ok) return { checked, completed, refunded, stillPending };
      const data = (await res.json()) as any;
      const items: any[] = Array.isArray(data?.items) ? data.items : [];
      for (const tx of items) {
        checked++;
        const meta = tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {};
        const mkTxId = String(meta.maskawa_tx_id || meta.provider_tx_id || '').trim() || undefined;
        const ref = String(tx.reference || tx.id);
        const st = await checkMaskawaTxStatus(mkTxId, ref, config, tok);

        if (st.state === 'success') {
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(tx.id)}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({
              status: 'completed',
              metadata: { ...meta, status_message: 'Successful', maskawa_polled_at: new Date().toISOString() },
            }),
          }).catch(() => undefined);
          completed++;
        } else if (st.state === 'failed') {
          // Auto-refund customer wallet on confirmed final failure
          const userId = String(tx.user_id || '');
          await fetch(`${pbBase}/api/collections/transactions/records/${encodeURIComponent(tx.id)}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({
              status: 'failed',
              profit: 0,
              provider_cost: 0,
              details: `${tx.details || ''} | FAILED & REFUNDED: ${st.message.slice(0, 200)}`,
              metadata: {
                ...meta,
                refunded: true,
                secondary_failure_reason: st.message.slice(0, 240),
                maskawa_polled_at: new Date().toISOString(),
              },
            }),
          }).catch(() => undefined);
          if (userId) {
            const bal = await deps.getServerUserMainBalance(userId, tok);
            await fetch(`${pbBase}/api/collections/users/records/${encodeURIComponent(userId)}`, {
              method: 'PATCH',
              headers,
              body: JSON.stringify({ wallet_balance: roundNaira(bal.balance) }),
            }).catch(() => undefined);
          }
          refunded++;
        } else {
          stillPending++;
        }
      }
    } catch {
      // non-fatal
    }
    return { checked, completed, refunded, stillPending };
  }

  // ==================== FAILOVER BRIDGE EXPORTED TO inlomaxRoutes.ts ====================

  const bridge: DataFailoverBridge = {
    async getConfig(suToken) {
      return loadConfig(suToken);
    },
    async recordFailoverLog(entry, suToken) {
      return recordLog(entry, suToken);
    },
    async canAttemptMaskawaFallback(suToken, customerPlan) {
      const config = await loadConfig(suToken);
      if (!config.maskawaEnabled) return { ok: false, reason: 'Maskawa disabled' };
      if (!config.maskawaTestMode && !getMaskawaApiToken()) {
        return { ok: false, reason: 'MASKAWA_API_TOKEN not configured' };
      }
      const [mappings, plans] = await Promise.all([
        loadMappings(suToken),
        loadMaskawaPlans(suToken),
      ]);
      const mapping = mappings[customerPlan.id] || (customerPlan.pbRecordId ? mappings[customerPlan.pbRecordId] : undefined);
      if (!mapping || !mapping.confirmed || !mapping.maskawaPlanId) {
        return { ok: false, reason: 'No confirmed Maskawa mapping' };
      }
      const mp = plans.find((p) => p.id === mapping.maskawaPlanId);
      if (!mp || !mp.isActive || mp.isJunk) return { ok: false, reason: 'Mapped Maskawa plan disabled or junk' };
      if (!canPlansMatchExactly(customerPlan, mp).ok) return { ok: false, reason: 'Exact size/validity mismatch' };
      if (mp.providerCost > customerPlan.sellingPrice) return { ok: false, reason: 'Maskawa cost exceeds selling price' };
      return { ok: true };
    },
    async runFailoverPurchase({
      suToken,
      reference,
      phone,
      isPhoneValid,
      customerPlan,
      callPrimaryInlomax,
      checkInlomaxStatus,
    }) {
      if (suToken) rememberSuToken(suToken);
      await ensureSchema(suToken);
      const [config, mappings, plans] = await Promise.all([
        loadConfig(suToken),
        loadMappings(suToken),
        loadMaskawaPlans(suToken),
      ]);
      const mapping =
        mappings[customerPlan.id] ||
        (customerPlan.pbRecordId ? mappings[customerPlan.pbRecordId] : null) ||
        null;
      const maskawaPlan = mapping?.maskawaPlanId
        ? plans.find((p) => p.id === mapping.maskawaPlanId) || null
        : null;

      const result = await executeDataPurchaseWithFailover({
        reference,
        phone,
        customerPlan,
        maskawaPlan,
        mapping,
        config,
        isPhoneValid,
        callPrimaryInlomax,
        checkInlomaxStatus,
        callMaskawa: (plan) => callMaskawaPurchase(plan, phone, reference, config, suToken),
        checkMaskawaStatus: (txId) => checkMaskawaTxStatus(txId, reference, config, suToken),
      });

      await recordLog(
        {
          action: 'failover',
          method: 'POST',
          endpoint: '/api/data/buy',
          reference,
          httpStatus: result.finalState === 'failed' ? 502 : result.finalState === 'pending' ? 202 : 200,
          ok: result.finalState !== 'failed',
          durationMs: 0,
          message: result.adminLogNote,
          details: {
            providerUsed: result.providerUsed,
            fallbackAttempted: result.fallbackAttempted,
            primaryFailureReason: result.primaryFailureReason,
            secondaryFailureReason: result.secondaryFailureReason,
            fallbackBlockedReason: result.fallbackBlockedReason,
            providerCost: result.providerCost,
            sellingPrice: result.sellingPrice,
            profit: result.profit,
          },
        },
        suToken
      );
      return result;
    },
  };

  // ==================== ADMIN ROUTES ====================

  app.get('/api/admin/maskawa/config', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const [config, plans, mappings] = await Promise.all([
      loadConfig(suToken),
      loadMaskawaPlans(suToken),
      loadMappings(suToken),
    ]);
    const token = getMaskawaApiToken();
    const confirmedMappings = Object.values(mappings).filter((m) => m.confirmed && m.maskawaPlanId).length;
    res.status(200).json({
      success: true,
      config,
      baseUrl: getValidatedMaskawaBaseUrl(),
      tokenConfigured: Boolean(token),
      maskedToken: maskSecretLast4(token),
      balance: lastBalanceSnap?.balance ?? null,
      online: Boolean(lastBalanceSnap?.online),
      balanceMessage: lastBalanceSnap?.message || '',
      lastSyncedAt,
      lastSyncError,
      stats: {
        totalPlans: plans.length,
        enabledPlans: plans.filter((p) => p.isActive).length,
        junkPlans: plans.filter((p) => p.isJunk).length,
        confirmedMappings,
      },
    });
  });

  app.patch('/api/admin/maskawa/config', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const current = await loadConfig(suToken);
    const next: FailoverConfig = {
      inlomaxEnabled:
        typeof req.body?.inlomaxEnabled === 'boolean'
          ? req.body.inlomaxEnabled
          : current.inlomaxEnabled,
      maskawaEnabled:
        typeof req.body?.maskawaEnabled === 'boolean'
          ? req.body.maskawaEnabled
          : current.maskawaEnabled,
      priority:
        req.body?.priority === 'maskawa_first' || req.body?.priority === 'inlomax_first'
          ? req.body.priority
          : current.priority,
      maskawaTestMode:
        typeof req.body?.maskawaTestMode === 'boolean'
          ? req.body.maskawaTestMode
          : current.maskawaTestMode,
      maskawaTestScenario:
        req.body?.maskawaTestScenario === 'success' ||
        req.body?.maskawaTestScenario === 'pending' ||
        req.body?.maskawaTestScenario === 'failed'
          ? req.body.maskawaTestScenario
          : current.maskawaTestScenario,
      updatedAt: new Date().toISOString(),
      updatedBy: admin.staffName || admin.staffId || 'admin',
    };
    await saveConfig(next, suToken);
    await recordLog(
      {
        action: 'update_config',
        method: 'PATCH',
        endpoint: '/api/admin/maskawa/config',
        reference: `MKCFG-${Date.now()}`,
        httpStatus: 200,
        ok: true,
        durationMs: 0,
        message: 'Maskawa failover settings updated.',
        details: next,
      },
      suToken
    );
    res.status(200).json({ success: true, config: next, message: 'Failover settings saved.' });
  });

  app.get('/api/admin/maskawa/balance', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const snap = await fetchLiveMaskawaBalance(suToken);
    res.status(200).json({ success: snap.online, ...snap });
  });

  app.get('/api/admin/maskawa/plans', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const [config, plans] = await Promise.all([
      loadConfig(suToken),
      loadMaskawaPlans(suToken, String(req.query.refresh || '') === '1'),
    ]);
    res.status(200).json({
      success: true,
      config,
      baseUrl: getValidatedMaskawaBaseUrl(),
      tokenConfigured: Boolean(getMaskawaApiToken()),
      maskedToken: maskSecretLast4(getMaskawaApiToken()),
      lastSyncedAt,
      lastSyncError,
      plans,
      stats: {
        totalPlans: plans.length,
        enabledPlans: plans.filter((p) => p.isActive).length,
        junkPlans: plans.filter((p) => p.isJunk).length,
      },
    });
  });

  app.post('/api/admin/maskawa/sync-plans', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    await ensureSchema(suToken);

    const token = getMaskawaApiToken();
    if (!token) {
      res.status(400).json({
        success: false,
        message: 'MASKAWA_API_TOKEN is not configured in server environment variables.',
      });
      return;
    }

    const started = Date.now();
    const resp = await maskawaHttpRequest('/api/user/', { method: 'GET', timeoutMs: 25000 });
    const dur = Date.now() - started;

    if (!resp.ok || !resp.data) {
      lastSyncError = resp.error || `Maskawa GET /api/user/ returned HTTP ${resp.status ?? 'ERR'}`;
      await recordLog(
        {
          action: 'sync_plans',
          method: 'GET',
          endpoint: resp.url,
          reference: `MKSYNC-${Date.now()}`,
          httpStatus: resp.status,
          ok: false,
          durationMs: dur,
          message: lastSyncError,
          details: sanitizeMaskawaForLog(resp.data || { error: resp.error }),
        },
        suToken
      );
      res.status(resp.status && resp.status >= 400 ? resp.status : 502).json({
        success: false,
        requestUrl: resp.url,
        httpStatus: resp.status,
        responseBody: sanitizeMaskawaForLog(resp.data || { error: resp.error }),
        message: lastSyncError,
      });
      return;
    }

    const bal = extractMaskawaBalance(resp.data);
    if (bal.balance !== null) {
      lastBalanceSnap = {
        configured: true,
        online: true,
        balance: bal.balance,
        username: bal.username,
        email: bal.email,
        fetchedAt: new Date().toISOString(),
        message: `Connected (₦${bal.balance.toLocaleString('en-NG', { minimumFractionDigits: 2 })})`,
      };
    }

    const nowIso = new Date().toISOString();
    const parsed = parseMaskawaCatalog(resp.data, nowIso);
    if (parsed.length === 0) {
      lastSyncError = 'Maskawa /api/user/ returned HTTP 200 but 0 recognizable data plans.';
      await recordLog(
        {
          action: 'sync_plans',
          method: 'GET',
          endpoint: resp.url,
          reference: `MKSYNC-${Date.now()}`,
          httpStatus: resp.status,
          ok: false,
          durationMs: dur,
          message: lastSyncError,
          details: sanitizeMaskawaForLog(resp.data),
        },
        suToken
      );
      res.status(502).json({
        success: false,
        requestUrl: resp.url,
        httpStatus: resp.status,
        responseBody: sanitizeMaskawaForLog(resp.data),
        message: lastSyncError,
      });
      return;
    }

    // Preserve Admin's manual enable/disable & selling price on EXISTING plans;
    // ALL NEW plans strictly start with isActive: false!
    const existing = await loadMaskawaPlans(suToken, true);
    const existingByKey = new Map<string, MaskawaPlanRecord>();
    for (const ex of existing) {
      existingByKey.set(`${ex.network.toLowerCase()}|${ex.providerPlanId}`, ex);
    }

    let inserted = 0;
    let updated = 0;
    const headers = suToken
      ? {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${suToken}`,
        }
      : null;

    if (headers) {
      const BATCH = 10;
      for (let i = 0; i < parsed.length; i += BATCH) {
        await Promise.all(
          parsed.slice(i, i + BATCH).map(async (p) => {
            const match = existingByKey.get(`${p.network.toLowerCase()}|${p.providerPlanId}`);
            const isActive = match ? match.isActive : false; // STRICT: new plans DISABLED
            const sellingPrice = match && match.sellingPrice > 0 ? match.sellingPrice : p.sellingPrice;
            const pbBody = {
              provider: 'maskawa',
              network: p.network,
              type: p.planType,
              subtype: p.planType,
              size: p.sizeLabel,
              display_name: p.name,
              size_mb: p.sizeMb,
              validity: p.validityLabel,
              provider_plan_id: p.providerPlanId,
              provider_cost: p.providerCost,
              selling_price: sellingPrice,
              maskawa_network_id: p.networkId,
              maskawa_validity_days: p.validityDays,
              maskawa_is_junk: p.isJunk,
              maskawa_junk_reason: p.junkReason || '',
              is_active: isActive,
              updated_at: nowIso,
            };
            p.isActive = isActive;
            p.sellingPrice = sellingPrice;
            try {
              if (match?.pbRecordId) {
                const pr = await fetch(
                  `${pbBase}/api/collections/data_plans/records/${encodeURIComponent(match.pbRecordId)}`,
                  { method: 'PATCH', headers, body: JSON.stringify(pbBody) }
                );
                if (pr.ok) {
                  p.id = match.pbRecordId;
                  p.pbRecordId = match.pbRecordId;
                  updated++;
                }
              } else {
                const cr = await fetch(`${pbBase}/api/collections/data_plans/records`, {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({ ...pbBody, created_at: nowIso }),
                });
                if (cr.ok) {
                  const created = (await cr.json().catch(() => null)) as any;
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

    cachedPlans = parsed;
    cachedPlansAt = Date.now();
    lastSyncedAt = nowIso;
    lastSyncError = null;
    writeJsonFile(LOCAL_PLANS_PATH, { syncedAt: nowIso, plans: parsed });

    const junkCount = parsed.filter((p) => p.isJunk).length;
    await recordLog(
      {
        action: 'sync_plans',
        method: 'GET',
        endpoint: resp.url,
        reference: `MKSYNC-${Date.now()}`,
        httpStatus: resp.status,
        ok: true,
        durationMs: dur,
        message: `Synced ${parsed.length} Maskawa plans (${inserted} new disabled, ${updated} updated, ${junkCount} junk flagged).`,
        details: { count: parsed.length, inserted, updated, junkCount },
      },
      suToken
    );

    res.status(200).json({
      success: true,
      requestUrl: resp.url,
      httpStatus: resp.status,
      plansCount: parsed.length,
      inserted,
      updated,
      junkCount,
      syncedAt: nowIso,
      balance: bal.balance,
      plans: parsed,
      message: `Synced ${parsed.length} Maskawa plans (${inserted} new — start DISABLED, ${junkCount} junk flagged).`,
    });
  });

  app.patch('/api/admin/maskawa/plans/:id', async (req: Request, res: Response) => {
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

    const plans = await loadMaskawaPlans(suToken, true);
    const target = plans.find((p) => p.id === id || p.pbRecordId === id);
    const patchBody: Record<string, any> = { updated_at: new Date().toISOString() };
    if (typeof req.body?.isActive === 'boolean') patchBody.is_active = req.body.isActive;
    if (typeof req.body?.sellingPrice === 'number' && req.body.sellingPrice > 0) {
      patchBody.selling_price = roundNaira(req.body.sellingPrice);
    }
    if (typeof req.body?.providerCost === 'number' && req.body.providerCost > 0) {
      patchBody.provider_cost = roundNaira(req.body.providerCost);
    }
    if (typeof req.body?.networkId === 'number' && req.body.networkId > 0) {
      patchBody.maskawa_network_id = Math.round(req.body.networkId);
    }

    if (suToken && target?.pbRecordId) {
      await fetch(
        `${pbBase}/api/collections/data_plans/records/${encodeURIComponent(target.pbRecordId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${suToken}`,
          },
          body: JSON.stringify(patchBody),
        }
      ).catch(() => undefined);
    }
    if (target) {
      if (typeof req.body?.isActive === 'boolean') target.isActive = req.body.isActive;
      if (typeof req.body?.sellingPrice === 'number' && req.body.sellingPrice > 0) {
        target.sellingPrice = roundNaira(req.body.sellingPrice);
      }
      if (typeof req.body?.providerCost === 'number' && req.body.providerCost > 0) {
        target.providerCost = roundNaira(req.body.providerCost);
      }
      if (typeof req.body?.networkId === 'number' && req.body.networkId > 0) {
        target.networkId = Math.round(req.body.networkId);
      }
      target.updatedAt = patchBody.updated_at;
    }
    cachedPlans = plans;
    writeJsonFile(LOCAL_PLANS_PATH, { syncedAt: lastSyncedAt, plans });

    res.status(200).json({ success: true, plans, message: 'Maskawa plan updated.' });
  });

  app.delete('/api/admin/maskawa/plans/:id', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const id = String(req.params.id || '').trim();
    if (suToken) {
      await fetch(`${pbBase}/api/collections/data_plans/records/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
      }).catch(() => undefined);
    }
    const plans = (await loadMaskawaPlans(suToken)).filter((p) => p.id !== id && p.pbRecordId !== id);
    cachedPlans = plans;
    writeJsonFile(LOCAL_PLANS_PATH, { syncedAt: lastSyncedAt, plans });
    res.status(200).json({ success: true, plans, message: 'Maskawa plan deleted.' });
  });

  app.get('/api/admin/maskawa/mappings', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const [customerPlans, maskawaPlans, mappings] = await Promise.all([
      loadPrimaryCustomerPlans(suToken),
      loadMaskawaPlans(suToken),
      loadMappings(suToken),
    ]);
    const rows = customerPlans.map((cp) => {
      const m = mappings[cp.id] || null;
      const confirmedPlan = m?.maskawaPlanId
        ? maskawaPlans.find((p) => p.id === m.maskawaPlanId) || null
        : null;
      const suggestedPlan = m?.suggestedMaskawaPlanId
        ? maskawaPlans.find((p) => p.id === m.suggestedMaskawaPlanId) || null
        : null;
      const costTooHigh =
        confirmedPlan !== null && confirmedPlan.providerCost > cp.sellingPrice;
      const eligibleMatches = maskawaPlans
        .filter((mp) => mp.isActive && !mp.isJunk && canPlansMatchExactly(cp, mp).ok)
        .sort((a, b) => a.providerCost - b.providerCost);
      return {
        customerPlan: cp,
        mapping: m,
        confirmedPlan,
        suggestedPlan,
        costTooHigh,
        eligibleMatches,
      };
    });
    res.status(200).json({ success: true, rows, maskawaEnabledPlans: maskawaPlans.filter((p) => p.isActive && !p.isJunk) });
  });

  app.post('/api/admin/maskawa/mappings/auto-suggest', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const [customerPlans, maskawaPlans, mappings] = await Promise.all([
      loadPrimaryCustomerPlans(suToken),
      loadMaskawaPlans(suToken),
      loadMappings(suToken),
    ]);
    const suggestions = computeAutoSuggestedMappings(customerPlans, maskawaPlans, mappings);
    let suggestedCount = 0;
    const nowIso = new Date().toISOString();
    for (const [cpId, s] of Object.entries(suggestions)) {
      if (s.suggestedMaskawaPlanId) suggestedCount++;
      if (!mappings[cpId]) {
        mappings[cpId] = {
          customerPlanId: cpId,
          maskawaPlanId: null,
          confirmed: false,
          suggestedMaskawaPlanId: s.suggestedMaskawaPlanId,
          suggestedAt: nowIso,
          updatedAt: nowIso,
        };
      }
    }
    await saveMappings(mappings, suToken);
    res.status(200).json({
      success: true,
      suggestedCount,
      message: `Found ${suggestedCount} exact match suggestion(s) by network + size + validity. Review and confirm manually.`,
    });
  });

  app.post('/api/admin/maskawa/mappings/confirm', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const customerPlanId = String(req.body?.customerPlanId || '').trim();
    const maskawaPlanId = String(req.body?.maskawaPlanId || '').trim();
    if (!customerPlanId || !maskawaPlanId) {
      res.status(400).json({ success: false, message: 'Both customerPlanId and maskawaPlanId are required.' });
      return;
    }
    const [customerPlans, maskawaPlans, mappings] = await Promise.all([
      loadPrimaryCustomerPlans(suToken),
      loadMaskawaPlans(suToken),
      loadMappings(suToken),
    ]);
    const cp = customerPlans.find((c) => c.id === customerPlanId);
    const mp = maskawaPlans.find((m) => m.id === maskawaPlanId);
    if (!cp || !mp) {
      res.status(404).json({ success: false, message: 'Plan not found.' });
      return;
    }
    if (!mp.isActive || mp.isJunk) {
      res.status(400).json({
        success: false,
        message: 'Only manually enabled, non-junk Maskawa plans can be mapped as fallback.',
      });
      return;
    }
    const matchCheck = canPlansMatchExactly(cp, mp);
    if (!matchCheck.ok) {
      res.status(400).json({
        success: false,
        message: `Cannot map mismatched plan: ${matchCheck.reason}. Fallback must have the exact same network, size, and validity.`,
      });
      return;
    }
    const nowIso = new Date().toISOString();
    mappings[customerPlanId] = {
      customerPlanId,
      maskawaPlanId: mp.id,
      maskawaPlanCode: mp.providerPlanId,
      maskawaNetworkId: mp.networkId,
      maskawaCost: mp.providerCost,
      confirmed: true,
      confirmedAt: nowIso,
      confirmedBy: admin.staffName || admin.staffId || 'admin',
      suggestedMaskawaPlanId: mp.id,
      updatedAt: nowIso,
    };
    await saveMappings(mappings, suToken);
    await recordLog(
      {
        action: 'mapping_confirm',
        method: 'POST',
        endpoint: '/api/admin/maskawa/mappings/confirm',
        reference: `MAP-${Date.now()}`,
        httpStatus: 200,
        ok: true,
        durationMs: 0,
        message: `Confirmed ${cp.network} ${cp.name} -> Maskawa #${mp.providerPlanId} (${mp.name})`,
        details: mappings[customerPlanId],
      },
      suToken
    );
    const costWarning =
      mp.providerCost > cp.sellingPrice
        ? ` Warning: Maskawa cost (₦${mp.providerCost}) > selling price (₦${cp.sellingPrice}), so automatic fallback will stay blocked until selling price or mapping is adjusted.`
        : '';
    res.status(200).json({
      success: true,
      mapping: mappings[customerPlanId],
      message: `Mapping confirmed.${costWarning}`,
    });
  });

  app.delete('/api/admin/maskawa/mappings/:customerPlanId', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const cpId = String(req.params.customerPlanId || '').trim();
    const mappings = await loadMappings(suToken);
    delete mappings[cpId];
    await saveMappings(mappings, suToken);
    res.status(200).json({ success: true, message: 'Fallback set to NONE.' });
  });

  app.get('/api/admin/maskawa/logs', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    res.status(200).json({ success: true, logs: memoryLogs.slice(0, 80) });
  });

  app.post('/api/admin/maskawa/poll-pending', async (req: Request, res: Response) => {
    const admin = await deps.resolveSuperAdminCaller(req);
    if (!admin) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    if (suToken) rememberSuToken(suToken);
    const stats = await pollPendingMaskawaTransactions(suToken);
    res.status(200).json({
      success: true,
      ...stats,
      message: `Checked ${stats.checked} pending order(s): ${stats.completed} completed, ${stats.refunded} refunded, ${stats.stillPending} still pending.`,
    });
  });

  // Periodic background poller for pending Maskawa orders (persistent Node servers only)
  if (!process.env.VERCEL) {
    const pollTimer = setInterval(() => {
      if (!lastSeenSuToken) return;
      void pollPendingMaskawaTransactions(lastSeenSuToken);
    }, POLL_INTERVAL_MS);
    if (typeof (pollTimer as any)?.unref === 'function') {
      (pollTimer as any).unref();
    }
  }

  return bridge;
}
