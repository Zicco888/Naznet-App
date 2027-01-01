import React, { useState, useEffect, useRef, useCallback } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { SplashScreen } from './components/screens/SplashScreen';
import { AuthScreen } from './components/screens/AuthScreen';
import { HomeScreen } from './components/screens/HomeScreen';
import { BuyDataScreen } from './components/screens/BuyDataScreen';
import { AirtimeScreen } from './components/screens/AirtimeScreen';
import { ElectricityScreen } from './components/screens/ElectricityScreen';
import { WaterBillScreen } from './components/screens/WaterBillScreen';
import { ExamPinScreen } from './components/screens/ExamPinScreen';
import { FundWalletScreen } from './components/screens/FundWalletScreen';
import { TransferScreen } from './components/screens/TransferScreen';
import { SwapWalletScreen } from './components/screens/SwapWalletScreen';
import { TransactionsScreen } from './components/screens/TransactionsScreen';
import { ReferralScreen } from './components/screens/ReferralScreen';
import { ProfileScreen } from './components/screens/ProfileScreen';
import { SupportScreen } from './components/screens/SupportScreen';
import { SuccessScreen } from './components/screens/SuccessScreen';
import { SetTransactionPinScreen } from './components/screens/SetTransactionPinScreen';
import { ResetPinScreen } from './components/screens/ResetPinScreen';
import { AppLockScreen } from './components/screens/AppLockScreen';
import { AdminDashboardScreen } from './components/screens/AdminDashboardScreen';
import { AdminMigrationScreen } from './components/screens/AdminMigrationScreen';
import { StaffLoginScreen } from './components/screens/StaffLoginScreen';
import { StaffDashboardScreen } from './components/screens/StaffDashboardScreen';
import { STAFF_AUTH_UPDATED_EVENT, getActiveStaffSession } from './lib/staffManagement';
import { EasyBuyScreen } from './components/screens/EasyBuyScreen';
import { EasyBuyStaffLoginScreen } from './components/screens/EasyBuyStaffLoginScreen';
import { EasyBuyStaffPortalScreen } from './components/screens/EasyBuyStaffPortalScreen';
import {
  EasyBuyStaffRole,
  EASYBUY_ROLE_META,
  getRoleFromEasyBuyPath,
} from './lib/easyBuyStaffTypes';
import { MarketScreen } from './components/screens/MarketScreen';
import { MerchantRegisterScreen } from './components/screens/MerchantRegisterScreen';
import { MerchantDashboardScreen } from './components/screens/MerchantDashboardScreen';
import { ExploreNigeriaScreen } from './components/screens/ExploreNigeriaScreen';
import { SingleShopScreen } from './components/screens/SingleShopScreen';
import { CompanyProfileScreen } from './components/screens/CompanyProfileScreen';
import { FactoryProfileScreen } from './components/screens/FactoryProfileScreen';
import { FarmProfileScreen } from './components/screens/FarmProfileScreen';
import { EscrowInfoScreen } from './components/screens/EscrowInfoScreen';
import { ShopRidersScreen } from './components/screens/ShopRidersScreen';
import { FrozenAccountScreen } from './components/screens/FrozenAccountScreen';
import { OfflineIndicator } from './components/common/OfflineIndicator';
import {
  CodeExportModal,
  downloadPocketBaseCollectionsJson,
} from './components/modals/CodeExportModal';
import { ScreenId, UnifiedReferral } from './types';
import {
  NAZNET_REFERRALS_STORAGE_KEY,
  REFERRAL_ADDED_EVENT,
  REFERRAL_PAID_EVENT,
  readLocalUnifiedReferrals,
  writeLocalUnifiedReferrals,
  mergeUnifiedReferrals,
  loadAllUnifiedReferralsFromPocketBase,
} from './lib/referralSettings';
import {
  setLastActiveTime,
  getLastActiveTime,
  isAppLockEnabled,
  getLoginTime,
} from './utils/appLockStorage';
import { cleanupAndInitUsersV3 } from './utils/userStorage';
import { isUserAuthenticated, savePostLoginRedirect } from './utils/platform';
import {
  PUBLIC_SCREENS,
  isBuilderMode,
  shouldShowPhoneFrame,
  isUserAdmin,
  isUserStaffOrAdmin,
  replaceBrowserPath,
} from './utils/authGuard';
import {
  pbEnsureUsersSchemaFields,
  pbEnsureTransactionsCollection,
  pbEnsureReferralSettingsCollection,
  pbEnsureReferralsCollection,
  pbEnsureDataPlansCollection,
} from './lib/pocketbaseClient';
import { setSingleShopTarget } from './lib/nigeriaDirectory';
import { WidgetUnavailableScreen } from './components/common/WidgetUnavailableScreen';
import {
  useWidgetSettings,
  getWidgetKeyForScreen,
} from './lib/widgetSettings';
import { Code2, Download } from 'lucide-react';

interface BuilderTabItem {
  key: string;
  screen: ScreenId;
  label: string;
  accent?: 'admin' | 'staff' | 'migration' | 'referral_settings';
  action?:
    | 'open_cable_tv'
    | 'open_transfer'
    | 'open_referral_settings'
    | 'open_admin_dashboard'
    | 'open_easybuy_staff';
}

const BUILDER_SCREEN_TABS: BuilderTabItem[] = [
  { key: 'splash', screen: 'splash', label: '1. Splash' },
  { key: 'auth', screen: 'auth', label: '2. Login/Reg' },
  { key: 'set_pin', screen: 'set_pin', label: 'PIN Setup' },
  { key: 'reset_pin', screen: 'reset_pin', label: 'Reset PIN' },
  { key: 'app_lock', screen: 'app_lock', label: 'Lock App' },
  { key: 'home', screen: 'home', label: '3. Home' },
  { key: 'buy_data', screen: 'buy_data', label: '4. Buy Data' },
  { key: 'airtime', screen: 'airtime', label: '5. Airtime' },
  { key: 'electricity', screen: 'electricity', label: '6. Electricity' },
  { key: 'exam_pin', screen: 'exam_pin', label: '7. Exam PIN' },
  { key: 'cable_tv', screen: 'home', label: '8. Cable TV', action: 'open_cable_tv' },
  { key: 'fund_wallet', screen: 'fund_wallet', label: '10. Fund Wallet' },
  { key: 'transfer', screen: 'home', label: '11. Transfer', action: 'open_transfer' },
  { key: 'transactions', screen: 'transactions', label: '12. Transactions' },
  { key: 'referral', screen: 'referral', label: '13. Referral' },
  { key: 'profile', screen: 'profile', label: '14. Profile / KYC' },
  { key: 'merchant_dashboard', screen: 'merchant_dashboard', label: '15. My Shop' },
  { key: 'merchant_register', screen: 'merchant_register', label: 'Create Shop' },
  { key: 'market', screen: 'market', label: '16. Naznet Market' },
  { key: 'easybuy', screen: 'easybuy', label: '17. EasyBuy Shop' },
  { key: 'explore_nigeria', screen: 'explore_nigeria', label: 'Explore Nigeria' },
  { key: 'escrow_info', screen: 'escrow_info', label: 'Escrow Info' },
  { key: 'support', screen: 'support', label: '18. Support' },
  { key: 'staff_login', screen: 'staff_login', label: 'Staff Login', accent: 'staff' },
  { key: 'staff_dashboard', screen: 'staff_dashboard', label: 'Staff Dashboard', accent: 'staff' },
  { key: 'easybuy_staff_login', screen: 'easybuy_staff_login', label: 'EasyBuy Login', accent: 'staff' },
  { key: 'admin', screen: 'admin', label: 'Admin Dashboard', accent: 'admin', action: 'open_admin_dashboard' },
  { key: 'easybuy_staff_mgmt', screen: 'admin', label: 'EasyBuy Staff', accent: 'staff', action: 'open_easybuy_staff' },
  { key: 'referral_settings', screen: 'admin', label: 'Referral Settings', accent: 'referral_settings', action: 'open_referral_settings' },
  { key: 'admin_migration', screen: 'admin_migration', label: 'Admin Migration', accent: 'migration' },
];

const MainLayout: React.FC = () => {
  const { currentScreen, navigateTo, user, setAuthMode } = useApp();
  const { isWidgetEnabled, getWidgetLabel, getWidgetMessage } = useWidgetSettings();
  const [isAppLocked, setIsAppLocked] = useState(false);
  const [showCodeModal, setShowCodeModal] = useState(false);
  const [activeBuilderTabKey, setActiveBuilderTabKey] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const [allReferrals, setAllReferrals] = useState<UnifiedReferral[]>(() =>
    readLocalUnifiedReferrals()
  );
  const [referralsLoaded, setReferralsLoaded] = useState<boolean>(false);

  // Two distinct modes:
  // - BUILDER MODE (inside AI Studio workspace): Shows top tabs, Download JSON, </> Code, & all screens
  // - PUBLIC MODE (referral links, direct run.app, naznet.com.ng, APK): Hides ALL builder UI & enforces strict role/auth guards
  const builderMode = isBuilderMode();
  const showPhoneFrame = shouldShowPhoneFrame();
  const isAuthenticated = isUserAuthenticated(user);
  const isAdmin = isUserAdmin(user);
  const isStaffOrAdmin = isUserStaffOrAdmin(user);
  const canAccessAdmin = builderMode || isAdmin;
  const canAccessStaff = builderMode || isStaffOrAdmin;

  useEffect(() => {
    const onStaffAuthChange = () => setTick((t) => t + 1);
    window.addEventListener(STAFF_AUTH_UPDATED_EVENT, onStaffAuthChange);
    return () => window.removeEventListener(STAFF_AUTH_UPDATED_EVENT, onStaffAuthChange);
  }, []);

  // SINGLE SOURCE OF TRUTH: Load all referrals ONCE from PocketBase `transactions` table and share to BOTH Admin & Refer & Earn
  const refreshAllReferrals = useCallback(async () => {
    try {
      const fresh = await loadAllUnifiedReferralsFromPocketBase();
      setAllReferrals((prev) => {
        if (fresh.length === 0) return prev;
        // Preserve any brand-new referral registered in the last 60s that may still be settling
        const cutoff = Date.now() - 60_000;
        const veryRecent = prev.filter((item) => {
          const ts = new Date(item.created_at).getTime();
          return !Number.isNaN(ts) && ts >= cutoff;
        });
        const canonical = mergeUnifiedReferrals(fresh, veryRecent);
        writeLocalUnifiedReferrals(canonical);
        return canonical;
      });
    } finally {
      setReferralsLoaded(true);
    }
  }, []);

  const syncGlobalReferrals = useCallback(
    (incoming: UnifiedReferral[]) => {
      if (!incoming || incoming.length === 0) {
        setReferralsLoaded(true);
        return;
      }
      setAllReferrals((prev) => {
        const cutoff = Date.now() - 60_000;
        const veryRecent = prev.filter((item) => {
          const ts = new Date(item.created_at).getTime();
          return !Number.isNaN(ts) && ts >= cutoff;
        });
        const canonical = mergeUnifiedReferrals(incoming, veryRecent);
        writeLocalUnifiedReferrals(canonical);
        return canonical;
      });
      setReferralsLoaded(true);
    },
    []
  );

  // Load referrals once on mount and whenever logged-in user changes
  useEffect(() => {
    refreshAllReferrals();
  }, [refreshAllReferrals, user.id, user.referralCode]);

  // Real-time listeners: instantly update SINGLE allReferrals state on Register & First Purchase WITHOUT page refresh
  useEffect(() => {
    const handleReferralAdded = (ev: Event) => {
      const detail = (ev as CustomEvent<UnifiedReferral>)?.detail;
      if (detail && typeof detail === 'object') {
        setAllReferrals((prev) => {
          const merged = mergeUnifiedReferrals(prev, [detail]);
          writeLocalUnifiedReferrals(merged);
          return merged;
        });
        setReferralsLoaded(true);
      }
    };

    const handleReferralPaid = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        buyerId?: string;
        buyerPhone?: string;
        amount?: number;
        qualifiedAt?: string;
      }>)?.detail;
      if (!detail) return;
      const targetId = String(detail.buyerId || '').trim();
      const targetPhoneDigits = String(detail.buyerPhone || '').replace(/\D/g, '').slice(-10);
      const paidIso = detail.qualifiedAt || new Date().toISOString();

      setAllReferrals((prev) => {
        let changed = false;
        const next = prev.map((item) => {
          const idMatch = Boolean(targetId && item.referred_user_id === targetId);
          const itemPhoneDigits = String(item.referred_phone || '').replace(/\D/g, '').slice(-10);
          const phoneMatch = Boolean(targetPhoneDigits && itemPhoneDigits && itemPhoneDigits === targetPhoneDigits);
          if (!idMatch && !phoneMatch) return item;
          if (item.status === 'paid') return item;
          changed = true;
          return {
            ...item,
            status: 'paid' as const,
            amount:
              detail.amount !== undefined && Number(detail.amount) > 0
                ? Number(detail.amount)
                : item.amount,
            qualified_at: item.qualified_at || paidIso,
          };
        });
        if (changed) {
          writeLocalUnifiedReferrals(next);
          return next;
        }
        return prev;
      });
    };

    const handleStorageSync = (ev: StorageEvent) => {
      if (ev.key === NAZNET_REFERRALS_STORAGE_KEY) {
        const localFresh = readLocalUnifiedReferrals();
        setAllReferrals((prev) => mergeUnifiedReferrals(prev, localFresh));
        setReferralsLoaded(true);
      }
    };

    const handleUpdate = () => setTick((t) => t + 1);
    window.addEventListener(REFERRAL_ADDED_EVENT, handleReferralAdded);
    window.addEventListener(REFERRAL_PAID_EVENT, handleReferralPaid);
    window.addEventListener('naznet_users_updated', handleUpdate);
    window.addEventListener('naznet_merchants_updated', handleUpdate);
    window.addEventListener('storage', handleStorageSync);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener(REFERRAL_ADDED_EVENT, handleReferralAdded);
      window.removeEventListener(REFERRAL_PAID_EVENT, handleReferralPaid);
      window.removeEventListener('naznet_users_updated', handleUpdate);
      window.removeEventListener('naznet_merchants_updated', handleUpdate);
      window.removeEventListener('storage', handleStorageSync);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  const didInitRouteRef = useRef(false);

  useEffect(() => {
    if (didInitRouteRef.current) return;
    didInitRouteRef.current = true;

    // FORCE NEW STRUCTURE V3 - Each user truly separate with unique accounts
    cleanupAndInitUsersV3();

    // Automatically ensure PocketBase `users`, `transactions`, `referral_settings`, `referrals`, & `data_plans` exist on App Start
    pbEnsureUsersSchemaFields().catch(() => {});
    pbEnsureTransactionsCollection().catch(() => {});
    pbEnsureReferralSettingsCollection().catch(() => {});
    pbEnsureReferralsCollection().catch(() => {});
    pbEnsureDataPlansCollection().catch(() => {});

    // Check for direct web URL routes with strict auth & role guards in Public Mode
    const path = window.location.pathname.toLowerCase();
    const search = window.location.search.toLowerCase();
    const urlParams = new URLSearchParams(window.location.search);
    const refParam = urlParams.get('ref');
    if (refParam && refParam.trim()) {
      try {
        sessionStorage.setItem('pending_ref', refParam.trim().toUpperCase());
      } catch {}
    }

    const redirectToLogin = () => {
      setAuthMode('login');
      navigateTo('auth');
      replaceBrowserPath('/login');
    };

    // Admin Migration route — strictly requires Admin role (or Builder Mode)
    if (
      path === '/admin/migration' ||
      path === '/admin-migration' ||
      path.includes('admin-migration') ||
      search.includes('admin_migration') ||
      search.includes('admin-migration')
    ) {
      if (canAccessAdmin) {
        navigateTo('admin_migration');
      } else {
        redirectToLogin();
      }
      return;
    }

    // EasyBuy Face Photo Verification Step (/easybuy-face-photo)
    if (path === '/easybuy-face-photo' || path.startsWith('/easybuy-face-photo/')) {
      navigateTo('easybuy');
      return;
    }

    // EasyBuy Staff Unified Login & 12 Dedicated Department Routes
    if (
      path === '/easybuy-staff-login' ||
      path.startsWith('/easybuy-staff-login/') ||
      path === '/easybuy-login'
    ) {
      navigateTo('easybuy_staff_login');
      return;
    }

    const matchedEasyBuyRole = getRoleFromEasyBuyPath(path);
    if (matchedEasyBuyRole) {
      navigateTo(matchedEasyBuyRole);
      return;
    }

    // Staff Login is a PUBLIC route — ALWAYS render StaffLoginScreen directly and preserve ?role= query string
    if (
      path === '/staff-login' ||
      path.startsWith('/staff-login') ||
      path === '/admin-login' ||
      path.includes('staff-login') ||
      path.includes('admin-login') ||
      search.includes('staff-login') ||
      search.includes('staff_login') ||
      search.includes('admin_login')
    ) {
      navigateTo('staff_login');
      return;
    }

    if (
      path === '/staff' ||
      path.startsWith('/staff/') ||
      path === '/staff-dashboard' ||
      path.includes('staff-dashboard')
    ) {
      if (builderMode || getActiveStaffSession()) {
        navigateTo('staff_dashboard');
      } else {
        navigateTo('staff_login');
      }
      return;
    }

    const roleParam = String(urlParams.get('role') || '').trim().toLowerCase();

    // Admin dashboard — strictly requires Admin role (or Builder Mode)
    if (path === '/admin/easybuy-staff' || path.startsWith('/admin/easybuy-staff/')) {
      try {
        sessionStorage.setItem('naznet_admin_initial_tab', 'EasyBuy Staff Management');
      } catch {}
      if (canAccessAdmin) {
        navigateTo('admin');
      } else {
        savePostLoginRedirect('admin', 'Sign in with your Admin account to open EasyBuy Staff Management.');
        navigateTo('staff_login');
      }
      return;
    }

    if (path === '/admin/integrations' || path.startsWith('/admin/integrations/')) {
      try {
        sessionStorage.setItem('naznet_admin_initial_tab', 'Integrations');
      } catch {}
      if (canAccessAdmin) {
        navigateTo('admin');
      } else {
        savePostLoginRedirect('admin', 'Sign in with your Super Admin account to open Naznet Integrations.');
        navigateTo('staff_login');
      }
      return;
    }

    if (path === '/admin' || path.startsWith('/admin/')) {
      if (canAccessAdmin) {
        navigateTo('admin');
      } else {
        savePostLoginRedirect('admin', 'Sign in with your Admin account to open Admin Dashboard.');
        navigateTo('staff_login');
      }
      return;
    }

    // Referral & Registration route — open Register screen directly (e.g. /register?role=buyer)
    if (path === '/register' || path === '/signup' || Boolean(refParam && refParam.trim())) {
      if (roleParam === 'merchant') {
        savePostLoginRedirect('merchant_register', 'Create your Naznet account to register your shop.');
      }
      setAuthMode('register');
      navigateTo('auth');
      return;
    }

    // Login route (/login, /login?role=buyer, /login?role=merchant)
    if (path === '/login' || path === '/signin') {
      if (roleParam === 'merchant') {
        savePostLoginRedirect('merchant_dashboard', 'Sign in to open your Naznet Merchant Shop & Dashboard.');
      }
      if (builderMode && !roleParam) {
        replaceBrowserPath('/');
      } else {
        setAuthMode('login');
        navigateTo('auth');
      }
      return;
    }

    // Protected user routes — guests in Public Mode are cleanly redirected to /login with return route saved
    if (path === '/home') {
      if (builderMode || isAuthenticated) {
        navigateTo('home');
      } else {
        savePostLoginRedirect('home');
        redirectToLogin();
      }
      return;
    }

    if (path === '/transactions') {
      if (builderMode || isAuthenticated) {
        navigateTo('transactions');
      } else {
        savePostLoginRedirect('transactions');
        redirectToLogin();
      }
      return;
    }

    if (path === '/referral') {
      if (builderMode || isAuthenticated) {
        navigateTo('referral');
      } else {
        savePostLoginRedirect('referral');
        redirectToLogin();
      }
      return;
    }

    if (path === '/profile') {
      if (builderMode || isAuthenticated) {
        navigateTo('profile');
      } else {
        savePostLoginRedirect('profile');
        redirectToLogin();
      }
      return;
    }

    if (
      path === '/merchant-register' ||
      path.includes('merchant-register') ||
      path.includes('merchant_register') ||
      search.includes('merchant-register')
    ) {
      if (builderMode || isAuthenticated) {
        navigateTo('merchant_register');
      } else {
        savePostLoginRedirect(
          'merchant_register',
          'Sign in or register your account to complete your Naznet Merchant / Shop onboarding.'
        );
        redirectToLogin();
      }
      return;
    }

    // Direct public shop link: /store/:slug (e.g. /store/danhalima)
    const storeSlugMatch = path.match(/^\/store\/([^/?#]+)/i);
    if (storeSlugMatch && storeSlugMatch[1]) {
      const decodedSlug = decodeURIComponent(storeSlugMatch[1]).trim();
      setSingleShopTarget({
        shopName: decodedSlug,
        slug: decodedSlug,
        returnTo: 'market',
      });
      navigateTo('single_shop');
      return;
    }

    if (
      path === '/merchant-login' ||
      path.includes('merchant-login') ||
      path === '/shop-qr' ||
      path === '/create-invoice' ||
      path.includes('/my-shop') ||
      search.includes('my-shop')
    ) {
      if (path === '/shop-qr') {
        try {
          sessionStorage.setItem('naznet_merchant_open_tool', 'shop-qr');
        } catch {}
      } else if (path === '/create-invoice') {
        try {
          sessionStorage.setItem('naznet_merchant_open_tool', 'create-invoice');
        } catch {}
      }
      if (builderMode || isAuthenticated) {
        navigateTo('merchant_dashboard');
      } else {
        const promptMsg =
          path === '/shop-qr'
            ? 'Sign in to open your Shop QR Code Generator.'
            : path === '/create-invoice'
            ? 'Sign in to create and share a Naznet Escrow Invoice.'
            : 'Sign in to open your Naznet Merchant Shop Dashboard.';
        savePostLoginRedirect('merchant_dashboard', promptMsg);
        redirectToLogin();
      }
      return;
    }

    if (path === '/support') {
      if (builderMode || isAuthenticated) {
        navigateTo('support');
      } else {
        savePostLoginRedirect('support', 'Sign in to chat with Naznet Customer Support.');
        redirectToLogin();
      }
      return;
    }

    // Direct VTU & wallet routes (so direct URLs like /buy-data, /airtime check widget locks cleanly)
    const directProtectedMap: Record<string, ScreenId> = {
      '/buy-data': 'buy_data',
      '/airtime': 'airtime',
      '/electricity': 'electricity',
      '/water-bill': 'water_bill',
      '/exam-pin': 'exam_pin',
      '/fund-wallet': 'fund_wallet',
      '/transfer': 'transfer',
      '/swap-wallet': 'swap_wallet',
    };
    if (directProtectedMap[path]) {
      const targetScreen = directProtectedMap[path];
      if (builderMode || isAuthenticated) {
        navigateTo(targetScreen);
      } else {
        const wKey = getWidgetKeyForScreen(targetScreen);
        if (wKey && !isWidgetEnabled(wKey)) {
          navigateTo(targetScreen);
        } else {
          savePostLoginRedirect(targetScreen);
          redirectToLogin();
        }
      }
      return;
    }

    // Public catalog / informational routes (accessible without login)
    if (path === '/market' || path === '/marketplace') {
      navigateTo('market');
      return;
    }
    if (path === '/easybuy') {
      navigateTo('easybuy');
      return;
    }
    if (path === '/explore-nigeria' || path.includes('explore-nigeria') || search.includes('explore-nigeria')) {
      navigateTo('explore_nigeria');
      return;
    }
    if (path === '/escrow-info' || path.includes('escrow-info') || path === '/charges') {
      navigateTo('escrow_info');
      return;
    }

    // Clean catch-all fallback so unknown paths never render a 404 or blank page
    if (path !== '/' && path !== '/index.html') {
      replaceBrowserPath('/');
      if (builderMode || isAuthenticated) {
        navigateTo('home');
      } else {
        setAuthMode('login');
        navigateTo('auth');
      }
    }
  }, [navigateTo, setAuthMode, builderMode, isAuthenticated, canAccessAdmin, canAccessStaff]);

  // Continuously enforce strict route protection in PUBLIC MODE when auth state or role changes
  useEffect(() => {
    if (builderMode) return;

    const currentPath =
      typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '';
    // Public auth, staff-login & EasyBuy Staff portal routes enforce their own dedicated auth/role guards
    if (
      currentPath === '/staff-login' ||
      currentPath.startsWith('/staff-login') ||
      currentScreen === 'staff_login' ||
      currentScreen === 'easybuy_staff_login' ||
      Object.prototype.hasOwnProperty.call(EASYBUY_ROLE_META, currentScreen)
    ) {
      return;
    }

    if ((currentScreen === 'admin' || currentScreen === 'admin_migration') && !isAdmin) {
      navigateTo('staff_login');
      replaceBrowserPath('/staff-login?role=admin');
      return;
    }
    if (currentScreen === 'staff_dashboard' && !getActiveStaffSession()) {
      navigateTo('staff_login');
      if (!currentPath.startsWith('/staff/')) {
        replaceBrowserPath('/staff-login');
      }
      return;
    }
    if (!PUBLIC_SCREENS.has(currentScreen) && currentScreen !== 'staff_dashboard' && !isAuthenticated) {
      setAuthMode('login');
      navigateTo('auth');
      replaceBrowserPath('/login');
    }
  }, [builderMode, currentScreen, isAuthenticated, isAdmin, isStaffOrAdmin, navigateTo, setAuthMode]);

  // Auto-lock when user leaves app or switches tab/window
  useEffect(() => {
    if (!getLastActiveTime()) {
      setLastActiveTime(Date.now());
    }

    const handleVisibility = () => {
      if (document.hidden) {
        setLastActiveTime(Date.now());
      } else {
        const lastTime = getLastActiveTime();
        const now = Date.now();
        const diffMinutes = (now - lastTime) / 1000 / 60;
        const appLockActive = isAppLockEnabled();
        const currentUser = localStorage.getItem('naznet_current_user');
        const loginTime = getLoginTime();
        const timeSinceLoginMinutes = loginTime ? (now - loginTime) / 1000 / 60 : 999;

        if (diffMinutes > 1 && currentUser && appLockActive && timeSinceLoginMinutes > 2) {
          setIsAppLocked(true);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);

    const handleBlur = () => {
      setLastActiveTime(Date.now());
    };

    const handleFocus = () => {
      const lastTime = getLastActiveTime();
      const now = Date.now();
      const diffMinutes = (now - lastTime) / 1000 / 60;
      const appLockActive = isAppLockEnabled();
      const currentUser = localStorage.getItem('naznet_current_user');
      const loginTime = getLoginTime();
      const timeSinceLoginMinutes = loginTime ? (now - loginTime) / 1000 / 60 : 999;

      if (diffMinutes > 1 && currentUser && appLockActive && timeSinceLoginMinutes > 2) {
        setIsAppLocked(true);
      }
    };

    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  const handleBuilderTabClick = (tab: BuilderTabItem) => {
    setActiveBuilderTabKey(tab.key);
    setIsAppLocked(false);

    if (tab.action === 'open_cable_tv') {
      try {
        sessionStorage.setItem('naznet_builder_open_modal', 'cable_tv');
      } catch {}
      navigateTo('home');
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('naznet_open_cable_tv'));
      }, 60);
      return;
    }

    if (tab.action === 'open_transfer') {
      try {
        sessionStorage.setItem('naznet_builder_open_modal', 'transfer');
      } catch {}
      navigateTo('home');
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('naznet_open_transfer'));
      }, 60);
      return;
    }

    if (tab.action === 'open_referral_settings') {
      try {
        sessionStorage.setItem('naznet_admin_initial_tab', 'Referral Settings');
      } catch {}
      navigateTo('admin');
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('naznet_admin_open_tab', { detail: 'Referral Settings' }));
      }, 60);
      return;
    }

    if (tab.action === 'open_easybuy_staff') {
      try {
        sessionStorage.setItem('naznet_admin_initial_tab', 'EasyBuy Staff Management');
      } catch {}
      replaceBrowserPath('/admin/easybuy-staff');
      navigateTo('admin');
      setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent('naznet_admin_open_tab', { detail: 'EasyBuy Staff Management' })
        );
      }, 60);
      return;
    }

    if (tab.action === 'open_admin_dashboard') {
      try {
        sessionStorage.removeItem('naznet_admin_initial_tab');
      } catch {}
      navigateTo('admin');
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('naznet_admin_open_tab', { detail: 'Dashboard' }));
      }, 60);
      return;
    }

    if (tab.screen === 'home') {
      try {
        sessionStorage.removeItem('naznet_builder_open_modal');
      } catch {}
      window.dispatchEvent(new CustomEvent('naznet_close_home_modals'));
    }

    navigateTo(tab.screen);
  };

  // Builder-only top navigation bar (STRICTLY never rendered in Public Mode!)
  const renderBuilderTopBar = () => {
    if (!builderMode) return null;

    return (
      <div className="w-full bg-slate-950/95 border-b border-slate-800 px-3 py-2 flex items-center gap-2 sticky top-0 z-40 backdrop-blur-md">
        <div className="flex-1 overflow-x-auto no-scrollbar flex items-center gap-1.5 py-0.5">
          {BUILDER_SCREEN_TABS.map((tab) => {
            const isActive =
              activeBuilderTabKey === tab.key ||
              (!tab.action && currentScreen === tab.screen && activeBuilderTabKey !== 'cable_tv' && activeBuilderTabKey !== 'transfer' && activeBuilderTabKey !== 'referral_settings');
            const accentStyle =
              tab.accent === 'admin'
                ? isActive
                  ? 'bg-purple-600 text-white border-purple-400'
                  : 'bg-purple-950/70 text-purple-200 border-purple-700/60 hover:bg-purple-900/80'
                : tab.accent === 'referral_settings'
                ? isActive
                  ? 'bg-emerald-600 text-white border-emerald-400'
                  : 'bg-emerald-950/70 text-emerald-200 border-emerald-700/60 hover:bg-emerald-900/80'
                : tab.accent === 'migration'
                ? isActive
                  ? 'bg-amber-600 text-white border-amber-400'
                  : 'bg-amber-950/60 text-amber-200 border-amber-700/60 hover:bg-amber-900/70'
                : tab.accent === 'staff'
                ? isActive
                  ? 'bg-indigo-600 text-white border-indigo-400'
                  : 'bg-indigo-950/60 text-indigo-200 border-indigo-700/60 hover:bg-indigo-900/70'
                : isActive
                ? 'bg-white text-slate-900 border-white'
                : 'bg-slate-900 text-slate-300 border-slate-700/80 hover:bg-slate-800 hover:text-white';

            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleBuilderTabClick(tab)}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition whitespace-nowrap ${accentStyle}`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="shrink-0 flex items-center gap-1.5 pl-2 border-l border-slate-800">
          <button
            type="button"
            onClick={downloadPocketBaseCollectionsJson}
            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1 transition whitespace-nowrap"
            title="Download PocketBase Collections JSON"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Download JSON</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCodeModal(true)}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-[11px] font-bold inline-flex items-center gap-1 transition whitespace-nowrap"
            title="View PocketBase Schema Code"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Code</span>
          </button>
        </div>
      </div>
    );
  };

  // Staff Login (accessible directly so any staff can sign in with Phone or Staff Code + Password)
  if (currentScreen === 'staff_login') {
    return (
      <div className="min-h-screen bg-[#070312] flex flex-col">
        {renderBuilderTopBar()}
        <div className="flex-1 flex flex-col justify-between">
          <StaffLoginScreen />
        </div>
        {builderMode && (
          <CodeExportModal isOpen={showCodeModal} onClose={() => setShowCodeModal(false)} />
        )}
      </div>
    );
  }

  // EasyBuy Staff Unified Login (/easybuy-staff-login)
  if (currentScreen === 'easybuy_staff_login') {
    return (
      <div className="min-h-screen bg-[#070312] flex flex-col">
        {renderBuilderTopBar()}
        <div className="flex-1 flex flex-col justify-between">
          <EasyBuyStaffLoginScreen />
        </div>
        {builderMode && (
          <CodeExportModal isOpen={showCodeModal} onClose={() => setShowCodeModal(false)} />
        )}
      </div>
    );
  }

  // EasyBuy Dedicated Role Dashboards (/easybuy-ceo, /easybuy-manager, ..., /easybuy-accountant)
  if (Object.prototype.hasOwnProperty.call(EASYBUY_ROLE_META, currentScreen)) {
    return (
      <div className="min-h-screen bg-[#070312] flex flex-col">
        {renderBuilderTopBar()}
        <div className="flex-1 flex flex-col justify-between">
          <EasyBuyStaffPortalScreen requestedRole={currentScreen as EasyBuyStaffRole} />
        </div>
        {builderMode && (
          <CodeExportModal isOpen={showCodeModal} onClose={() => setShowCodeModal(false)} />
        )}
      </div>
    );
  }

  // Staff Role-Based Dashboard (strictly scoped to the authenticated staff's assigned role)
  if (currentScreen === 'staff_dashboard') {
    return (
      <div className="min-h-screen bg-[#070312] flex flex-col">
        {renderBuilderTopBar()}
        <div className="flex-1 flex flex-col justify-between">
          <StaffDashboardScreen />
        </div>
        {builderMode && (
          <CodeExportModal isOpen={showCodeModal} onClose={() => setShowCodeModal(false)} />
        )}
      </div>
    );
  }

  // Admin Migration (gated to Builder Mode or verified admin role)
  if (currentScreen === 'admin_migration') {
    if (!canAccessAdmin) {
      return (
        <div className="min-h-screen bg-[#070312] flex flex-col">
          <OfflineIndicator />
          <div className="flex-1 flex flex-col justify-between">
            <StaffLoginScreen />
          </div>
        </div>
      );
    }
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col">
        {renderBuilderTopBar()}
        <div className="flex-1">
          <AdminMigrationScreen />
        </div>
        {builderMode && (
          <CodeExportModal isOpen={showCodeModal} onClose={() => setShowCodeModal(false)} />
        )}
      </div>
    );
  }

  // Admin Dashboard (gated to Builder Mode or verified admin role)
  if (currentScreen === 'admin') {
    if (!canAccessAdmin) {
      return (
        <div className="min-h-screen bg-[#070312] flex flex-col">
          <OfflineIndicator />
          <div className="flex-1 flex flex-col justify-between">
            <StaffLoginScreen />
          </div>
        </div>
      );
    }
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col">
        {renderBuilderTopBar()}
        <div className="flex-1 flex flex-col justify-between">
          <AdminDashboardScreen
            referrals={allReferrals}
            onSyncReferrals={syncGlobalReferrals}
          />
        </div>
        {builderMode && (
          <CodeExportModal isOpen={showCodeModal} onClose={() => setShowCodeModal(false)} />
        )}
      </div>
    );
  }

  // Active screen component mapping (enforces authentication & frozen account block in Public Mode)
  const renderCurrentScreen = () => {
    const isGuestAuthOrSplash = currentScreen === 'auth' || currentScreen === 'splash';
    if (
      !builderMode &&
      (currentScreen === 'frozen' || (isAuthenticated && user.isFrozen && !isGuestAuthOrSplash))
    ) {
      return <FrozenAccountScreen />;
    }

    // Block direct URL / screen navigation if Admin locked this widget (never blocks Admin, Auth, Staff, or Home)
    const governedWidgetKey = getWidgetKeyForScreen(currentScreen);
    if (governedWidgetKey && !isWidgetEnabled(governedWidgetKey)) {
      return (
        <WidgetUnavailableScreen
          widgetName={getWidgetLabel(governedWidgetKey)}
          customMessage={getWidgetMessage(governedWidgetKey)}
          isGuest={!isAuthenticated}
          onBackToHome={() => {
            if (isAuthenticated || builderMode) {
              replaceBrowserPath('/home');
              navigateTo('home');
            } else {
              replaceBrowserPath('/');
              setAuthMode('login');
              navigateTo('auth');
            }
          }}
        />
      );
    }

    // Hard guard in Public Mode: never render protected screens to unauthenticated guests
    if (!builderMode && !PUBLIC_SCREENS.has(currentScreen) && !isAuthenticated) {
      return <AuthScreen />;
    }

    switch (currentScreen) {
      case 'splash':
        return <SplashScreen />;
      case 'auth':
        return <AuthScreen />;
      case 'set_pin':
        return <SetTransactionPinScreen />;
      case 'reset_pin':
        return <ResetPinScreen />;
      case 'app_lock':
        return <AppLockScreen onUnlock={() => navigateTo('home')} />;
      case 'home':
        return <HomeScreen />;
      case 'buy_data':
        return <BuyDataScreen />;
      case 'airtime':
        return <AirtimeScreen />;
      case 'electricity':
        return <ElectricityScreen />;
      case 'water_bill':
        return <WaterBillScreen />;
      case 'exam_pin':
        return <ExamPinScreen />;
      case 'fund_wallet':
        return <FundWalletScreen />;
      case 'transfer':
        return <TransferScreen />;
      case 'swap_wallet':
        return <SwapWalletScreen />;
      case 'transactions':
        return <TransactionsScreen />;
      case 'referral':
        return (
          <ReferralScreen
            referrals={allReferrals}
            currentUser={user}
            referralsLoaded={referralsLoaded}
            onRefreshReferrals={refreshAllReferrals}
          />
        );
      case 'profile':
        return <ProfileScreen />;
      case 'support':
        return <SupportScreen />;
      case 'easybuy':
        return <EasyBuyScreen />;
      case 'merchant_register':
        return <MerchantRegisterScreen />;
      case 'merchant_dashboard':
        return <MerchantDashboardScreen />;
      case 'market':
        return <MarketScreen />;
      case 'explore_nigeria':
        return <ExploreNigeriaScreen />;
      case 'single_shop':
        return <SingleShopScreen />;
      case 'company_profile':
        return <CompanyProfileScreen />;
      case 'factory_profile':
        return <FactoryProfileScreen />;
      case 'farm_profile':
        return <FarmProfileScreen />;
      case 'escrow_info':
        return <EscrowInfoScreen />;
      case 'shop_riders':
        return <ShopRidersScreen />;
      case 'success':
        return <SuccessScreen />;
      case 'frozen':
        return <FrozenAccountScreen />;
      default:
        return isAuthenticated ? <HomeScreen /> : <AuthScreen />;
    }
  };

  const appContent =
    isAppLocked && isAuthenticated ? (
      <AppLockScreen
        onUnlock={() => {
          setIsAppLocked(false);
          setLastActiveTime(Date.now());
        }}
      />
    ) : (
      renderCurrentScreen()
    );

  // FULL WEB APP MODE (when opened directly via real link outside AI Studio iframe)
  if (!showPhoneFrame) {
    const isAuthFocusedScreen =
      currentScreen === 'auth' ||
      currentScreen === 'splash' ||
      currentScreen === 'set_pin' ||
      currentScreen === 'reset_pin' ||
      currentScreen === 'app_lock' ||
      currentScreen === 'frozen' ||
      (!builderMode && !PUBLIC_SCREENS.has(currentScreen) && !isAuthenticated);

    const isDarkSurfaceScreen =
      currentScreen === 'market' ||
      currentScreen === 'splash' ||
      currentScreen === 'app_lock';

    return (
      <div
        className={`h-[100dvh] w-full flex flex-col overflow-hidden selection:bg-[#4F2EBF]/20 selection:text-[#4F2EBF] ${
          isDarkSurfaceScreen ? 'bg-[#1a0f2e]' : 'bg-white'
        }`}
      >
        {/* AI Studio Builder Navigation Bar — completely hidden in Public Mode */}
        {renderBuilderTopBar()}

        <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden">
          <OfflineIndicator />
          <div
            className={`flex-1 min-h-0 w-full mx-auto flex flex-col overflow-hidden ${
              isAuthFocusedScreen ? 'max-w-[480px] bg-white' : 'max-w-[1200px]'
            }`}
          >
            {appContent}
          </div>
        </div>

        {builderMode && (
          <CodeExportModal isOpen={showCodeModal} onClose={() => setShowCodeModal(false)} />
        )}
      </div>
    );
  }

  // AI STUDIO PREVIEW MODE (keeps phone mockup frame intact inside AI Studio iframe)
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-purple-50/30 to-slate-200 flex flex-col selection:bg-[#4F2EBF]/20 selection:text-[#4F2EBF]">
      {/* AI Studio Builder Navigation Bar — ONLY shown in Builder Mode, completely hidden in Public Mode */}
      {renderBuilderTopBar()}

      {/* Centered Mobile Phone Frame */}
      <div className="flex-1 flex items-center justify-center p-2 sm:p-6">
        <div className="relative flex flex-col items-center justify-center my-auto w-full max-w-[410px]">
          <div className="w-full sm:w-[410px] h-[calc(100dvh-16px)] sm:h-[780px] bg-slate-900 rounded-[40px] sm:rounded-[52px] p-2.5 sm:p-3 shadow-[0_25px_60px_-15px_rgba(79,46,191,0.3),0_12px_24px_-8px_rgba(0,0,0,0.25)] border-[4px] sm:border-[5px] border-slate-800 relative flex flex-col overflow-hidden">
            {/* Phone Screen Port */}
            <div className="w-full h-full bg-white rounded-[32px] sm:rounded-[44px] overflow-hidden flex flex-col relative">
              <OfflineIndicator />
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {appContent}
              </div>
            </div>

            {/* Bottom Home Indicator Bar */}
            <div className="w-32 h-1 bg-slate-700 rounded-full mx-auto mt-2 pointer-events-none"></div>
          </div>
        </div>
      </div>

      {/* Builder-only Code Export Modal */}
      {builderMode && (
        <CodeExportModal isOpen={showCodeModal} onClose={() => setShowCodeModal(false)} />
      )}
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <MainLayout />
    </AppProvider>
  );
}
