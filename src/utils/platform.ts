import { ScreenId, User } from '../types';

const POST_LOGIN_SCREEN_KEY = 'naznet_post_login_screen';
const AUTH_PROMPT_KEY = 'naznet_auth_prompt';

export type ClientPlatform = 'apk' | 'pwa' | 'web';

/**
 * Detects whether the app is running inside a packaged Android APK
 * (Capacitor WebView, TWA / PWABuilder APK, or native WebView).
 */
export function isNativeAPK(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const win = window as any;
    if (win.Capacitor && typeof win.Capacitor.isNativePlatform === 'function' && win.Capacitor.isNativePlatform()) {
      return true;
    }
    if (window.location.protocol === 'capacitor:' || window.location.protocol === 'file:') {
      return true;
    }
    if (typeof document !== 'undefined' && document.referrer.startsWith('android-app://')) {
      return true;
    }
    const ua = navigator.userAgent || '';
    if (/;\s*wv\)/i.test(ua) || /Capacitor/i.test(ua)) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

/**
 * Detects whether the app is launched as an installed standalone PWA.
 */
export function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true
    );
  } catch {
    return false;
  }
}

export function isInstalledApp(): boolean {
  return isNativeAPK() || isStandalonePWA();
}

export function getClientPlatform(): ClientPlatform {
  if (isNativeAPK()) return 'apk';
  if (isStandalonePWA()) return 'pwa';
  return 'web';
}

/**
 * Checks whether a real authenticated user session is currently active
 * (works identically on Web and APK using the same PocketBase account).
 */
export function isUserAuthenticated(user?: Partial<User> | null): boolean {
  if (!user) return false;
  const id = String(user.id || '').trim();
  const phone = String(user.phoneNumber || '').trim();
  const email = String(user.email || '').trim();
  if (!id || id === 'guest') {
    return Boolean(phone || email);
  }
  return Boolean(phone || email || id.length >= 6);
}

/**
 * Save a destination screen + friendly message before sending a guest user
 * from Naznet Market or EasyBuy to the Login / Register screen.
 */
export function savePostLoginRedirect(screen: ScreenId, promptMessage?: string): void {
  try {
    sessionStorage.setItem(POST_LOGIN_SCREEN_KEY, screen);
    if (promptMessage) {
      sessionStorage.setItem(AUTH_PROMPT_KEY, promptMessage);
    }
  } catch {
    // ignore storage errors
  }
}

export function consumePostLoginRedirect(): ScreenId | null {
  try {
    const val = sessionStorage.getItem(POST_LOGIN_SCREEN_KEY) as ScreenId | null;
    if (val) {
      sessionStorage.removeItem(POST_LOGIN_SCREEN_KEY);
      sessionStorage.removeItem(AUTH_PROMPT_KEY);
      return val;
    }
  } catch {
    // ignore
  }
  return null;
}

export function peekAuthPromptMessage(): string | null {
  try {
    return sessionStorage.getItem(AUTH_PROMPT_KEY);
  } catch {
    return null;
  }
}

export function clearAuthPromptMessage(): void {
  try {
    sessionStorage.removeItem(AUTH_PROMPT_KEY);
  } catch {
    // ignore
  }
}
