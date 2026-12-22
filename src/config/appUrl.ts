import {
  APP_BASE_URL as CONFIG_APP_BASE_URL,
  SHARED_APP_BASE_URL as CONFIG_SHARED_APP_BASE_URL,
  APP_DOMAIN as CONFIG_APP_DOMAIN,
} from '../../config/appUrl.js';

/**
 * Central App URL configuration — Single Source of Truth backed by `/config/appUrl.js`.
 * ALWAYS resolves to a PUBLIC URL (ais-pre-*.run.app or custom domain) — NEVER aistudio.google.com,
 * private ais-dev-*.run.app preview containers, localhost, or window.location.origin.
 */
export const APP_BASE_URL: string = String(CONFIG_APP_BASE_URL || '').replace(/\/+$/, '');
export const SHARED_APP_BASE_URL: string = String(CONFIG_SHARED_APP_BASE_URL || APP_BASE_URL).replace(/\/+$/, '');
export const APP_DOMAIN: string = String(CONFIG_APP_DOMAIN || 'Naznet Public App');

const CUSTOM_DOMAIN_STORAGE_KEY = 'naznet_active_app_base_url_v2';
const LEGACY_DOMAIN_STORAGE_KEY = 'naznet_active_app_base_url_v1';

/**
 * Returns true if the hostname is a private/preview/local host that will cause Google 403
 * or fail for external users on WhatsApp/Chrome/Brave.
 */
export function isDisallowedPreviewHost(hostname: string): boolean {
  const host = String(hostname || '').trim().toLowerCase();
  return (
    !host ||
    host.includes('aistudio') ||
    host.includes('usercontent.goog') ||
    (host.startsWith('ais-dev-') && host.endsWith('.run.app')) ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local')
  );
}

/**
 * Strictly validate and normalize a public base domain URL (https:// or http:// only,
 * never javascript:, data:, aistudio.google.com, private ais-dev-*.run.app, or localhost).
 */
export function normalizeBaseDomainUrl(raw?: string | null): {
  valid: boolean;
  origin: string;
  error?: string;
} {
  let trimmed = String(raw ?? '').trim();
  if (!trimmed) {
    return { valid: false, origin: '', error: 'Please enter a domain URL (e.g. https://www.naznet.com).' };
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
      trimmed = `https://${trimmed}`;
    } else {
      return {
        valid: false,
        origin: '',
        error: 'Please enter a valid domain starting with https:// (e.g. https://www.naznet.com).',
      };
    }
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, origin: '', error: 'Only https:// or http:// domains are allowed.' };
    }
    if (isDisallowedPreviewHost(parsed.hostname)) {
      return {
        valid: false,
        origin: '',
        error:
          'Private preview or localhost URLs (aistudio.google.com, ais-dev-*.run.app, localhost) will give 403 to other users. Use your public Shared URL or custom domain.',
      };
    }
    if (!parsed.hostname.includes('.')) {
      return { valid: false, origin: '', error: 'Please enter a complete domain name (e.g. https://www.naznet.com).' };
    }
    return { valid: true, origin: parsed.origin.replace(/\/+$/, '') };
  } catch {
    return { valid: false, origin: '', error: 'Invalid domain URL format.' };
  }
}

export function getAppBaseUrl(): string {
  if (typeof window !== 'undefined') {
    try {
      // Auto-clean legacy storage key if it still held a private ais-dev- or aistudio URL
      const legacy = localStorage.getItem(LEGACY_DOMAIN_STORAGE_KEY);
      if (legacy) {
        const legacyCheck = normalizeBaseDomainUrl(legacy);
        if (legacyCheck.valid && legacyCheck.origin) {
          localStorage.setItem(CUSTOM_DOMAIN_STORAGE_KEY, legacyCheck.origin);
        }
        localStorage.removeItem(LEGACY_DOMAIN_STORAGE_KEY);
      }
      const saved = localStorage.getItem(CUSTOM_DOMAIN_STORAGE_KEY);
      if (saved) {
        const check = normalizeBaseDomainUrl(saved);
        if (check.valid && check.origin) {
          return check.origin;
        }
        // Discard invalid/private preview domain immediately
        localStorage.removeItem(CUSTOM_DOMAIN_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
  return APP_BASE_URL;
}

export function setActiveAppBaseUrl(newDomain: string): { valid: boolean; origin: string; error?: string } {
  const check = normalizeBaseDomainUrl(newDomain);
  if (!check.valid || !check.origin) return check;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(CUSTOM_DOMAIN_STORAGE_KEY, check.origin);
      localStorage.removeItem(LEGACY_DOMAIN_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return check;
}

export function resetActiveAppBaseUrl(): string {
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(CUSTOM_DOMAIN_STORAGE_KEY);
      localStorage.removeItem(LEGACY_DOMAIN_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return APP_BASE_URL;
}

export function getAppUrl(): string {
  return getAppBaseUrl();
}

export const APP_URL: string = APP_BASE_URL;

export function buildAppLink(path: string, baseOverride?: string): string {
  const checkedOverride = baseOverride ? normalizeBaseDomainUrl(baseOverride) : null;
  const base = String(
    (checkedOverride?.valid ? checkedOverride.origin : '') || getAppBaseUrl() || APP_BASE_URL
  ).replace(/\/+$/, '');
  const cleanPath = String(path || '/').trim();
  if (!cleanPath || cleanPath === '/') {
    return `${base}/`;
  }
  return cleanPath.startsWith('/') ? `${base}${cleanPath}` : `${base}/${cleanPath}`;
}

/**
 * Inspects any URL and guarantees a public, shareable URL.
 * If the URL points to a private preview host (aistudio.google.com, ais-dev-*.run.app, localhost),
 * flags it as private and computes an auto-healed public URL using APP_BASE_URL / active public domain.
 */
export function classifyLinkPublicStatus(
  rawUrl?: string | null,
  fallbackAppPath?: string
): {
  isPublic: boolean;
  isPrivatePreview: boolean;
  publicUrl: string;
  badgeText: string;
} {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return {
      isPublic: false,
      isPrivatePreview: false,
      publicUrl: '',
      badgeText: 'Coming Soon',
    };
  }
  try {
    const parsed = new URL(trimmed);
    const isPrivate =
      isDisallowedPreviewHost(parsed.hostname) ||
      trimmed.toLowerCase().includes('aistudio.google.com');
    if (isPrivate) {
      const pathAndQuery = fallbackAppPath || `${parsed.pathname}${parsed.search}` || '/';
      return {
        isPublic: false,
        isPrivatePreview: true,
        publicUrl: buildAppLink(pathAndQuery, getAppBaseUrl()),
        badgeText: 'Private - Will give 403 to others - Do Not Share',
      };
    }
    return {
      isPublic: true,
      isPrivatePreview: false,
      publicUrl: parsed.toString(),
      badgeText: 'Public - Anyone can open',
    };
  } catch {
    const fallback = fallbackAppPath ? buildAppLink(fallbackAppPath, getAppBaseUrl()) : '';
    return {
      isPublic: Boolean(fallback),
      isPrivatePreview: true,
      publicUrl: fallback,
      badgeText: 'Private - Will give 403 to others - Do Not Share',
    };
  }
}

/**
 * Always returns a public, non-aistudio, non-ais-dev URL suitable for Copy, Share, QR, and Open.
 */
export function ensurePublicLinkUrl(rawUrl?: string | null, fallbackAppPath?: string): string {
  return classifyLinkPublicStatus(rawUrl, fallbackAppPath).publicUrl;
}

export function buildReferralLink(referralCode?: string | null): string {
  const cleanCode = String(referralCode || '').trim().toUpperCase();
  if (!cleanCode) return buildAppLink('/register?role=buyer');
  return buildAppLink(`/register?role=buyer&ref=${encodeURIComponent(cleanCode)}`);
}

export function buildReferralWhatsAppUrl(referralCode?: string | null): string {
  const cleanCode = String(referralCode || '').trim().toUpperCase();
  const link = buildReferralLink(cleanCode);
  const message = cleanCode
    ? `Join Naznet with my code ${cleanCode}: ${link}`
    : `Join Naznet: ${link}`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
