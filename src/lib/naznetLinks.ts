import {
  APP_BASE_URL,
  getAppBaseUrl,
  setActiveAppBaseUrl,
  normalizeBaseDomainUrl,
  isDisallowedPreviewHost,
  buildAppLink,
} from '../config/appUrl';
import { buildStaffAuthHeaders } from './staffManagement';
import { SUPPORT_WHATSAPP_INTL } from '../utils/supportChatStorage';

export type NaznetLinkCategory =
  | 'main_app'
  | 'staff_branch'
  | 'store_links'
  | 'other_links';

export type NaznetLinkStatus = 'Active' | 'Coming Soon';

export interface NaznetLinkItem {
  id: string;
  name: string;
  url: string;
  category: NaznetLinkCategory;
  description: string;
  status: NaznetLinkStatus;
  isActive: boolean;
  slug?: string;
  appPath?: string;
  isSystem?: boolean;
  sortOrder?: number;
  created: string;
  updated?: string;
}

export interface NaznetLinkSectionMeta {
  id: NaznetLinkCategory;
  title: string;
  subtitle: string;
  badgeColor: string;
}

export const NAZNET_LINK_SECTIONS: NaznetLinkSectionMeta[] = [
  {
    id: 'main_app',
    title: 'Main App Links',
    subtitle: 'Customer & Merchant onboarding, login, and main web app URLs',
    badgeColor: 'purple',
  },
  {
    id: 'staff_branch',
    title: 'Staff & Branch Links',
    subtitle: 'Admin, Branch Manager, Rider, and Delivery Manager portals',
    badgeColor: 'indigo',
  },
  {
    id: 'store_links',
    title: 'Store Links (Play Store / App Store)',
    subtitle: 'Mobile app store & direct APK download links',
    badgeColor: 'amber',
  },
  {
    id: 'other_links',
    title: 'Other Important Links',
    subtitle: 'Support WhatsApp, Helpdesk, Shop QR, Invoice & Charges pages',
    badgeColor: 'emerald',
  },
];

const LOCAL_CACHE_KEY = 'naznet_links_hub_cache_v4';

/**
 * Strictly validate dynamic URLs to block javascript:, data:, vbscript:, etc.
 * Only empty string (for Coming Soon placeholders) or valid http:// / https:// URLs are allowed.
 */
export function sanitizeSafeHttpUrl(raw?: string | null): { valid: boolean; url: string } {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { valid: true, url: '' };
  if (trimmed.length > 1000) return { valid: false, url: '' };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { valid: true, url: parsed.toString() };
    }
  } catch {
    // invalid URL
  }
  return { valid: false, url: '' };
}

export function isSafeHttpUrl(raw?: string | null): boolean {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return false;
  const check = sanitizeSafeHttpUrl(trimmed);
  return check.valid && Boolean(check.url);
}

export function formatDisplayUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const pathAndQuery =
      parsed.pathname === '/' && !parsed.search ? '/' : `${parsed.pathname}${parsed.search}`;
    return `${parsed.host}${pathAndQuery}`;
  } catch {
    return rawUrl;
  }
}

export function buildClientDefaultNaznetLinks(baseOrigin?: string): NaznetLinkItem[] {
  const base = String(baseOrigin || getAppBaseUrl() || APP_BASE_URL).replace(/\/+$/, '');
  const join = (p: string) => buildAppLink(p, base);
  const now = new Date().toISOString();

  return [
    // 1. MAIN APP LINKS
    {
      id: 'default_main_web_app',
      slug: 'main_web_app',
      name: 'Naznet Web App (Main Link)',
      url: join('/'),
      appPath: '/',
      category: 'main_app',
      description: 'Primary deployed Naznet Web App link for sharing with everyone.',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 10,
      created: now,
    },
    {
      id: 'default_buyer_register',
      slug: 'buyer_register',
      name: 'Buyer Register Link',
      url: join('/register?role=buyer'),
      appPath: '/register?role=buyer',
      category: 'main_app',
      description: 'Direct customer registration page to create a new Naznet buyer account.',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 20,
      created: now,
    },
    {
      id: 'default_buyer_login',
      slug: 'buyer_login',
      name: 'Buyer Login Link',
      url: join('/login'),
      appPath: '/login',
      category: 'main_app',
      description: 'Direct sign-in page for existing Naznet customers and buyers.',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 30,
      created: now,
    },
    {
      id: 'default_merchant_register',
      slug: 'merchant_register',
      name: 'Merchant / Shop Register Link',
      url: join('/merchant-register'),
      appPath: '/merchant-register',
      category: 'main_app',
      description: 'Onboarding link for new shop owners and vendors to register on Naznet Market.',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 40,
      created: now,
    },
    {
      id: 'default_merchant_login',
      slug: 'merchant_login',
      name: 'Merchant Login Link',
      url: join('/login?role=merchant'),
      appPath: '/login?role=merchant',
      category: 'main_app',
      description: 'Direct merchant login link to open My Shop & Escrow Dashboard.',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 50,
      created: now,
    },
    // 2. STAFF & BRANCH LINKS
    {
      id: 'default_staff_login',
      slug: 'staff_login',
      name: 'Staff Login Page',
      url: join('/staff-login'),
      appPath: '/staff-login',
      category: 'staff_branch',
      description: 'Unified Naznet Staff login portal using Staff Code or Phone + Password.',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 110,
      created: now,
    },
    {
      id: 'default_admin_login',
      slug: 'admin_login',
      name: 'Admin Login',
      url: join('/staff-login?role=admin'),
      appPath: '/staff-login?role=admin',
      category: 'staff_branch',
      description: 'Super Admin & Admin Staff Login portal (Admin role pre-selected).',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 120,
      created: now,
    },
    {
      id: 'default_branch_manager_login',
      slug: 'branch_manager_login',
      name: 'Branch Manager Login',
      url: join('/staff-login?role=branch-manager'),
      appPath: '/staff-login?role=branch-manager',
      category: 'staff_branch',
      description: 'Branch Manager sign-in portal (routes automatically to assigned branch dashboard).',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 130,
      created: now,
    },
    {
      id: 'default_rider_login',
      slug: 'rider_login',
      name: 'Rider Login',
      url: join('/staff-login?role=rider'),
      appPath: '/staff-login?role=rider',
      category: 'staff_branch',
      description: 'Naznet Delivery Rider login portal for pickup & delivery dispatch.',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 140,
      created: now,
    },
    {
      id: 'default_delivery_manager_login',
      slug: 'delivery_manager_login',
      name: 'Delivery Manager Login',
      url: join('/staff-login?role=delivery-manager'),
      appPath: '/staff-login?role=delivery-manager',
      category: 'staff_branch',
      description: 'Delivery Manager portal to monitor and assign Naznet Delivery orders.',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 150,
      created: now,
    },
    // 3. STORE LINKS
    {
      id: 'default_google_play_store',
      slug: 'google_play_store',
      name: 'Google Play Store Link',
      url: '',
      appPath: '',
      category: 'store_links',
      description: 'Coming Soon - Not Yet Uploaded',
      status: 'Coming Soon',
      isActive: false,
      isSystem: true,
      sortOrder: 210,
      created: now,
    },
    {
      id: 'default_apple_app_store',
      slug: 'apple_app_store',
      name: 'Apple App Store Link',
      url: '',
      appPath: '',
      category: 'store_links',
      description: 'Coming Soon',
      status: 'Coming Soon',
      isActive: false,
      isSystem: true,
      sortOrder: 220,
      created: now,
    },
    {
      id: 'default_direct_apk_download',
      slug: 'direct_apk_download',
      name: 'Direct APK Download Link',
      url: '',
      appPath: '',
      category: 'store_links',
      description: 'Direct Android APK download link (Admin can paste later)',
      status: 'Coming Soon',
      isActive: false,
      isSystem: true,
      sortOrder: 230,
      created: now,
    },
    // 4. OTHER IMPORTANT LINKS
    {
      id: 'default_support_whatsapp',
      slug: 'support_whatsapp',
      name: 'Naznet Support WhatsApp Link',
      url: `https://wa.me/${SUPPORT_WHATSAPP_INTL}?text=Hello%20Naznet%20Support%2C%20I%20need%20help`,
      appPath: '',
      category: 'other_links',
      description: 'Official Naznet Support WhatsApp chat link for fast customer resolution.',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 310,
      created: now,
    },
    {
      id: 'default_customer_support_chat',
      slug: 'customer_support_chat',
      name: 'Naznet Customer Support Chat',
      url: join('/support'),
      appPath: '/support',
      category: 'other_links',
      description: 'In-app Naznet Support Center & Live Customer Helpdesk.',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 320,
      created: now,
    },
    {
      id: 'default_shop_qr_generator',
      slug: 'shop_qr_generator',
      name: 'Shop QR Generator Link',
      url: join('/shop-qr'),
      appPath: '/shop-qr',
      category: 'other_links',
      description: 'Open Merchant Dashboard Shop QR Code Generator & Standee tool.',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 330,
      created: now,
    },
    {
      id: 'default_create_invoice',
      slug: 'create_invoice',
      name: 'Create Invoice Link (for sharing)',
      url: join('/create-invoice'),
      appPath: '/create-invoice',
      category: 'other_links',
      description: 'Direct link for merchants to create and share Naznet Escrow invoices.',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 340,
      created: now,
    },
    {
      id: 'default_transaction_charges_info',
      slug: 'transaction_charges_info',
      name: 'Transaction Charges Info Link',
      url: join('/charges'),
      appPath: '/charges',
      category: 'other_links',
      description: 'Public escrow protection and Naznet transaction charges guide.',
      status: 'Active',
      isActive: true,
      isSystem: true,
      sortOrder: 350,
      created: now,
    },
  ];
}

const DEFAULT_PATH_BY_SLUG: Record<string, string> = {
  main_web_app: '/',
  buyer_register: '/register?role=buyer',
  buyer_login: '/login',
  merchant_register: '/merchant-register',
  merchant_login: '/login?role=merchant',
  staff_login: '/staff-login',
  admin_login: '/staff-login?role=admin',
  branch_manager_login: '/staff-login?role=branch-manager',
  rider_login: '/staff-login?role=rider',
  delivery_manager_login: '/staff-login?role=delivery-manager',
  customer_support_chat: '/support',
  shop_qr_generator: '/shop-qr',
  create_invoice: '/create-invoice',
  transaction_charges_info: '/charges',
};

function normalizeClientLink(raw: any): NaznetLinkItem {
  const validCategories: NaznetLinkCategory[] = [
    'main_app',
    'staff_branch',
    'store_links',
    'other_links',
  ];
  const category = validCategories.includes(raw?.category)
    ? (raw.category as NaznetLinkCategory)
    : 'other_links';
  const slug = raw?.slug ? String(raw.slug).trim() : undefined;
  const canonicalAppPath = (slug && DEFAULT_PATH_BY_SLUG[slug]) || (raw?.appPath ? String(raw.appPath).trim() : undefined);

  const urlCheck = sanitizeSafeHttpUrl(raw?.url);
  let url = urlCheck.valid ? urlCheck.url : '';

  // Never allow stale AI Studio preview, private ais-dev-*.run.app, localhost URLs, or outdated route paths
  if (canonicalAppPath && url) {
    try {
      const parsed = new URL(url);
      const currentPathAndQuery = `${parsed.pathname}${parsed.search}`;
      if (isDisallowedPreviewHost(parsed.hostname)) {
        url = buildAppLink(canonicalAppPath, getAppBaseUrl());
      } else if (currentPathAndQuery !== canonicalAppPath) {
        url = buildAppLink(canonicalAppPath, parsed.origin);
      }
    } catch {
      url = buildAppLink(canonicalAppPath, getAppBaseUrl());
    }
  } else if (canonicalAppPath && !url && category !== 'store_links') {
    url = buildAppLink(canonicalAppPath, getAppBaseUrl());
  } else if (url) {
    // Even custom links with private aistudio / ais-dev preview origins get auto-replaced with the public base URL
    try {
      const parsed = new URL(url);
      if (isDisallowedPreviewHost(parsed.hostname)) {
        url = buildAppLink(`${parsed.pathname}${parsed.search}`, getAppBaseUrl());
      }
    } catch {
      // keep validated url
    }
  }

  const status: NaznetLinkStatus =
    raw?.status === 'Coming Soon' || !url ? 'Coming Soon' : 'Active';

  return {
    id: String(raw?.id || `link_${Date.now()}`),
    name: String(raw?.name || 'Untitled Link').trim(),
    url,
    category,
    description: String(raw?.description || '').trim(),
    status,
    isActive: typeof raw?.isActive === 'boolean' ? raw.isActive : status === 'Active',
    slug,
    appPath: canonicalAppPath,
    isSystem: Boolean(raw?.isSystem),
    sortOrder: Number.isFinite(Number(raw?.sortOrder)) ? Number(raw.sortOrder) : 500,
    created: String(raw?.created || new Date().toISOString()),
    updated: raw?.updated ? String(raw.updated) : undefined,
  };
}

function readCachedLinks(): NaznetLinkItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return buildClientDefaultNaznetLinks(getAppBaseUrl());
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map(normalizeClientLink);
    }
  } catch {
    // ignore
  }
  return buildClientDefaultNaznetLinks(getAppBaseUrl());
}

function writeCachedLinks(items: NaznetLinkItem[]): void {
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

export async function fetchNaznetLinks(): Promise<{
  items: NaznetLinkItem[];
  origin: string;
  source: 'pocketbase' | 'memory' | 'cache';
}> {
  try {
    const res = await fetch('/api/naznet-links', {
      headers: { Accept: 'application/json', ...buildStaffAuthHeaders() },
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.origin) {
        const check = normalizeBaseDomainUrl(data.origin);
        if (check.valid && check.origin) {
          setActiveAppBaseUrl(check.origin);
        }
      }
      if (Array.isArray(data?.items) && data.items.length > 0) {
        const items = data.items.map(normalizeClientLink);
        writeCachedLinks(items);
        return {
          items,
          origin: getAppBaseUrl(),
          source: data.source === 'pocketbase' ? 'pocketbase' : 'memory',
        };
      }
    }
  } catch {
    // fall through
  }
  return {
    items: readCachedLinks(),
    origin: getAppBaseUrl(),
    source: 'cache',
  };
}

export async function createNaznetLink(input: {
  name: string;
  url: string;
  category: NaznetLinkCategory;
  description?: string;
  status?: NaznetLinkStatus;
  isActive?: boolean;
}): Promise<{ success: boolean; item?: NaznetLinkItem; error?: string }> {
  const check = sanitizeSafeHttpUrl(input.url);
  if (!check.valid) {
    return {
      success: false,
      error: 'Please enter a valid http:// or https:// URL (or leave empty for Coming Soon).',
    };
  }
  try {
    const res = await fetch('/api/naznet-links', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...buildStaffAuthHeaders(),
      },
      body: JSON.stringify({
        name: input.name.trim(),
        url: check.url,
        category: input.category,
        description: (input.description || '').trim(),
        status: input.status || (check.url ? 'Active' : 'Coming Soon'),
        isActive: input.isActive ?? Boolean(check.url),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, error: data?.message || 'Failed to add custom link.' };
    }
    const item = normalizeClientLink(data.item);
    const cached = readCachedLinks();
    writeCachedLinks([...cached.filter((l) => l.id !== item.id), item]);
    return { success: true, item };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error creating link.' };
  }
}

export async function updateNaznetLink(
  id: string,
  patch: Partial<{
    name: string;
    url: string;
    category: NaznetLinkCategory;
    description: string;
    status: NaznetLinkStatus;
    isActive: boolean;
  }>
): Promise<{ success: boolean; item?: NaznetLinkItem; error?: string }> {
  if (patch.url !== undefined) {
    const check = sanitizeSafeHttpUrl(patch.url);
    if (!check.valid) {
      return {
        success: false,
        error: 'Please enter a valid http:// or https:// URL (or leave empty for Coming Soon).',
      };
    }
    patch = { ...patch, url: check.url };
  }

  try {
    const res = await fetch(`/api/naznet-links/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...buildStaffAuthHeaders(),
      },
      body: JSON.stringify(patch),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, error: data?.message || 'Failed to update link.' };
    }
    const item = normalizeClientLink(data.item);
    const cached = readCachedLinks();
    writeCachedLinks(
      cached.some((l) => l.id === item.id)
        ? cached.map((l) => (l.id === item.id ? item : l))
        : [...cached, item]
    );
    return { success: true, item };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error updating link.' };
  }
}

export async function deleteNaznetLink(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/naznet-links/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: {
        Accept: 'application/json',
        ...buildStaffAuthHeaders(),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, error: data?.message || 'Failed to delete link.' };
    }
    const cached = readCachedLinks().filter((l) => l.id !== id);
    writeCachedLinks(cached);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error deleting link.' };
  }
}

export async function syncNaznetLinksOrigin(
  newDomain: string
): Promise<{ success: boolean; origin?: string; items?: NaznetLinkItem[]; error?: string }> {
  const domainCheck = normalizeBaseDomainUrl(newDomain);
  if (!domainCheck.valid || !domainCheck.origin) {
    return {
      success: false,
      error: domainCheck.error || 'Please enter a valid domain (e.g. https://www.naznet.com).',
    };
  }

  try {
    const res = await fetch('/api/naznet-links/sync-origin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...buildStaffAuthHeaders(),
      },
      body: JSON.stringify({ origin: domainCheck.origin }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { success: false, error: data?.message || 'Failed to sync app domain.' };
    }
    const confirmedOrigin = String(data?.origin || domainCheck.origin).replace(/\/+$/, '');
    setActiveAppBaseUrl(confirmedOrigin);
    const items = Array.isArray(data.items)
      ? data.items.map(normalizeClientLink)
      : buildClientDefaultNaznetLinks(confirmedOrigin);
    if (items.length > 0) writeCachedLinks(items);
    return { success: true, origin: confirmedOrigin, items };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error syncing domain.' };
  }
}
