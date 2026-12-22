import { useEffect, useState, useCallback } from 'react';
import { pb } from './pocketbaseClient';

export type ShopTheme = 'dark-purple' | 'milk';

export const SHOP_THEME_STORAGE_KEY = 'theme';
export const SHOP_THEME_EVENT = 'naznet_shop_theme_changed';

function normalizeShopTheme(raw: unknown): ShopTheme {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'milk' || val === 'light' || val === 'cream') return 'milk';
  return 'dark-purple';
}

export function getSavedShopTheme(): ShopTheme {
  try {
    const local = localStorage.getItem(SHOP_THEME_STORAGE_KEY);
    if (local === 'milk' || local === 'dark-purple') {
      return local;
    }
    const pbTheme = (pb?.authStore?.record as any)?.preferred_theme;
    if (pbTheme === 'milk' || pbTheme === 'dark-purple') {
      localStorage.setItem(SHOP_THEME_STORAGE_KEY, pbTheme);
      return pbTheme;
    }
  } catch {}
  return 'dark-purple';
}

export async function syncShopThemeFromPocketBase(): Promise<ShopTheme> {
  try {
    const local = localStorage.getItem(SHOP_THEME_STORAGE_KEY);
    // Respect explicit local choice if already saved on this device
    if (local === 'milk' || local === 'dark-purple') {
      return local;
    }
    const token = String(pb?.authStore?.token || '').trim();
    if (!token) return getSavedShopTheme();

    const res = await fetch('/api/users/preferred-theme', {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.preferred_theme === 'milk' || data?.preferred_theme === 'dark-purple') {
        localStorage.setItem(SHOP_THEME_STORAGE_KEY, data.preferred_theme);
        window.dispatchEvent(
          new CustomEvent<ShopTheme>(SHOP_THEME_EVENT, { detail: data.preferred_theme })
        );
        return data.preferred_theme;
      }
    }
  } catch {
    // ignore network failure; localStorage remains authoritative
  }
  return getSavedShopTheme();
}

export function setSavedShopTheme(nextTheme: ShopTheme): ShopTheme {
  const normalized = normalizeShopTheme(nextTheme);
  try {
    localStorage.setItem(SHOP_THEME_STORAGE_KEY, normalized);
  } catch {}

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<ShopTheme>(SHOP_THEME_EVENT, { detail: normalized }));
  }

  // Persist to PocketBase `users.preferred_theme` asynchronously (non-blocking)
  try {
    const token = String(pb?.authStore?.token || '').trim();
    const recordId = String(pb?.authStore?.record?.id || '').trim();
    if (token) {
      fetch('/api/users/preferred-theme', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ preferred_theme: normalized }),
      }).catch(() => {});

      if (recordId) {
        pb.collection('users')
          .update(recordId, { preferred_theme: normalized })
          .catch(() => {});
      }
    }
  } catch {}

  return normalized;
}

/**
 * Shared live hook controlling BOTH EasyBuy and Naznet Market simultaneously.
 * Never affects Home, Wallet, or Profile pages.
 */
export function useShopTheme() {
  const [theme, setThemeState] = useState<ShopTheme>(() => getSavedShopTheme());

  useEffect(() => {
    const handleCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<ShopTheme>).detail;
      if (detail === 'milk' || detail === 'dark-purple') {
        setThemeState(detail);
      } else {
        setThemeState(getSavedShopTheme());
      }
    };
    const handleStorage = (ev: StorageEvent) => {
      if (!ev.key || ev.key === SHOP_THEME_STORAGE_KEY) {
        setThemeState(getSavedShopTheme());
      }
    };

    window.addEventListener(SHOP_THEME_EVENT, handleCustom);
    window.addEventListener('storage', handleStorage);

    // Hydrate from PocketBase if user has never picked a local preference on this device
    syncShopThemeFromPocketBase()
      .then((hydrated) => setThemeState(hydrated))
      .catch(() => {});

    return () => {
      window.removeEventListener(SHOP_THEME_EVENT, handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const setTheme = useCallback((next: ShopTheme) => {
    const applied = setSavedShopTheme(next);
    setThemeState(applied);
  }, []);

  return {
    theme,
    isMilk: theme === 'milk',
    isDarkPurple: theme === 'dark-purple',
    setTheme,
  };
}
