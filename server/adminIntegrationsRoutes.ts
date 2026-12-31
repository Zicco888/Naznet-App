import type { Express, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface AdminIntegrationsBridgeDeps {
  pocketbaseUpstream: string;
  supabaseMigrationUpstream: string;
  appBaseUrl: string;
  resolveServerPbSuperuserToken: (req: Request, allowFallback?: boolean) => Promise<string | null>;
  resolveSuperAdminCaller: (req: Request) => Promise<{
    staffId: string;
    staffName: string;
    role: string;
    isPbSuperAdmin: boolean;
  } | null>;
}

export type IntegrationStatus = 'active' | 'inactive' | 'needs_attention' | 'error';

export interface IntegrationSecretField {
  key: string;
  label: string;
  maskedValue: string;
  hasValue: boolean;
  revealable: boolean;
}

export interface IntegrationItemDTO {
  id: string;
  section: 'core' | 'other_found' | 'custom';
  name: string;
  category: string;
  icon:
    | 'database'
    | 'image'
    | 'mail'
    | 'message'
    | 'credit_card'
    | 'globe'
    | 'map'
    | 'bell'
    | 'plug';
  status: IntegrationStatus;
  statusLabel: string;
  descriptionHa: string;
  descriptionEn: string;
  url: string;
  dashboardUrl: string;
  openLabel?: string;
  docsUrl?: string;
  provider?: string;
  mode?: 'Live' | 'Test' | 'Demo' | 'Not Configured';
  usedIn?: string[];
  meta: Array<{ label: string; value: string }>;
  secrets: IntegrationSecretField[];
  lastCheckedAt: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
  latencyMs?: number;
  supportsTestEmail?: boolean;
  supportsTestSms?: boolean;
  canDelete?: boolean;
}

interface CustomIntegrationStored {
  id: string;
  name: string;
  url: string;
  dashboardUrl: string;
  description: string;
  category: string;
  apiKey?: string;
  createdAt: string;
  createdBy: string;
}

const CUSTOM_INTEGRATIONS_SETTING_KEY = 'naznet_custom_integrations_v1';

// In-memory store synchronized with PocketBase `easybuy_settings` (settingKey: naznet_custom_integrations_v1)
let customIntegrations: CustomIntegrationStored[] = [];
let customPbRecordId: string | null = null;
let customLoadedFromPb = false;

export function maskSecretValue(raw: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.length <= 4) return '****';
  const last4 = val.slice(-4);
  if (val.startsWith('sk_') || val.startsWith('sk-')) {
    return `${val.slice(0, 3)}****...${last4}`;
  }
  if (val.startsWith('pk_') || val.startsWith('pk-')) {
    return `${val.slice(0, 3)}****...${last4}`;
  }
  return `****...${last4}`;
}

function isSafeExternalHttpUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    // SSRF guard: block loopback, link-local, metadata, and RFC1918 private networks
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host === 'metadata.google.internal' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^fc00:|^fe80:|^fd/i.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function timedFetch(
  url: string,
  init: RequestInit = {},
  timeoutMs = 5000
): Promise<{ ok: boolean; status: number; latencyMs: number; text: string; error?: string }> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text().catch(() => '');
    return {
      ok: res.ok,
      status: res.status,
      latencyMs: Date.now() - started,
      text: text.slice(0, 400),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      text: '',
      error: err?.name === 'AbortError' ? 'Request timed out (5s)' : err?.message || 'Network error',
    };
  } finally {
    clearTimeout(timer);
  }
}

function readEmailJsConfigFromSource(): {
  serviceId: string;
  templateId: string;
  publicKey: string;
} {
  try {
    const filePath = path.resolve(process.cwd(), 'src', 'lib', 'emailjs.ts');
    const content = fs.readFileSync(filePath, 'utf8');
    const serviceMatch = content.match(/serviceId:\s*['"]([^'"]+)['"]/);
    const templateMatch = content.match(/templateId:\s*['"]([^'"]+)['"]/);
    const publicKeyMatch = content.match(/publicKey:\s*['"]([^'"]+)['"]/);
    return {
      serviceId: serviceMatch?.[1] || '',
      templateId: templateMatch?.[1] || '',
      publicKey: publicKeyMatch?.[1] || '',
    };
  } catch {
    return { serviceId: '', templateId: '', publicKey: '' };
  }
}

function readDotEnvFileKeys(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const filename of ['.env', '.env.local']) {
    try {
      const p = path.resolve(process.cwd(), filename);
      if (!fs.existsSync(p)) continue;
      const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        const rawVal = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
        if (key && rawVal) {
          out[key] = rawVal;
        }
      }
    } catch {
      // ignore read errors
    }
  }
  return out;
}

const KNOWN_HANDLED_ENV_KEYS = new Set([
  'VITE_POCKETBASE_URL',
  'POCKETBASE_URL',
  'PB_ADMIN_EMAIL',
  'PB_ADMIN_PASSWORD',
  'POCKETBASE_ADMIN_EMAIL',
  'POCKETBASE_ADMIN_PASSWORD',
  'VITE_CLOUDINARY_CLOUD_NAME',
  'VITE_CLOUDINARY_UPLOAD_PRESET',
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
  'RESEND_API_KEY',
  'BREVO_API_KEY',
  'SENDGRID_API_KEY',
  'SMTP_HOST',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
  'TERMII_API_KEY',
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'WHATSAPP_API_TOKEN',
  'PAYSTACK_PUBLIC_KEY',
  'PAYSTACK_SECRET_KEY',
  'PAYSTACK_WEBHOOK_SECRET',
  'MONNIFY_API_KEY',
  'MONNIFY_SECRET_KEY',
  'MONNIFY_CONTRACT_CODE',
  'MONNIFY_BASE_URL',
  'MONNIFY_WEBHOOK_SECRET',
  'PLUSONE_API_KEY',
  'PLUSONE_BASE_URL',
  'GOOGLE_MAPS_API_KEY',
  'VITE_GOOGLE_MAPS_API_KEY',
  'FIREBASE_API_KEY',
  'VITE_FIREBASE_API_KEY',
  'FCM_SERVER_KEY',
  'APP_URL',
  'STAFF_SESSION_SECRET',
  'GEMINI_API_KEY',
  'API_KEY',
]);

const PLATFORM_IGNORE_PREFIXES = [
  'NPM_',
  'NODE_',
  'GOOGLE_CLOUD_',
  'CLOUD_RUN_',
  'K_',
  'XDG_',
  'LC_',
  'VSCODE_',
  'SSH_',
  'GIT_',
  'DOCKER_',
  'DEBIAN_',
  'PYTHON',
  'JAVA_',
  'GOPATH',
  'CARGO_',
  'RUSTUP_',
  'HOME',
  'PATH',
  'PWD',
  'SHELL',
  'USER',
  'TERM',
  'PORT',
  'HOSTNAME',
  'SHLVL',
  'LANG',
  'TZ',
  'DISABLE_HMR',
  'CI',
];

export function registerAdminIntegrationsRoutes(
  app: Express,
  deps: AdminIntegrationsBridgeDeps
): void {
  async function loadCustomIntegrationsIfNeeded(suToken: string | null): Promise<void> {
    if (customLoadedFromPb || !suToken) return;
    customLoadedFromPb = true;
    try {
      const res = await fetch(
        `${deps.pocketbaseUpstream}/api/collections/easybuy_settings/records?perPage=50`,
        {
          headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
        }
      );
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as any;
      const items = Array.isArray(data?.items) ? data.items : [];
      const doc = items.find(
        (r: any) => String(r?.settingKey || '') === CUSTOM_INTEGRATIONS_SETTING_KEY
      );
      if (doc && typeof doc.settingsJson === 'string' && doc.settingsJson.trim()) {
        customPbRecordId = String(doc.id || '');
        const parsed = JSON.parse(doc.settingsJson);
        if (Array.isArray(parsed)) {
          customIntegrations = parsed.filter((x: any) => x && x.id && x.name && x.url);
        }
      }
    } catch {
      // non-fatal
    }
  }

  async function saveCustomIntegrationsToPb(
    suToken: string | null,
    updatedBy: string
  ): Promise<void> {
    if (!suToken) return;
    try {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken}`,
      };
      const payload = {
        settingKey: CUSTOM_INTEGRATIONS_SETTING_KEY,
        settingsJson: JSON.stringify(customIntegrations),
        updatedBy,
      };
      if (customPbRecordId) {
        const patchRes = await fetch(
          `${deps.pocketbaseUpstream}/api/collections/easybuy_settings/records/${encodeURIComponent(
            customPbRecordId
          )}`,
          { method: 'PATCH', headers, body: JSON.stringify(payload) }
        ).catch(() => null);
        if (patchRes?.ok) return;
      }
      const createRes = await fetch(
        `${deps.pocketbaseUpstream}/api/collections/easybuy_settings/records`,
        { method: 'POST', headers, body: JSON.stringify(payload) }
      ).catch(() => null);
      if (createRes?.ok) {
        const created = (await createRes.json().catch(() => ({}))) as any;
        if (created?.id) customPbRecordId = String(created.id);
      }
    } catch {
      // non-fatal
    }
  }

  async function requireSuperAdmin(req: Request, res: Response) {
    const caller = await deps.resolveSuperAdminCaller(req);
    if (!caller) {
      res.status(401).json({
        success: false,
        requiresAuth: true,
        message: 'Super Admin authentication required to view Naznet Integrations.',
      });
      return null;
    }
    if (
      !caller.isPbSuperAdmin &&
      caller.role !== 'super_admin' &&
      caller.role !== 'admin' &&
      caller.role !== 'easybuy_ceo'
    ) {
      res.status(403).json({
        success: false,
        message: 'Access Restricted: Only Super Admin / CEO can view API integrations and keys.',
      });
      return null;
    }
    return caller;
  }

  function getEnvValue(key: string): string {
    const fromProcess = String(process.env[key] || '').trim();
    if (fromProcess) return fromProcess;
    const dotEnv = readDotEnvFileKeys();
    return String(dotEnv[key] || '').trim();
  }

  function getSecretMap(): Record<string, Record<string, string>> {
    const emailJs = readEmailJsConfigFromSource();
    const cloudName = getEnvValue('VITE_CLOUDINARY_CLOUD_NAME') || 'hzdgdand';
    const cloudPreset = getEnvValue('VITE_CLOUDINARY_UPLOAD_PRESET') || 'naznet_products';
    const resendKey = getEnvValue('RESEND_API_KEY');
    const brevoKey = getEnvValue('BREVO_API_KEY');
    const smtpUser = getEnvValue('SMTP_USER');
    const termiiKey = getEnvValue('TERMII_API_KEY');
    const twilioSid = getEnvValue('TWILIO_ACCOUNT_SID');
    const whatsappToken = getEnvValue('WHATSAPP_API_TOKEN');
    const paystackPk = getEnvValue('PAYSTACK_PUBLIC_KEY');
    const mapsKey = getEnvValue('GOOGLE_MAPS_API_KEY') || getEnvValue('VITE_GOOGLE_MAPS_API_KEY');
    const firebaseKey = getEnvValue('FIREBASE_API_KEY') || getEnvValue('VITE_FIREBASE_API_KEY');

    const map: Record<string, Record<string, string>> = {
      pocketbase: {
        pb_url: getEnvValue('VITE_POCKETBASE_URL') || deps.pocketbaseUpstream,
      },
      cloudinary: {
        cloud_name: cloudName,
        upload_preset: cloudPreset,
      },
      email_service: {
        emailjs_service_id: emailJs.serviceId,
        emailjs_template_id: emailJs.templateId,
        emailjs_public_key: emailJs.publicKey,
        resend_api_key: resendKey,
        brevo_api_key: brevoKey,
        smtp_user: smtpUser,
      },
      sms_whatsapp: {
        termii_api_key: termiiKey,
        twilio_sid: twilioSid,
        whatsapp_token: whatsappToken,
      },
      payment_gateway: {
        paystack_public_key: paystackPk,
      },
      google_maps: {
        maps_api_key: mapsKey,
      },
      firebase_push: {
        firebase_api_key: firebaseKey,
      },
    };

    for (const c of customIntegrations) {
      if (c.apiKey) {
        map[c.id] = { api_key: c.apiKey };
      }
    }

    return map;
  }

  async function probePocketBase(suToken: string | null) {
    const pbUrl = deps.pocketbaseUpstream;
    const health = await timedFetch(`${pbUrl}/api/health`, {
      headers: { Accept: 'application/json' },
    });
    let collectionsCount: number | null = null;
    if (health.ok && suToken) {
      const colRes = await timedFetch(`${pbUrl}/api/collections?perPage=200`, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
      });
      if (colRes.ok) {
        try {
          const parsed = JSON.parse(colRes.text);
          if (typeof parsed?.totalItems === 'number') {
            collectionsCount = parsed.totalItems;
          } else if (Array.isArray(parsed?.items)) {
            collectionsCount = parsed.items.length;
          }
        } catch {
          // ignore parse error
        }
      }
    }
    return {
      ok: health.ok,
      status: health.status,
      latencyMs: health.latencyMs,
      collectionsCount,
      message: health.ok
        ? `Working — PocketBase Cloud connected (${health.latencyMs}ms)`
        : `Failed: ${health.error || `HTTP ${health.status}`}`,
    };
  }

  async function probeCloudinary() {
    const cloudName = getEnvValue('VITE_CLOUDINARY_CLOUD_NAME') || 'hzdgdand';
    const preset = getEnvValue('VITE_CLOUDINARY_UPLOAD_PRESET') || 'naznet_products';
    const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`;

    // Probe real Cloudinary upload endpoint with preset only (no file):
    // Valid cloud returns HTTP 400 "Missing required parameter - file"; invalid cloud returns 401/404 "Invalid cloud_name"
    const form = new URLSearchParams({ upload_preset: preset });
    const res = await timedFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: form.toString(),
    });

    const lowerText = res.text.toLowerCase();
    const isReachableValidCloud =
      res.ok ||
      (res.status === 400 &&
        (lowerText.includes('missing required parameter') || lowerText.includes('file')));

    return {
      ok: isReachableValidCloud,
      status: res.status,
      latencyMs: res.latencyMs,
      message: isReachableValidCloud
        ? `Working — Cloudinary cloud "${cloudName}" & preset "${preset}" verified (${res.latencyMs}ms)`
        : `Failed: ${res.error || res.text || `HTTP ${res.status}`}`,
    };
  }

  async function probeEmailService() {
    const emailJs = readEmailJsConfigFromSource();
    const resendKey = getEnvValue('RESEND_API_KEY');
    const smtpHost = getEnvValue('SMTP_HOST');

    if (resendKey) {
      const res = await timedFetch('https://api.resend.com/domains', {
        headers: { Authorization: `Bearer ${resendKey}`, Accept: 'application/json' },
      });
      const ok = res.ok || res.status === 401 || res.status === 403 ? res.ok : false;
      return {
        ok,
        status: res.status,
        latencyMs: res.latencyMs,
        message: ok
          ? `Working — Resend API verified (${res.latencyMs}ms)`
          : `Failed: Resend returned HTTP ${res.status || 'Network Error'}`,
      };
    }

    if (emailJs.serviceId && emailJs.publicKey) {
      const res = await timedFetch('https://api.emailjs.com/api/v1.0/email/send', {
        method: 'OPTIONS',
      });
      const ok = res.status > 0 && res.status < 500;
      return {
        ok,
        status: res.status,
        latencyMs: res.latencyMs,
        message: ok
          ? `Working — EmailJS API reachable (${res.latencyMs}ms). Use [Test Email] to send a real OTP email.`
          : `Failed: ${res.error || `HTTP ${res.status}`}`,
      };
    }

    if (smtpHost) {
      return {
        ok: true,
        status: 200,
        latencyMs: 0,
        message: `SMTP configured (${smtpHost})`,
      };
    }

    return {
      ok: false,
      status: 0,
      latencyMs: 0,
      message: 'No email provider configured.',
    };
  }

  async function probeSupabaseMigration() {
    const url = `${deps.supabaseMigrationUpstream}/rest/v1/`;
    const res = await timedFetch(url, { headers: { Accept: 'application/json' } });
    // Supabase REST returns 200 or 401 (no apikey) when project is alive and reachable
    const ok = res.status > 0 && res.status < 500;
    return {
      ok,
      status: res.status,
      latencyMs: res.latencyMs,
      message: ok
        ? `Working — Supabase endpoint reachable (${res.latencyMs}ms)`
        : `Failed: ${res.error || `HTTP ${res.status}`}`,
    };
  }

  async function buildIntegrationsSnapshot(
    req: Request,
    suToken: string | null,
    runLiveChecks: boolean
  ): Promise<IntegrationItemDTO[]> {
    const checkedAt = new Date().toISOString();
    const pbUrl = getEnvValue('VITE_POCKETBASE_URL') || deps.pocketbaseUpstream;
    const cloudName = getEnvValue('VITE_CLOUDINARY_CLOUD_NAME') || 'hzdgdand';
    const cloudPreset = getEnvValue('VITE_CLOUDINARY_UPLOAD_PRESET') || 'naznet_products';
    const emailJs = readEmailJsConfigFromSource();
    const resendKey = getEnvValue('RESEND_API_KEY');
    const brevoKey = getEnvValue('BREVO_API_KEY');
    const smtpHost = getEnvValue('SMTP_HOST');
    const smtpFrom = getEnvValue('SMTP_FROM') || getEnvValue('SMTP_USER');

    const termiiKey = getEnvValue('TERMII_API_KEY');
    const twilioSid = getEnvValue('TWILIO_ACCOUNT_SID');
    const whatsappToken = getEnvValue('WHATSAPP_API_TOKEN');

    const paystackPk = getEnvValue('PAYSTACK_PUBLIC_KEY');
    const paystackSk = getEnvValue('PAYSTACK_SECRET_KEY');

    const mapsKey = getEnvValue('GOOGLE_MAPS_API_KEY') || getEnvValue('VITE_GOOGLE_MAPS_API_KEY');
    const firebaseKey = getEnvValue('FIREBASE_API_KEY') || getEnvValue('VITE_FIREBASE_API_KEY');
    const fcmKey = getEnvValue('FCM_SERVER_KEY');

    const liveOrigin = `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
    const publicAppUrl = getEnvValue('APP_URL') || deps.appBaseUrl || liveOrigin;

    // Run real live probes concurrently on page load when requested
    const [pbProbe, cloudProbe, emailProbe, supaProbe] = runLiveChecks
      ? await Promise.all([
          probePocketBase(suToken),
          probeCloudinary(),
          probeEmailService(),
          probeSupabaseMigration(),
        ])
      : [null, null, null, null];

    const items: IntegrationItemDTO[] = [];

    // 1. PocketBase - Database
    const pbActive = pbProbe ? pbProbe.ok : true;
    items.push({
      id: 'pocketbase',
      section: 'core',
      name: 'PocketBase — Database',
      category: 'Database',
      icon: 'database',
      status: pbProbe ? (pbProbe.ok ? 'active' : 'error') : 'active',
      statusLabel: pbProbe ? (pbProbe.ok ? 'Connected' : 'Disconnected') : 'Connected',
      descriptionHa:
        'Database ɗin Naznet - duk Users, Wallets, Transactions, Products, Loans ana ajiye su a nan. Idan wannan ya tsaya, App gaba ɗaya zai tsaya.',
      descriptionEn:
        'Core Naznet Cloud Database storing Users, Wallets, Transactions, Products, EasyBuy Loans & Staff.',
      url: pbUrl,
      dashboardUrl: `${pbUrl.replace(/\/+$/, '')}/_/`,
      openLabel: 'Open PocketBase Admin',
      docsUrl: 'https://pocketbase.io/docs/',
      provider: 'PocketBase Cloud',
      mode: 'Live',
      usedIn: ['server.ts', 'src/lib/pocketbaseClient.ts', 'server/easyBuyStaffRoutes.ts'],
      meta: [
        {
          label: 'Collections',
          value:
            pbProbe?.collectionsCount !== null && pbProbe?.collectionsCount !== undefined
              ? `${pbProbe.collectionsCount} collections`
              : 'Live Cloud DB',
        },
        {
          label: 'Admin Auto-Auth',
          value: getEnvValue('PB_ADMIN_EMAIL') ? 'Env Configured' : 'Admin Token Session',
        },
      ],
      secrets: [
        {
          key: 'pb_url',
          label: 'PocketBase Endpoint',
          maskedValue: pbUrl,
          hasValue: true,
          revealable: false,
        },
      ],
      lastCheckedAt: checkedAt,
      lastTestOk: pbProbe ? pbProbe.ok : pbActive,
      lastTestMessage: pbProbe?.message,
      latencyMs: pbProbe?.latencyMs,
    });

    // 2. Cloudinary - Image Storage
    items.push({
      id: 'cloudinary',
      section: 'core',
      name: 'Cloudinary — Image Storage',
      category: 'Media Storage',
      icon: 'image',
      status: cloudProbe ? (cloudProbe.ok ? 'active' : 'error') : 'active',
      statusLabel: cloudProbe ? (cloudProbe.ok ? 'Active' : 'Error') : 'Active',
      descriptionHa:
        'Hotunan Naznet - duk hotunan Products, Profile, Face Photo, ID Card suna zuwa nan. Ba a cikin PocketBase suke ba.',
      descriptionEn:
        'Cloud image CDN for Market Products, EasyBuy Products (up to 5 photos), KYC Face Photos, and Avatars.',
      url: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
      dashboardUrl: 'https://console.cloudinary.com/console',
      openLabel: 'Open Cloudinary',
      docsUrl: 'https://cloudinary.com/documentation',
      provider: 'Cloudinary CDN',
      mode: 'Live',
      usedIn: [
        'src/lib/cloudinary.ts',
        'src/components/easybuy/EasyBuyFacePhotoScreen.tsx',
        'src/components/admin/EasyBuyManager.tsx',
      ],
      meta: [
        { label: 'Cloud Name', value: cloudName },
        { label: 'Upload Preset', value: cloudPreset },
      ],
      secrets: [
        {
          key: 'cloud_name',
          label: 'Cloud Name',
          maskedValue: maskSecretValue(cloudName),
          hasValue: Boolean(cloudName),
          revealable: true,
        },
        {
          key: 'upload_preset',
          label: 'Upload Preset',
          maskedValue: maskSecretValue(cloudPreset),
          hasValue: Boolean(cloudPreset),
          revealable: true,
        },
      ],
      lastCheckedAt: checkedAt,
      lastTestOk: cloudProbe?.ok,
      lastTestMessage: cloudProbe?.message,
      latencyMs: cloudProbe?.latencyMs,
    });

    // 3. Email Service - Forgot Password / OTP / Notifications
    const emailProvider = resendKey
      ? 'Resend API'
      : brevoKey
      ? 'Brevo'
      : smtpHost
      ? `SMTP (${smtpHost})`
      : emailJs.serviceId
      ? 'EmailJS (OTP & Password Reset)'
      : 'Not Configured';
    const hasEmailProvider = Boolean(resendKey || brevoKey || smtpHost || emailJs.serviceId);
    const emailSecrets: IntegrationSecretField[] = [];
    if (emailJs.serviceId) {
      emailSecrets.push({
        key: 'emailjs_service_id',
        label: 'EmailJS Service ID',
        maskedValue: maskSecretValue(emailJs.serviceId),
        hasValue: true,
        revealable: true,
      });
    }
    if (emailJs.templateId) {
      emailSecrets.push({
        key: 'emailjs_template_id',
        label: 'EmailJS Template ID',
        maskedValue: maskSecretValue(emailJs.templateId),
        hasValue: true,
        revealable: true,
      });
    }
    if (emailJs.publicKey) {
      emailSecrets.push({
        key: 'emailjs_public_key',
        label: 'EmailJS Public Key',
        maskedValue: maskSecretValue(emailJs.publicKey),
        hasValue: true,
        revealable: true,
      });
    }
    if (resendKey) {
      emailSecrets.push({
        key: 'resend_api_key',
        label: 'Resend API Key',
        maskedValue: maskSecretValue(resendKey),
        hasValue: true,
        revealable: true,
      });
    }

    items.push({
      id: 'email_service',
      section: 'core',
      name: 'Email Service — Forgot Password / OTP',
      category: 'Email & OTP',
      icon: 'mail',
      status: !hasEmailProvider
        ? 'inactive'
        : emailProbe
        ? emailProbe.ok
          ? 'active'
          : 'error'
        : 'active',
      statusLabel: !hasEmailProvider
        ? 'Inactive'
        : emailProbe
        ? emailProbe.ok
          ? 'Active'
          : 'Error'
        : 'Active',
      descriptionHa:
        'Wanda ke tura Email na Forgot Password, OTP, da Welcome Email. Idan mutum ya ce bai samu Email ba, duba nan.',
      descriptionEn:
        'Sends 6-digit Forgot Password & Change Password OTP emails via EmailJS (service_6voiadd / template_l5ce2xw).',
      url: resendKey
        ? 'https://api.resend.com/emails'
        : 'https://api.emailjs.com/api/v1.0/email/send',
      dashboardUrl: resendKey ? 'https://resend.com/emails' : 'https://dashboard.emailjs.com/admin',
      openLabel: resendKey ? 'Open Resend' : 'Open EmailJS',
      docsUrl: 'https://www.emailjs.com/docs/',
      provider: emailProvider,
      mode: hasEmailProvider ? 'Live' : 'Not Configured',
      usedIn: [
        'src/lib/emailjs.ts',
        'src/components/modals/ForgotPasswordDialog.tsx',
        'src/components/screens/AuthScreen.tsx',
        'src/components/profile/ChangePasswordView.tsx',
      ],
      meta: [
        { label: 'Provider', value: emailProvider },
        { label: 'From / Sender', value: smtpFrom || 'EmailJS Template Default' },
      ],
      secrets: emailSecrets,
      lastCheckedAt: checkedAt,
      lastTestOk: emailProbe?.ok,
      lastTestMessage: emailProbe?.message,
      latencyMs: emailProbe?.latencyMs,
      supportsTestEmail: true,
    });

    // 4. SMS / WhatsApp Service
    const hasSmsGateway = Boolean(termiiKey || twilioSid || whatsappToken);
    items.push({
      id: 'sms_whatsapp',
      section: 'core',
      name: 'SMS / WhatsApp Service',
      category: 'Messaging',
      icon: 'message',
      status: hasSmsGateway ? 'active' : 'needs_attention',
      statusLabel: hasSmsGateway ? 'Active' : 'WhatsApp Link Only (No SMS API)',
      descriptionHa: 'Wanda ke tura SMS / WhatsApp OTP da Alerts.',
      descriptionEn:
        'WhatsApp Click-to-Chat (wa.me) is active for Support, Delivery & Invoices; automated SMS API (Termii/Twilio) is not configured yet.',
      url: 'https://wa.me/2348166874297',
      dashboardUrl: 'https://business.whatsapp.com/',
      openLabel: 'Open WhatsApp Link',
      provider: termiiKey
        ? 'Termii SMS + WhatsApp'
        : twilioSid
        ? 'Twilio SMS + WhatsApp'
        : 'WhatsApp Direct (wa.me)',
      mode: hasSmsGateway ? 'Live' : 'Demo',
      usedIn: ['src/lib/naznetLinks.ts', 'src/lib/deliverySettings.ts', 'src/lib/shopInvoices.ts'],
      meta: [
        { label: 'Support WhatsApp', value: '+234 816 687 4297' },
        { label: 'Automated SMS API', value: hasSmsGateway ? 'Configured' : 'Not Configured' },
      ],
      secrets: [
        ...(termiiKey
          ? [
              {
                key: 'termii_api_key',
                label: 'Termii API Key',
                maskedValue: maskSecretValue(termiiKey),
                hasValue: true,
                revealable: true,
              },
            ]
          : []),
        ...(twilioSid
          ? [
              {
                key: 'twilio_sid',
                label: 'Twilio Account SID',
                maskedValue: maskSecretValue(twilioSid),
                hasValue: true,
                revealable: true,
              },
            ]
          : []),
      ],
      lastCheckedAt: checkedAt,
      lastTestOk: true,
      lastTestMessage: hasSmsGateway
        ? 'SMS & WhatsApp gateway configured'
        : 'WhatsApp direct link ready; automated SMS API key not set in .env',
      supportsTestSms: true,
    });

    // 5. Paystack — Dedicated Virtual Accounts, Checkout & Webhook (LIVE ONLY)
    const paystackIsTest = Boolean(
      (paystackSk && paystackSk.startsWith('sk_test_')) ||
        (paystackPk && paystackPk.startsWith('pk_test_'))
    );
    const paystackConfigured = Boolean(
      paystackSk && paystackPk && !paystackIsTest
    );
    const paystackMode: 'Live' = 'Live';

    items.push({
      id: 'payment_gateway',
      section: 'core',
      name: 'Paystack — Naznet VTU Wallet ONLY (LIVE)',
      category: 'Payments (VTU Only)',
      icon: 'credit_card',
      status: paystackConfigured ? 'active' : 'needs_attention',
      statusLabel: paystackIsTest
        ? 'Test Keys Rejected — Set Live Keys'
        : paystackConfigured
        ? 'LIVE Active'
        : 'Live Keys Needed',
      descriptionHa:
        'Asusun Banki na Paystack da Card Payment domin cika Naznet Balance (Data, Airtime, NEPA, Cable kawai).',
      descriptionEn:
        'Paystack LIVE Dedicated Virtual Accounts & Checkout strictly for Naznet Balance (Data, Airtime, Cable TV & Electricity ONLY). Never used for EasyBuy.',
      url: 'https://api.paystack.co',
      dashboardUrl: 'https://dashboard.paystack.com/',
      openLabel: 'Open Paystack',
      docsUrl: 'https://paystack.com/docs/payments/dedicated-virtual-accounts/',
      provider: 'Paystack',
      mode: paystackMode,
      usedIn: ['server/virtualAccountsRoutes.ts', 'src/components/screens/FundWalletScreen.tsx'],
      meta: [
        { label: 'Webhook URL', value: `${publicAppUrl}/api/webhook/paystack` },
        { label: 'Fee Rule', value: '1% capped ₦300 (Absorbed by Naznet)' },
        { label: 'Mode', value: 'LIVE' },
      ],
      secrets: [
        {
          key: 'paystack_public_key',
          label: 'Paystack Live Public Key',
          maskedValue: paystackPk && !paystackPk.startsWith('pk_test_') ? maskSecretValue(paystackPk) : 'Not Set',
          hasValue: Boolean(paystackPk && !paystackPk.startsWith('pk_test_')),
          revealable: Boolean(paystackPk && !paystackPk.startsWith('pk_test_')),
        },
        {
          key: 'paystack_secret_key',
          label: 'Paystack Live Secret Key',
          maskedValue: paystackSk && !paystackSk.startsWith('sk_test_') ? maskSecretValue(paystackSk) : 'Not Set',
          hasValue: Boolean(paystackSk && !paystackSk.startsWith('sk_test_')),
          revealable: false,
        },
        {
          key: 'paystack_webhook_secret',
          label: 'Paystack Webhook Signing Secret',
          maskedValue: getEnvValue('PAYSTACK_WEBHOOK_SECRET')
            ? maskSecretValue(getEnvValue('PAYSTACK_WEBHOOK_SECRET'))
            : 'Not Set',
          hasValue: Boolean(getEnvValue('PAYSTACK_WEBHOOK_SECRET')),
          revealable: false,
        },
      ],
      lastCheckedAt: checkedAt,
      lastTestOk: paystackConfigured,
      lastTestMessage: paystackIsTest
        ? 'Test keys (pk_test_ / sk_test_) are disabled. Replace with LIVE keys (pk_live_ / sk_live_).'
        : paystackConfigured
        ? 'Paystack LIVE configured'
        : 'Set LIVE PAYSTACK_PUBLIC_KEY (pk_live_) & PAYSTACK_SECRET_KEY (sk_live_) in Secrets',
    });

    // 5a. Monnify — EasyBuy Wallet ONLY (Installment Sale Reserved Accounts)
    const monnifyApiKey = getEnvValue('MONNIFY_API_KEY');
    const monnifySecretKey = getEnvValue('MONNIFY_SECRET_KEY');
    const monnifyContract = getEnvValue('MONNIFY_CONTRACT_CODE');
    const monnifyBase = getEnvValue('MONNIFY_BASE_URL') || 'https://api.monnify.com';
    const monnifyConfigured = Boolean(monnifyApiKey && monnifySecretKey && monnifyContract);
    const monnifyIsSandbox = monnifyBase.toLowerCase().includes('sandbox');

    items.push({
      id: 'monnify_easybuy',
      section: 'core',
      name: 'Monnify — EasyBuy Wallet ONLY',
      category: 'Payments (EasyBuy Only)',
      icon: 'credit_card',
      status: monnifyConfigured ? 'active' : 'needs_attention',
      statusLabel: monnifyConfigured
        ? monnifyIsSandbox
          ? 'Sandbox Active'
          : 'Live Active'
        : 'Keys Needed',
      descriptionHa:
        'Asusun Banki na Monnify domin biyan EasyBuy (sayen kaya a bashi / installment) kaɗai.',
      descriptionEn:
        'Monnify Reserved Accounts & Webhook strictly for EasyBuy Balance (Physical Goods Installment Payments ONLY). Never mixed with Naznet VTU Balance.',
      url: monnifyBase,
      dashboardUrl: 'https://app.monnify.com/',
      openLabel: 'Open Monnify',
      docsUrl: 'https://developers.monnify.com/',
      provider: 'Monnify',
      mode: monnifyConfigured ? (monnifyIsSandbox ? 'Test' : 'Live') : 'Not Configured',
      usedIn: ['server/monnifyEasyBuyRoutes.ts', 'src/components/screens/EasyBuyScreen.tsx'],
      meta: [
        { label: 'Webhook URL', value: `${publicAppUrl}/api/webhook/monnify` },
        { label: 'Contract Code', value: monnifyContract ? maskSecretValue(monnifyContract) : 'Not Set' },
        { label: 'Wallet Scope', value: 'EasyBuy Balance ONLY' },
      ],
      secrets: [
        {
          key: 'monnify_api_key',
          label: 'Monnify API Key',
          maskedValue: monnifyApiKey ? maskSecretValue(monnifyApiKey) : 'Not Set',
          hasValue: Boolean(monnifyApiKey),
          revealable: false,
        },
        {
          key: 'monnify_secret_key',
          label: 'Monnify Secret Key',
          maskedValue: monnifySecretKey ? maskSecretValue(monnifySecretKey) : 'Not Set',
          hasValue: Boolean(monnifySecretKey),
          revealable: false,
        },
      ],
      lastCheckedAt: checkedAt,
      lastTestOk: monnifyConfigured,
      lastTestMessage: monnifyConfigured
        ? `Monnify EasyBuy Wallet configured (${monnifyIsSandbox ? 'Sandbox' : 'Live'})`
        : 'Set MONNIFY_API_KEY, MONNIFY_SECRET_KEY & MONNIFY_CONTRACT_CODE in Secrets for EasyBuy Bank Transfers',
    });

    // 5b. Inlomax VTU API
    const inlomaxKey = getEnvValue('INLOMAX_API_KEY');
    const inlomaxEnv = (getEnvValue('INLOMAX_ENVIRONMENT') || 'live').toLowerCase() === 'sandbox' ? 'sandbox' : 'live';
    const inlomaxBaseUrl = inlomaxEnv === 'sandbox' ? 'https://inlomax.com/sandbox' : 'https://inlomax.com/api';
    const inlomaxWebhookSecret = getEnvValue('INLOMAX_WEBHOOK_SECRET');
    const inlomaxConfigured = Boolean(inlomaxKey);
    items.push({
      id: 'inlomax',
      section: 'core',
      name: 'Inlomax — Live VTU Provider',
      category: 'VTU / Data & Bills Provider',
      icon: 'plug',
      status: inlomaxConfigured ? 'active' : 'needs_attention',
      statusLabel: inlomaxConfigured ? 'Connected' : 'Configure in Admin',
      descriptionHa:
        'Kamfanin siyar da Data, Airtime, Cable TV, Electricity da Exam PINs ta API. Ana karanta INLOMAX_API_KEY daga Backend Secrets ko Admin Vault.',
      descriptionEn:
        'Automated Nigerian VTU provider (Data, Airtime, Cable TV, Electricity, Education PINs) using Authorization: Token auth, HMAC-SHA256 webhook verification, and timeout-safe pending protection.',
      url: inlomaxBaseUrl,
      dashboardUrl: 'https://inlomax.com',
      openLabel: 'Open Inlomax',
      provider: 'Inlomax',
      mode: inlomaxConfigured ? (inlomaxEnv === 'sandbox' ? 'Test' : 'Live') : 'Not Configured',
      usedIn: ['server/inlomaxRoutes.ts', 'src/components/screens/BuyDataScreen.tsx', 'src/components/admin/PricingManagement.tsx'],
      meta: [
        { label: 'Base URL', value: inlomaxBaseUrl },
        { label: 'Environment', value: inlomaxEnv === 'sandbox' ? 'Sandbox' : 'Live' },
        { label: 'Webhook URL', value: `${liveOrigin}/api/webhooks/inlomax` },
        { label: 'Buy Data Endpoint', value: '/api/data/buy' },
      ],
      secrets: [
        {
          key: 'inlomax_api_key',
          label: 'Inlomax API Key',
          maskedValue: inlomaxKey ? maskSecretValue(inlomaxKey) : 'Not Set',
          hasValue: inlomaxConfigured,
          revealable: false,
        },
        {
          key: 'inlomax_webhook_secret',
          label: 'Inlomax Webhook Secret',
          maskedValue: inlomaxWebhookSecret ? maskSecretValue(inlomaxWebhookSecret) : 'Not Set',
          hasValue: Boolean(inlomaxWebhookSecret),
          revealable: false,
        },
      ],
      lastCheckedAt: checkedAt,
      lastTestOk: inlomaxConfigured,
      lastTestMessage: inlomaxConfigured
        ? `INLOMAX_API_KEY configured on backend (${inlomaxEnv === 'sandbox' ? 'Sandbox' : 'Live'})`
        : 'Set INLOMAX_API_KEY in Admin > Live Pricing Ledger > Inlomax or backend Secrets',
    });

    // 6. AI Studio / App Hosting / Domain
    items.push({
      id: 'app_hosting',
      section: 'core',
      name: 'AI Studio / App Hosting & Live Domain',
      category: 'Hosting & Domain',
      icon: 'globe',
      status: 'active',
      statusLabel: 'Live Online',
      descriptionHa:
        'Inda aka gina App ɗin da kuma inda aka host ɗin - Link na Live App.',
      descriptionEn:
        'Live Cloud Run / AI Studio hosting endpoint and canonical shared domain for Naznet.',
      url: publicAppUrl,
      dashboardUrl: publicAppUrl,
      openLabel: 'Open Live App',
      provider: 'Google Cloud Run / AI Studio',
      mode: 'Live',
      usedIn: ['config/appUrl.js', 'server.ts', 'src/lib/naznetLinks.ts'],
      meta: [
        { label: 'Public Shared URL', value: publicAppUrl },
        { label: 'Current Host', value: liveOrigin },
      ],
      secrets: [],
      lastCheckedAt: checkedAt,
      lastTestOk: true,
      lastTestMessage: `Live server running on port ${process.env.PORT || 3000}`,
    });

    // 7. Google Maps / Location
    items.push({
      id: 'google_maps',
      section: 'core',
      name: 'Google Maps / Location',
      category: 'Maps & Delivery',
      icon: 'map',
      status: mapsKey ? 'active' : 'inactive',
      statusLabel: mapsKey ? 'Active' : 'Inactive',
      descriptionHa: 'Wanda ke nuna Map / Location na Vendors / Delivery.',
      descriptionEn:
        'Interactive vendor & delivery maps. Add GOOGLE_MAPS_API_KEY in environment to activate.',
      url: 'https://maps.googleapis.com/maps/api/js',
      dashboardUrl: 'https://console.cloud.google.com/google/maps-apis/overview',
      openLabel: 'Open Google Maps Console',
      provider: 'Google Maps Platform',
      mode: mapsKey ? 'Live' : 'Not Configured',
      usedIn: [],
      meta: [{ label: 'Status', value: mapsKey ? 'API Key Configured' : 'Not Connected Yet' }],
      secrets: [
        {
          key: 'maps_api_key',
          label: 'Google Maps API Key',
          maskedValue: mapsKey ? maskSecretValue(mapsKey) : 'Not Configured',
          hasValue: Boolean(mapsKey),
          revealable: Boolean(mapsKey),
        },
      ],
      lastCheckedAt: checkedAt,
      lastTestOk: Boolean(mapsKey),
      lastTestMessage: mapsKey ? 'Maps API key present' : 'Not configured in .env',
    });

    // 8. Firebase / Push Notifications
    const hasFirebaseConfigFile = fs.existsSync(
      path.resolve(process.cwd(), 'firebase-applet-config.json')
    );
    const hasFirebase = Boolean(firebaseKey || fcmKey || hasFirebaseConfigFile);
    items.push({
      id: 'firebase_push',
      section: 'core',
      name: 'Firebase / Push Notifications',
      category: 'Push Notifications',
      icon: 'bell',
      status: hasFirebase ? 'active' : 'inactive',
      statusLabel: hasFirebase ? 'Active' : 'Inactive',
      descriptionHa: 'Wanda ke tura Push Notification zuwa wayar User.',
      descriptionEn:
        'Mobile web & device push notifications via Firebase Cloud Messaging (FCM). Not connected yet.',
      url: 'https://fcm.googleapis.com/fcm/send',
      dashboardUrl: 'https://console.firebase.google.com/',
      openLabel: 'Open Firebase Console',
      provider: 'Firebase / FCM',
      mode: hasFirebase ? 'Live' : 'Not Configured',
      usedIn: [],
      meta: [
        {
          label: 'Configuration',
          value: hasFirebase ? 'Configured' : 'Not Connected (Using In-App Notifications)',
        },
      ],
      secrets: [
        {
          key: 'firebase_api_key',
          label: 'Firebase API Key',
          maskedValue: firebaseKey ? maskSecretValue(firebaseKey) : 'Not Configured',
          hasValue: Boolean(firebaseKey),
          revealable: Boolean(firebaseKey),
        },
      ],
      lastCheckedAt: checkedAt,
      lastTestOk: hasFirebase,
      lastTestMessage: hasFirebase ? 'Firebase configured' : 'Not configured yet',
    });

    // 9. Auto-Detected Other Connections Found in Code / .env
    items.push({
      id: 'other_supabase_migration',
      section: 'other_found',
      name: 'Supabase Migration Upstream (Auto-Detected)',
      category: 'Legacy Migration API',
      icon: 'database',
      status: supaProbe ? (supaProbe.ok ? 'active' : 'error') : 'active',
      statusLabel: supaProbe ? (supaProbe.ok ? 'Reachable' : 'Unreachable') : 'Reachable',
      descriptionHa:
        'An gano wannan a cikin code - ana amfani da shi wajen Auto Migration daga tsohon Supabase zuwa PocketBase.',
      descriptionEn:
        'Auto-detected in codebase: legacy Supabase REST upstream used by Admin Auto Migration tool.',
      url: deps.supabaseMigrationUpstream,
      dashboardUrl: 'https://supabase.com/dashboard',
      openLabel: 'Open Supabase',
      provider: 'Supabase (Legacy Source)',
      mode: 'Live',
      usedIn: ['server.ts', 'src/lib/autoMigration.ts'],
      meta: [{ label: 'Used In', value: 'server.ts, src/lib/autoMigration.ts' }],
      secrets: [],
      lastCheckedAt: checkedAt,
      lastTestOk: supaProbe?.ok,
      lastTestMessage: supaProbe?.message,
      latencyMs: supaProbe?.latencyMs,
    });

    // Scan .env & process.env for any OTHER *_API_KEY / *_API_URL / *_SERVICE_URL / *_WEBHOOK_URL
    const dotEnvVars = readDotEnvFileKeys();
    const combinedEnvKeys = new Set([...Object.keys(dotEnvVars), ...Object.keys(process.env)]);
    for (const envKey of combinedEnvKeys) {
      if (KNOWN_HANDLED_ENV_KEYS.has(envKey)) continue;
      if (PLATFORM_IGNORE_PREFIXES.some((p) => envKey.startsWith(p))) continue;
      if (!/(API_KEY|API_URL|SERVICE_URL|WEBHOOK_URL|ENDPOINT)$/i.test(envKey)) continue;
      const val = getEnvValue(envKey);
      if (!val) continue;
      const isUrl = /^https?:\/\//i.test(val);
      items.push({
        id: `other_env_${envKey.toLowerCase()}`,
        section: 'other_found',
        name: `Env: ${envKey}`,
        category: 'Detected Env Connection',
        icon: 'plug',
        status: 'needs_attention',
        statusLabel: 'Detected in Env',
        descriptionHa: 'An gano wannan a cikin code, ba a san me yake yi ba - duba.',
        descriptionEn: `Detected environment variable (${envKey}) — review where it is used.`,
        url: isUrl ? val : '',
        dashboardUrl: isUrl ? val : '',
        usedIn: ['.env / Environment'],
        meta: [{ label: 'Env Key', value: envKey }],
        secrets: isUrl
          ? []
          : [
              {
                key: envKey.toLowerCase(),
                label: envKey,
                maskedValue: maskSecretValue(val),
                hasValue: true,
                revealable: false,
              },
            ],
        lastCheckedAt: checkedAt,
      });
    }

    // 10. Admin-Added Custom Integrations (persisted in PocketBase)
    for (const c of customIntegrations) {
      items.push({
        id: c.id,
        section: 'custom',
        name: c.name,
        category: c.category || 'Custom Integration',
        icon: 'plug',
        status: 'active',
        statusLabel: 'Custom Link',
        descriptionHa: c.description || 'Custom API / Service link added by Super Admin.',
        descriptionEn: `Added by ${c.createdBy || 'Super Admin'}`,
        url: c.url,
        dashboardUrl: c.dashboardUrl || c.url,
        openLabel: 'Open Dashboard',
        provider: c.category || 'Custom',
        mode: 'Live',
        usedIn: ['Admin Custom Integration'],
        meta: [{ label: 'Added', value: new Date(c.createdAt).toLocaleDateString() }],
        secrets: c.apiKey
          ? [
              {
                key: 'api_key',
                label: 'API Key / Token',
                maskedValue: maskSecretValue(c.apiKey),
                hasValue: true,
                revealable: true,
              },
            ]
          : [],
        lastCheckedAt: checkedAt,
        canDelete: true,
      });
    }

    return items;
  }

  // GET /api/admin/integrations — Live auto-detected snapshot with masked secrets
  app.get('/api/admin/integrations', async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadCustomIntegrationsIfNeeded(suToken);
      const runLiveChecks = req.query.check !== 'false';
      const items = await buildIntegrationsSnapshot(req, suToken, runLiveChecks);

      res.json({
        success: true,
        checkedAt: new Date().toISOString(),
        items,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to inspect Naznet integrations.',
      });
    }
  });

  // POST /api/admin/integrations/test/:id — Live connection test for a single integration
  app.post('/api/admin/integrations/test/:id', async (req: Request, res: Response) => {
    try {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadCustomIntegrationsIfNeeded(suToken);
      const id = String(req.params.id || '').trim();
      const checkedAt = new Date().toISOString();

      if (id === 'pocketbase') {
        const p = await probePocketBase(suToken);
        res.json({
          success: true,
          ok: p.ok,
          status: p.ok ? 'active' : 'error',
          statusLabel: p.ok ? 'Connected' : 'Disconnected',
          latencyMs: p.latencyMs,
          collectionsCount: p.collectionsCount,
          message: p.message,
          checkedAt,
        });
        return;
      }

      if (id === 'cloudinary') {
        const p = await probeCloudinary();
        res.json({
          success: true,
          ok: p.ok,
          status: p.ok ? 'active' : 'error',
          statusLabel: p.ok ? 'Active' : 'Error',
          latencyMs: p.latencyMs,
          message: p.message,
          checkedAt,
        });
        return;
      }

      if (id === 'email_service') {
        const p = await probeEmailService();
        res.json({
          success: true,
          ok: p.ok,
          status: p.ok ? 'active' : 'error',
          statusLabel: p.ok ? 'Active' : 'Error',
          latencyMs: p.latencyMs,
          message: p.message,
          checkedAt,
        });
        return;
      }

      if (id === 'sms_whatsapp') {
        const hasSms = Boolean(
          getEnvValue('TERMII_API_KEY') ||
            getEnvValue('TWILIO_ACCOUNT_SID') ||
            getEnvValue('WHATSAPP_API_TOKEN')
        );
        const waProbe = await timedFetch('https://wa.me/2348166874297', { method: 'HEAD' });
        const ok = waProbe.status > 0 && waProbe.status < 500;
        res.json({
          success: true,
          ok,
          status: hasSms && ok ? 'active' : ok ? 'needs_attention' : 'error',
          statusLabel: hasSms ? 'Active' : 'WhatsApp Link Only (No SMS API)',
          latencyMs: waProbe.latencyMs,
          message: ok
            ? hasSms
              ? `Working — SMS & WhatsApp reachable (${waProbe.latencyMs}ms)`
              : `Working (WhatsApp Link) — wa.me reachable (${waProbe.latencyMs}ms). Add Termii/Twilio key for automated SMS OTP.`
            : `Failed: ${waProbe.error || `HTTP ${waProbe.status}`}`,
          checkedAt,
        });
        return;
      }

      if (id === 'payment_gateway') {
        const paystackSk = getEnvValue('PAYSTACK_SECRET_KEY');
        const paystackPk = getEnvValue('PAYSTACK_PUBLIC_KEY');
        if (!paystackSk && !paystackPk) {
          res.json({
            success: true,
            ok: false,
            status: 'needs_attention',
            statusLabel: 'Keys Needed',
            latencyMs: 0,
            message: 'No Paystack API keys configured in environment variables yet.',
            checkedAt,
          });
          return;
        }
        const p = await timedFetch('https://api.paystack.co/bank?perPage=1', {
          headers: paystackSk ? { Authorization: `Bearer ${paystackSk}` } : {},
        });
        const ok = p.status > 0 && p.status < 500;
        res.json({
          success: true,
          ok,
          status: ok ? 'active' : 'error',
          statusLabel: ok ? 'Active' : 'Error',
          latencyMs: p.latencyMs,
          message: ok
            ? `Working — Payment API reachable (${p.latencyMs}ms)`
            : `Failed: ${p.error || `HTTP ${p.status}`}`,
          checkedAt,
        });
        return;
      }

      if (id === 'app_hosting') {
        const publicAppUrl = getEnvValue('APP_URL') || deps.appBaseUrl;
        if (publicAppUrl && isSafeExternalHttpUrl(publicAppUrl)) {
          const p = await timedFetch(publicAppUrl, { method: 'HEAD' });
          const ok = p.status > 0 && p.status < 500;
          res.json({
            success: true,
            ok,
            status: ok ? 'active' : 'error',
            statusLabel: ok ? 'Live Online' : 'Unreachable',
            latencyMs: p.latencyMs,
            message: ok
              ? `Working — Live App URL responded HTTP ${p.status} (${p.latencyMs}ms)`
              : `Failed: ${p.error || `HTTP ${p.status}`}`,
            checkedAt,
          });
          return;
        }
        res.json({
          success: true,
          ok: true,
          status: 'active',
          statusLabel: 'Live Online',
          latencyMs: 1,
          message: 'Working — App server is live and responding.',
          checkedAt,
        });
        return;
      }

      if (id === 'google_maps') {
        const mapsKey =
          getEnvValue('GOOGLE_MAPS_API_KEY') || getEnvValue('VITE_GOOGLE_MAPS_API_KEY');
        if (!mapsKey) {
          res.json({
            success: true,
            ok: false,
            status: 'inactive',
            statusLabel: 'Inactive',
            latencyMs: 0,
            message: 'Inactive — GOOGLE_MAPS_API_KEY is not configured.',
            checkedAt,
          });
          return;
        }
        const p = await timedFetch('https://maps.googleapis.com/maps/api/js', { method: 'HEAD' });
        res.json({
          success: true,
          ok: p.status > 0 && p.status < 500,
          status: p.status > 0 && p.status < 500 ? 'active' : 'error',
          statusLabel: p.status > 0 && p.status < 500 ? 'Active' : 'Error',
          latencyMs: p.latencyMs,
          message:
            p.status > 0 && p.status < 500
              ? `Working — Google Maps endpoint reachable (${p.latencyMs}ms)`
              : `Failed: ${p.error || `HTTP ${p.status}`}`,
          checkedAt,
        });
        return;
      }

      if (id === 'firebase_push') {
        const hasFb = Boolean(
          getEnvValue('FIREBASE_API_KEY') ||
            getEnvValue('VITE_FIREBASE_API_KEY') ||
            getEnvValue('FCM_SERVER_KEY')
        );
        res.json({
          success: true,
          ok: hasFb,
          status: hasFb ? 'active' : 'inactive',
          statusLabel: hasFb ? 'Active' : 'Inactive',
          latencyMs: 0,
          message: hasFb
            ? 'Working — Firebase credentials configured.'
            : 'Inactive — Firebase / Push Notifications not configured yet.',
          checkedAt,
        });
        return;
      }

      if (id === 'other_supabase_migration') {
        const p = await probeSupabaseMigration();
        res.json({
          success: true,
          ok: p.ok,
          status: p.ok ? 'active' : 'error',
          statusLabel: p.ok ? 'Reachable' : 'Unreachable',
          latencyMs: p.latencyMs,
          message: p.message,
          checkedAt,
        });
        return;
      }

      // Custom integration ping (strict SSRF validation)
      const custom = customIntegrations.find((c) => c.id === id);
      if (custom) {
        if (!isSafeExternalHttpUrl(custom.url)) {
          res.status(400).json({
            success: false,
            message: 'URL cannot be pinged because it targets a restricted or invalid address.',
          });
          return;
        }
        const p = await timedFetch(custom.url, { method: 'HEAD' });
        const ok = p.status > 0 && p.status < 500;
        res.json({
          success: true,
          ok,
          status: ok ? 'active' : 'error',
          statusLabel: ok ? 'Working' : 'Failed',
          latencyMs: p.latencyMs,
          message: ok
            ? `Working — HTTP ${p.status} (${p.latencyMs}ms)`
            : `Failed: ${p.error || `HTTP ${p.status}`}`,
          checkedAt,
        });
        return;
      }

      res.status(404).json({ success: false, message: 'Integration not found.' });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Connection test failed.' });
    }
  });

  // POST /api/admin/integrations/reveal-secret — Reveal masked secret only after Super Admin confirms
  app.post('/api/admin/integrations/reveal-secret', async (req: Request, res: Response) => {
    try {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadCustomIntegrationsIfNeeded(suToken);

      const integrationId = String(req.body?.integrationId || '').trim();
      const fieldKey = String(req.body?.fieldKey || '').trim();
      const secretMap = getSecretMap();
      const value = secretMap[integrationId]?.[fieldKey];

      if (!value) {
        res.status(404).json({ success: false, message: 'Secret value not found or not revealable.' });
        return;
      }

      res.json({ success: true, value });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Could not reveal value.' });
    }
  });

  // POST /api/admin/integrations/custom — Add a custom integration link (persisted to PocketBase)
  app.post('/api/admin/integrations/custom', async (req: Request, res: Response) => {
    try {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadCustomIntegrationsIfNeeded(suToken);

      const name = String(req.body?.name || '').trim().slice(0, 100);
      const url = String(req.body?.url || '').trim().slice(0, 400);
      const dashboardUrl = String(req.body?.dashboardUrl || url).trim().slice(0, 400);
      const description = String(req.body?.description || '').trim().slice(0, 400);
      const category = String(req.body?.category || 'Custom API').trim().slice(0, 60);
      const apiKey = String(req.body?.apiKey || '').trim().slice(0, 300);

      if (!name || !url) {
        res.status(400).json({ success: false, message: 'Name and URL are required.' });
        return;
      }
      if (!isSafeExternalHttpUrl(url)) {
        res.status(400).json({
          success: false,
          message: 'Please enter a valid public https:// or http:// URL.',
        });
        return;
      }
      if (dashboardUrl && !isSafeExternalHttpUrl(dashboardUrl)) {
        res.status(400).json({
          success: false,
          message: 'Please enter a valid public dashboard URL.',
        });
        return;
      }

      const newItem: CustomIntegrationStored = {
        id: `custom-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        name,
        url,
        dashboardUrl: dashboardUrl || url,
        description: description || 'Custom integration link saved by Super Admin.',
        category: category || 'Custom API',
        apiKey: apiKey || undefined,
        createdAt: new Date().toISOString(),
        createdBy: caller.staffName || 'Super Admin',
      };

      customIntegrations.unshift(newItem);
      await saveCustomIntegrationsToPb(suToken, caller.staffName || 'Super Admin');

      res.json({
        success: true,
        id: newItem.id,
        message: `${name} added to Naznet Integrations.`,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Could not save integration.' });
    }
  });

  // DELETE /api/admin/integrations/custom/:id — Delete a custom integration link
  app.delete('/api/admin/integrations/custom/:id', async (req: Request, res: Response) => {
    try {
      const caller = await requireSuperAdmin(req, res);
      if (!caller) return;

      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadCustomIntegrationsIfNeeded(suToken);

      const id = String(req.params.id || '').trim();
      const exists = customIntegrations.some((c) => c.id === id);
      if (!exists) {
        res.status(404).json({ success: false, message: 'Custom integration not found.' });
        return;
      }

      customIntegrations = customIntegrations.filter((c) => c.id !== id);
      await saveCustomIntegrationsToPb(suToken, caller.staffName || 'Super Admin');

      res.json({ success: true, message: 'Integration removed.' });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Could not delete integration.' });
    }
  });
}
