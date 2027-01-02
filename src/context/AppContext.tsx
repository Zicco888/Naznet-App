import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import confetti from 'canvas-confetti';
import {
  ScreenId,
  User,
  UserSaleCredit,
  Transaction,
  ReferralCommission,
  ReferralWithdrawal,
  NetworkType,
  DataPlan,
  BankAccount,
  SecuritySettings,
  NotificationSettings,
} from '../types';
import { INITIAL_REFERRALS } from '../data/mockData';
import {
  pbDb as supabase,
  fetchUserCalculatedBalance,
  pbLoginWithPassword,
  pbLogout,
  pbFetchUserRecord,
  pbEnsureUniqueAccountNumber,
  pbEnsureUniqueReferralCode,
  pbEnsureTransactionsCollection,
  pbUpdateUserPin,
  pb,
  pbGetCurrentAuthRecord,
  runPbRequest,
} from '../lib/pocketbaseClient';
import {
  fetchServerInAppNotifications,
  fetchWalletBalancesAndSettings,
} from '../lib/walletTransferSwap';
import { classifyTransactionRecord } from '../utils/transactionClassification';
import {
  ReferralSettings,
  DEFAULT_REFERRAL_SETTINGS,
  fetchReferralSettings,
  subscribeToReferralSettings,
  qualifyReferralAfterSaleInSupabase,
  fetchUserReferralSummaryFromSupabase,
  isQualifyingPurchaseType,
  REFERRAL_PAID_EVENT,
  markLocalUnifiedReferralPaid,
} from '../lib/referralSettings';
import { fetchUserMerchantStatusFromSupabase } from '../lib/merchantStatus';
import { fetchUserFreezeStatusFromSupabase, isUserRowFrozen } from '../lib/accountFreeze';
import {
  fetchRawBuyerOrderRowsFromSupabase,
  fetchRawSellerOrderRowsFromSupabase,
  migrateLocalStorageOrdersToSupabase,
  safeAmount,
  safeQuantity,
  isValidUuid,
} from '../lib/ordersEscrow';
import { repairUncreditedClaimedOrdersForShop } from '../lib/shopWallet';
import {
  fetchInvoicesByNumbersFromSupabase,
  fetchInvoicesForBuyerFromSupabase,
  fetchInvoicesForShopFromSupabase,
  resolveShopPhotoFields,
  ShopInvoice,
  readTradeCompletionNotificationsForUser,
  markTradeNotificationsReadInStorage,
  StoredTradeNotification,
} from '../lib/shopInvoices';
import {
  executeServerBuyData,
  generateDataPurchaseReference,
  generateNaznetVtuTransactionId,
  BuyDataApiResult,
  executeServerBuyAirtime,
  executeServerBuyElectricity,
  executeServerBuyCable,
  executeServerBuyExamPin,
  generateVtuReference,
  VtuPurchaseApiResult,
} from '../lib/inlomax';
import { sendOTP as sendEmailJsOtp, sendRealOTP } from '../lib/emailjs';
import {
  generateCode,
  getPerUserReferrals,
  savePerUserReferrals,
  getPerUserReferralBalance,
  setPerUserReferralBalance,
  saveCodeOwner,
  findOwnerByCode,
  isSelfReferral,
  recordNewReferralRegistration,
  qualifyReferralOnFirstPurchase,
  DEFAULT_REFERRER,
} from '../utils/referralStorage';
import { saveTransaction } from '../utils/transactionStorage';
import { addProfit } from '../utils/profitStorage';
import {
  getCurrentNaznetUser,
  getCurrentV3,
  isDeletedUserEntity,
  signIn,
  updateUserBalance,
  handleCreateNewAccountV3,
  handleLoginV3,
  fundWalletV3,
  deductBalance,
  reconcileUserBalances,
  getUsersV3,
  saveUsersV3,
  setCurrentUserV3,
  NaznetUserV3,
  fetchUsersFromSupabase,
  registerUser,
  RegisterUserData,
  syncCurrentUserVirtualAccount,
} from '../utils/userStorage';
import { fetchMyVirtualAccountsSnapshot, fetchPaystackMode, isLegacyTestDva } from '../lib/virtualAccounts';
import { fetchMyEasyBuyWalletSnapshot } from '../lib/easyBuyApi';
import {
  guardScreenAccess,
  isUserAdmin,
  isUserStaffOrAdmin,
  replaceBrowserPath,
} from '../utils/authGuard';

interface AppContextType {
  currentScreen: ScreenId;
  previousScreen: ScreenId;
  navigateTo: (screen: ScreenId) => void;
  goBack: () => void;
  
  // User & Balances
  user: User;
  refreshSaleCredit: () => Promise<UserSaleCredit | null>;
  refreshAllBalancesFromServer: (opts?: { force?: boolean }) => Promise<{
    vtuBalance: number;
    easyBuyBalance: number;
    stars: number;
    starLevel: string;
  } | null>;
  isBalanceHidden: boolean;
  toggleBalanceVisibility: () => void;
  isPaystackTestMode: boolean;
  
  // Transactions
  transactions: Transaction[];
  lastTransaction: Transaction | null;
  hasMoreTransactions: boolean;
  isLoadingMoreTransactions: boolean;
  loadMoreTransactions: () => Promise<void>;
  
  // Referral System
  referrals: ReferralCommission[];
  withdrawals: ReferralWithdrawal[];
  referralSettings: ReferralSettings;
  referralSettingsLoading: boolean;
  referralSettingsError: string | null;
  refreshReferralSettings: () => Promise<ReferralSettings>;
  withdrawReferral: (amount?: number) => { success: boolean; message: string };
  simulateAddReferral: (name: string, phone?: string) => void;
  simulateQualifyReferral: (referredUserId?: string) => void;
  
  // Service Actions
  purchaseData: (
    network: NetworkType,
    plan: DataPlan,
    phone: string,
    reference?: string
  ) => Promise<BuyDataApiResult>;
  purchaseAirtime: (
    network: NetworkType,
    phone: string,
    amount: number,
    reference?: string,
    expectedPayAmount?: number
  ) => Promise<VtuPurchaseApiResult>;
  purchaseElectricity: (
    provider: string,
    meterType: 'prepaid' | 'postpaid' | 'Prepaid' | 'Postpaid',
    meterNumber: string,
    amount: number,
    options?: { phone?: string; customerName?: string; reference?: string }
  ) => Promise<VtuPurchaseApiResult>;
  purchaseCableTv: (params: {
    provider: string;
    planId: string;
    planName: string;
    smartcardNumber: string;
    amount: number;
    customerName?: string;
    phone?: string;
    reference?: string;
  }) => Promise<VtuPurchaseApiResult>;
  purchaseWaterBill: (provider: string, customerId: string, amount: number) => Promise<boolean>;
  purchaseExamPin: (
    examType: string,
    quantity: number,
    totalAmount: number,
    options?: { reference?: string; navigateOnSuccess?: boolean }
  ) => Promise<VtuPurchaseApiResult>;
  executeUnifiedTransaction: (params: {
    type: 'data' | 'airtime' | 'electricity' | 'water' | 'exam' | 'cable' | 'transfer' | 'bank_transfer' | 'fund_wallet' | string;
    amount: number;
    network?: string;
    plan?: string;
    phone?: string;
    service?: string;
    title?: string;
    details?: string;
    token?: string;
    profit?: number;
    providerCost?: number;
  }) => Promise<{ success: boolean; transaction?: Transaction; error?: string }>;
  fundWalletViaPaystack: (
    amount: number,
    methodTitle: string,
    options?: {
      title?: string;
      type?: string;
      category?: string;
      reference?: string;
      details?: string;
      service?: string;
      redirectToSuccess?: boolean;
    }
  ) => Promise<{
    success: boolean;
    alreadyCredited?: boolean;
    needsAdminAuth?: boolean;
    transaction?: Transaction;
    newBalance?: number;
    error?: string;
  }>;
  simulateWalletFunding: (
    amount: number
  ) => Promise<{
    success: boolean;
    alreadyCredited?: boolean;
    needsAdminAuth?: boolean;
    newBalance: number;
    transaction?: Transaction;
    message?: string;
  }>;
  
  // Notifications
  notifications: Array<{
    id: string;
    title: string;
    message: string;
    time: string;
    read: boolean;
    invoiceNumber?: string;
    invoiceId?: string;
  }>;
  markNotificationsAsRead: () => void;

  // View Device Frame Mode: 'mobile' | 'tablet' | 'desktop'
  previewMode: 'mobile' | 'desktop';
  setPreviewMode: (mode: 'mobile' | 'desktop') => void;
  
  // Export Modal
  isExportModalOpen: boolean;
  setIsExportModalOpen: (open: boolean) => void;

  // Supabase Auth & Live Sync
  loginWithSupabase: (
    email: string,
    password?: string
  ) => Promise<{ success: boolean; error?: string; user?: any; isFrozen?: boolean; frozenReason?: string }>;
  fetchUserTransactionsFromSupabase: (
    userId: string,
    userPhone?: string,
    options?: { limit?: number; force?: boolean }
  ) => Promise<Transaction[]>;
  recordTransactionInSupabase: (params: {
    type: string;
    amount: number;
    reference: string;
    description: string;
    userId?: string | number;
  }) => Promise<{ success: boolean; error?: string }>;
  registerUser: (userData: RegisterUserData) => Promise<{ success: boolean; user?: NaznetUserV3; error?: string; message?: string }>;
  registerWithSupabase: (params: {
    email: string;
    password?: string;
    fullName: string;
    phone: string;
    referredBy?: string;
  }) => Promise<{ success: boolean; error?: string; message?: string }>;
  resetPasswordWithSupabase: (email: string, newPassword: string) => Promise<{ success: boolean; error?: string }>;
  sendPasswordResetOtp: (email: string) => Promise<{ success: boolean; otp?: string; error?: string; emailSent?: boolean }>;
  sendOTP: (email: string) => Promise<{ success: boolean; otp?: string; error?: string; message?: string }>;
  sendRealOTP: (userEmail: string) => Promise<string>;
  verifyOtpAndResetPassword: (
    email: string,
    otp: string,
    newPassword: string
  ) => Promise<{ success: boolean; error?: string }>;
  logoutFromSupabase: () => Promise<void>;
  fetchSupabaseUserData: (userIdOrEmail?: string) => Promise<void>;
  isSupabaseConnected: boolean;
  isAuthLoading: boolean;
  authMode: 'login' | 'register';
  setAuthMode: (mode: 'login' | 'register') => void;

  // Profile, Security, Banks, & Notifications
  updateUserProfile: (data: { fullName?: string; email?: string; phoneNumber?: string; avatarUrl?: string }) => Promise<{ success: boolean; error?: string }>;
  changePassword: (oldPassword: string, newPassword: string) => Promise<{ success: boolean; error?: string }>;
  savedBankAccounts: BankAccount[];
  addBankAccount: (bank: { bankName: string; accountNumber: string; accountName: string; isDefault?: boolean }) => void;
  deleteBankAccount: (id: string) => void;
  setDefaultBankAccount: (id: string) => void;
  securitySettings: SecuritySettings;
  setTransactionPin: (
    pin: string,
    options?: { skipRemoteWrite?: boolean; savedRecord?: any }
  ) => Promise<boolean>;
  toggleBiometrics: (enabled: boolean) => void;
  notificationSettings: NotificationSettings;
  updateNotificationSettings: (settings: Partial<NotificationSettings>) => void;
}

export const EMPTY_GUEST_USER: User = {
  id: '',
  fullName: '',
  phoneNumber: '',
  email: '',
  walletBalance: 0,
  walletId: '',
  virtualAccountWema: {
    accountNumber: '',
    accountName: '',
    bankName: '',
  },
  paystack_account_number: '',
  paystack_bank_name: '',
  paystack_account_name: '',
  paystackDVA: null,
  referralCode: '',
  referralBalance: 0,
  totalReferralEarnings: 0,
  isVerified: false,
  avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=250&q=80',
  hasMadeFirstPurchase: false,
  isMerchant: false,
  isFrozen: false,
};

const resolveInitialSession = (): { hasSession: boolean; user: User; screen: ScreenId } => {
  try {
    const active = getCurrentV3();
    if (active && !isDeletedUserEntity(active) && (active.phone || active.name)) {
      const rawPsNum = String(active.paystack_account_number || '').trim();
      const rawPsBank = String(active.paystack_bank_name || '').trim();
      const rawPsName = String(active.paystack_account_name || '').trim();
      const isLegacyInit = isLegacyTestDva(rawPsNum, rawPsBank, rawPsName);
      const psNum = isLegacyInit ? '' : rawPsNum;
      const psBank = isLegacyInit ? '' : rawPsBank;
      const psName = isLegacyInit
        ? ''
        : rawPsName || (psNum ? `NAZNET - ${(active.name || (active as any).fullName || '').toUpperCase()}` : '');
      const uCode = active.referralCode || `NAZ-${(active.phone || '0000').slice(-4)}`;
      const uBal = getPerUserReferralBalance(active.phone || String(active.id));
      const storedPin = active.pin && String(active.pin).trim().length === 4 ? String(active.pin).trim() : undefined;
      return {
        hasSession: true,
        screen: 'home',
        user: {
          id: active.id && isValidUuid(String(active.id)) ? String(active.id) : (active.phone || String(active.id)),
          fullName: active.name || (active as any).fullName || '',
          phoneNumber: active.phone || '',
          email: active.email || '',
          walletBalance: typeof active.balance === 'number' ? active.balance : 0,
          walletId: active.walletId || (psNum ? `NAZ${psNum.slice(-6)}` : ''),
          paystack_account_number: psNum,
          paystack_bank_name: psBank,
          paystack_account_name: psName,
          paystackDVA: psNum
            ? {
                bankName: psBank || 'Wema Bank',
                accountNumber: psNum,
                accountName: psName,
                bankId: active.paystackDVA?.bankId ?? null,
              }
            : null,
          virtualAccountWema: {
            accountNumber: psNum,
            accountName: psName,
            bankName: psBank,
          },
          referralCode: uCode,
          referralBalance: typeof active.referral === 'number' && active.referral > 0 ? active.referral : uBal,
          totalReferralEarnings: typeof active.referral === 'number' && active.referral > 0 ? active.referral : uBal,
          isVerified: true,
          hasMadeFirstPurchase: true,
          pin: storedPin,
          transactionPin: storedPin,
          hasPin: Boolean(storedPin),
          avatarUrl: active.avatar || undefined,
          isMerchant: false,
          role: active.role ? String(active.role).toLowerCase() : 'user',
        },
      };
    }
  } catch {}
  return {
    hasSession: false,
    screen: 'auth',
    user: EMPTY_GUEST_USER,
  };
};

const INITIAL_NOTIFICATIONS = [
  {
    id: 'n-1',
    title: 'Welcome to Naznet',
    message: 'Your dedicated Paystack virtual bank account is ready for instant wallet funding.',
    time: '10 mins ago',
    read: false,
  },
  {
    id: 'n-2',
    title: 'Referral Bonus Program',
    message: 'Earn ₦50 bonus every time a friend signs up with NAZ-4461 and buys their first data plan!',
    time: '1 hour ago',
    read: false,
  },
  {
    id: 'n-3',
    title: 'MTN SME Price Dropped',
    message: '1GB SME is now only ₦330. Enjoy uninterrupted ultra-fast internet browsing.',
    time: 'Yesterday',
    read: true,
  },
];

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [initialSession] = useState(() => resolveInitialSession());
  const initialRouteState = (() => {
    try {
      const path = window.location.pathname.toLowerCase();
      const ref = new URLSearchParams(window.location.search).get('ref');
      if (path === '/register' || path === '/signup' || Boolean(ref && ref.trim())) {
        return { screen: 'auth' as ScreenId, authMode: 'register' as const };
      }
      if (path === '/login' || path === '/signin') {
        return { screen: 'auth' as ScreenId, authMode: 'login' as const };
      }
      if (
        path === '/staff-login' ||
        path.startsWith('/staff-login') ||
        path === '/admin-login' ||
        path.includes('staff-login') ||
        path.includes('admin-login')
      ) {
        // PUBLIC route — ALWAYS render StaffLoginScreen directly and preserve ?role= query string
        return { screen: 'staff_login' as ScreenId, authMode: 'login' as const };
      }
      if (
        path === '/admin/migration' ||
        path === '/admin-migration' ||
        path.includes('admin-migration')
      ) {
        if (isUserAdmin(initialSession.user)) {
          return { screen: 'admin_migration' as ScreenId, authMode: 'login' as const };
        }
        return { screen: 'staff_login' as ScreenId, authMode: 'login' as const };
      }
      if (path === '/admin' || path.startsWith('/admin/')) {
        if (isUserAdmin(initialSession.user)) {
          return { screen: 'admin' as ScreenId, authMode: 'login' as const };
        }
        // Route unauthenticated /admin directly to Staff Login (NOT Buyer Login)
        return { screen: 'staff_login' as ScreenId, authMode: 'login' as const };
      }
      if (path === '/market' || path === '/marketplace') {
        return { screen: 'market' as ScreenId, authMode: 'login' as const };
      }
      if (path === '/easybuy') {
        return { screen: 'easybuy' as ScreenId, authMode: 'login' as const };
      }
      if (path === '/explore-nigeria' || path.includes('explore-nigeria')) {
        return { screen: 'explore_nigeria' as ScreenId, authMode: 'login' as const };
      }
      if (path === '/charges' || path === '/escrow-info' || path.includes('escrow-info')) {
        return { screen: 'escrow_info' as ScreenId, authMode: 'login' as const };
      }
      if (path.startsWith('/store/')) {
        return { screen: 'single_shop' as ScreenId, authMode: 'login' as const };
      }
      if (path === '/buy-data') {
        return { screen: 'buy_data' as ScreenId, authMode: 'login' as const };
      }
      if (path === '/airtime') {
        return { screen: 'airtime' as ScreenId, authMode: 'login' as const };
      }
      if (path === '/electricity') {
        return { screen: 'electricity' as ScreenId, authMode: 'login' as const };
      }
      if (path === '/water-bill') {
        return { screen: 'water_bill' as ScreenId, authMode: 'login' as const };
      }
      if (path === '/exam-pin') {
        return { screen: 'exam_pin' as ScreenId, authMode: 'login' as const };
      }
      if (path === '/fund-wallet') {
        return { screen: 'fund_wallet' as ScreenId, authMode: 'login' as const };
      }
      if (
        !initialSession.hasSession &&
        (path === '/home' ||
          path === '/transactions' ||
          path === '/referral' ||
          path === '/profile' ||
          path.includes('/my-shop') ||
          path.includes('merchant-register'))
      ) {
        replaceBrowserPath('/login');
        return { screen: 'auth' as ScreenId, authMode: 'login' as const };
      }
    } catch {}
    return {
      screen: initialSession.screen,
      authMode: 'login' as const,
    };
  })();
  const [currentScreen, setCurrentScreen] = useState<ScreenId>(initialRouteState.screen);
  const [screenHistory, setScreenHistory] = useState<ScreenId[]>([initialRouteState.screen]);
  const [authMode, setAuthMode] = useState<'login' | 'register'>(initialRouteState.authMode);

  const [user, setUser] = useState<User>(() => initialSession.user);
  const userRef = useRef<User>(user);
  userRef.current = user;
  const isPaystackTestMode = false;

  // Monotonic version guards so slow earlier server responses NEVER overwrite newer balances or stars
  const balanceVersionRef = useRef<number>(0);
  const saleCreditVersionRef = useRef<number>(0);
  const userFetchSeqRef = useRef<number>(0);

  // Single Source of Truth for all EasyBuy calculations (`user.saleCredit`)
  const applyCanonicalSaleCredit = useCallback((nextCredit: UserSaleCredit | null | undefined) => {
    if (!nextCredit) return;
    const incomingVer = Number(nextCredit.balanceVersion || 0) || Date.now();
    if (incomingVer < saleCreditVersionRef.current) return;
    saleCreditVersionRef.current = incomingVer;
    const shouldUpdateBalanceFields = incomingVer >= balanceVersionRef.current;
    if (shouldUpdateBalanceFields) balanceVersionRef.current = incomingVer;
    setUser((prev) => {
      if (!prev.id) return prev;
      return {
        ...prev,
        saleCredit: nextCredit,
        ...(shouldUpdateBalanceFields
          ? {
              easyBuyBalance: Math.max(0, Math.round(Number(nextCredit.easyBuyBalance || 0))),
              stars: Math.max(1, Math.min(5, Math.floor(Number(nextCredit.stars || prev.stars || 1)))),
              starLevel: nextCredit.starLevel || prev.starLevel,
              balanceVersion: incomingVer,
            }
          : {}),
      };
    });
  }, []);

  const refreshSaleCredit = useCallback(async (): Promise<UserSaleCredit | null> => {
    try {
      const snap = await fetchMyEasyBuyWalletSnapshot();
      const nextCredit = snap?.saleCredit ?? null;
      if (nextCredit) {
        applyCanonicalSaleCredit(nextCredit);
      }
      return nextCredit;
    } catch {
      return null;
    }
  }, [applyCanonicalSaleCredit]);

  // Unified server refresh for VTU balance, EasyBuy balance, stars, and starLevel (bypasses caches)
  const refreshAllBalancesFromServer = useCallback(
    async (_opts?: { force?: boolean }) => {
      try {
        const [walSnap, ebSnap] = await Promise.all([
          fetchWalletBalancesAndSettings(),
          fetchMyEasyBuyWalletSnapshot(),
        ]);

        if (!walSnap.success && !ebSnap?.saleCredit) {
          return null;
        }

        const incomingVer = Math.max(
          Number(walSnap.balanceVersion || 0),
          Number(ebSnap?.balanceVersion || ebSnap?.saleCredit?.balanceVersion || 0),
          Date.now()
        );

        if (incomingVer < balanceVersionRef.current) {
          return null; // Discard stale out-of-order response
        }

        const resolvedVtu = walSnap.success
          ? Math.max(0, Math.round(Number(walSnap.vtuBalance || 0)))
          : undefined;
        const resolvedEasyBuy = ebSnap?.saleCredit
          ? Math.max(0, Math.round(Number(ebSnap.saleCredit.easyBuyBalance || 0)))
          : walSnap.success
          ? Math.max(0, Math.round(Number(walSnap.easyBuyBalance || 0)))
          : undefined;
        const resolvedStars = walSnap.success && walSnap.stars
          ? Math.max(1, Math.min(5, Math.floor(walSnap.stars)))
          : ebSnap?.saleCredit?.stars
          ? Math.max(1, Math.min(5, Math.floor(Number(ebSnap.saleCredit.stars))))
          : undefined;
        const resolvedStarLevel =
          (walSnap.success && walSnap.starLevel) ||
          ebSnap?.saleCredit?.starLevel ||
          undefined;

        balanceVersionRef.current = incomingVer;
        if (ebSnap?.saleCredit) {
          const scVer = Number(ebSnap.saleCredit.balanceVersion || incomingVer);
          if (scVer >= saleCreditVersionRef.current) {
            saleCreditVersionRef.current = scVer;
          }
        }

        const prevSnap = userRef.current;
        const snapshotResult: {
          vtuBalance: number;
          easyBuyBalance: number;
          stars: number;
          starLevel: string;
        } | null = prevSnap?.id
          ? {
              vtuBalance: resolvedVtu !== undefined ? resolvedVtu : prevSnap.walletBalance,
              easyBuyBalance:
                resolvedEasyBuy !== undefined ? resolvedEasyBuy : prevSnap.easyBuyBalance ?? 0,
              stars: resolvedStars !== undefined ? resolvedStars : prevSnap.stars ?? 1,
              starLevel: resolvedStarLevel || prevSnap.starLevel || 'BEGINNER',
            }
          : null;

        setUser((prev) => {
          if (!prev.id) return prev;
          const nextVtu = resolvedVtu !== undefined ? resolvedVtu : prev.walletBalance;
          const nextEasyBuy =
            resolvedEasyBuy !== undefined ? resolvedEasyBuy : prev.easyBuyBalance ?? 0;
          const nextStarProgress = walSnap.starProgress || prev.starProgress;
          const nextStars =
            nextStarProgress?.stars ?? (resolvedStars !== undefined ? resolvedStars : prev.stars ?? 1);
          const nextStarLevel =
            nextStarProgress?.level || resolvedStarLevel || prev.starLevel || 'BEGINNER';
          return {
            ...prev,
            walletBalance: nextVtu,
            easyBuyBalance: nextEasyBuy,
            stars: nextStars,
            starLevel: nextStarLevel,
            starProgress: nextStarProgress,
            qualifyingTxCount:
              nextStarProgress?.totalTransactions ??
              (walSnap.qualifyingTxCount !== undefined
                ? walSnap.qualifyingTxCount
                : prev.qualifyingTxCount),
            balanceVersion: incomingVer,
            ...(ebSnap?.saleCredit &&
            Number(ebSnap.saleCredit.balanceVersion || incomingVer) >= saleCreditVersionRef.current
              ? { saleCredit: ebSnap.saleCredit }
              : {}),
          };
        });

        return snapshotResult;
      } catch {
        return null;
      }
    },
    []
  );

  useEffect(() => {
    if (!user.id) return;
    refreshSaleCredit();
    const handleDirectCredit = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.saleCredit) {
        applyCanonicalSaleCredit(detail.saleCredit);
      }
    };
    const handleEasyBuyUpdated = () => {
      refreshAllBalancesFromServer({ force: true });
    };
    const handleWalletUpdated = () => {
      refreshAllBalancesFromServer({ force: true });
    };
    window.addEventListener('naznet_sale_credit_updated', handleDirectCredit);
    window.addEventListener('naznet_easybuy_updated', handleEasyBuyUpdated);
    window.addEventListener('naznet_users_updated', handleWalletUpdated);
    return () => {
      window.removeEventListener('naznet_sale_credit_updated', handleDirectCredit);
      window.removeEventListener('naznet_easybuy_updated', handleEasyBuyUpdated);
      window.removeEventListener('naznet_users_updated', handleWalletUpdated);
    };
  }, [user.id, refreshSaleCredit, applyCanonicalSaleCredit, refreshAllBalancesFromServer]);

  // Verify Paystack LIVE configuration on startup (Test Mode permanently disabled)
  useEffect(() => {
    fetchPaystackMode().catch(() => {});
  }, []);

  // Ensure default seed mapping once on mount: NAZ-4461 belongs to Jafaru Sani
  useEffect(() => {
    saveCodeOwner('NAZ-4461', DEFAULT_REFERRER);
  }, []);
  const [referralSettings, setReferralSettings] = useState<ReferralSettings>(DEFAULT_REFERRAL_SETTINGS);
  const [referralSettingsLoading, setReferralSettingsLoading] = useState<boolean>(true);
  const [referralSettingsError, setReferralSettingsError] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [lastTransaction, setLastTransaction] = useState<Transaction | null>(null);
  const [transactionsLimit, setTransactionsLimit] = useState<number>(20);
  const [hasMoreTransactions, setHasMoreTransactions] = useState<boolean>(false);
  const [isLoadingMoreTransactions, setIsLoadingMoreTransactions] = useState<boolean>(false);
  const lastTxFetchMetaRef = useRef<{ userId: string; limit: number; fetchedAt: number }>({
    userId: '',
    limit: 20,
    fetchedAt: 0,
  });
  const processedDepositRefs = useRef<Set<string>>(new Set());
  const isProcessingTxRef = useRef<boolean>(false);

  const refreshReferralSettings = useCallback(async (): Promise<ReferralSettings> => {
    setReferralSettingsLoading(true);
    const res = await fetchReferralSettings();
    setReferralSettings(res.settings);
    setReferralSettingsError(res.loadedFromSupabase ? null : res.error || null);
    setReferralSettingsLoading(false);
    return res.settings;
  }, []);

  useEffect(() => {
    refreshReferralSettings();
    const unsubscribe = subscribeToReferralSettings((updated) => {
      setReferralSettings(updated);
      setReferralSettingsError(null);
    });
    return unsubscribe;
  }, [refreshReferralSettings]);

  const fetchUserTransactionsFromSupabase = useCallback(
    async (
      userId: string,
      userPhone?: string,
      options?: { limit?: number; force?: boolean }
    ): Promise<Transaction[]> => {
      if (!userId || userId === 'guest') {
        setTransactions([]);
        setLastTransaction(null);
        setHasMoreTransactions(false);
        return [];
      }

      const pageLimit = Math.max(20, options?.limit ?? 20);
      const now = Date.now();
      const lastMeta = lastTxFetchMetaRef.current;
      // Avoid redundant Supabase downloads when switching tabs within 20s unless forced or paginating
      if (
        !options?.force &&
        lastMeta.userId === userId &&
        lastMeta.limit >= pageLimit &&
        now - lastMeta.fetchedAt < 20_000
      ) {
        return [];
      }

      try {
        let resolvedUserId = userId;
        const isUuid = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i.test(resolvedUserId);
        if (!isUuid) {
          const { data: dbUser } = await supabase
            .from('users')
            .select('id')
            .or(`phone.eq.${resolvedUserId},email.eq.${resolvedUserId.toLowerCase()}`)
            .maybeSingle();
          if (dbUser && dbUser.id) {
            resolvedUserId = dbUser.id;
          } else {
            setTransactions([]);
            setLastTransaction(null);
            setHasMoreTransactions(false);
            return [];
          }
        }

        // Fetch paginated transactions (20 at a time) + lightweight shop metadata (no CAC/owner photos)
        const [{ data: txData, error: txError }, userShopRes] = await Promise.all([
          supabase
            .from('transactions')
            .select('id, user_id, user_phone, type, service, details, amount, status, reference, created_at')
            .eq('user_id', resolvedUserId)
            .order('created_at', { ascending: false })
            .range(0, pageLimit - 1),
          supabase
            .from('shops')
            .select('id, name, logo_url')
            .eq('owner_id', resolvedUserId)
            .maybeSingle(),
        ]);

        const userShopId = userShopRes.data?.id ? String(userShopRes.data.id) : null;
        const userShopPhotos = userShopRes.data ? resolveShopPhotoFields(userShopRes.data) : null;
        const userShopMeta = userShopRes.data
          ? {
              id: userShopId,
              name: userShopRes.data.name ? String(userShopRes.data.name) : undefined,
              logoUrl: userShopPhotos?.logoUrl || null,
            }
          : null;

        const [buyerInvRes, sellerInvRes, buyerOrderData, sellerOrderData] = await Promise.all([
          fetchInvoicesForBuyerFromSupabase(resolvedUserId, userPhone, pageLimit),
          fetchInvoicesForShopFromSupabase(userShopId, resolvedUserId, pageLimit),
          fetchRawBuyerOrderRowsFromSupabase(resolvedUserId, pageLimit),
          fetchRawSellerOrderRowsFromSupabase(resolvedUserId, userShopId, pageLimit),
        ]);

        // Also check optional `shop_orders` table safely (scoped & paginated queries only)
        const extraShopOrderBuyerRows: any[] = [];
        const extraShopOrderSellerRows: any[] = [];
        try {
          if (!(window as any).__naznetShopOrdersTableMissing) {
            const [soBuyerRes, soSellerRes] = await Promise.all([
              supabase
                .from('shop_orders')
                .select('id, order_number, reference, buyer_id, seller_id, shop_id, shop_name, buyer_name, items, total_amount, amount, status, escrow_status, created_at')
                .eq('buyer_id', resolvedUserId)
                .order('created_at', { ascending: false })
                .range(0, pageLimit - 1),
              userShopId
                ? supabase
                    .from('shop_orders')
                    .select('id, order_number, reference, buyer_id, seller_id, shop_id, shop_name, buyer_name, items, total_amount, amount, status, escrow_status, created_at')
                    .or(`seller_id.eq.${resolvedUserId},shop_id.eq.${userShopId}`)
                    .order('created_at', { ascending: false })
                    .range(0, pageLimit - 1)
                : supabase
                    .from('shop_orders')
                    .select('id, order_number, reference, buyer_id, seller_id, shop_id, shop_name, buyer_name, items, total_amount, amount, status, escrow_status, created_at')
                    .eq('seller_id', resolvedUserId)
                    .order('created_at', { ascending: false })
                    .range(0, pageLimit - 1),
            ]);
            if (
              (soBuyerRes.error &&
                (soBuyerRes.error.code === '42P01' || soBuyerRes.error.code === 'PGRST205')) ||
              (soSellerRes.error &&
                (soSellerRes.error.code === '42P01' || soSellerRes.error.code === 'PGRST205'))
            ) {
              (window as any).__naznetShopOrdersTableMissing = true;
            } else {
              if (Array.isArray(soBuyerRes.data)) extraShopOrderBuyerRows.push(...soBuyerRes.data);
              if (Array.isArray(soSellerRes.data)) extraShopOrderSellerRows.push(...soSellerRes.data);
            }
          }
        } catch {
          // ignore if shop_orders does not exist
        }

        const dedupeRawOrders = (rows: any[]) => {
          const seen = new Set<string>();
          return rows.filter((r) => {
            const k = String(r?.id || '');
            if (!k || seen.has(k)) return false;
            seen.add(k);
            return true;
          });
        };

        const allBuyerOrders = dedupeRawOrders([...buyerOrderData, ...extraShopOrderBuyerRows]);
        const allSellerOrders = dedupeRawOrders([...sellerOrderData, ...extraShopOrderSellerRows]);

        if (txError) {
          console.log('Error fetching user transactions from Supabase:', txError);
        }

        const invByNumber = new Map<string, ShopInvoice>();
        const shopLogoById = new Map<string, string>();
        if (userShopMeta?.id && userShopMeta.logoUrl) {
          shopLogoById.set(userShopMeta.id, userShopMeta.logoUrl);
        }
        [...sellerInvRes.invoices, ...buyerInvRes.invoices].forEach((inv) => {
          if (inv?.invoice_number && !invByNumber.has(inv.invoice_number)) {
            invByNumber.set(inv.invoice_number, inv);
          }
          if (inv?.shop_id && inv?.shop_logo_url) {
            shopLogoById.set(String(inv.shop_id), inv.shop_logo_url);
          }
        });

        // Batch fetch logos for any shop_ids referenced by orders that aren't already cached
        const missingShopIds = Array.from(
          new Set(
            [...allBuyerOrders, ...allSellerOrders]
              .map((o) => (o?.shop_id ? String(o.shop_id) : ''))
              .filter((sid) => sid && isValidUuid(sid) && !shopLogoById.has(sid))
          )
        );
        if (missingShopIds.length > 0) {
          try {
            const { data: shopsMeta } = await supabase
              .from('shops')
              .select('id, logo_url, shop_logo, logo')
              .in('id', missingShopIds);
            if (Array.isArray(shopsMeta)) {
              shopsMeta.forEach((s: any) => {
                const photos = resolveShopPhotoFields(s);
                if (s?.id && photos.logoUrl) {
                  shopLogoById.set(String(s.id), photos.logoUrl);
                }
              });
            }
          } catch {
            // ignore
          }
        }

        // Also fetch ANY INV-... referenced by transactions directly from public.invoices so badge ALWAYS reads live invoices.escrow_status
        const missingInvNums: string[] = [];
        if (Array.isArray(txData)) {
          txData.forEach((t: any) => {
            const refClean = String(t.reference || '').replace(/-SELLER$/i, '').trim();
            const mRef = refClean.match(/INV-[A-Z0-9-]+/i)?.[0];
            const mDet = String(t.details || '').match(/INV-[A-Z0-9-]+/i)?.[0];
            const candidate = mRef || mDet || (/^INV-/i.test(refClean) ? refClean : '');
            if (candidate && !invByNumber.has(candidate)) {
              missingInvNums.push(candidate);
            }
          });
        }
        if (missingInvNums.length > 0) {
          const directInvs = await fetchInvoicesByNumbersFromSupabase(missingInvNums);
          directInvs.forEach((inv) => {
            if (inv?.invoice_number) {
              invByNumber.set(inv.invoice_number, inv);
            }
          });
        }

        const seenInvoiceTxKeys = new Set<string>();
        const representedInvoiceNumbers = new Set<string>();
        const representedOrderIds = new Set<string>();
        const representedOrderRefs = new Set<string>();
        const seenBuyerRefundRefs = new Set<string>();
        const seenSellerRefundRefs = new Set<string>();
        const normalizeRefundMatchKey = (val: unknown): string =>
          String(val || '')
            .trim()
            .toUpperCase()
            .replace(/^REFUND-(SELLER-)?/, '')
            .replace(/^CANCEL-SELLER-/, '')
            .replace(/^INV-/, '');

        const seenOrderRoleKeys = new Set<string>();
        const orderTxs: Transaction[] = [];

        const mapOrderRowToTx = (order: any, role: 'buyer' | 'seller') => {
          const ordInvNum =
            order.invoice_number ||
            order.order_number ||
            (Array.isArray(order.items) ? order.items[0]?.invoice_number : null);
          const ordRef =
            order.order_number ||
            (Array.isArray(order.items) ? order.items[0]?.reference : null) ||
            `ORD-${String(order.id).slice(0, 8).toUpperCase()}`;

          // Skip orders generated by Create Invoice flow if represented as genuine INV-20xx invoice
          if (ordInvNum && /^INV-20\d{2}-/i.test(String(ordInvNum)) && representedInvoiceNumbers.has(String(ordInvNum))) {
            return;
          }

          const orderIdStr = String(order.id || '');
          const roleKey = `${role}:${orderIdStr}`;
          if (!orderIdStr || seenOrderRoleKeys.has(roleKey)) return;
          seenOrderRoleKeys.add(roleKey);

          let itemList = '';
          let serviceName =
            order.store_name ||
            (Array.isArray(order.items) ? order.items[0]?.shop_name : '') ||
            (role === 'seller' ? userShopMeta?.name : '') ||
            'Naznet Market';
          let txCat = 'market';
          let txType = 'shop_order';

          if (Array.isArray(order.items) && order.items.length > 0) {
            const first = order.items[0];
            if (first && first.type && !['market', 'shop_order', 'sale'].includes(String(first.type).toLowerCase())) {
              txType = String(first.type);
              txCat = String(first.type);
              serviceName = first.service || serviceName;
              itemList = first.description || first.details || `${first.network || ''} ${first.plan || first.type}`;
            } else {
              itemList = order.items
                .map((it: any) => `${safeQuantity(it?.quantity ?? it?.qty ?? order.quantity, 1)}x ${it?.name || it?.product_name || it?.title || 'Item'}`)
                .join(', ');
            }
          } else if (typeof order.items === 'string') {
            itemList = order.items;
          } else {
            itemList = order.product_name || 'Shop Order';
          }

          const isMarketOrder = txCat === 'market' || txType === 'shop_order';
          if (isMarketOrder) {
            representedOrderIds.add(orderIdStr);
            if (ordRef) representedOrderRefs.add(String(ordRef).toUpperCase());
            if (ordInvNum) representedOrderRefs.add(String(ordInvNum).toUpperCase());
          }

          const linkedInv =
            (ordInvNum && invByNumber.get(String(ordInvNum))) ||
            (ordRef && invByNumber.get(`INV-${ordRef}`)) ||
            undefined;

          const firstMeta = Array.isArray(order.items) && order.items.length > 0 ? order.items[0] : {};
          const buyerName =
            order.customer_name ||
            order.buyer_name ||
            firstMeta?.buyer_name ||
            linkedInv?.buyer_name ||
            'Customer';

          const rawStatus = String(order.status || '').toLowerCase();
          const isReleased =
            order.escrow_claimed === true ||
            rawStatus === 'delivered' ||
            rawStatus === 'claimed' ||
            rawStatus === 'completed' ||
            rawStatus === 'released' ||
            linkedInv?.escrow_claimed === true ||
            linkedInv?.escrow_status === 'released' ||
            String(linkedInv?.status || '').toLowerCase() === 'completed';

          const isCancelledOrd =
            rawStatus === 'cancelled' ||
            rawStatus === 'canceled' ||
            rawStatus.startsWith('cancelled') ||
            rawStatus === 'refunded' ||
            String(order.escrow_status || '').toLowerCase() === 'refunded';

          const displayStatus = isReleased
            ? 'Successful'
            : isCancelledOrd
            ? 'Cancelled'
            : role === 'seller'
            ? 'Pending Escrow'
            : 'Escrow Held';

          const shortOrdId = orderIdStr.slice(0, 8);
          const orderDate = order.created_at
            ? new Date(order.created_at).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' })
            : new Date().toLocaleString();

          const resolvedShopId = order.shop_id ? String(order.shop_id) : role === 'seller' ? userShopId : null;
          const resolvedLogo =
            (resolvedShopId ? shopLogoById.get(resolvedShopId) : null) ||
            linkedInv?.shop_logo_url ||
            (role === 'seller' ? userShopMeta?.logoUrl : null) ||
            null;

          orderTxs.push({
            id: role === 'seller' ? `ord-seller-${orderIdStr}` : orderIdStr,
            userId: role === 'seller' ? resolvedUserId : order.buyer_id || order.user_id || order.customer_id,
            category: isMarketOrder ? 'market' : txCat,
            type: isMarketOrder ? 'shop_order' : txType,
            title: isMarketOrder
              ? role === 'seller'
                ? `Shop Order #${shortOrdId} - ${buyerName}`
                : `Order #${shortOrdId} - ${serviceName}`
              : serviceName,
            service: serviceName,
            details: itemList,
            amount: safeAmount(order.total_amount ?? order.escrow_amount ?? order.total, 0),
            status: displayStatus,
            reference: role === 'seller' ? `${ordRef}-SELLER` : String(ordRef),
            date: orderDate,
            timestamp: order.created_at ? new Date(order.created_at).getTime() : Date.now(),
            phone: userPhone,
            orderId: orderIdStr,
            orderNumber: String(ordRef),
            orderRole: role,
            shopId: resolvedShopId,
            shopName: serviceName,
            shopLogoUrl: resolvedLogo,
            buyerName,
            itemsSummary: itemList,
            isCredit: isMarketOrder ? role === 'seller' : undefined,
          });
        };

        const vtuTxs: Transaction[] = (txData && Array.isArray(txData))
          ? txData
              .map((t: any): Transaction | null => {
                const rawDate = t.created_at ? new Date(t.created_at) : new Date();
                const rawType = String(t.type || 'data');
                const lowerType = rawType.trim().toLowerCase();
                const upperType = rawType.trim().toUpperCase();
                const svcLower = String(t.service || '').trim().toLowerCase();
                const detLower = String(t.details || '').trim().toLowerCase();
                const refStr = String(t.reference || '').trim();
                // Hide internal pending-referral tracking rows from user's wallet transaction list
                if (upperType === 'REFERRAL_SIGNUP' || refStr.startsWith('REFSIGNUP-')) {
                  return null;
                }

                // 1. Handle Buyer & Seller Escrow Refund transactions FIRST so they are NEVER hijacked by isInvoiceTx / isLegacyShopOrderTx
                const refUpper = refStr.toUpperCase();
                const isSellerEscrowRefundTx =
                  lowerType === 'seller_escrow_refund' ||
                  refUpper.startsWith('REFUND-SELLER-') ||
                  refUpper.startsWith('CANCEL-SELLER-') ||
                  lowerType === 'order cancelled by you' ||
                  lowerType === 'order_cancelled';
                const isBuyerEscrowRefundTx =
                  !isSellerEscrowRefundTx &&
                  (lowerType === 'escrow_refund' ||
                    lowerType.includes('escrow refund') ||
                    refUpper.startsWith('REFUND-') ||
                    svcLower.startsWith('escrow refund'));

                if (isBuyerEscrowRefundTx || isSellerEscrowRefundTx) {
                  const candidateOrderPool = isSellerEscrowRefundTx ? allSellerOrders : allBuyerOrders;
                  const refToken = normalizeRefundMatchKey(refStr);
                  const detailsRefToken = normalizeRefundMatchKey(
                    String(t.details || '').match(/(INV-[A-Z0-9-]+|ORD-[A-Z0-9-]+|NZ-[A-Z0-9-]+)/i)?.[0] || ''
                  );
                  const matchedOrder = candidateOrderPool.find((o: any) => {
                    if (t.order_id && String(o.id) === String(t.order_id)) return true;
                    const oTokens = [
                      normalizeRefundMatchKey(o.id),
                      normalizeRefundMatchKey(`ORD-${String(o.id || '').slice(0, 8)}`),
                      normalizeRefundMatchKey(o.order_number),
                      normalizeRefundMatchKey(o.invoice_number),
                      normalizeRefundMatchKey(Array.isArray(o.items) ? o.items[0]?.reference : ''),
                    ].filter(Boolean);
                    return (
                      (refToken && oTokens.includes(refToken)) ||
                      (detailsRefToken && oTokens.includes(detailsRefToken))
                    );
                  });

                  const extractedInvNum =
                    matchedOrder?.invoice_number ||
                    String(refStr).match(/INV-[A-Z0-9-]+/i)?.[0] ||
                    String(t.details || '').match(/INV-[A-Z0-9-]+/i)?.[0] ||
                    '';
                  const matchedInv =
                    (extractedInvNum && invByNumber.get(extractedInvNum)) ||
                    (refToken && invByNumber.get(refToken)) ||
                    (refToken && invByNumber.get(`INV-${refToken}`)) ||
                    undefined;

                  const dedupeTokens = [
                    refToken,
                    detailsRefToken,
                    normalizeRefundMatchKey(t.idempotency_key),
                    normalizeRefundMatchKey(t.order_id),
                    normalizeRefundMatchKey(matchedOrder?.id),
                    normalizeRefundMatchKey(matchedOrder?.id ? `ORD-${String(matchedOrder.id).slice(0, 8)}` : ''),
                    normalizeRefundMatchKey(matchedOrder?.order_number),
                    normalizeRefundMatchKey(matchedOrder?.invoice_number),
                    normalizeRefundMatchKey(matchedInv?.invoice_number),
                    normalizeRefundMatchKey(matchedInv?.id),
                  ].filter(Boolean);

                  // HIDE erroneous negative / cancelled buyer refund duplicates (e.g. "-₦647,050 Cancelled")
                  const rawNumAmt = Number(t.amount || 0);
                  const rawStLower = String(t.status || '').trim().toLowerCase();
                  if (isBuyerEscrowRefundTx && (rawNumAmt <= 0 || rawStLower === 'cancelled' || rawStLower === 'canceled')) {
                    return null;
                  }

                  // If this user is the BUYER of the matched order, hide any legacy seller_escrow_refund duplicate on the same wallet
                  if (isSellerEscrowRefundTx) {
                    const ordBuyerId = matchedOrder
                      ? String(matchedOrder.buyer_id || matchedOrder.user_id || matchedOrder.customer_id || '')
                      : '';
                    if (
                      (ordBuyerId && ordBuyerId === resolvedUserId) ||
                      dedupeTokens.some((k) => seenBuyerRefundRefs.has(k))
                    ) {
                      return null;
                    }
                  }

                  const targetSeenSet = isSellerEscrowRefundTx ? seenSellerRefundRefs : seenBuyerRefundRefs;
                  if (dedupeTokens.length > 0 && dedupeTokens.some((k) => targetSeenSet.has(k))) {
                    // Strictly deduplicate: NEVER render a second refund entry for the same order!
                    return null;
                  }
                  dedupeTokens.forEach((k) => targetSeenSet.add(k));

                  const refundAmt =
                    Math.abs(rawNumAmt) ||
                    safeAmount(
                      matchedOrder?.total_amount ??
                        matchedOrder?.escrow_amount ??
                        matchedOrder?.total ??
                        matchedInv?.grand_total,
                      0
                    );
                  const displayShop =
                    String(
                      t.shop_name ||
                        matchedOrder?.store_name ||
                        (Array.isArray(matchedOrder?.items) ? matchedOrder.items[0]?.shop_name : '') ||
                        matchedInv?.shop_name ||
                        'Naznet Market'
                    ).trim();
                  const displayOrderCode =
                    matchedOrder?.order_number ||
                    matchedInv?.invoice_number ||
                    (matchedOrder?.id
                      ? `ORD-${String(matchedOrder.id).slice(0, 8).toUpperCase()}`
                      : refStr.replace(/^REFUND-(SELLER-)?/i, '').replace(/^CANCEL-SELLER-/i, '') || 'ORDER');
                  const resolvedTitle =
                    t.title ||
                    (svcLower.startsWith('escrow refund')
                      ? String(t.service)
                      : lowerType.includes('escrow refund')
                      ? String(t.type)
                      : 'Escrow Refund - Seller Cancelled');
                  const formattedAmt = `₦${refundAmt.toLocaleString('en-NG')}`;
                  const resolvedShopId = matchedOrder?.shop_id
                    ? String(matchedOrder.shop_id)
                    : matchedInv?.shop_id || null;

                  if (isBuyerEscrowRefundTx) {
                    return {
                      id: t.id || refStr,
                      userId: t.user_id,
                      category: 'deposit',
                      type: 'escrow_refund',
                      title: resolvedTitle,
                      service: resolvedTitle,
                      details:
                        t.details && /from\s+/i.test(String(t.details))
                          ? String(t.details)
                          : `Refunded ${formattedAmt} from ${displayShop} - Order ${displayOrderCode}`,
                      description:
                        t.description ||
                        `Refunded ${formattedAmt} to Buyer Wallet - Order ${displayOrderCode} Cancelled`,
                      amount: refundAmt,
                      status: 'Successful',
                      reference: refStr,
                      date: rawDate.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }),
                      timestamp: rawDate.getTime(),
                      phone: t.user_phone || userPhone,
                      orderId: matchedOrder?.id
                        ? String(matchedOrder.id)
                        : t.order_id
                        ? String(t.order_id)
                        : undefined,
                      orderNumber: String(displayOrderCode),
                      invoiceId: matchedInv?.id,
                      invoiceNumber: matchedInv?.invoice_number || matchedOrder?.invoice_number || undefined,
                      orderRole: 'buyer',
                      invoiceRole: 'buyer',
                      shopId: resolvedShopId,
                      shopName: displayShop,
                      buyerName:
                        matchedOrder?.customer_name ||
                        matchedInv?.buyer_name ||
                        (Array.isArray(matchedOrder?.items) ? matchedOrder.items[0]?.buyer_name : undefined),
                      shopLogoUrl:
                        (resolvedShopId ? shopLogoById.get(resolvedShopId) : null) ||
                        matchedInv?.shop_logo_url ||
                        null,
                      isCredit: true,
                    };
                  }

                  // Seller informational record ONLY: ₦0, never shows as -₦647,050 affecting Seller Balance
                  return {
                    id: t.id || refStr,
                    userId: t.user_id,
                    category: 'market',
                    type: 'seller_escrow_refund',
                    title: 'Order Cancelled - Escrow Released - No funds received',
                    service: 'Order Cancelled - Escrow Released - No funds received',
                    details: `Order ${displayOrderCode} cancelled • Escrow returned to Buyer (No seller funds affected)`,
                    amount: 0,
                    status: 'Cancelled',
                    reference: refStr,
                    date: rawDate.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }),
                    timestamp: rawDate.getTime(),
                    phone: t.user_phone || userPhone,
                    orderId: matchedOrder?.id
                      ? String(matchedOrder.id)
                      : t.order_id
                      ? String(t.order_id)
                      : undefined,
                    orderNumber: String(displayOrderCode),
                    invoiceId: matchedInv?.id,
                    invoiceNumber: matchedInv?.invoice_number || matchedOrder?.invoice_number || undefined,
                    orderRole: 'seller',
                    invoiceRole: 'seller',
                    shopId: resolvedShopId,
                    shopName: displayShop,
                    buyerName:
                      matchedOrder?.customer_name ||
                      matchedInv?.buyer_name ||
                      (Array.isArray(matchedOrder?.items) ? matchedOrder.items[0]?.buyer_name : undefined),
                    shopLogoUrl:
                      (resolvedShopId ? shopLogoById.get(resolvedShopId) : null) ||
                      matchedInv?.shop_logo_url ||
                      null,
                    isCredit: false,
                  };
                }

                const isSellerInvoiceTx =
                  lowerType === 'invoice_sale' || refStr.endsWith('-SELLER');
                const rawRefClean = refStr.replace(/-SELLER$/i, '');
                const extractedInvFromRef = rawRefClean.match(/INV-[A-Z0-9-]+/i)?.[0] || '';
                const extractedInvFromDetails =
                  String(t.details || '').match(/INV-[A-Z0-9-]+/i)?.[0] || '';
                const baseInvoiceNum =
                  (invByNumber.has(rawRefClean) ? rawRefClean : '') ||
                  extractedInvFromRef ||
                  extractedInvFromDetails ||
                  rawRefClean;
                const matchedInvoice = baseInvoiceNum ? invByNumber.get(baseInvoiceNum) : undefined;
                const isShopOrderLinkedInv = /^INV-ORD-/i.test(baseInvoiceNum);
                const isInvoiceTx =
                  !isShopOrderLinkedInv &&
                  (Boolean(matchedInvoice) ||
                    svcLower.includes('invoice escrow') ||
                    svcLower.includes('shop invoice') ||
                    lowerType === 'invoice_sale' ||
                    lowerType === 'invoice_escrow_hold' ||
                    /^INV-20\d{2}-/i.test(baseInvoiceNum));

                if (isInvoiceTx) {
                  const role: 'buyer' | 'seller' = isSellerInvoiceTx ? 'seller' : 'buyer';
                  const invNum = matchedInvoice?.invoice_number || baseInvoiceNum || refStr;
                  seenInvoiceTxKeys.add(`${role}:${invNum}`);
                  if (invNum) representedInvoiceNumbers.add(invNum);

                  const itemCount = matchedInvoice?.items?.length || 1;
                  const itemCountLabel = `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`;
                  const shopName = matchedInvoice?.shop_name || 'Verified Shop';
                  const invStLower = String(matchedInvoice?.status || '').toLowerCase();
                  const invEscLower = String(matchedInvoice?.escrow_status || '').toLowerCase();
                  const linkedCancelledOrder = [...allBuyerOrders, ...allSellerOrders].find((o: any) => {
                    const oInv = String(o.invoice_number || '').trim().toUpperCase();
                    const oNum = String(o.order_number || '').trim().toUpperCase();
                    const targetU = String(invNum || '').trim().toUpperCase();
                    const strippedTarget = targetU.replace(/^INV-/i, '');
                    const matchesRef =
                      (oInv && (oInv === targetU || oInv === `INV-${strippedTarget}`)) ||
                      (oNum && (oNum === targetU || oNum === strippedTarget));
                    if (!matchesRef) return false;
                    const ost = String(o.status || '').toLowerCase();
                    return (
                      ost === 'cancelled' ||
                      ost === 'canceled' ||
                      ost.startsWith('cancelled') ||
                      ost === 'refunded' ||
                      String(o.escrow_status || '').toLowerCase() === 'refunded'
                    );
                  });
                  const isCancelledInvTx =
                    Boolean(linkedCancelledOrder) ||
                    invStLower === 'cancelled' ||
                    invStLower === 'canceled' ||
                    invStLower.startsWith('cancelled') ||
                    invStLower === 'refunded' ||
                    invEscLower === 'refunded' ||
                    invEscLower === 'cancelled' ||
                    String(t.status || '').toLowerCase().includes('cancel');
                  const isReleased =
                    !isCancelledInvTx &&
                    (matchedInvoice
                      ? matchedInvoice.escrow_claimed === true ||
                        invEscLower === 'released' ||
                        invStLower === 'completed' ||
                        invStLower === 'paid'
                      : t.status === 'completed' || t.status === 'success');

                  const displayStatus = isCancelledInvTx
                    ? 'Cancelled'
                    : isReleased
                    ? 'Successful'
                    : role === 'seller'
                    ? 'Pending Escrow'
                    : 'Escrow Held';

                  return {
                    id: t.id || refStr,
                    userId: t.user_id,
                    category: 'invoices',
                    type: role === 'seller' ? 'invoice_sale' : 'invoice',
                    title:
                      role === 'seller'
                        ? `Invoice ${invNum} - ${matchedInvoice?.buyer_name || 'Customer'} (${itemCountLabel})`
                        : `${shopName} - Invoice ${invNum} (${itemCountLabel})`,
                    service:
                      role === 'seller'
                        ? `${shopName} (Invoice Sale)`
                        : `${shopName} (Invoice Escrow)`,
                    details: t.details || `Invoice ${invNum}`,
                    amount: Math.abs(Number(t.amount) || 0),
                    status: displayStatus,
                    reference: refStr,
                    date: rawDate.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }),
                    timestamp: rawDate.getTime(),
                    phone: t.user_phone || userPhone,
                    invoiceId: matchedInvoice?.id,
                    invoiceNumber: invNum,
                    invoiceRole: role,
                    shopLogoUrl: matchedInvoice?.shop_logo_url || null,
                    isCredit: role === 'seller',
                  };
                }

                // Detect explicit VTU, Transfer, Swap, and EasyBuy transactions FIRST so NZ-VTU-*, NZ-TRF-*, NZ-SWP-*, EB-* are NEVER hijacked as Shop Orders!
                const lowerCat = String(t.category || '').trim().toLowerCase();
                const rawReceiptType = String(
                  t.receipt_type || t.metadata?.receipt_type || ''
                )
                  .trim()
                  .toLowerCase();
                const txMetaObj = t.metadata && typeof t.metadata === 'object' ? t.metadata : undefined;
                const isTransferOrSwapOrEasyBuy =
                  /^NZ-(TRF|SWP)-/i.test(rawRefClean) ||
                  /^TRF-/i.test(rawRefClean) ||
                  /^EB-(AUTO|DOWN|PAY|CR)-/i.test(rawRefClean) ||
                  ['transfer_in', 'transfer_out', 'wallet_swap', 'wallet_swap_in', 'wallet_swap_out', 'easybuy_payment', 'easybuy_installment_payment', 'easybuy_partial_payment', 'easybuy_down_payment', 'easybuy_admin_credit', 'naznet p2p', 'p2p_transfer'].includes(lowerType) ||
                  ['transfer', 'swap', 'wallet_swap', 'easybuy'].includes(lowerCat) ||
                  svcLower.includes('wallet swap') ||
                  svcLower.includes('transfer in') ||
                  svcLower.includes('transfer out');

                if (isTransferOrSwapOrEasyBuy) {
                  const cls = classifyTransactionRecord({
                    type: rawType,
                    direction: t.direction,
                    category: t.category,
                    service: t.service,
                    title: t.title,
                    details: t.details || t.description,
                    reference: t.reference || refStr,
                    metadata: txMetaObj,
                  });
                  const rawSt = String(t.status || '').trim().toLowerCase();
                  const normalizedStatus =
                    rawSt === 'success' || rawSt === 'completed' || rawSt === 'successful'
                      ? 'Successful'
                      : rawSt === 'failed'
                      ? 'Failed'
                      : rawSt === 'rolled_back' || rawSt === 'reversed'
                      ? 'Reversed'
                      : rawSt === 'pending' || rawSt === 'processing'
                      ? 'Pending'
                      : t.status || 'Successful';
                  return {
                    id: t.id || refStr,
                    userId: t.user_id,
                    category: cls.category,
                    type: cls.kind,
                    direction: cls.direction,
                    label: cls.label,
                    title: cls.title,
                    service: cls.label,
                    details: cls.subtitle || t.details || t.reference,
                    amount: Math.abs(Number(t.amount) || 0),
                    status: normalizedStatus,
                    reference: t.reference || refStr,
                    date: rawDate.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }),
                    timestamp: rawDate.getTime(),
                    phone: t.phone || t.user_phone || userPhone,
                    sender: cls.senderName || txMetaObj?.sender_name || undefined,
                    recipient: cls.receiverName || txMetaObj?.receiver_name || undefined,
                    previousBalance:
                      txMetaObj?.previous_balance != null
                        ? Number(txMetaObj.previous_balance)
                        : txMetaObj?.wallet_balance_before != null
                        ? Number(txMetaObj.wallet_balance_before)
                        : undefined,
                    newBalance:
                      txMetaObj?.new_balance != null
                        ? Number(txMetaObj.new_balance)
                        : txMetaObj?.wallet_balance_after != null
                        ? Number(txMetaObj.wallet_balance_after)
                        : undefined,
                    metadata: txMetaObj,
                    isCredit: cls.isCredit,
                  };
                }

                const isExplicitVtuTx =
                  rawReceiptType === 'vtu' ||
                  /^NZ-VTU-/i.test(rawRefClean) ||
                  ['data', 'airtime', 'cable', 'electricity', 'nepa', 'exam', 'exam_pin', 'water'].includes(lowerCat) ||
                  ['data', 'airtime', 'cable', 'electricity', 'nepa', 'exam', 'exam_pin', 'water'].includes(lowerType);

                // Detect Shop Order / Escrow Held rows in transactions table
                const isNonMarketNzRef = /^NZ-(VTU|TRF|SWP|WD|TEST|DBG|TX)-/i.test(rawRefClean);
                const isLegacyShopOrderTx =
                  !isExplicitVtuTx &&
                  (lowerType === 'shop_order' ||
                    lowerType === 'escrow held' ||
                    lowerType === 'escrow_held' ||
                    detLower.startsWith('shop order') ||
                    detLower.startsWith('escrow held') ||
                    /^ORD-/i.test(rawRefClean) ||
                    (/^NZ-/i.test(rawRefClean) && !isNonMarketNzRef) ||
                    isShopOrderLinkedInv);

                if (isLegacyShopOrderTx) {
                  // Match against real buyer `orders` table rows so we don't duplicate and we read live escrow status
                  const txAmt = Math.abs(Number(t.amount) || 0);
                  const txTs = rawDate.getTime();
                  const matchingOrder = allBuyerOrders.find((o: any) => {
                    const oRef =
                      o.order_number ||
                      (Array.isArray(o.items) ? o.items[0]?.reference : null) ||
                      '';
                    if (oRef && rawRefClean && String(oRef).toUpperCase() === rawRefClean.toUpperCase()) {
                      return true;
                    }
                    const oAmt = safeAmount(o.total_amount ?? o.escrow_amount ?? o.total, 0);
                    const oTs = o.created_at ? new Date(o.created_at).getTime() : 0;
                    const oShopName = String(o.store_name || '').trim().toLowerCase();
                    return (
                      Math.abs(oAmt - txAmt) < 1 &&
                      oShopName &&
                      svcLower === oShopName &&
                      Math.abs(oTs - txTs) < 5 * 60 * 1000
                    );
                  });

                  if (matchingOrder) {
                    // Represented canonically by `orderTxs` below (with live status & full items)
                    return null;
                  }

                  const txStatusLower = String(t.status || '').toLowerCase();
                  const txIsCancelled =
                    txStatusLower.includes('cancel') || txStatusLower.includes('refund');
                  const role: 'buyer' | 'seller' = isSellerInvoiceTx ? 'seller' : 'buyer';
                  return {
                    id: t.id || refStr,
                    userId: t.user_id,
                    category: 'market',
                    type: 'SHOP_ORDER',
                    direction: role === 'seller' ? 'CREDIT' : 'DEBIT',
                    label: 'Shop Order',
                    title: `${t.service || 'Shop Order'}`,
                    service: 'Shop Order',
                    details: t.details || `Shop Order ${rawRefClean}`,
                    amount: txAmt,
                    status: txIsCancelled
                      ? 'Cancelled'
                      : t.status === 'success' || t.status === 'completed'
                      ? 'Successful'
                      : t.status === 'pending_escrow' || lowerType === 'escrow held' || lowerType === 'escrow_held'
                      ? 'Escrow Held'
                      : (t.status || 'Escrow Held'),
                    reference: refStr,
                    date: rawDate.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }),
                    timestamp: txTs,
                    phone: t.user_phone || userPhone,
                    orderId: String(t.id || rawRefClean),
                    orderNumber: rawRefClean,
                    orderRole: role,
                    shopName: t.service || undefined,
                    receiptType: 'market',
                    isCredit: role === 'seller',
                  };
                }

                const isShopWithdraw = upperType === 'SHOP_WITHDRAW';
                const isShopCredit = upperType === 'SHOP_WITHDRAW_CREDIT';
                const isBankTransfer =
                  lowerType === 'bank transfer' ||
                  lowerType === 'bank_transfer' ||
                  svcLower.includes('bank transfer');
                const isWithdrawal = lowerType === 'withdrawal' || lowerCat === 'withdrawal';
                const isP2P =
                  lowerType === 'naznet p2p' ||
                  lowerType === 'p2p_transfer' ||
                  lowerType === 'transfer' ||
                  svcLower.includes('naznet account transfer') ||
                  svcLower.includes('naznet transfer received');
                const isReferralBonus = upperType === 'REFERRAL_BONUS';
                const isEscrowRefund =
                  lowerType.includes('refund') ||
                  lowerType === 'credit' ||
                  svcLower.includes('escrow refund');
                const isDepositTx =
                  lowerType === 'deposit' ||
                  lowerType === 'wallet_funding' ||
                  lowerCat === 'deposit';
                const isSellerCancelLog =
                  lowerType === 'order cancelled by you' ||
                  lowerType === 'order_cancelled';

                const inferredVtuType =
                  lowerType === 'sale' || lowerType === 'purchase' || isExplicitVtuTx
                    ? ['airtime', 'data', 'cable', 'electricity', 'exam', 'water'].includes(lowerCat)
                      ? lowerCat
                      : lowerCat === 'exam_pin'
                      ? 'exam'
                      : svcLower.includes('airtime')
                      ? 'airtime'
                      : svcLower.includes('electric') || svcLower.includes('nepa') || svcLower.includes('disco')
                      ? 'electricity'
                      : svcLower.includes('dstv') ||
                        svcLower.includes('gotv') ||
                        svcLower.includes('startimes') ||
                        svcLower.includes('cable')
                      ? 'cable'
                      : svcLower.includes('exam') || svcLower.includes('waec') || svcLower.includes('neco')
                      ? 'exam'
                      : svcLower.includes('water')
                      ? 'water'
                      : svcLower.includes('data')
                      ? 'data'
                      : rawType
                    : rawType;

                const mappedCategory =
                  isShopCredit || isEscrowRefund || isDepositTx
                    ? 'deposit'
                    : isSellerCancelLog
                    ? 'market'
                    : isWithdrawal
                    ? 'withdrawal'
                    : isBankTransfer
                    ? 'bank_transfer'
                    : isP2P || isShopWithdraw
                    ? 'transfer'
                    : isReferralBonus
                    ? 'referral_bonus'
                    : inferredVtuType;

                const rawSt = String(t.status || '').trim().toLowerCase();
                const normalizedStatus = isSellerCancelLog
                  ? 'Cancelled'
                  : rawSt === 'success' || rawSt === 'completed' || rawSt === 'successful'
                  ? 'Successful'
                  : rawSt === 'failed'
                  ? 'Failed'
                  : rawSt === 'pending' || rawSt === 'processing'
                  ? 'Pending'
                  : t.status || 'Successful';

                const txMeta = txMetaObj;
                const resolvedReceiptType = isExplicitVtuTx
                  ? 'vtu'
                  : rawReceiptType === 'market' || isSellerCancelLog
                  ? 'market'
                  : undefined;

                const clsFinal = classifyTransactionRecord({
                  type: inferredVtuType,
                  direction: t.direction,
                  category: mappedCategory,
                  service: t.service,
                  title: t.title,
                  details: t.details || t.description,
                  reference: t.reference,
                  phone: t.phone || t.user_phone || userPhone,
                  receiptType: resolvedReceiptType,
                  metadata: txMeta,
                });

                const explicitCredit =
                  isShopCredit || isEscrowRefund || isReferralBonus || isDepositTx
                    ? true
                    : isWithdrawal || isBankTransfer || isShopWithdraw || isExplicitVtuTx
                    ? false
                    : clsFinal.isCredit;

                return {
                  id: t.id || t.reference,
                  userId: t.user_id,
                  category: mappedCategory,
                  type: isExplicitVtuTx ? String(inferredVtuType).toUpperCase() : isDepositTx ? 'DEPOSIT' : isWithdrawal ? 'WITHDRAWAL' : isEscrowRefund ? 'REFUND' : clsFinal.kind,
                  direction: explicitCredit ? 'CREDIT' : 'DEBIT',
                  label: clsFinal.label,
                  title: isEscrowRefund
                    ? 'Escrow Refund'
                    : isSellerCancelLog
                    ? 'Order Cancelled by You'
                    : isReferralBonus
                    ? svcLower.includes('transfer') || refStr.startsWith('REFW')
                      ? 'Referral Earnings Transfer'
                      : 'Referral Bonus'
                    : isDepositTx
                    ? String(t.title || t.service || 'Wallet Deposit')
                    : clsFinal.title || t.service || `${rawType.toUpperCase()} Transaction`,
                  service: isReferralBonus
                    ? 'Referral'
                    : isEscrowRefund
                    ? 'Refund'
                    : isDepositTx
                    ? 'Deposit'
                    : clsFinal.label,
                  details: t.details || t.reference,
                  amount: Math.abs(Number(t.amount) || 0),
                  status: normalizedStatus,
                  reference: t.reference,
                  date: rawDate.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }),
                  timestamp: rawDate.getTime(),
                  phone: t.phone || t.user_phone || userPhone,
                  network: t.network || txMeta?.network || undefined,
                  planSize: t.plan || txMeta?.plan_size || undefined,
                  dataType: txMeta?.plan_type || undefined,
                  token: t.token || txMeta?.token || undefined,
                  provider: t.provider_used || txMeta?.provider_used || txMeta?.provider || undefined,
                  providerUsed: t.provider_used || txMeta?.provider_used || undefined,
                  previousBalance:
                    txMeta?.wallet_balance_before != null
                      ? Number(txMeta.wallet_balance_before)
                      : undefined,
                  newBalance:
                    txMeta?.wallet_balance_after != null
                      ? Number(txMeta.wallet_balance_after)
                      : undefined,
                  receiptType: resolvedReceiptType,
                  metadata: txMeta,
                  isCredit: explicitCredit,
                };
              })
              .filter((tx): tx is Transaction => Boolean(tx))
          : [];

        // Map BOTH Buyer Orders AND Seller Orders (with Seller shop orders properly included!)
        allBuyerOrders.forEach((order: any) => mapOrderRowToTx(order, 'buyer'));
        allSellerOrders.forEach((order: any) => {
          const rowBuyerId = order.buyer_id || order.user_id || order.customer_id;
          // If same user bought from their own shop, don't duplicate
          if (rowBuyerId && String(rowBuyerId) === resolvedUserId) return;
          mapOrderRowToTx(order, 'seller');
        });

        // Synthesize any paid/pending_escrow invoices for this user missing from transactions table
        const extraInvoiceTxs: Transaction[] = [];
        const addSyntheticInvoiceTx = (inv: ShopInvoice, role: 'buyer' | 'seller') => {
          const stLower = String(inv.status || '').toLowerCase();
          if (stLower === 'draft') return;
          if (stLower === 'pending' && !inv.escrow_code && inv.amount_paid <= 0) return;

          // If this invoice was generated as an Add-to-Cart linked order (`INV-ORD-...`), avoid duplicating an existing orderTx
          const isLinkedOrderInv = /^INV-ORD-/i.test(String(inv.invoice_number || ''));
          if (
            isLinkedOrderInv &&
            (representedOrderRefs.has(String(inv.invoice_number).toUpperCase()) ||
              representedOrderRefs.has(String(inv.invoice_number).replace(/^INV-/i, '').toUpperCase()))
          ) {
            return;
          }

          const key = `${role}:${inv.invoice_number}`;
          if (seenInvoiceTxKeys.has(key)) return;
          seenInvoiceTxKeys.add(key);
          representedInvoiceNumbers.add(inv.invoice_number);

          const isCancelledInv =
            stLower === 'cancelled' ||
            stLower === 'canceled' ||
            stLower.startsWith('cancelled') ||
            stLower === 'refunded' ||
            String(inv.escrow_status || '').toLowerCase() === 'refunded' ||
            String(inv.escrow_status || '').toLowerCase() === 'cancelled';
          const isReleased =
            !isCancelledInv &&
            (inv.escrow_claimed === true ||
              String(inv.escrow_status || '').toLowerCase() === 'released' ||
              stLower === 'completed' ||
              stLower === 'paid');
          const itemCount = inv.items?.length || 1;
          const itemCountLabel = `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`;
          const shopName = inv.shop_name || 'Verified Shop';
          const rawDate = inv.created_at ? new Date(inv.created_at) : new Date();

          extraInvoiceTxs.push({
            id: `inv-tx-${role}-${inv.id}`,
            userId: resolvedUserId,
            category: isLinkedOrderInv ? 'market' : 'invoices',
            type: isLinkedOrderInv ? 'shop_order' : role === 'seller' ? 'invoice_sale' : 'invoice',
            title: isLinkedOrderInv
              ? role === 'seller'
                ? `Shop Order ${inv.invoice_number.replace(/^INV-/i, '')} - ${inv.buyer_name}`
                : `Order ${inv.invoice_number.replace(/^INV-/i, '')} - ${shopName}`
              : role === 'seller'
              ? `Invoice ${inv.invoice_number} - ${inv.buyer_name} (${itemCountLabel})`
              : `${shopName} - Invoice ${inv.invoice_number} (${itemCountLabel})`,
            service: isLinkedOrderInv
              ? shopName
              : role === 'seller'
              ? `${shopName} (Invoice Sale)`
              : `${shopName} (Invoice Escrow)`,
            details: `${shopName} - ${inv.invoice_number}`,
            amount: Math.abs(Number(inv.grand_total) || 0),
            status: isCancelledInv
              ? 'Cancelled'
              : isReleased
              ? 'Successful'
              : role === 'seller'
              ? 'Pending Escrow'
              : 'Escrow Held',
            reference: role === 'seller' ? `${inv.invoice_number}-SELLER` : inv.invoice_number,
            date: rawDate.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }),
            timestamp: rawDate.getTime(),
            phone: userPhone,
            invoiceId: inv.id,
            invoiceNumber: inv.invoice_number,
            invoiceRole: role,
            orderRole: isLinkedOrderInv ? role : undefined,
            shopId: inv.shop_id || null,
            shopName,
            buyerName: inv.buyer_name,
            shopLogoUrl: inv.shop_logo_url || null,
            isCredit: role === 'seller',
          });
        };

        buyerInvRes.invoices.forEach((inv) => addSyntheticInvoiceTx(inv, 'buyer'));
        sellerInvRes.invoices.forEach((inv) => {
          // If same user was both buyer & seller, don't duplicate
          if (inv.buyer_id !== resolvedUserId) {
            addSyntheticInvoiceTx(inv, 'seller');
          }
        });

        // Synthesize Buyer POSITIVE escrow_refund credit entries & Seller negative escrow refund entries
        // for any cancelled paid orders/invoices whose PocketBase refund row wasn't logged yet (retroactive + resilient)
        const syntheticRefundTxs: Transaction[] = [];
        const synthesizeOrderRefund = (order: any, role: 'buyer' | 'seller') => {
          const stLower = String(order.status || '').toLowerCase();
          const escLower = String(order.escrow_status || '').toLowerCase();
          const isCancelledOrd =
            stLower === 'cancelled' ||
            stLower === 'canceled' ||
            stLower.startsWith('cancelled') ||
            stLower === 'refunded' ||
            escLower === 'refunded';
          if (!isCancelledOrd) return;

          const pmLower = String(order.payment_method || '').toLowerCase();
          if (pmLower === 'cash_on_delivery' || pmLower === 'cod') return;

          const refundAmt = safeAmount(order.total_amount ?? order.escrow_amount ?? order.total, 0);
          if (refundAmt <= 0) return;

          const orderIdStr = String(order.id || '');
          const shortCode = `ORD-${orderIdStr.slice(0, 8).toUpperCase()}`;
          const ordRef =
            order.order_number ||
            (Array.isArray(order.items) ? order.items[0]?.reference : null) ||
            shortCode;
          const ordInvNum =
            order.invoice_number ||
            (Array.isArray(order.items) ? order.items[0]?.invoice_number : null) ||
            undefined;

          const tokens = [
            normalizeRefundMatchKey(orderIdStr),
            normalizeRefundMatchKey(shortCode),
            normalizeRefundMatchKey(ordRef),
            normalizeRefundMatchKey(ordInvNum),
          ].filter(Boolean);

          const seenSet = role === 'buyer' ? seenBuyerRefundRefs : seenSellerRefundRefs;
          if (tokens.some((tk) => seenSet.has(tk))) return;
          tokens.forEach((tk) => seenSet.add(tk));

          const refundTitle = stLower.includes('seller')
            ? 'Escrow Refund - Seller Cancelled'
            : stLower.includes('buyer')
            ? 'Escrow Refund - Buyer Cancelled'
            : 'Escrow Refund - Admin Cancelled';
          const shopName =
            String(
              order.store_name ||
                (Array.isArray(order.items) ? order.items[0]?.shop_name : '') ||
                (role === 'seller' ? userShopMeta?.name : '') ||
                'Naznet Market'
            ).trim();
          const linkedInv =
            (ordInvNum && invByNumber.get(String(ordInvNum))) ||
            (ordRef && invByNumber.get(`INV-${ordRef}`)) ||
            undefined;
          const cancelTimeMs = order.cancelled_at
            ? new Date(order.cancelled_at).getTime()
            : order.updated_at || order.updated
            ? new Date(order.updated_at || order.updated).getTime()
            : (order.created_at ? new Date(order.created_at).getTime() : Date.now()) + 1000;
          const cancelDate = new Date(Number.isFinite(cancelTimeMs) ? cancelTimeMs : Date.now());
          const formattedAmt = `₦${refundAmt.toLocaleString('en-NG')}`;
          const resolvedShopId = order.shop_id ? String(order.shop_id) : role === 'seller' ? userShopId : null;

          if (role === 'buyer') {
            syntheticRefundTxs.push({
              id: `refund-buyer-${orderIdStr}`,
              userId: resolvedUserId,
              category: 'deposit',
              type: 'escrow_refund',
              title: refundTitle,
              service: refundTitle,
              details: `Refunded ${formattedAmt} from ${shopName} - Order ${ordRef}`,
              description: `Refunded ${formattedAmt} to Buyer Wallet - Order ${ordRef} Cancelled`,
              amount: refundAmt,
              status: 'Successful',
              reference: `REFUND-${ordRef}`,
              date: cancelDate.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }),
              timestamp: cancelDate.getTime(),
              phone: userPhone,
              orderId: orderIdStr,
              orderNumber: String(ordRef),
              invoiceId: linkedInv?.id,
              invoiceNumber: linkedInv?.invoice_number || (ordInvNum ? String(ordInvNum) : undefined),
              orderRole: 'buyer',
              invoiceRole: 'buyer',
              shopId: resolvedShopId,
              shopName,
              buyerName:
                order.customer_name ||
                order.buyer_name ||
                linkedInv?.buyer_name ||
                (Array.isArray(order.items) ? order.items[0]?.buyer_name : undefined),
              shopLogoUrl:
                (resolvedShopId ? shopLogoById.get(resolvedShopId) : null) ||
                linkedInv?.shop_logo_url ||
                null,
              isCredit: true,
            });
          } else {
            // Seller informational record ONLY: ₦0, never affects Seller Balance
            syntheticRefundTxs.push({
              id: `refund-seller-${orderIdStr}`,
              userId: resolvedUserId,
              category: 'market',
              type: 'seller_escrow_refund',
              title: 'Order Cancelled - Escrow Released - No funds received',
              service: 'Order Cancelled - Escrow Released - No funds received',
              details: `Order ${ordRef} cancelled • Escrow returned to Buyer (No seller funds affected)`,
              amount: 0,
              status: 'Cancelled',
              reference: `REFUND-SELLER-${ordRef}`,
              date: cancelDate.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }),
              timestamp: cancelDate.getTime(),
              phone: userPhone,
              orderId: orderIdStr,
              orderNumber: String(ordRef),
              invoiceId: linkedInv?.id,
              invoiceNumber: linkedInv?.invoice_number || (ordInvNum ? String(ordInvNum) : undefined),
              orderRole: 'seller',
              invoiceRole: 'seller',
              shopId: resolvedShopId,
              shopName,
              buyerName:
                order.customer_name ||
                order.buyer_name ||
                linkedInv?.buyer_name ||
                (Array.isArray(order.items) ? order.items[0]?.buyer_name : undefined),
              shopLogoUrl:
                (resolvedShopId ? shopLogoById.get(resolvedShopId) : null) ||
                linkedInv?.shop_logo_url ||
                null,
              isCredit: false,
            });
          }
        };

        allBuyerOrders.forEach((order: any) => synthesizeOrderRefund(order, 'buyer'));
        allSellerOrders.forEach((order: any) => {
          const rowBuyerId = order.buyer_id || order.user_id || order.customer_id;
          if (rowBuyerId && String(rowBuyerId) === resolvedUserId) return;
          synthesizeOrderRefund(order, 'seller');
        });

        const synthesizeInvoiceRefund = (inv: ShopInvoice, role: 'buyer' | 'seller') => {
          const stLower = String(inv.status || '').toLowerCase();
          const escLower = String(inv.escrow_status || '').toLowerCase();
          const isCancelledInv =
            stLower === 'cancelled' ||
            stLower === 'canceled' ||
            stLower.startsWith('cancelled') ||
            stLower === 'refunded' ||
            escLower === 'refunded' ||
            escLower === 'cancelled';
          if (!isCancelledInv) return;

          const refundAmt = Math.abs(Number(inv.grand_total) || 0);
          if (refundAmt <= 0) return;

          const tokens = [
            normalizeRefundMatchKey(inv.id),
            normalizeRefundMatchKey(inv.invoice_number),
          ].filter(Boolean);
          const seenSet = role === 'buyer' ? seenBuyerRefundRefs : seenSellerRefundRefs;
          if (tokens.some((tk) => seenSet.has(tk))) return;
          tokens.forEach((tk) => seenSet.add(tk));

          const shopName = inv.shop_name || 'Verified Shop';
          const formattedAmt = `₦${refundAmt.toLocaleString('en-NG')}`;
          const refundDate = new Date(
            (inv.created_at ? new Date(inv.created_at).getTime() : Date.now()) + 1000
          );

          if (role === 'buyer') {
            syntheticRefundTxs.push({
              id: `refund-inv-buyer-${inv.id}`,
              userId: resolvedUserId,
              category: 'deposit',
              type: 'escrow_refund',
              title: 'Escrow Refund - Seller Cancelled',
              service: 'Escrow Refund - Seller Cancelled',
              details: `Refunded ${formattedAmt} from ${shopName} - Order ${inv.invoice_number}`,
              description: `Refunded ${formattedAmt} to Buyer Wallet - Order ${inv.invoice_number} Cancelled`,
              amount: refundAmt,
              status: 'Successful',
              reference: `REFUND-${inv.invoice_number}`,
              date: refundDate.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }),
              timestamp: refundDate.getTime(),
              phone: userPhone,
              invoiceId: inv.id,
              invoiceNumber: inv.invoice_number,
              orderNumber: inv.invoice_number,
              invoiceRole: 'buyer',
              orderRole: 'buyer',
              shopId: inv.shop_id || null,
              shopName,
              buyerName: inv.buyer_name,
              shopLogoUrl: inv.shop_logo_url || null,
              isCredit: true,
            });
          } else {
            // Seller informational record ONLY: ₦0, never affects Seller Balance
            syntheticRefundTxs.push({
              id: `refund-inv-seller-${inv.id}`,
              userId: resolvedUserId,
              category: 'market',
              type: 'seller_escrow_refund',
              title: 'Order Cancelled - Escrow Released - No funds received',
              service: 'Order Cancelled - Escrow Released - No funds received',
              details: `Order ${inv.invoice_number} cancelled • Escrow returned to Buyer (No seller funds affected)`,
              amount: 0,
              status: 'Cancelled',
              reference: `REFUND-SELLER-${inv.invoice_number}`,
              date: refundDate.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }),
              timestamp: refundDate.getTime(),
              phone: userPhone,
              invoiceId: inv.id,
              invoiceNumber: inv.invoice_number,
              orderNumber: inv.invoice_number,
              invoiceRole: 'seller',
              orderRole: 'seller',
              shopId: inv.shop_id || null,
              shopName,
              buyerName: inv.buyer_name,
              shopLogoUrl: inv.shop_logo_url || null,
              isCredit: false,
            });
          }
        };

        buyerInvRes.invoices.forEach((inv) => synthesizeInvoiceRefund(inv, 'buyer'));
        sellerInvRes.invoices.forEach((inv) => {
          if (inv.buyer_id !== resolvedUserId) {
            synthesizeInvoiceRefund(inv, 'seller');
          }
        });

        const combined = [...vtuTxs, ...extraInvoiceTxs, ...orderTxs, ...syntheticRefundTxs].sort((a, b) => {
          const tA = typeof a.timestamp === 'number' ? a.timestamp : new Date(a.timestamp || 0).getTime();
          const tB = typeof b.timestamp === 'number' ? b.timestamp : new Date(b.timestamp || 0).getTime();
          return (Number.isNaN(tB) ? 0 : tB) - (Number.isNaN(tA) ? 0 : tA);
        });

        setTransactions(combined);
        setLastTransaction(combined[0] || null);
        setTransactionsLimit(pageLimit);
        setHasMoreTransactions(
          (Array.isArray(txData) && txData.length >= pageLimit) ||
            buyerInvRes.invoices.length >= pageLimit ||
            sellerInvRes.invoices.length >= pageLimit ||
            buyerOrderData.length >= pageLimit ||
            sellerOrderData.length >= pageLimit ||
            extraShopOrderBuyerRows.length >= pageLimit ||
            extraShopOrderSellerRows.length >= pageLimit
        );
        lastTxFetchMetaRef.current = {
          userId,
          limit: pageLimit,
          fetchedAt: Date.now(),
        };

        // Merge trade completion notifications for buyer (cross-device via completed invoices + local instant)
        try {
          let readIds = new Set<string>();
          try {
            const rawRead = localStorage.getItem('naznet_read_trade_notifs_v1');
            const parsedRead = rawRead ? JSON.parse(rawRead) : [];
            if (Array.isArray(parsedRead)) {
              readIds = new Set(parsedRead.map(String));
            }
          } catch {
            // ignore
          }

          const storedNotifs = readTradeCompletionNotificationsForUser(resolvedUserId);
          const dbCompletedNotifs = buyerInvRes.invoices
            .filter(
              (inv) =>
                inv.escrow_claimed === true ||
                inv.escrow_status === 'released' ||
                String(inv.status || '').toLowerCase() === 'completed'
            )
            .map((inv) => {
              const notifId = `trade-complete-${inv.invoice_number}`;
              const when = inv.escrow_claimed_at || inv.created_at;
              const timeStr = when
                ? new Date(when).toLocaleString('en-NG', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'Completed';
              return {
                id: notifId,
                title: 'Trade Completed ✓',
                message: `Your ₦${Number(inv.grand_total).toLocaleString('en-NG')} for Invoice ${inv.invoice_number} has been released to ${inv.shop_name || 'Verified Shop'}. Goods received — tap to view Completed Receipt.`,
                time: timeStr,
                read: readIds.has(notifId),
                invoiceNumber: inv.invoice_number,
                invoiceId: inv.id,
              };
            });

          const mergedTradeMap = new Map<string, StoredTradeNotification>();
          storedNotifs.forEach((sn) => {
            const key = sn.invoiceNumber || sn.id;
            mergedTradeMap.set(key, {
              ...sn,
              read: sn.read || readIds.has(sn.id),
            });
          });
          dbCompletedNotifs.forEach((dn) => {
            const key = dn.invoiceNumber || dn.id;
            if (!mergedTradeMap.has(key)) {
              mergedTradeMap.set(key, dn);
            }
          });

          const tradeNotifs = Array.from(mergedTradeMap.values()).map((n) => ({
            id: n.id,
            title: n.title,
            message: n.message,
            time: n.time,
            read: Boolean(n.read),
            invoiceNumber: n.invoiceNumber,
            invoiceId: n.invoiceId,
          }));

          setNotifications((prev) => {
            const nonTrade = prev.filter(
              (item) => !item.id.startsWith('trade-complete-') && !item.invoiceNumber
            );
            return [...tradeNotifs, ...nonTrade];
          });
        } catch {
          // ignore notification sync error
        }

        return combined;
      } catch (err) {
        console.log('Exception in fetchUserTransactionsFromSupabase:', err);
        return [];
      }
    },
    []
  );

  // Insert transaction into Supabase transactions table using exact live schema columns
  const recordTransactionInSupabase = useCallback(
    async (params: {
      type: string;
      amount: number;
      reference: string;
      description: string;
      service?: string;
      status?: string;
      userPhone?: string;
      userId?: string | number;
    }): Promise<{ success: boolean; error?: string }> => {
      let resolvedUserId = String(params.userId || user?.id || '');
      if (!resolvedUserId || resolvedUserId === 'guest') {
        const curr = getCurrentNaznetUser();
        resolvedUserId = String(curr.phone || curr.id || '');
      }

      const isUuid = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i.test(resolvedUserId);
      if (!isUuid) {
        const { data: dbUser } = await supabase
          .from('users')
          .select('id')
          .or(`phone.eq.${resolvedUserId},email.eq.${resolvedUserId.toLowerCase()}`)
          .maybeSingle();
        if (dbUser?.id) {
          resolvedUserId = dbUser.id;
        }
      }

      const now = new Date().toISOString();
      const payload = {
        user_id: resolvedUserId,
        user_phone: params.userPhone || user.phoneNumber || null,
        type: params.type,
        service: params.service || params.type,
        details: params.description,
        amount: params.amount,
        profit: 0,
        provider_cost: 0,
        status: params.status || 'completed',
        reference: params.reference,
        created_at: now,
      };

      const result = await supabase.from('transactions').insert(payload).select();
      if (result.error) {
        console.log('Transaction insert error in Supabase:', result.error);
        return { success: false, error: result.error.message };
      }

      console.log('Transaction recorded in Supabase:', result.data);
      await fetchUserTransactionsFromSupabase(resolvedUserId, user.phoneNumber);
      return { success: true };
    },
    [user.id, user.phoneNumber, fetchUserTransactionsFromSupabase]
  );

  const [referrals, setReferrals] = useState<ReferralCommission[]>(() => {
    if (initialSession.user.id) {
      return getPerUserReferrals(initialSession.user.id);
    }
    return [];
  });

  // Keep per-user referrals, balance, current user & transactions in sync with active user
  useEffect(() => {
    if (user.id) {
      const userRefs = getPerUserReferrals(user.id);
      setReferrals(userRefs);
      const userBal = getPerUserReferralBalance(user.id, referralSettings.amount_per_referral);
      if (user.referralBalance !== userBal && userBal > 0) {
        setUser((prev) => ({ ...prev, referralBalance: userBal }));
      }
      const myCode = user.referralCode || generateCode(user.id, user.phoneNumber);
      saveCodeOwner(myCode, {
        id: user.id,
        fullName: user.fullName,
        phone: user.phoneNumber,
        email: user.email,
        referralCode: myCode,
      });

      // Keep naznet_current_user in sync with logged-in user
      const userPhone = user.phoneNumber || user.id;
      const userName = user.fullName;
      localStorage.setItem(
        'naznet_current_user',
        JSON.stringify({ id: userPhone, phone: userPhone, name: userName })
      );

      // Fetch user's real transactions strictly from Supabase orders table
      fetchUserTransactionsFromSupabase(user.id, user.phoneNumber);
    }
  }, [user.id, user.phoneNumber, fetchUserTransactionsFromSupabase]);

  // Keep wallet balance & user in sync with naznet_users_v3 whenever transfers or deposits occur
  useEffect(() => {
    const syncLiveUserBalance = () => {
      try {
        const liveUser = getCurrentV3();
        if (liveUser && !isDeletedUserEntity(liveUser) && (liveUser.phone || liveUser.name)) {
          setUser((prev) => {
            if (!prev.id) return prev;
            const newBal = typeof liveUser.balance === 'number' ? liveUser.balance : prev.walletBalance;
            const newName = liveUser.name || prev.fullName;
            const candidateNum = String(
              liveUser.paystack_account_number || prev.paystack_account_number || ''
            ).trim();
            const candidateBank = String(
              liveUser.paystack_bank_name || prev.paystack_bank_name || ''
            ).trim();
            const candidateName = String(
              liveUser.paystack_account_name ||
                prev.paystack_account_name ||
                (candidateNum ? `NAZNET - ${newName.toUpperCase()}` : '')
            ).trim();
            const isLegacyLive = isLegacyTestDva(candidateNum, candidateBank, candidateName);
            const newPsNum = isLegacyLive ? '' : candidateNum;
            const newPsBank = isLegacyLive ? '' : candidateBank;
            const newPsName = isLegacyLive ? '' : candidateName;
            const newPhone = liveUser.phone || prev.phoneNumber;
            const newEmail = liveUser.email || prev.email;

            if (
              prev.walletBalance !== newBal ||
              prev.paystack_account_number !== newPsNum ||
              prev.paystack_bank_name !== newPsBank ||
              prev.paystack_account_name !== newPsName ||
              prev.virtualAccountWema?.accountNumber !== newPsNum ||
              prev.fullName !== newName ||
              prev.phoneNumber !== newPhone ||
              prev.email !== newEmail
            ) {
              return {
                ...prev,
                fullName: newName,
                phoneNumber: newPhone,
                email: newEmail,
                walletBalance: newBal,
                paystack_account_number: newPsNum,
                paystack_bank_name: newPsBank,
                paystack_account_name: newPsName,
                paystackDVA: newPsNum
                  ? {
                      bankName: newPsBank || 'Wema Bank',
                      accountNumber: newPsNum,
                      accountName: newPsName,
                      bankId: liveUser.paystackDVA?.bankId ?? prev.paystackDVA?.bankId ?? null,
                    }
                  : null,
                virtualAccountWema: {
                  accountNumber: newPsNum,
                  accountName: newPsName,
                  bankName: newPsBank,
                },
              };
            }
            return prev;
          });
        }
      } catch {}
    };

    const handleVirtualAccountSynced = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      const psNum = String(detail?.paystack_account_number || '').trim();
      const psBank = String(detail?.paystack_bank_name || '').trim();
      const psName = String(detail?.paystack_account_name || '').trim();
      const psBankId = detail?.paystack_bank_id ?? null;
      if (!psNum || isLegacyTestDva(psNum, psBank, psName)) return;

      setUser((prev) => {
        if (!prev.id) return prev;
        if (detail?.userId && String(prev.id) !== String(detail.userId)) return prev;
        const defaultHolder = `NAZNET - ${(prev.fullName || 'USER').toUpperCase()}`;
        const nextPsNum = psNum;
        const nextPsBank = psBank || prev.paystack_bank_name || 'Wema Bank';
        const nextPsName = psName || prev.paystack_account_name || defaultHolder;

        if (
          prev.paystack_account_number === nextPsNum &&
          prev.paystack_bank_name === nextPsBank &&
          prev.paystack_account_name === nextPsName &&
          prev.paystackDVA?.accountNumber === nextPsNum
        ) {
          return prev;
        }
        const nextUser: User = {
          ...prev,
          walletId: nextPsNum ? `NAZ${nextPsNum.slice(-6)}` : prev.walletId,
          paystack_account_number: nextPsNum,
          paystack_bank_name: nextPsBank,
          paystack_account_name: nextPsName,
          paystackDVA: {
            bankName: nextPsBank,
            accountNumber: nextPsNum,
            accountName: nextPsName,
            bankId: psBankId ?? prev.paystackDVA?.bankId ?? null,
          },
          virtualAccountWema: {
            accountNumber: nextPsNum,
            accountName: nextPsName,
            bankName: nextPsBank,
          },
        };
        try {
          localStorage.setItem('naznet_user', JSON.stringify(nextUser));
          if (nextPsNum) localStorage.setItem('naznet_current_account_v3', nextPsNum);
        } catch {}
        return nextUser;
      });
    };

    const handleWalletCredited = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail && typeof detail.newBalance === 'number') {
        setUser((prev) => (prev.id ? { ...prev, walletBalance: detail.newBalance } : prev));
      }
      const activeId = userRef.current?.id;
      const activePhone = userRef.current?.phoneNumber;
      if (activeId) {
        fetchUserTransactionsFromSupabase(activeId, activePhone);
      }
    };

    syncLiveUserBalance();
    window.addEventListener('naznet_users_updated', syncLiveUserBalance);
    window.addEventListener('storage', syncLiveUserBalance);
    window.addEventListener('naznet_wallet_credited', handleWalletCredited);
    window.addEventListener('naznet_virtual_account_synced', handleVirtualAccountSynced);
    return () => {
      window.removeEventListener('naznet_users_updated', syncLiveUserBalance);
      window.removeEventListener('storage', syncLiveUserBalance);
      window.removeEventListener('naznet_wallet_credited', handleWalletCredited);
      window.removeEventListener('naznet_virtual_account_synced', handleVirtualAccountSynced);
    };
  }, [fetchUserTransactionsFromSupabase]);

  // Single Source of Truth auto-retry: ONLY runs if authenticated user's paystack_account_number is empty.
  // If user already has paystack_account_number, DO NOT call Paystack DVA API again.
  useEffect(() => {
    const uid = String(user?.id || '').trim();
    const existingPsNum = String(user?.paystack_account_number || '').trim();
    if (!uid || existingPsNum.length >= 10) return;

    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const trySync = async () => {
      if (cancelled) return;
      attempts += 1;
      try {
        const snap = await fetchMyVirtualAccountsSnapshot();
        if (cancelled) return;
        const num = String(snap?.account?.paystack_account_number || '').trim();
        if (num.length >= 10) {
          syncCurrentUserVirtualAccount({
            userId: uid,
            paystack_account_number: num,
            paystack_bank_name: snap?.account?.paystack_bank_name || 'Wema Bank',
            paystack_account_name: snap?.account?.paystack_account_name,
          });
          return;
        }
      } catch {
        // retry below
      }
      if (!cancelled && attempts < 6) {
        timer = setTimeout(trySync, 10000);
      }
    };

    trySync();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [user?.id, user?.paystack_account_number]);

  const loadMoreTransactions = useCallback(async () => {
    const targetId =
      user?.id || (typeof window !== 'undefined' && (window as any).appState?.currentUserId);
    if (!targetId || isLoadingMoreTransactions) return;
    setIsLoadingMoreTransactions(true);
    try {
      const nextLimit = transactionsLimit + 20;
      await fetchUserTransactionsFromSupabase(String(targetId), user?.phoneNumber, {
        limit: nextLimit,
        force: true,
      });
    } finally {
      setIsLoadingMoreTransactions(false);
    }
  }, [user?.id, user?.phoneNumber, transactionsLimit, isLoadingMoreTransactions, fetchUserTransactionsFromSupabase]);

  const [isBalanceHidden, setIsBalanceHidden] = useState<boolean>(false);


  const [withdrawals, setWithdrawals] = useState<ReferralWithdrawal[]>([]);
  const [notifications, setNotifications] = useState<
    Array<{
      id: string;
      title: string;
      message: string;
      time: string;
      read: boolean;
      invoiceNumber?: string;
      invoiceId?: string;
    }>
  >(INITIAL_NOTIFICATIONS);

  useEffect(() => {
    const onTradeCompletionNotif = (ev: Event) => {
      const detail = (ev as CustomEvent<StoredTradeNotification>).detail;
      if (!detail || !detail.id) return;
      setNotifications((prev) => {
        const filtered = prev.filter(
          (n) =>
            n.id !== detail.id &&
            (!detail.invoiceNumber || n.invoiceNumber !== detail.invoiceNumber)
        );
        return [
          {
            id: detail.id,
            title: detail.title,
            message: detail.message,
            time: detail.time,
            read: Boolean(detail.read),
            invoiceNumber: detail.invoiceNumber,
            invoiceId: detail.invoiceId,
          },
          ...filtered,
        ];
      });
    };
    window.addEventListener('naznet_completion_notification', onTradeCompletionNotif);
    return () => {
      window.removeEventListener('naznet_completion_notification', onTradeCompletionNotif);
    };
  }, []);

  // Poll server notifications so transfer receivers see instant in-app alerts
  useEffect(() => {
    const activeUserId = String(user?.id || '').trim();
    if (!activeUserId || !pb?.authStore?.token) return;
    let cancelled = false;

    const loadServerNotifs = async () => {
      const items = await fetchServerInAppNotifications();
      if (cancelled || items.length === 0) return;
      setNotifications((prev) => {
        const seen = new Set(items.map((i) => i.id));
        const kept = prev.filter((p) => !seen.has(p.id));
        return [
          ...items.map((i) => ({
            id: i.id,
            title: i.title,
            message: i.message,
            time: i.time,
            read: i.read,
          })),
          ...kept,
        ].slice(0, 40);
      });
    };

    loadServerNotifs();
    const interval = setInterval(loadServerNotifs, 15000);
    window.addEventListener('naznet_users_updated', loadServerNotifs);
    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener('naznet_users_updated', loadServerNotifs);
    };
  }, [user?.id]);

  // Local event sync for invoice status flips (no global unfiltered Realtime listener on `invoices`)
  useEffect(() => {
    const activeUserId = user?.id ? String(user.id) : '';
    const isUuid = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i.test(activeUserId);
    if (!isUuid) return;

    const onInvoiceRefresh = () => {
      fetchUserTransactionsFromSupabase(activeUserId, user?.phoneNumber);
    };
    window.addEventListener('naznet_invoice_updated', onInvoiceRefresh);
    return () => {
      window.removeEventListener('naznet_invoice_updated', onInvoiceRefresh);
    };
  }, [user?.id, user?.phoneNumber, fetchUserTransactionsFromSupabase]);
  const [previewMode, setPreviewMode] = useState<'mobile' | 'desktop'>('mobile');
  const [isExportModalOpen, setIsExportModalOpen] = useState<boolean>(false);
  const [isSupabaseConnected, setIsSupabaseConnected] = useState<boolean>(true);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(false);

  // Bank Accounts state
  const [savedBankAccounts, setSavedBankAccounts] = useState<BankAccount[]>(() => {
    try {
      const stored = localStorage.getItem('naznet_bank_accounts');
      if (stored) return JSON.parse(stored);
    } catch {}
    return [];
  });

  // Security Settings (PIN & Biometrics)
  const [securitySettings, setSecuritySettings] = useState<SecuritySettings>(() => {
    try {
      const pin = localStorage.getItem('naznet_tx_pin') || '1234';
      const bio = localStorage.getItem('naznet_biometrics_enabled') !== 'false';
      return { pinSet: !!pin, biometricsEnabled: bio, transactionPin: pin };
    } catch {
      return { pinSet: true, biometricsEnabled: true, transactionPin: '1234' };
    }
  });

  // Notification Preferences
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings>(() => {
    try {
      const stored = localStorage.getItem('naznet_notification_prefs');
      if (stored) return JSON.parse(stored);
    } catch {}
    return {
      pushNotifications: true,
      emailAlerts: true,
      smsAlerts: false,
      transactionAlerts: true,
      marketingOffers: true,
    };
  });

  // Fetch live user data from public.users + single-source-of-truth balance + Supabase merchant/role status
  const fetchSupabaseUserData = useCallback(async (userIdOrEmail?: string) => {
    try {
      const target =
        userIdOrEmail ||
        localStorage.getItem('naznet_user_id') ||
        localStorage.getItem('naznet_session') ||
        localStorage.getItem('naznet_user_email') ||
        localStorage.getItem('naznet_current_phone_v3');
      if (!target) return;

      const cleanTarget = String(target).trim();
      const isUuid = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i.test(cleanTarget);
      let row: any = null;
      let error: any = null;

      // Prefer direct PocketBase getOne when we have the user's PocketBase ID
      if (isUuid) {
        row = await pbFetchUserRecord(cleanTarget);
      }

      if (!row) {
        const USER_PROFILE_COLUMNS =
          'id, full_name, name, email, phone, paystack_account_number, paystack_bank_name, paystack_account_name, virtual_account_number, account_number, wallet_balance, referral_balance, referral_code, referred_by, is_merchant, role, shop_name, transaction_pin, pin_hash, pin, avatar_url, account_status, is_frozen, frozen_reason, frozen_at, frozen_by, status, created_at';
        const runUserLookup = async (cols: string): Promise<{ data: any; error: any }> => {
          const q = supabase.from('users').select(cols);
          const res = isUuid
            ? await q.eq('id', cleanTarget).maybeSingle()
            : cleanTarget.includes('@')
            ? await q.eq('email', cleanTarget.toLowerCase()).maybeSingle()
            : await q.eq('phone', cleanTarget).maybeSingle();
          return { data: res.data as any, error: res.error };
        };
        const primary = await runUserLookup(USER_PROFILE_COLUMNS);
        row = primary.data;
        error = primary.error;
        if (error) {
          const fb = await runUserLookup(
            'id, full_name, name, email, phone, paystack_account_number, paystack_bank_name, paystack_account_name, transaction_pin, pin_hash, pin, wallet_balance, referral_balance, referral_code, is_merchant, role, created_at'
          );
          row = fb.data;
          error = fb.error;
        }
      }

      if (row && !error) {
        const reqSeq = ++userFetchSeqRef.current;
        localStorage.setItem('naznet_user_id', String(row.id));
        localStorage.removeItem('naznet_user_is_merchant');
        localStorage.removeItem('naznet_active_merchant_id');

        const [serverBalances, merchantStatus, acc, ensuredRefCode] = await Promise.all([
          fetchWalletBalancesAndSettings().catch(() => null),
          fetchUserMerchantStatusFromSupabase(row.id),
          pbEnsureUniqueAccountNumber(row),
          pbEnsureUniqueReferralCode(row),
        ]);

        // Discard stale slower request if a newer user fetch already started
        if (reqSeq < userFetchSeqRef.current) {
          return;
        }

        // Single Source of Truth: prefer server `/api/wallet/balances` values; never compute/patch balances client-side
        const serverBalVer = Number(serverBalances?.balanceVersion || 0) || Date.now();
        const canApplyBalance = serverBalVer >= balanceVersionRef.current;
        if (canApplyBalance) balanceVersionRef.current = serverBalVer;

        const serverVtuBalance = serverBalances?.success
          ? Math.max(0, Math.round(Number(serverBalances.vtuBalance || 0)))
          : Number.isFinite(Number(row.wallet_balance))
          ? Math.max(0, Math.round(Number(row.wallet_balance)))
          : undefined;
        const serverEasyBuyBalance = serverBalances?.success
          ? Math.max(0, Math.round(Number(serverBalances.easyBuyBalance || 0)))
          : Number.isFinite(Number(row.easybuy_balance))
          ? Math.max(0, Math.round(Number(row.easybuy_balance)))
          : undefined;
        const serverStars =
          serverBalances?.success && serverBalances.stars
            ? Math.max(1, Math.min(5, Math.floor(serverBalances.stars)))
            : Number.isFinite(Number(row.stars)) && Number(row.stars) >= 1
            ? Math.max(1, Math.min(5, Math.floor(Number(row.stars))))
            : undefined;
        const serverStarLevel =
          (serverBalances?.success && serverBalances.starLevel) ||
          (row.star_level ? String(row.star_level).trim() : undefined);

        const calculatedBal =
          serverVtuBalance !== undefined ? serverVtuBalance : 0;

        // Fetch live referral summary from PocketBase (also self-heals users.referral_earnings & Home commission balance)
        const liveRefSummary = await fetchUserReferralSummaryFromSupabase(
          String(row.id),
          ensuredRefCode
        ).catch(() => null);

        if (reqSeq < userFetchSeqRef.current) {
          return;
        }

        if (liveRefSummary && Array.isArray(liveRefSummary.referrals)) {
          setReferrals(liveRefSummary.referrals);
        }

        updateUserBalance(acc, calculatedBal);
        if (row.phone) updateUserBalance(row.phone, calculatedBal);

        const resolvedPin = String(row.transaction_pin || row.pin_hash || row.pin || '').trim();
        const hasPin = resolvedPin.length >= 4;
        const frozen = isUserRowFrozen(row);
        const frozenReason = row.frozen_reason ? String(row.frozen_reason) : undefined;
        const frozenAt = row.frozen_at ? String(row.frozen_at) : undefined;
        const frozenBy = row.frozen_by ? String(row.frozen_by) : undefined;
        const accountStatus = String(row.account_status || (frozen ? 'frozen' : 'active')).toLowerCase();

        const resolvedFullName = row.full_name || row.name || '';
        const resolvedEmail = row.email || '';
        const resolvedPhone = row.phone || '';
        const rawRowPsNum = String(row.paystack_account_number || acc || '').trim();
        const rawRowPsBank = String(row.paystack_bank_name || '').trim();
        const rawRowPsName = String(row.paystack_account_name || '').trim();
        const rowPsLegacy = isLegacyTestDva(rawRowPsNum, rawRowPsBank, rawRowPsName);
        const psNum = rowPsLegacy ? '' : rawRowPsNum;
        const psBank = rowPsLegacy ? '' : rawRowPsBank || (psNum ? 'Wema Bank' : '');
        const psName = rowPsLegacy
          ? ''
          : rawRowPsName || (psNum ? `NAZNET - ${(resolvedFullName || 'USER').toUpperCase()}` : '');
        const resolvedWalletId = psNum ? `NAZ${psNum.slice(-6)}` : `NAZ${String(row.id || '').slice(-6).toUpperCase()}`;
        const rowRefBal = Math.max(
          Number(row.referral_earnings ?? 0) || 0,
          Number(row.referral_balance ?? 0) || 0
        );
        const resolvedRefBal =
          liveRefSummary !== null
            ? Math.max(0, Number(liveRefSummary.referralBalance || 0))
            : rowRefBal;

        setUser((prev) => {
          const prevLegacy = isLegacyTestDva(prev.paystack_account_number, prev.paystack_bank_name, prev.paystack_account_name);
          const finalPsNum = psNum || (prevLegacy ? '' : prev.paystack_account_number || '');
          const finalPsBank = finalPsNum ? psBank || (!prevLegacy ? prev.paystack_bank_name : '') || 'Wema Bank' : '';
          const finalPsName = finalPsNum
            ? (psNum ? psName : (!prevLegacy ? prev.paystack_account_name : '')) ||
              `NAZNET - ${(resolvedFullName || prev.fullName || 'USER').toUpperCase()}`
            : '';
          return {
            ...prev,
            id: row.id,
            fullName: resolvedFullName || prev.fullName,
            email: resolvedEmail || prev.email,
            phoneNumber: resolvedPhone || prev.phoneNumber,
            walletBalance:
              canApplyBalance && serverVtuBalance !== undefined
                ? serverVtuBalance
                : prev.walletBalance,
            easyBuyBalance:
              canApplyBalance && serverEasyBuyBalance !== undefined
                ? serverEasyBuyBalance
                : prev.easyBuyBalance,
            stars:
              canApplyBalance && serverStars !== undefined
                ? serverStars
                : prev.stars,
            starLevel:
              canApplyBalance && serverStarLevel
                ? serverStarLevel
                : prev.starLevel,
            qualifyingTxCount:
              canApplyBalance && serverBalances?.qualifyingTxCount !== undefined
                ? serverBalances.qualifyingTxCount
                : prev.qualifyingTxCount,
            balanceVersion: canApplyBalance ? serverBalVer : prev.balanceVersion,
            walletId: resolvedWalletId || prev.walletId,
            referralBalance: resolvedRefBal,
            totalReferralEarnings: resolvedRefBal,
            referralCode: ensuredRefCode,
            paystack_account_number: finalPsNum,
            paystack_bank_name: finalPsBank,
            paystack_account_name: finalPsName,
            paystackDVA: finalPsNum
              ? {
                  bankName: finalPsBank || 'Wema Bank',
                  accountNumber: finalPsNum,
                  accountName: finalPsName,
                  bankId: row.paystack_bank_id ?? prev.paystackDVA?.bankId ?? null,
                }
              : null,
            virtualAccountWema: {
              accountNumber: finalPsNum,
              accountName: finalPsName,
              bankName: finalPsBank,
            },
            referredBy: row.referred_by || prev.referredBy,
            pin: resolvedPin || undefined,
            transactionPin: resolvedPin || undefined,
            hasPin,
            avatarUrl: row.avatar_url || prev.avatarUrl,
            isMerchant: merchantStatus.isMerchant,
            hasBusiness: merchantStatus.hasBusiness,
            role: merchantStatus.role,
            merchantId: merchantStatus.merchantId,
            shopName: merchantStatus.shopName,
            businessCategory: merchantStatus.businessCategory,
            cacRcNumber: merchantStatus.cacRcNumber,
            isFrozen: frozen,
            frozenReason,
            frozenAt,
            frozenBy,
            accountStatus,
          };
        });

        // Persist side effects and dispatch window events OUTSIDE React state updater
        try {
          const curV3 = getCurrentV3();
          const syncedName = resolvedFullName || curV3?.name || '';
          const syncedPhone = resolvedPhone || curV3?.phone || '';
          const syncedEmail = resolvedEmail || curV3?.email || '';
          const syncedAvatar = row.avatar_url || curV3?.avatar || undefined;
          const syncedPsNum = psNum || curV3?.paystack_account_number || '';
          const syncedPsBank = psBank || curV3?.paystack_bank_name || (syncedPsNum ? 'Wema Bank' : '');
          const syncedPsName =
            (psNum ? psName : curV3?.paystack_account_name) ||
            `NAZNET - ${(syncedName || 'USER').toUpperCase()}`;

          const syncedUserSnapshot = {
            id: row.id,
            fullName: syncedName,
            email: syncedEmail,
            phoneNumber: syncedPhone,
            walletBalance: calculatedBal,
            walletId: resolvedWalletId,
            referralBalance: resolvedRefBal,
            totalReferralEarnings: resolvedRefBal,
            referralCode: ensuredRefCode,
            paystack_account_number: syncedPsNum,
            paystack_bank_name: syncedPsBank,
            paystack_account_name: syncedPsName,
            virtualAccountWema: {
              accountNumber: syncedPsNum,
              accountName: syncedPsName,
              bankName: syncedPsBank,
            },
            referredBy: row.referred_by || undefined,
            pin: resolvedPin || undefined,
            transactionPin: resolvedPin || undefined,
            hasPin,
            avatarUrl: syncedAvatar,
            isMerchant: merchantStatus.isMerchant,
            hasBusiness: merchantStatus.hasBusiness,
            role: merchantStatus.role,
            merchantId: merchantStatus.merchantId,
            shopName: merchantStatus.shopName,
            businessCategory: merchantStatus.businessCategory,
            cacRcNumber: merchantStatus.cacRcNumber,
            isFrozen: frozen,
            frozenReason,
            frozenAt,
            frozenBy,
            accountStatus,
          };

          localStorage.setItem('naznet_user', JSON.stringify(syncedUserSnapshot));
          localStorage.setItem('currentUser', JSON.stringify(syncedUserSnapshot));
          if (syncedPsNum) {
            localStorage.setItem('naznet_current_account_v3', syncedPsNum);
          }

          if (typeof window !== 'undefined') {
            (window as any).appState = (window as any).appState || {};
            (window as any).appState.currentUser = {
              ...syncedUserSnapshot,
              account: syncedPsNum,
              accountNumber: syncedPsNum,
              name: syncedName,
              phone: syncedPhone,
            };
            (window as any).appState.currentUserId = String(row.id);
            (window as any).appState.loggedInUser = (window as any).appState.currentUser;
            (window as any).appState.isLoggedIn = true;
          }

          if (curV3) {
            setCurrentUserV3({
              ...curV3,
              id: row.id,
              name: syncedName,
              fullName: syncedName,
              phone: syncedPhone,
              email: syncedEmail,
              accountNumber: syncedPsNum,
              account: syncedPsNum,
              paystack_account_number: syncedPsNum || undefined,
              paystack_bank_name: syncedPsBank || undefined,
              paystack_account_name: syncedPsName || undefined,
              balance: calculatedBal,
              pin: resolvedPin || '',
              avatar: syncedAvatar,
            });
          }
        } catch {}

        if (merchantStatus.merchantId) {
          repairUncreditedClaimedOrdersForShop({
            shopId: merchantStatus.merchantId,
            ownerId: row.id,
            shopName: merchantStatus.shopName || 'Shop',
          })
            .then((repairRes) => {
              if (repairRes.repairedCount > 0 && typeof window !== 'undefined') {
                window.dispatchEvent(
                  new CustomEvent('naznet_shop_wallet_repaired', { detail: repairRes })
                );
              }
            })
            .catch(() => {});
        }

        // Re-check freeze on every load: if frozen, kick user to Frozen Screen immediately
        if (frozen) {
          setCurrentScreen((prevScreen) =>
            prevScreen === 'admin' || prevScreen === 'staff_login' || prevScreen === 'auth'
              ? prevScreen
              : 'frozen'
          );
        } else {
          setCurrentScreen((prevScreen) => (prevScreen === 'frozen' ? 'home' : prevScreen));
        }
      }
    } catch (e) {
      console.warn('fetchSupabaseUserData warning:', e);
    }
  }, []);

  // Warm up / refresh Supabase PostgREST table schema cache on startup (READ-ONLY)
  useEffect(() => {
    const refreshSupabaseCache = async () => {
      try {
        await supabase.from('users').select().limit(1);
      } catch (err) {
        console.log('Supabase schema cache refresh:', err);
      }
    };
    refreshSupabaseCache();
    fetchSupabaseUserData();
  }, [fetchSupabaseUserData]);

  // Real-time PocketBase SSE listener scoped strictly to the signed-in user record (`users/{id}`)
  // and matching `transactions` records so balances, EasyBuy balance, and stars update instantly everywhere.
  useEffect(() => {
    if (!user.id || user.id.startsWith('user-ahmad') || !isValidUuid(String(user.id))) return;

    const targetUserId = String(user.id);
    let active = true;
    const unsubs: Array<() => void> = [];

    // 1. Direct PocketBase record subscription on `users/{id}`
    pb.collection('users')
      .subscribe(targetUserId, async (e) => {
        if (!active || !e?.record) return;
        const updated = e.record as Record<string, any>;
        const rtVer = Date.now();
        balanceVersionRef.current = rtVer;

        const hasRtVtu =
          updated.wallet_balance !== undefined &&
          updated.wallet_balance !== null &&
          updated.wallet_balance !== '' &&
          Number.isFinite(Number(updated.wallet_balance));
        const hasRtEasyBuy =
          updated.easybuy_balance !== undefined &&
          updated.easybuy_balance !== null &&
          updated.easybuy_balance !== '' &&
          Number.isFinite(Number(updated.easybuy_balance));
        const hasRtStars =
          updated.stars !== undefined &&
          updated.stars !== null &&
          Number.isFinite(Number(updated.stars)) &&
          Number(updated.stars) >= 1;

        const liveFrozen = isUserRowFrozen(updated);
        const liveFrozenReason = updated.frozen_reason ? String(updated.frozen_reason) : undefined;
        const liveAccountStatus = String(
          updated.account_status || (liveFrozen ? 'frozen' : 'active')
        ).toLowerCase();

        setUser((prev) => {
          if (String(prev.id) !== targetUserId) return prev;
          const nextPsNum = String(updated.paystack_account_number || prev.paystack_account_number || '').trim();
          const nextPsBank = String(updated.paystack_bank_name || prev.paystack_bank_name || '').trim();
          const nextPsName = String(updated.paystack_account_name || prev.paystack_account_name || '').trim();
          const nextVtu = hasRtVtu ? Math.max(0, Math.round(Number(updated.wallet_balance))) : prev.walletBalance;
          const nextEasyBuy = hasRtEasyBuy
            ? Math.max(0, Math.round(Number(updated.easybuy_balance)))
            : prev.easyBuyBalance;
          const nextStars = hasRtStars
            ? Math.max(1, Math.min(5, Math.floor(Number(updated.stars))))
            : prev.stars;
          const nextStarLevel = updated.star_level
            ? String(updated.star_level).trim()
            : prev.starLevel;
          return {
            ...prev,
            walletBalance: nextVtu,
            easyBuyBalance: nextEasyBuy,
            stars: nextStars,
            starLevel: nextStarLevel,
            qualifyingTxCount:
              updated.total_transactions !== undefined && Number.isFinite(Number(updated.total_transactions))
                ? Math.max(0, Math.floor(Number(updated.total_transactions)))
                : prev.qualifyingTxCount,
            balanceVersion: rtVer,
            saleCredit: prev.saleCredit
              ? {
                  ...prev.saleCredit,
                  ...(hasRtEasyBuy ? { easyBuyBalance: nextEasyBuy! } : {}),
                  ...(hasRtStars ? { stars: nextStars!, starLevel: nextStarLevel } : {}),
                  balanceVersion: rtVer,
                }
              : prev.saleCredit,
            referralBalance:
              updated.referral_balance !== undefined
                ? Number(updated.referral_balance)
                : prev.referralBalance,
            paystack_account_number: nextPsNum,
            paystack_bank_name: nextPsBank,
            paystack_account_name: nextPsName,
            virtualAccountWema: {
              accountNumber: nextPsNum,
              bankName: nextPsBank,
              accountName: nextPsName || prev.virtualAccountWema.accountName,
            },
            isFrozen: liveFrozen,
            frozenReason: liveFrozenReason,
            accountStatus: liveAccountStatus,
          };
        });

        // Also refetch canonical EasyBuy credit/orders summary when easybuy_balance or stars change
        if (hasRtEasyBuy || hasRtStars) {
          refreshSaleCredit().catch(() => {});
        }

        if (liveFrozen) {
          setCurrentScreen((prevScreen) =>
            prevScreen === 'admin' || prevScreen === 'staff_login' || prevScreen === 'auth'
              ? prevScreen
              : 'frozen'
          );
        } else {
          setCurrentScreen((prevScreen) => (prevScreen === 'frozen' ? 'home' : prevScreen));
        }
      })
      .then((unsub) => {
        if (!active) {
          try {
            unsub();
          } catch {}
        } else {
          unsubs.push(unsub);
        }
      })
      .catch(() => {
        // Fallback polling handled by user actions & pull-to-refresh
      });

    // 2. Listen to `transactions` events strictly filtered client-side to this user_id
    pb.collection('transactions')
      .subscribe('*', (e) => {
        if (!active || !e?.record) return;
        if (String(e.record.user_id || '') !== targetUserId) return;
        refreshAllBalancesFromServer({ force: true }).catch(() => {});
      })
      .then((unsub) => {
        if (!active) {
          try {
            unsub();
          } catch {}
        } else {
          unsubs.push(unsub);
        }
      })
      .catch(() => {});

    const handleMerchantUpdated = async () => {
      if (!active || !user.id) return;
      const merchantStatus = await fetchUserMerchantStatusFromSupabase(user.id);
      if (!active) return;
      setUser((prev) => ({
        ...prev,
        isMerchant: merchantStatus.isMerchant,
        hasBusiness: merchantStatus.hasBusiness,
        role: merchantStatus.role,
        merchantId: merchantStatus.merchantId,
        shopName: merchantStatus.shopName,
        businessCategory: merchantStatus.businessCategory,
        cacRcNumber: merchantStatus.cacRcNumber,
      }));
    };
    window.addEventListener('naznet_merchants_updated', handleMerchantUpdated);

    return () => {
      active = false;
      unsubs.forEach((fn) => {
        try {
          fn();
        } catch {}
      });
      window.removeEventListener('naznet_merchants_updated', handleMerchantUpdated);
    };
  }, [user.id, refreshAllBalancesFromServer, refreshSaleCredit]);

  // PocketBase Auth Login (Native pb.collection('users').authWithPassword)
  const loginWithSupabase = async (
    emailOrPhone: string,
    password?: string
  ): Promise<{ success: boolean; error?: string; user?: any; isFrozen?: boolean; frozenReason?: string }> => {
    setIsAuthLoading(true);
    try {
      const cleanInput = emailOrPhone.trim();
      const cleanPassword = password ? password.trim() : '';

      if (!cleanInput || !cleanPassword) {
        setIsAuthLoading(false);
        return { success: false, error: 'Please enter your email/phone and password.' };
      }

      // Authenticate natively with PocketBase users auth collection
      const pbAuth = await pbLoginWithPassword(cleanInput, cleanPassword);
      if (!pbAuth.success || !pbAuth.record) {
        setIsAuthLoading(false);
        return {
          success: false,
          error: pbAuth.error || 'Invalid email/phone or password.',
        };
      }

      const dbUser = pbAuth.record as any;

      const fullName = dbUser.full_name || dbUser.name || (dbUser.email ? String(dbUser.email).split('@')[0] : '') || 'Naznet Member';
      const userPin = String(dbUser.transaction_pin || dbUser.pin_hash || dbUser.pin || '').trim() || undefined;
      const hasPin = Boolean(userPin && userPin.length >= 4);
      const isFrozen = isUserRowFrozen(dbUser);
      const frozenReason = dbUser.frozen_reason ? String(dbUser.frozen_reason) : undefined;
      const accountStatus = String(dbUser.account_status || (isFrozen ? 'frozen' : 'active')).toLowerCase();

      const [calculatedLoginBalance, merchantStatus, accNum, userCode] = await Promise.all([
        fetchUserCalculatedBalance(dbUser.id),
        fetchUserMerchantStatusFromSupabase(dbUser.id),
        pbEnsureUniqueAccountNumber(dbUser),
        pbEnsureUniqueReferralCode(dbUser),
      ]);
      const isMerchant = merchantStatus.isMerchant;
      const liveRefEarnings = Math.max(
        Number(dbUser.referral_earnings ?? 0) || 0,
        Number(dbUser.referral_balance ?? 0) || 0
      );

      const rawLoginPsNum = String(dbUser.paystack_account_number || accNum || '').trim();
      const rawLoginPsBank = String(dbUser.paystack_bank_name || '').trim();
      const rawLoginPsName = String(dbUser.paystack_account_name || '').trim();
      const loginPsLegacy = isLegacyTestDva(rawLoginPsNum, rawLoginPsBank, rawLoginPsName);
      const loginPsNum = loginPsLegacy ? '' : rawLoginPsNum;
      const loginPsBank = loginPsLegacy ? '' : rawLoginPsBank || (loginPsNum ? 'Wema Bank' : '');
      const loginPsName = loginPsLegacy
        ? ''
        : rawLoginPsName || (loginPsNum ? `NAZNET - ${fullName.toUpperCase()}` : '');

      // Ensure returned dbUser carries normalized PIN, Paystack account & unique 6-digit referral_code
      const enrichedDbUser = {
        ...dbUser,
        paystack_account_number: loginPsNum,
        paystack_bank_name: loginPsBank,
        paystack_account_name: loginPsName,
        account_number: loginPsNum,
        virtual_account_number: loginPsNum,
        referral_code: userCode,
        referral_balance: liveRefEarnings,
        referral_earnings: liveRefEarnings,
        transaction_pin: userPin || '',
        pin_hash: userPin || '',
        pin: userPin || '',
      };

      const currentActive: User = {
        id: dbUser.id,
        fullName: fullName,
        phoneNumber: dbUser.phone,
        email: dbUser.email || `${dbUser.phone}@naznet.ng`,
        walletBalance: calculatedLoginBalance,
        walletId: loginPsNum ? `NAZ${loginPsNum.slice(-6)}` : `NAZ${String(dbUser.id).slice(-6).toUpperCase()}`,
        paystack_account_number: loginPsNum,
        paystack_bank_name: loginPsBank,
        paystack_account_name: loginPsName,
        paystackDVA: loginPsNum
          ? {
              bankName: loginPsBank || 'Wema Bank',
              accountNumber: loginPsNum,
              accountName: loginPsName,
              bankId: dbUser.paystack_bank_id ?? null,
            }
          : null,
        virtualAccountWema: {
          accountNumber: loginPsNum,
          accountName: loginPsName,
          bankName: loginPsBank,
        },
        referralCode: userCode,
        referralBalance: liveRefEarnings,
        totalReferralEarnings: liveRefEarnings,
        isVerified: true,
        hasMadeFirstPurchase: true,
        pin: userPin,
        transactionPin: userPin,
        hasPin: hasPin,
        avatarUrl: dbUser.avatar_url || undefined,
        isMerchant,
        hasBusiness: merchantStatus.hasBusiness,
        role: merchantStatus.role,
        merchantId: merchantStatus.merchantId,
        shopName: merchantStatus.shopName || dbUser.shop_name || undefined,
        businessCategory: merchantStatus.businessCategory,
        cacRcNumber: merchantStatus.cacRcNumber,
        isFrozen,
        frozenReason,
        frozenAt: dbUser.frozen_at ? String(dbUser.frozen_at) : undefined,
        frozenBy: dbUser.frozen_by ? String(dbUser.frozen_by) : undefined,
        accountStatus,
      };

      userRef.current = currentActive;
      setUser(currentActive);
      setSecuritySettings((prev) => ({
        ...prev,
        pinSet: hasPin,
        transactionPin: userPin || '',
      }));
      const userId = String(dbUser.id);
      try {
        localStorage.setItem('naznet_user', JSON.stringify(currentActive));
        localStorage.setItem('currentUser', JSON.stringify(currentActive));
        localStorage.setItem('naznet_session', userId);
        localStorage.setItem('naznet_user_id', userId);
        localStorage.setItem('naznet_user_email', currentActive.email);
        if (loginPsNum) {
          localStorage.setItem('naznet_current_account_v3', loginPsNum);
        }
        localStorage.setItem('naznet_current_phone_v3', dbUser.phone);
        localStorage.removeItem('naznet_user_is_merchant');
        localStorage.removeItem('naznet_active_merchant_id');

        const v3User: NaznetUserV3 = {
          id: dbUser.id,
          name: fullName,
          fullName: fullName,
          phone: dbUser.phone,
          email: dbUser.email,
          accountNumber: loginPsNum,
          account: loginPsNum,
          paystack_account_number: loginPsNum || undefined,
          paystack_bank_name: loginPsBank || undefined,
          paystack_account_name: loginPsName || undefined,
          balance: calculatedLoginBalance,
          referral: liveRefEarnings,
          referralCode: userCode,
          walletId: loginPsNum ? `NAZ${loginPsNum.slice(-6)}` : `NAZ${String(dbUser.id).slice(-6).toUpperCase()}`,
          password: dbUser.password,
          pin: userPin || '',
          avatar: dbUser.avatar_url || undefined,
          isMerchant,
          role: merchantStatus.role,
        };
        setCurrentUserV3(v3User);
      } catch {}

      if (typeof window !== 'undefined') {
        (window as any).appState = (window as any).appState || {};
        (window as any).appState.currentUser = {
          ...currentActive,
          account: accNum,
          accountNumber: accNum,
          name: fullName,
        };
        (window as any).appState.currentUserId = userId;
        (window as any).appState.loggedInUser = (window as any).appState.currentUser;
        (window as any).appState.isLoggedIn = true;
      }

      if (isFrozen) {
        setScreenHistory(['frozen']);
        setCurrentScreen('frozen');
        setIsAuthLoading(false);
        return {
          success: true,
          isFrozen: true,
          frozenReason,
          user: dbUser,
        };
      }

      // Migrate any legacy localStorage orders safely to Supabase with buyer_id = dbUser.id, then clear localStorage
      await migrateLocalStorageOrdersToSupabase({
        id: String(dbUser.id),
        phone: dbUser.phone,
      });

      // Load isolated transactions strictly from Supabase orders table
      await fetchUserTransactionsFromSupabase(String(dbUser.id), dbUser.phone);

      window.dispatchEvent(new CustomEvent('naznet_users_updated', { detail: currentActive }));
      window.dispatchEvent(new CustomEvent('naznet_market_orders_updated'));
      window.dispatchEvent(new CustomEvent('naznet_market_cart_updated'));
      window.dispatchEvent(new CustomEvent('naznet_market_wishlist_updated'));

      setIsAuthLoading(false);
      return { success: true, isFrozen: false, user: enrichedDbUser };
    } catch (err: unknown) {
      console.log('Login exception:', err);
      setIsAuthLoading(false);
      return { success: false, error: 'Wrong phone/email or password' };
    } finally {
      setIsAuthLoading(false);
    }
  };

  // Supabase Reset Password
  const resetPasswordWithSupabase = async (
    email: string,
    newPassword: string
  ): Promise<{ success: boolean; error?: string }> => {
    setIsAuthLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      // Check if email exists in public.users table
      const { data: existingUser, error: fetchErr } = await supabase
        .from('users')
        .select('id, email')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (fetchErr) {
        console.log('Supabase check user error for password reset:', fetchErr);
        setIsAuthLoading(false);
        return { success: false, error: fetchErr.message };
      }

      if (!existingUser) {
        setIsAuthLoading(false);
        return { success: false, error: 'Email not found' };
      }

      // Update password for user
      const { error: updateErr } = await supabase
        .from('users')
        .update({ password: newPassword })
        .eq('email', cleanEmail);

      if (updateErr) {
        console.log('Supabase update password error:', updateErr);
        setIsAuthLoading(false);
        return { success: false, error: updateErr.message };
      }

      setIsAuthLoading(false);
      return { success: true };
    } catch (err: unknown) {
      console.log('Supabase reset password exception:', err);
      setIsAuthLoading(false);
      const msg = err instanceof Error ? err.message : 'Password reset failed';
      return { success: false, error: msg };
    }
  };

  // STEP 1: Send OTP to User Email using EmailJS
  const sendPasswordResetOtp = async (
    email: string
  ): Promise<{ success: boolean; otp?: string; error?: string; emailSent?: boolean }> => {
    setIsAuthLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      // 1. Check if email exists in public.users table
      const { data: existingUser, error: fetchErr } = await supabase
        .from('users')
        .select('id, email')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (fetchErr) {
        console.log('Supabase check email error:', fetchErr);
        setIsAuthLoading(false);
        return { success: false, error: fetchErr.message };
      }

      if (!existingUser) {
        setIsAuthLoading(false);
        return { success: false, error: 'Email not found' };
      }

      // 2. Generate 6-digit OTP and send via EmailJS (service_6voiadd, template_l5ce2xw, 35cxBEoLIzh5GeuKj)
      const res = await sendEmailJsOtp(cleanEmail);

      // Also trigger Supabase auth signInWithOtp in background as additional delivery channel
      try {
        await supabase.auth.signInWithOtp({
          email: cleanEmail,
          options: {
            shouldCreateUser: false,
          },
        });
      } catch (authErr) {
        console.log('Supabase signInWithOtp secondary dispatch:', authErr);
      }

      setIsAuthLoading(false);
      return {
        success: res.success,
        otp: res.otp,
        error: res.error,
        emailSent: res.success,
      };
    } catch (err: unknown) {
      console.log('Supabase sendPasswordResetOtp exception:', err);
      setIsAuthLoading(false);
      const msg = err instanceof Error ? err.message : 'Failed to send OTP';
      return { success: false, error: msg };
    }
  };

  // Direct sendOTP function that uses EmailJS
  const sendOTP = async (
    email: string
  ): Promise<{ success: boolean; otp?: string; error?: string; message?: string }> => {
    setIsAuthLoading(true);
    try {
      const res = await sendEmailJsOtp(email);
      setIsAuthLoading(false);
      return res;
    } catch (err: unknown) {
      setIsAuthLoading(false);
      const msg = err instanceof Error ? err.message : 'Failed to send OTP';
      return { success: false, error: msg };
    }
  };

  // STEP 2: Verify OTP and Reset Password
  const verifyOtpAndResetPassword = async (
    email: string,
    enteredOtp: string,
    newPassword: string
  ): Promise<{ success: boolean; error?: string }> => {
    setIsAuthLoading(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      const cleanOtp = enteredOtp.trim();

      // 1. Fetch user record
      const { data: user, error: fetchErr } = await supabase
        .from('users')
        .select('*')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (fetchErr) {
        console.log('Supabase check user for OTP verification error:', fetchErr);
        setIsAuthLoading(false);
        return { success: false, error: fetchErr.message };
      }

      if (!user) {
        setIsAuthLoading(false);
        return { success: false, error: 'User record not found' };
      }

      // 2. Check OTP & Expiry (from DB column or fallback session)
      let isOtpValid = false;
      const now = Date.now();

      if (user.otp_code && String(user.otp_code).trim() === cleanOtp) {
        const expiresTime = user.otp_expires_at ? new Date(user.otp_expires_at).getTime() : now + 60000;
        if (expiresTime >= now) {
          isOtpValid = true;
        }
      }

      if (!isOtpValid) {
        // Check localStorage and session fallback
        try {
          const localOtp = localStorage.getItem("naznet_otp");
          const localEmail = localStorage.getItem("naznet_otp_email");
          if (localOtp && localOtp === cleanOtp && (!localEmail || localEmail === cleanEmail)) {
            isOtpValid = true;
          }
        } catch {
          // ignore
        }

        if (!isOtpValid) {
          try {
            const cached = sessionStorage.getItem(`naznet_otp_${cleanEmail}`);
            if (cached) {
              const parsed = JSON.parse(cached);
              if (parsed.otp === cleanOtp && parsed.expiresAt >= now) {
                isOtpValid = true;
              }
            }
          } catch {
            // ignore
          }
        }
      }

      if (!isOtpValid) {
        setIsAuthLoading(false);
        return { success: false, error: 'Invalid or expired OTP' };
      }

      // 3. Update password and clear OTP
      try {
        await supabase
          .from('users')
          .update({
            password: newPassword,
            otp_code: null,
            otp_expires_at: null,
          })
          .eq('email', cleanEmail);
      } catch {
        // Fallback if otp columns don't exist
        await supabase
          .from('users')
          .update({
            password: newPassword,
          })
          .eq('email', cleanEmail);
      }

      try {
        localStorage.removeItem("naznet_otp");
        localStorage.removeItem("naznet_otp_email");
        sessionStorage.removeItem(`naznet_otp_${cleanEmail}`);
      } catch {
        // ignore
      }

      setIsAuthLoading(false);
      return { success: true };
    } catch (err: unknown) {
      console.log('Supabase verifyOtpAndResetPassword exception:', err);
      setIsAuthLoading(false);
      const msg = err instanceof Error ? err.message : 'Password reset failed';
      return { success: false, error: msg };
    }
  };

  // B. SIGNUP - NEW ACCOUNT IN POCKETBASE AUTH COLLECTION (ZERO BALANCE)
  const registerWithSupabase = async (params: {
    email: string;
    password?: string;
    fullName: string;
    phone: string;
    referredBy?: string;
  }): Promise<{ success: boolean; user?: NaznetUserV3; error?: string; message?: string }> => {
    setIsAuthLoading(true);
    try {
      const res = await registerUser({
        fullName: params.fullName,
        email: params.email,
        phone: params.phone,
        password: params.password,
        referredBy: params.referredBy,
      });

      if (!res.success) {
        setIsAuthLoading(false);
        return res;
      }

      if (res.user) {
        const u = res.user;
        const regPsNum = String(u.paystack_account_number || '').trim();
        const regPsBank = String(u.paystack_bank_name || (regPsNum ? 'Wema Bank' : '')).trim();
        const regPsName = String(
          u.paystack_account_name || `NAZNET - ${(u.fullName || u.name).toUpperCase()}`
        ).trim();
        const newUserObj: User = {
          id: String(u.id || u.phone),
          fullName: u.fullName || u.name,
          phoneNumber: u.phone,
          email: u.email || '',
          walletBalance: 0,
          walletId: regPsNum ? `NAZ${regPsNum.slice(-6)}` : `NAZ${String(u.id || '').slice(-6).toUpperCase()}`,
          paystack_account_number: regPsNum,
          paystack_bank_name: regPsBank,
          paystack_account_name: regPsName,
          virtualAccountWema: {
            accountNumber: regPsNum,
            accountName: regPsName,
            bankName: regPsBank,
          },
          referralCode: u.referralCode || '',
          referredBy: params.referredBy || undefined,
          referralBalance: 0,
          totalReferralEarnings: 0,
          isVerified: true,
          hasMadeFirstPurchase: false,
          pin: undefined,
          transactionPin: undefined,
          hasPin: false,
        };
        userRef.current = newUserObj;
        setUser(newUserObj);
        try {
          localStorage.setItem('naznet_user', JSON.stringify(newUserObj));
          localStorage.setItem('currentUser', JSON.stringify(newUserObj));
        } catch {}
      }

      setIsAuthLoading(false);
      return res;
    } catch (err: unknown) {
      console.error('[registerWithPocketBase] Exception caught:', err);
      setIsAuthLoading(false);
      const msg = err instanceof Error ? err.message : 'Registration failed';
      return { success: false, error: msg };
    } finally {
      setIsAuthLoading(false);
    }
  };

  // Logout - Targeted purge of user session
  const logoutFromSupabase = async () => {
    const userKeys = [
      'naznet_user',
      'currentUser',
      'naznet_session',
      'naznet_user_id',
      'naznet_user_email',
      'naznet_current_account_v3',
      'naznet_current_phone_v3',
      'naznet_current_user_v3',
      'naznet_current_user_obj',
      'naznet_current_user',
      'naznet_user_is_merchant',
      'naznet_active_merchant_id',
      'naznet_market_orders',
      'naznet_tx_pin',
      'referralCode',
    ];
    userKeys.forEach((k) => localStorage.removeItem(k));
    sessionStorage.clear();

    if (typeof window !== 'undefined') {
      (window as any).appState = (window as any).appState || {};
      (window as any).appState.currentUser = null;
      (window as any).appState.currentUserId = null;
      (window as any).appState.loggedInUser = null;
      (window as any).appState.isLoggedIn = false;
      (window as any).appState.myWishlist = [];
      (window as any).appState.cart = [];
      window.dispatchEvent(new CustomEvent('naznet_market_cart_updated'));
      window.dispatchEvent(new CustomEvent('naznet_market_wishlist_updated'));
      window.dispatchEvent(new CustomEvent('naznet_auth_logout'));
    }
    try {
      pbLogout();
      await supabase.auth.signOut();
    } catch {
      // ignore
    }
    userRef.current = EMPTY_GUEST_USER;
    setUser(EMPTY_GUEST_USER);
    setReferrals([]);
    setTransactions([]);
    setLastTransaction(null);
    setAuthMode('login');
    try {
      sessionStorage.setItem('naznet_auth_tab', 'login');
    } catch {}
    replaceBrowserPath('/login');
    setCurrentScreen('auth');
    setScreenHistory(['auth']);
    window.dispatchEvent(new CustomEvent('naznet_users_updated'));
  };

  // Keep local UI session strictly aligned with the PocketBase auth token.
  const logoutFromSupabaseRef = useRef(logoutFromSupabase);
  logoutFromSupabaseRef.current = logoutFromSupabase;
  const handlingAuthExpiryRef = useRef(false);

  useEffect(() => {
    const handleAuthExpired = () => {
      if (handlingAuthExpiryRef.current) return;
      handlingAuthExpiryRef.current = true;
      Promise.resolve(logoutFromSupabaseRef.current()).finally(() => {
        setTimeout(() => {
          handlingAuthExpiryRef.current = false;
        }, 1200);
      });
    };
    window.addEventListener('naznet_auth_expired', handleAuthExpired);
    return () => {
      window.removeEventListener('naznet_auth_expired', handleAuthExpired);
    };
  }, []);

  useEffect(() => {
    const activeId = String(user?.id || '').trim();
    const nonCustomerScreens = [
      'auth',
      'splash',
      'admin',
      'admin_migration',
      'staff_login',
      'staff_dashboard',
      'easybuy_staff_login',
    ];
    if (!activeId || nonCustomerScreens.includes(currentScreen) || isAuthLoading) return;

    let cancelled = false;
    const ensureLivePbSession = async () => {
      let token = String(pb?.authStore?.token || '').trim();
      if (!token) {
        try {
          const raw = window.localStorage.getItem('pocketbase_auth');
          if (raw) {
            const parsed = JSON.parse(raw) as { token?: string; record?: any; model?: any };
            const storedToken = String(parsed?.token || '').trim();
            if (storedToken) {
              pb.authStore.save(storedToken, parsed?.record || parsed?.model || null);
              token = storedToken;
            }
          }
        } catch {
          // ignore storage parse failure
        }
      }

      if (!token) {
        if (!cancelled && !handlingAuthExpiryRef.current) {
          handlingAuthExpiryRef.current = true;
          Promise.resolve(logoutFromSupabaseRef.current()).finally(() => {
            setTimeout(() => {
              handlingAuthExpiryRef.current = false;
            }, 1200);
          });
        }
        return;
      }

      let needsRefresh = !pb.authStore.isValid;
      if (!needsRefresh) {
        try {
          const parts = token.split('.');
          if (parts.length === 3) {
            const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
            const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
            const payload = JSON.parse(atob(padded)) as { exp?: number };
            if (typeof payload?.exp === 'number') {
              needsRefresh = payload.exp <= Math.floor(Date.now() / 1000) + 10 * 60;
            }
          }
        } catch {
          needsRefresh = true;
        }
      }

      if (!needsRefresh) return;

      try {
        await runPbRequest((client) => client.collection('users').authRefresh());
      } catch (err: any) {
        const status = Number(err?.status ?? 0);
        if (!cancelled && (status === 401 || status === 403) && !handlingAuthExpiryRef.current) {
          handlingAuthExpiryRef.current = true;
          Promise.resolve(logoutFromSupabaseRef.current()).finally(() => {
            setTimeout(() => {
              handlingAuthExpiryRef.current = false;
            }, 1200);
          });
        }
      }
    };

    ensureLivePbSession();
    return () => {
      cancelled = true;
    };
  }, [user?.id, currentScreen, isAuthLoading]);

  // Profile update
  const updateUserProfile = async (data: {
    fullName?: string;
    email?: string;
    phoneNumber?: string;
    avatarUrl?: string;
  }): Promise<{ success: boolean; error?: string }> => {
    setIsAuthLoading(true);
    try {
      const updated: User = {
        ...user,
        fullName: data.fullName?.trim() || user.fullName,
        email: data.email?.trim().toLowerCase() || user.email,
        phoneNumber: data.phoneNumber?.trim() || user.phoneNumber,
        avatarUrl: data.avatarUrl !== undefined ? data.avatarUrl : user.avatarUrl,
      };
      setUser(updated);
      try {
        localStorage.setItem('naznet_user', JSON.stringify(updated));
      } catch {}

      try {
        const pbPayload: Record<string, any> = {
          name: updated.fullName,
          full_name: updated.fullName,
          email: updated.email,
          phone: updated.phoneNumber,
        };
        if (updated.avatarUrl) {
          pbPayload.avatar_url = updated.avatarUrl;
        }
        await supabase
          .from('users')
          .update(pbPayload)
          .eq('email', user.email.trim().toLowerCase());
      } catch (err) {
        console.warn('PocketBase profile update note:', err);
      }

      setIsAuthLoading(false);
      return { success: true };
    } catch (err: any) {
      setIsAuthLoading(false);
      return { success: false, error: err?.message || 'Failed to update profile' };
    }
  };

  // Change Password (PocketBase native auth password update)
  const changePassword = async (
    oldPassword: string,
    newPassword: string
  ): Promise<{ success: boolean; error?: string }> => {
    setIsAuthLoading(true);
    try {
      const cleanOld = oldPassword.trim();
      const cleanNew = newPassword.trim();
      if (cleanNew.length < 8) {
        setIsAuthLoading(false);
        return { success: false, error: 'New password must be at least 8 characters' };
      }

      const targetId = String(user.id || '').trim();
      if (!targetId) {
        setIsAuthLoading(false);
        return { success: false, error: 'Please sign in again before changing your password' };
      }

      await runPbRequest((client) =>
        client.collection('users').update(targetId, {
          oldPassword: cleanOld,
          password: cleanNew,
          passwordConfirm: cleanNew,
        })
      );

      // Refresh PocketBase auth session with the new password
      if (user.email) {
        try {
          await pbLoginWithPassword(user.email, cleanNew);
        } catch {
          // non-fatal
        }
      }

      setIsAuthLoading(false);
      return { success: true };
    } catch (err: any) {
      setIsAuthLoading(false);
      const pbMsg =
        err?.response?.data?.oldPassword?.message ||
        err?.response?.data?.password?.message ||
        err?.response?.message ||
        err?.message ||
        'Failed to update password';
      return { success: false, error: pbMsg };
    }
  };

  // Bank Accounts management
  const addBankAccount = (bank: {
    bankName: string;
    accountNumber: string;
    accountName: string;
    isDefault?: boolean;
  }) => {
    const newBank: BankAccount = {
      id: 'bank-' + Date.now(),
      bankName: bank.bankName,
      accountNumber: bank.accountNumber,
      accountName: bank.accountName,
      isDefault: bank.isDefault || savedBankAccounts.length === 0,
    };
    setSavedBankAccounts((prev) => {
      let updated = [...prev];
      if (newBank.isDefault) {
        updated = updated.map((b) => ({ ...b, isDefault: false }));
      }
      updated.push(newBank);
      try {
        localStorage.setItem('naznet_bank_accounts', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  const deleteBankAccount = (id: string) => {
    setSavedBankAccounts((prev) => {
      const updated = prev.filter((b) => b.id !== id);
      if (updated.length > 0 && !updated.some((b) => b.isDefault)) {
        updated[0].isDefault = true;
      }
      try {
        localStorage.setItem('naznet_bank_accounts', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  const setDefaultBankAccount = (id: string) => {
    setSavedBankAccounts((prev) => {
      const updated = prev.map((b) => ({
        ...b,
        isDefault: b.id === id,
      }));
      try {
        localStorage.setItem('naznet_bank_accounts', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  // Security (PIN & Biometrics) - Persist PIN to PocketBase users collection via PATCH
  const setTransactionPin = async (
    pin: string,
    options?: { skipRemoteWrite?: boolean; savedRecord?: any }
  ): Promise<boolean> => {
    const cleanPin = String(pin || '').trim();
    if (!/^\d{4}$/.test(cleanPin)) return false;

    let savedRecord = options?.savedRecord;
    if (!options?.skipRemoteWrite) {
      const authRec = pbGetCurrentAuthRecord();
      const targetId =
        authRec?.id ||
        (user.id && user.id !== 'guest' ? user.id : '') ||
        localStorage.getItem('naznet_user_id') ||
        localStorage.getItem('naznet_session') ||
        '';

      const pbRes = await pbUpdateUserPin(targetId || undefined, cleanPin);
      if (!pbRes.success) {
        console.warn('[setTransactionPin] PocketBase PIN save pending:', pbRes.error);
        return false;
      }
      savedRecord = pbRes.record;
    }

    const persistedPsNum = String(savedRecord?.paystack_account_number || '').trim();
    const persistedPsBank = String(savedRecord?.paystack_bank_name || '').trim();
    const persistedPsName = String(savedRecord?.paystack_account_name || '').trim();

    try {
      setUser((prev) => {
        const nextAcc = persistedPsNum || prev.paystack_account_number || '';
        const nextBank = persistedPsBank || prev.paystack_bank_name || '';
        const nextName = persistedPsName || prev.paystack_account_name || prev.virtualAccountWema.accountName;
        const nextUser: User = {
          ...prev,
          pin: cleanPin,
          transactionPin: cleanPin,
          hasPin: true,
          paystack_account_number: nextAcc,
          paystack_bank_name: nextBank,
          paystack_account_name: nextName,
          virtualAccountWema: {
            accountNumber: nextAcc,
            bankName: nextBank,
            accountName: nextName,
          },
        };
        try {
          localStorage.setItem('naznet_user', JSON.stringify(nextUser));
          localStorage.setItem('currentUser', JSON.stringify(nextUser));
          if (nextAcc) {
            localStorage.setItem('naznet_current_account_v3', nextAcc);
          }
        } catch {}
        return nextUser;
      });
      const curV3 = getCurrentV3();
      if (curV3) {
        const nextAcc = persistedPsNum || curV3.paystack_account_number || '';
        setCurrentUserV3({
          ...curV3,
          pin: cleanPin,
          accountNumber: nextAcc,
          account: nextAcc,
          paystack_account_number: nextAcc || undefined,
          paystack_bank_name: persistedPsBank || curV3.paystack_bank_name,
          paystack_account_name: persistedPsName || curV3.paystack_account_name,
        });
      }
      if (typeof window !== 'undefined' && (window as any).appState?.currentUser) {
        (window as any).appState.currentUser.pin = cleanPin;
        (window as any).appState.currentUser.transactionPin = cleanPin;
        (window as any).appState.currentUser.hasPin = true;
        if (persistedPsNum) {
          (window as any).appState.currentUser.account = persistedPsNum;
          (window as any).appState.currentUser.accountNumber = persistedPsNum;
          (window as any).appState.currentUser.paystack_account_number = persistedPsNum;
          if (persistedPsBank) (window as any).appState.currentUser.paystack_bank_name = persistedPsBank;
          if (persistedPsName) (window as any).appState.currentUser.paystack_account_name = persistedPsName;
        }
      }
      setSecuritySettings((prev) => ({ ...prev, pinSet: true, transactionPin: cleanPin }));
      return true;
    } catch {
      return false;
    }
  };

  const toggleBiometrics = (enabled: boolean) => {
    try {
      localStorage.setItem('naznet_biometrics_enabled', String(enabled));
      setSecuritySettings((prev) => ({ ...prev, biometricsEnabled: enabled }));
    } catch {}
  };

  // Notification Preferences
  const updateNotificationSettings = (settings: Partial<NotificationSettings>) => {
    setNotificationSettings((prev) => {
      const updated = { ...prev, ...settings };
      try {
        localStorage.setItem('naznet_notification_prefs', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  const navigateTo = (screen: ScreenId) => {
    const activeUser = userRef.current;
    const guard = guardScreenAccess(screen, activeUser);
    if (!guard.allowed) {
      if (guard.forceLoginMode) {
        setAuthMode('login');
      }
      if (guard.replacePath) {
        replaceBrowserPath(guard.replacePath);
      }
      const target = guard.redirectTo || 'auth';
      setScreenHistory([target]);
      setCurrentScreen(target);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const publicOrAdminScreens: ScreenId[] = ['auth', 'splash', 'staff_login', 'admin', 'frozen'];
    if (!publicOrAdminScreens.includes(screen)) {
      if (activeUser.isFrozen) {
        setScreenHistory(['frozen']);
        setCurrentScreen('frozen');
        return;
      }
      // Re-check live is_frozen status in PocketBase on every screen load
      const checkId = activeUser.id || activeUser.phoneNumber || activeUser.email;
      if (checkId) {
        fetchUserFreezeStatusFromSupabase(checkId).then((status) => {
          if (status.isFrozen) {
            setUser((prev) => ({
              ...prev,
              isFrozen: true,
              frozenReason: status.frozenReason || prev.frozenReason,
              accountStatus: 'frozen',
            }));
            setScreenHistory(['frozen']);
            setCurrentScreen('frozen');
          }
        });
      }
    }

    setScreenHistory((prev) => [...prev, screen]);
    setCurrentScreen(screen);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goBack = () => {
    if (screenHistory.length > 1) {
      const nextHistory = [...screenHistory];
      nextHistory.pop();
      const previous = nextHistory[nextHistory.length - 1];
      const guard = guardScreenAccess(previous, userRef.current);
      if (!guard.allowed) {
        setAuthMode('login');
        replaceBrowserPath('/login');
        setScreenHistory(['auth']);
        setCurrentScreen('auth');
        return;
      }
      setScreenHistory(nextHistory);
      setCurrentScreen(previous);
    } else {
      navigateTo('home');
    }
  };

  const toggleBalanceVisibility = () => {
    setIsBalanceHidden((prev) => !prev);
  };

  const generateReference = (prefix = 'NAZN') => {
    const timestamp = Date.now().toString().slice(-6);
    const random = Math.floor(1000 + Math.random() * 9000);
    return `${prefix}${timestamp}${random}`;
  };

  const getCurrentFormattedDate = () => {
    const date = new Date();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const month = months[date.getMonth()];
    const day = date.getDate();
    const year = date.getFullYear();
    let hours = date.getHours();
    const minutes = date.getMinutes().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    return `${month} ${day}, ${year} • ${hours}:${minutes} ${ampm}`;
  };

  // Helper to resolve real Supabase user UUID
  const resolveSupabaseUserId = async (): Promise<{ id: string; phone?: string } | null> => {
    const currentUserId = user.id;
    const isUuid = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i.test(currentUserId);
    if (isUuid) {
      return { id: currentUserId, phone: user.phoneNumber };
    }
    const targetPhone = user.phoneNumber || (user as any).phone || getCurrentNaznetUser().phone || '';
    const targetEmail = user.email || '';
    if (targetPhone || targetEmail) {
      const filter = targetPhone && targetEmail
        ? `phone.eq.${targetPhone},email.eq.${targetEmail.toLowerCase()}`
        : targetPhone ? `phone.eq.${targetPhone}` : `email.eq.${targetEmail.toLowerCase()}`;
      const { data } = await supabase.from('users').select('id, phone').or(filter).maybeSingle();
      if (data?.id) {
        return { id: data.id, phone: data.phone || targetPhone };
      }
    }
    // Fallback: lookup first user from supabase
    const { data: firstUser } = await supabase.from('users').select('id, phone').limit(1).maybeSingle();
    if (firstUser?.id) {
      return { id: firstUser.id, phone: firstUser.phone };
    }
    return null;
  };

  // Helper to record deposit in Supabase transactions table WITH STRICT IDEMPOTENCY
  const recordDepositInSupabase = async (
    amount: number,
    reference: string,
    methodTitle: string,
    details?: string
  ): Promise<{
    success: boolean;
    alreadyCredited?: boolean;
    needsAdminAuth?: boolean;
    calculatedBalance?: number;
    userId?: string;
    error?: string;
  }> => {
    if (!reference) {
      return { success: false, error: 'Missing deposit reference' };
    }

    // In-memory lock to prevent double-invocation in rapid callbacks
    if (processedDepositRefs.current.has(reference)) {
      return { success: false, alreadyCredited: true };
    }
    processedDepositRefs.current.add(reference);

    try {
      const resolved = await resolveSupabaseUserId();
      if (!resolved?.id) {
        processedDepositRefs.current.delete(reference);
        return { success: false, error: 'User not found in database' };
      }

      const freezeCheck = await fetchUserFreezeStatusFromSupabase(resolved.id);
      if (freezeCheck.isFrozen) {
        processedDepositRefs.current.delete(reference);
        const reason = freezeCheck.frozenReason || 'Account frozen by Admin.';
        setUser((prev) => ({
          ...prev,
          isFrozen: true,
          frozenReason: reason,
          frozenAt: freezeCheck.frozenAt || undefined,
          frozenBy: freezeCheck.frozenBy || undefined,
          accountStatus: 'frozen',
        }));
        setCurrentScreen('frozen');
        return { success: false, error: `Account Frozen: ${reason}` };
      }

      // IDEMPOTENCY CHECK IN SUPABASE BEFORE INSERTING
      const { data: existing } = await supabase
        .from('transactions')
        .select('id')
        .eq('reference', reference)
        .maybeSingle();

      if (existing) {
        const freshBal = await fetchUserCalculatedBalance(resolved.id);
        return { success: false, alreadyCredited: true, calculatedBalance: freshBal, userId: resolved.id };
      }

      // Insert ONE completed deposit row
      const depositPayload = {
        user_id: resolved.id,
        user_phone: resolved.phone || user.phoneNumber || null,
        type: 'deposit',
        service: methodTitle,
        details: details || `Deposit via ${methodTitle}`,
        amount: amount,
        profit: 0,
        provider_cost: 0,
        status: 'completed',
        reference: reference,
      };

      let { error: txErr } = await supabase.from('transactions').insert(depositPayload);

      // If `transactions` collection does not exist in PocketBase yet (404), auto-create it and retry once
      if (
        txErr &&
        (Number(txErr.status) === 404 ||
          String(txErr.code) === '404' ||
          /missing or invalid collection/i.test(String(txErr.message || '')))
      ) {
        const ensureRes = await pbEnsureTransactionsCollection({ forceCheck: true });
        if (ensureRes.ready) {
          const retry = await supabase.from('transactions').insert(depositPayload);
          txErr = retry.error;
        } else if (ensureRes.needsAdminAuth) {
          processedDepositRefs.current.delete(reference);
          return {
            success: false,
            needsAdminAuth: true,
            error: 'Setting up wallet ledger...',
          };
        }
      }

      if (txErr) {
        processedDepositRefs.current.delete(reference);
        console.warn('Deposit insert into transactions note:', txErr.message);
        return { success: false, error: txErr.message };
      }

      // Refetch canonical balance from the server (never patch users.wallet_balance from client math)
      const serverSnap = await refreshAllBalancesFromServer({ force: true });
      const calculatedBalance =
        serverSnap?.vtuBalance ?? (await fetchUserCalculatedBalance(resolved.id));

      return { success: true, calculatedBalance, userId: resolved.id };
    } catch (err: any) {
      processedDepositRefs.current.delete(reference);
      console.error('Error recording deposit in Supabase:', err);
      return { success: false, error: err?.message || 'Database error' };
    }
  };

  // Helper to sync balance updates directly to Supabase public.users
  const syncSupabaseBalance = (newWalletBalance?: number, newRefBalance?: number) => {
    if (!user.id || user.id.startsWith('user-ahmad')) return;
    const updates: Record<string, number> = {};
    if (newWalletBalance !== undefined) updates.wallet_balance = newWalletBalance;
    if (newRefBalance !== undefined) {
      updates.referral_balance = newRefBalance;
      updates.referral_earnings = newRefBalance;
    }

    supabase
      .from('users')
      .update(updates)
      .eq('id', user.id)
      .then(({ error }) => {
        if (error) console.warn('Supabase sync note:', error.message);
      });
  };

  // Check referral bonus trigger if this is a first purchase by a referred account
  // Updates referrer in Supabase (NEVER credits on deposit alone)
  const checkFirstPurchaseReferralBonus = async () => {
    qualifyReferralOnFirstPurchase(
      user.id,
      referralSettings.amount_per_referral,
      referralSettings.is_active
    );
    await qualifyReferralAfterSaleInSupabase(user.id);
  };

  // UNIFIED TRANSACTION EXECUTOR (SINGLE SOURCE OF TRUTH + NEVER ADDS TO BALANCE):
  // 1. Resolves user in Supabase and checks calculated balance from transactions/user_balance view
  // 2. If balance < amount -> alerts "Insufficient balance" and stops
  // 3. Inserts ONLY ONE sale row into transactions with status='completed' and ref='BUY-' + Date.now()
  // 4. Re-fetches balance from transactions/user_balance view (automatically goes DOWN!)
  // 5. Updates React state & local cache strictly with fresh calculated balance (NO client math)
  const executeUnifiedTransaction = async (params: {
    type: 'data' | 'airtime' | 'electricity' | 'water' | 'exam' | 'cable' | 'transfer' | 'bank_transfer' | 'fund_wallet' | string;
    amount: number;
    network?: string;
    plan?: string;
    phone?: string;
    service?: string;
    title?: string;
    details?: string;
    token?: string;
    profit?: number;
    providerCost?: number;
  }): Promise<{ success: boolean; transaction?: Transaction; error?: string }> => {
    if (isProcessingTxRef.current) {
      return { success: false, error: 'A transaction is already in progress. Please wait.' };
    }
    isProcessingTxRef.current = true;

    try {
      // 1. Resolve current user in Supabase
      let currentUserId = user.id;
      let dbUser: any = null;

      const isUuid = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i.test(currentUserId);
      if (isUuid) {
        const { data } = await supabase.from('users').select('*').eq('id', currentUserId).maybeSingle();
        dbUser = data;
      }

      if (!dbUser) {
        const targetPhone = user.phoneNumber || (user as any).phone || getCurrentNaznetUser().phone || '';
        const targetEmail = user.email || '';
        if (targetPhone || targetEmail) {
          const filter = targetPhone && targetEmail
            ? `phone.eq.${targetPhone},email.eq.${targetEmail.toLowerCase()}`
            : targetPhone ? `phone.eq.${targetPhone}` : `email.eq.${targetEmail.toLowerCase()}`;
          const { data } = await supabase.from('users').select('*').or(filter).maybeSingle();
          dbUser = data;
        }
      }

      if (!dbUser && isUuid) {
        dbUser = { id: currentUserId, phone: user.phoneNumber };
      }

      if (!dbUser?.id) {
        return { success: false, error: 'User account not found. Please log in again.' };
      }

      // 1b. Enforce Freeze check directly from PocketBase (blocks Buy Data, Airtime, Bills, Exam, Cable)
      if (isUserRowFrozen(dbUser)) {
        const reason = dbUser.frozen_reason ? String(dbUser.frozen_reason) : 'Policy violation';
        setUser((prev) => ({
          ...prev,
          isFrozen: true,
          frozenReason: reason,
          accountStatus: 'frozen',
        }));
        setCurrentScreen('frozen');
        return { success: false, error: `Account Frozen (${reason})` };
      }

      // 2. Check balance strictly from transactions/users DB (NEVER trust client balance, block ₦0 or insufficient)
      const currentBalance = await fetchUserCalculatedBalance(dbUser.id);
      if (currentBalance <= 0 || currentBalance < params.amount) {
        setUser((prev) => ({ ...prev, walletBalance: Math.max(0, currentBalance) }));
        return {
          success: false,
          error: `Insufficient balance - Fund Wallet (Balance: ₦${Math.max(0, currentBalance).toLocaleString()}, Price: ₦${params.amount.toLocaleString()})`,
        };
      }

      // 3. Insert ONLY ONE purchase debit row into transactions table (connected to unified Naznet wallet)
      const now = new Date();
      const nowIso = now.toISOString();
      const nowDateFormatted = now.toLocaleString('en-NG', {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
      const ref = isQualifyingPurchaseType(params.type)
        ? generateNaznetVtuTransactionId()
        : `BUY-${Date.now()}`;
      const calculatedProfit = params.profit !== undefined ? params.profit : Math.round(params.amount * 0.15);
      const providerCost = params.providerCost !== undefined ? params.providerCost : Math.max(0, params.amount - calculatedProfit);
      const serviceName = params.service || `${params.network || ''} ${params.plan || params.type}`.trim();
      const txDetails = params.details || params.plan || `${params.type} purchase`;

      const txPayload: any = {
        user_id: dbUser.id,
        user_phone: params.phone || user.phoneNumber || dbUser.phone || null,
        type: 'purchase',
        service: serviceName,
        details: txDetails,
        amount: params.amount,
        profit: calculatedProfit,
        provider_cost: providerCost,
        status: 'success',
        method: 'Naznet Wallet',
        reference: ref,
        metadata: {
          method: 'Naznet Wallet',
          is_test_mode: false,
          service_category: params.type,
        },
        created_at: nowIso,
      };

      let insertErr = (await supabase.from('transactions').insert(txPayload)).error;
      if (insertErr) {
        // Retry once on transient failure
        insertErr = (await supabase.from('transactions').insert(txPayload)).error;
      }

      if (insertErr) {
        console.error('transactions table insert error:', insertErr);
        return { success: false, error: insertErr.message || 'Database recording error' };
      }

      // 4. Refetch canonical server balance AFTER insert (never write client-computed wallet_balance to PB)
      const freshSnap = await refreshAllBalancesFromServer({ force: true });
      const freshBalance = freshSnap?.vtuBalance ?? (await fetchUserCalculatedBalance(dbUser.id));

      setUser((prev) => ({
        ...prev,
        walletBalance: freshBalance,
        hasMadeFirstPurchase: true,
      }));

      // Update local storage user cache strictly to freshBalance & broadcast globally
      const currentNaz = getCurrentNaznetUser();
      const accountKey =
        user.paystack_account_number || currentNaz.accountNumber || currentNaz.phone || dbUser.phone || user.id;
      if (accountKey) {
        updateUserBalance(accountKey, freshBalance);
      }
      if (dbUser.phone && dbUser.phone !== accountKey) {
        updateUserBalance(dbUser.phone, freshBalance);
      }
      try {
        window.dispatchEvent(
          new CustomEvent('naznet_wallet_credited', { detail: { newBalance: freshBalance } })
        );
      } catch {
        // ignore
      }

      if (params.profit && params.profit > 0) {
        addProfit(params.profit);
      }

      // Build REAL Transaction object
      const realTx: Transaction = {
        id: ref,
        userId: dbUser.id,
        type: 'purchase',
        title: params.title || `${params.network || ''} ${params.type.toUpperCase()}`.trim(),
        service: params.service || `${params.network || ''} ${params.type.toUpperCase()}`.trim(),
        details: params.plan || params.details || `${params.type} purchase`,
        amount: params.amount,
        status: 'Successful',
        reference: ref,
        date: nowDateFormatted,
        timestamp: now.getTime(),
        phone: params.phone || user.phoneNumber || dbUser.phone,
        token: params.token,
        network: params.network,
        planSize: params.plan,
        dataType: params.plan,
      };
      (realTx as any).method = 'Naznet Wallet';
      (realTx as any).isTestMode = false;
      (realTx as any).newBalance = freshBalance;

      setLastTransaction(realTx);
      setTransactions((prev) => [realTx, ...prev]);
      saveTransaction(realTx);

      // Refresh transactions list in background
      fetchUserTransactionsFromSupabase(dbUser.id, user.phoneNumber, { force: true });

      // Qualify upline referral bonus ONLY after a completed qualifying purchase (Data, Airtime, Bills, Exam, Cable — NEVER Deposit/Transfer)
      if (isQualifyingPurchaseType(params.type)) {
        qualifyReferralOnFirstPurchase(
          dbUser.id,
          referralSettings.amount_per_referral,
          referralSettings.is_active
        );
        const qRes = await qualifyReferralAfterSaleInSupabase(dbUser.id, {
          transactionType: params.type,
          forceOrderCompleted: true,
        });
        const buyerPhoneForRef = String(dbUser.phone || user.phoneNumber || '').trim();
        const paidAmt = Math.max(
          0,
          Number(qRes.amount || referralSettings.amount_per_referral || 0)
        );
        if (referralSettings.is_active !== false && paidAmt > 0) {
          const paidIso = new Date().toISOString();
          markLocalUnifiedReferralPaid({
            buyerId: String(dbUser.id),
            buyerPhone: buyerPhoneForRef,
            amount: paidAmt,
            qualifiedAt: paidIso,
          });
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent(REFERRAL_PAID_EVENT, {
                detail: {
                  buyerId: String(dbUser.id),
                  buyerPhone: buyerPhoneForRef,
                  amount: paidAmt,
                  qualifiedAt: paidIso,
                },
              })
            );
          }
        }
      }

      try {
        confetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.6 },
          colors: ['#AF2EBF', '#10B981', '#FFCC00'],
        });
      } catch {
        // ignore
      }

      // Navigate to Success screen
      navigateTo('success');
      return { success: true, transaction: realTx };
    } catch (err: any) {
      console.error('Unhandled error in executeUnifiedTransaction:', err);
      return { success: false, error: err?.message || 'Transaction failed' };
    } finally {
      isProcessingTxRef.current = false;
    }
  };

  // BUY DATA (Server-authoritative Inlomax VTU API with debit-first & immediate auto-refund)
  const purchaseData = async (
    network: NetworkType,
    plan: DataPlan,
    phone: string,
    reference?: string
  ): Promise<BuyDataApiResult> => {
    const cleanPhone = String(phone || '').replace(/\D/g, '');
    const orderRef = reference || generateDataPurchaseReference();
    const dataType = plan.type || plan.planType || 'SME';

    const apiRes = await executeServerBuyData({
      planId: String(plan.id),
      network,
      planType: dataType,
      phone: cleanPhone,
      reference: orderRef,
    });

    // Always sync live wallet balance & PocketBase transactions on both success and refunded failure
    const authoritativeBalance =
      typeof apiRes.newBalance === 'number'
        ? apiRes.newBalance
        : user.id
        ? await fetchUserCalculatedBalance(user.id).catch(() => user.walletBalance)
        : user.walletBalance;

    setUser((prev) => ({
      ...prev,
      walletBalance: authoritativeBalance,
      hasMadeFirstPurchase: apiRes.success ? true : prev.hasMadeFirstPurchase,
    }));

    const accountKey = user.phoneNumber || user.email || user.id;
    if (accountKey) {
      updateUserBalance(accountKey, authoritativeBalance);
    }
    try {
      window.dispatchEvent(
        new CustomEvent('naznet_wallet_credited', { detail: { newBalance: authoritativeBalance } })
      );
    } catch {
      // ignore
    }

    if (user.id) {
      fetchUserTransactionsFromSupabase(user.id, user.phoneNumber, { force: true });
    }

    if (!apiRes.success) {
      return apiRes;
    }

    const sellingPrice = typeof apiRes.amount === 'number' ? apiRes.amount : plan.price;
    const providerCost =
      typeof apiRes.providerCost === 'number'
        ? apiRes.providerCost
        : plan.providerCost !== undefined
        ? plan.providerCost
        : 0;
    const profit =
      typeof apiRes.profit === 'number'
        ? apiRes.profit
        : Math.max(0, Number((sellingPrice - providerCost).toFixed(2)));

    if (profit > 0) {
      addProfit(profit);
    }

    const now = new Date();
    const nowDateFormatted = now.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });

    const realTx: Transaction = {
      id: apiRes.transactionId || apiRes.reference || orderRef,
      userId: user.id,
      type: 'data',
      title: `${network} ${dataType} Data`,
      service: `${network} ${plan.size} Data`,
      details: `${plan.size} (${dataType}) to ${cleanPhone}`,
      amount: sellingPrice,
      status: apiRes.status === 'pending' ? 'Pending' : 'Successful',
      reference: apiRes.reference || orderRef,
      date: nowDateFormatted,
      timestamp: now.getTime(),
      phone: cleanPhone,
      network,
      planSize: `${plan.size} (${dataType})`,
      dataType,
      providerCost,
      sellingPrice,
      profit,
      previousBalance: apiRes.previousBalance,
      newBalance: authoritativeBalance,
      receiptType: 'vtu',
      provider: 'Inlomax',
      providerUsed: 'inlomax',
      metadata: {
        receipt_type: 'vtu',
        provider: 'Inlomax',
        provider_used: 'inlomax',
        network,
        phone: cleanPhone,
        plan_size: plan.size,
        plan_type: dataType,
        validity: plan.validity || '',
      },
    };
    (realTx as any).method =
      apiRes.provider === 'manual' ? 'Naznet Wallet (Manual)' : 'Naznet Wallet • Inlomax';
    (realTx as any).newBalance = authoritativeBalance;

    setLastTransaction(realTx);
    setTransactions((prev) => {
      const exists = prev.some((t) => t.reference === realTx.reference);
      return exists ? prev : [realTx, ...prev];
    });
    saveTransaction(realTx);

    // Qualify upline referral bonus only after completed data sale
    if (apiRes.status !== 'pending' && user.id) {
      qualifyReferralOnFirstPurchase(
        user.id,
        referralSettings.amount_per_referral,
        referralSettings.is_active
      );
      const qRes = await qualifyReferralAfterSaleInSupabase(user.id, {
        transactionType: 'data',
        forceOrderCompleted: true,
      });
      const buyerPhoneForRef = String(user.phoneNumber || '').trim();
      const paidAmt = Math.max(
        0,
        Number(qRes.amount || referralSettings.amount_per_referral || 0)
      );
      if (referralSettings.is_active !== false && paidAmt > 0) {
        const paidIso = new Date().toISOString();
        markLocalUnifiedReferralPaid({
          buyerId: String(user.id),
          buyerPhone: buyerPhoneForRef,
          amount: paidAmt,
          qualifiedAt: paidIso,
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent(REFERRAL_PAID_EVENT, {
              detail: {
                buyerId: String(user.id),
                buyerPhone: buyerPhoneForRef,
                amount: paidAmt,
                qualifiedAt: paidIso,
              },
            })
          );
        }
      }
    }

    try {
      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.6 },
        colors: ['#AF2EBF', '#10B981', '#FFCC00'],
      });
    } catch {
      // ignore
    }

    navigateTo('success');
    return apiRes;
  };

  // Shared helper to sync authoritative balance & finalize live VTU transaction receipt
  const finalizeLiveVtuSuccess = async (params: {
    apiRes: VtuPurchaseApiResult;
    orderRef: string;
    type: 'airtime' | 'electricity' | 'cable' | 'exam';
    title: string;
    service: string;
    details: string;
    amount: number;
    phone?: string;
    network?: NetworkType;
    token?: string;
    pins?: Array<{ pin: string; serial?: string; serialNo?: string }>;
    customerName?: string;
    units?: string;
    navigateOnSuccess?: boolean;
  }) => {
    const { apiRes, orderRef } = params;
    const authoritativeBalance =
      typeof apiRes.newBalance === 'number'
        ? apiRes.newBalance
        : Math.max(0, user.walletBalance - params.amount);

    setUser((prev) => {
      const updated = {
        ...prev,
        walletBalance: authoritativeBalance,
        hasMadeFirstPurchase: true,
      };
      try {
        localStorage.setItem('naznet_user', JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
    updateUserBalance(user.id, authoritativeBalance);

    const now = new Date();
    const nowDateFormatted = now.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });

    const realTx: Transaction = {
      id: apiRes.transactionId || apiRes.reference || orderRef,
      userId: user.id,
      type: params.type,
      title: params.title,
      service: params.service,
      details: params.details,
      amount: apiRes.amount ?? params.amount,
      status: apiRes.status === 'pending' ? 'Pending' : 'Successful',
      reference: apiRes.reference || orderRef,
      date: nowDateFormatted,
      timestamp: now.getTime(),
      phone: params.phone || user.phoneNumber,
      network: params.network,
      token: apiRes.token || params.token,
      providerCost: apiRes.providerCost,
      sellingPrice: apiRes.amount ?? params.amount,
      profit: apiRes.profit ?? 0,
      previousBalance: apiRes.previousBalance,
      newBalance: authoritativeBalance,
      metadata: {
        isTestMode: false,
        provider: 'inlomax',
        pins: apiRes.pins || params.pins,
        units: apiRes.units || params.units,
        customerName: apiRes.customerName || params.customerName,
      },
    };
    (realTx as any).isTestMode = false;
    (realTx as any).method = 'Naznet Wallet • Inlomax';
    (realTx as any).newBalance = authoritativeBalance;
    if (apiRes.pins || params.pins) {
      (realTx as any).pins = apiRes.pins || params.pins;
    }
    if (apiRes.units || params.units) {
      (realTx as any).units = apiRes.units || params.units;
    }

    setLastTransaction(realTx);
    setTransactions((prev) => {
      const exists = prev.some((t) => t.reference === realTx.reference);
      return exists ? prev : [realTx, ...prev];
    });
    saveTransaction(realTx);

    if (apiRes.status !== 'pending' && user.id) {
      qualifyReferralOnFirstPurchase(
        user.id,
        referralSettings.amount_per_referral,
        referralSettings.is_active
      );
      const qRes = await qualifyReferralAfterSaleInSupabase(user.id, {
        transactionType: params.type,
        forceOrderCompleted: true,
      });
      const buyerPhoneForRef = String(user.phoneNumber || '').trim();
      const paidAmt = Math.max(
        0,
        Number(qRes.amount || referralSettings.amount_per_referral || 0)
      );
      if (referralSettings.is_active !== false && paidAmt > 0) {
        const paidIso = new Date().toISOString();
        markLocalUnifiedReferralPaid({
          buyerId: String(user.id),
          buyerPhone: buyerPhoneForRef,
          amount: paidAmt,
          qualifiedAt: paidIso,
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent(REFERRAL_PAID_EVENT, {
              detail: {
                buyerId: String(user.id),
                buyerPhone: buyerPhoneForRef,
                amount: paidAmt,
                qualifiedAt: paidIso,
              },
            })
          );
        }
      }
    }

    try {
      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.6 },
        colors: ['#AF2EBF', '#10B981', '#FFCC00'],
      });
    } catch {
      // ignore
    }

    if (params.navigateOnSuccess !== false) {
      navigateTo('success');
    }
  };

  const syncBalanceAfterVtuFailure = (
    apiRes: VtuPurchaseApiResult,
    failedMeta?: {
      orderRef: string;
      type: 'airtime' | 'electricity' | 'cable' | 'exam';
      title: string;
      service: string;
      details: string;
      amount: number;
      phone?: string;
    }
  ) => {
    if (typeof apiRes.newBalance === 'number') {
      const synced = apiRes.newBalance;
      setUser((prev) => {
        const updated = { ...prev, walletBalance: synced };
        try {
          localStorage.setItem('naznet_user', JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });
      updateUserBalance(user.id, synced);
    }
    if (failedMeta && (apiRes.refunded || apiRes.status === 'failed')) {
      const now = new Date();
      const failedTx: Transaction = {
        id: apiRes.transactionId || apiRes.reference || failedMeta.orderRef,
        userId: user.id,
        type: failedMeta.type,
        title: failedMeta.title,
        service: failedMeta.service,
        details: `${failedMeta.details} • Purchase Failed - Refunded`,
        amount: failedMeta.amount,
        status: 'Failed',
        reference: apiRes.reference || failedMeta.orderRef,
        date: now.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }),
        timestamp: now.getTime(),
        phone: failedMeta.phone || user.phoneNumber,
      };
      setTransactions((prev) => {
        const exists = prev.some((t) => t.reference === failedTx.reference);
        return exists ? prev : [failedTx, ...prev];
      });
    }
    if (user.id) {
      fetchUserTransactionsFromSupabase(user.id, user.phoneNumber, { force: true });
    }
  };

  // BUY AIRTIME (LIVE INLOMAX)
  const purchaseAirtime = async (
    network: NetworkType,
    phone: string,
    amount: number,
    reference?: string,
    expectedPayAmount?: number
  ): Promise<VtuPurchaseApiResult> => {
    const cleanPhone = String(phone || '').replace(/\D/g, '');
    const orderRef = reference || generateVtuReference('NAZAIR');
    const faceAmount = Math.round(amount);
    const neededAmount =
      typeof expectedPayAmount === 'number' && expectedPayAmount > 0
        ? Math.round(expectedPayAmount)
        : faceAmount;
    if (user.walletBalance < neededAmount) {
      return {
        success: false,
        code: 'INSUFFICIENT_FUNDS',
        reference: orderRef,
        message: `Insufficient balance - You need ₦${neededAmount.toLocaleString()}, you have ₦${Math.floor(user.walletBalance).toLocaleString()}`,
      };
    }

    const apiRes = await executeServerBuyAirtime({
      network,
      phone: cleanPhone,
      amount: faceAmount,
      reference: orderRef,
    });

    if (!apiRes.success) {
      syncBalanceAfterVtuFailure(apiRes, {
        orderRef,
        type: 'airtime',
        title: `${network} Airtime VTU`,
        service: `${network} Airtime`,
        details: `${network} ₦${faceAmount.toLocaleString()} Airtime to ${cleanPhone}`,
        amount: neededAmount,
        phone: cleanPhone,
      });
      return apiRes;
    }

    const actualPaid =
      typeof apiRes.amount === 'number' && apiRes.amount > 0 ? apiRes.amount : neededAmount;
    const saved =
      typeof apiRes.discountSaved === 'number'
        ? apiRes.discountSaved
        : Math.max(0, faceAmount - actualPaid);
    const detailsText =
      saved > 0
        ? `${network} ₦${faceAmount.toLocaleString()} Airtime to ${cleanPhone} • Paid ₦${actualPaid.toLocaleString()} (Saved ₦${saved.toLocaleString()})`
        : `${network} ₦${faceAmount.toLocaleString()} Airtime to ${cleanPhone}`;

    await finalizeLiveVtuSuccess({
      apiRes,
      orderRef,
      type: 'airtime',
      title: `${network} Airtime VTU`,
      service: `${network} Airtime`,
      details: detailsText,
      amount: actualPaid,
      phone: cleanPhone,
      network,
    });

    return apiRes;
  };

  // BUY ELECTRICITY (LIVE INLOMAX)
  const purchaseElectricity = async (
    provider: string,
    meterType: 'prepaid' | 'postpaid' | 'Prepaid' | 'Postpaid',
    meterNumber: string,
    amount: number,
    options?: { phone?: string; customerName?: string; reference?: string }
  ): Promise<VtuPurchaseApiResult> => {
    const normalizedMeterType: 'prepaid' | 'postpaid' =
      String(meterType || '').trim().toLowerCase() === 'postpaid' ? 'postpaid' : 'prepaid';
    const orderRef = options?.reference || generateVtuReference('NAZELEC');
    if (user.walletBalance < amount) {
      return {
        success: false,
        code: 'INSUFFICIENT_FUNDS',
        reference: orderRef,
        message: `Insufficient Funds. Your balance is ₦${user.walletBalance.toLocaleString()} and this electricity bill costs ₦${amount.toLocaleString()}.`,
      };
    }

    const apiRes = await executeServerBuyElectricity({
      provider,
      meterType: normalizedMeterType,
      meterNumber,
      amount,
      phone: options?.phone || user.phoneNumber,
      customerName: options?.customerName,
      reference: orderRef,
    });

    if (!apiRes.success) {
      syncBalanceAfterVtuFailure(apiRes, {
        orderRef,
        type: 'electricity',
        title: `Electricity (${provider})`,
        service: `Electricity (${provider})`,
        details: `${meterNumber} (${meterType})`,
        amount,
        phone: options?.phone || user.phoneNumber,
      });
      return apiRes;
    }

    await finalizeLiveVtuSuccess({
      apiRes,
      orderRef,
      type: 'electricity',
      title: `Electricity (${provider})`,
      service: `Electricity (${provider})`,
      details: `${meterNumber} (${meterType})${options?.customerName ? ` • ${options.customerName}` : ''}`,
      amount,
      phone: options?.phone || user.phoneNumber,
      token: apiRes.token,
      units: apiRes.units,
      customerName: apiRes.customerName || options?.customerName,
    });

    return apiRes;
  };

  // BUY CABLE TV (LIVE INLOMAX)
  const purchaseCableTv = async (params: {
    provider: string;
    planId: string;
    planName: string;
    smartcardNumber: string;
    amount: number;
    customerName?: string;
    phone?: string;
    reference?: string;
  }): Promise<VtuPurchaseApiResult> => {
    const orderRef = params.reference || generateVtuReference('NAZCAB');
    if (user.walletBalance < params.amount) {
      return {
        success: false,
        code: 'INSUFFICIENT_FUNDS',
        reference: orderRef,
        message: `Insufficient Funds. Your balance is ₦${user.walletBalance.toLocaleString()} and ${params.planName} costs ₦${params.amount.toLocaleString()}.`,
      };
    }

    const apiRes = await executeServerBuyCable({
      provider: params.provider,
      planId: params.planId,
      smartcardNumber: params.smartcardNumber,
      phone: params.phone || user.phoneNumber,
      customerName: params.customerName,
      reference: orderRef,
    });

    if (!apiRes.success) {
      syncBalanceAfterVtuFailure(apiRes, {
        orderRef,
        type: 'cable',
        title: `${params.provider} Cable TV`,
        service: `${params.provider} Subscription`,
        details: `${params.planName} • IUC ${params.smartcardNumber}`,
        amount: params.amount,
        phone: params.phone || user.phoneNumber,
      });
      return apiRes;
    }

    await finalizeLiveVtuSuccess({
      apiRes,
      orderRef,
      type: 'cable',
      title: `${params.provider} Cable TV`,
      service: `${params.provider} Subscription`,
      details: `${params.planName} • IUC ${params.smartcardNumber}${
        params.customerName ? ` (${params.customerName})` : ''
      }`,
      amount: apiRes.amount ?? params.amount,
      phone: params.phone || user.phoneNumber,
      customerName: apiRes.customerName || params.customerName,
    });

    return apiRes;
  };

  // WATER BILL (Currently disabled — unsupported by live VTU provider)
  const purchaseWaterBill = async (_provider: string, _customerId: string, _amount: number): Promise<boolean> => {
    return false;
  };

  // BUY EXAM PIN (LIVE INLOMAX)
  const purchaseExamPin = async (
    examType: string,
    quantity: number,
    totalAmount: number,
    options?: { reference?: string; navigateOnSuccess?: boolean }
  ): Promise<VtuPurchaseApiResult> => {
    const orderRef = options?.reference || generateVtuReference('NAZEXAM');
    if (user.walletBalance < totalAmount) {
      return {
        success: false,
        code: 'INSUFFICIENT_FUNDS',
        reference: orderRef,
        message: `Insufficient Funds. Your balance is ₦${user.walletBalance.toLocaleString()} and ${quantity}x ${examType} costs ₦${totalAmount.toLocaleString()}.`,
      };
    }

    const apiRes = await executeServerBuyExamPin({
      examType,
      quantity,
      reference: orderRef,
    });

    if (!apiRes.success) {
      syncBalanceAfterVtuFailure(apiRes, {
        orderRef,
        type: 'exam',
        title: `${examType} (${quantity} PIN${quantity > 1 ? 's' : ''})`,
        service: `${examType} Exam PIN`,
        details: `${examType} • ${quantity} PIN${quantity > 1 ? 's' : ''}`,
        amount: totalAmount,
        phone: user.phoneNumber,
      });
      return apiRes;
    }

    await finalizeLiveVtuSuccess({
      apiRes,
      orderRef,
      type: 'exam',
      title: `${examType} (${quantity} PIN${quantity > 1 ? 's' : ''})`,
      service: `${examType} Exam PIN`,
      details: `${examType} • ${quantity} PIN${quantity > 1 ? 's' : ''}`,
      amount: apiRes.amount ?? totalAmount,
      phone: user.phoneNumber,
      token: apiRes.token,
      pins: apiRes.pins,
      navigateOnSuccess: options?.navigateOnSuccess ?? false,
    });

    return apiRes;
  };

  // FUND WALLET VIA PAYSTACK (IDEMPOTENT, SINGLE SOURCE OF TRUTH)
  const fundWalletViaPaystack = async (
    amount: number,
    methodTitle: string,
    options?: {
      title?: string;
      type?: string;
      category?: string;
      reference?: string;
      details?: string;
      service?: string;
      redirectToSuccess?: boolean;
    }
  ): Promise<{
    success: boolean;
    alreadyCredited?: boolean;
    needsAdminAuth?: boolean;
    transaction?: Transaction;
    newBalance?: number;
    error?: string;
  }> => {
    const liveUser = getCurrentNaznetUser();
    const ref = options?.reference || `PSK-${user.id || 'usr'}-${Date.now()}`;
    const userPhone = liveUser.phone || user.phoneNumber || '';
    const userId = liveUser.accountNumber || userPhone || user.id || 'guest';
    const acctNum = liveUser.accountNumber || user.virtualAccountWema?.accountNumber || 'Pending';

    // 1. Insert deposit row idempotently in PocketBase transactions table first
    const depositRes = await recordDepositInSupabase(
      amount,
      ref,
      options?.service || methodTitle,
      options?.details || `Credit to ${acctNum}`
    );

    if (depositRes.alreadyCredited) {
      return { success: false, alreadyCredited: true, newBalance: depositRes.calculatedBalance };
    }

    if (!depositRes.success) {
      return {
        success: false,
        needsAdminAuth: Boolean((depositRes as any).needsAdminAuth),
        error: depositRes.error,
      };
    }

    // 2. Balance strictly comes from transactions calculation (NEVER client addition)
    const freshBalance = depositRes.calculatedBalance ?? user.walletBalance;

    const newTx: Transaction = {
      id: Date.now(),
      userId: userId,
      phone: userPhone,
      userPhoneFromKey: userPhone,
      category: options?.category || 'deposit',
      type: options?.type || 'Wallet Deposit',
      title: options?.title || `Wallet Top-Up (${methodTitle})`,
      service: options?.service || methodTitle,
      details: options?.details || `Credit to ${acctNum}`,
      amount,
      previousBalance: Math.max(0, freshBalance - amount),
      newBalance: freshBalance,
      status: 'Successful',
      reference: ref,
      referenceId: ref,
      date: new Date().toLocaleString(),
      timestamp: Date.now(),
    };

    saveTransaction(newTx, userId);
    if (userPhone && userPhone !== userId) {
      saveTransaction(newTx, userPhone);
    }

    setUser((prev) => ({
      ...prev,
      walletBalance: freshBalance,
    }));
    updateUserBalance(userId, freshBalance);
    if (userPhone && userPhone !== userId) {
      updateUserBalance(userPhone, freshBalance);
    }

    setTransactions((prev) => [newTx, ...prev]);
    setLastTransaction(newTx);
    setNotifications((prev) => [
      {
        id: `n-${Date.now()}`,
        title: 'Wallet Credited Successfully!',
        message: `₦${amount.toLocaleString()} was credited to your wallet via ${methodTitle}.`,
        time: 'Just now',
        read: false,
      },
      ...prev,
    ]);

    try {
      confetti({
        particleCount: 60,
        spread: 70,
        origin: { y: 0.5 },
      });
    } catch {
      // ignore
    }

    if (options?.redirectToSuccess) {
      navigateTo('success');
    }

    return { success: true, transaction: newTx, newBalance: freshBalance };
  };

  // ATOMIC WALLET FUNDING SIMULATION WITH IDEMPOTENCY CHECK
  const simulateWalletFunding = async (
    amount: number
  ): Promise<{
    success: boolean;
    alreadyCredited?: boolean;
    needsAdminAuth?: boolean;
    newBalance: number;
    transaction?: Transaction;
    message?: string;
  }> => {
    const liveUser = getCurrentNaznetUser();
    const targetAccount =
      user.paystack_account_number || liveUser.paystack_account_number || liveUser.phone || user.phoneNumber || '';
    const users: NaznetUserV3[] = getUsersV3();
    const userIndex = users.findIndex(
      (u: NaznetUserV3) => u.accountNumber === targetAccount || u.phone === targetAccount
    );

    const transactionId = 'DEP-' + (user.id || 'usr') + '-' + Date.now();

    // Prevent duplicate transaction execution in local state
    if (transactions.some((t) => String(t.id) === transactionId || t.reference === transactionId)) {
      return { success: false, alreadyCredited: true, newBalance: user.walletBalance, message: 'Already credited' };
    }

    // Insert deposit idempotently into PocketBase transactions table FIRST
    const depositRes = await recordDepositInSupabase(
      Number(amount),
      transactionId,
      'Paystack Wema Inflow',
      `Bank Transfer - Wema ${targetAccount}`
    );

    if (depositRes.alreadyCredited) {
      return { success: false, alreadyCredited: true, newBalance: depositRes.calculatedBalance ?? user.walletBalance, message: 'Already credited' };
    }

    if (!depositRes.success) {
      return {
        success: false,
        needsAdminAuth: Boolean((depositRes as any).needsAdminAuth),
        newBalance: user.walletBalance,
        message: depositRes.error || 'Deposit failed',
      };
    }

    const freshBalance = depositRes.calculatedBalance ?? user.walletBalance;

    const newTransaction: Transaction = {
      id: transactionId as any,
      userId: targetAccount,
      phone: liveUser.phone || user.phoneNumber,
      userPhoneFromKey: liveUser.phone || user.phoneNumber,
      category: 'deposit',
      type: 'deposit',
      title: 'Wallet Funding',
      service: 'Paystack Wema Inflow',
      details: `Bank Transfer - Wema ${targetAccount}`,
      amount: Number(amount),
      previousBalance: Math.max(0, freshBalance - Number(amount)),
      newBalance: freshBalance,
      status: 'Successful',
      reference: transactionId,
      referenceId: transactionId,
      date: new Date().toLocaleString(),
      timestamp: Date.now(),
      bank: 'Wema Bank (Paystack)',
    };

    // 1. Update localStorage cache with fresh calculated balance (NO addition!)
    if (userIndex !== -1) {
      users[userIndex].balance = freshBalance;
      saveUsersV3(users);
      setCurrentUserV3(users[userIndex]);
    } else if (users.length > 0) {
      users[0].balance = freshBalance;
      saveUsersV3(users);
      setCurrentUserV3(users[0]);
    }

    // 2. Save transaction to persistent storage
    saveTransaction(newTransaction, targetAccount);
    if (liveUser.phone && liveUser.phone !== targetAccount) {
      saveTransaction(newTransaction, liveUser.phone);
    }

    // 3. Update React App State
    setUser((prev) => {
      const updated = {
        ...prev,
        walletBalance: freshBalance,
      };
      try {
        localStorage.setItem('naznet_user', JSON.stringify(updated));
      } catch {}
      return updated;
    });

    setTransactions((prev) => [newTransaction, ...prev]);
    setLastTransaction(newTransaction);

    setNotifications((prev) => [
      {
        id: `n-${Date.now()}`,
        title: 'Wallet Credited Successfully!',
        message: `₦${Number(amount).toLocaleString()} credited via Bank Transfer. New balance: ₦${freshBalance.toLocaleString()}.`,
        time: 'Just now',
        read: false,
      },
      ...prev,
    ]);

    // Dispatch global events for real-time sync across screens
    window.dispatchEvent(
      new CustomEvent('naznet_users_updated', {
        detail: { ...liveUser, balance: freshBalance },
      })
    );
    window.dispatchEvent(new StorageEvent('storage', { key: 'naznet_users_v3' }));

    try {
      confetti({
        particleCount: 50,
        spread: 65,
        origin: { y: 0.5 },
      });
    } catch {}

    return { success: true, newBalance: freshBalance, transaction: newTransaction };
  };

  // WITHDRAW REFERRAL EARNINGS
  const withdrawReferral = (amount?: number) => {
    if (user.isFrozen) {
      setCurrentScreen('frozen');
      return { success: false, message: 'Account Frozen: Cannot withdraw while account is frozen.' };
    }
    if (!referralSettings.is_active) {
      return { success: false, message: 'Referral paused by Admin' };
    }

    const minWithdrawal = Math.max(0, Number(referralSettings.min_withdrawal ?? 1000));
    const currentBal = Math.max(
      Number(user.referralBalance || 0),
      getPerUserReferralBalance(user.id, referralSettings.amount_per_referral)
    );
    if (currentBal < minWithdrawal) {
      const remaining = minWithdrawal - currentBal;
      return {
        success: false,
        message: `Minimum withdrawal amount is ₦${minWithdrawal.toLocaleString()}. You need ₦${remaining.toLocaleString()} more.`,
      };
    }

    const withdrawAmt = amount && amount >= minWithdrawal && amount <= currentBal ? amount : currentBal;
    if (withdrawAmt > currentBal) {
      return { success: false, message: `Amount exceeds current referral balance of ₦${currentBal.toLocaleString()}.` };
    }

    const refWithdrawal: ReferralWithdrawal = {
      id: `rw-${Date.now()}`,
      userId: user.id,
      amount: withdrawAmt,
      status: 'completed',
      createdAt: getCurrentFormattedDate(),
    };

    const newRefBal = currentBal - withdrawAmt;
    const newWalletBal = user.walletBalance + withdrawAmt;

    setPerUserReferralBalance(user.id, newRefBal);

    setUser((prev) => {
      const updated = {
        ...prev,
        referralBalance: newRefBal,
        walletBalance: newWalletBal,
      };
      try {
        localStorage.setItem('naznet_user', JSON.stringify(updated));
      } catch {}
      return updated;
    });

    updateUserBalance(user.phoneNumber || user.virtualAccountWema?.accountNumber || '', newWalletBal);

    syncSupabaseBalance(newWalletBal, newRefBal);
    setWithdrawals((prev) => [refWithdrawal, ...prev]);

    const ref = generateReference('REFW');
    const isUuid = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i.test(user.id || '');
    if (isUuid) {
      supabase
        .from('transactions')
        .insert({
          user_id: user.id,
          user_phone: user.phoneNumber || null,
          type: 'REFERRAL_BONUS',
          service: 'Referral Earnings Transfer',
          details: `Transferred ₦${withdrawAmt.toLocaleString()} from Referral Earnings to Main Wallet`,
          amount: withdrawAmt,
          profit: 0,
          provider_cost: 0,
          status: 'completed',
          reference: ref,
          created_at: new Date().toISOString(),
        })
        .then(async ({ error }) => {
          if (!error) {
            await refreshAllBalancesFromServer({ force: true });
            fetchUserTransactionsFromSupabase(user.id, user.phoneNumber);
          }
        });
    }

    const userId = user.phoneNumber || user.id || 'guest';

    const newTx: Transaction = {
      id: Date.now(),
      userId: userId,
      userPhoneFromKey: userId,
      category: 'referral_bonus',
      type: 'referral_bonus',
      title: 'Referral Bonus Withdrawal',
      service: 'Referral Earnings Transfer',
      details: `Transferred ₦${withdrawAmt.toLocaleString()} to Main Wallet`,
      amount: withdrawAmt,
      status: 'Successful',
      reference: ref,
      referenceId: ref,
      date: new Date().toLocaleString(),
      timestamp: Date.now(),
    };

    saveTransaction(newTx, userId);
    setTransactions((prev) => [newTx, ...prev]);
    setLastTransaction(newTx);

    try {
      confetti({
        particleCount: 80,
        spread: 90,
        origin: { y: 0.4 },
        colors: ['#AF2EBF', '#10B981', '#E879F9'],
      });
    } catch {
      // ignore
    }

    return {
      success: true,
      message: `₦${withdrawAmt.toLocaleString()} has been successfully moved to your main wallet balance!`,
    };
  };

  // ADD NEW REFERRAL REGISTRATION
  const simulateAddReferral = (name: string, phone?: string) => {
    if (!referralSettings.is_active) return;
    const friendName = name.trim();
    if (!friendName) return;
    const newId = `user-${Date.now()}`;
    const myCode = user.referralCode || generateCode(user.id, user.phoneNumber);
    const rewardAmt = referralSettings.amount_per_referral;

    recordNewReferralRegistration(
      myCode,
      {
        id: newId,
        fullName: friendName,
        phone: phone?.trim() || '08123456789',
      },
      rewardAmt
    );

    const updatedRefs = getPerUserReferrals(user.id);
    setReferrals(updatedRefs);

    setNotifications((prev) => [
      {
        id: `n-${Date.now()}`,
        title: 'New Friend Registered!',
        message: `${friendName} joined using your code ${myCode}. They must make their first purchase to qualify your ₦${rewardAmt.toLocaleString()} bonus.`,
        time: 'Just now',
        read: false,
      },
      ...prev,
    ]);
  };

  // QUALIFYING A REAL REFERRAL (First purchase trigger)
  const simulateQualifyReferral = (referredUserId?: string) => {
    if (!referralSettings.is_active) return;
    const rewardAmt = referralSettings.amount_per_referral;
    const myRefs = getPerUserReferrals(user.id);
    const index = referredUserId
      ? myRefs.findIndex(
          (r) =>
            (r.referredUserId === referredUserId || r.id === referredUserId) &&
            (r.status === 'pending' || !r.isQualified)
        )
      : myRefs.findIndex((r) => r.status === 'pending' || !r.isQualified);

    if (index === -1) {
      return;
    }

    const formattedDate = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const qualifiedName = myRefs[index].referredUser || myRefs[index].referredUserName || 'Referred User';
    myRefs[index] = {
      ...myRefs[index],
      isQualified: true,
      status: 'qualified',
      earning: rewardAmt,
      commissionAmount: rewardAmt,
      qualifiedAt: formattedDate,
    };

    savePerUserReferrals(user.id, myRefs);
    setReferrals(myRefs);

    const newRefBalance = getPerUserReferralBalance(user.id, rewardAmt) + rewardAmt;
    setPerUserReferralBalance(user.id, newRefBalance);

    setUser((prev) => {
      const updated = {
        ...prev,
        referralBalance: newRefBalance,
        totalReferralEarnings: (prev.totalReferralEarnings || 0) + rewardAmt,
      };
      try {
        localStorage.setItem('naznet_user', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    syncSupabaseBalance(undefined, newRefBalance);

    setNotifications((prev) => [
      {
        id: `n-${Date.now()}`,
        title: `₦${rewardAmt.toLocaleString()} Referral Bonus Earned!`,
        message: `${qualifiedName} completed their first purchase. ₦${rewardAmt.toLocaleString()} has been added to your referral balance!`,
        time: 'Just now',
        read: false,
      },
      ...prev,
    ]);

    try {
      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.5 },
        colors: ['#AF2EBF', '#10B981'],
      });
    } catch {
      // ignore
    }
  };

  const markNotificationsAsRead = () => {
    setNotifications((prev) => {
      try {
        const tradeIds = prev
          .filter((n) => n.id.startsWith('trade-complete-') || Boolean(n.invoiceNumber))
          .map((n) => n.id);
        if (tradeIds.length > 0) {
          const raw = localStorage.getItem('naznet_read_trade_notifs_v1');
          const existing: string[] = raw ? JSON.parse(raw) : [];
          const merged = Array.from(new Set([...(Array.isArray(existing) ? existing : []), ...tradeIds]));
          localStorage.setItem('naznet_read_trade_notifs_v1', JSON.stringify(merged));
        }
      } catch {
        // ignore
      }
      markTradeNotificationsReadInStorage(user?.id);
      return prev.map((n) => ({ ...n, read: true }));
    });
  };

  return (
    <AppContext.Provider
      value={{
        currentScreen,
        previousScreen: screenHistory[screenHistory.length - 2] || 'home',
        navigateTo,
        goBack,
        user,
        refreshSaleCredit,
        refreshAllBalancesFromServer,
        isBalanceHidden,
        toggleBalanceVisibility,
        isPaystackTestMode,
        transactions,
        lastTransaction,
        hasMoreTransactions,
        isLoadingMoreTransactions,
        loadMoreTransactions,
        referrals,
        withdrawals,
        referralSettings,
        referralSettingsLoading,
        referralSettingsError,
        refreshReferralSettings,
        withdrawReferral,
        simulateAddReferral,
        simulateQualifyReferral,
        purchaseData,
        purchaseAirtime,
        purchaseElectricity,
        purchaseCableTv,
        purchaseWaterBill,
        purchaseExamPin,
        executeUnifiedTransaction,
        fundWalletViaPaystack,
        simulateWalletFunding,
        notifications,
        markNotificationsAsRead,
        previewMode,
        setPreviewMode,
        isExportModalOpen,
        setIsExportModalOpen,
        loginWithSupabase,
        fetchUserTransactionsFromSupabase,
        recordTransactionInSupabase,
        registerUser,
        registerWithSupabase,
        resetPasswordWithSupabase,
        sendPasswordResetOtp,
        sendOTP,
        sendRealOTP,
        verifyOtpAndResetPassword,
        logoutFromSupabase,
        fetchSupabaseUserData,
        isSupabaseConnected,
        isAuthLoading,
        authMode,
        setAuthMode,
        updateUserProfile,
        changePassword,
        savedBankAccounts,
        addBankAccount,
        deleteBankAccount,
        setDefaultBankAccount,
        securitySettings,
        setTransactionPin,
        toggleBiometrics,
        notificationSettings,
        updateNotificationSettings,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
