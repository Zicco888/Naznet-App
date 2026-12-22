import { ScreenId, User } from '../types';
import { isUserAuthenticated } from './platform';
import { pb } from '../lib/pocketbaseClient';
import { getActiveStaffSession, isSuperAdminRole } from '../lib/staffManagement';

const ADMIN_ROLES = new Set(['admin', 'super_admin']);
const STAFF_ROLES = new Set([
  'admin',
  'super_admin',
  'branch_manager',
  'admin_manager',
  'delivery_manager',
  'rider',
  'support_agent',
  'customer_support',
  'market_manager',
  'vendor_manager',
  'finance_officer',
  'inventory_manager',
  'verification_officer',
  'marketing',
  'product_moderator',
  'staff',
  'manager',
  'finance',
  'support',
]);

/**
 * Screens accessible without an authenticated user session in Public Mode.
 * All other screens (home, transactions, merchant_dashboard, referral, profile, admin, etc.)
 * require authentication and immediately redirect unauthenticated users to /login.
 */
export const PUBLIC_SCREENS: ReadonlySet<ScreenId> = new Set<ScreenId>([
  'auth',
  'splash',
  'staff_login',
  'easybuy_staff_login',
  'easybuy_ceo',
  'easybuy_manager',
  'easybuy_finance',
  'easybuy_products',
  'easybuy_loans',
  'easybuy_unions',
  'easybuy_collection',
  'easybuy_support',
  'easybuy_delivery',
  'easybuy_warehouse',
  'easybuy_agent',
  'easybuy_accountant',
  'market',
  'easybuy',
  'single_shop',
  'company_profile',
  'factory_profile',
  'farm_profile',
  'explore_nigeria',
  'escrow_info',
]);

/**
 * Detects whether the app is running inside the owner's AI Studio Builder workspace
 * (`aistudio.google.com/apps/...`) versus Public Mode (referral links, direct `run.app`
 * tabs/Incognito, `naznet.com.ng`, or APK).
 *
 * - BUILDER MODE: Shows top screen-switcher tabs, Download JSON, and `</>` Code button.
 * - PUBLIC MODE: Hides ALL builder UI and strictly enforces login & PocketBase role guards.
 */
export function isBuilderMode(): boolean {
  if (typeof window === 'undefined') return false;

  const href = String(window.location.href || '').toLowerCase();
  const hostname = String(window.location.hostname || '').toLowerCase();
  const search = String(window.location.search || '').toLowerCase();

  // 1. Referral links and production domain naznet.com.ng are ALWAYS Public Mode
  if (search.includes('ref=') || hostname.includes('naznet.com.ng')) {
    return false;
  }

  // 2. Direct aistudio.google.com URL -> Builder Mode
  if (href.includes('aistudio.google.com')) {
    return true;
  }

  // 3. Inside AI Studio Builder preview iframe:
  //    The owner opens `https://aistudio.google.com/apps/...` and the preview iframe
  //    renders `ais-dev-*.run.app/...` (even if the path was previously /login or /admin).
  //    Opening ANY `run.app` link directly in a browser tab or Incognito has
  //    `window.self === window.top`, so it is ALWAYS Public Mode!
  let isEmbeddedIframe = false;
  try {
    isEmbeddedIframe = window.self !== window.top;
  } catch {
    isEmbeddedIframe = true;
  }

  if (isEmbeddedIframe) {
    try {
      const ancestors = window.location.ancestorOrigins;
      if (ancestors && ancestors.length > 0) {
        for (let i = 0; i < ancestors.length; i++) {
          const origin = String(ancestors[i] || '').toLowerCase();
          if (origin.includes('aistudio.google.com') || origin.includes('usercontent.goog')) {
            return true;
          }
        }
      }
    } catch {
      // ignore cross-origin restriction
    }

    const ref = String(document.referrer || '').toLowerCase();
    if (ref.includes('aistudio.google.com')) {
      return true;
    }

    // AI Studio Builder dev preview iframe runs on ais-dev-*.run.app (never ais-pre-*)
    if (
      (hostname.startsWith('ais-dev-') && hostname.endsWith('.run.app')) ||
      hostname === 'localhost' ||
      hostname === '127.0.0.1'
    ) {
      return true;
    }
  }

  // 4. Direct run.app URL, shared link, Incognito, standalone browser, or APK -> Public Mode
  return false;
}

/**
 * Determines whether to wrap the UI inside the mobile phone mockup frame.
 * - TRUE only when running inside the AI Studio preview iframe (`isInIframe && isAiStudio`).
 * - FALSE on all real links (direct browser tabs, Incognito, Chrome/Brave, custom domains, referral links, APK).
 */
export function shouldShowPhoneFrame(): boolean {
  if (typeof window === 'undefined') return false;

  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }
  if (!isInIframe) return false;

  const hostname = String(window.location.hostname || '').toLowerCase();
  const search = String(window.location.search || '').toLowerCase();
  const referrer = String(document.referrer || '').toLowerCase();

  // Referral links always open as full real web app, never inside a phone mockup
  if (search.includes('ref=')) return false;

  let hasAiStudioAncestor = false;
  try {
    const ancestors = window.location.ancestorOrigins;
    if (ancestors && ancestors.length > 0) {
      for (let i = 0; i < ancestors.length; i++) {
        const origin = String(ancestors[i] || '').toLowerCase();
        if (origin.includes('aistudio') || origin.includes('usercontent.goog')) {
          hasAiStudioAncestor = true;
          break;
        }
      }
    }
  } catch {
    // ignore cross-origin restriction
  }

  const isAiStudio =
    hostname.includes('aistudio') ||
    referrer.includes('aistudio') ||
    hasAiStudioAncestor ||
    search.includes('preview=true') ||
    (hostname.startsWith('ais-dev-') && hostname.endsWith('.run.app'));

  return isInIframe && isAiStudio;
}

function getVerifiedPocketBaseRole(user?: Partial<User> | null): string {
  const ctxRole = String(user?.role || '').trim().toLowerCase();
  if (ctxRole && ctxRole !== 'user') return ctxRole;
  try {
    if (pb.authStore.isValid && pb.authStore.record) {
      const authId = String(pb.authStore.record.id || '').trim();
      const userId = String(user?.id || '').trim();
      if (!userId || !authId || authId === userId) {
        const pbRole = String(pb.authStore.record.role || '').trim().toLowerCase();
        if (pbRole) return pbRole;
      }
    }
  } catch {
    // ignore authStore access errors
  }
  return ctxRole;
}

/**
 * Checks whether the active user is authenticated AND has an admin role
 * verified from PocketBase (`users.role`).
 */
export function isUserAdmin(user?: Partial<User> | null): boolean {
  const activeStaff = getActiveStaffSession();
  if (activeStaff && activeStaff.status === 'Active' && isSuperAdminRole(activeStaff.role)) {
    return true;
  }
  if (!isUserAuthenticated(user)) return false;
  const role = getVerifiedPocketBaseRole(user);
  return ADMIN_ROLES.has(role);
}

/**
 * Checks whether the active user is authenticated AND has a staff or admin role
 * verified from PocketBase (`users.role`) or active server-verified staff session.
 */
export function isUserStaffOrAdmin(user?: Partial<User> | null): boolean {
  const activeStaff = getActiveStaffSession();
  if (activeStaff && activeStaff.status === 'Active') {
    return true;
  }
  if (!isUserAuthenticated(user)) return false;
  const role = getVerifiedPocketBaseRole(user);
  return STAFF_ROLES.has(role);
}

/**
 * Determines whether the current user is permitted to access a given screen.
 * - In AI Studio Builder Mode: allows inspecting all screens for workspace editing.
 * - In Public Mode: strictly enforces authentication and PocketBase admin/staff roles.
 */
export function guardScreenAccess(
  targetScreen: ScreenId,
  user?: Partial<User> | null
): { allowed: boolean; redirectTo?: ScreenId; forceLoginMode?: boolean; replacePath?: string } {
  // Builder Mode inside AI Studio allows switching to any screen for development/settings editing
  if (isBuilderMode()) {
    return { allowed: true };
  }

  // Public Mode: Staff Login screen is ALWAYS PUBLIC so any staff can authenticate with Phone/Staff Code
  if (targetScreen === 'staff_login') {
    return { allowed: true };
  }

  // Public Mode: Admin Dashboard & Admin Migration strictly require authenticated Super Admin / Admin role
  if (targetScreen === 'admin' || targetScreen === 'admin_migration') {
    if (!isUserAdmin(user)) {
      return {
        allowed: false,
        redirectTo: 'staff_login',
        replacePath: '/staff-login?role=admin',
      };
    }
    return { allowed: true };
  }

  // Public Mode: Staff Dashboard strictly requires an active staff session
  if (targetScreen === 'staff_dashboard') {
    const activeStaff = getActiveStaffSession();
    if (!activeStaff || activeStaff.status === 'Suspended') {
      return {
        allowed: false,
        redirectTo: 'staff_login',
        replacePath: '/staff-login',
      };
    }
    return { allowed: true };
  }

  // Public screens (login/register, referral link, guest marketplace browsing)
  if (PUBLIC_SCREENS.has(targetScreen)) {
    return { allowed: true };
  }

  // Frozen screen requires an authenticated user
  if (targetScreen === 'frozen') {
    return isUserAuthenticated(user)
      ? { allowed: true }
      : { allowed: false, redirectTo: 'auth', forceLoginMode: true, replacePath: '/login' };
  }

  // All remaining user screens strictly require an authenticated user session
  if (!isUserAuthenticated(user)) {
    return {
      allowed: false,
      redirectTo: 'auth',
      forceLoginMode: true,
      replacePath: '/login',
    };
  }

  return { allowed: true };
}

/**
 * Safely updates browser URL path without full page reload.
 */
export function replaceBrowserPath(path: string): void {
  try {
    if (typeof window === 'undefined') return;
    const currentFull = `${window.location.pathname}${window.location.search}`;
    // Preserve ?role= query parameter when already on /staff-login
    if (
      path === '/staff-login' &&
      window.location.pathname.toLowerCase() === '/staff-login' &&
      window.location.search
    ) {
      return;
    }
    if (currentFull !== path) {
      window.history.replaceState(null, '', path);
    }
  } catch {
    // ignore history errors in restricted WebViews
  }
}
