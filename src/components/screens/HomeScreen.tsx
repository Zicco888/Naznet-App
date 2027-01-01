import React, { useState, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { BottomNav } from '../common/BottomNav';
import { CreateInvoiceModal } from '../modals/CreateInvoiceModal';
import { WithdrawModal } from '../modals/WithdrawModal';
import { StarUpgradeModal } from '../modals/StarUpgradeModal';
import {
  ShopInvoice,
  fetchInvoiceByIdOrNumberFromSupabase,
} from '../../lib/shopInvoices';
import { getCurrentNaznetUser, getCurrentV3, isDeletedUserEntity, NaznetUserV3, deductBalance, updateUserBalance, syncCurrentUserVirtualAccount } from '../../utils/userStorage';
import {
  fetchMyVirtualAccountsSnapshot,
  provisionMyVirtualAccounts,
  isLegacyTestDva,
  verifyMyPendingFunding,
  VirtualAccountDeposit,
} from '../../lib/virtualAccounts';
import { fetchMyEasyBuyWalletSnapshot, EasyBuyWalletSnapshot } from '../../lib/easyBuyApi';
import {
  countSuccessfulStarTransactions,
  getStarProgress,
  syncUserStars,
} from '../../utils/starLogic';
import { useStarLevels } from '../../lib/starLevels';
import { isBuilderMode } from '../../utils/authGuard';
import { TransactionPinModal } from '../common/TransactionPinModal';
import { hasUserPin } from '../../utils/pinStorage';
import {
  CablePlanItem,
  fetchServerCablePlans,
  verifyServerCableSmartcard,
  fetchVtuServicesStatus,
  generateVtuReference,
} from '../../lib/inlomax';
import {
  Bell,
  Eye,
  EyeOff,
  Copy,
  Check,
  Wallet,
  Gift,
  ArrowLeftRight,
  ArrowUpRight,
  TrendingUp,
  BarChart2,
  PhoneCall,
  Zap,
  Droplet,
  Tv,
  GraduationCap,
  Sparkles,
  ArrowRight,
  ChevronRight,
  Send,
  ShieldCheck,
  CheckCircle2,
  X,
  CreditCard,
  Smartphone,
  ReceiptText,
  Users,
  Headphones,
  ShoppingBag,
  ShoppingCart,
  Star,
  Lock,
  Loader2,
  ArrowUpFromLine,
  ArrowDownLeft,
  CalendarCheck,
  Landmark,
  RefreshCw,
} from 'lucide-react';
import { ScreenId } from '../../types';
import { useWidgetSettings, WidgetKey } from '../../lib/widgetSettings';
import { classifyTransactionRecord } from '../../utils/transactionClassification';

export const HomeScreen: React.FC = () => {
  const {
    user: contextUser,
    isBalanceHidden,
    toggleBalanceVisibility,
    navigateTo,
    transactions,
    notifications,
    markNotificationsAsRead,
    recordTransactionInSupabase,
    executeUnifiedTransaction,
    purchaseCableTv,
    fetchSupabaseUserData,
    refreshSaleCredit,
    refreshAllBalancesFromServer,
    referralSettings,
  } = useApp();

  const { isWidgetEnabled, getWidgetLabel, getWidgetMessage, refresh: refreshWidgetSettings } =
    useWidgetSettings();

  const [user, setUser] = useState<NaznetUserV3 | null>(null);
  const [copiedAccount, setCopiedAccount] = useState(false);
  const [isGeneratingDva, setIsGeneratingDva] = useState(false);
  const [dvaErrorMessage, setDvaErrorMessage] = useState<string | null>(null);
  const [pendingDeposits, setPendingDeposits] = useState<VirtualAccountDeposit[]>([]);
  const [isVerifyingFunding, setIsVerifyingFunding] = useState(false);
  const [fundingVerifyFeedback, setFundingVerifyFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [showNotificationsDrawer, setShowNotificationsDrawer] = useState(false);
  const [showCableTvModal, setShowCableTvModal] = useState(false);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const { starLevels } = useStarLevels();
  const [serverStarTxCount, setServerStarTxCount] = useState<number | null>(null);
  const [starUpgradePopup, setStarUpgradePopup] = useState<{
    stars: number;
    level: string;
    totalTransactions: number;
  } | null>(null);
  const [easybuyWallet, setEasybuyWallet] = useState<EasyBuyWalletSnapshot | null>(null);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const touchStartYRef = useRef<number | null>(null);
  const homeScrollRef = useRef<HTMLDivElement | null>(null);
  const [lockedWidgetPopup, setLockedWidgetPopup] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const [activeCompletedInvoice, setActiveCompletedInvoice] =
    useState<ShopInvoice | null>(null);

  // Live Inlomax Cable TV modal state
  const [cableProvider, setCableProvider] = useState<'DSTV' | 'GOTV' | 'STARTIMES'>('DSTV');
  const [smartCardNumber, setSmartCardNumber] = useState('');
  const [allCablePlans, setAllCablePlans] = useState<CablePlanItem[]>([]);
  const [selectedCablePlanId, setSelectedCablePlanId] = useState<string>('');
  const [isLoadingCablePlans, setIsLoadingCablePlans] = useState(false);
  const [isVerifyingSmartcard, setIsVerifyingSmartcard] = useState(false);
  const [verifiedCableCustomer, setVerifiedCableCustomer] = useState<{
    customerName: string;
    currentBouquet?: string;
    status?: string;
  } | null>(null);
  const [cableVerifyError, setCableVerifyError] = useState<string | null>(null);
  const [cableError, setCableError] = useState<string | null>(null);
  const [cableRefundNotice, setCableRefundNotice] = useState<string | null>(null);
  const [isPayingCable, setIsPayingCable] = useState(false);
  const [isCableServiceLive, setIsCableServiceLive] = useState(true);
  const [showCablePinModal, setShowCablePinModal] = useState(false);
  const [pendingCableOrder, setPendingCableOrder] = useState<{
    provider: 'DSTV' | 'GOTV' | 'STARTIMES';
    planId: string;
    planName: string;
    smartcardNumber: string;
    amount: number;
    customerName?: string;
    reference: string;
  } | null>(null);

  // Fetch single-source-of-truth balance + live widget lock settings on Home mount
  useEffect(() => {
    fetchSupabaseUserData();
    refreshWidgetSettings(true);
  }, [fetchSupabaseUserData, refreshWidgetSettings]);

  // Load live Cable TV packages & service LIVE/OFF status whenever Cable TV modal opens
  useEffect(() => {
    if (!showCableTvModal) return;
    let active = true;
    setIsLoadingCablePlans(true);
    fetchVtuServicesStatus().then((st) => {
      if (active) setIsCableServiceLive(st.services.cable !== false);
    });
    fetchServerCablePlans().then((res) => {
      if (!active) return;
      if (res.success && res.plans.length > 0) {
        setAllCablePlans(res.plans);
      }
      setIsLoadingCablePlans(false);
    });
    return () => {
      active = false;
    };
  }, [showCableTvModal]);

  const providerCablePlans = allCablePlans.filter(
    (p) => p.provider.toUpperCase() === cableProvider
  );

  useEffect(() => {
    if (providerCablePlans.length > 0) {
      if (!providerCablePlans.some((p) => p.id === selectedCablePlanId)) {
        setSelectedCablePlanId(providerCablePlans[0].id);
      }
    } else {
      setSelectedCablePlanId('');
    }
  }, [cableProvider, allCablePlans, selectedCablePlanId]);

  const openUnavailablePopup = (widgetKey: WidgetKey) => {
    setLockedWidgetPopup({
      title: `${getWidgetLabel(widgetKey)} Unavailable`,
      message: getWidgetMessage(widgetKey),
    });
  };

  const handleWidgetAction = (widgetKey: WidgetKey, action: () => void) => {
    if (!isWidgetEnabled(widgetKey)) {
      openUnavailablePopup(widgetKey);
      return;
    }
    action();
  };

  // READ CURRENT LOGGED IN USER DYNAMICALLY
  useEffect(() => {
    const loadCurrentUserData = () => {
      let found: NaznetUserV3 | null = null;
      if (typeof window !== 'undefined' && (window as any).appState?.currentUser) {
        found = (window as any).appState.currentUser;
      }
      if (!found) {
        found = getCurrentV3();
      }

      if (found && !isDeletedUserEntity(found) && (found.phone || found.name)) {
        setUser(found);
      } else {
        const session = localStorage.getItem('naznet_session');
        if (!session && !isBuilderMode()) {
          navigateTo('auth');
          return;
        }
        setUser({ name: 'User', accountNumber: '7800000000', account: '7800000000', phone: '', balance: 0, referral: 0 });
      }
    };

    loadCurrentUserData();
    window.addEventListener('naznet_users_updated', loadCurrentUserData);
    window.addEventListener('naznet_merchants_updated', loadCurrentUserData);
    window.addEventListener('storage', loadCurrentUserData);

    return () => {
      window.removeEventListener('naznet_users_updated', loadCurrentUserData);
      window.removeEventListener('naznet_merchants_updated', loadCurrentUserData);
      window.removeEventListener('storage', loadCurrentUserData);
    };
  }, [navigateTo]);

  // Listen for AI Studio Builder direct modal triggers (Cable TV ONLY - Transfer removed for wallet separation)
  useEffect(() => {
    try {
      const pendingModal = sessionStorage.getItem('naznet_builder_open_modal');
      if (pendingModal === 'cable_tv') {
        sessionStorage.removeItem('naznet_builder_open_modal');
        setShowCableTvModal(true);
      } else if (pendingModal === 'transfer') {
        sessionStorage.removeItem('naznet_builder_open_modal');
      }
    } catch {}

    const handleOpenCableTv = () => {
      setShowCableTvModal(true);
    };
    const handleCloseModals = () => {
      setShowCableTvModal(false);
    };

    window.addEventListener('naznet_open_cable_tv', handleOpenCableTv);
    window.addEventListener('naznet_close_home_modals', handleCloseModals);
    return () => {
      window.removeEventListener('naznet_open_cable_tv', handleOpenCableTv);
      window.removeEventListener('naznet_close_home_modals', handleCloseModals);
    };
  }, []);

  // Load isolated Wallet 2 (EasyBuy Balance via Monnify) snapshot & canonical user.saleCredit
  useEffect(() => {
    let cancelled = false;
    const loadEbWallet = () => {
      refreshSaleCredit?.().catch(() => {});
      fetchMyEasyBuyWalletSnapshot()
        .then((snap) => {
          if (!cancelled && snap) setEasybuyWallet(snap);
        })
        .catch(() => {});
    };
    loadEbWallet();
    window.addEventListener('naznet_easybuy_updated', loadEbWallet);
    return () => {
      cancelled = true;
      window.removeEventListener('naznet_easybuy_updated', loadEbWallet);
    };
  }, [contextUser?.id, refreshSaleCredit]);

  // Sync live balance & Paystack Dedicated Virtual Account on Home mount
  useEffect(() => {
    let cancelled = false;
    fetchMyVirtualAccountsSnapshot()
      .then((snap) => {
        if (cancelled || !snap) return;
        if (
          snap.account?.paystack_account_number &&
          !isLegacyTestDva(
            snap.account.paystack_account_number,
            snap.account.paystack_bank_name,
            snap.account.paystack_account_name
          )
        ) {
          setDvaErrorMessage(null);
          syncCurrentUserVirtualAccount({
            userId: contextUser?.id,
            paystack_account_number: snap.account.paystack_account_number,
            paystack_bank_name: snap.account.paystack_bank_name,
            paystack_account_name: snap.account.paystack_account_name,
            paystack_bank_id: snap.account.paystack_bank_id ?? null,
          });
        }
        setPendingDeposits(Array.isArray(snap.pendingDeposits) ? snap.pendingDeposits : []);
        const currentBal = typeof contextUser?.walletBalance === 'number' ? contextUser.walletBalance : 0;
        if (snap.walletBalance !== currentBal) {
          const idKey = contextUser?.phoneNumber || user?.phone || contextUser?.email || '';
          if (idKey) updateUserBalance(idKey, snap.walletBalance);
          window.dispatchEvent(
            new CustomEvent('naznet_wallet_credited', { detail: { newBalance: snap.walletBalance } })
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [contextUser?.id]);

  // SINGLE SOURCE OF TRUTH: strictly read user's REAL Paystack Dedicated Virtual Account (scrub any legacy test DVA)
  const rawPaystackAccNum = String(
    contextUser?.paystackDVA?.accountNumber ||
      contextUser?.paystack_account_number ||
      user?.paystack_account_number ||
      ''
  ).trim();
  const rawPaystackBankName = String(
    contextUser?.paystackDVA?.bankName ||
      contextUser?.paystack_bank_name ||
      user?.paystack_bank_name ||
      ''
  ).trim();
  const rawPaystackAccName = String(
    contextUser?.paystackDVA?.accountName ||
      contextUser?.paystack_account_name ||
      user?.paystack_account_name ||
      ''
  ).trim();
  const isLegacyHomeDva = isLegacyTestDva(rawPaystackAccNum, rawPaystackBankName, rawPaystackAccName);
  const paystackAccountNum = isLegacyHomeDva ? '' : rawPaystackAccNum;
  const isPaystackReady = paystackAccountNum.length >= 10;
  const paystackBankName = isPaystackReady ? rawPaystackBankName || 'Wema Bank' : '';
  const paystackAccountName = isPaystackReady
    ? rawPaystackAccName ||
      `NAZNET - ${(contextUser?.fullName || user?.fullName || user?.name || 'USER').toUpperCase()}`
    : '';
  const currentAccountNum = isPaystackReady ? paystackAccountNum : '';
  // Single Source of Truth: always prefer contextUser.walletBalance (calculated strictly from transactions table)
  const liveBalance =
    typeof contextUser?.walletBalance === 'number'
      ? contextUser.walletBalance
      : typeof user?.balance === 'number'
      ? user.balance
      : 0;

  // Single Source of Truth Star Rating from server `users.stars` / `users.star_level`
  const localSuccessfulTxCount = countSuccessfulStarTransactions(transactions);
  const transactionCount =
    typeof contextUser?.qualifyingTxCount === 'number'
      ? contextUser.qualifyingTxCount
      : serverStarTxCount !== null
      ? serverStarTxCount
      : localSuccessfulTxCount;
  const baseStarRating = getStarProgress(transactionCount, starLevels);
  const canonicalServerStars =
    typeof contextUser?.stars === 'number' && contextUser.stars >= 1
      ? (Math.max(1, Math.min(5, Math.floor(contextUser.stars))) as 1 | 2 | 3 | 4 | 5)
      : baseStarRating.stars;
  const starRating = {
    ...baseStarRating,
    stars: canonicalServerStars,
    level: contextUser?.starLevel || baseStarRating.level,
  };

  // Auto-sync user stars to PocketBase `users` collection & detect level upgrades
  useEffect(() => {
    const syncKey = String(contextUser?.id || contextUser?.referralCode || '').trim();
    if (!syncKey || syncKey === 'guest') return;
    let active = true;
    syncUserStars(syncKey).then((res) => {
      if (!active || !res) return;
      setServerStarTxCount(res.totalTransactions);
      if (res.upgraded) {
        setStarUpgradePopup({
          stars: res.stars,
          level: res.level,
          totalTransactions: res.totalTransactions,
        });
      }
    });
    return () => {
      active = false;
    };
  }, [contextUser?.id, contextUser?.referralCode]);

  // Also celebrate immediately if user crosses a threshold locally or admin lowers a requirement
  useEffect(() => {
    const userKey = String(contextUser?.id || user?.id || '').trim();
    if (!userKey || userKey === 'guest') return;
    const storageKey = `naznet_last_seen_star_${userKey}`;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw === null) {
        window.localStorage.setItem(storageKey, String(starRating.stars));
        return;
      }
      const prev = Math.max(1, Math.min(5, Math.floor(Number(raw) || 1)));
      if (starRating.stars > prev) {
        window.localStorage.setItem(storageKey, String(starRating.stars));
        setStarUpgradePopup({
          stars: starRating.stars,
          level: starRating.level,
          totalTransactions: starRating.totalTransactions,
        });
      } else if (starRating.stars < prev) {
        // Keep baseline aligned if admin raised a threshold
        window.localStorage.setItem(storageKey, String(starRating.stars));
      }
    } catch {
      // ignore storage errors
    }
  }, [contextUser?.id, user?.id, starRating.stars, starRating.level, starRating.totalTransactions]);

  useEffect(() => {
    const handleUpgrade = (ev: Event) => {
      const d = (ev as CustomEvent)?.detail;
      if (!d?.stars || !d?.level) return;
      setStarUpgradePopup({
        stars: Number(d.stars),
        level: String(d.level),
        totalTransactions: Number(d.totalTransactions || transactionCount),
      });
    };
    window.addEventListener('naznet_star_upgraded', handleUpgrade);
    return () => window.removeEventListener('naznet_star_upgraded', handleUpgrade);
  }, [transactionCount]);
  const liveReferral =
    typeof contextUser?.referralBalance === 'number'
      ? contextUser.referralBalance
      : typeof user?.referral === 'number'
      ? user.referral
      : 0;
  const userReferralCode =
    contextUser?.referralCode ||
    user?.referralCode ||
    (user?.phone ? `NAZ-${user.phone.slice(-4)}` : 'NAZ-1000');

  const copyVirtualAccount = () => {
    if (!isPaystackReady) return;
    navigator.clipboard.writeText(paystackAccountNum);
    setCopiedAccount(true);
    setTimeout(() => setCopiedAccount(false), 2000);
  };

  const handleGenerateMyAccountNumber = async () => {
    if (isGeneratingDva) return;
    setIsGeneratingDva(true);
    setDvaErrorMessage(null);
    try {
      const res = await provisionMyVirtualAccounts({
        userId: contextUser?.id || (user?.id ? String(user.id) : undefined),
        fullName: contextUser?.fullName || user?.fullName || user?.name,
        email: contextUser?.email || user?.email,
        phone: contextUser?.phoneNumber || user?.phone,
        manualRetry: true,
      });
      if (
        res?.paystack_account_number &&
        !isLegacyTestDva(
          res.paystack_account_number,
          res.paystack_bank_name,
          res.paystack_account_name
        )
      ) {
        syncCurrentUserVirtualAccount({
          userId: contextUser?.id,
          paystack_account_number: res.paystack_account_number,
          paystack_bank_name: res.paystack_bank_name,
          paystack_account_name: res.paystack_account_name,
          paystack_bank_id: res.paystack_bank_id ?? null,
        });
        setDvaErrorMessage(null);
      } else {
        setDvaErrorMessage(
          res?.paystack_error ||
            'Could not generate your account number yet. Please try again shortly.'
        );
      }
    } catch {
      setDvaErrorMessage('Network error while generating your account number.');
    } finally {
      setIsGeneratingDva(false);
    }
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  const selectedCablePlan =
    providerCablePlans.find((p) => p.id === selectedCablePlanId) || providerCablePlans[0] || null;

  const handleVerifySmartcard = async () => {
    setCableVerifyError(null);
    setVerifiedCableCustomer(null);
    const cleanCard = smartCardNumber.replace(/\s+/g, '');
    if (!/^\d{6,20}$/.test(cleanCard)) {
      setCableVerifyError('Enter a valid Smartcard / IUC number (6–20 digits).');
      return;
    }
    setIsVerifyingSmartcard(true);
    try {
      const res = await verifyServerCableSmartcard({
        provider: cableProvider,
        smartcardNumber: cleanCard,
      });
      if (res.verified && res.customerName) {
        setVerifiedCableCustomer({
          customerName: res.customerName,
          currentBouquet: res.currentBouquet,
          status: res.status,
        });
      } else {
        setCableVerifyError(
          res.message || 'Could not verify Smartcard / IUC. Check the provider and number.'
        );
      }
    } catch (err: any) {
      setCableVerifyError(err?.message || 'Unable to verify Smartcard right now.');
    } finally {
      setIsVerifyingSmartcard(false);
    }
  };

  const handlePayCableTv = async (e: React.FormEvent) => {
    e.preventDefault();
    setCableError(null);
    setCableRefundNotice(null);

    if (!isCableServiceLive) {
      setCableError('Cable TV subscription is temporarily turned OFF by Admin.');
      return;
    }
    const cleanCard = smartCardNumber.replace(/\s+/g, '');
    if (!/^\d{6,20}$/.test(cleanCard)) {
      setCableError('Enter a valid Smartcard / IUC number (6–20 digits).');
      return;
    }
    if (!selectedCablePlan) {
      setCableError('Please select a Cable TV package.');
      return;
    }
    if (liveBalance < selectedCablePlan.price) {
      setCableError(
        `Insufficient Funds. Your balance is ₦${liveBalance.toLocaleString()} and ${selectedCablePlan.name} costs ₦${selectedCablePlan.price.toLocaleString()}.`
      );
      return;
    }

    const userPhone = contextUser?.phoneNumber || user?.phone || contextUser?.id || '';
    if (!contextUser?.pin && !hasUserPin(userPhone)) {
      setShowCableTvModal(false);
      navigateTo('set_pin');
      return;
    }

    setPendingCableOrder({
      provider: cableProvider,
      planId: selectedCablePlan.id,
      planName: selectedCablePlan.name,
      smartcardNumber: cleanCard,
      amount: selectedCablePlan.price,
      customerName: verifiedCableCustomer?.customerName,
      reference: generateVtuReference('NAZCAB'),
    });
    setShowCablePinModal(true);
  };

  const executeLiveCablePurchase = async () => {
    setShowCablePinModal(false);
    if (!pendingCableOrder) return;

    setIsPayingCable(true);
    setCableError(null);
    setCableRefundNotice(null);
    try {
      const res = await purchaseCableTv({
        provider: pendingCableOrder.provider,
        planId: pendingCableOrder.planId,
        planName: pendingCableOrder.planName,
        smartcardNumber: pendingCableOrder.smartcardNumber,
        amount: pendingCableOrder.amount,
        customerName: pendingCableOrder.customerName,
        phone: contextUser?.phoneNumber || user?.phone,
        reference: pendingCableOrder.reference,
      });

      if (!res.success) {
        if (res.refunded) {
          setCableRefundNotice(
            res.message ||
              `Purchase Failed - Refunded (₦${pendingCableOrder.amount.toLocaleString()} returned to your Naznet Balance).`
          );
        } else {
          setCableError(res.message || 'Purchase Failed - Refunded');
        }
        setIsPayingCable(false);
        return;
      }

      setIsPayingCable(false);
      setShowCableTvModal(false);
    } catch (err: any) {
      setCableError(err?.message || 'Cable TV subscription failed. Please try again.');
      setIsPayingCable(false);
    }
  };

  const handleHomeForceRefresh = async () => {
    if (isPullRefreshing) return;
    setIsPullRefreshing(true);
    try {
      await Promise.all([
        refreshAllBalancesFromServer({ force: true }),
        fetchSupabaseUserData(contextUser?.id).catch(() => {}),
      ]);
    } finally {
      setIsPullRefreshing(false);
      setPullDistance(0);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-slate-50 text-slate-800">
      <PhoneStatusBar />

      {/* Main Scrollable Area (supports pull-to-refresh forcing fresh server fetch) */}
      <div
        ref={homeScrollRef}
        className="flex-1 overflow-y-auto px-4 pb-6 space-y-4"
        onTouchStart={(e) => {
          if (homeScrollRef.current && homeScrollRef.current.scrollTop <= 2) {
            touchStartYRef.current = e.touches[0]?.clientY ?? null;
          } else {
            touchStartYRef.current = null;
          }
        }}
        onTouchMove={(e) => {
          if (touchStartYRef.current === null || isPullRefreshing) return;
          const dy = (e.touches[0]?.clientY ?? 0) - touchStartYRef.current;
          if (dy > 0 && homeScrollRef.current && homeScrollRef.current.scrollTop <= 2) {
            setPullDistance(Math.min(72, Math.round(dy * 0.55)));
          }
        }}
        onTouchEnd={() => {
          if (pullDistance >= 52 && !isPullRefreshing) {
            handleHomeForceRefresh();
          } else {
            setPullDistance(0);
          }
          touchStartYRef.current = null;
        }}
      >
        {(pullDistance > 8 || isPullRefreshing) && (
          <div className="flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-bold text-[#AF2EBF]">
            <RefreshCw className={`w-3.5 h-3.5 ${isPullRefreshing ? 'animate-spin' : ''}`} />
            <span>
              {isPullRefreshing
                ? 'Refreshing live balances...'
                : pullDistance >= 52
                ? 'Release to refresh'
                : 'Pull to refresh'}
            </span>
          </div>
        )}
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-2 pt-1 pb-1">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-[12px] bg-white shadow-xs overflow-hidden flex items-center justify-center shrink-0">
              <img
                src="/naznet-nn-icon.png"
                alt="Naznet NN Icon"
                draggable={false}
                className="w-10 h-10 object-contain select-none"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-sm font-black text-slate-900 truncate">
                  Hello, {user?.name || 'User'}
                </span>
                <span className="text-sm shrink-0">👋</span>
              </div>
              <div className="flex items-center gap-1 text-[10px] font-bold truncate">
                <span className="text-[#AF2EBF] shrink-0">Naz</span>
                <span className="text-[#FF6700] shrink-0">net</span>
                <span className="text-slate-400 font-normal truncate">• Seamless Connections</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {(() => {
              const marketEnabled = isWidgetEnabled('naznet_market');
              return (
                <button
                  type="button"
                  onClick={() => handleWidgetAction('naznet_market', () => navigateTo('market'))}
                  className={`flex items-center gap-1.5 pl-1.5 pr-2 py-1 sm:pl-2 sm:pr-2.5 sm:py-1.5 rounded-full bg-[#FDE8F5] border border-[#F5C6E6] shadow-xs hover:brightness-95 active:scale-95 transition cursor-pointer shrink-0 ${
                    marketEnabled ? '' : 'opacity-70 grayscale'
                  }`}
                  title="Open Naznet Market"
                >
                  <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-[#FFEDD5] flex items-center justify-center shrink-0">
                    <ShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#FF6B00] stroke-[2.25]" />
                  </span>
                  <span className="flex flex-col text-left leading-[1.05] text-[10px] sm:text-[11px] font-extrabold text-[#A21CAF] tracking-tight">
                    <span>Naznet</span>
                    <span>Market</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-[#A21CAF] stroke-[2.5] shrink-0 -ml-0.5" />
                </button>
              );
            })()}

            <button
              onClick={() => {
                setShowNotificationsDrawer(!showNotificationsDrawer);
                markNotificationsAsRead();
              }}
              className="relative p-2 rounded-xl bg-white border border-slate-200/80 text-slate-600 hover:text-[#AF2EBF] hover:border-purple-200 shadow-sm transition shrink-0 cursor-pointer"
              title="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#EF4444] text-[9px] font-bold text-white flex items-center justify-center animate-pulse">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>



        {/* Notifications Drawer Modal */}
        {showNotificationsDrawer && (
          <div className="bg-white rounded-2xl p-4 border border-purple-100 shadow-xl space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-xs font-bold text-slate-900">Notifications & Alerts</span>
              <button
                onClick={() => setShowNotificationsDrawer(false)}
                className="text-[11px] font-semibold text-[#AF2EBF]"
              >
                Close
              </button>
            </div>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {notifications.map((n) => {
                const isTradeReceiptNotif = Boolean(n.invoiceNumber || n.invoiceId);
                return (
                  <div
                    key={n.id}
                    onClick={async () => {
                      if (!isTradeReceiptNotif) return;
                      const inv = await fetchInvoiceByIdOrNumberFromSupabase({
                        invoiceId: n.invoiceId,
                        invoiceNumber: n.invoiceNumber,
                      });
                      if (inv) {
                        setShowNotificationsDrawer(false);
                        setActiveCompletedInvoice(inv);
                      } else {
                        navigateTo('transactions');
                      }
                    }}
                    className={`p-2.5 rounded-xl border text-left transition ${
                      isTradeReceiptNotif
                        ? 'bg-emerald-50/80 border-emerald-200 hover:bg-emerald-100/70 cursor-pointer'
                        : 'bg-slate-50 border-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-[11px] font-bold ${
                          isTradeReceiptNotif ? 'text-emerald-800' : 'text-slate-800'
                        }`}
                      >
                        {n.title}
                      </span>
                      <span className="text-[9px] text-slate-400">{n.time}</span>
                    </div>
                    <p className="text-[10px] text-slate-600 mt-1">{n.message}</p>
                    {isTradeReceiptNotif && (
                      <span className="inline-block mt-1 text-[9.5px] font-black text-[#7C3AED]">
                        Tap to view Completed Receipt ({n.invoiceNumber}) →
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 1. TOP HEADER CARD (PURPLE #AF2EBF) - Exactly as Reference */}
        <div className="relative rounded-3xl bg-gradient-to-br from-[#AF2EBF] via-[#851fa3] to-[#2E1575] text-white p-5 shadow-xl shadow-purple-900/25 overflow-hidden">
          {/* Subtle curved background lines */}
          <div className="absolute top-0 right-0 w-48 h-48 bg-white/5 rounded-full blur-2xl pointer-events-none" />
          <div className="absolute -bottom-10 -left-10 w-36 h-36 bg-purple-400/10 rounded-full blur-xl pointer-events-none" />

          {/* Top row: Total Balance (Left) & Referral Commission (Right) */}
          <div className="grid grid-cols-2 gap-3 pb-4 border-b border-white/10">
            {/* Left: Naznet Balance (Paystack VTU Wallet ONLY) */}
            <div className="flex flex-col justify-start">
              <div className="flex items-center gap-1.5 text-purple-200">
                <Wallet className="w-3.5 h-3.5 text-purple-300 shrink-0" />
                <span className="text-[11px] font-bold tracking-wide">Naznet Balance</span>
              </div>
              <span className="text-[9.5px] font-semibold text-purple-200/80 leading-tight mt-0.5">
                For Data &amp; Bills (Paystack)
              </span>
              <div className="flex items-center gap-1.5 mt-1">
                <span className="text-lg sm:text-xl font-black tracking-tight text-white">
                  {isBalanceHidden
                    ? '₦••••••'
                    : `₦${liveBalance.toLocaleString('en-NG', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}`}
                </span>
                <button
                  onClick={toggleBalanceVisibility}
                  className="p-1 rounded-full text-purple-200 hover:text-white transition cursor-pointer"
                  title="Toggle Balance"
                >
                  {isBalanceHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>

              {/* Transaction Star Rating + Progress Bar */}
              <div className="mt-[10px] flex flex-col items-start w-full max-w-[235px]">
                <span className="mb-[5px] text-[11px] font-black text-white uppercase tracking-[1px] whitespace-nowrap">
                  {starRating.level}
                </span>
                <div
                  className="mt-[1px] flex flex-row items-center justify-start gap-[5px]"
                  aria-label={`${starRating.stars} out of 5 stars`}
                >
                  {[1, 2, 3, 4, 5].map((index) => {
                    const isFilled = index <= starRating.stars;
                    return (
                      <Star
                        key={index}
                        className={`w-[20px] h-[20px] shrink-0 transition-colors ${
                          isFilled
                            ? 'text-[#FFD700] fill-[#FFD700] drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]'
                            : 'text-slate-300/60 fill-slate-400/20'
                        }`}
                      />
                    );
                  })}
                </div>
                <div className="w-full h-1.5 bg-white/25 rounded-full overflow-hidden mt-2">
                  <div
                    className="h-full bg-[#FFD700] rounded-full transition-all duration-500"
                    style={{ width: `${starRating.progressPercent}%` }}
                  />
                </div>
                <span className="mt-1.5 text-[10px] font-bold text-purple-100 leading-tight">
                  {starRating.isMaxLevel
                    ? `${starRating.totalTransactions} Transactions | Max Level Achieved!`
                    : `${starRating.totalTransactions} Transactions | ${starRating.remainingToNext} more to reach ${starRating.nextTier!.name} - Star ${starRating.nextTier!.star}`}
                </span>
              </div>
            </div>

            {/* Right: Referral Commission with gift icon (Clickable -> Referral Page!) */}
            {(() => {
              const refCommEnabled =
                isWidgetEnabled('referral_commission') && isWidgetEnabled('referral');
              const blockedKey: WidgetKey = !isWidgetEnabled('referral_commission')
                ? 'referral_commission'
                : 'referral';
              return (
                <div
                  onClick={() => handleWidgetAction(blockedKey, () => navigateTo('referral'))}
                  className={`flex flex-col items-end justify-start cursor-pointer group ${
                    refCommEnabled ? '' : 'opacity-65 grayscale'
                  }`}
                  title={
                    refCommEnabled
                      ? 'Click to view & withdraw referral earnings'
                      : 'Temporarily Unavailable'
                  }
                >
                  {/* Top right badge */}
                  <div className="flex items-center gap-1 bg-white/15 backdrop-blur-md px-2 py-0.5 rounded-full border border-white/20 mb-1 shadow-2xs">
                    {refCommEnabled ? (
                      <>
                        <Sparkles className="w-2.5 h-2.5 text-amber-300" />
                        <span className="text-[9px] font-bold text-amber-200">Bonus 315 • 852</span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-2.5 h-2.5 text-slate-200" />
                        <span className="text-[9px] font-bold text-slate-200">Unavailable</span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 text-purple-200 group-hover:text-white transition">
                    <Gift className="w-3.5 h-3.5 text-pink-300" />
                    <span className="text-[11px] font-semibold tracking-wide">Referral Commission</span>
                  </div>

                  <div className="flex items-center gap-1 mt-1 text-right">
                    <span className="text-lg sm:text-xl font-black tracking-tight text-emerald-300 group-hover:text-emerald-200 transition">
                      {isBalanceHidden
                        ? '₦••••••'
                        : `₦${liveReferral.toLocaleString('en-NG', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}`}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-purple-200 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Bottom row: Fund Wallet & Withdraw (Naznet VTU Wallet ONLY — EasyBuy stays separate) */}
          <div className="pt-3.5 grid grid-cols-2 gap-2.5">
            {(() => {
              const enabled = isWidgetEnabled('fund_wallet');
              return (
                <button
                  type="button"
                  onClick={() => handleWidgetAction('fund_wallet', () => navigateTo('fund_wallet'))}
                  className={`w-full py-2.5 px-3 rounded-2xl font-black text-xs transition flex items-center justify-center gap-1.5 shadow-md shadow-purple-950/20 cursor-pointer relative ${
                    enabled
                      ? 'bg-white text-[#AF2EBF] hover:bg-purple-50 active:scale-[0.98]'
                      : 'bg-slate-200/90 text-slate-500 grayscale'
                  }`}
                >
                  {enabled ? (
                    <Wallet className="w-4 h-4 text-[#AF2EBF] shrink-0" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  )}
                  <span className="truncate">{enabled ? 'Fund Wallet' : 'Unavailable'}</span>
                </button>
              );
            })()}

            <button
              type="button"
              onClick={() => setShowWithdrawModal(true)}
              className="w-full py-2.5 px-3 rounded-2xl font-black text-xs transition flex items-center justify-center gap-1.5 shadow-md shadow-purple-950/20 bg-white/15 hover:bg-white/25 border border-white/30 text-white active:scale-[0.98] cursor-pointer"
            >
              <ArrowUpFromLine className="w-4 h-4 text-white shrink-0" />
              <span className="truncate">Withdraw</span>
            </button>
          </div>
        </div>

        {/* 2. PAYSTACK VIRTUAL ACCOUNT CARD — Naznet VTU Wallet ONLY */}
        <div className="bg-white rounded-2xl py-2.5 px-3 border border-slate-200/80 shadow-xs flex items-center justify-between gap-2 min-h-[72px]">
          <div className="flex-1 min-w-0 pr-1 flex flex-col justify-center">
            {/* Header label + Paystack Bank badge */}
            <div className="flex items-center gap-1.5 leading-none flex-wrap">
              <span className="text-[9.5px] font-black text-slate-600 tracking-wide whitespace-nowrap">
                Fund Naznet Wallet via this Account - Paystack
              </span>
              {isPaystackReady ? (
                <span className="text-[9px] font-bold text-cyan-700 bg-cyan-50 px-1.5 py-0.5 rounded-md border border-cyan-200 whitespace-nowrap">
                  {paystackBankName}
                </span>
              ) : (
                <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md border border-emerald-200 whitespace-nowrap">
                  Paystack LIVE
                </span>
              )}
            </div>

            {isPaystackReady ? (
              <div
                data-account-number={paystackAccountNum}
                className="my-[2px] text-lg sm:text-xl font-mono font-black text-slate-900 tracking-wider leading-none"
              >
                {paystackAccountNum}
              </div>
            ) : (
              <div className="my-[3px] text-xs font-extrabold text-slate-800 leading-tight">
                {isGeneratingDva
                  ? 'Generating your Paystack Virtual Account...'
                  : 'No live virtual account assigned yet'}
              </div>
            )}

            <div className="text-[9px] text-slate-500 font-semibold truncate leading-tight">
              {isPaystackReady
                ? `${paystackBankName} • ${paystackAccountName}`
                : dvaErrorMessage || 'Tap Generate My Account Number to get your bank transfer details'}
            </div>
          </div>

          {isPaystackReady ? (
            <button
              onClick={copyVirtualAccount}
              className="shrink-0 py-1.5 px-3 bg-purple-100 hover:bg-purple-200 text-[#AF2EBF] font-black text-xs rounded-xl transition flex items-center gap-1 active:scale-95 shadow-2xs cursor-pointer"
              title="Copy Account Number"
            >
              {copiedAccount ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700 font-bold text-[11px]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span className="text-[11px]">Copy</span>
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled={isGeneratingDva}
              onClick={handleGenerateMyAccountNumber}
              className="shrink-0 py-2 px-3 bg-gradient-to-r from-[#0BA4DB] to-[#0077B6] hover:brightness-105 disabled:opacity-60 text-white font-black text-[10.5px] rounded-xl transition flex items-center gap-1.5 active:scale-95 shadow-xs cursor-pointer whitespace-nowrap"
            >
              {isGeneratingDva ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CreditCard className="w-3.5 h-3.5" />
              )}
              <span>{isGeneratingDva ? 'Generating...' : 'Generate My Account Number'}</span>
            </button>
          )}
        </div>

        {/* 2b. Pending Funding Banner / Quick Verify Transfer */}
        {(() => {
          const latestPending = pendingDeposits[0];
          const handleVerifyFunding = async (reference?: string) => {
            setIsVerifyingFunding(true);
            setFundingVerifyFeedback(null);
            const res = await verifyMyPendingFunding(reference ? { reference } : undefined);
            setIsVerifyingFunding(false);
            setFundingVerifyFeedback({ ok: res.success, message: res.message });
            if (typeof res.walletBalance === 'number') {
              const idKey = contextUser?.phoneNumber || user?.phone || contextUser?.email || '';
              if (idKey) updateUserBalance(idKey, res.walletBalance);
              window.dispatchEvent(
                new CustomEvent('naznet_wallet_credited', { detail: { newBalance: res.walletBalance } })
              );
            }
            if (res.success && (res.creditedCount || 0) > 0) {
              fetchMyVirtualAccountsSnapshot()
                .then((s) => {
                  if (s) setPendingDeposits(Array.isArray(s.pendingDeposits) ? s.pendingDeposits : []);
                })
                .catch(() => {});
              fetchSupabaseUserData?.().catch(() => {});
            }
          };

          if (latestPending) {
            return (
              <div className="space-y-1.5">
                <button
                  type="button"
                  disabled={isVerifyingFunding}
                  onClick={() => handleVerifyFunding(latestPending.reference)}
                  className="w-full px-3 py-2 rounded-2xl bg-amber-50 border border-amber-300 hover:bg-amber-100 text-amber-900 flex items-center justify-between gap-2 text-xs font-extrabold transition cursor-pointer disabled:opacity-60"
                >
                  <span className="truncate">
                    Funding Pending - ₦{Number(latestPending.grossAmount || latestPending.netAmount || 0).toLocaleString()} - Tap to Verify
                  </span>
                  {isVerifyingFunding ? (
                    <Loader2 className="w-4 h-4 animate-spin text-amber-700 shrink-0" />
                  ) : (
                    <ArrowRight className="w-4 h-4 text-amber-700 shrink-0" />
                  )}
                </button>
                {fundingVerifyFeedback && (
                  <p
                    className={`text-[10.5px] font-bold px-2 ${
                      fundingVerifyFeedback.ok ? 'text-emerald-700' : 'text-amber-800'
                    }`}
                  >
                    {fundingVerifyFeedback.message}
                  </p>
                )}
              </div>
            );
          }

          if (!isPaystackReady) return null;

          return (
            <div className="flex flex-col gap-1">
              <button
                type="button"
                disabled={isVerifyingFunding}
                onClick={() => handleVerifyFunding()}
                className="self-end px-2.5 py-1 rounded-xl text-[10.5px] font-bold text-[#AF2EBF] hover:bg-purple-50 transition flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                {isVerifyingFunding ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3 h-3" />
                )}
                <span>{isVerifyingFunding ? 'Checking transfer...' : "I've sent money — Verify funding"}</span>
              </button>
              {fundingVerifyFeedback && (
                <p
                  className={`text-[10.5px] font-bold px-2 text-right ${
                    fundingVerifyFeedback.ok ? 'text-emerald-700' : 'text-slate-600'
                  }`}
                >
                  {fundingVerifyFeedback.message}
                </p>
              )}
            </div>
          );
        })()}

        {/* 3. QUICK SERVICES GRID (4 per row - grid-cols-4) - White Rounded Container */}
        <div className="bg-white rounded-3xl p-2 border border-slate-200/80 shadow-xs">
          <div className="grid grid-cols-4 gap-2">
            {(
              [
                {
                  widgetKey: 'buy_data' as WidgetKey,
                  label: 'Buy Data',
                  bg: '#F3E8FF',
                  color: '#AF2EBF',
                  Icon: Smartphone,
                  onTap: () => navigateTo('buy_data'),
                },
                {
                  widgetKey: 'airtime' as WidgetKey,
                  label: 'Airtime',
                  bg: '#DCFCE7',
                  color: '#16A34A',
                  Icon: PhoneCall,
                  onTap: () => navigateTo('airtime'),
                },
                {
                  widgetKey: 'electricity' as WidgetKey,
                  label: 'Electricity',
                  bg: '#FEF9C3',
                  color: '#CA8A04',
                  Icon: Zap,
                  onTap: () => navigateTo('electricity'),
                },
                {
                  widgetKey: 'exam_pin' as WidgetKey,
                  label: 'Exam PIN',
                  bg: '#EDE9FE',
                  color: '#7C3AED',
                  Icon: GraduationCap,
                  onTap: () => navigateTo('exam_pin'),
                },
                {
                  widgetKey: 'fund_wallet' as WidgetKey,
                  label: 'Fund Wallet',
                  bg: '#D1FAE5',
                  color: '#059669',
                  Icon: Wallet,
                  onTap: () => navigateTo('fund_wallet'),
                },
                {
                  widgetKey: 'transactions' as WidgetKey,
                  label: 'Transactions',
                  bg: '#FFEDD5',
                  color: '#EA580C',
                  Icon: ReceiptText,
                  onTap: () => navigateTo('transactions'),
                },
                {
                  widgetKey: 'referral' as WidgetKey,
                  label: 'Referral',
                  bg: '#FCE7F3',
                  color: '#DB2777',
                  Icon: Users,
                  onTap: () => navigateTo('referral'),
                },
                {
                  widgetKey: 'support' as WidgetKey,
                  label: 'Support',
                  bg: '#E0E7FF',
                  color: '#4F46E5',
                  Icon: Headphones,
                  onTap: () => navigateTo('support'),
                },
                {
                  widgetKey: 'naznet_easybuy' as WidgetKey,
                  label: 'Naznet EasyBuy',
                  bg: '#F3E8FF',
                  color: '#9333EA',
                  Icon: ShoppingBag,
                  onTap: () => navigateTo('easybuy'),
                },
                {
                  widgetKey: 'naznet_market' as WidgetKey,
                  label: 'Naznet Market',
                  subtitle: 'Buy Direct',
                  bg: '#FFEDD5',
                  color: '#FF6B00',
                  Icon: ShoppingCart,
                  onTap: () => navigateTo('market'),
                },
                {
                  widgetKey: 'cable_tv' as WidgetKey,
                  label: 'Cable TV',
                  bg: '#FEE2E2',
                  color: '#E11D48',
                  Icon: Tv,
                  onTap: () => setShowCableTvModal(true),
                },
                {
                  widgetKey: 'transfer' as WidgetKey,
                  label: 'Transfer',
                  bg: '#E0F2FE',
                  color: '#0284C7',
                  Icon: Send,
                  onTap: () => navigateTo('transfer'),
                },
                {
                  widgetKey: 'swap_wallet' as WidgetKey,
                  label: 'Swap Wallet',
                  bg: '#CCFBF1',
                  color: '#0D9488',
                  Icon: ArrowLeftRight,
                  onTap: () => navigateTo('swap_wallet'),
                },
              ] as Array<{
                widgetKey: WidgetKey;
                label: string;
                subtitle?: string;
                bg: string;
                color: string;
                Icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
                onTap: () => void;
              }>
            ).map((item) => {
              const enabled = isWidgetEnabled(item.widgetKey);
              const buyDirectEnabled =
                item.widgetKey === 'naznet_market' ? isWidgetEnabled('buy_direct') : true;
              const TileIcon = item.Icon;

              return (
                <button
                  key={item.widgetKey}
                  type="button"
                  onClick={() => handleWidgetAction(item.widgetKey, item.onTap)}
                  className={`relative flex flex-col items-center justify-start p-0.5 transition active:scale-95 group focus:outline-none cursor-pointer ${
                    enabled ? '' : 'opacity-75'
                  }`}
                >
                  <div className="relative">
                    {/* Unavailable badge + Lock icon on top when disabled */}
                    {!enabled && (
                      <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 z-10 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-slate-700 text-white text-[7.5px] font-black shadow-sm whitespace-nowrap">
                        <Lock className="w-2 h-2 shrink-0" />
                        <span>Unavailable</span>
                      </span>
                    )}

                    <div
                      className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-xs transition-transform ${
                        enabled
                          ? 'group-hover:scale-105'
                          : 'bg-slate-200 grayscale border border-slate-300'
                      }`}
                      style={enabled ? { backgroundColor: item.bg } : undefined}
                    >
                      <TileIcon
                        className="w-7 h-7 stroke-[2]"
                        style={{ color: enabled ? item.color : '#64748B' }}
                      />
                    </div>
                  </div>

                  <span
                    className={`text-[10px] tracking-tight text-center leading-tight mt-1 ${
                      !enabled
                        ? 'font-bold text-slate-400'
                        : item.widgetKey === 'naznet_market'
                        ? 'font-black text-slate-900 group-hover:text-[#FF6B00]'
                        : 'font-bold text-slate-700 group-hover:text-[#AF2EBF]'
                    }`}
                  >
                    {item.label}
                  </span>

                  {item.subtitle && (
                    <span
                      onClick={(e) => {
                        if (enabled && !buyDirectEnabled) {
                          e.stopPropagation();
                          openUnavailablePopup('buy_direct');
                        }
                      }}
                      className={`text-[9px] font-bold -mt-0.5 inline-flex items-center gap-0.5 ${
                        !enabled || !buyDirectEnabled ? 'text-slate-400' : 'text-[#FF6B00]'
                      }`}
                    >
                      {!buyDirectEnabled && enabled && <Lock className="w-2 h-2" />}
                      <span>{!buyDirectEnabled && enabled ? 'Buy Direct Off' : item.subtitle}</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Invite & Earn Banner */}
        {(() => {
          const refBannerEnabled =
            isWidgetEnabled('referral') && isWidgetEnabled('referral_commission');
          const blockedBannerKey: WidgetKey = !isWidgetEnabled('referral')
            ? 'referral'
            : 'referral_commission';
          return (
            <div
              onClick={() => handleWidgetAction(blockedBannerKey, () => navigateTo('referral'))}
              className={`relative rounded-3xl p-4 flex items-center justify-between cursor-pointer shadow-sm transition active:scale-[0.99] border ${
                refBannerEnabled
                  ? 'bg-gradient-to-r from-purple-100 via-indigo-50 to-pink-50 border-purple-200/80 hover:shadow-md'
                  : 'bg-slate-100 border-slate-200 grayscale opacity-80'
              }`}
            >
              <div className="max-w-[200px]">
                <div className="flex items-center gap-1 text-[#AF2EBF] font-black text-xs uppercase tracking-wider mb-0.5">
                  {refBannerEnabled ? (
                    <Sparkles className="w-3.5 h-3.5" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-slate-600" />
                  )}
                  <span className={refBannerEnabled ? '' : 'text-slate-600'}>
                    {!refBannerEnabled
                      ? 'Referral Unavailable'
                      : referralSettings.is_active
                      ? `Invite & Earn ₦${Number(referralSettings.amount_per_referral ?? 50).toLocaleString()}`
                      : 'Referral paused by Admin'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 font-medium leading-snug">
                  {!refBannerEnabled ? (
                    <>{getWidgetMessage(blockedBannerKey)}</>
                  ) : referralSettings.is_active ? (
                    <>
                      Share code <strong className="text-[#AF2EBF]">{userReferralCode}</strong> with friends. Commission credits instantly!
                    </>
                  ) : (
                    <>Referral rewards are temporarily paused by Admin.</>
                  )}
                </p>
                <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-[#AF2EBF]">
                  <span>View Referral Balance (₦{liveReferral.toLocaleString()})</span>
                  <ArrowRight className="w-3 h-3" />
                </div>
              </div>

              <div className="relative w-14 h-14 bg-gradient-to-tr from-[#AF2EBF] to-[#7B57FF] rounded-2xl flex items-center justify-center text-white shadow-md shadow-purple-600/20">
                {refBannerEnabled ? <Gift className="w-7 h-7" /> : <Lock className="w-6 h-6" />}
              </div>
            </div>
          );
        })()}

        {/* Recent Transactions Preview */}
        <div className="bg-white rounded-3xl p-4 shadow-sm border border-slate-200/70">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-900">Recent Transactions</span>
            <button
              type="button"
              onClick={() => handleWidgetAction('transactions', () => navigateTo('transactions'))}
              className="text-[11px] font-bold text-[#AF2EBF] hover:underline cursor-pointer"
            >
              See All
            </button>
          </div>

          <div className="space-y-2.5">
            {transactions.length === 0 ? (
              <div className="text-center py-6 text-slate-400 text-xs font-medium">
                No transactions yet.
              </div>
            ) : (
              transactions.slice(0, 3).map((tx) => {
                const cls = classifyTransactionRecord(tx);
                const isBuyerRefund =
                  cls.kind === 'REFUND' &&
                  String(tx.type || '').toLowerCase() !== 'seller_escrow_refund';
                const isSellerRefund =
                  String(tx.type || '').toLowerCase() === 'seller_escrow_refund' ||
                  (!tx.isCredit && String(tx.title || '').toLowerCase().includes('escrow refund'));
                const isCreditTx = isBuyerRefund ? true : isSellerRefund ? false : cls.isCredit;
                const statusLower = String(tx.status || '').toLowerCase();
                const isFailedOrCancelled =
                  statusLower.includes('fail') ||
                  statusLower.includes('cancel') ||
                  statusLower.includes('refund') ||
                  statusLower.includes('reject');
                const isSuccessStatus = statusLower === 'successful' || statusLower === 'success';
                return (
                  <div
                    key={tx.id}
                    onClick={() => navigateTo('transactions')}
                    className="flex items-center justify-between p-2.5 rounded-2xl hover:bg-slate-50 transition cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${
                          isSellerRefund
                            ? 'bg-slate-100 text-slate-500'
                            : cls.kind === 'TRANSFER_IN' || cls.kind === 'DEPOSIT' || isBuyerRefund
                            ? 'bg-emerald-100 text-emerald-600'
                            : cls.kind === 'TRANSFER_OUT'
                            ? 'bg-rose-100 text-rose-600'
                            : cls.kind === 'WALLET_SWAP'
                            ? 'bg-teal-100 text-teal-600'
                            : cls.isEasyBuy
                            ? 'bg-amber-100 text-amber-600'
                            : isFailedOrCancelled
                            ? 'bg-rose-100 text-rose-600'
                            : cls.isShopOrder
                            ? 'bg-orange-100 text-orange-600'
                            : 'bg-purple-50 text-[#AF2EBF]'
                        }`}
                      >
                        {isBuyerRefund || cls.kind === 'TRANSFER_IN' ? (
                          <ArrowDownLeft className="w-4 h-4" />
                        ) : cls.kind === 'TRANSFER_OUT' ? (
                          <ArrowUpRight className="w-4 h-4" />
                        ) : cls.kind === 'WALLET_SWAP' ? (
                          <ArrowLeftRight className="w-4 h-4" />
                        ) : cls.isEasyBuy ? (
                          <CalendarCheck className="w-4 h-4" />
                        ) : cls.kind === 'DEPOSIT' ? (
                          <Landmark className="w-4 h-4" />
                        ) : cls.kind === 'DATA' ? (
                          <Smartphone className="w-4 h-4" />
                        ) : cls.kind === 'AIRTIME' ? (
                          <PhoneCall className="w-4 h-4" />
                        ) : cls.kind === 'ELECTRICITY' ? (
                          <Zap className="w-4 h-4" />
                        ) : cls.kind === 'CABLE' ? (
                          <Tv className="w-4 h-4" />
                        ) : cls.kind === 'WATER' ? (
                          <Droplet className="w-4 h-4" />
                        ) : cls.kind === 'EXAM' ? (
                          <GraduationCap className="w-4 h-4" />
                        ) : cls.isShopOrder ? (
                          <ShoppingBag className="w-4 h-4" />
                        ) : (
                          <ReceiptText className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-xs font-bold text-slate-900 truncate">
                          {isSellerRefund
                            ? 'Order Cancelled - No funds received'
                            : cls.title}
                        </h4>
                        <p className="text-[10px] text-slate-400 font-medium truncate">
                          {cls.label} • {tx.date}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0 ml-2">
                      <div
                        className={`text-xs font-black tabular-nums ${
                          isSellerRefund
                            ? 'text-slate-500'
                            : isCreditTx
                            ? 'text-emerald-600'
                            : 'text-rose-600'
                        }`}
                      >
                        {isSellerRefund
                          ? '₦0'
                          : `${isCreditTx ? '+' : '-'}₦${Math.abs(Number(tx.amount || 0)).toLocaleString()}`}
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          isBuyerRefund || isSuccessStatus
                            ? 'text-emerald-600 bg-emerald-50'
                            : isFailedOrCancelled
                            ? 'text-rose-600 bg-rose-50'
                            : 'text-amber-700 bg-amber-50'
                        }`}
                      >
                        {isBuyerRefund ? 'Successful' : tx.status}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* WALLET 2: EASYBUY BALANCE CARD (Monnify — Physical Goods on Installment ONLY) */}
        {(() => {
          const saleCredit = contextUser?.saleCredit ?? easybuyWallet?.saleCredit;
          const ebBal =
            typeof contextUser?.easyBuyBalance === 'number'
              ? contextUser.easyBuyBalance
              : saleCredit?.easyBuyBalance ?? easybuyWallet?.easybuyBalance ?? 0;
          const ebCredit = saleCredit?.goodsCreditAvailable ?? easybuyWallet?.goodsCreditAvailable ?? 0;
          const ebRemaining =
            saleCredit?.remainingGoodsPayment ?? easybuyWallet?.remainingGoodsPayment ?? 0;
          return (
            <div
              onClick={() => handleWidgetAction('naznet_easybuy', () => navigateTo('easybuy'))}
              className="rounded-3xl bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#0B3B49] text-white p-4 shadow-lg border border-teal-500/30 cursor-pointer active:scale-[0.99] transition"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <ShoppingBag className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                    <span className="text-[11px] font-black tracking-wide text-teal-200 uppercase">
                      EasyBuy Balance
                    </span>
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-teal-500/20 text-teal-200 border border-teal-400/30">
                      Monnify ONLY
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-300 mt-0.5">
                    For Goods on Installment • Bank Transfer Only
                  </p>
                  <div className="text-xl font-black tracking-tight text-white mt-1.5">
                    {isBalanceHidden
                      ? '₦••••••'
                      : `₦${ebBal.toLocaleString('en-NG', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}`}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleWidgetAction('naznet_easybuy', () => navigateTo('easybuy'));
                  }}
                  className="shrink-0 px-3 py-2 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 font-black text-[11px] flex items-center gap-1 shadow-sm cursor-pointer"
                >
                  <span>EasyBuy</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 mt-3 pt-2.5 border-t border-white/10 text-[10.5px]">
                <div className="bg-white/5 rounded-xl px-2.5 py-1.5">
                  <span className="text-slate-300 block text-[9.5px]">Goods Credit</span>
                  <span className="font-black text-emerald-300">
                    {isBalanceHidden ? '₦••••' : `₦${ebCredit.toLocaleString('en-NG')}`}
                  </span>
                </div>
                <div className="bg-white/5 rounded-xl px-2.5 py-1.5 text-right">
                  <span className="text-slate-300 block text-[9.5px]">Remaining Goods Payment</span>
                  <span className="font-black text-amber-300">
                    {isBalanceHidden ? '₦••••' : `₦${ebRemaining.toLocaleString('en-NG')}`}
                  </span>
                </div>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Transfer Funds Modal intentionally removed — Naznet Balance is for VTU ONLY */}

      {/* Live Inlomax Cable TV Modal */}
      {showCableTvModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 w-full max-w-sm shadow-2xl space-y-3.5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-purple-100 text-[#AF2EBF] flex items-center justify-center">
                  <Tv className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">Cable TV Subscription</h3>
                  <span className="text-[10px] font-bold text-emerald-600">
                    Live Activation • Auto-Refund Protected
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowCableTvModal(false);
                  setCableError(null);
                  setCableRefundNotice(null);
                }}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!isCableServiceLive && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900">
                Cable TV is currently turned OFF by Admin. Please try again shortly.
              </div>
            )}

            {cableRefundNotice && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-[11px] text-amber-900">
                <span className="font-black block">Purchase Failed - Refunded</span>
                <span>{cableRefundNotice}</span>
              </div>
            )}

            {cableError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-700">
                {cableError}
              </div>
            )}

            <form onSubmit={handlePayCableTv} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Select Provider</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['DSTV', 'GOTV', 'STARTIMES'] as const).map((prov) => (
                    <button
                      key={prov}
                      type="button"
                      onClick={() => {
                        setCableProvider(prov);
                        setVerifiedCableCustomer(null);
                        setCableVerifyError(null);
                      }}
                      className={`py-2 rounded-xl font-bold text-xs transition cursor-pointer ${
                        cableProvider === prov
                          ? 'bg-[#AF2EBF] text-white shadow-xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {prov === 'STARTIMES' ? 'StarTimes' : prov}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Smartcard / IUC Number
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Enter Smartcard / IUC"
                    value={smartCardNumber}
                    onChange={(e) => {
                      setSmartCardNumber(e.target.value);
                      setVerifiedCableCustomer(null);
                      setCableVerifyError(null);
                    }}
                    className="flex-1 min-w-0 px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold focus:outline-none focus:border-[#AF2EBF]"
                  />
                  <button
                    type="button"
                    onClick={handleVerifySmartcard}
                    disabled={isVerifyingSmartcard || !smartCardNumber.trim()}
                    className="px-3 py-2.5 rounded-xl border border-[#4F2EBF] text-[#4F2EBF] hover:bg-purple-50 text-[11px] font-bold shrink-0 disabled:opacity-50 cursor-pointer flex items-center gap-1"
                  >
                    {isVerifyingSmartcard ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <span>Verify</span>
                    )}
                  </button>
                </div>

                {cableVerifyError && (
                  <p className="mt-1.5 text-[11px] font-bold text-rose-600">{cableVerifyError}</p>
                )}

                {verifiedCableCustomer && (
                  <div className="mt-1.5 p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold block">{verifiedCableCustomer.customerName}</span>
                      {verifiedCableCustomer.currentBouquet && (
                        <span className="text-[10px] text-emerald-700">
                          Current: {verifiedCableCustomer.currentBouquet}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Select Package {isLoadingCablePlans && <span className="text-slate-400">(Loading...)</span>}
                </label>
                <select
                  value={selectedCablePlan?.id || ''}
                  onChange={(e) => setSelectedCablePlanId(e.target.value)}
                  disabled={isLoadingCablePlans || providerCablePlans.length === 0}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:border-[#AF2EBF]"
                >
                  {providerCablePlans.length === 0 ? (
                    <option value="">Loading packages...</option>
                  ) : (
                    providerCablePlans.map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.name} — ₦{plan.price.toLocaleString()}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                {selectedCablePlan && (
                  <div className="flex justify-between">
                    <span className="text-slate-500 font-medium">Package Price:</span>
                    <span className="font-black text-slate-900">
                      ₦{selectedCablePlan.price.toLocaleString()}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Wallet Balance:</span>
                  <span className="font-bold text-[#AF2EBF]">₦{liveBalance.toLocaleString()}</span>
                </div>
              </div>

              <button
                type="submit"
                disabled={isPayingCable || !isCableServiceLive || !selectedCablePlan}
                className="w-full py-3 bg-[#AF2EBF] hover:bg-[#4323A8] text-white font-bold rounded-2xl shadow-md shadow-purple-600/30 transition active:scale-[0.99] disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
              >
                {isPayingCable ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Activating Cable TV...</span>
                  </>
                ) : !isCableServiceLive ? (
                  <span>Service Temporarily Offline</span>
                ) : (
                  <span>
                    Confirm & Pay{' '}
                    {selectedCablePlan ? `₦${selectedCablePlan.price.toLocaleString()}` : ''}
                  </span>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Cable TV Transaction PIN Modal */}
      <TransactionPinModal
        isOpen={showCablePinModal}
        onClose={() => setShowCablePinModal(false)}
        onSuccess={executeLiveCablePurchase}
        title="Confirm Cable TV Payment"
        details={pendingCableOrder ? `${pendingCableOrder.provider} • ${pendingCableOrder.planName}` : 'Cable TV'}
        amount={pendingCableOrder?.amount || 0}
        recipient={pendingCableOrder?.smartcardNumber || smartCardNumber}
      />

      {activeCompletedInvoice && (
        <CreateInvoiceModal
          isOpen={Boolean(activeCompletedInvoice)}
          onClose={() => setActiveCompletedInvoice(null)}
          shop={{
            shopId: activeCompletedInvoice.shop_id || '',
            name: activeCompletedInvoice.shop_name || 'Naznet Market Shop',
            ownerId: activeCompletedInvoice.seller_id || null,
            logoUrl: activeCompletedInvoice.shop_logo_url || null,
            phone: activeCompletedInvoice.shop_phone || '',
            marketName: activeCompletedInvoice.shop_location || '',
          }}
          products={[]}
          currentUserId={contextUser?.id ? String(contextUser.id) : null}
          isOwnerViewing={false}
          initialPreviewInvoice={activeCompletedInvoice}
          onNavigateFundWallet={() => navigateTo('fund_wallet')}
        />
      )}

      {/* Locked Widget Unavailable Popup */}
      {lockedWidgetPopup && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 w-full max-w-xs shadow-2xl border border-slate-200 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7 text-slate-700" />
            </div>

            <div className="space-y-1.5">
              <h3 className="text-base font-black text-slate-900 leading-snug">
                {lockedWidgetPopup.title}
              </h3>
              <p className="text-xs text-slate-600 font-medium leading-relaxed bg-slate-50 border border-slate-200/80 rounded-2xl p-3">
                {lockedWidgetPopup.message}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setLockedWidgetPopup(null)}
                className="py-2.5 px-3 rounded-xl bg-[#AF2EBF] hover:bg-[#9322a2] text-white text-xs font-black transition cursor-pointer"
              >
                OK
              </button>
              <button
                type="button"
                onClick={() => {
                  setLockedWidgetPopup(null);
                  navigateTo('home');
                }}
                className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
              >
                Back to Home
              </button>
            </div>
          </div>
        </div>
      )}

      <WithdrawModal
        isOpen={showWithdrawModal}
        onClose={() => setShowWithdrawModal(false)}
        fallbackWalletBalance={Number(contextUser?.walletBalance ?? user?.balance ?? 0)}
        onSuccess={(newBalance) => {
          const activeUser = user || getCurrentNaznetUser();
          if (typeof newBalance === 'number' && activeUser?.id) {
            updateUserBalance(String(activeUser.id), newBalance);
            setUser((prev) => (prev ? { ...prev, balance: newBalance } : prev));
          }
          try {
            window.dispatchEvent(
              new CustomEvent('naznet_wallet_credited', {
                detail: { newBalance },
              })
            );
          } catch {
            // ignore event errors
          }
          if (typeof fetchSupabaseUserData === 'function' && activeUser?.id) {
            fetchSupabaseUserData(String(activeUser.id));
          }
        }}
      />

      <StarUpgradeModal
        isOpen={Boolean(starUpgradePopup)}
        stars={starUpgradePopup?.stars ?? starRating.stars}
        level={starUpgradePopup?.level ?? starRating.level}
        totalTransactions={starUpgradePopup?.totalTransactions ?? starRating.totalTransactions}
        onClose={() => setStarUpgradePopup(null)}
      />

      <BottomNav />
    </div>
  );
};
