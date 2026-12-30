/**
 * Server-only VTU Provider & Automatic Failover Layer
 * Providers: plusonedata | maskawa (https://maskawasubapi.com)
 *
 * SECURITY:
 * - Reads PLUSONE_API_KEY and MASKAWA_API_TOKEN strictly from server process.env.
 * - Never exposes API tokens or provider names to customer responses.
 * - Allowlists HTTPS hosts strictly to maskawasubapi.com / *.maskawasubapi.com.
 */

export type FailoverProviderId = 'plusonedata' | 'maskawa';
export type FailoverPriority = 'plusonedata_first' | 'maskawa_first';
export type CanonicalNetwork = 'MTN' | 'Airtel' | 'Glo' | '9mobile';

export interface MaskawaPlanRecord {
  id: string;
  pbRecordId?: string;
  provider: 'maskawa';
  providerPlanId: string;
  network: CanonicalNetwork;
  networkId: number;
  planType: string;
  name: string;
  sizeLabel: string;
  sizeMb: number;
  validityLabel: string;
  validityDays: number;
  providerCost: number;
  sellingPrice: number;
  isActive: boolean; // ALWAYS starts false on sync — Admin must manually enable
  isJunk: boolean;
  junkReason?: string;
  updatedAt: string;
}

export interface CustomerPlanRef {
  id: string;
  pbRecordId?: string;
  network: CanonicalNetwork;
  type: string;
  name: string;
  sizeMb: number;
  validityLabel: string;
  validityDays: number;
  providerCost: number;
  sellingPrice: number;
}

export interface PlanFallbackMapping {
  customerPlanId: string;
  maskawaPlanId: string | null;
  maskawaPlanCode?: string;
  maskawaNetworkId?: number;
  maskawaCost?: number;
  confirmed: boolean;
  confirmedAt?: string | null;
  confirmedBy?: string | null;
  suggestedMaskawaPlanId?: string | null;
  suggestedAt?: string | null;
  updatedAt: string;
}

export interface FailoverConfig {
  plusonedataEnabled: boolean;
  maskawaEnabled: boolean;
  priority: FailoverPriority;
  maskawaTestMode: boolean;
  maskawaTestScenario?: 'success' | 'pending' | 'failed';
  updatedAt: string;
  updatedBy: string;
}

export interface ProviderCallOutcome {
  state: 'success' | 'pending' | 'failed' | 'timeout';
  httpStatus: number | null;
  providerTxId?: string;
  providerRef?: string;
  message: string;
  invalidPhone?: boolean;
  lowBalance?: boolean;
  outOfStock?: boolean;
  raw?: any;
}

export interface FailoverExecutionInput {
  reference: string;
  phone: string;
  customerPlan: CustomerPlanRef;
  maskawaPlan: MaskawaPlanRecord | null;
  mapping: PlanFallbackMapping | null;
  config: FailoverConfig;
  isPhoneValid: boolean;
  callPrimaryPlusOne: () => Promise<ProviderCallOutcome>;
  checkPlusOneStatus: () => Promise<ProviderCallOutcome>;
  callMaskawa: (plan: MaskawaPlanRecord) => Promise<ProviderCallOutcome>;
  checkMaskawaStatus: (providerTxId?: string) => Promise<ProviderCallOutcome>;
}

export interface FailoverExecutionResult {
  finalState: 'success' | 'pending' | 'failed';
  providerUsed: FailoverProviderId;
  providerCost: number;
  sellingPrice: number;
  profit: number;
  refunded: boolean;
  fallbackAttempted: boolean;
  fallbackBlockedReason?: string;
  primaryFailureReason?: string;
  secondaryFailureReason?: string;
  providerTxId?: string;
  providerRef?: string;
  customerMessage: string; // STRICTLY zero provider names!
  adminLogNote: string;
  attempts: Array<{
    provider: FailoverProviderId;
    phase: 'primary' | 'status_check' | 'fallback';
    outcome: ProviderCallOutcome;
  }>;
}

export const DEFAULT_MASKAWA_BASE_URL = 'https://maskawasubapi.com';
const MASKAWA_DEFAULT_TIMEOUT_MS = 25000;
const JUNK_PRICE_THRESHOLD = 100000; // Catch ₦20,000,000 coupons & bogus prices
const JUNK_SIZE_MB_THRESHOLD = 1024 * 100; // >= 100GB (e.g. 1TB junk catalog entries)

// Standard MSOrg fallback network IDs (overridden whenever live API provides network_id)
export const MASKAWA_DEFAULT_NETWORK_IDS: Record<CanonicalNetwork, number> = {
  MTN: 1,
  Glo: 2,
  '9mobile': 3,
  Airtel: 4,
};

export function getValidatedMaskawaBaseUrl(): string {
  const raw = String(process.env.MASKAWA_BASE_URL || DEFAULT_MASKAWA_BASE_URL).trim();
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    const allowed =
      parsed.protocol === 'https:' &&
      (host === 'maskawasubapi.com' || host.endsWith('.maskawasubapi.com'));
    if (!allowed) return DEFAULT_MASKAWA_BASE_URL;
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return DEFAULT_MASKAWA_BASE_URL;
  }
}

export function getMaskawaApiToken(): string {
  return String(process.env.MASKAWA_API_TOKEN || '').trim();
}

export function maskSecretLast4(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '****';
  return `****${clean.slice(-4)}`;
}

export function redactMaskawaSecrets(input: string): string {
  let out = String(input || '');
  const tok = getMaskawaApiToken();
  if (tok && tok.length >= 6) {
    out = out.split(tok).join('[REDACTED]');
  }
  const p1 = String(process.env.PLUSONE_API_KEY || '').trim();
  if (p1 && p1.length >= 6) {
    out = out.split(p1).join('[REDACTED]');
  }
  out = out.replace(/(Token|Bearer)\s+[A-Za-z0-9._-]+/gi, '$1 [REDACTED]');
  return out;
}

export function sanitizeMaskawaForLog(val: any): any {
  if (val === null || val === undefined) return val;
  if (typeof val === 'string') return redactMaskawaSecrets(val).slice(0, 2000);
  if (Array.isArray(val)) return val.slice(0, 20).map(sanitizeMaskawaForLog);
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (/key|token|secret|auth|password|pin/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeMaskawaForLog(v);
      }
    }
    return out;
  }
  return val;
}

function roundNaira(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

export function normalizeCanonicalNetwork(raw: unknown): CanonicalNetwork | null {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'mtn' || s.includes('mtn')) return 'MTN';
  if (s === 'airtel' || s.includes('airtel')) return 'Airtel';
  if (s === 'glo' || s.includes('glo')) return 'Glo';
  if (s === '9mobile' || s.includes('9mobile') || s.includes('etisalat') || s === 't2') return '9mobile';
  return null;
}

export function parseSizeToMbStrict(raw: string): number {
  const clean = String(raw || '').toUpperCase().replace(/,/g, '');
  const match = clean.match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB)\b/i);
  if (!match) return 0;
  const val = parseFloat(match[1]);
  const unit = match[2].toUpperCase();
  if (!Number.isFinite(val) || val <= 0) return 0;
  if (unit === 'TB') return Math.round(val * 1024 * 1024);
  if (unit === 'GB') {
    // Normalize common 1GB = 1024MB (matches PlusOneData sizeMb conventions)
    return Math.round(val * 1024);
  }
  // Treat 1000MB / 1024MB equivalence cleanly? Wait: 500MB stays 500, 1000MB -> 1024MB if 1GB label;
  // keep explicit MB exact unless 1000/2000/etc? Better: canonicalize multiples of 1000MB? No, keep strict integer MB.
  return Math.round(val);
}

export function canonicalSizeMbForMatch(sizeMb: number): number {
  if (!Number.isFinite(sizeMb) || sizeMb <= 0) return 0;
  // Allow only exact 1000MB vs 1024MB (binary vs decimal 1GB) equivalence; NEVER match 1GB to 2GB or 500MB to 1GB!
  if (sizeMb === 1000) return 1024;
  if (sizeMb === 2000) return 2048;
  if (sizeMb === 3000) return 3072;
  if (sizeMb === 4000) return 4096;
  if (sizeMb === 5000) return 5120;
  if (sizeMb === 10000) return 10240;
  return sizeMb;
}

export function parseSizeLabel(raw: string): string {
  const clean = String(raw || '').toUpperCase().replace(/,/g, '');
  const match = clean.match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB)\b/i);
  if (!match) return String(raw || '').trim().slice(0, 24) || 'Data';
  return `${match[1]}${match[2].toUpperCase()}`;
}

export function parseValidityDaysStrict(raw: string): number {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return 0;
  if (/\b(monthly|1\s*month|30\s*d(?:ay|ays)?)\b/.test(s)) return 30;
  if (/\b(weekly|1\s*week|7\s*d(?:ay|ays)?)\b/.test(s)) return 7;
  if (/\b(2\s*weeks?|14\s*d(?:ay|ays)?)\b/.test(s)) return 14;
  if (/\b(daily|1\s*d(?:ay)?|24\s*h(?:r|rs|ours?)?)\b/.test(s)) return 1;
  if (/\b(2\s*d(?:ay|ays)?|48\s*h(?:r|rs|ours?)?)\b/.test(s)) return 2;
  if (/\b(3\s*d(?:ay|ays)?)\b/.test(s)) return 3;
  if (/\b(2\s*months?|60\s*d(?:ay|ays)?)\b/.test(s)) return 60;
  if (/\b(3\s*months?|90\s*d(?:ay|ays)?)\b/.test(s)) return 90;
  if (/\b(annual|yearly|1\s*year|365\s*d(?:ay|ays)?)\b/.test(s)) return 365;
  const numMatch = s.match(/(\d+)\s*[- ]?\s*d(?:ay|ays)?\b/);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    if (Number.isFinite(n) && n > 0 && n <= 366) return n;
  }
  const monthMatch = s.match(/(\d+)\s*month/);
  if (monthMatch) {
    const n = parseInt(monthMatch[1], 10);
    if (Number.isFinite(n) && n > 0 && n <= 12) return n * 30;
  }
  return 0;
}

export function formatValidityLabel(days: number, fallback = ''): string {
  if (days === 1) return '1 Day';
  if (days > 1) return `${days} Days`;
  return String(fallback || '').trim() || 'Unknown';
}

export function detectJunkPlan(params: {
  name: string;
  planType?: string;
  sizeMb: number;
  price: number;
}): { isJunk: boolean; reason?: string } {
  const combined = `${params.name || ''} ${params.planType || ''}`.toLowerCase();
  if (/coupon/.test(combined)) {
    return { isJunk: true, reason: 'Coupon plan flagged for review' };
  }
  if (/\b1\s*tb\b|\b\d+\s*tb\b/.test(combined) || params.sizeMb >= JUNK_SIZE_MB_THRESHOLD) {
    return { isJunk: true, reason: 'Oversized bundle (>= 100GB / 1TB)' };
  }
  if (!Number.isFinite(params.price) || params.price <= 0) {
    return { isJunk: true, reason: 'Invalid zero/negative price' };
  }
  if (params.price >= JUNK_PRICE_THRESHOLD) {
    return {
      isJunk: true,
      reason: `Suspicious high price (₦${params.price.toLocaleString('en-NG')})`,
    };
  }
  return { isJunk: false };
}

/**
 * STRICT MATCH RULE:
 * Two plans match ONLY when:
 *  - network matches exactly (case-insensitive)
 *  - sizeMb matches (strictly same bundle; e.g. 1GB NEVER matches 2GB)
 *  - validityDays matches strictly and is > 0 (e.g. 7 days NEVER matches 30 days)
 */
export function canPlansMatchExactly(
  customer: Pick<CustomerPlanRef, 'network' | 'sizeMb' | 'validityDays'>,
  backup: Pick<MaskawaPlanRecord, 'network' | 'sizeMb' | 'validityDays'>
): { ok: boolean; reason?: string } {
  if (customer.network.toLowerCase() !== backup.network.toLowerCase()) {
    return { ok: false, reason: `Network mismatch (${customer.network} vs ${backup.network})` };
  }
  const cMb = canonicalSizeMbForMatch(customer.sizeMb);
  const bMb = canonicalSizeMbForMatch(backup.sizeMb);
  if (cMb <= 0 || bMb <= 0 || cMb !== bMb) {
    return { ok: false, reason: `Size mismatch (${customer.sizeMb}MB vs ${backup.sizeMb}MB)` };
  }
  if (customer.validityDays <= 0 || backup.validityDays <= 0 || customer.validityDays !== backup.validityDays) {
    return {
      ok: false,
      reason: `Validity mismatch (${customer.validityDays}d vs ${backup.validityDays}d)`,
    };
  }
  return { ok: true };
}

export function isInvalidPhoneError(message: string): boolean {
  return /invalid\s*(phone|mobile|number|recipient)|wrong\s*(number|prefix)|not\s*a\s*valid\s*number|does\s*not\s*match\s*(?:the\s*)?network/i.test(
    String(message || '')
  );
}

export function isProviderLowBalanceError(message: string): boolean {
  return /insufficient\s*(balance|fund)|low\s*balance|fund\s*(your\s*)?wallet|not\s*enough\s*balance/i.test(
    String(message || '')
  );
}

export function isOutOfStockError(message: string): boolean {
  return /out\s*of\s*stock|unavailable|temporarily\s*down|plan\s*(not\s*available|disabled|inactive)|sold\s*out/i.test(
    String(message || '')
  );
}

/**
 * Computes auto-suggested Maskawa mappings strictly by exact network + size + validity.
 * ONLY selects from MANUALLY ENABLED (`isActive === true`) non-junk plans.
 * Never sets `confirmed = true` — Admin must confirm manually.
 */
export function computeAutoSuggestedMappings(
  customerPlans: CustomerPlanRef[],
  maskawaPlans: MaskawaPlanRecord[],
  existingMappings: Record<string, PlanFallbackMapping>
): Record<string, { suggestedMaskawaPlanId: string | null; candidatesCount: number }> {
  const activeBackups = maskawaPlans.filter((m) => m.isActive && !m.isJunk && m.providerCost > 0);
  const result: Record<string, { suggestedMaskawaPlanId: string | null; candidatesCount: number }> = {};

  for (const cp of customerPlans) {
    const existing = existingMappings[cp.id];
    const matches = activeBackups
      .filter((mp) => canPlansMatchExactly(cp, mp).ok)
      .sort((a, b) => a.providerCost - b.providerCost);

    const best = matches[0] || null;
    result[cp.id] = {
      suggestedMaskawaPlanId: best ? best.id : null,
      candidatesCount: matches.length,
    };

    // Do not overwrite already confirmed mapping automatically
    if (existing && !existing.confirmed) {
      existing.suggestedMaskawaPlanId = best ? best.id : null;
      existing.suggestedAt = new Date().toISOString();
    }
  }
  return result;
}

/**
 * Core provider & automatic failover state machine.
 * Pure & dependency-injected so it can be thoroughly unit-tested with simulated outcomes.
 */
export async function executeDataPurchaseWithFailover(
  input: FailoverExecutionInput
): Promise<FailoverExecutionResult> {
  const { customerPlan, maskawaPlan, mapping, config, isPhoneValid } = input;
  const sellingPrice = roundNaira(customerPlan.sellingPrice);
  const attempts: FailoverExecutionResult['attempts'] = [];

  const failRefund = (
    providerUsed: FailoverProviderId,
    opts: {
      fallbackAttempted: boolean;
      primaryFailureReason?: string;
      secondaryFailureReason?: string;
      fallbackBlockedReason?: string;
      customerMessage?: string;
      adminLogNote?: string;
    }
  ): FailoverExecutionResult => ({
    finalState: 'failed',
    providerUsed,
    providerCost: 0,
    sellingPrice,
    profit: 0,
    refunded: true,
    fallbackAttempted: opts.fallbackAttempted,
    fallbackBlockedReason: opts.fallbackBlockedReason,
    primaryFailureReason: opts.primaryFailureReason,
    secondaryFailureReason: opts.secondaryFailureReason,
    customerMessage:
      opts.customerMessage || 'Purchase failed. Your wallet has been refunded automatically.',
    adminLogNote:
      opts.adminLogNote ||
      opts.fallbackBlockedReason ||
      opts.secondaryFailureReason ||
      opts.primaryFailureReason ||
      'Purchase failed and refunded.',
    attempts,
  });

  // 1. Validate phone number BEFORE calling any provider or attempting fallback
  if (!isPhoneValid) {
    return failRefund(config.priority === 'maskawa_first' ? 'maskawa' : 'plusonedata', {
      fallbackAttempted: false,
      primaryFailureReason: 'Invalid phone number',
      customerMessage: 'Invalid phone number. Your wallet has been refunded automatically.',
      adminLogNote: 'Rejected invalid phone number before fallback.',
    });
  }

  const checkMaskawaFallbackEligibility = (): { ok: true; plan: MaskawaPlanRecord } | { ok: false; reason: string } => {
    if (!config.maskawaEnabled) {
      return { ok: false, reason: 'Maskawa backup provider is disabled by Admin.' };
    }
    if (!mapping || !mapping.confirmed || !mapping.maskawaPlanId) {
      return { ok: false, reason: 'No confirmed Maskawa fallback mapping (NONE) for this plan.' };
    }
    if (!maskawaPlan || maskawaPlan.id !== mapping.maskawaPlanId) {
      return { ok: false, reason: 'Mapped Maskawa plan was not found.' };
    }
    if (!maskawaPlan.isActive) {
      return { ok: false, reason: 'Mapped Maskawa plan is disabled by Admin.' };
    }
    if (maskawaPlan.isJunk) {
      return { ok: false, reason: `Mapped Maskawa plan is flagged as junk (${maskawaPlan.junkReason || 'unsafe'}).` };
    }
    const exactMatch = canPlansMatchExactly(customerPlan, maskawaPlan);
    if (!exactMatch.ok) {
      return { ok: false, reason: `Strict match blocked fallback: ${exactMatch.reason}` };
    }
    // SAFETY RULE: Never fallback if Maskawa cost > customer selling price!
    if (maskawaPlan.providerCost > sellingPrice) {
      return {
        ok: false,
        reason: `Fallback blocked: Maskawa cost (₦${maskawaPlan.providerCost.toLocaleString('en-NG')}) exceeds selling price (₦${sellingPrice.toLocaleString('en-NG')}).`,
      };
    }
    return { ok: true, plan: maskawaPlan };
  };

  const runPlusOneAttempt = async (phase: 'primary' | 'fallback'): Promise<ProviderCallOutcome> => {
    const out = await input.callPrimaryPlusOne();
    attempts.push({ provider: 'plusonedata', phase, outcome: out });
    if (out.state === 'timeout') {
      const checked = await input.checkPlusOneStatus();
      attempts.push({ provider: 'plusonedata', phase: 'status_check', outcome: checked });
      if (checked.state === 'success' || checked.state === 'pending') {
        return checked;
      }
      return {
        ...out,
        state: 'failed',
        message: checked.message || out.message || 'Primary provider timed out (confirmed not delivered)',
      };
    }
    return out;
  };

  const runMaskawaAttempt = async (
    plan: MaskawaPlanRecord,
    phase: 'primary' | 'fallback'
  ): Promise<ProviderCallOutcome> => {
    const out = await input.callMaskawa(plan);
    attempts.push({ provider: 'maskawa', phase, outcome: out });
    if (out.state === 'timeout') {
      const checked = await input.checkMaskawaStatus(out.providerTxId);
      attempts.push({ provider: 'maskawa', phase: 'status_check', outcome: checked });
      if (checked.state === 'success' || checked.state === 'pending') {
        return checked;
      }
      return {
        ...out,
        state: 'failed',
        message: checked.message || out.message || 'Backup provider timed out (confirmed not delivered)',
      };
    }
    return out;
  };

  const first: FailoverProviderId =
    config.priority === 'maskawa_first' && config.maskawaEnabled ? 'maskawa' : 'plusonedata';
  const second: FailoverProviderId = first === 'plusonedata' ? 'maskawa' : 'plusonedata';

  // ==================== PRIMARY ATTEMPT ====================
  let primaryOutcome: ProviderCallOutcome;
  let primaryCost = customerPlan.providerCost;

  if (first === 'plusonedata') {
    if (!config.plusonedataEnabled) {
      primaryOutcome = {
        state: 'failed',
        httpStatus: 503,
        message: 'PlusOneData provider is disabled by Admin',
      };
    } else {
      primaryOutcome = await runPlusOneAttempt('primary');
    }
  } else {
    const elig = checkMaskawaFallbackEligibility();
    if (!elig.ok) {
      primaryOutcome = { state: 'failed', httpStatus: 503, message: elig.reason };
    } else {
      primaryCost = elig.plan.providerCost;
      primaryOutcome = await runMaskawaAttempt(elig.plan, 'primary');
    }
  }

  // Primary succeeded!
  if (primaryOutcome.state === 'success') {
    return {
      finalState: 'success',
      providerUsed: first,
      providerCost: roundNaira(primaryCost),
      sellingPrice,
      profit: roundNaira(sellingPrice - primaryCost),
      refunded: false,
      fallbackAttempted: false,
      providerTxId: primaryOutcome.providerTxId,
      providerRef: primaryOutcome.providerRef || input.reference,
      customerMessage: 'Successful',
      adminLogNote: `Delivered via ${first} (no fallback needed).`,
      attempts,
    };
  }

  // Primary is pending (do NOT refund, do NOT retry!)
  if (primaryOutcome.state === 'pending') {
    return {
      finalState: 'pending',
      providerUsed: first,
      providerCost: roundNaira(primaryCost),
      sellingPrice,
      profit: roundNaira(sellingPrice - primaryCost),
      refunded: false,
      fallbackAttempted: false,
      providerTxId: primaryOutcome.providerTxId,
      providerRef: primaryOutcome.providerRef || input.reference,
      customerMessage: 'Processing. Your data will be delivered shortly.',
      adminLogNote: `Pending via ${first}. Awaiting status verification.`,
      attempts,
    };
  }

  // NEVER fallback on invalid phone number errors!
  const invalidNum = Boolean(primaryOutcome.invalidPhone) || isInvalidPhoneError(primaryOutcome.message);
  if (invalidNum) {
    return failRefund(first, {
      fallbackAttempted: false,
      primaryFailureReason: primaryOutcome.message,
      customerMessage: 'Invalid phone number. Your wallet has been refunded automatically.',
      adminLogNote: `No fallback attempted: invalid phone number error (${primaryOutcome.message}).`,
    });
  }

  const primaryFailureReason = primaryOutcome.message || `${first} failed`;

  // ==================== FALLBACK ATTEMPT ====================
  if (second === 'maskawa') {
    const elig = checkMaskawaFallbackEligibility();
    if (!elig.ok) {
      return failRefund('plusonedata', {
        fallbackAttempted: false,
        primaryFailureReason,
        fallbackBlockedReason: elig.reason,
        adminLogNote: `Primary failed (${primaryFailureReason}). ${elig.reason}`,
      });
    }

    const backupOutcome = await runMaskawaAttempt(elig.plan, 'fallback');
    if (backupOutcome.state === 'success') {
      return {
        finalState: 'success',
        providerUsed: 'maskawa',
        providerCost: roundNaira(elig.plan.providerCost),
        sellingPrice,
        profit: roundNaira(sellingPrice - elig.plan.providerCost),
        refunded: false,
        fallbackAttempted: true,
        primaryFailureReason,
        providerTxId: backupOutcome.providerTxId,
        providerRef: backupOutcome.providerRef || input.reference,
        customerMessage: 'Successful', // STRICTLY no provider name!
        adminLogNote: `Failover succeeded via maskawa after plusonedata failed (${primaryFailureReason}).`,
        attempts,
      };
    }

    if (backupOutcome.state === 'pending') {
      return {
        finalState: 'pending',
        providerUsed: 'maskawa',
        providerCost: roundNaira(elig.plan.providerCost),
        sellingPrice,
        profit: roundNaira(sellingPrice - elig.plan.providerCost),
        refunded: false,
        fallbackAttempted: true,
        primaryFailureReason,
        providerTxId: backupOutcome.providerTxId,
        providerRef: backupOutcome.providerRef || input.reference,
        customerMessage: 'Processing. Your data will be delivered shortly.',
        adminLogNote: `Failover pending via maskawa after plusonedata failed (${primaryFailureReason}). Polling status until final result.`,
        attempts,
      };
    }

    return failRefund('maskawa', {
      fallbackAttempted: true,
      primaryFailureReason,
      secondaryFailureReason: backupOutcome.message,
      adminLogNote: `Both providers failed. PlusOneData: ${primaryFailureReason} | Maskawa: ${backupOutcome.message}. Wallet refunded.`,
    });
  }

  // Second is plusonedata (only when priority === 'maskawa_first')
  if (!config.plusonedataEnabled) {
    return failRefund('maskawa', {
      fallbackAttempted: false,
      primaryFailureReason,
      fallbackBlockedReason: 'PlusOneData backup is disabled by Admin.',
    });
  }

  const p1Backup = await runPlusOneAttempt('fallback');
  if (p1Backup.state === 'success') {
    return {
      finalState: 'success',
      providerUsed: 'plusonedata',
      providerCost: roundNaira(customerPlan.providerCost),
      sellingPrice,
      profit: roundNaira(sellingPrice - customerPlan.providerCost),
      refunded: false,
      fallbackAttempted: true,
      primaryFailureReason,
      providerTxId: p1Backup.providerTxId,
      providerRef: p1Backup.providerRef || input.reference,
      customerMessage: 'Successful',
      adminLogNote: `Failover succeeded via plusonedata after maskawa failed (${primaryFailureReason}).`,
      attempts,
    };
  }
  if (p1Backup.state === 'pending') {
    return {
      finalState: 'pending',
      providerUsed: 'plusonedata',
      providerCost: roundNaira(customerPlan.providerCost),
      sellingPrice,
      profit: roundNaira(sellingPrice - customerPlan.providerCost),
      refunded: false,
      fallbackAttempted: true,
      primaryFailureReason,
      providerTxId: p1Backup.providerTxId,
      providerRef: p1Backup.providerRef || input.reference,
      customerMessage: 'Processing. Your data will be delivered shortly.',
      adminLogNote: `Failover pending via plusonedata after maskawa failed (${primaryFailureReason}).`,
      attempts,
    };
  }
  return failRefund('plusonedata', {
    fallbackAttempted: true,
    primaryFailureReason,
    secondaryFailureReason: p1Backup.message,
    adminLogNote: `Both providers failed. Maskawa: ${primaryFailureReason} | PlusOneData: ${p1Backup.message}. Wallet refunded.`,
  });
}

// ==================== LIVE MASKAWASUBAPI.COM HTTP CLIENT ====================

export async function maskawaHttpRequest(
  pathName: string,
  options: { method?: 'GET' | 'POST'; body?: Record<string, any>; timeoutMs?: number } = {}
): Promise<{
  ok: boolean;
  status: number | null;
  url: string;
  data: any;
  rawText: string;
  error?: string;
  timedOut?: boolean;
}> {
  const baseUrl = getValidatedMaskawaBaseUrl();
  const safePath = pathName.startsWith('/') ? pathName : `/${pathName}`;
  const url = `${baseUrl}${safePath}`;
  const token = getMaskawaApiToken();
  const timeoutMs = options.timeoutMs ?? MASKAWA_DEFAULT_TIMEOUT_MS;

  if (!token) {
    return {
      ok: false,
      status: null,
      url,
      data: null,
      rawText: '',
      error: 'MASKAWA_API_TOKEN is not configured on the server.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers: {
        Authorization: `Token ${token}`,
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const rawText = await res.text().catch(() => '');
    let data: any = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = { raw: redactMaskawaSecrets(rawText).slice(0, 1500) };
    }
    return {
      ok: res.ok,
      status: res.status,
      url,
      data,
      rawText: redactMaskawaSecrets(rawText).slice(0, 4000),
    };
  } catch (err: any) {
    const timedOut = err?.name === 'AbortError';
    return {
      ok: false,
      status: null,
      url,
      data: null,
      rawText: '',
      timedOut,
      error: timedOut
        ? `Maskawa request timed out after ${Math.round(timeoutMs / 1000)}s`
        : redactMaskawaSecrets(String(err?.message || 'Network error connecting to MaskawaSub')),
    };
  } finally {
    clearTimeout(timer);
  }
}

export function extractMaskawaBalance(data: any): {
  balance: number | null;
  username?: string;
  email?: string;
} {
  const userObj = data?.user && typeof data.user === 'object' ? data.user : data;
  const rawBal =
    userObj?.wallet_balance ??
    userObj?.balance ??
    userObj?.Account_Balance ??
    data?.wallet_balance ??
    data?.balance ??
    null;
  const num = rawBal !== null && rawBal !== '' ? Number(String(rawBal).replace(/,/g, '')) : NaN;
  return {
    balance: Number.isFinite(num) ? roundNaira(num) : null,
    username: typeof userObj?.username === 'string' ? userObj.username : undefined,
    email: typeof userObj?.email === 'string' ? userObj.email : undefined,
  };
}

/**
 * Parses MaskawaSub catalog from `GET /api/user/` (`Dataplans` nested object)
 * or flat array responses from alternative DRF endpoints.
 * IMPORTANT: Every parsed plan ALWAYS starts with `isActive: false`!
 */
export function parseMaskawaCatalog(rawData: any, nowIso = new Date().toISOString()): MaskawaPlanRecord[] {
  const records: MaskawaPlanRecord[] = [];
  const seen = new Set<string>();

  const pushItem = (item: any, fallbackNetwork?: CanonicalNetwork | null, fallbackType?: string) => {
    if (!item || typeof item !== 'object') return;
    const planId = String(
      item.dataplan_id ?? item.plan_id ?? item.id ?? item.code ?? ''
    ).trim();
    if (!planId) return;

    const net =
      normalizeCanonicalNetwork(item.plan_network ?? item.network_name ?? item.network) ||
      fallbackNetwork ||
      null;
    if (!net) return;

    const rawNetId = Number(item.network ?? item.network_id ?? NaN);
    const networkId =
      Number.isFinite(rawNetId) && rawNetId > 0 ? rawNetId : MASKAWA_DEFAULT_NETWORK_IDS[net];

    const planType = String(item.plan_type ?? item.type ?? item.category ?? fallbackType ?? 'SME').trim() || 'SME';
    const rawSize = String(item.plan ?? item.size ?? item.data_size ?? item.name ?? '').trim();
    const monthValidate = String(item.month_validate ?? item.validity ?? item.duration ?? '').trim();
    const fullName = [
      net,
      rawSize || 'Data',
      planType,
      monthValidate ? `(${monthValidate})` : '',
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

    const priceRaw = Number(
      String(item.plan_amount ?? item.amount ?? item.price ?? item.cost ?? 0).replace(/,/g, '')
    );
    const providerCost = Number.isFinite(priceRaw) ? roundNaira(priceRaw) : 0;
    const sizeMb = parseSizeToMbStrict(rawSize || fullName);
    const sizeLabel = parseSizeLabel(rawSize || fullName);
    const validityDays = parseValidityDaysStrict(monthValidate || rawSize || fullName);
    const validityLabel = formatValidityLabel(validityDays, monthValidate);
    const junk = detectJunkPlan({ name: fullName, planType, sizeMb, price: providerCost });

    const key = `${net.toLowerCase()}|${planId}`;
    if (seen.has(key)) return;
    seen.add(key);

    records.push({
      id: `mk_${net.toLowerCase()}_${planId}`,
      provider: 'maskawa',
      providerPlanId: planId,
      network: net,
      networkId,
      planType,
      name: fullName,
      sizeLabel,
      sizeMb,
      validityLabel,
      validityDays,
      providerCost,
      sellingPrice: providerCost > 0 && !junk.isJunk ? roundNaira(providerCost + 50) : providerCost,
      isActive: false, // STRICT: Always start DISABLED — Admin must manually enable!
      isJunk: junk.isJunk,
      junkReason: junk.reason,
      updatedAt: nowIso,
    });
  };

  // Shape 1: MSOrg GET /api/user/ -> { Dataplans: { MTN_PLAN: { ALL: [...], SME: [...] }, ... } }
  const dataplansObj = rawData?.Dataplans ?? rawData?.dataplans ?? rawData?.data?.Dataplans;
  if (dataplansObj && typeof dataplansObj === 'object' && !Array.isArray(dataplansObj)) {
    for (const [groupKey, groupVal] of Object.entries(dataplansObj)) {
      const groupNet = normalizeCanonicalNetwork(groupKey.replace(/_PLAN$/i, ''));
      if (Array.isArray(groupVal)) {
        for (const item of groupVal) pushItem(item, groupNet);
      } else if (groupVal && typeof groupVal === 'object') {
        for (const [subKey, subVal] of Object.entries(groupVal as Record<string, any>)) {
          if (Array.isArray(subVal)) {
            const subType = subKey === 'ALL' ? undefined : subKey;
            for (const item of subVal) pushItem(item, groupNet, subType);
          }
        }
      }
    }
  }

  // Shape 2: Flat array or { results: [...] } / { data: [...] }
  if (records.length === 0) {
    const arr = Array.isArray(rawData)
      ? rawData
      : Array.isArray(rawData?.results)
      ? rawData.results
      : Array.isArray(rawData?.data)
      ? rawData.data
      : Array.isArray(rawData?.plans)
      ? rawData.plans
      : [];
    for (const item of arr) pushItem(item);
  }

  return records;
}

export function interpretMaskawaPurchaseOutcome(
  httpStatus: number | null,
  data: any,
  fallbackError?: string,
  timedOut?: boolean
): ProviderCallOutcome {
  if (timedOut || httpStatus === null) {
    return {
      state: 'timeout',
      httpStatus: null,
      message: fallbackError || 'No response from MaskawaSub (timeout)',
    };
  }

  const msg = String(
    data?.api_response ??
      data?.message ??
      data?.msg ??
      data?.detail ??
      data?.error ??
      (Array.isArray(data?.mobile_number) ? data.mobile_number[0] : '') ??
      (Array.isArray(data?.plan) ? data.plan[0] : '') ??
      (Array.isArray(data?.network) ? data.network[0] : '') ??
      fallbackError ??
      `HTTP ${httpStatus}`
  ).trim();

  const statusText = String(data?.Status ?? data?.status ?? '').trim().toLowerCase();
  const providerTxId = data?.id !== undefined && data?.id !== null ? String(data.id) : undefined;
  const providerRef =
    typeof data?.ident === 'string' && data.ident.trim() ? data.ident.trim() : undefined;

  if (httpStatus >= 200 && httpStatus < 300) {
    if (['successful', 'success', 'completed', 'delivered'].includes(statusText)) {
      return {
        state: 'success',
        httpStatus,
        providerTxId,
        providerRef,
        message: msg || 'Delivered',
        raw: sanitizeMaskawaForLog(data),
      };
    }
    if (['processing', 'pending', 'queued', 'in_progress'].includes(statusText)) {
      return {
        state: 'pending',
        httpStatus,
        providerTxId,
        providerRef,
        message: msg || 'Processing (pending delivery)',
        raw: sanitizeMaskawaForLog(data),
      };
    }
    if (['failed', 'error', 'cancelled', 'refunded'].includes(statusText)) {
      return {
        state: 'failed',
        httpStatus,
        providerTxId,
        providerRef,
        message: msg || 'Failed',
        invalidPhone: isInvalidPhoneError(msg),
        lowBalance: isProviderLowBalanceError(msg),
        outOfStock: isOutOfStockError(msg),
        raw: sanitizeMaskawaForLog(data),
      };
    }
    // Ambiguous 2xx without explicit status -> treat as pending (never double-deliver!)
    return {
      state: 'pending',
      httpStatus,
      providerTxId,
      providerRef,
      message: msg || 'Order accepted; verifying delivery status',
      raw: sanitizeMaskawaForLog(data),
    };
  }

  return {
    state: 'failed',
    httpStatus,
    providerTxId,
    providerRef,
    message: msg || `HTTP ${httpStatus}`,
    invalidPhone: isInvalidPhoneError(msg),
    lowBalance: isProviderLowBalanceError(msg),
    outOfStock: isOutOfStockError(msg),
    raw: sanitizeMaskawaForLog(data),
  };
}
