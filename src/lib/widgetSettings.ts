import { useState, useEffect, useCallback } from 'react';
import { ScreenId } from '../types';
import { buildStaffAuthHeaders } from './staffManagement';
import { pb, PB_SUPERUSER_TOKEN_STORAGE_KEY } from './pocketbaseClient';

export type WidgetKey =
  | 'buy_data'
  | 'airtime'
  | 'electricity'
  | 'water_bill'
  | 'exam_pin'
  | 'fund_wallet'
  | 'transfer'
  | 'swap_wallet'
  | 'transactions'
  | 'referral'
  | 'support'
  | 'naznet_easybuy'
  | 'naznet_market'
  | 'cable_tv'
  | 'buy_direct'
  | 'referral_commission'
  | 'my_shop';

export type WidgetCategory = 'vtu_bills' | 'wallet_finance' | 'commerce' | 'account_growth';

export interface WidgetDefinition {
  widgetKey: WidgetKey;
  label: string;
  shortLabel: string;
  category: WidgetCategory;
  description: string;
  defaultMessage: string;
}

export interface WidgetSettingRecord {
  id?: string;
  widgetKey: WidgetKey;
  label: string;
  isEnabled: boolean;
  customMessage: string;
  updatedAt?: string;
  updatedBy?: string;
}

export const WIDGET_SETTINGS_UPDATED_EVENT = 'naznet_widget_settings_updated';
const LOCAL_STORAGE_KEY = 'naznet_widget_settings_cache_v1';

export const WIDGET_DEFINITIONS: WidgetDefinition[] = [
  {
    widgetKey: 'buy_data',
    label: 'Buy Data',
    shortLabel: 'Buy Data',
    category: 'vtu_bills',
    description: 'MTN, Airtel, Glo & 9mobile SME / Corporate data bundles',
    defaultMessage: 'Buy Data is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'airtime',
    label: 'Airtime',
    shortLabel: 'Airtime',
    category: 'vtu_bills',
    description: 'Instant VTU airtime recharge across all Nigerian networks',
    defaultMessage: 'Airtime recharge is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'electricity',
    label: 'Electricity',
    shortLabel: 'Electricity',
    category: 'vtu_bills',
    description: 'Prepaid & Postpaid electricity meter token purchases',
    defaultMessage: 'Electricity bill payment is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'water_bill',
    label: 'Water Bill',
    shortLabel: 'Water Bill',
    category: 'vtu_bills',
    description: 'State water board utility bill payments',
    defaultMessage: 'Water Bill payment is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'exam_pin',
    label: 'Exam PIN',
    shortLabel: 'Exam PIN',
    category: 'vtu_bills',
    description: 'WAEC, NECO, NABTEB & JAMB result checker PINs',
    defaultMessage: 'Exam PIN purchase is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'cable_tv',
    label: 'Cable TV',
    shortLabel: 'Cable TV',
    category: 'vtu_bills',
    description: 'DSTV, GOTV & Startimes decoder renewals',
    defaultMessage: 'Cable TV renewal is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'fund_wallet',
    label: 'Fund Wallet',
    shortLabel: 'Fund Wallet',
    category: 'wallet_finance',
    description: 'Add money to your Naznet wallet via virtual account or deposit',
    defaultMessage: 'Fund Wallet is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'transfer',
    label: 'Transfer',
    shortLabel: 'Transfer',
    category: 'wallet_finance',
    description: 'Wallet-to-wallet and bank fund transfers',
    defaultMessage: 'Transfer service is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'swap_wallet',
    label: 'Swap Wallet',
    shortLabel: 'Swap Wallet',
    category: 'wallet_finance',
    description: 'Instant 1:1 swap between VTU Wallet and EasyBuy Wallet',
    defaultMessage: 'Swap Wallet is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'transactions',
    label: 'Transactions',
    shortLabel: 'Transactions',
    category: 'wallet_finance',
    description: 'Transaction history, receipts & escrow refund records',
    defaultMessage: 'Transactions history is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'naznet_market',
    label: 'Naznet Market',
    shortLabel: 'Naznet Market',
    category: 'commerce',
    description: 'Multi-vendor marketplace, shops & escrow shopping',
    defaultMessage: 'Naznet Market is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'buy_direct',
    label: 'Buy Direct',
    shortLabel: 'Buy Direct',
    category: 'commerce',
    description: 'Buy Direct express shopping & direct vendor checkout',
    defaultMessage: 'Buy Direct is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'naznet_easybuy',
    label: 'Naznet EasyBuy',
    shortLabel: 'Naznet EasyBuy',
    category: 'commerce',
    description: 'Installment & EasyBuy product financing catalog',
    defaultMessage: 'Naznet EasyBuy is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'my_shop',
    label: 'My Shop (Seller)',
    shortLabel: 'My Shop',
    category: 'commerce',
    description: 'Merchant dashboard, products, shop QR & escrow claims',
    defaultMessage: 'My Shop (Seller) is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'referral',
    label: 'Referral',
    shortLabel: 'Referral',
    category: 'account_growth',
    description: 'Invite friends, track referrals & share referral links',
    defaultMessage: 'Referral page is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'referral_commission',
    label: 'Referral Commission / Bonus',
    shortLabel: 'Referral Bonus',
    category: 'account_growth',
    description: 'Referral commission balance card & bonus claims',
    defaultMessage: 'Referral Commission / Bonus is temporarily unavailable, please check back later.',
  },
  {
    widgetKey: 'support',
    label: 'Support',
    shortLabel: 'Support',
    category: 'account_growth',
    description: 'Live customer support helpdesk & ticket chat',
    defaultMessage: 'Customer Support is temporarily unavailable, please check back later.',
  },
];

export const WIDGET_DEFINITION_MAP: Record<WidgetKey, WidgetDefinition> = WIDGET_DEFINITIONS.reduce(
  (acc, item) => {
    acc[item.widgetKey] = item;
    return acc;
  },
  {} as Record<WidgetKey, WidgetDefinition>
);

export const ALLOWED_WIDGET_KEYS = new Set<string>(WIDGET_DEFINITIONS.map((w) => w.widgetKey));

export function buildDefaultWidgetSettingsMap(): Record<WidgetKey, WidgetSettingRecord> {
  const map = {} as Record<WidgetKey, WidgetSettingRecord>;
  for (const def of WIDGET_DEFINITIONS) {
    map[def.widgetKey] = {
      widgetKey: def.widgetKey,
      label: def.label,
      isEnabled: true,
      customMessage: def.defaultMessage,
    };
  }
  return map;
}

export function normalizeWidgetSettingRow(raw: any): WidgetSettingRecord | null {
  const key = String(raw?.widgetKey || raw?.widget_key || '').trim() as WidgetKey;
  if (!ALLOWED_WIDGET_KEYS.has(key)) return null;
  const def = WIDGET_DEFINITION_MAP[key];

  // Respect explicit widget_state first to avoid PocketBase bool zero-value bugs
  const explicitState = String(raw?.widget_state || '').trim().toLowerCase();
  let isEnabled = true;
  if (explicitState === 'disabled' || explicitState === 'off' || explicitState === 'locked') {
    isEnabled = false;
  } else if (explicitState === 'enabled' || explicitState === 'on' || explicitState === 'open') {
    isEnabled = true;
  } else if (typeof raw?.isEnabled === 'boolean') {
    isEnabled = raw.isEnabled;
  } else if (typeof raw?.is_enabled === 'boolean') {
    isEnabled = raw.is_enabled;
  }

  const msg = String(raw?.customMessage ?? raw?.custom_message ?? '').trim();
  return {
    id: raw?.id ? String(raw.id) : undefined,
    widgetKey: key,
    label: String(raw?.label || def.label).trim() || def.label,
    isEnabled,
    customMessage: msg || def.defaultMessage,
    updatedAt: raw?.updated || raw?.updatedAt ? String(raw.updated || raw.updatedAt) : undefined,
    updatedBy: raw?.updatedBy ? String(raw.updatedBy) : undefined,
  };
}

let memorySettingsCache: Record<WidgetKey, WidgetSettingRecord> | null = null;
let lastFetchedAt = 0;

function readLocalCache(): Record<WidgetKey, WidgetSettingRecord> {
  const defaults = buildDefaultWidgetSettingsMap();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : Object.values(parsed || {});
    for (const item of list) {
      const normalized = normalizeWidgetSettingRow(item);
      if (normalized) {
        defaults[normalized.widgetKey] = normalized;
      }
    }
  } catch {
    // ignore storage read errors
  }
  return defaults;
}

function writeLocalCache(map: Record<WidgetKey, WidgetSettingRecord>): void {
  memorySettingsCache = map;
  lastFetchedAt = Date.now();
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(Object.values(map)));
    } catch {
      // ignore storage write errors
    }
  }
}

export function broadcastWidgetSettingsUpdated(map: Record<WidgetKey, WidgetSettingRecord>): void {
  writeLocalCache(map);
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(WIDGET_SETTINGS_UPDATED_EVENT, { detail: map }));
    } catch {
      // ignore
    }
  }
}

export function getCachedWidgetSettings(): Record<WidgetKey, WidgetSettingRecord> {
  if (!memorySettingsCache) {
    memorySettingsCache = readLocalCache();
  }
  return memorySettingsCache;
}

function buildAdminWriteHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...buildStaffAuthHeaders(),
  };
  try {
    const pbToken =
      (typeof window !== 'undefined' && localStorage.getItem(PB_SUPERUSER_TOKEN_STORAGE_KEY)) ||
      (pb.authStore.isValid ? pb.authStore.token : '') ||
      '';
    if (pbToken && !headers.Authorization) {
      headers.Authorization = `Bearer ${pbToken}`;
    }
    if (pbToken) {
      headers['X-PB-Admin-Token'] = pbToken;
    }
  } catch {
    // ignore
  }
  return headers;
}

export async function fetchWidgetSettings(force = false): Promise<{
  map: Record<WidgetKey, WidgetSettingRecord>;
  source: 'pocketbase' | 'memory' | 'cache';
}> {
  if (!force && memorySettingsCache && Date.now() - lastFetchedAt < 4000) {
    return { map: memorySettingsCache, source: 'cache' };
  }
  try {
    const res = await fetch('/api/widget-settings', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (res.ok) {
      const data = await res.json();
      const map = buildDefaultWidgetSettingsMap();
      const list = Array.isArray(data?.items) ? data.items : [];
      for (const raw of list) {
        const normalized = normalizeWidgetSettingRow(raw);
        if (normalized) {
          map[normalized.widgetKey] = normalized;
        }
      }
      writeLocalCache(map);
      return {
        map,
        source: data?.source === 'pocketbase' ? 'pocketbase' : 'memory',
      };
    }
  } catch {
    // fall back to local cache
  }
  return { map: getCachedWidgetSettings(), source: 'cache' };
}

export async function updateSingleWidgetSetting(
  widgetKey: WidgetKey,
  patch: { isEnabled?: boolean; customMessage?: string }
): Promise<{
  success: boolean;
  item?: WidgetSettingRecord;
  map?: Record<WidgetKey, WidgetSettingRecord>;
  error?: string;
}> {
  try {
    const res = await fetch(`/api/widget-settings/${encodeURIComponent(widgetKey)}`, {
      method: 'PATCH',
      headers: buildAdminWriteHeaders(),
      body: JSON.stringify(patch),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        error: data?.message || 'Failed to update widget setting.',
      };
    }
    const nextMap = { ...getCachedWidgetSettings() };
    if (Array.isArray(data.items) && data.items.length > 0) {
      for (const raw of data.items) {
        const norm = normalizeWidgetSettingRow(raw);
        if (norm) nextMap[norm.widgetKey] = norm;
      }
    } else if (data.item) {
      const norm = normalizeWidgetSettingRow(data.item);
      if (norm) nextMap[norm.widgetKey] = norm;
    }
    broadcastWidgetSettingsUpdated(nextMap);
    return {
      success: true,
      item: nextMap[widgetKey],
      map: nextMap,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Network error saving widget setting.',
    };
  }
}

export async function bulkUpdateAllWidgetSettings(params: {
  isEnabled: boolean;
  customMessage?: string;
}): Promise<{
  success: boolean;
  map?: Record<WidgetKey, WidgetSettingRecord>;
  error?: string;
}> {
  try {
    const res = await fetch('/api/widget-settings/bulk', {
      method: 'POST',
      headers: buildAdminWriteHeaders(),
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        error: data?.message || 'Failed to update all widgets.',
      };
    }
    const nextMap = buildDefaultWidgetSettingsMap();
    const list = Array.isArray(data.items) ? data.items : [];
    for (const raw of list) {
      const norm = normalizeWidgetSettingRow(raw);
      if (norm) nextMap[norm.widgetKey] = norm;
    }
    broadcastWidgetSettingsUpdated(nextMap);
    return { success: true, map: nextMap };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Network error updating all widgets.',
    };
  }
}

/**
 * Maps an application ScreenId to its governing WidgetKey (if any).
 * Admin, Auth, Staff, Home, and Profile screens are NEVER widget-locked.
 */
export function getWidgetKeyForScreen(screen: ScreenId): WidgetKey | null {
  switch (screen) {
    case 'buy_data':
      return 'buy_data';
    case 'airtime':
      return 'airtime';
    case 'electricity':
      return 'electricity';
    case 'water_bill':
      return 'water_bill';
    case 'exam_pin':
      return 'exam_pin';
    case 'fund_wallet':
      return 'fund_wallet';
    case 'transfer':
      return 'transfer';
    case 'swap_wallet':
      return 'swap_wallet';
    case 'transactions':
      return 'transactions';
    case 'referral':
      return 'referral';
    case 'support':
      return 'support';
    case 'easybuy':
      return 'naznet_easybuy';
    case 'market':
    case 'single_shop':
    case 'explore_nigeria':
    case 'company_profile':
    case 'factory_profile':
    case 'farm_profile':
      return 'naznet_market';
    case 'merchant_dashboard':
    case 'merchant_register':
    case 'shop_riders':
      return 'my_shop';
    default:
      return null;
  }
}

export function useWidgetSettings() {
  const [settings, setSettings] = useState<Record<WidgetKey, WidgetSettingRecord>>(() =>
    getCachedWidgetSettings()
  );
  const [loading, setLoading] = useState<boolean>(false);

  const refresh = useCallback(async (force = true) => {
    setLoading(true);
    try {
      const { map } = await fetchWidgetSettings(force);
      setSettings(map);
      return map;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    fetchWidgetSettings(true).then(({ map }) => {
      if (mounted) setSettings(map);
    });

    const handleCustomEvent = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail && typeof detail === 'object') {
        setSettings({ ...detail });
      } else {
        setSettings(getCachedWidgetSettings());
      }
    };

    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === LOCAL_STORAGE_KEY) {
        setSettings(readLocalCache());
      }
    };

    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      fetchWidgetSettings(true).then(({ map }) => {
        if (mounted) setSettings(map);
      });
    };

    window.addEventListener(WIDGET_SETTINGS_UPDATED_EVENT, handleCustomEvent);
    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    return () => {
      mounted = false;
      window.removeEventListener(WIDGET_SETTINGS_UPDATED_EVENT, handleCustomEvent);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    };
  }, []);

  const isWidgetEnabled = useCallback(
    (key: WidgetKey): boolean => {
      const rec = settings[key];
      return rec ? rec.isEnabled !== false : true;
    },
    [settings]
  );

  const getWidgetMessage = useCallback(
    (key: WidgetKey): string => {
      const rec = settings[key];
      const def = WIDGET_DEFINITION_MAP[key];
      return (rec?.customMessage || def?.defaultMessage || 'This feature is temporarily unavailable.').trim();
    },
    [settings]
  );

  const getWidgetLabel = useCallback(
    (key: WidgetKey): string => {
      return settings[key]?.label || WIDGET_DEFINITION_MAP[key]?.label || 'Service';
    },
    [settings]
  );

  return {
    settings,
    loading,
    refresh,
    isWidgetEnabled,
    getWidgetMessage,
    getWidgetLabel,
  };
}
